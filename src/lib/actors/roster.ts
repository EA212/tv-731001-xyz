/**
 * 机佬演员花名册（Layer 0 · 纯数据）：把 core + names 列式数组整理成可筛选 / 可排序的视图，
 * 以及按需派生的别名搜索索引（不落盘，运行时由 names + aliases 构建）。
 */
import type { ActorAdult, ActorAge, ActorGender, ActorHeat, ActorSort, SortDir } from './query'
import type { CoreColumns, CoreMeta, CoreState } from './decode'
import { countryLabel, deptGroupOf, normTerm, type DeptGroup } from './format'
import { adultMatches, ageMatches, heatMatches } from './options'

export type { ActorSort, SortDir } from './query'

/** 行号 → 展示用轻量对象（只对当前页 / 当前可见项构造）。 */
export interface ActorItem {
  row: number
  id: number
  name: string
  gender: string
  dept: string
  adult: boolean
  tier: number
  bdY: number
  bdM: number
  bdD: number
  ddY: number
  ddM: number
  ddD: number
  pobIdx: number
  countryIdx: number
  /** 出生国家中文标签（静态 core 的 pobCountry → meta.countries，未知为空串）：卡片 meta 与放大层「地区」用 */
  country: string
  /** 热度档位文案（manifest.enums.popTiers.labels[tier]，如「顶级」）：卡片右上角角标与筛选同一口径 */
  tierLabel: string
  akaCount: number
}

export interface CountryStat {
  idx: number
  code: string
  label: string
  count: number
}

export interface ActorRoster {
  meta: CoreMeta
  n: number
  ids: Int32Array
  names: string[]
  state: Uint8Array
  popTier: Uint8Array
  bdYear: Uint16Array
  bdMonth: Uint8Array
  bdDay: Uint8Array
  ddYear: Uint16Array
  ddMonth: Uint8Array
  ddDay: Uint8Array
  pobIndex: Uint32Array
  countryIdx: Uint8Array
  akaCount: Uint16Array
  /** 行号按热度降序（popTier 降序，同档保持 person_id 升序）——默认名册顺序。 */
  heat: Int32Array
  deptCounts: Record<Exclude<DeptGroup, ''> | 'all', number>
  countryCounts: Int32Array
  topCountries: CountryStat[]
  /** 排序数组惰性缓存：键为 `${sort}:${dir}`，首次切到该排序 / 方向才计算（heat:desc 直接复用 heat）。 */
  orders: Partial<Record<string, Int32Array>>
}

export function buildRoster(core: CoreColumns, names: string[]): ActorRoster {
  const { meta, popTier, state, states } = { ...core, states: core.meta.states }
  const n = core.meta.n
  const countries = meta.countries
  const countryIdx = new Uint8Array(n)
  const countryCounts = new Int32Array(countries.length)
  const deptCounts: ActorRoster['deptCounts'] = { all: n, acting: 0, directing: 0, writing: 0, crew: 0 }

  for (let i = 0; i < n; i++) {
    const st = states[state[i]]
    deptCounts[deptGroupOf(st.dept)]++
    const pi = core.pobIndex[i]
    if (pi > 0 && pi <= core.pobCountry.length) {
      const c = core.pobCountry[pi - 1]
      countryIdx[i] = c
      countryCounts[c]++
    }
  }

  // 热度序：按 8→0 档做稳定桶排序（同档内保持 person_id 升序）
  const bucketCount = new Int32Array(meta.popTiers.labels.length)
  for (let i = 0; i < n; i++) bucketCount[popTier[i]]++
  // 每档的起始写入位置：高档在前（8 档从 0 开始，7 档接在 8 档人数之后，依此类推）
  const offset = new Int32Array(bucketCount.length)
  let acc = 0
  for (let t = bucketCount.length - 1; t >= 0; t--) {
    offset[t] = acc
    acc += bucketCount[t]
  }
  const cursor = Int32Array.from(offset)
  const heat = new Int32Array(n)
  for (let i = 0; i < n; i++) heat[cursor[popTier[i]]++] = i

  const topCountries: CountryStat[] = []
  for (let c = 1; c < countries.length; c++) {
    if (countryCounts[c] > 0) topCountries.push({ idx: c, code: countries[c], label: '', count: countryCounts[c] })
  }
  topCountries.sort((a, b) => b.count - a.count)

  return {
    meta,
    n,
    ids: core.ids,
    names,
    state: core.state,
    popTier,
    bdYear: core.bdYear,
    bdMonth: core.bdMonth,
    bdDay: core.bdDay,
    ddYear: core.ddYear,
    ddMonth: core.ddMonth,
    ddDay: core.ddDay,
    pobIndex: core.pobIndex,
    countryIdx,
    akaCount: core.akaCount,
    heat,
    deptCounts,
    countryCounts,
    topCountries,
    orders: { 'heat:desc': heat }
  }
}

