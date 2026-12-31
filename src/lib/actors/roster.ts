/**
 * 机佬演员花名册（Layer 0 · 纯数据）：把 core + names 列式数组整理成可筛选 / 可排序的视图，
 * 以及按需派生的别名搜索索引（不落盘，运行时由 names + aliases 构建）。
 */
import type { CoreColumns, CoreMeta } from './decode'
import { deptGroupOf, normTerm, type DeptGroup } from './format'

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
  akaCount: number
}

export interface CountryStat {
  idx: number
  code: string
  label: string
  count: number
}

export type ActorSort = 'heat' | 'name' | 'year'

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
  /** 行号按热度排序（popTier 降序，同档保持 person_id 升序）——热度榜与默认名册顺序。 */
  heat: Int32Array
  deptCounts: Record<Exclude<DeptGroup, ''> | 'all', number>
  countryCounts: Int32Array
  topCountries: CountryStat[]
  /** 排序数组惰性缓存（首次切到「姓名 / 出生年份」才计算）。 */
  byName: Int32Array | null
  byYear: Int32Array | null
}

export function buildRoster(core: CoreColumns, names: string[]): ActorRoster {
  const { meta, ids, popTier, state, states } = { ...core, states: core.meta.states }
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
    ids,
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
    byName: null,
    byYear: null
  }
}

/** 取一行的展示对象。 */
export function actorAt(roster: ActorRoster, row: number): ActorItem {
  const st = roster.meta.states[roster.state[row]]
  return {
    row,
    id: roster.ids[row],
    name: roster.names[row] ?? '',
    gender: st.gender,
    dept: st.dept,
    adult: !!st.adult,
    tier: roster.popTier[row],
    bdY: roster.bdYear[row],
    bdM: roster.bdMonth[row],
    bdD: roster.bdDay[row],
    ddY: roster.ddYear[row],
    ddM: roster.ddMonth[row],
    ddD: roster.ddDay[row],
    pobIdx: roster.pobIndex[row],
    countryIdx: roster.countryIdx[row],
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

/** 国家代码（URL 的 ac，如 USA / Japan）→ 国家下标；未知返回 0。 */
export function countryIdxOfCode(roster: ActorRoster, code: string): number {
  if (!code) return 0
  return roster.meta.countries.indexOf(code)
}

/* ---------------------------------------------------------------- 排序数组（惰性） */

const collator = new Intl.Collator('zh-Hans-CN', { sensitivity: 'base', numeric: true })

export function nameOrder(roster: ActorRoster): Int32Array {
  if (roster.byName) return roster.byName
  const order = Int32Array.from({ length: roster.n }, (_, i) => i)
  order.sort((a, b) => collator.compare(roster.names[a] ?? '', roster.names[b] ?? '') || a - b)
  roster.byName = order
  return order
}

export function yearOrder(roster: ActorRoster): Int32Array {
  if (roster.byYear) return roster.byYear
  const order = Int32Array.from({ length: roster.n }, (_, i) => i)
  order.sort(
    (a, b) =>
      roster.bdYear[b] - roster.bdYear[a] ||
      roster.popTier[b] - roster.popTier[a] ||
      a - b
  )
  roster.byYear = order
  return order
}

export function orderOf(roster: ActorRoster, sort: ActorSort): Int32Array {
  if (sort === 'name') return nameOrder(roster)
  if (sort === 'year') return yearOrder(roster)
  return roster.heat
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
  countryIdx: number
  q: string
  index: AliasIndex | null
  sort: ActorSort
}

/** 按当前条件产出有序行号列表（名字/别名检索命中集合 ∩ 职业 ∩ 地区，保持排序）。 */
export function filterActorRows(roster: ActorRoster, filter: RosterFilter): Int32Array {
  const query = filter.q.trim()
  if (query) {
    if (!filter.index) return new Int32Array(0)
    const hits = searchActorRows(roster, filter.index, query, 400)
    if (!filter.dept && !filter.countryIdx) return hits
    return hits.filter(row => matches(roster, row, filter.dept, filter.countryIdx))
  }
  const order = orderOf(roster, filter.sort)
  if (!filter.dept && !filter.countryIdx) return order
  const out = new Int32Array(roster.n)
  let k = 0
  for (let i = 0; i < order.length; i++) {
    const row = order[i]
    if (matches(roster, row, filter.dept, filter.countryIdx)) out[k++] = row
  }
  return out.subarray(0, k)
}

function matches(roster: ActorRoster, row: number, dept: DeptGroup, countryIdx: number): boolean {
  if (dept && deptGroupOf(roster.meta.states[roster.state[row]].dept) !== dept) return false
  if (countryIdx && roster.countryIdx[row] !== countryIdx) return false
  return true
}
