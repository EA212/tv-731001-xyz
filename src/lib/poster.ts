/**
 * 海报解析：静态索引优先 → 缓存 → 同名请求合并 → TMDb 兜底。
 *
 * 与页面组件完全解耦：缓存有 TTL 和容量上限，失败结果会过期重试，
 * 不会像永久 null 缓存那样"网络抖一次就永远缺图"。
 */
import { fetchJson } from './api'
import { buildTmdbUrl, TMDB_IMG_URL, toStaticImage } from './tmdb'
import type { MovieItem, StaticData } from './types'

const TTL = 5 * 60_000
const MAX_ENTRIES = 300
const FALLBACK = '/static-images/jilaoTV.jpg'

type Entry = { url: string | null; at: number }

const cache = new Map<string, Entry>()
const inflight = new Map<string, Promise<string | null>>()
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

function remember(name: string, url: string | null): void {
  if (cache.size >= MAX_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(name, { url, at: Date.now() })
}

/** 统一缓存 / 合并 / TTL 外壳，两种图源共用；key 自带来源前缀互不干扰。 */
function resolve(
  key: string,
  load: (signal?: AbortSignal) => Promise<string | null>,
  signal?: AbortSignal
): Promise<string | null> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL) return Promise.resolve(hit.url)

  const pending = inflight.get(key)
  if (pending) return pending

  const task = (async () => {
    try {
      const url = await load(signal)
      remember(key, url)
      return url
    } catch {
      remember(key, null)
      return null
    } finally {
      inflight.delete(key)
    }
  })()

  inflight.set(key, task)
  return task
}

/** TMDB 兜底：按片名查海报，静态索引优先。 */
export function lookupPoster(name: string, signal?: AbortSignal): Promise<string | null> {
  const local = staticIndex.get(name)
  if (local) return Promise.resolve(local)

  return resolve(`tmdb:${name}`, async s => {
    // URL 内含 api_key，不要打印或写入日志
    const res = await fetch(
      buildTmdbUrl('/search/multi', { query: cleanTitle(name), language: 'zh-CN' }),
      { signal: s }
    )
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    const results: { poster_path?: string }[] = data.results ?? []
    const found = results.find(r => r.poster_path) ?? results[0]
    return found?.poster_path ? `${TMDB_IMG_URL}${found.poster_path}` : null
  }, signal)
}

/** 图传源：按片名查采集站搜索结果的首张有效 vod_pic，复用同一套缓存机制。 */
export function lookupVodPoster(name: string, signal?: AbortSignal): Promise<string | null> {
  return resolve(`vod:${name}`, async s => {
    const data = await fetchJson<{ list?: { vod_name?: string; vod_pic?: string }[] }>(
      `/api/search?wd=${encodeURIComponent(cleanTitle(name))}`,
      s
    )
    const list = data.list ?? []
    const found = list.find(i => i.vod_name === name) ?? list.find(i => i.vod_pic && !isBadPic(i.vod_pic))
    const pic = found?.vod_pic
    return pic && !isBadPic(pic) ? pic : null
  }, signal)
}
