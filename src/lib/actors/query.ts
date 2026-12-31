/**
 * 机佬演员的 URL 查询状态（与片库筛选同一套路：URL 是唯一状态源，默认值不写参）。
 * 放在独立小文件里，client.tsx（不加载演员数据包）与 actors 场景共用同一份取值规则。
 */
import type { ActorSort } from './roster'

export type ActorDept = '' | 'acting' | 'directing' | 'writing' | 'crew'

export interface ActorQuery {
  /** 姓名 / 别名检索词（URL 的 aq） */
  q: string
  /** 职业分组：'' = 全部影人（adept） */
  dept: ActorDept
  /** 地区（ac）：数据包里的国家英文名（如 USA / Japan）；'' = 全部地区 */
  country: string
  /** 排序（asort）：heat 默认不写参 */
  sort: ActorSort
  /** 打开的人物档案 person_id（aid）；0 = 未打开 */
  aid: number
}

export const DEFAULT_ACTOR_QUERY: ActorQuery = {
  q: '',
  dept: '',
  country: '',
  sort: 'heat',
  aid: 0
}

const DEPTS: ActorDept[] = ['', 'acting', 'directing', 'writing', 'crew']
const SORTS: ActorSort[] = ['heat', 'name', 'year']

export function parseActorQuery(params: URLSearchParams | { get(name: string): string | null }): ActorQuery {
  const dept = params.get('adept') ?? ''
  const sort = params.get('asort') ?? ''
  const aid = Number.parseInt(params.get('aid') ?? '', 10)
  return {
    q: (params.get('aq') ?? '').trim().slice(0, 60),
    dept: (DEPTS as string[]).includes(dept) ? (dept as ActorDept) : '',
    country: (params.get('ac') ?? '').trim().slice(0, 48),
    sort: (SORTS as string[]).includes(sort) ? (sort as ActorSort) : 'heat',
    aid: Number.isFinite(aid) && aid > 0 && aid < 2 ** 24 ? Math.floor(aid) : 0
  }
}

/** 关片库 / 切版块时一次性清掉的演员状态参。 */
export const ACTOR_PARAM_KEYS = ['aq', 'adept', 'ac', 'asort', 'aid'] as const