/** 一行的性别枚举名（core 里存的是 meta.genderNames 的下标）。 */
function genderOf(roster: ActorRoster, st: CoreState): string {
  return roster.meta.genderNames[st.gender] ?? 'not_specified'
}

/** 取一行的展示对象。 */
export function actorAt(roster: ActorRoster, row: number): ActorItem {
  const st = roster.meta.states[roster.state[row]]
  const countryIdx = roster.countryIdx[row]
  const tier = roster.popTier[row]
  return {
    row,
    id: roster.ids[row],
    name: roster.names[row] ?? '',
    gender: genderOf(roster, st),
    dept: st.dept,
    adult: !!st.adult,
    tier,
    bdY: roster.bdYear[row],
    bdM: roster.bdMonth[row],
    bdD: roster.bdDay[row],
    ddY: roster.ddYear[row],
    ddM: roster.ddMonth[row],
    ddD: roster.ddDay[row],
    pobIdx: roster.pobIndex[row],
    countryIdx,
    country: countryIdx > 0 ? countryLabel(roster.meta.countries[countryIdx] ?? '') : '',
    tierLabel: roster.meta.popTiers.labels[tier] ?? '',
    akaCount: roster.akaCount[row]
  }
}

/** 按行号找人对上 URL 里的 person_id（二分）。 */
export function rowOfId(roster: ActorRoster, id: number): number {
  let lo = 0
  let hi = roster.n - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const v = roster.ids[mid]
    if (v === id) return mid
    if (v < id) lo = mid + 1
    else hi = mid - 1
  }
  return -1
}

/** 国家代码（URL 的 ac / ax，如 USA / Japan）→ 国家下标；未知返回 0。 */
export function countryIdxOfCode(roster: ActorRoster, code: string): number {
  if (!code) return 0
  return roster.meta.countries.indexOf(code)
}

/* ---------------------------------------------------------------- 出生地筛选项 */

/** 常驻的华语常用地区：人数不在前列也固定露在筛选栏首屏里，不必展开「更多」。 */
const PLACE_PINNED = ['Hong Kong', 'Taiwan'] as const
/** 首屏露出的出生地数量（前 23 个按人数 + 常驻地区）。 */
export const PLACE_VISIBLE = 25

export interface PlaceOption {
  value: string
  label: string
}

/**
 * 出生地选项：人数前 23 的地区 + 常驻的香港 / 台湾排在最前（首屏可见），其余按人数接在后面供「更多」展开。
 * 返回完整清单，前 PLACE_VISIBLE 项即首屏可见项。
 */
export function placeOptionsOf(roster: ActorRoster): PlaceOption[] {
  const pinned: PlaceOption[] = []
  for (const code of PLACE_PINNED) {
    const idx = countryIdxOfCode(roster, code)
    if (idx > 0 && roster.countryCounts[idx] > 0) pinned.push({ value: code, label: countryLabel(code) })
  }
  const pinnedSet: readonly string[] = PLACE_PINNED
  const rest = roster.topCountries
    .filter(stat => !pinnedSet.includes(stat.code))
    .map(stat => ({ value: stat.code, label: countryLabel(stat.code) || stat.code }))
  const head = rest.slice(0, Math.max(0, PLACE_VISIBLE - pinned.length))
  return [...head, ...pinned, ...rest.slice(head.length)]
}

/* ---------------------------------------------------------------- 排序 */

const collator = new Intl.Collator('zh-Hans-CN', { sensitivity: 'base', numeric: true })

