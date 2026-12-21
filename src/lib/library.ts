/** 片库数据层：类型契约、筛选配置、请求与会话缓存。与视图无关。 */
import { fetchJson } from './api'
import { LIB_GROUPS, LIB_TYPES } from '../../cloud-functions/_lib/library-map.js'
import type { Source } from './types'

export interface LibraryFilm {
  name: string
  year: string
  area: string
  genre: string
  score: string
  remarks: string
  pic: string
  sources: Source[]
}

export interface LibraryPage {
  list: LibraryFilm[]
  page: number
  pagecount: number
  total: number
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

const PREFIX = 'jilaotv:lib:v1:'
const TTL = 10 * 60_000

const cacheKey = (q: LibraryQuery) => `${PREFIX}${q.type}:${q.year}:${q.area}:${q.pg}`

function readCache(q: LibraryQuery): LibraryPage | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(cacheKey(q))
    if (!raw) return null
    const entry = JSON.parse(raw) as { at: number; data: LibraryPage }
    if (Date.now() - entry.at > TTL) {
      window.sessionStorage.removeItem(cacheKey(q))
      return null
    }
    return entry.data
  } catch {
    return null
  }
}

function writeCache(q: LibraryQuery, data: LibraryPage): void {
  try {
    window.sessionStorage.setItem(cacheKey(q), JSON.stringify({ at: Date.now(), data }))
  } catch {
    /* 隐私模式或配额满：缓存失败不影响功能 */
  }
}

/** 拉一页片库；同参 10 分钟内命中会话缓存，来回切筛选不重复打上游。 */
export async function fetchLibrary(q: LibraryQuery, signal?: AbortSignal): Promise<LibraryPage> {
  const cached = readCache(q)
  if (cached) return cached

  const params = new URLSearchParams({ type: q.type, pg: String(q.pg) })
  if (q.year) params.set('year', q.year)
  if (q.area) params.set('area', q.area)

  const data = await fetchJson<LibraryPage & { error?: string }>(
    `/api/library?${params}`,
    signal
  )
  if (data.error) throw new Error(data.error)
  writeCache(q, data)
  return data
}
