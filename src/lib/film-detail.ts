/**
 * 影片档案契约：全站复用的 TMDB 影片详情数据结构。
 *
 * 密钥与 TMDB 细节都在服务端（/api/film-detail），客户端只传片名。
 * 字段与 cloud-functions/api/film-detail.js 的 mapFilm 一一对应。
 */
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
