/** 机佬片库：筛选状态由 URL 驱动（client.tsx 单点管理），这里只取数与渲染。
 *  底部固定栏是一只「旋钮」：顶层在片库 / 影展之间循环，进入影展栏目后换成 10 档栏目循环；
 *  左右手势带死区阈值：竖滑不误触，明确横滑过阈值松手即「咔」地切到相邻一格（循环，不退出）；
 *  退出走底栏左侧内嵌箭头（回上一级）。滚轮、键盘、点选也都转同一个旋钮。版块一次只渲染当前这一页，落挡后新页轻滑淡入。 */
'use client'

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ArrowLeft, Clapperboard, Drama, Film, Loader2, RefreshCw, type LucideIcon } from 'lucide-react'
import { FilterBar } from '../../components/library/FilterBar'
import { FilmCard } from '../../components/library/FilmCard'
import { FilmCard as FilmCardBase } from '../../components/film-card/FilmCard'
import { FilmZoomDialog, cloudWatchContext, type FilmZoomTarget } from '../../components/film-profile/FilmZoomDialog'
import { PullHint } from '../../components/PullHint'
import { RotaryDial, type DialItem } from '../../components/library/RotaryDial'
import { ExpoSection } from '../../components/expo/ExpoSection'
import { ActorsSection } from '../../components/actors/ActorsSection'
import { LIBRARY_SECTIONS, librarySectionOrder } from '../../components/library/sections'
import { EXPO_COLUMNS, resolveExpoColumn } from '../../components/expo/columns'
import { describeLibraryAge, fetchLibrary, libraryFilmToVodFields, type LibraryFilm, type LibraryQuery } from '../../lib/library'
import { recordClick } from '../../lib/click-log'
import { useCardLayout } from '../../lib/prefs'
import type { CardLayout } from '../../lib/card-layout'
import type { ActorQuery } from '../../lib/actors/query'
import { usePullToContinue } from '../../lib/use-pull-to-continue'
import ui from '../../components/ui/ui.module.css'
import s from '../../components/library/library.module.css'

interface Props {
  open: boolean
  /** 当前版块 id（URL 的 sec）；未知值在 client 侧已回落到默认版块。 */
  section: string
  /** 影展当前打开的栏目 id（URL 的 col）；空串 = 停在封面墙。 */
  expoColumn: string
  /** 影展封面墙 ↔ 栏目内页切换（传栏目 id 进内页、传空串回封面墙）。 */
  onExpoColumn: (id: string) => void
  /** 机佬演员的检索 / 筛选 / 档案状态（URL 的 aq / adept / ac / asort / aid）。 */
  actorQuery: ActorQuery
  onActorQuery: (patch: Partial<ActorQuery>) => void
  onActorProfile: (id: number) => void
  onActorProfileClose: () => void
  query: LibraryQuery
  onClose: () => void
  onSection: (id: string) => void
  onQuery: (patch: Partial<LibraryQuery>) => void
  onSelect: (film: LibraryFilm) => void
  /** 影展里点片：关掉片库并在首页发起片名搜索 */
  onOpenFilm: (name: string) => void
  /** 片库筛选栏放大镜：打开全局搜索层（搜索影片，与首页同一个搜索层） */
  onSearch: () => void
}

/* ---------------------------------------------------------------- 旋钮配置 */
const SECTION_ICONS: Record<string, LucideIcon> = {
  library: Clapperboard,
  expo: Film,
  actors: Drama
}

/** 顶层版块旋钮：在片库 / 影展 / 演员三栏之间循环，退出改由底栏左侧箭头负责，滑动不再落到「退出」格。 */
const SECTION_DIAL: DialItem[] = LIBRARY_SECTIONS.map(section => ({
  id: section.id,
  kind: 'section',
  label: section.label,
  icon: SECTION_ICONS[section.id] ?? Clapperboard
}))
/** 影展栏目旋钮：进入某个影展栏目后，底栏切换为这 10 档栏目循环。 */
const COLUMN_DIAL: DialItem[] = EXPO_COLUMNS.map(column => ({
  id: column.id,
  kind: 'section',
  label: column.tab,
  icon: Film
}))
/** 调频刻度：相邻两项之间走 5 小格 × 9px（与 CSS 背景纹理一致）。 */
const TICK_STEP = 45

