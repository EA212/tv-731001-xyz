/**
 * 海报解析的纯函数与静态索引。
 *
 * 真正的取数在缓存层（poster.tmdb / poster.vod）。这里只保留两件事：
 * 「一张图能不能用」的判断，以及服务端直出的静态索引——缓存层反过来依赖视图侧仓库
 * 会形成循环，所以仓库那一侧只留订阅与合并规则。
 */
import { toStaticImage } from './tmdb'
import type { MovieItem, StaticData } from './types'

/** 所有图源都拿不到时的占位图。 */
export const FALLBACK = '/static-images/jilaoTV.jpg'

const BAD_PIC = /mac_default|nopic|undefined/i

export const isBadPic = (pic?: string | null): boolean => !pic || BAD_PIC.test(pic)

let staticIndex = new Map<string, string>()

/** 用整份静态数据一次性重建索引，避免可变的全局 Map 被到处写入。 */
export function setStaticPosters(data: StaticData): void {
  const next = new Map<string, string>()
  const lists: MovieItem[][] = [data.movieList, data.tvList, data.listCn, data.listKrjp]
  for (const list of lists) {
    for (const item of list) {
      const name = item.title ?? item.name
      if (name && item.poster_path) next.set(name, toStaticImage(item.poster_path))
    }
  }
  staticIndex = next
}

/** 静态索引命中即用：服务端直出的数据里已有图，就不必再问上游。 */
export function staticPosterOf(name: string): string | null {
  return staticIndex.get(name) ?? null
}
