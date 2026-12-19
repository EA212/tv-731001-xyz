/**
 * 影片档案契约与请求层：全站复用的 TMDB 影片详情数据源。
 *
 * 密钥与 TMDB 细节都在服务端（/api/film-detail），客户端只传片名。
 * 字段与 cloud-functions/api/film-detail.js 的 mapFilm 一一对应。
 */
import { fetchJson } from './api'
import { createCachedResource } from './cache/request-cache'

export interface FilmDetail {
  query: string
  id: number
  title: string
  originalTitle: string
  year: string
  genres: string[]
  countries: string[]
  runtime: number
  collection: string | null
  companies: string[]
  director: string[]
  cinematography: string[]
  music: string[]
  cast: string[]
  keywords: string[]
  languages: string[]
  voteAverage: number
  voteCount: number
  poster: string | null
  backdrop: string | null
  tagline: string
  overview: string
  imdbId: string
}

const FILM_DETAIL_TTL = 30 * 60_000

/** 会话内共享缓存：同一片名反复展开详情不重复请求。 */
export const filmDetailResource = createCachedResource<FilmDetail>({
  ttl: FILM_DETAIL_TTL,
  maxEntries: 200,
  load: name =>
    fetchJson<FilmDetail>(
      `/api/film-detail?name=${encodeURIComponent(name)}`,
      undefined,
      { headers: { accept: 'application/json' } }
    )
})
