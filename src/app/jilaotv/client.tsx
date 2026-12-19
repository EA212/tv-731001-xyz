/* eslint-disable @next/next/no-img-element */
'use client'

import { useState, useEffect, useRef, useCallback, useMemo, Suspense } from 'react'
import type { ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { useSearchParams } from 'next/navigation'
import { Search, Play, X, Tv, Heart, Check, Loader2, Sparkles, ChevronRight, Settings, UserRound, Info } from 'lucide-react'
import { fetchJson, loadScript } from '../../lib/api'
import { streamSearch } from '../../lib/search-stream'
import { lookupPoster, isBadPic, setStaticPosters } from '../../lib/poster'
import { filmSearchResource } from '../../lib/search-query'
import { useSmallPosters } from '../../lib/use-poster-lookup'
import { resolvePosterSources, resolveZoomPoster } from '../../lib/image-loading/resolve'
import { groupResults, parseEpisodes } from '../../lib/data'
import { applyShareParams, clearShareParams, readShareTarget } from '../../lib/deeplink'
import type { ShareTarget } from '../../lib/deeplink'
import { ResultCard, HotSection, SECTIONS } from '../../components/Cards'
import { BuildStamp } from '../../components/BuildStamp'
import { PullHint } from '../../components/PullHint'
import { FilmDetailPanel } from '../../components/FilmDetailPanel'
import { FilmProfileSummary } from '../../components/film-profile/FilmProfileSummary'
import { SimilarPanel } from '../../components/SimilarPanel'
import { ImageLightbox } from '../../components/media/ImageLightbox'
import { NavMenu } from '../../components/nav/NavMenu'
import { SettingsPanel } from '../../components/nav/SettingsPanel'
import { PersonalPanel } from '../../components/nav/PersonalPanel'
import { usePullToContinue } from '../../lib/use-pull-to-continue'
import { usePreferences } from '../../lib/prefs'
import { ensureUid } from '../../lib/identity'
import { recordSearch } from '../../lib/search-history'
import {
  markCompleted,
  mergeRemote,
  recordProgress,
  resolveResume,
  resumeHintFor,
  syncSnapshot,
  toggleFavorite,
  useIsFavorited,
  watchId
} from '../../lib/watch-history'
import { pullHistory, pushHistory } from '../../lib/history/sync'
import type { ResumeHint, WatchContext, WatchEntry } from '../../lib/watch-history'
import { bindPlaybackTracking, seekWhenReady } from '../../lib/playback'
import { formatDuration } from '../../lib/format'
import type { CuratedFilm } from '../../lib/curate'
import type {
  StaticData, SearchResult, Group, Source, Episode, DPlayerInstance
} from '../../lib/types'

const SpaceView = dynamic(() => import('./space'), { ssr: false })

const ENABLE_TMDB_POSTER_FALLBACK = true
const HERO_INTERVAL = 6_000

const getLatencyClass = (ms: number) =>
  ms < 500 ? 'dot-green' : ms < 2000 ? 'dot-yellow' : 'dot-red'

function JilaotvContent({ initialData }: { initialData: StaticData }) {
  const searchParams = useSearchParams()

  // URL 是唯一状态源：搜索、刷新恢复、浏览器前进/后退都由它驱动。
  const q = searchParams.get('q') ?? ''
  const d = searchParams.get('d') ?? ''
  const topic = searchParams.get('topic') ?? ''
  const searched = q.length > 0

  // 仅首屏捕获分享线索：详情开合会写 d/sid，但不应反过来驱动搜索或还原。
  const [bootShare] = useState(() => readShareTarget(new URLSearchParams(searchParams.toString())))
  // 空间与详情正交：space=1 即空间在场，详情由 d 叠加在上层（z-index 更高），互不否决。
  const spaceOpen = searchParams.get('space') === '1'

  const [spaceLoaded, setSpaceLoaded] = useState(false)
  const [keyword, setKeyword] = useState(q)
  const [rawList, setRawList] = useState<SearchResult[]>([])
  const [loading, setLoading] = useState(false)   // 首批尚未到达
  const [streaming, setStreaming] = useState(false) // 首批已到，仍在收后续站点
  const [imageMap, setImageMap] = useState<Record<string, string>>({})
  const [scrolled, setScrolled] = useState(false)
  const [heroIndex, setHeroIndex] = useState(0)

  // ---- 偏好与弹层：偏好落 localStorage，弹层是纯 UI 状态不写 URL ----
  const preferences = usePreferences()
  const isDark = preferences.theme === 'dark'
  const [menu, setMenu] = useState<'settings' | 'user' | null>(null)

  const [showDetail, setShowDetail] = useState(false)
  const [detailExpanded, setDetailExpanded] = useState(false)
  const [similarExpanded, setSimilarExpanded] = useState(false)
  const [currentGroup, setCurrentGroup] = useState<Group | null>(null)
  const [currentSource, setCurrentSource] = useState<Source | null>(null)
  const [episodeList, setEpisodeList] = useState<Episode[]>([])
  const [activeEpisode, setActiveEpisode] = useState<{ index: number; name: string }>({
    index: 0,
    name: '正片'
  })
  const [currentUrl, setCurrentUrl] = useState('')
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [resumeToast, setResumeToast] = useState('')
  const [zoomPoster, setZoomPoster] = useState<{ src: string; alt: string; group: Group } | null>(null)

  // 收藏只认片名，就是这条历史记录上的一个标志位。
  const favorited = useIsFavorited(currentGroup?.name ?? '')

  const pullHint = useRef<HTMLDivElement>(null)
  const dplayerRef = useRef<DPlayerInstance | null>(null)
  const detailAbort = useRef<AbortController | null>(null)
  const speedAbort = useRef<AbortController | null>(null)
  /** 续播落点按播放地址绑定：只有真正播到那一集才生效，换集/换线路不会串。 */
  const pendingSeek = useRef<{ url: string; position: number } | null>(null)
  const posterRequested = useRef(new Set<string>())
  const posterAbort = useRef<AbortController | null>(null)

  // 静态索引只需在客户端注册一次；数据本身由服务端直出，无额外请求。
  useEffect(() => setStaticPosters(initialData), [initialData])

  // ---- 主题：单一来源，只用 effect 同步到 DOM（首帧由 layout 的内联脚本兜底防闪） ----
  useEffect(() => {
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
  }, [isDark])

  // ---- 匿名身份：首次访问即生成并落盘，后续读取沿用（不在渲染期生成，避免水合不一致） ----
  useEffect(() => {
    ensureUid()
  }, [])

  // 详情或影展打开时收起顶栏弹层，避免浮层压在内容之上。
  useEffect(() => {
    if (showDetail || spaceOpen) setMenu(null)
  }, [showDetail, spaceOpen])

  useEffect(() => {
    if (!resumeToast) return
    const id = window.setTimeout(() => setResumeToast(''), 3_200)
    return () => window.clearTimeout(id)
  }, [resumeToast])

  // 空间首次进入才加载 chunk；之后保留实例，退出有滑出动画、回来仍保留上次的影展。
  useEffect(() => { if (spaceOpen) setSpaceLoaded(true) }, [spaceOpen])
  // 顶栏浮层（设置/个人）与策展空间一样锁定背景滚动：浮层内照常滚，背后页面不动。
  useEffect(() => {
    document.body.style.overflow = spaceOpen || menu ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [spaceOpen, menu])

  // ---- 滚动：rAF 节流 + passive，且只存布尔阈值 ----
  useEffect(() => {
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        setScrolled(window.scrollY > 50)
        frame = 0
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])

  // ---- Hero 自动轮播：原生定时器，不引入 bootstrap ----
  const heroList = initialData.heroList ?? []
  useEffect(() => {
    if (heroList.length < 2) return
    const id = window.setInterval(
      () => setHeroIndex(i => (i + 1) % heroList.length),
      HERO_INTERVAL
    )
    return () => window.clearInterval(id)
  }, [heroList.length])

  // ---- 搜索：流式逐批到达，首批即可渲染；分享直达时让路，绝不重跑全量搜索 ----
  useEffect(() => {
    setKeyword(q)
    setRawList([])
    setImageMap({})
    posterRequested.current.clear()
    posterAbort.current?.abort()
    posterAbort.current = null

    // 搜索只由 q 驱动：详情开合不改 q，所以开/关详情永不重搜；
    // 分享落地也照常补齐列表，接收者关掉详情就能看到同一批结果。
    if (!q) {
      setLoading(false)
      setStreaming(false)
      return
    }

    const ctrl = new AbortController()
    posterAbort.current = new AbortController()
    setLoading(true)
    setStreaming(true)
    streamSearch(q, {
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
      if (!ctrl.signal.aborted) {
        console.error('搜索失败', err)
        setLoading(false)
        setStreaming(false)
      }
    })
    return () => { ctrl.abort(); posterAbort.current?.abort() }
  }, [q])

  // ---- 缺图补图：按片名去重，流式每批只对新片名请求一次，不重复打 TMDb ----
  useEffect(() => {
    if (!ENABLE_TMDB_POSTER_FALLBACK || rawList.length === 0) return
    const ctrl = posterAbort.current
    if (!ctrl) return
    const names = [...new Set(rawList.filter(i => isBadPic(i.vod_pic)).map(i => i.vod_name))]
      .filter(name => name && !posterRequested.current.has(name))
    if (names.length === 0) return
    names.forEach(name => posterRequested.current.add(name))
    names.forEach(name => {
      lookupPoster(name)
        .then(url => {
          if (url && !ctrl.signal.aborted) setImageMap(prev => ({ ...prev, [name]: url }))
        })
        .catch(() => posterRequested.current.delete(name))
    })
  }, [rawList])

  // ---- 派生数据：只在 rawList 变化时重算 ----
  const groups = useMemo(() => groupResults(rawList), [rawList])

  // 搜索结果：图源与加载方式独立配置；TMDB 源或渐进加载时才按片名批量取 TMDB 小图。
  const searchLoadMode = preferences.posterLoadModes.search
  const searchSource = preferences.posterImageSources.search
  const searchSize = preferences.posterImageSizes.search
  const searchNames = useMemo(() => groups.map(group => group.name), [groups])
  const smallPosters = useSmallPosters(
    searchNames,
    searched && (searchSource === 'tmdb' || searchLoadMode === 'progressive')
  )

  // ---- 浏览器后退关掉详情（d 参数由 URL 驱动） ----
  useEffect(() => {
    if (d) return
    setShowDetail(false)
    setCurrentGroup(null)
    setCurrentSource(null)
    setEpisodeList([])
    setCurrentUrl('')
    setActiveEpisode({ index: 0, name: '正片' })
  }, [d])

  // ---- 播放器：按需加载脚本；就绪后挂载进度采集与断点续播 ----
  // 依赖刻意只取原始值（名称/站点/集号），避免线路测速回写 group 时重建播放器。
  const sourceKey = currentSource?.site_key ?? ''
  const vodId = currentSource?.vod_id ?? ''
  const sourceName = currentSource?.site_name ?? ''
  const groupName = currentGroup?.name ?? ''
  const groupPic = currentGroup?.pic ?? ''

  useEffect(() => {
    if (!showDetail || !currentUrl) return
    let cancelled = false
    let unbind: (() => void) | undefined
    const needed = [loadScript('/js/DPlayer.min.js')]
    if (currentUrl.includes('.m3u8')) needed.push(loadScript('/js/hls.min.js'))

    Promise.all(needed)
      .then(() => {
        if (cancelled) return
        const container = document.getElementById('dplayer')
        const DPlayer = window.DPlayer
        if (!container || !DPlayer) return
        dplayerRef.current?.destroy()
        dplayerRef.current = new DPlayer({
          container,
          screenshot: false,
          autoplay: true,
          video: currentUrl.includes('.m3u8')
            ? { url: currentUrl, type: 'hls' }
            : { url: currentUrl }
        })

        const video = container.querySelector('video')
        if (!video || !sourceKey || !vodId) return

        const context: WatchContext = {
          id: watchId(sourceKey, vodId),
          name: groupName,
          pic: groupPic,
          siteKey: sourceKey,
          vodId,
          siteName: sourceName || sourceKey,
          episodeIndex: activeEpisode.index,
          episodeName: activeEpisode.name
        }

        unbind = bindPlaybackTracking(video, {
          onProgress: (position, duration) => recordProgress(context, position, duration),
          onEnded: () => markCompleted(context),
          // 连续看满阈值才上行一次；快照在 onProgress 之后读取，拿到的就是最新进度。
          onWatch: () => pushHistory(syncSnapshot())
        })

        const pending = pendingSeek.current
        if (!pending || pending.url !== currentUrl) return
        pendingSeek.current = null
        seekWhenReady(video, pending.position, () => {
          setResumeToast(`已从 ${formatDuration(pending.position)} 继续播放`)
        })
      })
      .catch(() => {})

    return () => {
      cancelled = true
      unbind?.()
      dplayerRef.current?.destroy()
      dplayerRef.current = null
    }
  }, [showDetail, currentUrl, sourceKey, vodId, sourceName, groupName, groupPic, activeEpisode])

  useEffect(() => () => {
    detailAbort.current?.abort()
    speedAbort.current?.abort()
  }, [])

  // ---- 操作：URL 是唯一状态源。纯客户端参数用原生 History API 即时写入，
  //      useSearchParams 同步派生 UI：不触发 RSC、无异步滞后、连续写入不互相覆盖。 ----
  const updateParams = useCallback((mutate: (p: URLSearchParams) => void) => {
    const current = new URLSearchParams(window.location.search)
    const params = new URLSearchParams(current)
    mutate(params)
    const qs = params.toString()
    if (qs === current.toString()) return
    const path = window.location.pathname
    history.pushState(null, '', qs ? `${path}?${qs}` : path)
  }, [])

  const doSearch = useCallback((value: string) => {
    const kw = value.trim()
    if (kw) updateParams(p => {
      p.set('q', kw)
      clearShareParams(p)
      p.delete('space')
      p.delete('topic')
    })
  }, [updateParams])

  const clearSearch = useCallback(() => {
    updateParams(p => { p.delete('q'); clearShareParams(p) })
  }, [updateParams])

  const openPosterZoom = useCallback((src: string, group: Group) => {
    setZoomPoster({ src, alt: group.name, group })
  }, [])

  /** 只有用户显式提交（点按钮/回车）才记搜索记录；榜单点片、分享直达不记。 */
  const submitSearch = useCallback(() => {
    const kw = keyword.trim()
    if (!kw) return
    recordSearch(kw)
    doSearch(kw)
  }, [keyword, doSearch])

  const autoSearch = useCallback((name: string) => {
    doSearch(name)
    requestAnimationFrame(() => {
      document.getElementById('search-result-anchor')?.scrollIntoView({ behavior: 'smooth' })
    })
  }, [doSearch])

  const openSearchEntry = useCallback((term: string) => {
    recordSearch(term) // 重搜即刷新时间，置顶
    autoSearch(term)
    setMenu(null)
  }, [autoSearch])

  // 进入影展即切换上下文：URL 只表达影展，不带搜索词，也不带上一步的详情线索。
  // 传入主题即直接开搜（相似推荐复用同一入口，不再另起一套）。
  const openSpace = useCallback((value?: string) => updateParams(p => {
    clearShareParams(p)
    p.delete('q')
    p.set('space', '1')
    if (value) p.set('topic', value)
    else p.delete('topic')
  }), [updateParams])
  // 顶栏浮层打开时只让浮层自己滚动，不把滑动交给进入策展空间的全局手势。
  usePullToContinue(openSpace, !spaceOpen && !showDetail && !menu && !zoomPoster, pullHint)
  const closeSpace = useCallback(() => updateParams(p => {
    p.delete('space'); p.delete('topic'); clearShareParams(p)
  }), [updateParams])
  const setSpaceTopic = useCallback((value: string) => updateParams(p => {
    p.set('space', '1'); p.set('topic', value)
  }), [updateParams])

  // ---- 线路 / 剧集：统一 abort + 一次 setState ----
  const switchSource = useCallback(async (source: Source, resume?: ResumeHint): Promise<boolean> => {
    detailAbort.current?.abort()
    const ctrl = new AbortController()
    detailAbort.current = ctrl
    setCurrentSource(source)
    setLoadingDetail(true)
    setEpisodeList([])
    try {
      const res = await fetchJson<{ list?: { vod_play_url?: string }[] }>(
        `/api/detail?site_key=${encodeURIComponent(source.site_key)}&id=${encodeURIComponent(source.vod_id)}`,
        ctrl.signal
      )
      if (ctrl.signal.aborted) return false
      const episodes = parseEpisodes(res.list?.[0]?.vod_play_url)
      setEpisodeList(episodes)

      const index =
        resume && resume.episodeIndex >= 0 && resume.episodeIndex < episodes.length
          ? resume.episodeIndex
          : 0
      const episode = episodes[index]
      if (episode) {
        pendingSeek.current =
          resume && resume.position > 0 ? { url: episode.url, position: resume.position } : null
        setActiveEpisode({ index, name: episode.name })
        setCurrentUrl(episode.url)
      }
      return episodes.length > 0
    } catch {
      if (!ctrl.signal.aborted) setEpisodeList([])
      return false
    } finally {
      if (!ctrl.signal.aborted) setLoadingDetail(false)
    }
  }, [])

  /** 按精确片名兜底一次：仅同名命中才展开，绝不模糊误播。 */
  const resolveByName = useCallback(async (name: string, resume?: ResumeHint) => {
    setLoadingDetail(true)
    try {
      const res = await filmSearchResource.load(name)
      const groups = groupResults(res.list ?? [])
      const hit = groups.find(g => g.name === name) ?? groups[0]
      if (!hit) return
      setCurrentGroup(hit)
      if (hit.sources[0]) {
        // 补到真实线路即回写 sid/sn，保证此刻的 URL 可分享、可定位（space/topic 保持不变）。
        updateParams(p => applyShareParams(p, hit.name, hit.sources[0]))
        await switchSource(hit.sources[0], resume)
      }
    } catch {
      /* 保持空线路，详情层给出提示 */
    } finally {
      setLoadingDetail(false)
    }
  }, [switchSource, updateParams])

  const openDetail = useCallback((group: Group, resume?: ResumeHint) => {
    setMenu(null)
    setCurrentGroup(group)
    setDetailExpanded(false)
    setSimilarExpanded(false)
    setShowDetail(true)
    updateParams(p => applyShareParams(p, group.name, group.sources[0]))

    // 云端备份异步回填：只补本地没有的影片，失败静默，不进首屏关键路径。
    void pullHistory().then(mergeRemote)

    speedAbort.current?.abort()
    const ctrl = new AbortController()
    speedAbort.current = ctrl
    Promise.all(group.sources.map(async source => {
      try {
        const res = await fetchJson<{ latency?: number }>(
          `/api/check?key=${encodeURIComponent(source.site_key)}`, ctrl.signal
        )
        return [source.site_key, res.latency ?? 999] as const
      } catch {
        return [source.site_key, 999] as const
      }
    })).then(pairs => {
      if (ctrl.signal.aborted) return
      const latencies = new Map(pairs)
      setCurrentGroup(prev => prev && ({
        ...prev,
        sources: prev.sources.map(s => ({ ...s, latency: latencies.get(s.site_key) ?? s.latency }))
      }))
    })

    const first = group.sources[0]
    if (!first) return
    // 没有显式落点时，按本机历史自动续播：搜索、影展、历史三个入口行为一致。
    const hint = resume ?? (preferences.resume ? resumeHintFor(watchId(first.site_key, first.vod_id)) : undefined)
    void switchSource(first, hint).then(ok => {
      // 历史里的线路可能已失效：兜底重查一次，别把人晾在空列表上。
      if (!ok && hint) void resolveByName(group.name)
    })
  }, [updateParams, switchSource, resolveByName, preferences.resume])

  /** 分享落地：定位线索先秒开详情，再用 sid 一次定点查询换当下最新线路。 */
  const resolveShare = useCallback(async (target: ShareTarget) => {
    const source: Source = {
      site_key: target.siteKey,
      vod_id: target.vodId,
      site_name: target.siteName || target.siteKey,
    }
    setCurrentGroup({ name: target.name, pic: '', sources: [source] })
    setShowDetail(true)
    setCurrentSource(source)
    if (await switchSource(source)) return

    // sid 失效才按精确片名兜底一次；仅同名命中才展开，绝不模糊误播。
    try {
      const res = await filmSearchResource.load(target.name)
      const hit = groupResults(res.list ?? []).find(g => g.name === target.name)
      if (hit?.sources[0]) {
        setCurrentGroup(hit)
        if (await switchSource(hit.sources[0])) return
      }
    } catch { /* 落到统一退化 */ }

    // 无可用线路：清掉占位线路，交给现有提示，不误播、不白屏。
    setCurrentGroup({ name: target.name, pic: '', sources: [] })
  }, [switchSource])

  const shareResolved = useRef(false)
  useEffect(() => {
    if (shareResolved.current || !bootShare) return
    shareResolved.current = true
    void resolveShare(bootShare)
  }, [bootShare, resolveShare])

  const closeDetail = useCallback(() => {
    setShowDetail(false)
    setResumeToast('')
    pendingSeek.current = null
    updateParams(clearShareParams)
  }, [updateParams])

  /** 空间点片：有线路直接播；没有线路就在详情层里按片名解析，绝不把人踢回搜索框。 */
  const openFilm = useCallback(async (film: CuratedFilm, resume?: ResumeHint) => {
    if (film.sources.length > 0) {
      openDetail({ name: film.name, pic: film.pic, sources: film.sources }, resume)
      return
    }

    setCurrentGroup({ name: film.name, pic: film.pic, sources: [] })
    setShowDetail(true)
    updateParams(p => applyShareParams(p, film.name))
    await resolveByName(film.name, resume)
  }, [openDetail, resolveByName, updateParams])

  /** 历史记录：沿用记住的线路直接进详情，并按需跳到上次的集数与时间点。 */
  const openHistoryEntry = useCallback((entry: WatchEntry) => {
    setMenu(null)
    const position = preferences.resume ? resolveResume(entry) : 0

    // 云端回填的条目只有片名，没有线路：按片名重新解析一次，仍然续播到原时间点。
    if (!entry.siteKey || !entry.vodId) {
      void openFilm(
        { name: entry.name, year: '', note: '', pic: entry.pic, sources: [] },
        { episodeIndex: entry.episodeIndex, position }
      )
      return
    }

    openDetail(
      {
        name: entry.name,
        pic: entry.pic,
        sources: [{ site_key: entry.siteKey, vod_id: entry.vodId, site_name: entry.siteName }]
      },
      { episodeIndex: entry.episodeIndex, position }
    )
  }, [openDetail, openFilm, preferences.resume])

  /** 手动选集：清掉待续播点，避免上一部片的落点串到这一集。 */
  const playEpisode = useCallback((episode: Episode, index: number) => {
    pendingSeek.current = null
    setActiveEpisode({ index, name: episode.name })
    setCurrentUrl(episode.url)
  }, [])

  /**
   * 详情页的爱心：翻这条观看记录上的收藏位，本地立即生效。
   * 没播放过也能收藏——会建一条 0 进度的记录当书签。
   */
  const toggleFav = useCallback(() => {
    const source = currentGroup?.sources[0]
    if (!currentGroup?.name || !source) return
    toggleFavorite({
      id: watchId(source.site_key, source.vod_id),
      name: currentGroup.name,
      pic: currentGroup.pic,
      siteKey: source.site_key,
      vodId: source.vod_id,
      siteName: source.site_name,
      episodeIndex: activeEpisode.index,
      episodeName: activeEpisode.name
    })
    pushHistory(syncSnapshot())
  }, [currentGroup, activeEpisode])

  /**
   * 相似推荐：展开 TMDB 相似影片面板（不走 AI 策展）。
   * 与「影片详情」互斥展开，避免两个面板同时撑开详情页。
   */
  const toggleSimilar = useCallback(() => {
    setSimilarExpanded(v => !v)
    setDetailExpanded(false)
  }, [])

  /** 相似卡片点击：按片名回到搜索结果，和手动搜索走同一条路径。 */
  const selectSimilar = useCallback((title: string) => {
    const kw = title.trim()
    if (!kw) return
    recordSearch(kw)
    updateParams(p => {
      clearShareParams(p)
      p.delete('space')
      p.delete('topic')
      p.set('q', kw)
    })
    requestAnimationFrame(() => {
      document.getElementById('search-result-anchor')?.scrollIntoView({ behavior: 'smooth' })
    })
  }, [updateParams])

  const castVideo = useCallback(() => {
    const video = document.querySelector<HTMLVideoElement & {
      webkitShowPlaybackTargetPicker?: () => void
    }>('.dplayer-video')
    if (!video) return alert('请先播放视频')
    if (video.remote && video.remote.state !== 'disconnected') {
      video.remote.prompt().catch(() => {})
    } else if (video.webkitShowPlaybackTargetPicker) {
      video.webkitShowPlaybackTargetPicker()
    } else {
      alert('您的浏览器不支持网页直接投屏，请使用浏览器菜单中的投射功能。')
    }
  }, [])

  const hero = heroList[heroIndex % heroList.length]

  return (
    <div className="app-shell">
      <nav className={`navbar-custom ${scrolled ? 'scrolled' : ''}`}>
        <div className="brand">
          <img src="/logo.png" alt="机佬TV" className="brand-logo" />
          <span className="brand-tag">MAX</span>
        </div>
        <div className="nav-actions">
          <button type="button" className="space-entry" onClick={() => openSpace()} aria-label="AI 策展空间">
            <Sparkles className="w-4 h-4" /> AI 策展空间 <ChevronRight className="w-4 h-4" />
          </button>
          <NavMenu
            open={menu === 'settings'}
            onOpenChange={next => setMenu(next ? 'settings' : null)}
            label="设置"
            icon={Settings}
          >
            <SettingsPanel />
          </NavMenu>
          <NavMenu
            open={menu === 'user'}
            onOpenChange={next => setMenu(next ? 'user' : null)}
            label="我的"
            icon={UserRound}
          >
            <PersonalPanel onOpen={openHistoryEntry} onSearchSelect={openSearchEntry} />
          </NavMenu>
        </div>
      </nav>

      {/* Hero 轮播 */}
      <section className="hero" aria-label="本周推荐">
        {hero ? (
          <div className="hero-slide" key={hero.title}>
            <div className="hero-bg" style={{ backgroundImage: `url(${hero.backdrop})` }} />
            <div className="hero-overlay">
              <div className="hero-content">
                <div className="hero-tag">本周 TOP {(heroIndex % heroList.length) + 1}</div>
                <h1 className="hero-title">{hero.title}</h1>
                <p className="hero-desc">{hero.overview}</p>
                <div className="hero-btns">
                  <button type="button" className="btn-play" onClick={() => autoSearch(hero.title)}>
                    <Play className="w-5 h-5" /> 播放
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : <div className="skeleton-hero"><div className="skeleton-hero-content" /></div>}
      </section>

      {/* 搜索：按钮独立在左，输入框自身是完整胶囊 */}
      <div className="search-section">
        <button type="button" className="search-btn" aria-label="搜索" onClick={submitSearch}>
          <Search className="w-5 h-5" />
        </button>
        <input
          type="search"
          value={keyword}
          onChange={e => setKeyword(e.target.value)}
          onKeyDown={e => {
            // 中文输入法选词时的回车不算提交，否则会拿半截拼音去搜。
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            submitSearch()
          }}
          className="search-input"
          placeholder="请输入你要查询的内容"
        />
      </div>

      {/* 榜单 */}
      {!searched && SECTIONS.map(section => (
        <HotSection
          key={section.key}
          title={section.title}
          icon={section.icon}
          sectionKey={section.key}
          items={initialData[section.field] ?? []}
          onSelect={autoSearch}
        />
      ))}

      {/* 搜索结果 */}
      <section id="search-result-anchor" className="section-container" hidden={!searched}>
        <div className="search-result-head">
          <div className="section-header">
            <div className="section-line" />
            <h2 className="section-title">搜索结果</h2>
            {streaming && (
              <span className="stream-progress" role="status">
                <Loader2 className="spin" /> 继续搜索更多片源
              </span>
            )}
          </div>
          <button type="button" className="btn-clear" onClick={clearSearch}>清除搜索 ×</button>
        </div>
        {loading ? (
          <div className="loading-row"><Loader2 className="spin" /></div>
        ) : groups.length > 0 ? (
          <div className="result-grid">
            {groups.map(group => {
              const tmdbPoster = smallPosters[group.name] ?? imageMap[group.name] ?? null
              const vodPoster = isBadPic(group.pic) ? null : group.pic
              const { src, placeholder } = resolvePosterSources({
                source: searchSource,
                mode: searchLoadMode,
                size: searchSize,
                tmdbPoster,
                vodPoster
              })
              const zoomSrc = resolveZoomPoster(
                tmdbPoster,
                searchSource === 'tmdb' && tmdbPoster ? null : vodPoster,
                searchSize
              )
              return (
                <ResultCard
                  key={group.name}
                  group={group}
                  src={src}
                  placeholder={placeholder}
                  zoomSrc={zoomSrc}
                  mode={searchLoadMode}
                  onOpen={openDetail}
                  onZoom={openPosterZoom}
                />
              )
            })}
          </div>
        ) : streaming ? (
          <div className="loading-row"><Loader2 className="spin" /></div>
        ) : (
          <p className="empty-hint">未找到相关内容，请尝试更换关键词</p>
        )}
      </section>

      <footer className="footer">
        <div>机佬TV 改编 爱吃王哥呆阿龟头 原创</div>
        <div className="footer-sub">片源与海报来自公开影视资料库</div>
        <BuildStamp />
      </footer>

      {/* 到底再下滑：进入策展空间 */}
      <PullHint side="bottom" hintRef={pullHint} label="继续下滑，进入 AI 策展空间" />

      {/* 播放详情页 */}
      <div className={`detail-overlay ${showDetail ? 'active' : ''}`} aria-hidden={!showDetail}>
        <button type="button" className="close-btn" onClick={closeDetail} aria-label="关闭">
          <X className="w-6 h-6" />
        </button>
        {currentGroup && (
          <div className="player-layout">
            <div className="video-header">
              <div>
                <h1 className="video-title">{currentGroup.name}</h1>
                <div className="video-meta">正在播放：<strong>{currentSource?.site_name ?? '—'}</strong></div>
              </div>
              <div className="video-actions">
                <button type="button" className="btn-cast" onClick={castVideo}>
                  <Tv className="w-4 h-4" /> 一键投屏
                </button>
              </div>
            </div>

            <div className="player-box"><div id="dplayer" /></div>

            {/* 线路选择上方：收藏只看图标，颜色与形状同时变化 */}
            <div className="detail-tools">
              <button
                type="button"
                className="fav-btn"
                data-on={favorited ? '' : undefined}
                aria-pressed={favorited}
                aria-label={favorited ? '取消收藏' : '收藏'}
                onClick={toggleFav}
              >
                <span className="fav-icon" aria-hidden>
                  <Heart className="fav-heart" fill={favorited ? 'currentColor' : 'none'} />
                  {favorited && <Check className="fav-check" strokeWidth={3.4} />}
                </span>
              </button>
              <button
                type="button"
                className="btn-similar"
                data-on={similarExpanded ? '' : undefined}
                aria-expanded={similarExpanded}
                onClick={toggleSimilar}
              >
                <Sparkles className="w-4 h-4" /> 相似推荐
              </button>
              <button
                type="button"
                className="btn-similar"
                data-on={detailExpanded ? '' : undefined}
                aria-expanded={detailExpanded}
                onClick={() => { setDetailExpanded(v => !v); setSimilarExpanded(false) }}
              >
                <Info className="w-4 h-4" /> 影片详情
              </button>
            </div>

            <FilmDetailPanel
              name={currentGroup.name}
              open={detailExpanded && showDetail}
              vodFields={currentGroup.vod}
            />
            <SimilarPanel name={currentGroup.name} open={similarExpanded && showDetail} onSelect={selectSimilar} />

            <div className="controls-area">
              <div className="control-block">
                <div className="panel-title">切换线路</div>
                {loadingDetail && currentGroup.sources.length === 0 ? (
                  <div className="loading-row"><Loader2 className="spin" /></div>
                ) : currentGroup.sources.length === 0 ? (
                  <p className="empty-hint">没有匹配到可播放线路，关闭后换一部试试。</p>
                ) : (
                  <div className="source-list">
                    {currentGroup.sources.map(source => (
                      <button
                        type="button"
                        key={source.site_key}
                        className={`source-pill ${currentSource?.site_key === source.site_key ? 'active' : ''}`}
                        onClick={() => switchSource(source)}
                      >
                        <span>{source.site_name}</span>
                        {source.latency != null && (
                          <>
                            <span className={`latency-dot ${getLatencyClass(source.latency)}`} />
                            <span className="latency-text">{source.latency}ms</span>
                          </>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="control-block">
                <div className="panel-title">选集播放</div>
                {loadingDetail ? (
                  <div className="loading-row"><Loader2 className="spin" /></div>
                ) : (
                  <div className="ep-grid">
                    {episodeList.map((ep, i) => (
                      <button
                        type="button"
                        key={`${ep.url}-${i}`}
                        className={`ep-btn ${currentUrl === ep.url ? 'active' : ''}`}
                        onClick={() => playEpisode(ep, i)}
                      >
                        {ep.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {spaceLoaded && (
        <SpaceView
          open={spaceOpen}
          topic={topic}
          onClose={closeSpace}
          onTopic={setSpaceTopic}
          onSelect={openFilm}
        />
      )}

      <ImageLightbox
        open={!!zoomPoster}
        src={zoomPoster?.src ?? null}
        alt={zoomPoster?.alt}
        onClose={() => setZoomPoster(null)}
        detail={
          zoomPoster ? (
            <FilmProfileSummary
              name={zoomPoster.group.name}
              vodFields={zoomPoster.group.vod}
              scene="search"
            />
          ) : undefined
        }
      />

      {resumeToast && (
        <div className="playback-toast" role="status" aria-live="polite">
          {resumeToast}
        </div>
      )}
    </div>
  )
}

export default function JilaotvClient({
  initialData,
  fallback
}: {
  initialData: StaticData
  fallback: ReactNode
}) {
  return (
    <Suspense fallback={fallback}>
      <JilaotvContent initialData={initialData} />
    </Suspense>
  )
}
