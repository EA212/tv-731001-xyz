import type { FilmProfileScene, FilmProfileSource } from './types'

export const FILM_PROFILE_SOURCE_OPTIONS: readonly { value: FilmProfileSource; label: string }[] = [
  { value: 'vod', label: '采集站' },
  { value: 'tmdb', label: 'TMDB' }
]

export const FILM_PROFILE_SCENES: readonly FilmProfileScene[] = ['detail', 'similar', 'search']

export const DEFAULT_PROFILE_SOURCES: Record<FilmProfileScene, FilmProfileSource> = {
  detail: 'vod',
  similar: 'vod',
  search: 'vod'
}
