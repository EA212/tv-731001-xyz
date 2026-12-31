/**
 * 资源注册表：全站可缓存数据的唯一事实来源。
 *
 * 新增可缓存数据只能在这里加一行声明（名字、版本、档位、层级、负缓存、降级链），
 * 不允许在业务文件里自建缓存——审计脚本按这张表核对，绕过即构建失败。
 */
import { createResource, type Provider } from './resource'
import { HttpError, getJson, getJsonWithPolicy, getText } from './http'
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
import { parseActorPerson, type ActorPerson, type TmdbPersonPayload } from '../actors/person'
import type { StaticData } from '../types'
import { parseClickSummaryKey, type ClickSummary } from '../click-stats'
import type {
  ExpoBrief,
  ExpoCollection,
  ExpoGems,
  ExpoOnDemand,
  ExpoProfile,
  ExpoRadar,
  ExpoRatings,
  ExpoTonight,
  ImdbTop
} from '../expo'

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

/**
 * 演员照片 / 档案（TMDB /person/{id}，zh-CN）：键为 person_id。
 * 静态数据包只有 ID 与文字列，照片与最新资料按 ID 走同一条 TMDB 通道现取；
 * 上游 404 视为「确无此人」交给负缓存，其余故障按错误抛出让界面回退静态备份（不写负缓存）。
 */
