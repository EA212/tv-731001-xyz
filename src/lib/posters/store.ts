/**
 * 海报仓库：按「片名 × 图源」维护会话内海报地址，作为全站唯一事实来源。
 *
 * 分层关系：
 * - 数据入口（搜索结果、影片档案、相似推荐）把已知海报 seed 进来；
 * - 场景按自身偏好读取所需图源，缺失时才走 provider（lib/poster）查询，
 *   查询同 key 合并，任何场景先拿到的结果都会被其他场景直接复用。
 */
import { isBadPic, lookupPoster, lookupVodPoster } from '../poster'
import type { ImageSource } from '../image-loading/types'

/** undefined 表示尚未得知，null 表示已确认没有该图源。 */
export type PosterValue = string | null | undefined

const values = new Map<string, string | null>()
const inflight = new Map<string, Promise<string | null>>()
const listeners = new Map<string, Set<() => void>>()

const keyOf = (source: ImageSource, name: string) => `${source}:${name}`

function normalize(source: ImageSource, url: string | null | undefined): string | null {
  if (!url) return null
  return source === 'vod' && isBadPic(url) ? null : url
}

/** 首次得到的有效值优先；已确认无图（null）可被后来的有效地址升级，反过来不覆盖。 */
function put(key: string, next: string | null): boolean {
  const current = values.get(key)
  if (current === undefined || (current === null && next !== null)) {
    values.set(key, next)
    return true
  }
  return false
}

function emit(key: string): void {
  listeners.get(key)?.forEach(listener => listener())
}

/** 写入已知海报：供搜索结果、影片档案、相似推荐等数据入口调用。 */
export function seedPoster(
  name: string,
  source: ImageSource,
  url: string | null | undefined
): void {
  if (!name) return
  const next = normalize(source, url)
  // 采集站缺图只代表本次条目没带图，不当作最终结论，仍允许后续补查。
  if (next === null && source === 'vod') return
  const key = keyOf(source, name)
  if (put(key, next)) emit(key)
}

export function getPoster(name: string, source: ImageSource): PosterValue {
  return values.get(keyOf(source, name))
}

/** 确保该图源已解析：命中缓存直接返回，否则发起一次共享查询。 */
export function loadPoster(name: string, source: ImageSource): Promise<string | null> {
  const key = keyOf(source, name)
  const cached = values.get(key)
  if (cached !== undefined) return Promise.resolve(cached)

  const pending = inflight.get(key)
  if (pending) return pending

  const lookup = source === 'vod' ? lookupVodPoster(name) : lookupPoster(name)
  const task = lookup
    .then(url => {
      if (put(key, normalize(source, url))) emit(key)
      return values.get(key) ?? null
    })
    .catch(() => values.get(key) ?? null)
    .finally(() => {
      inflight.delete(key)
    })

  inflight.set(key, task)
  return task
}

export function subscribePoster(
  name: string,
  source: ImageSource,
  listener: () => void
): () => void {
  const key = keyOf(source, name)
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
