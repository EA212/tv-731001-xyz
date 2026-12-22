/**
 * 存储编排：把「声明的层级」解析成「实际可用的适配器序列」。
 *
 * 降级只在这里发生一次：探测通过就固定下来，运行期单次失败由内核静默吸收，
 * 不再反复重探——反复探测既昂贵又会让同一条数据在两层之间来回搬运。
 */
import type { CacheScope, Entry, StorageAdapter } from './types'
import { createMemoryStore } from './memory'
import { createIdbAdapter, isIdbAvailable } from './idb'
import { createLocalAdapter, isLocalAvailable } from './local'

const memory = createMemoryStore()
const idb = createIdbAdapter()
const local = createLocalAdapter()

/** 内核的同步读只走内存层。 */
export const memoryAdapter: StorageAdapter = memory.adapter

/** 同步快照读取：内存层没实现 peek 时按未知处理，绝不让调用方去判可选方法。 */
export function peekMemory<T>(key: string): Entry<T> | null {
  return memory.adapter.peek?.<T>(key) ?? null
}

const resolved = new Map<string, Promise<readonly StorageAdapter[]>>()

export function resolveAdapters(
  requested: readonly CacheScope[]
): Promise<readonly StorageAdapter[]> {
  const signature = requested.join(',')
  const cached = resolved.get(signature)
  if (cached) return cached

  const task = (async (): Promise<readonly StorageAdapter[]> => {
    const adapters: StorageAdapter[] = [memory.adapter]
    if (requested.includes('idb')) {
      if (await isIdbAvailable()) adapters.push(idb)
      else if (isLocalAvailable()) adapters.push(local)
    }
    if (requested.includes('local') && !adapters.includes(local) && isLocalAvailable()) {
      adapters.push(local)
    }
    return adapters
  })()

  resolved.set(signature, task)
  return task
}

/** 「清空全部数据」：三层一起清，持久层失败不影响内存层先清干净。 */
export async function clearStores(): Promise<void> {
  await memory.adapter.clear()
  await Promise.all([
    idb.clear().catch(() => undefined),
    local.clear().catch(() => undefined)
  ])
}

export function listMemoryEntries(): { key: string; entry: Entry<unknown> }[] {
  return memory.list()
}
