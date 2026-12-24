/**
 * 资源工厂：读取流程的唯一实现。
 *
 * 三态读取、请求合并、stale-while-revalidate、负缓存、降级链、落盘与淘汰
 * 全部只在这里写一遍。任何资源想改行为，只能改注册表里的声明，不能另起一套流程——
 * 「另起一套」正是改造前 8 份缓存各自漂移的原因。
 */
import { buildKey } from './key'
import { NEGATIVE_WINDOW, RETENTION, entryState, type EntryState, type Retention } from './policy'
import { clearStores, listMemoryEntries, memoryAdapter, peekMemory, resolveAdapters } from './store'
import type { CacheScope, Entry, StorageAdapter } from './store/types'

/** provider 的调用上下文。 */
export interface ProviderInit<T> {
  /**
   * 取消信号：只有调用方显式传入才会中止上游。
   * 视图 hook 不传信号，因此组件卸载不会打断别人正在共享的请求。
   */
  readonly signal?: AbortSignal
  /** 当前条目里的旧值（可能已过期）：供「一条条目含多个子单元」的资源增量构造返回值。 */
  readonly current: T | null
  /** 当前条目里保存的服务端数据版本（ETag）：有则上游可发 If-None-Match 做条件校验。 */
  readonly etag?: string
}

/**
 * 上游响应声明的缓存元信息：有则覆盖资源档位——fresh / stale 窗口完全由服务端响应头决定。
 * 形状与 http.ts 的 HttpCacheMeta 一致。
 */
export interface ProviderMeta {
  /** fresh 存活时长（ms）。 */
  readonly ttl: number
  /** 超过 fresh 后仍可用于回退的时长（ms）。 */
  readonly staleTtl: number
  /** 服务端数据版本（ETag）；空串表示无版本。 */
  readonly etag: string
}

/** 带缓存元信息的取数结果。 */
export interface ProviderOutcome<T> {
  /** null 表示本轮「确无结果」（notModified=true 时忽略该字段）。 */
  readonly value: T | null
  /** true = 服务端确认数据自上次 etag 以来未变（304）：沿用旧数据，只续期。 */
  readonly notModified?: boolean
  /** 响应头换算出的缓存元信息。 */
  readonly meta?: ProviderMeta
}

/** 上游来源：降级链的单元。返回 null 表示「本次取不到」，抛错表示「上游不可用」。 */
export interface Provider<T> {
  readonly id: string
  /**
   * @param key 调用方原始入参（未归一化）——上游请求必须用它，避免清洗改掉查询语义。
   */
  load?(key: string, init?: ProviderInit<T>): Promise<T | null>
  /**
   * 可选：能读到响应头 / 能做条件请求（If-None-Match → 304）的上游走这里；
   * 返回值携带响应头声明的 fresh/stale 窗口与 ETag。存在时 load 不再被调用。
   */
  loadWithPolicy?(key: string, init?: ProviderInit<T>): Promise<ProviderOutcome<T>>
}

/** 资源声明：注册表的唯一结构。 */
export interface ResourceSpec<T> {
  /** 唯一 ID，见命名规范 `{域}.{对象}`。 */
  readonly name: string
  /** schema 版本：变更即作废旧条目。 */
  readonly version: number
  readonly retention: Retention
  readonly scope: readonly CacheScope[]
  /** 是否缓存「确无结果」。 */
  readonly negative?: boolean
  /** 入参 → 归一化存储键；只能引用 key.ts 的实现，禁止自行清洗。 */
  readonly normalize: (raw: string) => string
  /** 顺序即优先级，第一个非 null 命中即停。 */
  readonly providers: readonly Provider<T>[]
}

export interface LoadInit {
  readonly signal?: AbortSignal
}

/** 同步快照：data 为 undefined 表示尚未得知，null 表示已确认无结果。 */
export interface Snapshot<T> {
  readonly data: T | null | undefined
  readonly state: EntryState
}

export interface Resource<T> {
  readonly name: string
  /** 同步读取内存层快照（不触发任何请求）。 */
  inspect(raw: string): Snapshot<T>
  peek(raw: string): T | null | undefined
  /** 标准读取：fresh 直返 / stale 先回显并后台刷新 / miss 走上游。 */
  load(raw: string, init?: LoadInit): Promise<T | null>
  /** 强制回源：跳过 fresh 短路，用于条目存在但缺子单元，或上游数据已确认失效。 */
  refresh(raw: string, init?: LoadInit): Promise<T | null>
  /** 已知值回填（seed）：不触发上游；null 视为「确无结果」，按负缓存窗口落盘。 */
  prime(raw: string, value: T | null): void
  invalidate(raw: string): void
  subscribe(raw: string, listener: () => void): () => void
}

