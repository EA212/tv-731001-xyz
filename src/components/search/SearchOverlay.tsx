'use client'

/**
 * 全局搜索层（Layer 3 场景 · 搜索影片）：叠在首页 / 片库 / 影展之上（详情层之下）的独立搜索界面。
 * 外壳完全复用 Layer 2 SearchLayer（虚化遮罩 / 吸顶玻璃栏 / 红圆按钮三态 / 最近搜索），这里只负责「搜索对象 = 影片」：
 * 关键词与开关由 URL 驱动（s / q），关闭即弹掉本层、底层原样还在。
 */
import { useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { ResultCard } from '../Cards'
import { CardLayoutToggle } from '../ui/CardLayoutToggle'
import { SearchLayer } from '../ui/SearchLayer'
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

export function SearchOverlay({ open, query, onClose, onSubmit, onClear, onOpenDetail, onZoom }: Props) {
  const [keyword, setKeyword] = useState(query)
  const preferences = usePreferences()
  const searchLayout = useCardLayout('search')
  const { groups, loading, streaming, timing, hint } = useSearchResults(open ? query : '')
  const history = useSearchHistory()

  // 打开 / 提交 / 清空或外部点片（URL 的 q 变化）时同步输入框
  useEffect(() => {
    if (open) setKeyword(query)
  }, [open, query])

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

  const head = (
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
  )

  let body
  if (loading) {
    body = <div className="loading-row"><Loader2 className="spin" /></div>
  } else if (groups.length > 0) {
    body = (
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
    )
  } else if (streaming) {
    body = <div className="loading-row"><Loader2 className="spin" /></div>
  } else {
    body = <p className="empty-hint">未找到相关内容，请尝试更换关键词</p>
  }

  return (
    <SearchLayer
      open={open}
      query={query}
      keyword={keyword}
      onKeywordChange={setKeyword}
      onSubmit={onSubmit}
      onClear={onClear}
      onClose={onClose}
      placeholder="请输入你要查询的内容"
      history={{
        terms: history.map(entry => entry.term),
        onSelect: term => onSubmit(term),
        onClear: clearSearchHistory
      }}
      emptyHint="输入片名、演员或关键词开始搜索"
      head={head}
    >
      {body}
    </SearchLayer>
  )
}
