/**
 * 缓存层对外唯一出口。
 *
 * 视图与数据层只从这里取能力：`RESOURCES` 拿资源、`useResource` 消费资源、
 * `clearCaches` / `setCacheEnabled` 供「清空全部数据」与排障使用。
 * 内核文件（resource / registry / store）不对外暴露，避免业务层直接拼装读写流程。
 */
import {
  clearCaches,
  getCacheStats,
  isCacheEnabled,
  listCacheEntries,
  setCacheEnabled
} from './resource'

export { RESOURCES } from './registry'
export {
  clearCaches,
  getCacheStats,
  isCacheEnabled,
  listCacheEntries,
  setCacheEnabled
} from './resource'
export type {
  CacheResult,
  Field,
  LoadInit,
  Provider,
  ProviderInit,
  ProviderMeta,
  ProviderOutcome,
  Resource,
  ResourceSpec,
  Snapshot
} from './resource'
export type { CacheScope, Entry, StorageAdapter } from './store/types'
export type { EntryState, Retention } from './policy'

interface CacheDebug {
  list: typeof listCacheEntries
  stats: typeof getCacheStats
  clear: typeof clearCaches
  /** 传入 true 关掉缓存（等价改造前每次都打上游），返回当前是否已关闭。 */
  disable: (next?: boolean) => boolean
}

declare global {
  interface Window {
    __cache?: CacheDebug
  }
}

// 排障面板只在开发态挂载：生产环境不上报、不暴露内部状态。
if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') {
  window.__cache = {
    list: listCacheEntries,
    stats: getCacheStats,
    clear: clearCaches,
    disable: (next = true) => {
      setCacheEnabled(!next)
      return !isCacheEnabled()
    }
  }
}
