/** 影片档案统一契约：采集站与 TMDB 两种来源都映射成这一份结构，展示层无需感知来源。 */

export type FilmProfileSource = 'vod' | 'tmdb'

/** 支持独立选择详情数据源的场景，与设置面板分组一一对应。 */
export type FilmProfileScene = 'hot' | 'detail' | 'similar' | 'search' | 'gems'

/** 采集站原始字段（已清洗、限长），由搜索结果按片名聚合而来。 */
export interface VodFields {
  year?: string
  score?: string
  class?: string
  actor?: string
  director?: string
  area?: string
  lang?: string
  content?: string
  remarks?: string
}

export interface FilmProfile {
  query: string
  source: FilmProfileSource
  title: string
  originalTitle: string
  year: string
  runtime: number
  voteAverage: number
  genres: string[]
  countries: string[]
  languages: string[]
  overview: string
  director: string[]
  cast: string[]
  cinematography: string[]
  music: string[]
  collection: string | null
  companies: string[]
  keywords: string[]
  tagline: string
  imdbId: string
  remarks: string
  poster: string | null
  backdrop: string | null
}