/* ---------------------------------------------------------------- 横向手势阈值 */
/** 先要横着走过这段距离、且明显比纵向更横，才接手为「拨旋钮」；否则让给纵向滚动。 */
const LOCK_DISTANCE = 22
const LOCK_AXIS_RATIO = 1.8
/** 距离阈值下限：横拖超过它、松手即落挡；到不了就弹回，不切换。轻轻一拨（短距离）不生效。 */
const SWIPE_MIN = 40
/** 拖动过程中只有调频刻度线跟手（版块和旋钮原地不动），这是跟手比例。 */
const TICK_FOLLOW = 0.55

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const mod = (v: number, n: number) => ((v % n) + n) % n
/** to 相对 from 在环形上的最短带符号步数（正=向右/下一项，负=向左/上一项）。 */
const signedDelta = (to: number, from: number, n: number) => mod(to - from + n / 2, n) - n / 2

/**
 * 页面上是否有可见的模态浮层（放大层 / 详情层 / 搜索层等）。
 * 它们的 DOM 用 portal 挂在 body 上，但 React 合成事件仍沿组件树冒泡到片库层：
 * 放大看详情时横滑、方向键、滚轮都不能把背后的版块切走；收起但仍在 DOM 里的隐藏浮层（visibility:hidden）不算。
 */
function hasVisibleDialog(): boolean {
  const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')
  for (const dialog of Array.from(dialogs)) {
    if (dialog.getClientRects().length > 0 && getComputedStyle(dialog).visibility !== 'hidden') return true
  }
  return false
}

/* ---------------------------------------------------------------- 片库版块（重内容，单独 memo，拖拽时不跟着重渲染） */
interface LibraryBodyProps {
  query: LibraryQuery
  films: LibraryFilm[]
  loading: boolean
  loadingMore: boolean
  error: string
  pagecount: number
  pg: number
  layout: CardLayout
  /** 这份片单在服务器生成的时刻；null = 还不知道（首屏还没回来）。顶栏小字用它。 */
  dataAge: { at: string; minutes: number } | null
  onQuery: (patch: Partial<LibraryQuery>) => void
  onRetry: () => void
  onLoadMore: () => void
  onSelect: (film: LibraryFilm) => void
  onZoom: (film: LibraryFilm) => void
  onSearch: () => void
}

const LibraryBody = memo(function LibraryBody({
  query,
  films,
  loading,
  loadingMore,
  error,
  pagecount,
  pg,
  layout,
  dataAge,
  onQuery,
  onRetry,
  onLoadMore,
  onSelect,
  onZoom,
  onSearch
}: LibraryBodyProps) {
  const hasMore = !loading && !error && pg < pagecount
  // 年龄按服务器盖的时间戳现算：本地缓存留 30 分钟，直接用响应里的 minutes 会越看越「新」
  const ageMinutes = dataAge ? Math.round((Date.now() - Date.parse(dataAge.at)) / 60_000) : null
  return (
    <>
      <FilterBar
        query={query}
        onChange={onQuery}
        note={ageMinutes === null ? '' : describeLibraryAge({ minutes: ageMinutes })}
        onSearch={onSearch}
      />

      {loading ? (
        <div className={ui.grid} data-layout={layout} aria-hidden>
          {Array.from({ length: 12 }, (_, i) => (
            <FilmCardBase
              key={i}
              variant="library"
              layout={layout === 'list' ? 'landscape' : 'portrait'}
              title=""
              loading
            />
          ))}
        </div>
      ) : error ? (
        <div className={ui.error} data-testid="library-error">
          <p>{/fetch|network|timeout/i.test(error) ? '网络不稳定，请稍后重试' : error}</p>
          <button type="button" className={ui.retry} onClick={onRetry}>
            <RefreshCw className="w-4 h-4" /> 再试一次
          </button>
        </div>
      ) : films.length === 0 ? (
        <p className={ui.empty}>这个筛选下暂时没有片子，换个类型或年份试试</p>
      ) : (
        <>
          <div className={ui.grid} data-layout={layout} data-testid="library-grid">
            {films.map(film => (
              <FilmCard key={film.name} film={film} onSelect={onSelect} onZoom={onZoom} />
            ))}
          </div>
          {hasMore && (
            <div className={ui.moreRow}>
              <button type="button" className={ui.more} onClick={onLoadMore} disabled={loadingMore}>
                {loadingMore ? <><Loader2 className="w-4 h-4 spin" /> 加载中</> : `加载更多（${pg}/${pagecount}）`}
              </button>
            </div>
          )}
        </>
      )}
    </>
  )
})

