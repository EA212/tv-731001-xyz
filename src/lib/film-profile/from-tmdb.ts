/** TMDB 详情 → FilmProfile：只做契约对齐，不改变原有字段语义。 */
import type { FilmDetail } from '../film-detail'
import type { FilmProfile } from './types'

export function tmdbToProfile(film: FilmDetail, name: string): FilmProfile {
  return {
    query: name,
    source: 'tmdb',
    title: film.title || name,
    originalTitle: film.originalTitle,
    year: film.year,
    runtime: film.runtime,
    voteAverage: film.voteAverage,
    genres: film.genres,
    countries: film.countries,
    languages: film.languages,
    overview: film.overview,
    director: film.director,
    cast: film.cast,
    cinematography: film.cinematography,
    music: film.music,
    collection: film.collection,
    companies: film.companies,
    keywords: film.keywords,
    tagline: film.tagline,
    imdbId: film.imdbId,
    remarks: '',
    poster: film.poster,
    backdrop: film.backdrop
  }
}
