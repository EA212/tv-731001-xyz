'use client'

import { useEffect, useMemo, useState } from 'react'
import { streamSearch } from './search-stream'
import { groupResults } from './data'
import { isBadPic } from './poster'
import { createRanker, ensureEnhancers, normalizationVersion, type Ranker } from './search-rank'
import { getPoster, loadPoster, seedPoster } from './posters/store'
import type { Group, SearchResult } from './types'

const ENABLE_TMDB_POSTER_FALLBACK = true

export interface SearchResults {
  groups: Group[]
  /** 首批尚未到达 */
  loading: boolean
  /** 首批已到，仍在收后续站点 */
  streaming: boolean
}

/** 搜索流：按关键词流式聚合各站点结果，首批到达即给出可渲染的分组，不等最慢站点。 */
export function useSearchResults(query: string): SearchResults {
  const [rawList, setRawList] = useState<SearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const [streaming, setStreaming] = useState(false)
  /** 归一化增强器（繁简/拼音）就绪计数：变化时重算分组键与排序 */
  const [enhanceTick, setEnhanceTick] = useState(0)
  // 重排器随 hook 生命周期持有：内部候选画像缓存不落模块级
  const [ranker] = useState<Ranker>(() => createRanker())

  useEffect(() => {
    setRawList([])
    if (!query) {
      setLoading(false)
      setStreaming(false)
      return
    }

    const ctrl = new AbortController()
    setLoading(true)
    setStreaming(true)
    streamSearch(query, {
      signal: ctrl.signal,
      onBatch: items => {
        if (ctrl.signal.aborted) return
        setRawList(prev => prev.concat(items))
        setLoading(false) // 首批到达即出卡片，不等最慢站点
      },
      onDone: () => {
        if (!ctrl.signal.aborted) { setLoading(false); setStreaming(false) }
      }
    }).catch(err => {
      if (ctrl.signal.aborted) return
      console.error('搜索失败', err)
      setLoading(false)
      setStreaming(false)
    })
    return () => ctrl.abort()
  }, [query])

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

  return { groups, loading, streaming }
}
