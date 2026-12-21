/** TMDB 详情 → FilmProfile：只做契约对齐，不改变原有字段语义。 */
import type { FilmDetail } from '../film-detail'
import type { FilmProfile } from './types'

/** 允许只拿到部分字段（相似推荐已带回片名/年份/评分/简介/封面），缺失项给安全默认值。 */
export function tmdbToProfile(film: Partial<FilmDetail>, name: string): FilmProfile {
  return {
    query: name,
    source: 'tmdb',
    title: film.title || name,
    originalTitle: film.originalTitle ?? '',
    year: film.year ?? '',
    runtime: film.runtime ?? 0,
    voteAverage: film.voteAverage ?? 0,
    genres: film.genres ?? [],
    countries: film.countries ?? [],
    languages: film.languages ?? [],
    overview: film.overview ?? '',
    director: film.director ?? [],
    cast: film.cast ?? [],
    cinematography: film.cinematography ?? [],
    music: film.music ?? [],
    collection: film.collection ?? null,
    companies: film.companies ?? [],
    keywords: film.keywords ?? [],
    tagline: film.tagline ?? '',
    imdbId: film.imdbId ?? '',
    remarks: '',
    poster: film.poster ?? null,
    backdrop: film.backdrop ?? null
  }
}
