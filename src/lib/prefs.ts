'use client'

import { createStoredState, useStoredState } from './storage/local-store'
import { STORAGE_KEYS, STORAGE_VERSION } from './storage/keys'
import { DEFAULT_MODEL, resolveModelId } from './models'
import { DEFAULT_IMAGE_LOAD_MODES, IMAGE_SCENES, type ImageScene } from './image-loading/scenes'
import type { ImageLoadMode, ImageSource } from './image-loading/types'

export type { ImageSource } from './image-loading/types'

export type ThemePreference = 'dark' | 'light'

/** 每个展示场景独立的加载策略。 */
export type PosterLoadModes = Record<ImageScene, ImageLoadMode>

/**
 * 策展用的模型。这里只存一个 id，不带任何地址或密钥：
 * 真正的 baseURL / 厂商模型名 / 密钥环境变量名都在服务端白名单里。
 */
export type ModelPreference = string

/** 海报设置结构版本：升级时把旧的默认加载方式重置为新默认（直接出大图）。 */
const POSTER_SETTINGS_REVISION = 2

export interface Preferences {
  theme: ThemePreference
  /** 断点续播开关：只影响是否自动跳转，历史照常记录。 */
  resume: boolean
  /** 默认用平台内置模型，切到 GLM 后走智谱的绑定额度。 */
  model: ModelPreference
  /** 影片详情与相似推荐共用的海报来源，默认采集站图床。 */
  posterImageSource: ImageSource
  /** 各场景独立的海报加载方式。 */
  posterLoadModes: PosterLoadModes
  posterSettingsRevision: number
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'dark',
  resume: true,
  model: DEFAULT_MODEL,
  posterImageSource: 'vod',
  posterLoadModes: { ...DEFAULT_IMAGE_LOAD_MODES },
  posterSettingsRevision: POSTER_SETTINGS_REVISION
}

function sanitizeLoadModes(value: unknown): PosterLoadModes {
  const modes = { ...DEFAULT_IMAGE_LOAD_MODES }
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  for (const scene of IMAGE_SCENES) {
    const mode = raw[scene.id]
    if (mode === 'progressive' || mode === 'direct') modes[scene.id] = mode
  }
  return modes
}

/** 兼容旧版：详情与相似各自的图源合并为一个共用设置。 */
function sanitizeImageSource(raw: Record<string, unknown>): ImageSource {
  if (raw.posterImageSource === 'tmdb' || raw.posterImageSource === 'vod') {
    return raw.posterImageSource
  }
  if (raw.detailImageSource === 'tmdb' || raw.similarImageSource === 'tmdb') return 'tmdb'
  return DEFAULT_PREFERENCES.posterImageSource
}

function sanitizePreferences(value: unknown): Preferences | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const migrated = raw.posterSettingsRevision === POSTER_SETTINGS_REVISION
  return {
    theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : DEFAULT_PREFERENCES.theme,
    resume: typeof raw.resume === 'boolean' ? raw.resume : DEFAULT_PREFERENCES.resume,
    model: resolveModelId(raw.model),
    // 老数据缺字段时补默认值，无需升版本号。
    posterImageSource: sanitizeImageSource(raw),
    // 旧版默认「先小图后大图」，新版统一默认「直接出大图」：升级时重置一次，
    // 之后保留用户自己的选择。
    posterLoadModes: migrated
      ? sanitizeLoadModes(raw.posterLoadModes)
      : { ...DEFAULT_IMAGE_LOAD_MODES },
    posterSettingsRevision: POSTER_SETTINGS_REVISION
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

export function setPosterImageSource(source: ImageSource): void {
  preferencesStore.set(prev =>
    prev.posterImageSource === source ? prev : { ...prev, posterImageSource: source }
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
