/** 片名搜索的响应契约：搜索结果与「按片名兜底解析线路」共用同一份数据。 */
import type { SearchResult } from './types'

export interface FilmSearchResponse {
  list?: SearchResult[]
}
