'use client'

import { createStoredState, useStoredState } from './storage/local-store'
import { STORAGE_KEYS, STORAGE_VERSION } from './storage/keys'

/** 最多留最近 20 条：再长没人翻，也白占本地存储。 */
export const MAX_SEARCH_ENTRIES = 20
/** 7 天自然过期：搜索意图比观看记录衰减得快，过期即清。 */
export const SEARCH_TTL_MS = 7 * 24 * 60 * 60 * 1000

const MAX_TERM_LENGTH = 40

export interface SearchEntry {
  term: string
  at: number
}

export interface SearchHistoryState {
  entries: SearchEntry[]
}

const EMPTY: SearchHistoryState = { entries: [] }

/** 保留用户输入的原样，只收敛连续空白与长度，不做拼音/大小写改写。 */
function normalizeTerm(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, MAX_TERM_LENGTH)
}

function sanitizeHistory(value: unknown): SearchHistoryState | null {
  if (!value || typeof value !== 'object') return null
  const list = (value as { entries?: unknown }).entries
  if (!Array.isArray(list)) return null

  const cutoff = Date.now() - SEARCH_TTL_MS
  const seen = new Set<string>()
  const entries: SearchEntry[] = []

  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Record<string, unknown>
    const term = normalizeTerm(raw.term)
    const at = typeof raw.at === 'number' && Number.isFinite(raw.at) ? raw.at : 0
    if (!term || at < cutoff) continue

    // 同一关键词只留最近一次，大小写视为同一个词。
    const key = term.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    entries.push({ term, at })
  }

  entries.sort((a, b) => b.at - a.at)
  return { entries: entries.slice(0, MAX_SEARCH_ENTRIES) }
}

export const searchHistoryStore = createStoredState<SearchHistoryState>({
  key: STORAGE_KEYS.searchHistory,
  version: STORAGE_VERSION,
  fallback: EMPTY,
  sanitize: sanitizeHistory
})

/**
 * 云端回填搜索历史。
 *
 * 合并策略是"并集 + 同词取最近"：换设备时两边词表都该留住，
 * 过期（TTL）与超量由 sanitizeHistory 收敛。
 * 先合并再净化，因为按词去重发生在排序之前。
 */
export function applyRemoteSearchEntries(value: unknown): void {
  const remote = sanitizeHistory(value)?.entries ?? []
  if (!remote.length) return

  searchHistoryStore.set(prev =>
    sanitizeHistory({ entries: [...prev.entries, ...remote] }) ?? prev
  )
}

/** 记一次显式搜索：去重置顶、顺手清掉过期项、超量裁剪。 */
export function recordSearch(term: string): void {
  const clean = normalizeTerm(term)
  if (!clean) return

  searchHistoryStore.set(prev => {
    const at = Date.now()
    const key = clean.toLowerCase()
    const rest = prev.entries.filter(
      entry => entry.term.toLowerCase() !== key && at - entry.at < SEARCH_TTL_MS
    )
    return { entries: [{ term: clean, at }, ...rest].slice(0, MAX_SEARCH_ENTRIES) }
  })
}

export function removeSearch(term: string): void {
  const key = term.toLowerCase()
  searchHistoryStore.set(prev => {
    const entries = prev.entries.filter(entry => entry.term.toLowerCase() !== key)
    return entries.length === prev.entries.length ? prev : { entries }
  })
}

export function clearSearchHistory(): void {
  searchHistoryStore.reset()
}

export function useSearchHistory(): SearchEntry[] {
  return useStoredState(searchHistoryStore).entries
}
