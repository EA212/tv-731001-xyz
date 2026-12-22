/**
 * L1' localStorage 兜底层：只在 IndexedDB 不可用时接管。
 *
 * 同步 API、容量小、无索引，所以只保证「能存取 + 能淘汰」：
 * 容量统计用字符串长度近似（按 UTF-16 计），LRU 顺序靠内存索引维护，
 * 跨标签页写入不追求精确——这一层本来就是为了「有总比没有强」。
 */
import type { Entry, StorageAdapter } from './types'

const PREFIX = 'jilaotv:cache:'
const MAX_BYTES = 2 * 1024 * 1024
const MAX_ENTRY_BYTES = 64 * 1024

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

/** 启动探测：真写一次再删，隐私模式与配额满都会在这一步暴露。 */
export function isLocalAvailable(): boolean {
  const store = storage()
  if (!store) return false
  const probe = `${PREFIX}probe`
  try {
    store.setItem(probe, '1')
    store.removeItem(probe)
    return true
  } catch {
    return false
  }
}

function isEntry(value: unknown): value is Entry<unknown> {
  if (!value || typeof value !== 'object') return false
  const raw = value as Record<string, unknown>
  return (
    typeof raw.v === 'number' &&
    typeof raw.at === 'number' &&
    typeof raw.ttl === 'number' &&
    typeof raw.staleTtl === 'number' &&
    'data' in raw
  )
}

export function createLocalAdapter(): StorageAdapter {
  /** key → { at, bytes }，淘汰顺序与容量统计都靠它。 */
  const index = new Map<string, { at: number; bytes: number }>()
  let indexed = false

  const rebuild = (store: Storage): void => {
    index.clear()
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i)
      if (!key?.startsWith(PREFIX)) continue
      const raw = store.getItem(key)
      if (raw === null) continue
      try {
        const parsed: unknown = JSON.parse(raw)
        if (!isEntry(parsed)) continue
        index.set(key, { at: parsed.at, bytes: raw.length })
      } catch {
        // 脏数据：直接丢弃，不让它占着容量。
        store.removeItem(key)
      }
    }
    indexed = true
  }

  const ensure = (store: Storage): void => {
    if (!indexed) rebuild(store)
  }

  const prune = async (): Promise<void> => {
    const store = storage()
    if (!store) return
    ensure(store)
    let total = 0
    for (const item of index.values()) total += item.bytes
    if (total <= MAX_BYTES) return
    const oldest = [...index].sort((a, b) => a[1].at - b[1].at)
    for (const [key, item] of oldest) {
      if (total <= MAX_BYTES) break
      store.removeItem(key)
      index.delete(key)
      total -= item.bytes
    }
  }

  return {
    scope: 'local',
    persistent: true,
    async get<T>(key: string): Promise<Entry<T> | null> {
      const store = storage()
      if (!store) return null
      const raw = store.getItem(PREFIX + key)
      if (raw === null) return null
      try {
        const parsed: unknown = JSON.parse(raw)
        return isEntry(parsed) ? (parsed as Entry<T>) : null
      } catch {
        return null
      }
    },
    async set<T>(key: string, entry: Entry<T>): Promise<void> {
      const store = storage()
      if (!store) return
      const raw = JSON.stringify(entry)
      if (raw.length > MAX_ENTRY_BYTES) return
      ensure(store)
      store.setItem(PREFIX + key, raw)
      index.set(PREFIX + key, { at: entry.at, bytes: raw.length })
      await prune()
    },
    async delete(key: string): Promise<void> {
      const store = storage()
      if (!store) return
      store.removeItem(PREFIX + key)
      index.delete(PREFIX + key)
    },
    prune,
    async clear(): Promise<void> {
      const store = storage()
      if (!store) return
      ensure(store)
      for (const key of [...index.keys()]) store.removeItem(key)
      index.clear()
    }
  }
}
