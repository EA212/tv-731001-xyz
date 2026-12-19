/**
 * 相似影片契约与请求层：基于 TMDB recommendations。
 *
 * 与 /api/film-detail 同源，密钥与 TMDB 细节都在服务端（/api/film-similar），
 * 客户端只传片名。字段与 cloud-functions/api/film-similar.js 的 mapSimilar 对应。
 */
import { fetchJson } from './api'
import { createCachedResource } from './cache/request-cache'

export interface SimilarFilm {
  id: number
  title: string
  year: string
  voteAverage: number
  poster: string | null
  overview: string
}

export interface SimilarResult {
  query: string
  sourceTitle: string
  films: SimilarFilm[]
}

const SIMILAR_TTL = 30 * 60_000

/** 会话内共享缓存：同一片名反复展开相似推荐不重复请求。 */
export const filmSimilarResource = createCachedResource<SimilarResult>({
  ttl: SIMILAR_TTL,
  maxEntries: 200,
  load: name =>
    fetchJson<SimilarResult>(
      `/api/film-similar?name=${encodeURIComponent(name)}`,
      undefined,
      { headers: { accept: 'application/json' } }
    )
})
