/**
 * 机佬演员的 URL 查询状态（与片库筛选同一套路：URL 是唯一状态源，默认值不写参）。
 * 放在独立小文件里且不依赖任何数据模块：client.tsx（不加载演员数据包）与 actors 场景共用同一份取值规则。
 */
export type ActorDept = '' | 'acting' | 'directing' | 'writing' | 'crew'
/** 是否成人：'' = 不限，'yes' = 仅成人，'no' = 仅非成人（aadult） */
export type ActorAdult = '' | 'yes' | 'no'
/**
 * 热度档位（aheat）：与数据包 popTier 0..8 一一对应（8 顶级 / 7 超高 / 6 很高 / 5 高 / 4 中 / 3 中低 / 2 低 / 1 极低 / 0 无），'' = 不限。
 * 标签见 lib/actors/options.ts 的 HEAT_OPTIONS（与 manifest.enums.popTiers.labels 同序）。
 */
export type ActorHeat = '' | '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8'
/** 年龄段（aage）：在世按周岁、已故按享年；'' = 不限 */
export type ActorAge = '' | 'u30' | '30-44' | '45-59' | '60-74' | '75+'
/** 性别（agender）：取值与数据包 gender 枚举一一对应；'' = 不限 */
export type ActorGender = '' | 'male' | 'female' | 'non_binary' | 'not_specified'
export type ActorSort = 'heat' | 'name' | 'year'
export type SortDir = 'asc' | 'desc'

/** 各排序项首次选中时的默认方向：热度最高在前、姓名 A→Z、出生年最新在前。 */
export const ACTOR_SORT_DEFAULT_DIR: Record<ActorSort, SortDir> = {
  heat: 'desc',
  name: 'asc',
  year: 'desc'
}

export interface ActorQuery {
  /** 姓名 / 别名检索词（aq） */
  q: string
  /** 职业分组：'' = 全部影人（adept） */
  dept: ActorDept
  /** 是否成人（aadult） */
  adult: ActorAdult
  /** 热度档位（aheat） */
  heat: ActorHeat
  /** 年龄段（aage） */
  age: ActorAge
  /** 性别（agender） */
  gender: ActorGender
  /** 出生地「含」（ac，英文国家名逗号分隔）：多个取并集，空 = 不限 */
  include: string[]
  /** 出生地「剔除」（ax，英文国家名逗号分隔）：从结果里排除 */
  exclude: string[]
  /** 排序项（asort）：heat 默认不写参 */
  sort: ActorSort
  /** 排序方向（adir）：等于该项默认方向时不写参 */
  dir: SortDir
  /** 打开的人物档案 person_id（aid）；0 = 未打开 */
  aid: number
  /** 演员搜索层是否展开（as=1）：与首页搜索层 s=1 同构，搜索对象限定为演员 */
  sopen: boolean
}

export const DEFAULT_ACTOR_QUERY: ActorQuery = {
  q: '',
  dept: '',
  adult: '',
  heat: '',
  age: '',
  gender: '',
  include: [],
  exclude: [],
  sort: 'heat',
  dir: ACTOR_SORT_DEFAULT_DIR.heat,
  aid: 0,
  sopen: false
}

const DEPTS: readonly string[] = ['', 'acting', 'directing', 'writing', 'crew']
const ADULTS: readonly string[] = ['', 'yes', 'no']
const HEATS: readonly string[] = ['', '0', '1', '2', '3', '4', '5', '6', '7', '8']
const AGES: readonly string[] = ['', 'u30', '30-44', '45-59', '60-74', '75+']
const GENDERS: readonly string[] = ['', 'male', 'female', 'non_binary', 'not_specified']
const SORTS: readonly string[] = ['heat', 'name', 'year']

/** 出生地一次最多记多少个（含 / 剔各自上限）：防止超长 URL，也防止误粘一大串。 */
const PLACE_PICK_MAX = 24
const PLACE_CODE_MAX = 48

function pick<T extends string>(list: readonly string[], raw: string | null, fallback: T): T {
  return raw !== null && list.includes(raw) ? (raw as T) : fallback
}

function parsePlaces(raw: string | null): string[] {
  if (!raw) return []
  const out: string[] = []
  for (const part of raw.split(',')) {
    const code = part.trim().slice(0, PLACE_CODE_MAX)
    if (code && !out.includes(code)) out.push(code)
    if (out.length >= PLACE_PICK_MAX) break
  }
  return out
}

export function parseActorQuery(params: URLSearchParams | { get(name: string): string | null }): ActorQuery {
  const sort = pick<ActorSort>(SORTS, params.get('asort'), 'heat')
  const dirRaw = params.get('adir')
  const dir: SortDir = dirRaw === 'asc' || dirRaw === 'desc' ? dirRaw : ACTOR_SORT_DEFAULT_DIR[sort]
  const include = parsePlaces(params.get('ac'))
  // 同一地区不会既勾选又剔除：两处都出现时以剔除为准
  const exclude = parsePlaces(params.get('ax')).filter(code => !include.includes(code))
  const aid = Number.parseInt(params.get('aid') ?? '', 10)
  return {
    q: (params.get('aq') ?? '').trim().slice(0, 60),
    dept: pick<ActorDept>(DEPTS, params.get('adept'), ''),
    adult: pick<ActorAdult>(ADULTS, params.get('aadult'), ''),
    heat: pick<ActorHeat>(HEATS, params.get('aheat'), ''),
    age: pick<ActorAge>(AGES, params.get('aage'), ''),
    gender: pick<ActorGender>(GENDERS, params.get('agender'), ''),
    include: exclude.length ? include.filter(code => !exclude.includes(code)) : include,
    exclude,
    sort,
    dir,
    aid: Number.isFinite(aid) && aid > 0 && aid < 2 ** 24 ? Math.floor(aid) : 0,
    sopen: params.get('as') === '1'
  }
}

/** 关片库 / 切版块时一次性清掉的演员状态参。 */
export const ACTOR_PARAM_KEYS = [
  'aq',
  'adept',
  'aadult',
  'aheat',
  'aage',
  'agender',
  'ac',
  'ax',
  'asort',
  'adir',
  'aid',
  'as'
] as const
