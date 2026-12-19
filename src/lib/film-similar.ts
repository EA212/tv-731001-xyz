/**
 * 相似影片契约与请求层：基于 TMDB recommendations。
 *
 * 与 /api/film-detail 同源，密钥与 TMDB 细节都在服务端（/api/film-similar），
 * 客户端只传片名。字段与 cloud-functions/api/film-similar.js 的 mapSimilar 对应。
 */
import { fetchJson } from './api'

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

/** 请求相似影片；调用方负责传入 signal 以取消竞态请求。 */
export function fetchSimilar(name: string, signal?: AbortSignal): Promise<SimilarResult> {
  return fetchJson<SimilarResult>(
    `/api/film-similar?name=${encodeURIComponent(name)}`,
    signal,
    { headers: { accept: 'application/json' } }
  )
}