const actorPersonProvider: Provider<ActorPerson> = {
  id: 'tmdb',
  load: async key => {
    const id = Number.parseInt(key, 10)
    if (!Number.isFinite(id) || id <= 0) return null
    try {
      const data = await tmdbLimit(() =>
        getJson<TmdbPersonPayload>(buildTmdbUrl(`/person/${id}`, { language: 'zh-CN' }), { timeout: 8000 })
      )
      return parseActorPerson(data)
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return null
      throw error
    }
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
 *
 * 走响应头驱动的缓存契约（同影展）：fresh 由服务端 DAILY_READ 档位声明，ETag 取自镜像保存时间；
 * 服务端回 304 时沿用当前整条 pages（只续期）。
 */
const libraryProvider: Provider<LibraryPages> = {
  id: 'library',
  loadWithPolicy: async (key, init) => {
    const { type, year, area, pg } = parseLibraryKey(key)
    const params = new URLSearchParams({ type, pg: String(pg) })
    if (year) params.set('year', year)
    if (area) params.set('area', area)

    const result = await getJsonWithPolicy<LibraryPage & { error?: string }>(`/api/library?${params}`, {
      signal: init?.signal,
      etag: init?.etag
    })
    if (result.notModified) return { value: null, notModified: true, meta: result.meta }
    const page = result.data
    if (!page || page.error) throw new Error(page?.error || 'library page empty')
    return { value: { pages: { ...init?.current?.pages, [pg]: page } }, meta: result.meta }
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
/**
 * 点击内参聚合：站内点击内参（点击率监控）读端。
 * 键为 kind|days|limit（见 click-stats.ts），命中 hot 档缓存；失败按缓存层统一降级，不特殊处理。
 */
const clickSummaryProvider: Provider<ClickSummary> = {
  id: 'click-summary',
  load: async key => {
    const { kind, days, limit } = parseClickSummaryKey(key)
    const params = new URLSearchParams({ days: String(days), limit: String(limit) })
    if (kind) params.set('kind', kind)
    return getJson<ClickSummary>(`/api/clicks-summary?${params}`, {
      headers: { accept: 'application/json' }
    })
  }
}

/* ---------------------------------------------------------------- 机佬影展各栏目 */

const JSON_ACCEPT = { headers: { accept: 'application/json' } } as const

/**
 * 影展各栏目的取数：读模型接口（服务端成稿行），响应头带统一缓存契约（Cache-Control + ETag）。
 * fresh / stale 窗口与 ETag 都由响应头换算（getJsonWithPolicy），前端不再写死 TTL；
 * 上一次的 ETag 作为 If-None-Match 回传，未出新刊时服务端回 304 → 沿用旧值只续期。
 */
function expoPolicyProvider<T>(id: string, url: string | ((key: string) => string)): Provider<T> {
  return {
    id,
    loadWithPolicy: async (key, init) => {
      const result = await getJsonWithPolicy<T>(typeof url === 'function' ? url(key) : url, {
        signal: init?.signal,
        etag: init?.etag
      })
      return { value: result.data, notModified: result.notModified, meta: result.meta }
    }
  }
}

const expoBriefProvider = expoPolicyProvider<ExpoBrief>('expo-brief', '/api/expo-brief')

const expoRadarProvider = expoPolicyProvider<ExpoRadar>('expo-radar', key => {
  const days = Number.parseInt(key.replace(/[^\d]/g, ''), 10) || 14
  return `/api/expo-radar?days=${Math.min(30, Math.max(7, days))}`
})

const expoTonightProvider = expoPolicyProvider<ExpoTonight>('expo-tonight', '/api/expo-tonight')

const expoRatingsProvider = expoPolicyProvider<ExpoRatings>('expo-ratings', '/api/expo-ratings')

const expoOnDemandProvider = expoPolicyProvider<ExpoOnDemand>('expo-ondemand', '/api/expo-ondemand')

const expoProfileProvider = expoPolicyProvider<ExpoProfile>('expo-profile', '/api/expo-profile')

const expoCollectionProvider = expoPolicyProvider<ExpoCollection>('expo-collection', '/api/expo-collection')

const expoGemsProvider = expoPolicyProvider<ExpoGems>('expo-gems', '/api/expo-gems')

/** B3 IMDb 影史榜：scripts/build-imdb-top.mjs 离线产出的静态 JSON（不是实时接口）。 */
const imdbTopProvider: Provider<ImdbTop> = {
  id: 'imdb-top',
  load: () => getJson<ImdbTop>('/static-data/imdb-top.json', JSON_ACCEPT)
}

/**
 * 首页热榜 + Hero：本地静态 JSON（public/static-data.json）就是它的 provider。
 * 和全站其它数据同一套缓存内核：内存 → IndexedDB → 这个 provider 兜底，TTL / 容量淘汰一致。
 * 以后要接云端或个性化推荐，只需往 providers 里加一条，不用另起炉灶。
 */
const homeFeedProvider: Provider<StaticData> = {
  id: 'home-feed',
  load: () => getJson<StaticData>('/static-data.json', JSON_ACCEPT)
}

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
    version: 3,
    retention: 'hot',
    scope: ['memory', 'idb'],
    normalize: normalizeLibraryKey,
    providers: [libraryProvider]
  }),
  /** 「最新」同样走响应头驱动的缓存契约（服务端 DAILY_READ）；档位只当拿不到响应头时的兜底。 */
  libraryLatest: createResource<LibraryPages>({
    name: 'library.latest',
    version: 3,
    retention: 'hot',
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
  }),
  /** 点击内参聚合（/api/clicks-summary）：按目标汇总 clicks / 独立设备数，给点击内参榜用。 */
  clicksSummary: createResource<ClickSummary>({
    name: 'clicks.summary',
    version: 1,
    retention: 'hot',
    scope: ['memory', 'idb'],
    normalize: normalizeName,
    providers: [clickSummaryProvider]
  }),
  /** A1 今日风向：当日快照里的多源热榜 + 跨榜交叉焦点。 */
  expoBrief: createResource<ExpoBrief>({
    name: 'expo.brief',
    version: 2,
    retention: 'hot',
    scope: ['memory', 'idb'],
    normalize: normalizeName,
    providers: [expoBriefProvider]
  }),
  /** A2 榜单雷达：基于 hot_snapshot 历史的名次变化与月榜。 */
  expoRadar: createResource<ExpoRadar>({
    name: 'expo.radar',
    version: 2,
    retention: 'hot',
    scope: ['memory', 'idb'],
    normalize: normalizeName,
    providers: [expoRadarProvider]
  }),
  /** A3 今晚播出：TVmaze 排期 + Trakt 期待榜 + TMDb 在播。 */
  expoTonight: createResource<ExpoTonight>({
    name: 'expo.tonight',
    version: 2,
    retention: 'hot',
    scope: ['memory', 'idb'],
    normalize: normalizeName,
    providers: [expoTonightProvider]
  }),
  /** B1 四个世界四种分数：TMDb / 豆瓣 / OMDb 多站评分对照（成稿读库，fresh 由响应头声明，不再用一天 warm 档）。 */
  expoRatings: createResource<ExpoRatings>({
    name: 'expo.ratings',
    version: 2,
    retention: 'hot',
    scope: ['memory', 'idb'],
    normalize: normalizeName,
    providers: [expoRatingsProvider]
  }),
  /** B2 可播热度周报：采集站片库的线路数 / 更新进度 / 长期热度。 */
  expoOnDemand: createResource<ExpoOnDemand>({
    name: 'expo.ondemand',
    version: 2,
    retention: 'hot',
    scope: ['memory', 'idb'],
    normalize: normalizeName,
    providers: [expoOnDemandProvider]
  }),
  /** C1 人物特稿：今日热门主创的人物小传与片单。 */
  expoProfile: createResource<ExpoProfile>({
    name: 'expo.profile',
    version: 2,
    retention: 'hot',
    scope: ['memory', 'idb'],
    normalize: normalizeName,
    providers: [expoProfileProvider]
  }),
  /** C2 系列片补完计划：今日热门里的系列片时间线（fresh 由响应头声明，不再用一天 warm 档）。 */
  expoCollection: createResource<ExpoCollection>({
    name: 'expo.collection',
    version: 2,
    retention: 'hot',
    scope: ['memory', 'idb'],
    normalize: normalizeName,
    providers: [expoCollectionProvider]
  }),
  /** C3 冷门佳片抢救室：每日轮换母题的高分低票片单。 */
  expoGems: createResource<ExpoGems>({
    name: 'expo.gems',
    version: 2,
    retention: 'hot',
    scope: ['memory', 'idb'],
    normalize: normalizeName,
    providers: [expoGemsProvider]
  }),
  /** 首页：四板块榜 + Hero。归入统一缓存架构（内存 → IDB → 本地静态 JSON 兜底），warm 档（一天新鲜 / 七天可回退）。 */
  homeFeed: createResource<StaticData>({
    name: 'home.feed',
    version: 1,
    retention: 'warm',
    scope: ['memory', 'idb'],
    normalize: normalizeName,
    providers: [homeFeedProvider]
  }),
  /** B3 IMDb 影史榜：离线静态数据，warm 档缓存。 */
  imdbTop: createResource<ImdbTop>({
    name: 'imdb.top',
    version: 1,
    retention: 'warm',
    scope: ['memory', 'idb'],
    normalize: normalizeName,
    providers: [imdbTopProvider]
  }),
  /** 机佬演员：按 person_id 取 TMDB 影人档案与头像；静态数据包只作首屏与备份。 */
  actorPerson: createResource<ActorPerson>({
    name: 'actor.person',
    version: 1,
    retention: 'warm',
    scope: ['memory', 'idb'],
    negative: true,
    normalize: normalizeName,
    providers: [actorPersonProvider]
  })
} as const
