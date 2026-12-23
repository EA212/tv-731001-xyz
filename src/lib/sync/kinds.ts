'use client'

/**
 * kind → 既有 store 的读写登记。
 *
 * 这一层刻意不新建任何存储：payload 原样就是本地 store 的 data 对象
 * （WatchEntry[] / Preferences / SearchEntry[]），云端只是同一份 JSON 的异地副本。
 * 因此「本地 ↔ 云端 ↔ 换后端」都不需要字段翻译——要转换就说明结构没统一，正是要避免的事。
 *
 * 也不在这里做业务规则：去重、TTL、条数上限一律回到各 store 的 applyRemote*，
 * 用它们原有的 sanitize 收敛，保证校验逻辑只有一个出处。
 */
import { applyRemoteClicks, clickLogStore } from '../click-log'
import { applyRemotePreferences, preferencesStore } from '../prefs'
import { applyRemoteSearchEntries, searchHistoryStore } from '../search-history'
import { applyRemoteWatchEntries, watchHistoryStore } from '../watch-history'
import type { RecordKind } from './record'

/**
 * 已经接线的类别。
 * clicks 是点击行为记录，与 history/search 共用同一套信封与节流。
 * 'taste' 留空：口味画像还没实现，不提前占位写假数据。
 */
export const SYNCED_KINDS = ['history', 'settings', 'search', 'clicks'] as const

export type SyncedKind = (typeof SYNCED_KINDS)[number]

interface KindIO {
  /** 读出本地现状（原样对象，不复制不裁剪）。 */
  read: () => unknown
  /** 回填云端数据，由各 store 自己合并与净化。 */
  apply: (value: unknown) => void
  /** 订阅本地变化，供同步层防抖上传。 */
  subscribe: (listener: () => void) => () => void
  /**
   * 本地是空数组时不上传。
   * 点击记录用它：新设备首开不能先写一条空记录白占 10 分钟节流窗口，
   * 否则刚进站前 10 分钟内的真实点击会被服务端 429 挡在门外。
   */
  skipWhenEmpty?: boolean
}

const KIND_IO: Record<SyncedKind, KindIO> = {
  history: {
    read: () => watchHistoryStore.get().entries,
    apply: applyRemoteWatchEntries,
    subscribe: watchHistoryStore.subscribe
  },
  settings: {
    read: () => preferencesStore.get(),
    apply: applyRemotePreferences,
    subscribe: preferencesStore.subscribe
  },
  search: {
    read: () => searchHistoryStore.get().entries,
    apply: applyRemoteSearchEntries,
    subscribe: searchHistoryStore.subscribe
  },
  clicks: {
    read: () => clickLogStore.get().entries,
    apply: applyRemoteClicks,
    subscribe: clickLogStore.subscribe,
    skipWhenEmpty: true
  }
}

export function kindIO(kind: RecordKind): KindIO | null {
  return (SYNCED_KINDS as readonly string[]).includes(kind) ? KIND_IO[kind as SyncedKind] : null
}

/**
 * 稳定哈希：只在内容真的变了时才推送。
 *
 * 两个方向都需要它：
 * - 省请求——回填远端数据会触发 store 变更，没有这层判断就会 push→pull→push 打圈；
 * - 判断「本机有没有还没上传的改动」，供设置类整体覆盖的冲突门控使用。
 * JSON.stringify 的键序由对象插入序决定，store 产出的对象形状稳定，够用。
 */
export function hashValue(value: unknown): string {
  const text = JSON.stringify(value) ?? ''
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36) + '.' + text.length
}
