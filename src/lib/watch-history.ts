'use client'

import { useCallback } from 'react'
import { createStoredState, useStoredSelector } from './storage/local-store'
import { STORAGE_KEYS, STORAGE_VERSION } from './storage/keys'
import { utcDay, type KvEntry } from './history/codec'
import type { Group } from './types'

/**
 * 最多保留的影片数。
 * 与云端上限同值：本地是全量主存，云端是分钟级备份，两边裁剪口径必须一致，
 * 否则回填时会出现"云端有、本地放不下"的抖动。
 */
export const MAX_WATCH_ENTRIES = 200
/** 距片尾不足该秒数即视为看完：下次从头播，而不是卡在最后 8 秒。 */
const COMPLETE_THRESHOLD_SECONDS = 15
/** 少于该秒数不记进度：避免"点开就退"污染续播列表。 */
const MIN_RESUME_SECONDS = 5

export interface WatchEntry {
  /** 站点 + 影片 id：同一部片多线路聚合为一条。 */
  id: string
  name: string
  pic: string
  siteKey: string
  vodId: string
  siteName: string
  episodeIndex: number
  episodeName: string
  position: number
  duration: number
  completed: boolean
  /** 收藏标记：与观看记录共用同一条数据，不再另存一份收藏。 */
  fav: boolean
  updatedAt: number
}

export interface WatchContext {
  id: string
  name: string
  pic: string
  siteKey: string
  vodId: string
  siteName: string
  episodeIndex: number
  episodeName: string
}

/** 从历史记录恢复播放时的落点。 */
export interface ResumeHint {
  episodeIndex: number
  position: number
}

export interface WatchHistoryState {
  entries: WatchEntry[]
}

const EMPTY: WatchHistoryState = { entries: [] }

export function watchId(siteKey: string, vodId: string): string {
  return `${siteKey}:${vodId}`
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

function toEntry(value: unknown): WatchEntry | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const siteKey = typeof raw.siteKey === 'string' ? raw.siteKey : ''
  const vodId = typeof raw.vodId === 'string' ? raw.vodId : ''
  const name = typeof raw.name === 'string' ? raw.name : ''
  // 云端回填的条目没有线路信息，只有片名——它们是合法记录，点击时按片名重新定位。
  if (!name) return null

  const duration = isFiniteNumber(raw.duration) && raw.duration > 0 ? raw.duration : 0
  const rawPosition = isFiniteNumber(raw.position) && raw.position > 0 ? raw.position : 0

  return {
    id: siteKey && vodId ? watchId(siteKey, vodId) : `cloud:${name}`,
    name,
    pic: typeof raw.pic === 'string' ? raw.pic : '',
    siteKey,
    vodId,
    siteName: typeof raw.siteName === 'string' && raw.siteName ? raw.siteName : siteKey,
    episodeIndex:
      isFiniteNumber(raw.episodeIndex) && raw.episodeIndex >= 0 ? Math.floor(raw.episodeIndex) : 0,
    episodeName: typeof raw.episodeName === 'string' && raw.episodeName ? raw.episodeName : '正片',
    position: duration > 0 ? Math.min(rawPosition, duration) : rawPosition,
    duration,
    completed: raw.completed === true,
    fav: raw.fav === true,
    updatedAt: isFiniteNumber(raw.updatedAt) ? raw.updatedAt : 0
  }
}

function sanitizeHistory(value: unknown): WatchHistoryState | null {
  if (!value || typeof value !== 'object') return null
  const list = (value as { entries?: unknown }).entries
  if (!Array.isArray(list)) return null

  const seen = new Set<string>()
  const entries: WatchEntry[] = []
  for (const item of list) {
    const entry = toEntry(item)
    if (!entry || seen.has(entry.id)) continue
    seen.add(entry.id)
    entries.push(entry)
  }
  // 先排序再裁剪：写入顺序不可信时（云端回填、并发写），先截断会留下旧记录、丢掉新记录。
  entries.sort((a, b) => b.updatedAt - a.updatedAt)
  return { entries: entries.slice(0, MAX_WATCH_ENTRIES) }
}

export const watchHistoryStore = createStoredState<WatchHistoryState>({
  key: STORAGE_KEYS.watchHistory,
  version: STORAGE_VERSION,
  fallback: EMPTY,
  sanitize: sanitizeHistory
})

/**
 * 云端回填（统一信封里 history 的 payload 就是 WatchEntry[]，字段完整无损失）。
 *
 * 与 mergeRemote 的分工：mergeRemote 来自既有的有损行格式（只有天/分钟，无封面无线路），
 * 只能"补进度、不覆盖"；这里字段齐全，所以按条取新——同 id 谁晚听谁，
 * 收藏取并集（任一端收藏过就仍是收藏），与 recordFav 的语义一致。
 *
 * 必须先合并再交给 sanitizeHistory：它的按 id 去重发生在排序之前。
 */
