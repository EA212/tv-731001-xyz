/**
 * 存储层契约：三级存储（内存 / IndexedDB / localStorage）实现同一份接口。
 *
 * 内核只认这份契约，不关心某个适配器背后是 Map、IDB 还是同步 API；
 * 因此换存储、降级、扩容都只改 store/ 目录，不触碰读取流程。
 */

/** 存储层级；读出顺序 = 数组顺序。 */
export type CacheScope = 'memory' | 'idb' | 'local'

/**
 * 缓存条目：唯一允许落盘的形状。
 *
 * 核心五字段（v / at / ttl / staleTtl / data）不能增删：适配器按 `v` 校验 schema、按 `at` 做 LRU、
 * 按 `ttl/staleTtl` 判三态。`etag` 是可选的服务端版本标记（响应头驱动缓存契约的资源才有），
 * 只随条目原样落盘/读回，适配器不解释它；旧条目没有该字段时视为「没有可校验的版本」。
 */
export interface Entry<T> {
  /** schema 版本，与 ResourceSpec.version 一致；不一致即视为 miss。 */
  v: number
  /** 写入时间戳（ms）。 */
  at: number
  /** fresh 存活时长。 */
  ttl: number
  /** 超过 fresh 后仍可用于回退的时长，0 表示不可回退。 */
  staleTtl: number
  data: T
  /** 服务端数据版本（ETag）；重新校验时作为 If-None-Match 回传。 */
  etag?: string
}

export interface StorageAdapter {
  readonly scope: CacheScope
  /** 是否跨会话存活；仅用于排障面板与降级判断。 */
  readonly persistent: boolean
  get<T>(key: string): Promise<Entry<T> | null>
  /**
   * 同步读取，只有内存层实现。
   * 视图首帧与快照读取不能等一个 Promise，缺它就只能永远先转圈。
   */
  peek?<T>(key: string): Entry<T> | null
  set<T>(key: string, entry: Entry<T>): Promise<void>
  delete(key: string): Promise<void>
  /** 容量上限 + LRU 淘汰，失败静默。 */
  prune(): Promise<void>
  /** 清空本适配器（「清空全部数据」与排障开关用）。 */
  clear(): Promise<void>
}
