import { fetchJson } from './api'
import { createCachedResource } from './cache/request-cache'
import type { SearchResult } from './types'

export interface FilmSearchResponse {
  list?: SearchResult[]
}

const SEARCH_TTL = 30 * 60_000

/** 片名搜索：详情解析与图床海报共用同一份缓存，同一关键词只请求一次。 */
export const filmSearchResource = createCachedResource<FilmSearchResponse>({
  ttl: SEARCH_TTL,
  maxEntries: 200,
  load: query =>
    fetchJson<FilmSearchResponse>(`/api/search?wd=${encodeURIComponent(query)}`)
})
