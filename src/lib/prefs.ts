'use client'

import { createStoredState, useStoredState } from './storage/local-store'
import { STORAGE_KEYS, STORAGE_VERSION } from './storage/keys'

export type ThemePreference = 'dark' | 'light'

/**
 * 策展用的模型。只是「选哪一家」，不带任何地址或密钥：
 * 真正的 baseURL / 模型 ID / key 环境变量名都在服务端白名单里。
 */
export type ModelPreference = 'makers' | 'zhipu'

export interface Preferences {
  theme: ThemePreference
  /** 断点续播开关：只影响是否自动跳转，历史照常记录。 */
  resume: boolean
  /** 默认用 Makers 内置额度，切到智谱后走自己的 key。 */
  model: ModelPreference
}

export const DEFAULT_PREFERENCES: Preferences = { theme: 'dark', resume: true, model: 'makers' }

function sanitizePreferences(value: unknown): Preferences | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  return {
    theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : DEFAULT_PREFERENCES.theme,
    resume: typeof raw.resume === 'boolean' ? raw.resume : DEFAULT_PREFERENCES.resume,
    model: raw.model === 'zhipu' || raw.model === 'makers' ? raw.model : DEFAULT_PREFERENCES.model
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

export function resetPreferences(): void {
  preferencesStore.reset()
}

export function usePreferences(): Preferences {
  return useStoredState(preferencesStore)
}