export function applyRemoteWatchEntries(value: unknown): void {
  const remote = sanitizeHistory(value)?.entries ?? []
  if (!remote.length) return

  watchHistoryStore.set(prev => {
    const merged = new Map<string, WatchEntry>()
    for (const entry of prev.entries) merged.set(entry.id, entry)
    for (const entry of remote) {
      const current = merged.get(entry.id)
      if (!current) {
        merged.set(entry.id, entry)
        continue
      }
      const newer = entry.updatedAt >= current.updatedAt ? entry : current
      const older = newer === entry ? current : entry
      merged.set(entry.id, { ...newer, fav: newer.fav || older.fav })
    }
    return sanitizeHistory({ entries: [...merged.values()] }) ?? prev
  })
}

/**
 * 记录/更新一条观看进度。
 * 调用方负责节流（播放器每 5 秒一次），这里只保证状态收敛：
 * 同一部片只留一条、置顶、超量裁剪、片尾自动判定为看完。
 */
export function recordProgress(context: WatchContext, position: number, duration: number): void {
  if (!isFiniteNumber(position) || position < 0) return
  const safeDuration = isFiniteNumber(duration) && duration > 0 ? duration : 0
  const clamped = safeDuration > 0 ? Math.min(position, safeDuration) : position
  const completed = safeDuration > 0 && safeDuration - clamped <= COMPLETE_THRESHOLD_SECONDS

  watchHistoryStore.set(prev => {
    const existing = prev.entries.find(entry => entry.id === context.id)
    const rest = prev.entries.filter(entry => entry.id !== context.id)
    const next: WatchEntry = {
      id: context.id,
      name: context.name,
      pic: context.pic,
      siteKey: context.siteKey,
      vodId: context.vodId,
      siteName: context.siteName,
      episodeIndex: context.episodeIndex,
      episodeName: context.episodeName,
      position: completed ? safeDuration : clamped,
      duration: safeDuration,
      completed,
      // 播放进度更新不能把收藏标记洗掉：两个字段在一条记录里，更新要整条带上。
      fav: existing?.fav ?? false,
      updatedAt: Date.now()
    }
    return { entries: [next, ...rest].slice(0, MAX_WATCH_ENTRIES) }
  })
}

export function markCompleted(context: WatchContext): void {
  watchHistoryStore.set(prev => {
    if (!prev.entries.some(entry => entry.id === context.id)) return prev
    return {
      entries: prev.entries.map(entry =>
        entry.id === context.id
          ? { ...entry, completed: true, position: entry.duration || entry.position, updatedAt: Date.now() }
          : entry
      )
    }
  })
}

export function removeEntry(id: string): void {
  watchHistoryStore.set(prev => {
    if (!prev.entries.some(entry => entry.id === id)) return prev
    return { entries: prev.entries.filter(entry => entry.id !== id) }
  })
}

/** 清空全部观看记录。 */
export function clearHistory(): void {
  watchHistoryStore.reset()
}

/** 清空收藏：有观看进度的记录保留为历史，仅作书签的记录一并删除。 */
export function clearFavorites(): void {
  watchHistoryStore.set(prev => {
    if (!prev.entries.some(entry => entry.fav)) return prev
    const entries: WatchEntry[] = []
    for (const entry of prev.entries) {
      if (!entry.fav) entries.push(entry)
      else if (entry.position > 0 || entry.completed) entries.push({ ...entry, fav: false })
    }
    return { entries }
  })
}

/**
 * 收藏/取消收藏：只翻这一条记录上的标志位。
 * 同一部片可能从不同线路打开，按片名认片，避免重复建档。
 * 没看过就收藏的片会建一条 0 进度的记录，作为书签存在。
 */
export function toggleFavorite(context: WatchContext): void {
  const name = context.name.trim()
  if (!name) return

  watchHistoryStore.set(prev => {
    const existing = prev.entries.find(entry => entry.name === name)
    if (existing) {
      return {
        entries: prev.entries.map(entry =>
          entry.id === existing.id ? { ...entry, fav: !entry.fav } : entry
        )
      }
    }
    const entry: WatchEntry = {
      id: context.id,
      name,
      pic: context.pic,
      siteKey: context.siteKey,
      vodId: context.vodId,
      siteName: context.siteName,
      episodeIndex: context.episodeIndex,
      episodeName: context.episodeName,
      position: 0,
      duration: 0,
      completed: false,
      fav: true,
      updatedAt: Date.now()
    }
    return { entries: [entry, ...prev.entries].slice(0, MAX_WATCH_ENTRIES) }
  })
}

