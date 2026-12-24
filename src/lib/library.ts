/** 片库数据层：类型契约、筛选配置与取数入口。与视图无关。 */
import { RESOURCES } from './cache'
import { buildLibraryKey } from './cache/key'
import { LIB_GROUPS, LIB_TYPES } from '../../cloud-functions/_lib/library-map.js'
import type { Source } from './types'
import type { VodFields } from './film-profile/types'

export interface LibraryFilm {
  name: string
  year: string
  area: string
  genre: string
  score: string
  remarks: string
  /** 剧情简介（列表接口透传的纯文本，最长 300 字；缺失为空串） */
  overview: string
  pic: string
  sources: Source[]
}

/**
 * 顶栏小字：把片库数据的服务器生成时刻说成人话。
 * 数据来自 /api/library 的 cachedAt / cacheAge（24 小时镜像，命中即不再重打采集站）。
 */
export function describeLibraryAge(age: { minutes: number }): string {
  const mins = Math.max(0, Math.round(age.minutes || 0))
  if (mins < 1) return '刚刚更新'
  if (mins < 60) return `${mins} 分钟前`
  const hours = Math.floor(mins / 60)
  return hours < 24 ? `${hours} 小时前` : '1 天前'
}

export interface LibraryPage {
  list: LibraryFilm[]
  page: number
  pagecount: number
  total: number
  /** 这份片单在服务器里的生成时刻（镜像/聚合都带）；顶栏小字用来显示「数据 X 分钟前」。 */
  cachedAt?: string
  /** 距生成过了多少分钟；0 表示这次就是刚聚合的。 */
  cacheAge?: number
}

/** 一个筛选条件一条缓存条目，内部按页号存已取到的页。 */
export interface LibraryPages {
  pages: Record<number, LibraryPage>
}

/**
 * 片库条目 → 采集站档案字段：横屏卡与放大镜共用同一份已取到的数据成档，
 * 放大镜不再按片名重新查采集站/TMDB，也不会产生与列表重复的缓存条目。
 */
export function libraryFilmToVodFields(film: LibraryFilm): VodFields {
  return {
    year: film.year,
    score: film.score,
    class: film.genre,
    area: film.area,
    remarks: film.remarks,
    content: film.overview
  }
}

export interface LibraryQuery {
  type: string
  year: string
  area: string
  pg: number
}

export const DEFAULT_QUERY: LibraryQuery = { type: 'latest', year: '', area: '', pg: 1 }

/** 分组与子分类标签：与服务端映射同一来源，两边永不漂移。 */
const typeLabels = LIB_TYPES as Record<string, { label: string }>
export const TYPE_GROUPS: { id: string; label: string; types: { id: string; label: string }[] }[] =
  LIB_GROUPS.map((group: { id: string; label: string; types: string[] }) => ({
    id: group.id,
    label: group.label,
    types: group.types.map(id => ({ id, label: typeLabels[id].label }))
  }))

/** 年份从当前年往前给十年，再收进「更早」档。 */
export const YEAR_OPTIONS: string[] = (() => {
  const now = new Date().getFullYear()
  return Array.from({ length: 10 }, (_, i) => String(now - i))
})()

export const AREA_OPTIONS = ['大陆', '美国', '韩国', '日本', '英国', '泰国', '台湾', '香港', '印度']

/**
 * 拉一页片库。
 *
 * 先走标准读取：fresh 直返、stale 先回显并在后台刷新；
 * 条目存在但还没这一页时必须强制回源——否则内核会把「条目存在」当成「数据已齐」。
 */
export async function fetchLibrary(q: LibraryQuery, signal?: AbortSignal): Promise<LibraryPage> {
  const resource = q.type === 'latest' ? RESOURCES.libraryLatest : RESOURCES.libraryPage
  const key = buildLibraryKey(q)

  const cached = await resource.load(key, { signal })
  const known = cached?.pages[q.pg]
  if (known) return known

  const refreshed = await resource.refresh(key, { signal })
  const page = refreshed?.pages[q.pg]
  if (!page) throw new Error('片库暂时没有这一页')
  return page
}