/* ---------------------------------------------------------------- 片库浮层 */
interface DragState {
  id: number
  x: number
  y: number
  /** 手势开始时停稳的格位（环形坐标，可无界）。 */
  startPos: number
  /** 已确认是横向手势，进入阈值判定。 */
  locked: boolean
  /** 判定为纵向滚动，本次手势不再参与左右切换。 */
  abandoned: boolean
  /** 已越过距离阈值、松手即落挡的方向（0 = 未越过）。一次手势只切一格。 */
  armed: 1 | -1 | 0
}

export default function LibraryView({ open, section, expoColumn, onExpoColumn, actorQuery, onActorQuery, onActorProfile, onActorProfileClose, query, onClose, onSection, onQuery, onSelect, onOpenFilm, onSearch }: Props) {
  const [films, setFilms] = useState<LibraryFilm[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [pagecount, setPagecount] = useState(0)
  const [total, setTotal] = useState(0)
  /** 机佬演员名册总人数：名册就绪后上报，底栏右侧与片库同样显示「共 N 人」。 */
  const [actorTotal, setActorTotal] = useState(0)
  /** 这份片单在服务器生成的时刻与距今分钟数（来自 /api/library 的镜像时间戳）。 */
  const [dataAge, setDataAge] = useState<{ at: string; minutes: number } | null>(null)
  const [nonce, setNonce] = useState(0)
  const [zoom, setZoom] = useState<FilmZoomTarget | null>(null)
  const layout = useCardLayout('library')
  const abortRef = useRef<AbortController | null>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const pullHint = useRef<HTMLDivElement>(null)
  const dialViewportRef = useRef<HTMLDivElement>(null)

  const order = librarySectionOrder(section)
  const activeSection = LIBRARY_SECTIONS[order]
  /** 底栏上下文：进入影展某个栏目 → 10 档栏目循环；否则 → 片库 / 影展两个版块循环。 */
  const inColumn = section === 'expo' && !!resolveExpoColumn(expoColumn)
  const dialItems = inColumn ? COLUMN_DIAL : SECTION_DIAL
  const dialCount = dialItems.length
  /** 当前上下文内的停稳格位（0..dialCount-1）。 */
  const activeIndex = inColumn
    ? Math.max(0, EXPO_COLUMNS.findIndex(column => column.id === expoColumn))
    : order
  /** 版块切换方向：新页面从右侧(+1)/左侧(-1)轻滑淡入，只影响入场动画 */
  const [lastOrder, setLastOrder] = useState(order)
  const [enterDir, setEnterDir] = useState<1 | -1>(1)
  if (lastOrder !== order) {
    setEnterDir(order > lastOrder ? 1 : -1)
    setLastOrder(order)
  }
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom

  const [pos, setPos] = useState(activeIndex)
  const posRef = useRef(activeIndex)
  const [step, setStep] = useState(140)
  const stepRef = useRef(140)
  const [dragging, setDragging] = useState(false)
  /** 拖动未过阈值时调频刻度线的跟手偏移（px）；松手/落挡回 0，版块与旋钮都不动。 */
  const [tickPull, setTickPull] = useState(0)
  /** 往上滑（往下读）时底栏半收缩、半透明；回滑/交互/切换时恢复原状。 */
  const [collapsed, setCollapsed] = useState(false)
  /** 从左侧退出时整层往右滑走，像把旋钮拧回上一挡。 */
  const [leaving, setLeaving] = useState<'right' | null>(null)

  const animRef = useRef(0)
  /** 当前动画的目标格位（用于判断 URL 变化是否只是本次落挡的结果，避免重启动画） */
  const animTargetRef = useRef<number | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const suppressClick = useRef(false)
  const wasOpen = useRef(open)
  const scrollMem = useRef<Record<string, number>>({})
  const prevSection = useRef(section)
  /** 底栏上下文标识（版块 / 栏目）：切换时旋钮直接落到新上下文当前项，不跨集动画。 */
  const contextRef = useRef(inColumn ? 'col' : 'sec')
  /** 当前已生效的 id（section 或 column），用于避免重复下发。 */
  const idRef = useRef(inColumn ? expoColumn : section)
  idRef.current = inColumn ? expoColumn : section
  const dialCountRef = useRef(dialCount)
  dialCountRef.current = dialCount

  // ---- 取数：与版块无关，进入片库就一直按 URL 筛选拉 ----
  const { type, year, area, pg } = query
  const firstPage = pg <= 1

  useEffect(() => {
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    const q: LibraryQuery = { type, year, area, pg }

    if (firstPage) {
      setLoading(true)
      setError('')
    } else {
      setLoadingMore(true)
    }

    fetchLibrary(q, ctrl.signal)
      .then(page => {
        if (ctrl.signal.aborted) return
        setPagecount(page.pagecount)
        setTotal(page.total)
        setDataAge(page.cachedAt ? { at: page.cachedAt, minutes: page.cacheAge ?? 0 } : null)
        setFilms(prev => {
          if (firstPage) return page.list
          const seen = new Set(prev.map(film => film.name))
          return prev.concat(page.list.filter(film => !seen.has(film.name)))
        })
      })
      .catch(err => {
        if (ctrl.signal.aborted) return
        setError(err instanceof Error ? err.message : '加载失败')
      })
      .finally(() => {
        if (ctrl.signal.aborted) return
        setLoading(false)
        setLoadingMore(false)
      })
    return () => ctrl.abort()
  }, [type, year, area, pg, firstPage, nonce])

  const retry = useCallback(() => setNonce(n => n + 1), [])
  const loadMore = useCallback(() => onQuery({ pg: pg + 1 }), [onQuery, pg])
  const handleFilter = useCallback((patch: Partial<LibraryQuery>) => {
    onQuery('type' in patch || 'year' in patch || 'area' in patch ? { ...patch, pg: 1 } : patch)
  }, [onQuery])
  const handleZoom = useCallback((film: LibraryFilm) => {
    setZoom({
      src: film.pic,
      alt: film.name,
      name: film.name,
      scene: 'search',
      // 放大镜与横屏卡共用列表已取到的字段成档，不再按片名重复查接口
      vodFields: libraryFilmToVodFields(film),
      context: cloudWatchContext(film.name, film.pic)
    })
  }, [])

  // ---- 旋钮尺寸：相邻两项间距随视口宽度收放 ----
  useEffect(() => {
    const el = dialViewportRef.current
    if (!el) return
    const measure = () => {
      const next = Math.max(100, Math.min(152, el.clientWidth * 0.26))
      stepRef.current = next
      setStep(next)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // ---- 旋钮动画：带一点越过再回弹的「挡位」手感 ----
  const cancelAnim = useCallback(() => {
    if (animRef.current) {
      cancelAnimationFrame(animRef.current)
      animRef.current = 0
    }
    animTargetRef.current = null
  }, [])

  const animateTo = useCallback((target: number, onDone?: () => void) => {
    cancelAnim()
    const from = posRef.current
    if (Math.abs(target - from) < 0.002) {
      posRef.current = target
      setPos(target)
      onDone?.()
      return
    }
    animTargetRef.current = target
    const distance = Math.abs(target - from)
    const duration = Math.min(560, 280 + distance * 130)
    const t0 = performance.now()
    const ease = (t: number) => {
      // easeOutBack（轻微回弹，模拟旋钮咔哒落位）
      const c1 = 1.12
      const c3 = c1 + 1
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
    }
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / duration)
      const next = t >= 1 ? target : from + (target - from) * ease(t)
      posRef.current = next
      setPos(next)
      if (t < 1) {
        animRef.current = requestAnimationFrame(tick)
      } else {
        animRef.current = 0
        animTargetRef.current = null
        onDone?.()
      }
    }
    animRef.current = requestAnimationFrame(tick)
  }, [cancelAnim])

  /** 转到某一格停稳（环形循环）：切到目标版块 / 栏目。退出改由底栏左侧箭头，滑动不再落到「退出」。 */
  const settleTo = useCallback((target: number) => {
    setTickPull(0)
    setCollapsed(false)
    const idx = mod(Math.round(target), dialCountRef.current)
    const id = dialItems[idx]?.id
    if (id && id !== idRef.current) {
      idRef.current = id
      if (inColumn) {
        recordClick('feature', `column:${id}`)
        onExpoColumn(id)
      } else {
        recordClick('section', id)
        onSection(id)
      }
    }
    animateTo(target)
  }, [animateTo, dialItems, inColumn, onExpoColumn, onSection])

  /** 点选邻居项：沿环形最短方向落一格。 */
  const pickItem = useCallback((index: number) => {
    const cur = Math.round(posRef.current)
    const delta = signedDelta(index, cur, dialCountRef.current)
    if (delta === 0) return
    settleTo(cur + delta)
  }, [settleTo])

  /** 底栏左侧箭头：回到上一级——栏目内 → 影展封面墙；顶层 → 退出片库回首页。 */
  const exitUp = useCallback(() => {
    if (inColumn) {
      onExpoColumn('')
      return
    }
    setLeaving('right')
    onClose()
  }, [inColumn, onExpoColumn, onClose])

  /** 下拉回到首页：沿用原来的收层动画（不下发右滑方向）。 */
  const exitByPull = useCallback(() => {
    setLeaving(null)
    onClose()
  }, [onClose])

  // 与首页同一个手势、相反的一头：在顶部继续下拉就退回首页
  // 只认起手摸在顶部提示条附近的手势（片库与影展共用这一条）：在内容区随便下拉不会退出
  usePullToContinue(exitByPull, open, pullHint, layerRef, 'start', true)

  // ---- 开合 / 上下文切换 / URL 变化 → 旋钮同步 ----
  const contextKey = inColumn ? 'col' : 'sec'
  useEffect(() => {
    if (!open) {
      wasOpen.current = false
      cancelAnim()
      dragRef.current = null
      setDragging(false)
      setTickPull(0)
      setCollapsed(false)
      return
    }
    const reopened = !wasOpen.current
    wasOpen.current = true
    if (reopened) {
      // 每次重新进入都从当前上下文的正中开始
      setLeaving(null)
      cancelAnim()
      setTickPull(0)
      setCollapsed(false)
      contextRef.current = contextKey
      posRef.current = activeIndex
      setPos(activeIndex)
      return
    }
    // 版块 ↔ 栏目上下文切换：底栏换成另一套项，直接落到当前项，不做跨集旋转动画
    if (contextRef.current !== contextKey) {
      contextRef.current = contextKey
      cancelAnim()
      setTickPull(0)
      posRef.current = activeIndex
      setPos(activeIndex)
      return
    }
    // 浏览器前进/后退改了 sec/col：沿环形转到等价格位（本次落挡已触发的动画不重启）
    if (dragRef.current?.locked) return
    const animTarget = animTargetRef.current
    if (animRef.current && animTarget != null && mod(Math.round(animTarget), dialCount) === activeIndex) return
    if (mod(Math.round(posRef.current), dialCount) === activeIndex) return
    animateTo(Math.round(posRef.current) + signedDelta(activeIndex, Math.round(posRef.current), dialCount))
  }, [open, activeIndex, contextKey, dialCount, animateTo, cancelAnim])

  useEffect(() => () => cancelAnim(), [cancelAnim])

  // 每个版块各自记住滚动位置：切走时存下，切回来还原（绘制前完成，避免闪一帧旧位置）
  useLayoutEffect(() => {
    const layer = layerRef.current
    if (!layer || prevSection.current === section) return
    scrollMem.current[prevSection.current] = layer.scrollTop
    prevSection.current = section
    layer.scrollTop = scrollMem.current[section] ?? 0
  }, [section])

  // ---- 往上滑（往下读）时底栏半收缩半透明；往回滑 / 回到顶部 / 交互时恢复原状 ----
  useEffect(() => {
    const layer = layerRef.current
    if (!layer || !open) return
    let last = layer.scrollTop
    let downAcc = 0
    let upAcc = 0
    const onScroll = () => {
      const top = layer.scrollTop
      const delta = top - last
      last = top
      if (dragRef.current?.locked) return
      if (delta > 0) {
        downAcc += delta
        upAcc = 0
        // 往下读超过一小段就收起，太短的抖动不算
        if (top > 88 && downAcc > 26) setCollapsed(true)
      } else if (delta < 0) {
        upAcc += -delta
        downAcc = 0
        // 往回滑一点或回到顶部就恢复
        if (top < 40 || upAcc > 22) setCollapsed(false)
      }
    }
    layer.addEventListener('scroll', onScroll, { passive: true })
    return () => layer.removeEventListener('scroll', onScroll)
  }, [open])

  // ---- 指针手势：横向死区 + 距离阈值，松手落挡（纵向滚动始终交给浏览器）----
  // 1) 竖滑、斜滑：完全不接管，页面该滚滚，版块不切。
  // 2) 横滑未过阈值：只有底部调频刻度线跟手，旋钮和版块原地不动，松手弹回（轻轻一拨不生效）。
  // 3) 横滑过阈值：标记待落挡方向，松手即「咔」地切到相邻一格（循环）。不再有按住计时与倒计时提示。
  const swipeThreshold = useCallback(() => Math.max(SWIPE_MIN, stepRef.current * 0.42), [])

  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (!open || zoomRef.current || animRef.current) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const target = e.target as Element | null
    // 放大层 / 浮层用 portal 挂在 body 上，React 合成事件仍会沿组件树冒泡到片库层：
    // 只接管真正落在片库层 DOM 里的指针；目标在层外、或页面上有可见模态浮层（放大层等）时一律不参与拨挡，
    // 否则在放大层里左右滑会把背后的版块切走（看详情时误触）。
    if (!target || !layerRef.current?.contains(target)) return
    if (hasVisibleDialog()) return
    if (target.closest('input,textarea,select,[data-swipe-ignore]')) return
    // 碰到底栏或列表顶部：先把收起的底栏放回来
    setCollapsed(false)
    if (dragRef.current) return
    dragRef.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startPos: Math.round(posRef.current),
      locked: false,
      abandoned: false,
      armed: 0
    }
  }, [open])

  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || d.id !== e.pointerId || d.abandoned) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y

    if (!d.locked) {
      // 横向明显占优才接管；纵向先动了就直接放弃本次手势，防止竖滑时被带偏
      if (Math.abs(dx) >= LOCK_DISTANCE && Math.abs(dx) >= Math.abs(dy) * LOCK_AXIS_RATIO) {
        d.locked = true
        setDragging(true)
        setCollapsed(false)
        suppressClick.current = true
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* 指针已失效 */ }
      } else if (Math.abs(dy) >= 16 && Math.abs(dy) > Math.abs(dx)) {
        d.abandoned = true
      }
      return
    }

    // 手指往左（dx<0）→ 下一格；往右 → 上一格。循环排布，永远可达。
    const dir: 1 | -1 = dx < 0 ? 1 : -1
    const threshold = swipeThreshold()
    const limit = threshold + 16
    d.armed = Math.abs(dx) >= threshold ? dir : 0
    setTickPull(clamp(dx, -limit, limit) * TICK_FOLLOW)
  }, [swipeThreshold])

  const endDrag = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || d.id !== e.pointerId) return
    dragRef.current = null
    if (!d.locked) return
    setDragging(false)
    try { layerRef.current?.releasePointerCapture(e.pointerId) } catch { /* 未捕获 */ }
    window.setTimeout(() => { suppressClick.current = false }, 80)
    // 越过阈值松手 → 落一格；没越过 → 刻度线弹回，版块与旋钮不动
    if (d.armed) settleTo(d.startPos + d.armed)
    else setTickPull(0)
  }, [settleTo])

  // 拖完松手时不要顺带触发下方卡片/按钮的 click
  useEffect(() => {
    const layer = layerRef.current
    if (!layer) return
    const onClickCapture = (e: MouseEvent) => {
      if (!suppressClick.current) return
      suppressClick.current = false
      e.stopPropagation()
      e.preventDefault()
    }
    layer.addEventListener('click', onClickCapture, true)
    return () => layer.removeEventListener('click', onClickCapture, true)
  }, [])

  // ---- 横向滚轮 / 触控板双指左右滑：一次手势拨一格 ----
  useEffect(() => {
    const layer = layerRef.current
    if (!layer || !open) return
    let acc = 0
    let last = 0
    let cooling = false
    let timer = 0
    const onWheel = (e: WheelEvent) => {
      if (zoomRef.current || dragRef.current?.locked) return
      let dx = e.deltaX
      if (Math.abs(dx) < 1) dx = e.shiftKey ? e.deltaY : 0
      if (!dx) return
      // 竖向滚轮照常滚页面，不抢
      if (Math.abs(e.deltaX) >= 1 && Math.abs(e.deltaX) < Math.abs(e.deltaY)) return
      const now = performance.now()
      if (now - last > 200) {
        acc = 0
        cooling = false
      }
      last = now
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        acc = 0
        cooling = false
      }, 220)
      if (cooling) return
      acc += dx
      if (Math.abs(acc) < 60) return
      acc = 0
      cooling = true
      // deltaX 为正 = 内容向左滚（手指向左滑）= 往右一版块
      const dir = dx > 0 ? 1 : -1
      settleTo(Math.round(posRef.current) + dir)
    }
    layer.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      layer.removeEventListener('wheel', onWheel)
      window.clearTimeout(timer)
    }
  }, [open, settleTo])

  // ---- 键盘左右键拨挡（详情层打开时不抢） ----
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      if (zoomRef.current || dragRef.current?.locked) return
      // 详情层 / 搜索层 / 任意可见放大层·浮层盖在上面时不抢方向键（隐藏但仍在 DOM 的搜索层不算）
      if (document.querySelector('[data-detail-layer][data-open="true"], [data-search-layer][data-open="true"]') || hasVisibleDialog()) return
      const el = document.activeElement as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return
      e.preventDefault()
      settleTo(Math.round(posRef.current) + (e.key === 'ArrowRight' ? 1 : -1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, settleTo])

  return (
    <div
      className={s.layer}
      ref={layerRef}
      data-testid="library-layer"
      data-open={open}
      data-dragging={dragging || undefined}
      data-leaving={leaving ?? undefined}
      aria-hidden={!open}
      aria-label={activeSection?.label ?? '机佬片库'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <div className={s.ambient} aria-hidden />

      {/* 顶部最上面：继续下拉回到首页 */}
      <PullHint side="top" hintRef={pullHint} label="在此下拉回到首页" />

      <main className={s.main}>
        <div className={s.viewport}>
          {/* 一屏只放当前版块这一页；key 变化时重挂载，由 data-enter 决定从哪侧轻滑淡入 */}
          <section
            key={activeSection.id}
            className={s.page}
            data-testid={`section-${activeSection.id}`}
            data-enter={enterDir}
            aria-label={activeSection.label}
          >
            {activeSection.id === 'library' ? (
              <LibraryBody
                query={query}
                films={films}
                loading={loading}
                loadingMore={loadingMore}
                error={error}
                pagecount={pagecount}
                pg={pg}
                layout={layout}
                dataAge={dataAge}
                onQuery={handleFilter}
                onRetry={retry}
                onLoadMore={loadMore}
                onSelect={onSelect}
                onZoom={handleZoom}
                onSearch={onSearch}
              />
            ) : activeSection.id === 'actors' ? (
              <ActorsSection
                query={actorQuery}
                onQuery={onActorQuery}
                onOpenProfile={onActorProfile}
                onCloseProfile={onActorProfileClose}
                onTotal={setActorTotal}
              />
            ) : (
              <ExpoSection onOpenFilm={onOpenFilm} onZoom={setZoom} column={expoColumn} onColumn={onExpoColumn} />
            )}
          </section>
        </div>
      </main>

      {/* 底部悬浮旋钮栏：椭圆条左侧圆角内嵌一枚常驻「←」返回箭头（无文字、不起眼），
          中间旋钮在当前上下文（片库/影展版块，或影展 10 栏目）里循环切换。 */}
      <div
        className={s.dock}
        data-testid="library-dock"
        data-collapsed={collapsed || undefined}
      >
        <button
          type="button"
          className={s.exitBtn}
          data-swipe-ignore
          data-testid="dock-exit"
          aria-label={inColumn ? '返回影展封面' : '退出片库'}
          title={inColumn ? '返回上一级' : '退出片库'}
          onClick={exitUp}
        >
          <ArrowLeft className={s.exitIcon} aria-hidden />
        </button>
        <div className={s.dialWrap}>
          <div className={s.dialViewport} ref={dialViewportRef}>
            <RotaryDial items={dialItems} pos={pos} step={step} onPick={pickItem} />
          </div>
        </div>
        <span className={s.count}>
          {inColumn
            ? `${activeIndex + 1}/${dialCount}`
            : section === 'library' && total > 0
              ? `共 ${total.toLocaleString()} 部`
              : section === 'actors' && actorTotal > 0
                ? `共 ${actorTotal.toLocaleString()} 人`
                : ''}
        </span>
        <div className={s.scale} aria-hidden>
          <span
            className={s.scaleTicks}
            style={{ backgroundPositionX: `${(-pos * TICK_STEP + tickPull).toFixed(2)}px` }}
          />
          <span className={s.scaleNeedle} />
        </div>
      </div>

      <FilmZoomDialog target={zoom} onClose={() => setZoom(null)} />
    </div>
  )
}
