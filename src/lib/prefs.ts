'use client'

import { createStoredState, useStoredState } from './storage/local-store'
import { STORAGE_KEYS, STORAGE_VERSION } from './storage/keys'
import { DEFAULT_MODEL, resolveModelId } from './models'
import { DEFAULT_IMAGE_LOAD_MODES, IMAGE_SCENES, type ImageScene } from './image-loading/scenes'
import type { ImageLoadMode } from './image-loading/types'

export type ThemePreference = 'dark' | 'light'

/**
 * 详情 / 相似推荐的海报来源，两者独立控制：
 * - vod：采集站图床图片（平时搜影片用的 vod_pic），默认；
 * - tmdb：TMDB 海报（w92 最小档）。
 */
export type ImageSource = 'vod' | 'tmdb'

/** 每个展示场景独立的图床加载策略（仅图床源生效）。 */
export type PosterLoadModes = Record<ImageScene, ImageLoadMode>

/**
 * 策展用的模型。这里只存一个 id，不带任何地址或密钥：
 * 真正的 baseURL / 厂商模型名 / 密钥环境变量名都在服务端白名单里。
 */
export type ModelPreference = string

export interface Preferences {
  theme: ThemePreference
  /** 断点续播开关：只影响是否自动跳转，历史照常记录。 */
  resume: boolean
  /** 默认用平台内置模型，切到 GLM 后走智谱的绑定额度。 */
  model: ModelPreference
  /** 影片详情海报来源，默认采集站图床。 */
  detailImageSource: ImageSource
  /** 相似推荐海报来源，默认采集站图床。 */
  similarImageSource: ImageSource
  /** 各场景独立的图床海报加载方式。 */
  posterLoadModes: PosterLoadModes
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'dark',
  resume: true,
  model: DEFAULT_MODEL,
  detailImageSource: 'vod',
  similarImageSource: 'vod',
  posterLoadModes: { ...DEFAULT_IMAGE_LOAD_MODES }
}

function sanitizeLoadModes(value: unknown, legacyMode?: unknown): PosterLoadModes {
  const modes = { ...DEFAULT_IMAGE_LOAD_MODES }
  // 兼容旧版全局 vodPosterMode：迁移到详情与相似两个场景。
  if (legacyMode === 'progressive' || legacyMode === 'direct') {
    modes.detail = legacyMode
    modes.similar = legacyMode
  }
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  for (const scene of IMAGE_SCENES) {
    const mode = raw[scene.id]
    if (mode === 'progressive' || mode === 'direct') modes[scene.id] = mode
  }
  return modes
}

function sanitizePreferences(value: unknown): Preferences | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  return {
    theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : DEFAULT_PREFERENCES.theme,
    resume: typeof raw.resume === 'boolean' ? raw.resume : DEFAULT_PREFERENCES.resume,
    model: resolveModelId(raw.model),
    // 老数据缺字段时补默认值，无需升版本号。
    detailImageSource: raw.detailImageSource === 'tmdb' ? 'tmdb' : 'vod',
    similarImageSource: raw.similarImageSource === 'tmdb' ? 'tmdb' : 'vod',
    posterLoadModes: sanitizeLoadModes(raw.posterLoadModes, raw.vodPosterMode)
  }
}

export const preferencesStore = createStoredState<Preferences>({
  key: STORAGE_KEYS.preferences,
  version: STORAGE_VERSION,
  fallback: DEFAULT_PREFERENCES,
  sanitize: sanitizePreferences
})

export function setTheme(theme: ThemePreference): void {
  preferencesStore.set(prev => (prev.theme === theme ? prev : { ...prev, theme }))
}

export function setModel(model: ModelPreference): void {
  preferencesStore.set(prev => (prev.model === model ? prev : { ...prev, model }))
}

export function setResume(enabled: boolean): void {
  preferencesStore.set(prev => (prev.resume === enabled ? prev : { ...prev, resume: enabled }))
}

export function setDetailImageSource(source: ImageSource): void {
  preferencesStore.set(prev =>
    prev.detailImageSource === source ? prev : { ...prev, detailImageSource: source }
  )
}

export function setSimilarImageSource(source: ImageSource): void {
  preferencesStore.set(prev =>
    prev.similarImageSource === source ? prev : { ...prev, similarImageSource: source }
  )
}

export function setPosterLoadMode(scene: ImageScene, mode: ImageLoadMode): void {
  preferencesStore.set(prev =>
    prev.posterLoadModes[scene] === mode
      ? prev
      : { ...prev, posterLoadModes: { ...prev.posterLoadModes, [scene]: mode } }
  )
}

export function resetPreferences(): void {
  preferencesStore.reset()
}

export function usePreferences(): Preferences {
  return useStoredState(preferencesStore)
}