/** 视图层拿到的读取结果。 */
export interface CacheResult<T> {
  data: T | null
  state: EntryState
  loading: boolean
  error: string
}

/** 字段级来源标记：融合型资源用，字段各自记来源与取值时间，才能局部刷新。 */
export interface Field<T> {
  value: T
  source: string
  at: number
}

export interface ResourceStats {
  fresh: number
  stale: number
  miss: number
  providerFailures: number
  writeFailures: number
}

const statsByName = new Map<string, ResourceStats>()
const notifiers: (() => void)[] = []
let enabled = true

/** 排障开关：关掉后读写全部直通，等价改造前「每次都打上游」。 */
export function setCacheEnabled(next: boolean): void {
  enabled = next
}

export function isCacheEnabled(): boolean {
  return enabled
}

export async function clearCaches(): Promise<void> {
  await clearStores()
  for (const notify of notifiers) notify()
}

export function getCacheStats(): Record<string, ResourceStats> {
  return Object.fromEntries(statsByName)
}

export function listCacheEntries(): { key: string; version: number; at: number; state: EntryState }[] {
  return listMemoryEntries().map(({ key, entry }) => ({
    key,
    version: entry.v,
    at: entry.at,
    state: entryState(entry)
  }))
}

const isAbort = (error: unknown): boolean =>
  error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError')

