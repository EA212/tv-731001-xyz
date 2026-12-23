'use client'

/**
 * 点击行为记录：站内点击内参（点击率监控）的本地主存。
 *
 * 与观看历史、搜索历史同一套设计：
 * - 本地 store 是唯一事实源，云端 /api/records 只是原样信封备份（kind = clicks）；
 * - payload 为 ClickEntry[]，上限、去重窗口、清洗规则全部取自共享契约 cloud-functions/_lib/clicks.js，
 *   服务端与客户端不各写一套；
 * - 同一目标 10 分钟内重复点击只保留最新一次，与 /api/records 对 clicks 的 10 分钟节流同窗口，防刷量。
 */
import {
  CLICK_DEDUPE_MS,
  CLICK_KINDS as CLICK_KIND_LIST,
  MAX_CLICK_ENTRIES,
  sanitizeClickEntries
} from '../../cloud-functions/_lib/clicks.js'
import { createStoredState, useStoredState } from './storage/local-store'
import { STORAGE_KEYS, STORAGE_VERSION } from './storage/keys'

export type ClickKind = 'film' | 'section' | 'feature'

export interface ClickEntry {
  /** film=影片点击；section=片库版块切换；feature=影展栏目/卡片点击 */
  kind: ClickKind
  /** 影片名 / 版块 id / 影展栏目或卡片 id */
  target: string
  at: number
}

export interface ClickLogState {
  entries: ClickEntry[]
}

export const CLICK_KINDS = CLICK_KIND_LIST as readonly ClickKind[]
export { CLICK_DEDUPE_MS, MAX_CLICK_ENTRIES }

const sanitizeEntries = sanitizeClickEntries as (value: unknown) => ClickEntry[] | null

const EMPTY: ClickLogState = { entries: [] }

function sanitizeState(value: unknown): ClickLogState | null {
  if (!value || typeof value !== 'object') return null
  const entries = sanitizeEntries((value as { entries?: unknown }).entries)
  return entries === null ? null : { entries }
}

export const clickLogStore = createStoredState<ClickLogState>({
  key: STORAGE_KEYS.clickLog,
  version: STORAGE_VERSION,
  fallback: EMPTY,
  sanitize: sanitizeState
})

/** 记录一次点击；空目标忽略，同目标 10 分钟内去重并刷新时间。 */
export function recordClick(kind: ClickKind, rawTarget: string): void {
  const target = rawTarget.replace(/\s+/g, ' ').trim().slice(0, 80)
  if (!target) return
  clickLogStore.set(prev => ({
    entries:
      sanitizeEntries([{ kind, target, at: Date.now() }, ...prev.entries]) ?? prev.entries
  }))
}

/** 云端回填：并集后按同一口径去重归一，换设备不丢各自点过的目标。 */
export function applyRemoteClicks(value: unknown): void {
  const remote = sanitizeEntries(value) ?? []
  if (!remote.length) return
  clickLogStore.set(prev => sanitizeState({ entries: [...prev.entries, ...remote] }) ?? prev)
}

export function useClickLog(): ClickEntry[] {
  return useStoredState(clickLogStore).entries
}
