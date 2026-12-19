import type { ImageLoadMode } from './types'

/**
 * 支持独立配置加载策略的场景注册表。
 * 新增场景只需在这里补一条：设置面板与偏好默认值会自动跟随，无需改其他代码。
 */
export type ImageScene = 'poster' | 'search'

export interface ImageSceneDefinition {
  id: ImageScene
  /** 设置面板里展示的标题。 */
  label: string
  /** 默认策略：统一直接出大图。 */
  defaultMode: ImageLoadMode
}

export const IMAGE_SCENES: readonly ImageSceneDefinition[] = [
  { id: 'poster', label: '影片详情与相似推荐的海报', defaultMode: 'direct' },
  { id: 'search', label: '搜索结果的海报', defaultMode: 'direct' }
]

export const IMAGE_LOAD_MODE_OPTIONS: readonly { value: ImageLoadMode; label: string }[] = [
  { value: 'direct', label: '直接出大图' },
  { value: 'progressive', label: '先小图后大图' }
]

export const DEFAULT_IMAGE_LOAD_MODES = Object.fromEntries(
  IMAGE_SCENES.map(scene => [scene.id, scene.defaultMode])
) as Record<ImageScene, ImageLoadMode>