/** 计算续播起点：看完的、太短的、贴片尾的一律从头播。 */
export function resolveResume(entry: WatchEntry): number {
  if (entry.completed || entry.position < MIN_RESUME_SECONDS) return 0
  if (entry.duration > 0 && entry.duration - entry.position <= COMPLETE_THRESHOLD_SECONDS) return 0
  return Math.floor(entry.position)
}

/**
 * 按影片 id 取续播线索：从搜索、影展任意入口再次打开同一部片，
 * 都按上次的集数与时间点继续，而不是从头开始。
 */
export function resumeHintFor(id: string): ResumeHint | undefined {
  const entry = watchHistoryStore.get().entries.find(item => item.id === id)
  if (!entry) return undefined
  return { episodeIndex: entry.episodeIndex, position: resolveResume(entry) }
}

const selectEntries = (state: WatchHistoryState) => state.entries

export function useWatchHistory(): WatchEntry[] {
  return useStoredSelector(watchHistoryStore, selectEntries)
}

/** 收藏视图：就是历史里带标记的那些记录，顺序沿用历史顺序。 */
let favoritesCache: { source: WatchEntry[]; result: WatchEntry[] } | null = null

function selectFavorites(state: WatchHistoryState): WatchEntry[] {
  if (favoritesCache?.source === state.entries) return favoritesCache.result
  const result = state.entries.filter(entry => entry.fav)
  favoritesCache = { source: state.entries, result }
  return result
}

export function useFavorites(): WatchEntry[] {
  return useStoredSelector(watchHistoryStore, selectFavorites)
}

/** 布尔快照引用稳定，useSyncExternalStore 不会因每次渲染新对象而空转。 */
export function useIsFavorited(rawName: string): boolean {
  const name = rawName.trim()
  const selector = useCallback(
    (state: WatchHistoryState) =>
      name !== '' && state.entries.some(entry => entry.name === name && entry.fav),
    [name]
  )
  return useStoredSelector(watchHistoryStore, selector)
}

/** 供云端同步的快照：只带线格式需要的字段，不传封面与线路。 */
export function syncSnapshot(): KvEntry[] {
  return watchHistoryStore
    .get()
    .entries.filter(entry => entry.name && (entry.position > 0 || entry.fav))
    .map(entry => ({
      day: utcDay(entry.updatedAt),
      minute: Math.floor(entry.position / 60),
      episode: entry.episodeIndex,
      fav: entry.fav,
      name: entry.name
    }))
}

/**
 * 云端回填：补本地没有的片；本地已有的只补收藏标记，不碰进度。
 * 本地是秒级全量，云端是分钟级备份——用备份覆盖主存，等于把精度往回退。
 */
export function mergeRemote(entries: readonly KvEntry[]): void {
  if (!entries.length) return

  watchHistoryStore.set(prev => {
    const known = new Set(prev.entries.map(entry => entry.name))
    const remoteFav = new Set(entries.filter(item => item.fav).map(item => item.name))
    let changed = false

    // 收藏是"或"：另一台设备收藏过，这里就不再显示未收藏。
    const merged = prev.entries.map(entry => {
      if (!remoteFav.has(entry.name) || entry.fav) return entry
      changed = true
      return { ...entry, fav: true }
    })

    const incoming: WatchEntry[] = []
    for (const item of entries) {
      if (known.has(item.name)) continue
      known.add(item.name)
      incoming.push({
        id: `cloud:${item.name}`,
        name: item.name,
        pic: '',
        siteKey: '',
        vodId: '',
        siteName: '',
        episodeIndex: item.episode,
        episodeName: item.episode > 0 ? `第 ${item.episode + 1} 集` : '正片',
        position: item.minute * 60,
        duration: 0,
        completed: false,
        fav: item.fav,
        updatedAt: item.day * 86_400_000
      })
    }

    if (!changed && !incoming.length) return prev
    return {
      entries: [...merged, ...incoming]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_WATCH_ENTRIES)
    }
  })
}

/**
 * 搜索结果聚合 → 收藏上下文：优先用首条线路的稳定 id，无线路时按片名建 cloud 书签。
 * 详情页、搜索结果卡片与放大层共用同一份，避免三处各算各的。
 */
export function favoriteContextOf(group: Group, episode?: { index: number; name: string }): WatchContext {
  const source = group.sources[0]
  return {
    id: source ? watchId(source.site_key, source.vod_id) : `cloud:${group.name}`,
    name: group.name,
    pic: group.pic,
    siteKey: source?.site_key ?? '',
    vodId: source?.vod_id ?? '',
    siteName: source?.site_name ?? '',
    episodeIndex: episode?.index ?? 0,
    episodeName: episode?.name ?? '正片'
  }
}
