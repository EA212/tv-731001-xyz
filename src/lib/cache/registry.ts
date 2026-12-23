/**
 * 资源注册表：全站可缓存数据的唯一事实来源。
 *
 * 新增可缓存数据只能在这里加一行声明（名字、版本、档位、层级、负缓存、降级链），
 * 不允许在业务文件里自建缓存——审计脚本按这张表核对，绕过即构建失败。
 */
import { createResource, type Provider } from './resource'
import { getJson, getText } from './http'
import {
  cleanPosterName,
  normalizeLibraryKey,
  normalizeName,
  normalizePosterName,
  parseLibraryKey
} from './key'
import { createLimiter } from './limiter'
import { buildTmdbUrl, TMDB_IMG_URL } from '../tmdb'
import { isBadPic, staticPosterOf } from '../poster'
import { decodeHistory, type KvEntry } from '../history/codec'
import { parseRecord, type RecordEnvelope } from '../sync/record'
import type { FilmSearchResponse } from '../search-query'
import type { VodLookupResult } from '../vod-lookup'
import type { FilmDetail } from '../film-detail'
import type { SimilarResult } from '../film-similar'
import type { LibraryPage, LibraryPages } from '../library'

/** 相似推荐一次要 12 张图、封面补查一次扫多站：限并发，避免瞬间打满上游与浏览器连接。 */
const tmdbLimit = createLimiter(4)
const vodLimit = createLimiter(2)

const searchProvider: Provider<FilmSearchResponse> = {
  id: 'search',
  load: async key => {
    const data = await getJson<FilmSearchResponse>(`/api/search?wd=${encodeURIComponent(key)}`)
    return data.list?.length ? data : null
  }
}

const vodProvider: Provider<VodLookupResult> = {
  id: 'vod',
  load: async key => {
    const result = await vodLimit(() =>
      getJson<VodLookupResult>(`/api/vod-lookup?name=${encodeURIComponent(key)}`)
    )
    // 服务端「没有这部片」时返回两个 null：这是确无结果，值得负缓存。
    return result.pic !== null || result.fields !== null ? result : null
  }
}

const detailProvider: Provider<FilmDetail> = {
  id: 'detail',
  load: key =>
    getJson<FilmDetail>(`/api/film-detail?name=${encodeURIComponent(key)}`, {
      headers: { accept: 'application/json' }
    })
}

const similarProvider: Provider<SimilarResult> = {
  id: 'similar',
  load: key =>
    getJson<SimilarResult>(`/api/film-similar?name=${encodeURIComponent(key)}`, {
      headers: { accept: 'application/json' }
    })
}

/** 静态索引优先：服务端直出的数据里有图就不必再问上游。 */
const staticPosterProvider: Provider<string> = {
  id: 'static',
  load: key => Promise.resolve(staticPosterOf(key))
}

const tmdbPosterProvider: Provider<string> = {
  id: 'tmdb',
  load: async key => {
    const data = await tmdbLimit(() =>
      getJson<{ results?: { poster_path?: string }[] }>(
        buildTmdbUrl('/search/multi', { query: cleanPosterName(key), language: 'zh-CN' })
      )
    )
    const results = data.results ?? []
    const found = results.find(item => item.poster_path) ?? results[0]
    return found?.poster_path ? `${TMDB_IMG_URL}${found.poster_path}` : null
  }
}

/** 图床源复用 vod.lookup：同一部片不会为了「取封面」和「取简介」各扫一遍全网。 */
const vodPosterProvider: Provider<string> = {
  id: 'vod',
  load: async key => {
    const hit = await RESOURCES.vodLookup.load(cleanPosterName(key))
    const pic = hit?.pic
    return pic && !isBadPic(pic) ? pic : null
  }
}

/**
 * 片库按「筛选条件」一条条目、内部存页数组：切页与回退命中同一条，失效也只失效一条。
 * 页码只出现在入参里，存储键由 normalizeLibraryKey 抹掉。
 */
const libraryProvider: Provider<LibraryPages> = {
  id: 'library',
  load: async (key, init) => {
    const { type, year, area, pg } = parseLibraryKey(key)
    const params = new URLSearchParams({ type, pg: String(pg) })
    if (year) params.set('year', year)
    if (area) params.set('area', area)

    const page = await getJson<LibraryPage & { error?: string }>(`/api/library?${params}`, {
      signal: init?.signal
    })
    if (page.error) throw new Error(page.error)
    return { pages: { ...init?.current?.pages, [pg]: page } }
  }
}