/** 两个行的排序比较：热度（分档） / 姓名（中文按拼音、拉丁按字母） / 出生年（无年份恒沉底）。 */
function comparatorOf(roster: ActorRoster, sort: ActorSort, dir: SortDir): (a: number, b: number) => number {
  if (sort === 'heat') {
    return dir === 'asc'
      ? (a, b) => roster.popTier[a] - roster.popTier[b] || a - b
      : (a, b) => roster.popTier[b] - roster.popTier[a] || a - b
  }
  if (sort === 'name') {
    return (a, b) => {
      const cmp = collator.compare(roster.names[a] ?? '', roster.names[b] ?? '')
      return (dir === 'asc' ? cmp : -cmp) || a - b
    }
  }
  return (a, b) => {
    const ya = roster.bdYear[a]
    const yb = roster.bdYear[b]
    if (!ya || !yb) {
      // 生日未收录的人不参与年份排序：无论升序降序都沉底
      if (ya !== yb) return ya ? -1 : 1
      return roster.popTier[b] - roster.popTier[a] || a - b
    }
    return (dir === 'asc' ? ya - yb : yb - ya) || roster.popTier[b] - roster.popTier[a] || a - b
  }
}

/** 某种排序 + 方向下的行号序列，惰性计算并缓存。 */
export function orderOf(roster: ActorRoster, sort: ActorSort, dir: SortDir): Int32Array {
  const key = `${sort}:${dir}`
  const cached = roster.orders[key]
  if (cached) return cached
  const order = Int32Array.from({ length: roster.n }, (_, i) => i)
  order.sort(comparatorOf(roster, sort, dir))
  roster.orders[key] = order
  return order
}

/* ---------------------------------------------------------------- 年龄 */

/**
 * 年龄（用于年龄段筛选）：在世按今天算周岁；已故按享年（忌年 − 生年，生日未到再减一）。
 * 生日未收录返回 -1（不命中任何年龄段）。
 */
export function actorAge(roster: ActorRoster, row: number, today: Date): number {
  const by = roster.bdYear[row]
  if (!by) return -1
  const dy = roster.ddYear[row]
  if (dy) {
    const dm = roster.ddMonth[row]
    const dd = roster.ddDay[row]
    const before = dm < roster.bdMonth[row] || (dm === roster.bdMonth[row] && dd < roster.bdDay[row])
    return dy - by - (before ? 1 : 0)
  }
  const tm = today.getMonth() + 1
  const td = today.getDate()
  const before = tm < roster.bdMonth[row] || (tm === roster.bdMonth[row] && td < roster.bdDay[row])
  return today.getFullYear() - by - (before ? 1 : 0)
}

/* ---------------------------------------------------------------- 别名索引（首次搜索时构建） */

export interface AliasIndex {
  /** 归一化后的检索词（姓名 + 别名），与 rows 一一对应。 */
  terms: string[]
  rows: Int32Array
  /** 每行在 aliases 池中的起始下标（长度 n + 1）。 */
  aliasStart: Int32Array
  /** 别名原始文本池（按行序展开）。 */
  aliases: string[]
}

export function buildAliasIndex(roster: ActorRoster, aliasPool: string[]): AliasIndex {
  const n = roster.n
  const aliasStart = new Int32Array(n + 1)
  for (let i = 0; i < n; i++) aliasStart[i + 1] = aliasStart[i] + roster.akaCount[i]
  // 池子理论长度 = akaCount 之和；防御性截断，避免坏数据越界
  const aliases = aliasPool.length > aliasStart[n] ? aliasPool.slice(0, aliasStart[n]) : aliasPool

  const total = n + aliasStart[n]
  const terms: string[] = new Array(total)
  const rows = new Int32Array(total)
  let k = 0
  for (let i = 0; i < n; i++) {
    const nt = normTerm(roster.names[i] ?? '')
    if (nt) {
      terms[k] = nt
      rows[k++] = i
    }
    const end = aliasStart[i + 1]
    for (let j = aliasStart[i]; j < end; j++) {
      const at = normTerm(aliases[j] ?? '')
      if (at) {
        terms[k] = at
        rows[k++] = i
      }
    }
  }
  // 实际可能少于预估（空姓名/空别名被跳过），按实际长度截断
  return { terms: terms.slice(0, k), rows: rows.slice(0, k), aliasStart, aliases }
}

export function aliasesOf(index: AliasIndex | null, row: number): string[] {
  if (!index) return []
  return index.aliases.slice(index.aliasStart[row], index.aliasStart[row + 1])
}

/**
 * 姓名 / 别名检索：整串归一化后对词条打分（完全相等 < 前缀 < 词首 < 包含），
 * 同一人取最高分，命中按分数 → 热度档 → person_id 排序。113k 人一次全表扫约几毫秒。
 */
