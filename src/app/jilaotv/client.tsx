/* eslint-disable @next/next/no-img-element */
'use client'

import { useState, useEffect, useRef, useCallback, useMemo, Suspense } from 'react'
import type { ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { useSearchParams } from 'next/navigation'
import { Search, X, Play, Loader2, ChevronRight, Settings, UserRound, Clapperboard } from 'lucide-react'
import { loadScript } from '../../lib/api'
import { streamSearch } from '../../lib/search-stream'
import { isBadPic, setStaticPosters } from '../../lib/poster'
import { usePosterMap } from '../../lib/posters/hooks'
import { getPoster, loadPoster, seedPoster } from '../../lib/posters/store'
import { RESOURCES } from '../../lib/cache'
import { useResource } from '../../lib/use-resource'
import { resolvePosterSources, resolveZoomPoster } from '../../lib/image-loading/resolve'
import {
  fetchVodDetail,
  groupResults,
  parseEpisodes,
  probeSiteLatency,
  toVodFields
} from '../../lib/data'
import { mergeVodFields } from '../../lib/film-profile/from-vod'
import { applyShareParams, clearShareParams, readShareTarget } from '../../lib/deeplink'
import type { ShareTarget } from '../../lib/deeplink'
import { filmTitle } from '../../lib/document-title'
import { useDocumentTitle } from '../../lib/use-document-title'
import { ResultCard, HotSection, SECTIONS } from '../../components/Cards'
import { DEFAULT_LIBRARY_SECTION, resolveLibrarySection } from '../../components/library/sections'
import { DetailOverlay } from '../../components/film-detail/DetailOverlay'
import { CardLayoutToggle } from '../../components/ui/CardLayoutToggle'
import { BuildStamp } from '../../components/BuildStamp'
import { PullHint } from '../../components/PullHint'
import { FilmZoomLightbox, cloudWatchContext, type FilmZoomTarget } from '../../components/media/FilmZoomLightbox'
import { NavMenu } from '../../components/nav/NavMenu'
import { SettingsPanel } from '../../components/nav/SettingsPanel'
import { PersonalPanel } from '../../components/nav/PersonalPanel'
import { usePullToContinue } from '../../lib/use-pull-to-continue'
import { useBodyScrollLock } from '../../lib/use-body-scroll-lock'
import { useAutoPlayNext } from '../../lib/use-autoplay-next'
import { setCardLayout, useCardLayout, usePreferences } from '../../lib/prefs'
import { nextCardLayout } from '../../lib/card-layout'
import { useScrollAnchor } from '../../lib/use-scroll-anchor'
import { adoptUidFromUrl, ensureUid } from '../../lib/identity'
import { recordClick } from '../../lib/click-log'
import { startRecordSync } from '../../lib/sync/client'
import { recordSearch } from '../../lib/search-history'
import {
  favoriteContextOf,
  markCompleted,
  mergeRemote,
  recordProgress,
  resolveResume,
  resumeHintFor,
  syncSnapshot,
  watchId
} from '../../lib/watch-history'
import { pullHistory, pushHistory } from '../../lib/history/sync'
import type { ResumeHint, WatchContext, WatchEntry } from '../../lib/watch-history'
import { bindPlaybackTracking, seekWhenReady } from '../../lib/playback'
import { formatDuration } from '../../lib/format'
import type { LibraryFilm, LibraryQuery } from '../../lib/library'
import type {
  StaticData, SearchResult, Group, Source, Episode, DPlayerInstance
} from '../../lib/types'

const LibraryView = dynamic(() => import('./library'), { ssr: false })

const ENABLE_TMDB_POSTER_FALLBACK = true
const HERO_INTERVAL = 6_000

function JilaotvContent({ initialData }: { initialData: StaticData }) {
  const searchParams = useSearchParams()

  // 首页数据并入统一缓存架构：内存 → IndexedDB → 本地静态 JSON（homeFeedProvider 就是它）。
  // SSR 直出的 initialData 是首帧种子；缓存命中或后台刷新后自动换成同一份数据源。
  const homeRes = useResource(RESOURCES.homeFeed, 'feed')
  const feed = homeRes.data ?? initialData

  // URL 是唯一状态源：搜索、刷新恢复、浏览器前进/后退都由它驱动。
  const q = searchParams.get('q') ?? ''
  const d = searchParams.get('d') ?? ''
  const searched = q.length > 0

  // 仅首屏捕获分享线索：详情开合会写 d/sid，但不应反过来驱动搜索或还原。
  const [bootShare] = useState(() => readShareTarget(new URLSearchParams(searchParams.toString())))
  // 片库与详情正交：lib=1 即片库在场，详情由 d 叠加在上层（z-index 更高），互不否决。
  const libOpen = searchParams.get('lib') === '1'
  // 片库里的版块（机佬片库 / 机佬影展 …）：sec 只认清单内的 id，默认版块不写参。
  const libSection = resolveLibrarySection(searchParams.get('sec'))
  const libQuery: LibraryQuery = {
    type: searchParams.get('type') ?? 'latest',
    year: searchParams.get('year') ?? '',
    area: searchParams.get('area') ?? '',
    pg: Math.max(1, Number.parseInt(searchParams.get('pg') ?? '1', 10) || 1)
  }

  const [libLoaded, setLibLoaded] = useState(false)
  const [keyword, setKeyword] = useState(q)
  const [rawList, setRawList] = useState<SearchResult[]>([])
  const [loading, setLoading] = useState(false)   // 首批尚未到达
  const [streaming, setStreaming] = useState(false) // 首批已到，仍在收后续站点
  const [scrolled, setScrolled] = useState(false)
  const [heroIndex, setHeroIndex] = useState(0)

  // ---- 偏好与弹层：偏好落 localStorage，弹层是纯 UI 状态不写 URL ----
  const preferences = usePreferences()
  const isDark = preferences.theme === 'dark'
  const searchLayout = useCardLayout('search')
  // 搜索结果切换卡片布局时把标题行钉在视口原位，结果列表变高变矮都不跳
  const { ref: searchSectionRef, capture: captureSearchAnchor } = useScrollAnchor<HTMLElement>()
  const [menu, setMenu] = useState<'settings' | 'user' | null>(null)

  const [showDetail, setShowDetail] = useState(false)
  const [detailExpanded, setDetailExpanded] = useState(false)
  const [similarExpanded, setSimilarExpanded] = useState(false)
  const [settingsExpanded, setSettingsExpanded] = useState(false)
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
  const [zoomPoster, setZoomPoster] = useState<FilmZoomTarget | null>(null)

  const pullHint = useRef<HTMLDivElement>(null)
  const dplayerRef = useRef<DPlayerInstance | null>(null)
  const detailAbort = useRef<AbortController | null>(null)
  const speedAbort = useRef<AbortController | null>(null)
  /** 续播落点按播放地址绑定：只有真正播到那一集才生效，换集/换线路不会串。 */
  const pendingSeek = useRef<{ url: string; position: number } | null>(null)

  // 静态索引只需在客户端注册一次；数据本身由服务端直出，无额外请求。
  useEffect(() => setStaticPosters(feed), [feed])

  // ---- 主题：单一来源，只用 effect 同步到 DOM（首帧由 layout 的内联脚本兜底防闪） ----
  useEffect(() => {
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
  }, [isDark])

  // ---- 匿名身份：首次访问即生成并落盘，后续读取沿用（不在渲染期生成，避免水合不一致） ----
  useEffect(() => {
    // 邮件链接回来时带 ?claim=<UID>：先换签身份，再启动同步。
    void adoptUidFromUrl().then(() => {
      ensureUid()
      // 身份就绪后再启动个人记录同步：先拉一次回填，再订阅各 store 的变更上行。
      startRecordSync()
    })
  }, [])

  // 片库浮层或详情打开时收起顶栏弹层，避免浮层压在内容之上。
  useEffect(() => {
    if (showDetail || libOpen) setMenu(null)
  }, [showDetail, libOpen])

  useEffect(() => {
    if (!resumeToast) return
    const id = window.setTimeout(() => setResumeToast(''), 3_200)
    return () => window.clearTimeout(id)
  }, [resumeToast])

  // 片库首次进入才加载 chunk；之后保留实例，退出有滑出动画、回来仍保留上次的筛选。
  useEffect(() => { if (libOpen) setLibLoaded(true) }, [libOpen])
  // 顶栏浮层（设置/个人）、片库与影片详情统一锁定背景滚动：浮层内照常滚，背后页面不动。
  useBodyScrollLock(libOpen || !!menu || showDetail)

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
  const heroList = feed.heroList ?? []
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

    // 搜索只由 q 驱动：详情开合不改 q，所以开/关详情永不重搜；
    // 分享落地也照常补齐列表，接收者关掉详情就能看到同一批结果。
    if (!q) {
      setLoading(false)
      setStreaming(false)
      return
    }

    const ctrl = new AbortController()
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
    return () => ctrl.abort()
  }, [q])

  // ---- 缺图补图：流式每批只对缺图片名触发一次 TMDB 查询，结果进统一海报仓库 ----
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

  // ---- 派生数据：只在 rawList 变化时重算 ----
  const groups = useMemo(() => groupResults(rawList), [rawList])

  // 搜索结果：图源与加载方式独立配置；TMDB 源或渐进加载时才按片名批量取 TMDB 小图。
  const searchLoadMode = preferences.posterLoadModes.search
  const searchSource = preferences.posterImageSources.search
  const searchSize = preferences.posterImageSizes.search
  const searchNames = useMemo(() => groups.map(group => group.name), [groups])
  const tmdbPosters = usePosterMap(
    searchNames,
    'tmdb',
    searched && (searchSource === 'tmdb' || searchLoadMode === 'progressive')
  )

  // 搜索结果的采集站封面同步进仓库：详情/相似若图源一致可直接复用，不再补查。
  useEffect(() => {
    for (const group of groups) seedPoster(group.name, 'vod', group.pic)
  }, [groups])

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

  // ---- 标签标题：跟随当前影片（片名 - 品牌），标签页、书签、下载默认名都取它。
  //      依赖原始字符串而非 group 对象，测速回写 group 时标题不抖动。 ----
  useDocumentTitle(filmTitle(showDetail ? groupName : ''))

  /** 选集 / 自动续播共用：清掉待续播点，避免上一部片的落点串到这一集。 */
  const playEpisode = useCallback((episode: Episode, index: number) => {
    pendingSeek.current = null
    setActiveEpisode({ index, name: episode.name })
    setCurrentUrl(episode.url)
  }, [])

  // ---- 自动播放下一集：回调恒定，不参与播放器重建；开关来自偏好（播放设置面板） ----
  const handleEnded = useAutoPlayNext({
    enabled: preferences.autoplayNext,
    episodes: episodeList,
    activeIndex: activeEpisode.index,
    onPlay: playEpisode
  })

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
          onEnded: () => {
            markCompleted(context)
            handleEnded()
          },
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
  }, [showDetail, currentUrl, sourceKey, vodId, sourceName, groupName, groupPic, activeEpisode, handleEnded])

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
      p.delete('lib')
      p.delete('sec')
      p.delete('type')
      p.delete('year')
      p.delete('area')
      p.delete('pg')
    })
  }, [updateParams])

  const clearSearch = useCallback(() => {
    updateParams(p => { p.delete('q'); clearShareParams(p) })
  }, [updateParams])

  /** 红色圆形按钮的「清除」态：清掉搜索词与输入框内容，回到首页榜单。 */
  const clearSearchAndInput = useCallback(() => {
    setKeyword('')
    clearSearch()
  }, [clearSearch])

  // 输入框内容与当前搜索结果一致 = 已经搜过，圆按钮变成「清除」；改了内容就恢复放大镜。
  const canClearSearch = searched && keyword.trim() === q.trim()

  const openPosterZoom = useCallback((src: string, group: Group) => {
    setZoomPoster({
      src,
      alt: group.name,
      name: group.name,
      scene: 'search',
      vodFields: group.vod,
      context: favoriteContextOf(group)
    })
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

  /** 影展里点片：记一次搜索意图，关掉片库并在首页发起片名搜索（doSearch 会清掉 lib / sec 参数）。 */
  const openFromExpo = useCallback((name: string) => {
    recordSearch(name)
    autoSearch(name)
  }, [autoSearch])

  // 进入片库即切换上下文：URL 只表达片库筛选，不带搜索词，也不带上一步的详情线索。
  const openLibrary = useCallback(() => updateParams(p => {
    clearShareParams(p)
    p.delete('q')
    p.delete('sec')
    p.set('lib', '1')
  }), [updateParams])
  // 顶栏浮层打开时只让浮层自己滚动，不把滑动交给进入片库的全局手势。
  usePullToContinue(openLibrary, !libOpen && !showDetail && !menu && !zoomPoster, pullHint)
  const closeLibrary = useCallback(() => updateParams(p => {
    p.delete('lib'); p.delete('sec'); p.delete('type'); p.delete('year'); p.delete('area'); p.delete('pg')
    clearShareParams(p)
  }), [updateParams])
  /** 旋钮切版块：写 sec；回到默认版块时删参，URL 保持干净。 */
  const setLibrarySection = useCallback((id: string) => updateParams(p => {
    p.set('lib', '1')
    if (id === DEFAULT_LIBRARY_SECTION) p.delete('sec')
    else p.set('sec', id)
  }), [updateParams])
  /** 筛选写回 URL：默认值直接删参，保证分享链接短且干净。 */
  const setLibraryQuery = useCallback((patch: Partial<LibraryQuery>) => updateParams(p => {
    p.set('lib', '1')
    for (const [key, value] of Object.entries(patch)) {
      const isDefault = !value || (key === 'type' && value === 'latest') || (key === 'pg' && value === 1)
      if (isDefault) p.delete(key)
      else p.set(key, String(value))
    }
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
      const item = await fetchVodDetail(source.site_key, source.vod_id, ctrl.signal)
      if (ctrl.signal.aborted) return false
      const episodes = parseEpisodes(item?.vod_play_url)
      setEpisodeList(episodes)

      // 详情响应本身就带完整采集站字段：顺手回填档案，省掉详情页按片名重扫全部站点。
      if (item) {
        setCurrentGroup(prev => prev && ({
          ...prev,
          pic: isBadPic(prev.pic) && item.vod_pic ? item.vod_pic : prev.pic,
          vod: mergeVodFields(prev.vod, toVodFields(item))
        }))
      }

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
      const res = await RESOURCES.searchFilm.load(name)
      const groups = groupResults(res?.list ?? [])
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
    // 点击内参采集：与观看历史同一套 records 信封同步，服务端 10 分钟节流
    recordClick('film', group.name)
    setMenu(null)
    seedPoster(group.name, 'vod', group.pic)
    setCurrentGroup(group)
    setDetailExpanded(false)
    setSimilarExpanded(false)
    setSettingsExpanded(false)
    setShowDetail(true)
    updateParams(p => applyShareParams(p, group.name, group.sources[0]))

    // 云端备份异步回填：只补本地没有的影片，失败静默，不进首屏关键路径。
    void pullHistory().then(mergeRemote)

    speedAbort.current?.abort()
    speedAbort.current = null
    // 搜索/片库已给出真实延迟的线路直接沿用；只补缺失和哨兵值（999）的线路。
    const pending = group.sources.filter(source => !source.latency || source.latency >= 999)
    if (pending.length > 0) {
      const ctrl = new AbortController()
      speedAbort.current = ctrl
      Promise.all(
        pending.map(
          async source =>
            [source.site_key, await probeSiteLatency(source.site_key, ctrl.signal)] as const
        )
      ).then(pairs => {
        if (ctrl.signal.aborted) return
        const latencies = new Map(pairs)
        setCurrentGroup(prev => prev && ({
          ...prev,
          sources: prev.sources.map(s => ({ ...s, latency: latencies.get(s.site_key) ?? s.latency }))
        }))
      })
    }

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
      const res = await RESOURCES.searchFilm.load(target.name)
      const hit = groupResults(res?.list ?? []).find(g => g.name === target.name)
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

  /** 片库点片：有线路直接播；没有线路就在详情层里按片名解析，绝不把人踢回搜索框。 */
  const openFilm = useCallback(async (film: LibraryFilm, resume?: ResumeHint) => {
    if (film.sources.length > 0) {
      openDetail({ name: film.name, pic: film.pic, sources: film.sources }, resume)
      return
    }

    // 没有线路的片不进 openDetail，这里补记一次影片点击
    recordClick('film', film.name)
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
        { name: entry.name, year: '', area: '', genre: '', score: '', remarks: '', overview: '', pic: entry.pic, sources: [] },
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

  /**
   * 相似推荐 / 影片详情 / 播放设置三个展开面板互斥，同一时刻只撑开一个。
   */
  const toggleSimilar = useCallback(() => {
    setSimilarExpanded(v => !v)
    setDetailExpanded(false)
    setSettingsExpanded(false)
  }, [])

  const toggleSettings = useCallback(() => {
    setSettingsExpanded(v => !v)
    setDetailExpanded(false)
    setSimilarExpanded(false)
  }, [])

  /** 相似卡片点击：按片名回到搜索结果，和手动搜索走同一条路径。 */
  const selectSimilar = useCallback((title: string) => {
    const kw = title.trim()
    if (!kw) return
    recordSearch(kw)
    updateParams(p => {
      clearShareParams(p)
      p.delete('lib')
      p.delete('sec')
      p.delete('type')
      p.delete('year')
      p.delete('area')
      p.delete('pg')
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
          <button type="button" className="space-entry" onClick={openLibrary} aria-label="机佬片库">
            <Clapperboard className="w-4 h-4" /> 机佬片库 <ChevronRight className="w-4 h-4" />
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

      {/* 搜索：按钮独立在左，输入框自身是完整胶囊；已搜过且内容未改时圆按钮复用为「清除」 */}
      <div className="search-section">
        <button
          type="button"
          className="search-btn"
          aria-label={canClearSearch ? '清除搜索' : '搜索'}
          title={canClearSearch ? '清除搜索' : '搜索'}
          data-mode={canClearSearch ? 'clear' : 'search'}
          onClick={canClearSearch ? clearSearchAndInput : submitSearch}
        >
          {canClearSearch ? <X className="w-5 h-5" /> : <Search className="w-5 h-5" />}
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
          items={feed[section.field] ?? []}
          onSelect={autoSearch}
          onZoom={(src, item) => {
            const name = item.title ?? item.name ?? ''
            setZoomPoster({
              src,
              alt: name,
              name,
              scene: 'hot',
              // 首页榜单数据本身来自 TMDB：用种子直接成档，放大镜与卡片同一份数据，不再按片名重查
              tmdbSeed: {
                title: name,
                year: (item.release_date ?? item.first_air_date ?? '').slice(0, 4),
                voteAverage: item.vote_average,
                overview: item.overview ?? '',
                poster: src
              },
              context: cloudWatchContext(name, src)
            })
          }}
        />
      ))}

      {/* 搜索结果 */}
      <section id="search-result-anchor" className="section-container" hidden={!searched} ref={searchSectionRef}>
        <div className="search-result-head">
          {/* 左：动态标题（搜索中显示旋转状态）；清除搜索已复用搜索框的红色圆按钮，不再单独占位 */}
          <div className="section-header">
            <div className="section-line" />
            <h2 className="section-title" role="status">
              {loading || streaming ? (
                <>
                  <Loader2 className="w-5 h-5 spin" aria-hidden />
                  正在搜索…
                </>
              ) : (
                '搜索结果'
              )}
            </h2>
          </div>
          {/* 右：卡片布局切换贴最右 */}
          <CardLayoutToggle
            layout={searchLayout}
            onToggle={() => {
              captureSearchAnchor()
              setCardLayout('search', nextCardLayout(searchLayout))
            }}
          />
        </div>
        {loading ? (
          <div className="loading-row"><Loader2 className="spin" /></div>
        ) : groups.length > 0 ? (
          <div className="result-grid" data-layout={searchLayout}>
            {groups.map(group => {
              const tmdbPoster = tmdbPosters[group.name] ?? null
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

      {/* 到底再下滑：进入机佬片库（提示在上，页尾署名与来源声明在下） */}
      <PullHint side="bottom" hintRef={pullHint} label="继续下滑，进入机佬片库" />

      <footer className="footer">
        <div>机佬TV 改编 爱吃王哥呆阿龟头 原创</div>
        <div className="footer-sub">片源与海报来自公开影视资料库</div>
        <BuildStamp />
      </footer>

      {/* 播放详情页 */}
      <DetailOverlay
        open={showDetail}
        group={currentGroup}
        currentSource={currentSource}
        currentUrl={currentUrl}
        similarExpanded={similarExpanded}
        detailExpanded={detailExpanded}
        settingsExpanded={settingsExpanded}
        loadingDetail={loadingDetail}
        vodPending={loadingDetail}
        episodeList={episodeList}
        favoriteContext={currentGroup ? favoriteContextOf(currentGroup, activeEpisode) : undefined}
        onClose={closeDetail}
        onCast={castVideo}
        onToggleSimilar={toggleSimilar}
        onToggleDetail={() => { setDetailExpanded(v => !v); setSimilarExpanded(false); setSettingsExpanded(false) }}
        onToggleSettings={toggleSettings}
        onSwitchSource={switchSource}
        onPlayEpisode={playEpisode}
        onSelectSimilar={selectSimilar}
      />

      {libLoaded && (
        <LibraryView
          open={libOpen}
          section={libSection}
          query={libQuery}
          onClose={closeLibrary}
          onSection={setLibrarySection}
          onQuery={setLibraryQuery}
          onSelect={openFilm}
          onOpenFilm={openFromExpo}
        />
      )}

      <FilmZoomLightbox target={zoomPoster} onClose={() => setZoomPoster(null)} />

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