const historyProvider: Provider<KvEntry[]> = {
  id: 'history',
  load: async () =>
    decodeHistory(
      await getText('/api/history', {
        credentials: 'same-origin',
        headers: { accept: 'text/plain' }
      })
    )
}

/**
 * 统一信封下行：一次取回该身份的全部个人记录（每类一行，键固定）。
 * 服务端已按 schema 收敛过，这里只做信封校验，坏条目丢弃而不影响其余。
 */
const recordsProvider: Provider<RecordEnvelope<unknown>[]> = {
  id: 'records',
  load: async () => {
    const data = await getJson<{ records?: unknown[] }>('/api/records', {
      credentials: 'same-origin',
      headers: { accept: 'application/json' }
    })
    const list = Array.isArray(data?.records) ? data.records : []
    return list
      .map(parseRecord)
      .filter((item): item is RecordEnvelope<unknown> => item !== null)
  }
}

/**
 * 首批资源。
 *
 * 负缓存只覆盖「上游明确答复无结果」（搜索空列表、采集站无记录、TMDB 无图）；
 * 4xx/5xx 一律按错误处理、不写负缓存——把瞬时故障缓存成「确无结果」比多打一次请求更糟。
 */
export const RESOURCES = {
  searchFilm: createResource<FilmSearchResponse>({
    name: 'search.film',
    version: 1,
    retention: 'cold',
    scope: ['memory', 'idb'],
    negative: true,
    normalize: normalizeName,
    providers: [searchProvider]
  }),
  vodLookup: createResource<VodLookupResult>({
    name: 'vod.lookup',
    version: 1,
    retention: 'cold',
    scope: ['memory', 'idb'],
    negative: true,
    normalize: normalizeName,
    providers: [vodProvider]
  }),
  filmDetail: createResource<FilmDetail>({
    name: 'film.detail',
    version: 1,
    retention: 'warm',
    scope: ['memory', 'idb'],
    normalize: normalizeName,
    providers: [detailProvider]
  }),
  filmSimilar: createResource<SimilarResult>({
    name: 'film.similar',
    version: 1,
    retention: 'warm',
    scope: ['memory', 'idb'],
    normalize: normalizeName,
    providers: [similarProvider]
  }),
  posterTmdb: createResource<string>({
    name: 'poster.tmdb',
    version: 1,
    retention: 'warm',
    scope: ['memory', 'idb'],
    negative: true,
    normalize: normalizePosterName,
    providers: [staticPosterProvider, tmdbPosterProvider]
  }),
  posterVod: createResource<string>({
    name: 'poster.vod',
    version: 1,
    retention: 'warm',
    scope: ['memory', 'idb'],
    negative: true,
    normalize: normalizePosterName,
    providers: [vodPosterProvider]
  }),
  libraryPage: createResource<LibraryPages>({
    name: 'library.page',
    version: 2,
    retention: 'hot',
    scope: ['memory', 'idb'],
    normalize: normalizeLibraryKey,
    providers: [libraryProvider]
  }),
  /** 「最新」时效性强，单独一档：档位是资源级常量，无法按 key 变化。 */
  libraryLatest: createResource<LibraryPages>({
    name: 'library.latest',
    version: 2,
    retention: 'realtime',
    scope: ['memory', 'idb'],
    normalize: normalizeLibraryKey,
    providers: [libraryProvider]
  }),
  /** 观看历史下行只做会话内节流，不落盘：换 UID 必须立刻失效。 */
  historyPull: createResource<KvEntry[]>({
    name: 'history.pull',
    version: 1,
    retention: 'realtime',
    scope: ['memory'],
    normalize: normalizeName,
    providers: [historyProvider]
  }),
  /** 个人记录下行同样只按会话节流、不落盘：换 UID 必须立刻失效。 */
  recordsPull: createResource<RecordEnvelope<unknown>[]>({
    name: 'records.pull',
    version: 1,
    retention: 'realtime',
    scope: ['memory'],
    normalize: normalizeName,
    providers: [recordsProvider]
  })
} as const
