'use client'

import { createStoredState, useStoredState } from './storage/local-store'
import { STORAGE_KEYS, STORAGE_VERSION } from './storage/keys'

export type ThemePreference = 'dark' | 'light'

export interface Preferences {
  theme: ThemePreference
  /** 断点续播开关：只影响是否自动跳转，历史照常记录。 */
  resume: boolean
}

export const DEFAULT_PREFERENCES: Preferences = { theme: 'dark', resume: true }

function sanitizePreferences(value: unknown): Preferences | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  return {
    theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : DEFAULT_PREFERENCES.theme,
    resume: typeof raw.resume === 'boolean' ? raw.resume : DEFAULT_PREFERENCES.resume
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

export function setResume(enabled: boolean): void {
  preferencesStore.set(prev => (prev.resume === enabled ? prev : { ...prev, resume: enabled }))
}

export function resetPreferences(): void {
  preferencesStore.reset()
}

export function usePreferences(): Preferences {
  return useStoredState(preferencesStore)
}
