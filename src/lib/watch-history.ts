'use client'

import { createStoredState, useStoredSelector } from './storage/local-store'
import { STORAGE_KEYS, STORAGE_VERSION } from './storage/keys'
import { utcDay, type KvEntry } from './history/codec'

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

export function clearHistory(): void {
  watchHistoryStore.set(() => EMPTY)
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
const selectCount = (state: WatchHistoryState) => state.entries.length

export function useWatchHistory(): WatchEntry[] {
  return useStoredSelector(watchHistoryStore, selectEntries)
}

/** 只订阅条数：播放中每 5 秒写入一次进度，不会触发顶栏按钮重渲染。 */
export function useWatchHistoryCount(): number {
  return useStoredSelector(watchHistoryStore, selectCount)
}

/** 供云端同步的快照：只带线格式需要的四个字段，不传封面与线路。 */
export function syncSnapshot(): KvEntry[] {
  return watchHistoryStore
    .get()
    .entries.filter(entry => entry.position > 0 && entry.name)
    .map(entry => ({
      day: utcDay(entry.updatedAt),
      minute: Math.floor(entry.position / 60),
      episode: entry.episodeIndex,
      name: entry.name
    }))
}

/**
 * 云端回填：只补本地没有的影片，本地已有的一律不覆盖。
 * 本地是秒级全量，云端是分钟级备份——用备份覆盖主存，等于把精度往回退。
 */
export function mergeRemote(entries: readonly KvEntry[]): void {
  if (!entries.length) return

  watchHistoryStore.set(prev => {
    const names = new Set(prev.entries.map(entry => entry.name))
    const incoming: WatchEntry[] = []

    for (const item of entries) {
      if (names.has(item.name)) continue
      names.add(item.name)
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
        updatedAt: item.day * 86_400_000
      })
    }

    if (!incoming.length) return prev
    return {
      entries: [...prev.entries, ...incoming]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_WATCH_ENTRIES)
    }
  })
}
