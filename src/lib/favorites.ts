'use client'

import { useCallback } from 'react'
import { createStoredState, useStoredSelector } from './storage/local-store'
import { STORAGE_KEYS, STORAGE_VERSION } from './storage/keys'

/**
 * 收藏：只存片名，不存线路、封面与播放进度。
 *
 * 用途是"这个人喜欢什么片"——后面的相似推荐、千人千面都只需要这一点。
 * 存线路会把收藏绑死在某一家采集站上，站点一挂收藏就失效；
 * 不存导演也是同理：现在的搜索接口根本没有导演字段，编一个反而污染数据。
 *
 * 本地是主存（秒级、可增删），云端是 10 分钟一次的备份（见 favorites/sync.ts）。
 */

/** 与云端上限同值，避免回填时"云端有、本地放不下"。 */
export const MAX_FAVORITES = 200
const MAX_NAME_LENGTH = 60

export interface FavoriteEntry {
  name: string
  /** 收藏时间，毫秒；云端回填的条目为 0（未知）。 */
  at: number
}

export interface FavoritesState {
  entries: FavoriteEntry[]
}

const EMPTY: FavoritesState = { entries: [] }

/** 片名里的分隔符与换行会破坏云端行格式，写入前统一抹平。 */
export function cleanName(raw: string): string {
  return raw.replace(/[|\r\n]/g, ' ').trim().slice(0, MAX_NAME_LENGTH)
}

function toEntry(value: unknown): FavoriteEntry | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const name = typeof raw.name === 'string' ? cleanName(raw.name) : ''
  if (!name) return null
  const at = typeof raw.at === 'number' && Number.isFinite(raw.at) && raw.at > 0 ? raw.at : 0
  return { name, at }
}

function sanitizeFavorites(value: unknown): FavoritesState | null {
  if (!value || typeof value !== 'object') return null
  const list = (value as { entries?: unknown }).entries
  if (!Array.isArray(list)) return null

  const seen = new Set<string>()
  const entries: FavoriteEntry[] = []
  for (const item of list) {
    const entry = toEntry(item)
    if (!entry || seen.has(entry.name)) continue
    seen.add(entry.name)
    entries.push(entry)
  }
  // 先排序再裁剪：顺序不可信时（云端回填、并发写），先截断会丢新留旧。
  entries.sort((a, b) => b.at - a.at)
  return { entries: entries.slice(0, MAX_FAVORITES) }
}

export const favoritesStore = createStoredState<FavoritesState>({
  key: STORAGE_KEYS.favorites,
  version: STORAGE_VERSION,
  fallback: EMPTY,
  sanitize: sanitizeFavorites
})

/** 收藏/取消收藏：一部片只占一个键，切换时整行状态跟着变。 */
export function toggleFavorite(rawName: string): void {
  const name = cleanName(rawName)
  if (!name) return

  favoritesStore.set(prev => {
    if (prev.entries.some(entry => entry.name === name)) {
      return { entries: prev.entries.filter(entry => entry.name !== name) }
    }
    return { entries: [{ name, at: Date.now() }, ...prev.entries].slice(0, MAX_FAVORITES) }
  })
}

export function removeFavorite(rawName: string): void {
  const name = cleanName(rawName)
  if (!name) return
  favoritesStore.set(prev => {
    if (!prev.entries.some(entry => entry.name === name)) return prev
    return { entries: prev.entries.filter(entry => entry.name !== name) }
  })
}

export function clearFavorites(): void {
  favoritesStore.set(() => EMPTY)
}

/** 云端快照：一行一个片名，空行不写。 */
export function favoritesSnapshot(): string {
  return favoritesStore
    .get()
    .entries.map(entry => cleanName(entry.name))
    .filter(Boolean)
    .slice(0, MAX_FAVORITES)
    .join('\n')
}

/**
 * 云端回填：按片名合并，本地已有的不覆盖。
 * 回填条目的收藏时间未知，统一给 0，排在本地记录之后。
 */
export function mergeRemoteFavorites(names: readonly string[]): void {
  if (!names.length) return
  favoritesStore.set(prev => {
    const known = new Set(prev.entries.map(entry => entry.name))
    const incoming: FavoriteEntry[] = []
    for (const raw of names) {
      const name = cleanName(raw)
      if (!name || known.has(name)) continue
      known.add(name)
      incoming.push({ name, at: 0 })
    }
    if (!incoming.length) return prev
    return { entries: [...prev.entries, ...incoming].slice(0, MAX_FAVORITES) }
  })
}

const selectEntries = (state: FavoritesState) => state.entries

export function useFavorites(): FavoriteEntry[] {
  return useStoredSelector(favoritesStore, selectEntries)
}

/** 布尔快照引用稳定，useSyncExternalStore 不会因每次渲染新对象而空转。 */
export function useIsFavorited(rawName: string): boolean {
  const name = cleanName(rawName)
  const selector = useCallback(
    (state: FavoritesState) => state.entries.some(entry => entry.name === name),
    [name]
  )
  return useStoredSelector(favoritesStore, selector)
}