export function searchActorRows(roster: ActorRoster, index: AliasIndex, rawQuery: string, limit = 300): Int32Array {
  const q = normTerm(rawQuery)
  if (!q) return new Int32Array(0)
  const best = new Map<number, number>()
  const { terms, rows } = index
  for (let i = 0; i < terms.length; i++) {
    const t = terms[i]
    if (t.length < q.length) continue
    let score: number
    if (t === q) score = 0
    else if (t.startsWith(q)) score = 1
    else {
      const at = t.indexOf(q)
      if (at < 0) continue
      score = at > 0 && t.charCodeAt(at - 1) === 32 ? 2 : 3
    }
    const r = rows[i]
    const prev = best.get(r)
    if (prev === undefined || score < prev) best.set(r, score)
  }
  const hits = Array.from(best.entries())
  hits.sort(
    (a, b) =>
      a[1] - b[1] ||
      roster.popTier[b[0]] - roster.popTier[a[0]] ||
      a[0] - b[0]
  )
  const out = new Int32Array(Math.min(hits.length, limit))
  for (let i = 0; i < out.length; i++) out[i] = hits[i][0]
  return out
}

/* ---------------------------------------------------------------- 筛选 */

export interface RosterFilter {
  dept: DeptGroup
  adult: ActorAdult
  heat: ActorHeat
  age: ActorAge
  gender: ActorGender
  /** 出生地「含」：country 英文名列表，多个取并集；空 = 不限 */
  include: readonly string[]
  /** 出生地「剔除」：country 英文名列表 */
  exclude: readonly string[]
  q: string
  index: AliasIndex | null
  sort: ActorSort
  dir: SortDir
}

function countryMask(roster: ActorRoster, codes: readonly string[]): Uint8Array {
  const mask = new Uint8Array(roster.meta.countries.length)
  for (const code of codes) {
    const idx = roster.meta.countries.indexOf(code)
    if (idx > 0) mask[idx] = 1
  }
  return mask
}

/**
 * 按当前条件产出有序行号列表：
 * - 各维度之间取交集；出生地「含」内部取并集（点美国、再点香港 = 美国 ∪ 香港），「剔」把该地区排除；
 * - 姓名 / 别名检索先定命中集合，再按所选排序项与方向排；
 * - 未选任何维度且无检索时直接返回排序数组本身（零拷贝）。
 */
export function filterActorRows(roster: ActorRoster, filter: RosterFilter, today: Date = new Date()): Int32Array {
  const included = countryMask(roster, filter.include)
  const excluded = countryMask(roster, filter.exclude)
  const hasInclude = filter.include.length > 0
  const hasPlace = hasInclude || filter.exclude.length > 0
  const narrowed = !!(
    filter.dept ||
    filter.adult ||
    filter.heat ||
    filter.age ||
    filter.gender ||
    hasPlace
  )

  const matchesRow = (row: number): boolean => {
    const st = roster.meta.states[roster.state[row]]
    if (filter.dept && deptGroupOf(st.dept) !== filter.dept) return false
    if (!adultMatches(!!st.adult, filter.adult)) return false
    if (filter.gender && genderOf(roster, st) !== filter.gender) return false
    if (!heatMatches(roster.popTier[row], filter.heat)) return false
    if (filter.age && !ageMatches(actorAge(roster, row, today), filter.age)) return false
    if (hasPlace) {
      const c = roster.countryIdx[row]
      if (c && excluded[c]) return false
      if (hasInclude && (!c || !included[c])) return false
    }
    return true
  }

  const query = filter.q.trim()
  if (query) {
    if (!filter.index) return new Int32Array(0)
    const hits = searchActorRows(roster, filter.index, query, 400)
    const kept = narrowed ? hits.filter(matchesRow) : hits
    if (kept.length <= 1) return kept
    // 检索命中同样服从排序按钮（默认热度降序）；先拷一份再排，不动检索的原数组
    const sorted = kept.slice()
    sorted.sort(comparatorOf(roster, filter.sort, filter.dir))
    return sorted
  }

  const order = orderOf(roster, filter.sort, filter.dir)
  if (!narrowed) return order
  const out = new Int32Array(roster.n)
  let k = 0
  for (let i = 0; i < order.length; i++) {
    const row = order[i]
    if (matchesRow(row)) out[k++] = row
  }
  return out.subarray(0, k)
}
