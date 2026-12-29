import type { FilmProfileScene, FilmProfileSource } from './types'

export const FILM_PROFILE_SOURCE_OPTIONS: readonly { value: FilmProfileSource; label: string }[] = [
  { value: 'vod', label: '采集站' },
  { value: 'tmdb', label: 'TMDB' }
]

export const FILM_PROFILE_SCENES: readonly FilmProfileScene[] = ['hot', 'detail', 'similar', 'search', 'gems']

export const DEFAULT_PROFILE_SOURCES: Record<FilmProfileScene, FilmProfileSource> = {
  // 首页榜单数据本身来自 TMDB，默认同源，避免卡片标 TMDB 而放大镜却显示采集站
  hot: 'tmdb',
  detail: 'vod',
  similar: 'vod',
  search: 'vod',
  // 影展·冷门佳片：快照自带 TMDb 简介，默认同源零请求；切采集站再按片名查既有 vodLookup
  gems: 'tmdb'
}
