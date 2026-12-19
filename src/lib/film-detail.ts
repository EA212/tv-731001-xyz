/**
 * 影片档案契约与请求层：全站复用的 TMDB 影片详情数据源。
 *
 * 密钥与 TMDB 细节都在服务端（/api/film-detail），客户端只传片名。
 * 字段与 cloud-functions/api/film-detail.js 的 mapFilm 一一对应。
 */
import { fetchJson } from './api'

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

/** 请求影片档案；调用方负责传入 signal 以取消竞态请求。 */
export function fetchFilm(name: string, signal?: AbortSignal): Promise<FilmDetail> {
  return fetchJson<FilmDetail>(
    `/api/film-detail?name=${encodeURIComponent(name)}`,
    signal,
    { headers: { accept: 'application/json' } }
  )
}
