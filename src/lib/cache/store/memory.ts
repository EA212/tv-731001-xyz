/**
 * L0 内存层：进程内 Map，页面关闭即消失。
 *
 * 存在的理由是「同步可读」：视图首帧与快照读取不能等 Promise，
 * 而 IndexedDB / localStorage 只能异步读。淘汰按写入顺序（先进先出），
 * 读路径不改动顺序——peek 每次渲染都会调用，读时重排等于把热路径变成 O(n)。
 */
import type { Entry, StorageAdapter } from './types'

const MAX_ENTRIES = 300

export interface MemoryStore {
  readonly adapter: StorageAdapter
  /** 排障面板用：列出当前内存条目。 */
  list(): { key: string; entry: Entry<unknown> }[]
}

export function createMemoryStore(): MemoryStore {
  const entries = new Map<string, Entry<unknown>>()

  const adapter: StorageAdapter = {
    scope: 'memory',
    persistent: false,
    async get<T>(key: string): Promise<Entry<T> | null> {
      return (entries.get(key) as Entry<T> | undefined) ?? null
    },
    peek<T>(key: string): Entry<T> | null {
      return (entries.get(key) as Entry<T> | undefined) ?? null
    },
    async set<T>(key: string, entry: Entry<T>): Promise<void> {
      if (!entries.has(key) && entries.size >= MAX_ENTRIES) {
        const oldest = entries.keys().next().value
        if (oldest !== undefined) entries.delete(oldest)
      }
      entries.set(key, entry as Entry<unknown>)
    },
    async delete(key: string): Promise<void> {
      entries.delete(key)
    },
    async prune(): Promise<void> {
      // 写入时已按容量淘汰，无需再扫一遍。
    },
    async clear(): Promise<void> {
      entries.clear()
    }
  }

  return {
    adapter,
    list: () => [...entries].map(([key, entry]) => ({ key, entry }))
  }
}
