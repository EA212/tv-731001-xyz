/**
 * 通用客户端请求缓存：TTL + 容量上限 + 同 key 请求合并。
 * 缓存的是 Promise 结果而非组件状态，调用方取消订阅不会中断共享请求，
 * 避免面板收起/展开时重复打同一个接口。
 */
export interface CachedResource<T> {
  peek(key: string): T | undefined
  load(key: string): Promise<T>
  clear(): void
}

export interface CachedResourceOptions<T> {
  ttl: number
  maxEntries?: number
  load: (key: string) => Promise<T>
}

export function createCachedResource<T>({
  ttl,
  maxEntries = 200,
  load
}: CachedResourceOptions<T>): CachedResource<T> {
  const entries = new Map<string, { value: T; at: number }>()
  const inflight = new Map<string, Promise<T>>()

  const peek = (key: string): T | undefined => {
    const hit = entries.get(key)
    if (!hit) return undefined
    if (Date.now() - hit.at >= ttl) {
      entries.delete(key)
      return undefined
    }
    return hit.value
  }

  const remember = (key: string, value: T): void => {
    if (!entries.has(key) && entries.size >= maxEntries) {
      const oldest = entries.keys().next().value
      if (oldest !== undefined) entries.delete(oldest)
    }
    entries.set(key, { value, at: Date.now() })
  }

  const loadKey = (key: string): Promise<T> => {
    const hit = peek(key)
    if (hit !== undefined) return Promise.resolve(hit)

    const pending = inflight.get(key)
    if (pending) return pending

    const task = load(key)
      .then(value => {
        remember(key, value)
        return value
      })
      .finally(() => {
        inflight.delete(key)
      })

    inflight.set(key, task)
    return task
  }

  return {
    peek,
    load: loadKey,
    clear() {
      entries.clear()
      inflight.clear()
    }
  }
}
