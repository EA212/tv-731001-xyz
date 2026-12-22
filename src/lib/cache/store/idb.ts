/**
 * L1 IndexedDB：跨会话存活的主力持久层。
 *
 * 三条实现约束：
 * 1. 条目包一层 wrapper（key/size/entry）存储，Entry 本身保持五字段不变，
 *    容量统计需要的 size 放在 wrapper 上，不污染契约。
 * 2. 字节统计放在 meta 表，写入与统计同事务更新；淘汰时按 entry.at 索引从旧到新删，
 *    不必把全部数据读进内存。
 * 3. 事务内用请求回调串联，不在事务中途 await——IDB 事务在微任务空转时会自动提交，
 *    中途 await 会随机抛出 TransactionInactiveError。
 */
import type { Entry, StorageAdapter } from './types'

const DB_NAME = 'jilaotv-cache'
const DB_VERSION = 1
const ENTRIES = 'entries'
const META = 'meta'
const STATS_KEY = 'stats'
const INDEX_AT = 'at'

const MAX_ENTRIES = 2000
const MAX_BYTES = 50 * 1024 * 1024
const MAX_ENTRY_BYTES = 256 * 1024

interface StoredRecord {
  key: string
  size: number
  entry: Entry<unknown>
}

interface Stats {
  bytes: number
  count: number
}

const EMPTY_STATS: Stats = { bytes: 0, count: 0 }

let opening: Promise<IDBDatabase> | undefined

function open(): Promise<IDBDatabase> {
  if (!opening) {
    opening = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(ENTRIES)) {
          db.createObjectStore(ENTRIES, { keyPath: 'key' }).createIndex(INDEX_AT, 'entry.at')
        }
        if (!db.objectStoreNames.contains(META)) db.createObjectStore(META)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error ?? new Error('indexeddb open failed'))
      req.onblocked = () => reject(new Error('indexeddb blocked'))
    }).catch(error => {
      // 失败不缓存：下次仍可重试，也便于降级探测拿到真实结论。
      opening = undefined
      throw error
    })
  }
  return opening
}

/** 启动探测：只验证能否打开，不做读写往返。 */
export function isIdbAvailable(): Promise<boolean> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(false)
  return open().then(
    () => true,
    () => false
  )
}

function toPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('indexeddb request failed'))
  })
}

function settled(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('indexeddb transaction failed'))
    tx.onabort = () => reject(tx.error ?? new Error('indexeddb transaction aborted'))
  })
}

const byteLength = (value: unknown): number =>
  new TextEncoder().encode(JSON.stringify(value)).length

async function read<T>(key: string): Promise<Entry<T> | null> {
  const db = await open()
  const tx = db.transaction(ENTRIES, 'readonly')
  const record = await toPromise<StoredRecord | undefined>(tx.objectStore(ENTRIES).get(key))
  return (record?.entry as Entry<T> | undefined) ?? null
}

async function write<T>(key: string, entry: Entry<T>): Promise<void> {
  const size = byteLength(entry)
  if (size > MAX_ENTRY_BYTES) return

  const db = await open()
  const tx = db.transaction([ENTRIES, META], 'readwrite')
  const entries = tx.objectStore(ENTRIES)
  const meta = tx.objectStore(META)

  let stats = EMPTY_STATS
  let previous = 0
  let existed = false
  let next: Stats = EMPTY_STATS
  let waiting = 2

  const commit = (): void => {
    if (--waiting > 0) return
    next = {
      bytes: stats.bytes - previous + size,
      count: stats.count + (existed ? 0 : 1)
    }
    entries.put({ key, size, entry: entry as Entry<unknown> } satisfies StoredRecord)
    meta.put(next, STATS_KEY)
  }

  const previousReq = entries.get(key)
  previousReq.onsuccess = () => {
    const record = previousReq.result as StoredRecord | undefined
    existed = Boolean(record)
    previous = record?.size ?? 0
    commit()
  }
  const statsReq = meta.get(STATS_KEY)
  statsReq.onsuccess = () => {
    stats = (statsReq.result as Stats | undefined) ?? EMPTY_STATS
    commit()
  }

  await settled(tx)
  if (next.count > MAX_ENTRIES || next.bytes > MAX_BYTES) await prune()
}

async function remove(key: string): Promise<void> {
  const db = await open()
  const tx = db.transaction([ENTRIES, META], 'readwrite')
  const entries = tx.objectStore(ENTRIES)
  const meta = tx.objectStore(META)

  let stats = EMPTY_STATS
  let removed = 0
  let existed = false
  let waiting = 2

  const commit = (): void => {
    if (--waiting > 0) return
    entries.delete(key)
    meta.put(
      {
        bytes: Math.max(0, stats.bytes - removed),
        count: Math.max(0, stats.count - (existed ? 1 : 0))
      } satisfies Stats,
      STATS_KEY
    )
  }

  const previousReq = entries.get(key)
  previousReq.onsuccess = () => {
    const record = previousReq.result as StoredRecord | undefined
    existed = Boolean(record)
    removed = record?.size ?? 0
    commit()
  }
  const statsReq = meta.get(STATS_KEY)
  statsReq.onsuccess = () => {
    stats = (statsReq.result as Stats | undefined) ?? EMPTY_STATS
    commit()
  }

  await settled(tx)
}

async function prune(): Promise<void> {
  const db = await open()
  const tx = db.transaction([ENTRIES, META], 'readwrite')
  const entries = tx.objectStore(ENTRIES)
  const meta = tx.objectStore(META)

  const statsReq = meta.get(STATS_KEY)
  statsReq.onsuccess = () => {
    let { bytes, count } = (statsReq.result as Stats | undefined) ?? EMPTY_STATS
    if (count <= MAX_ENTRIES && bytes <= MAX_BYTES) return

    const cursorReq = entries.index(INDEX_AT).openCursor()
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result
      if (!cursor || (count <= MAX_ENTRIES && bytes <= MAX_BYTES)) {
        meta.put({ bytes, count } satisfies Stats, STATS_KEY)
        return
      }
      const record = cursor.value as StoredRecord
      cursor.delete()
      bytes -= record.size
      count -= 1
      cursor.continue()
    }
  }

  await settled(tx)
}

async function clear(): Promise<void> {
  const db = await open()
  const tx = db.transaction([ENTRIES, META], 'readwrite')
  tx.objectStore(ENTRIES).clear()
  tx.objectStore(META).clear()
  await settled(tx)
}

export function createIdbAdapter(): StorageAdapter {
  return { scope: 'idb', persistent: true, get: read, set: write, delete: remove, prune, clear }
}