export function createResource<T>(spec: ResourceSpec<T>): Resource<T> {
  const stats: ResourceStats = {
    fresh: 0,
    stale: 0,
    miss: 0,
    providerFailures: 0,
    writeFailures: 0
  }
  statsByName.set(spec.name, stats)

  const inflight = new Map<string, Promise<T | null>>()
  const listeners = new Map<string, Set<() => void>>()

  const storageKey = (raw: string): string => buildKey(spec.version, spec.name, spec.normalize(raw))

  const notify = (key: string): void => {
    const group = listeners.get(key)
    if (group) for (const listener of group) listener()
  }
  notifiers.push(() => {
    for (const key of listeners.keys()) notify(key)
  })

  const entryOf = (data: T | null, meta?: ProviderMeta): Entry<T | null> => {
    const window = data === null ? NEGATIVE_WINDOW : RETENTION[spec.retention]
    if (data === null || !meta) {
      return { v: spec.version, at: Date.now(), ttl: window.fresh, staleTtl: window.stale, data }
    }
    // 响应头驱动的资源：fresh / stale 窗口照抄服务端声明（档位只当拿不到响应头时的兜底）
    return {
      v: spec.version,
      at: Date.now(),
      ttl: meta.ttl,
      staleTtl: meta.staleTtl,
      data,
      ...(meta.etag ? { etag: meta.etag } : {})
    }
  }

  const countWriteFailure = (): void => {
    stats.writeFailures += 1
  }

  /** 内存层先落：它的写入同步生效，视图快照立刻可见，不必等持久层。 */
  const writeMemory = (key: string, entry: Entry<T | null>): void => {
    void memoryAdapter.set<T | null>(key, entry).catch(countWriteFailure)
    notify(key)
  }

  const persist = (
    key: string,
    entry: Entry<T | null>,
    adapters: readonly StorageAdapter[]
  ): Promise<unknown> =>
    Promise.all(
      adapters
        .filter(adapter => adapter.scope !== 'memory')
        .map(adapter => adapter.set<T | null>(key, entry).catch(countWriteFailure))
    )

  const readThrough = async (
    adapters: readonly StorageAdapter[],
    key: string
  ): Promise<Entry<T | null> | null> => {
    for (const adapter of adapters) {
      const entry = await adapter.get<T | null>(key).catch(() => null)
      if (!entry) continue
      if (entry.v !== spec.version) {
        void adapter.delete(key).catch(() => undefined)
        continue
      }
      return entry
    }
    return null
  }

  /**
   * 降级链执行：同 key 只发一次，多个调用方共享同一个 Promise。
   *
   * 语义边界：
   * - 任一 provider 抛错不中断流程，继续下一个；
   * - 全部抛错 → 向上抛（上游不可用，不能伪装成「没有结果」）；
   * - 全部返回 null 且声明了负缓存 → 写一条短 TTL 的「确无结果」。
   */
  const runProviders = (
    raw: string,
    key: string,
    adapters: readonly StorageAdapter[],
    current: T | null,
    signal?: AbortSignal,
    etag?: string
  ): Promise<T | null> => {
    const pending = inflight.get(key)
    if (pending) return pending

    const task = (async (): Promise<T | null> => {
      let failure: unknown
      for (const provider of spec.providers) {
        try {
          let value: T | null = null
          let meta: ProviderMeta | undefined
          if (provider.loadWithPolicy) {
            const outcome = await provider.loadWithPolicy(raw, { signal, current, etag })
            meta = outcome.meta
            if (outcome.notModified && current !== null) {
              // 304：服务端确认数据未变，沿用旧数据只续期（fresh 窗口按响应头重新算）
              const refreshed = entryOf(current, meta)
              writeMemory(key, refreshed)
              if (adapters.length > 0) await persist(key, refreshed, adapters)
              return current
            }
            value = outcome.value
          } else if (provider.load) {
            value = await provider.load(raw, { signal, current })
          }
          if (value !== null) {
            // 内存层是视图读取数据的唯一来源：无论有没有持久层适配器都要写内存
            // （enabled=false 的排障模式下 adapters 为空数组，之前这里是「不写内存」→ 界面永远空白）。
            const entry = entryOf(value, meta)
            writeMemory(key, entry)
            if (adapters.length > 0) await persist(key, entry, adapters)
            return value
          }
        } catch (error) {
          if (isAbort(error)) throw error
          stats.providerFailures += 1
          failure = error
        }
      }
      if (failure !== undefined) throw failure
      if (spec.negative && adapters.length > 0) {
        const entry = entryOf(null)
        writeMemory(key, entry)
        await persist(key, entry, adapters)
      }
      return null
    })().finally(() => {
      inflight.delete(key)
    })

    inflight.set(key, task)
    return task
  }

  const load = async (raw: string, init?: LoadInit): Promise<T | null> => {
    const key = storageKey(raw)
    if (!enabled) return runProviders(raw, key, [], null, init?.signal)

    const adapters = await resolveAdapters(spec.scope)
    const cached = await readThrough(adapters, key)
    if (cached) {
      const state = entryState(cached)
      if (state === 'fresh') {
        stats.fresh += 1
        // 命中持久层（IDB / localStorage）时必须回填内存层：
        // 视图的数据来源是 inspect()，而 inspect() 只读内存。只 return 不回填的话，
        // load() 拿到了数据、useResource 也把 loading 置为 false，但界面永远 data=null → 永久骨架屏。
        writeMemory(key, cached)
        return cached.data
      }
      if (state === 'stale') {
        stats.stale += 1
        writeMemory(key, cached)
        void runProviders(raw, key, adapters, cached.data, init?.signal, cached.etag).catch(() => undefined)
        return cached.data
      }
    }
    stats.miss += 1
    return runProviders(raw, key, adapters, cached?.data ?? null, init?.signal, cached?.etag)
  }

  const refresh = async (raw: string, init?: LoadInit): Promise<T | null> => {
    const key = storageKey(raw)
    if (!enabled) return runProviders(raw, key, [], null, init?.signal)

    const adapters = await resolveAdapters(spec.scope)
    const cached = await readThrough(adapters, key)
    stats.miss += 1
    return runProviders(raw, key, adapters, cached?.data ?? null, init?.signal, cached?.etag)
  }

  const inspect = (raw: string): Snapshot<T> => {
    const entry = peekMemory<T | null>(storageKey(raw))
    if (!entry || entry.v !== spec.version) return { data: undefined, state: 'miss' }
    // 排障开关关闭缓存时：数据仍从内存读出来（否则界面永远拿不到值），
    // 但状态固定为 miss —— 保证每次挂载都重新回源，不会被旧值挡住。
    if (!enabled) return { data: entry.data, state: 'miss' }
    const state = entryState(entry)
    // 超出回退窗口的条目等同未知：视图该重新取，而不是把作废数据再渲染一遍。
    if (state === 'miss') return { data: undefined, state }
    return { data: entry.data, state }
  }

  const prime = (raw: string, value: T | null): void => {
    if (!enabled) return
    const key = storageKey(raw)
    const entry = entryOf(value)
    writeMemory(key, entry)
    void resolveAdapters(spec.scope).then(adapters => persist(key, entry, adapters))
  }

  const invalidate = (raw: string): void => {
    const key = storageKey(raw)
    inflight.delete(key)
    void memoryAdapter.delete(key).catch(() => undefined)
    void resolveAdapters(spec.scope).then(adapters =>
      Promise.all(
        adapters
          .filter(adapter => adapter.scope !== 'memory')
          .map(adapter => adapter.delete(key).catch(() => undefined))
      )
    )
    notify(key)
  }

  const subscribe = (raw: string, listener: () => void): (() => void) => {
    const key = storageKey(raw)
    let group = listeners.get(key)
    if (!group) {
      group = new Set()
      listeners.set(key, group)
    }
    group.add(listener)
    return () => {
      group.delete(listener)
      if (group.size === 0) listeners.delete(key)
    }
  }

  return {
    name: spec.name,
    inspect,
    peek: raw => inspect(raw).data,
    load,
    refresh,
    prime,
    invalidate,
    subscribe
  }
}
