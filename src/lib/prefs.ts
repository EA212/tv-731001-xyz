'use client'

import { createStoredState, useStoredState } from './storage/local-store'
import { STORAGE_KEYS, STORAGE_VERSION } from './storage/keys'
import { DEFAULT_MODEL, resolveModelId } from './models'

export type ThemePreference = 'dark' | 'light'

/**
 * 详情 / 相似推荐的海报来源，两者独立控制：
 * - vod：采集站图床图片（平时搜影片用的 vod_pic），默认；
 * - tmdb：TMDB 海报（w92 最小档）。
 */
export type ImageSource = 'vod' | 'tmdb'

/**
 * 图床海报的加载方式（仅图床源生效）：
 * - progressive：先显示 TMDB 小图占位，图床大图到达后替换；
 * - direct：不显示小图，等图床大图到达再直接出图。
 */
export type VodPosterMode = 'progressive' | 'direct'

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
  /** 图床海报加载方式，默认先小图后大图。 */
  vodPosterMode: VodPosterMode
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'dark',
  resume: true,
  model: DEFAULT_MODEL,
  detailImageSource: 'vod',
  similarImageSource: 'vod',
  vodPosterMode: 'progressive'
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
    vodPosterMode: raw.vodPosterMode === 'direct' ? 'direct' : 'progressive'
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

export function setVodPosterMode(mode: VodPosterMode): void {
  preferencesStore.set(prev =>
    prev.vodPosterMode === mode ? prev : { ...prev, vodPosterMode: mode }
  )
}

export function resetPreferences(): void {
  preferencesStore.reset()
}

export function usePreferences(): Preferences {
  return useStoredState(preferencesStore)
}
