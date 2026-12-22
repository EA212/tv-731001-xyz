/**
 * 海报仓库：视图侧的订阅投影，值本身存在缓存层。
 *
 * 分层关系：
 * - 数据入口（搜索结果、影片档案、相似推荐）把已知海报 seed 进缓存层；
 * - 场景按自身偏好读所需图源，缺失时由缓存层决定要不要打上游、要不要落盘；
 * - 这里只保留两条业务规则：首次有效值优先、已确认无图可被后来的有效地址升级。
 */
import { isBadPic } from '../poster'
import { RESOURCES } from '../cache'
import type { ImageSource } from '../image-loading/types'

/** undefined 表示尚未得知，null 表示已确认没有该图源。 */
export type PosterValue = string | null | undefined

const resourceOf = (source: ImageSource) =>
  source === 'vod' ? RESOURCES.posterVod : RESOURCES.posterTmdb

/** 写入已知海报：供搜索结果、影片档案、相似推荐等数据入口调用。 */
export function seedPoster(
  name: string,
  source: ImageSource,
  url: string | null | undefined
): void {
  if (!name) return
  const next = url ? (source === 'vod' && isBadPic(url) ? null : url) : null
  // 采集站缺图只代表本次条目没带图，不当作最终结论，仍允许后续补查。
  if (next === null && source === 'vod') return

  const resource = resourceOf(source)
  const current = resource.peek(name)
  // 首次有效值优先；已确认无图可被后来的有效地址升级，反过来不覆盖。
  if (current === undefined || (current === null && next !== null)) resource.prime(name, next)
}

export function getPoster(name: string, source: ImageSource): PosterValue {
  return name ? resourceOf(source).peek(name) : undefined
}

/** 确保该图源已解析：命中缓存直接返回，否则由缓存层发起一次共享查询。 */
export function loadPoster(name: string, source: ImageSource): Promise<string | null> {
  const resource = resourceOf(source)
  return resource
    .load(name)
    .then(value => value ?? null)
    .catch(() => resource.peek(name) ?? null)
}

export function subscribePoster(
  name: string,
  source: ImageSource,
  listener: () => void
): () => void {
  return name ? resourceOf(source).subscribe(name, listener) : () => {}
}
