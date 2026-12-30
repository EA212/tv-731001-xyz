'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { groupResults } from './data'
import { isBadPic } from './poster'
import { createRanker, ensureEnhancers, normalizationVersion, type Ranker } from './search-rank'
import { ensureTradConverter } from './search-rank/enhance'
import { createRuntimeCascade, type Cascade } from './search-cascade'
import { getPoster, loadPoster, seedPoster } from './posters/store'
import type { Group, SearchResult } from './types'

const ENABLE_TMDB_POSTER_FALLBACK = true

/** 搜索耗时：首批到达的本地时钟 + 流式总耗时（均毫秒时间戳/时长）。 */
export interface SearchTiming {
  /** 首批到达的本地时间；未到达为 null */
  firstAt: number | null
  /** 流式收完时的总耗时；未收完为 null */
  elapsedMs: number | null
}

const EMPTY_TIMING: SearchTiming = { firstAt: null, elapsedMs: null }

export interface SearchResults {
  groups: Group[]
  /** 首批尚未到达 */
  loading: boolean
  /** 首批已到，仍在收后续站点 */
  streaming: boolean
  timing: SearchTiming
  /** 级联追加候选流时的小灰字提示（如「已同时搜索：变形金刚5」）；无则 null */
  hint: string | null
}

/**
 * 搜索流：由查询改写级联（search-cascade）驱动，按关键词流式聚合各站点结果，
 * 首批到达即给出可渲染的分组，不等最慢站点；主形不饱和时才追加变体/纠错/规范形波次。
 */
export function useSearchResults(query: string): SearchResults {
  const [rawList, setRawList] = useState<SearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const [streaming, setStreaming] = useState(false)
  /** 归一化增强器（繁简/拼音）就绪计数：变化时重算分组键与排序 */
  const [enhanceTick, setEnhanceTick] = useState(0)
  /** 带上 query 标记的耗时状态：切词首帧不会闪出上一轮的旧时间 */
  const [timing, setTiming] = useState<SearchTiming & { query: string }>({
    query: '',
    ...EMPTY_TIMING
  })
  /** 带上 query 标记的级联提示：切词首帧不会闪出上一轮的候选词 */
  const [hint, setHint] = useState<{ query: string; text: string | null }>({ query: '', text: null })
  const firstAtRef = useRef<number | null>(null)
  // 级联编排器随 hook 生命周期持有：联想会话缓存建在闭包里，不落模块级
  const [cascade] = useState<Cascade>(() => createRuntimeCascade())
  // 重排器随 hook 生命周期持有：内部候选画像缓存不落模块级
  const [ranker] = useState<Ranker>(() => createRanker())

  useEffect(() => {
    setRawList([])
    setHint({ query, text: null })
    firstAtRef.current = null
    setTiming({ query, ...EMPTY_TIMING })
    if (!query) {
      setLoading(false)
      setStreaming(false)
      return
    }

    let alive = true
    setLoading(true)
    setStreaming(true)

    /** 首批（或空结果收尾）到达时记下本地时钟，右侧秒数从此开始计时。 */
    const markFirst = () => {
      if (firstAtRef.current !== null) return firstAtRef.current
      const now = Date.now()
      firstAtRef.current = now
      setTiming({ query, firstAt: now, elapsedMs: null })
      return now
    }

    const fail = (err: unknown) => {
      if (!alive) return
      console.error('搜索失败', err)
      const first = markFirst()
      setTiming({ query, firstAt: first, elapsedMs: Math.max(0, Date.now() - first) })
      setLoading(false)
      setStreaming(false)
    }

    // 繁简增强器先就绪：查询侧主形必须 t2s 可用（失败时降级为原文直发，不阻塞搜索）
    void ensureTradConverter()
      .then(() => {
        if (!alive) return
        cascade.start(query, {
          onBatch: items => {
            if (!alive) return
            markFirst()
            setRawList(prev => prev.concat(items))
            setLoading(false) // 首批到达即出卡片，不等最慢站点
          },
          onHint: text => {
            if (alive) setHint({ query, text })
          },
          onDone: () => {
            if (!alive) return
            const first = markFirst()
            setTiming({ query, firstAt: first, elapsedMs: Math.max(0, Date.now() - first) })
            setLoading(false)
            setStreaming(false)
          }
        })
      })
      .catch(fail)

    return () => {
      alive = false
      cascade.abort()
    }
  }, [cascade, query])

  // 繁简转换器提前预热：不等首次搜索才开始下载/初始化（查询侧主形 t2s 依赖它）
  useEffect(() => {
    void ensureTradConverter()
  }, [])

  // 重资源增强器按需懒加载：繁→简必加载，拼音仅拉丁查询加载；就绪后才重算一次
  useEffect(() => {
    if (!query) return
    let alive = true
    const before = normalizationVersion()
    void ensureEnhancers(query).then(() => {
      if (alive && normalizationVersion() !== before) setEnhanceTick(tick => tick + 1)
    })
    return () => { alive = false }
  }, [query])

  // 缺图补图：流式每批只对缺图片名触发一次 TMDB 查询，结果进统一海报仓库
  useEffect(() => {
    if (!ENABLE_TMDB_POSTER_FALLBACK || rawList.length === 0) return
    const names = new Set<string>()
    for (const item of rawList) {
      if (item.vod_name && isBadPic(item.vod_pic)) names.add(item.vod_name)
    }
    for (const name of names) {
      if (getPoster(name, 'tmdb') === undefined) void loadPoster(name, 'tmdb')
    }
  }, [rawList])

  // ---- 派生数据：先归一化分组，再按相关度稳定重排 ----
  // enhanceTick 只表达「增强器就绪后分组键要按新规则重算」，不是回调内的真实依赖
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const grouped = useMemo(() => groupResults(rawList), [rawList, enhanceTick])
  const groups = useMemo(() => ranker.rank(grouped, query), [ranker, grouped, query])

  // 搜索结果的采集站封面同步进仓库：详情/相似若图源一致可直接复用，不再补查。
  useEffect(() => {
    for (const group of groups) seedPoster(group.name, 'vod', group.pic)
  }, [groups])

  return {
    groups,
    loading,
    streaming,
    timing: timing.query === query
      ? { firstAt: timing.firstAt, elapsedMs: timing.elapsedMs }
      : EMPTY_TIMING,
    hint: hint.query === query ? hint.text : null
  }
}
