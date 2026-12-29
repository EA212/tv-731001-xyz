import {
  DEFAULT_TMDB_POSTER_SIZE,
  TMDB_POSTER_SIZES,
  type TmdbPosterSize
} from '../tmdb'
import type { ImageLoadMode, ImageSource } from './types'

/**
 * 支持独立配置加载策略与图源的场景注册表。
 * 新增场景只需在这里补一条：设置面板与偏好默认值会自动跟随，无需改其他代码。
 */
export type ImageScene = 'hot' | 'detail' | 'similar' | 'search' | 'gems'
export type ImageSourceScene = 'hot' | 'detail' | 'similar' | 'search' | 'gems'

export interface ImageSceneDefinition {
  id: ImageScene
  /** 设置面板里的分组标题。 */
  label: string
  /** 默认策略：统一直接出大图。 */
  defaultMode: ImageLoadMode
  /** 提供默认图源的场景，设置面板会展示独立的「图片源」选项。 */
  defaultSource?: ImageSource
  /** 需要选择影片信息数据源的场景，设置面板会展示「详情数据源」。 */
  profileSource?: boolean
  /** 归属分组：同组场景在设置面板折叠在同一个父分组下（如「影展」）。不填为独立分组。 */
  group?: 'expo'
}

export const IMAGE_SCENES: readonly ImageSceneDefinition[] = [
  { id: 'hot', label: '首页榜单', defaultMode: 'direct', defaultSource: 'tmdb', profileSource: true },
  { id: 'detail', label: '影片详情', defaultMode: 'direct', defaultSource: 'vod', profileSource: true },
  { id: 'similar', label: '相似推荐', defaultMode: 'direct', defaultSource: 'tmdb', profileSource: true },
  { id: 'search', label: '搜索结果', defaultMode: 'direct', defaultSource: 'vod', profileSource: true },
  // 影展栏目：数据本身来自 TMDb（海报/简介随快照带回），默认 TMDB 图源与 TMDB 详情，切图床/采集站走既有缓存查询
  { id: 'gems', label: '冷门佳片', defaultMode: 'direct', defaultSource: 'tmdb', profileSource: true, group: 'expo' }
]

export const IMAGE_LOAD_MODE_OPTIONS: readonly { value: ImageLoadMode; label: string }[] = [
  { value: 'direct', label: '直接出大图' },
  { value: 'progressive', label: '先小图后大图' }
]

export const IMAGE_SOURCE_OPTIONS: readonly { value: ImageSource; label: string }[] = [
  { value: 'vod', label: '图床' },
  { value: 'tmdb', label: 'TMDB' }
]

export const DEFAULT_IMAGE_LOAD_MODES = Object.fromEntries(
  IMAGE_SCENES.map(scene => [scene.id, scene.defaultMode])
) as Record<ImageScene, ImageLoadMode>

export const DEFAULT_IMAGE_SOURCES = Object.fromEntries(
  IMAGE_SCENES.filter(scene => scene.defaultSource).map(scene => [scene.id, scene.defaultSource])
) as Record<ImageSourceScene, ImageSource>

export const IMAGE_SIZE_OPTIONS: readonly { value: TmdbPosterSize; label: string }[] =
  TMDB_POSTER_SIZES.map(size => ({ value: size, label: size === 'original' ? '原图' : size }))

export const DEFAULT_IMAGE_SIZES = Object.fromEntries(
  IMAGE_SCENES.filter(scene => scene.defaultSource).map(scene => [scene.id, DEFAULT_TMDB_POSTER_SIZE])
) as Record<ImageSourceScene, TmdbPosterSize>
