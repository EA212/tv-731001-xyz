/**
 * 海报解析：静态索引优先 → 共享缓存 → 同名请求合并 → 失败自动重试。
 *
 * 与页面组件完全解耦：图源、片名搜索与详情查询共用同一套缓存层，
 * 失败结果不落缓存，网络恢复后下次请求可自动重试。
 */
import { buildTmdbUrl, TMDB_IMG_URL, toStaticImage } from './tmdb'
import { createCachedResource } from './cache/request-cache'
import { createLimiter } from './cache/limiter'
import { vodLookupResource } from './vod-lookup'
import type { MovieItem, StaticData } from './types'

const POSTER_TTL = 30 * 60_000
const MAX_ENTRIES = 300
const FALLBACK = '/static-images/jilaoTV.jpg'

let staticIndex = new Map<string, string>()

export { FALLBACK }

export const isBadPic = (p?: string | null): boolean =>
  !p || /mac_default|nopic|undefined/i.test(p)

/** 用整份静态数据一次性重建索引，避免可变的全局 Map 被到处写入。 */
export function setStaticPosters(data: StaticData): void {
  const next = new Map<string, string>()
  const lists: MovieItem[][] = [data.movieList, data.tvList, data.listCn, data.listKrjp]
  for (const list of lists) {
    for (const item of list ?? []) {
      const name = item.title ?? item.name
      if (name && item.poster_path) next.set(name, toStaticImage(item.poster_path))
    }
  }
  staticIndex = next
}

const cleanTitle = (name: string): string =>
  name
    .replace(/第[0-9一二三四五六七八九十]+[季部]/g, '')
    .replace(/Season\s*\d+/gi, '')
    .replace(/S\d{1,2}/gi, '')
    .replace(/(HD|BD|1080P|720P|4K|202\d|TC|TS).*/i, '')
    .trim()

/** 结果网格一次可能铺开几十张图，TMDB 直连限并发 4。 */
const tmdbLimit = createLimiter(4)

const tmdbPoster = createCachedResource<string | null>({
  ttl: POSTER_TTL,
  maxEntries: MAX_ENTRIES,
  load: title =>
    tmdbLimit(async () => {
      const res = await fetch(
        buildTmdbUrl('/search/multi', { query: title, language: 'zh-CN' })
      )
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      const results: { poster_path?: string }[] = data.results ?? []
      const found = results.find(r => r.poster_path) ?? results[0]
      return found?.poster_path ? `${TMDB_IMG_URL}${found.poster_path}` : null
    })
})

const vodPoster = createCachedResource<string | null>({
  ttl: POSTER_TTL,
  maxEntries: MAX_ENTRIES,
  load: async name => {
    const { pic } = await vodLookupResource.load(cleanTitle(name))
    return pic && !isBadPic(pic) ? pic : null
  }
})

/** TMDB 兜底：按片名查海报，静态索引优先。 */
export function lookupPoster(name: string): Promise<string | null> {
  const local = staticIndex.get(name)
  if (local) return Promise.resolve(local)
  return tmdbPoster.load(cleanTitle(name)).catch(() => null)
}

/** 图床源：按片名即时查采集站，服务端首站命中即停，与影片档案共用同一份缓存。 */
export function lookupVodPoster(name: string): Promise<string | null> {
  return vodPoster.load(name).catch(() => null)
}
