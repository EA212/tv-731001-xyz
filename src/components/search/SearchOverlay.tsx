'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { UIEvent } from 'react'
import { Loader2, Search, X } from 'lucide-react'
import { ResultCard } from '../Cards'
import { CardLayoutToggle } from '../ui/CardLayoutToggle'
import { setCardLayout, useCardLayout, usePreferences } from '../../lib/prefs'
import { nextCardLayout } from '../../lib/card-layout'
import { useSearchResults } from '../../lib/use-search-results'
import { usePosterMap } from '../../lib/posters/hooks'
import { isBadPic } from '../../lib/poster'
import { resolvePosterSources, resolveZoomPoster } from '../../lib/image-loading/resolve'
import { clearSearchHistory, useSearchHistory } from '../../lib/search-history'
import type { Group } from '../../lib/types'
import { SearchTiming } from './SearchTiming'
import s from './search.module.css'

interface Props {
  open: boolean
  /** 已提交的关键词（URL 的 q）；为空时展示最近搜索 */
  query: string
  onClose: () => void
  onSubmit: (keyword: string) => void
  /** 清掉关键词但留在搜索层 */
  onClear: () => void
  onOpenDetail: (group: Group) => void
  onZoom: (src: string, group: Group) => void
}

/**
 * 搜索层（Layer 3 场景）：叠在首页 / 片库 / 影展之上（详情层之下）的独立搜索界面。
 * 只负责搜索体验，关键词与开关由 URL 驱动（s / q），关闭即弹掉本层、底层原样还在。
 */
export function SearchOverlay({ open, query, onClose, onSubmit, onClear, onOpenDetail, onZoom }: Props) {
  const [keyword, setKeyword] = useState(query)
  const overlayRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // 与首页顶栏一致：滚动超过阈值才加玻璃底，初始透明
  const [scrolled, setScrolled] = useState(false)
  const preferences = usePreferences()
  const searchLayout = useCardLayout('search')
  const { groups, loading, streaming, timing, hint } = useSearchResults(open ? query : '')
  const history = useSearchHistory()

  // 搜索结果：图源与加载方式独立配置；TMDB 源或渐进加载时才按片名批量取 TMDB 小图。
  const searchLoadMode = preferences.posterLoadModes.search
  const searchSource = preferences.posterImageSources.search
  const searchSize = preferences.posterImageSizes.search
  const searchNames = useMemo(() => groups.map(group => group.name), [groups])
  const tmdbPosters = usePosterMap(
    searchNames,
    'tmdb',
    open && !!query && (searchSource === 'tmdb' || searchLoadMode === 'progressive')
  )

  // 打开、提交、清空或外部点片（URL 的 q 变化）时同步输入框并聚焦；同时回到顶部、恢复透明栏。
  useEffect(() => {
    if (!open) {
      setScrolled(false)
      return
    }
    setKeyword(query)
    setScrolled(false)
    overlayRef.current?.scrollTo(0, 0)
    inputRef.current?.focus()
  }, [open, query])

  const onOverlayScroll = (event: UIEvent<HTMLDivElement>) => {
    const next = event.currentTarget.scrollTop > 50
    if (next !== scrolled) setScrolled(next)
  }

  // Esc 关闭本层；详情层盖在上面时不越过它。
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (document.querySelector('[data-detail-layer][data-open="true"]')) return
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  // 红色圆按钮三种形态：
  // 输入框为空 → 打叉退出搜索层（顶栏不再单设返回箭头）；
  // 输入框内容与当前结果一致 = 已经搜过 → 打叉清空关键词（留在搜索层）；
  // 输入了新内容 → 放大镜提交搜索。
  const trimmedKeyword = keyword.trim()
  const mode: 'close' | 'clear' | 'search' =
    !trimmedKeyword ? 'close' : query && trimmedKeyword === query.trim() ? 'clear' : 'search'
  const actionLabel = mode === 'close' ? '关闭搜索' : mode === 'clear' ? '清除搜索' : '搜索'

  const submit = () => {
    const kw = keyword.trim()
    if (kw) onSubmit(kw)
  }

  const onAction = () => {
    if (mode === 'close') onClose()
    else if (mode === 'clear') { setKeyword(''); onClear() }
    else submit()
  }

  return (
    <div
      ref={overlayRef}
      className={s.overlay}
      data-search-layer
      data-open={open}
      aria-hidden={!open}
      role="dialog"
      aria-modal="true"
      aria-label="搜索"
      onScroll={onOverlayScroll}
    >
      <div className={`${s.sticky}${scrolled ? ' glass-bar' : ''}`}>
        <div className={s.bar}>
          <button
            type="button"
            className="search-btn"
            aria-label={actionLabel}
            title={actionLabel}
            data-mode={mode}
            onClick={onAction}
          >
            {mode === 'search' ? <Search className="w-5 h-5" /> : <X className="w-5 h-5" />}
          </button>
          <input
            ref={inputRef}
            type="search"
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
            onKeyDown={e => {
              // 中文输入法选词时的回车不算提交，否则会拿半截拼音去搜。
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
              submit()
            }}
            className="search-input"
            placeholder="请输入你要查询的内容"
          />
        </div>
      </div>

      <div className={s.body}>
        {query && (
          <div className="search-result-head">
            {/* 左：动态标题（搜索中只显示旋转圆圈，结束后恢复红色竖线）；右：卡片布局切换贴最右 */}
            <div className="section-header">
              {loading || streaming ? (
                <Loader2 className="w-5 h-5 spin" aria-hidden />
              ) : (
                <div className="section-line" />
              )}
              <h2 className="section-title" role="status">
                {loading || streaming ? '正在搜索…' : '搜索结果'}
              </h2>
              <SearchTiming firstAt={timing.firstAt} elapsedMs={timing.elapsedMs} running={streaming} />
              {hint && <span className={s.timing} role="status">{hint}</span>}
            </div>
            <CardLayoutToggle
              layout={searchLayout}
              onToggle={() => setCardLayout('search', nextCardLayout(searchLayout))}
            />
          </div>
        )}
        {!query ? (
          <div className={s.recent}>
            <div className={s.recentHead}>
              <span>最近搜索</span>
              {history.length > 0 && (
                <button type="button" className={s.clear} onClick={clearSearchHistory}>清空</button>
              )}
            </div>
            {history.length > 0 ? (
              <div className={s.chips}>
                {history.map(entry => (
                  <button
                    key={entry.term}
                    type="button"
                    className={s.chip}
                    onClick={() => onSubmit(entry.term)}
                  >
                    {entry.term}
                  </button>
                ))}
              </div>
            ) : (
              <p className="empty-hint">输入片名、演员或关键词开始搜索</p>
            )}
          </div>
        ) : loading ? (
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
                  onOpen={onOpenDetail}
                  onZoom={onZoom}
                />
              )
            })}
          </div>
        ) : streaming ? (
          <div className="loading-row"><Loader2 className="spin" /></div>
        ) : (
          <p className="empty-hint">未找到相关内容，请尝试更换关键词</p>
        )}
      </div>
    </div>
  )
}
