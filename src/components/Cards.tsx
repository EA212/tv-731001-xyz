'use client'

import { memo, useRef } from 'react'
import { ChevronLeft, ChevronRight, Film, Tv, Globe, Sparkles } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Poster } from './Poster'
import { ProgressiveImage } from './media/ProgressiveImage'
import { FALLBACK } from '../lib/poster'
import { toStaticImage } from '../lib/tmdb'
import { FilmCard } from './film-card/FilmCard'
import { CardLayoutToggle } from './ui/CardLayoutToggle'
import { setHotSectionLayout, useCardLayout, useCardSettings, useHotSectionLayout, usePreferences } from '../lib/prefs'
import { nextCardLayout, type CardLayout, type HotSectionKey } from '../lib/card-layout'
import { useScrollAnchor } from '../lib/use-scroll-anchor'
import { plainText } from '../lib/format'
import { favoriteContextOf } from '../lib/watch-history'
import { cloudWatchContext } from './film-profile/FilmZoomDialog'
import type { ImageLoadMode } from '../lib/image-loading/types'
import type { Group, MovieItem } from '../lib/types'

/** 四个场景各自的默认元素开关（现在全部全开，不传就是用 DEFAULT_SETTINGS 全开）。 */

/** 首页榜单卡（variant="hot"）。 */
export const HotCard = memo(function HotCard({
  item,
  layout,
  onSelect,
  onZoom
}: {
  item: MovieItem
  /** 所属榜单的布局：由 HotSection 按各自榜单传入，卡片本身不读全局偏好。 */
  layout: CardLayout
  onSelect: (name: string) => void
  onZoom?: (src: string, item: MovieItem) => void
}) {
  const name = item.title ?? item.name ?? ''
  const year = (item.release_date ?? item.first_air_date ?? '').slice(0, 4)
  const posterSrc = item.poster_path ? toStaticImage(item.poster_path) : ''
  const settings = useCardSettings('hot')
  const preferences = usePreferences()
  // 详情数据源跟随首页榜单自己的设置，与放大镜档案同一口径
  const sourceLabel = preferences.filmProfileSources.hot === 'vod' ? '采集站' : 'TMDB'

  return (
    <FilmCard
      variant="hot"
      layout={layout === 'list' ? 'landscape' : 'portrait'}
      settings={settings}
      detail={{ overview: item.overview, source: sourceLabel }}
      favoriteContext={cloudWatchContext(name, posterSrc)}
      poster={<Poster src={posterSrc} alt={name} />}
      title={name}
      score={item.vote_average}
      year={year}
      zoomSrc={posterSrc || undefined}
      onSelect={() => onSelect(name)}
      onZoom={posterSrc && onZoom ? () => onZoom(posterSrc, item) : undefined}
    />
  )
})

/** 搜索结果聚合卡（variant="search"）。 */
export const ResultCard = memo(function ResultCard({
  group,
  src,
  placeholder,
  zoomSrc,
  mode,
  onOpen,
  onZoom
}: {
  group: Group
  src?: string | null
  placeholder?: string | null
  zoomSrc: string | null
  mode: ImageLoadMode
  onOpen: (group: Group) => void
  onZoom: (src: string, group: Group) => void
}) {
  const vod = group.vod
  const score = parseFloat(vod?.score ?? '') || undefined
  const settings = useCardSettings('search')
  const layout = useCardLayout('search')
  return (
    <FilmCard
      variant="search"
      layout={layout === 'list' ? 'landscape' : 'portrait'}
      settings={settings}
      detail={{
        genre: vod?.class,
        actors: vod?.actor,
        director: vod?.director,
        lang: vod?.lang,
        overview: plainText(vod?.content),
        source: '采集站'
      }}
      favoriteContext={favoriteContextOf(group)}
      poster={
        <ProgressiveImage
          src={src}
          placeholder={placeholder}
          mode={mode}
          alt={group.name}
          referrerPolicy="no-referrer"
          fallback={<Poster src={FALLBACK} alt={group.name} />}
        />
      }
      title={group.name}
      score={Number.isFinite(score) ? score : undefined}
      year={vod?.year || undefined}
      area={vod?.area || undefined}
      sourceCount={group.sources.length}
      remarks={vod?.remarks || undefined}
      zoomSrc={zoomSrc ?? undefined}
      onSelect={() => onOpen(group)}
      onZoom={zoomSrc ? () => onZoom(zoomSrc, group) : undefined}
    />
  )
})

function SkeletonRow({ layout }: { layout: CardLayout }) {
  return Array.from({ length: 8 }, (_, i) => (
    <FilmCard
      key={i}
      variant="hot"
      layout={layout === 'list' ? 'landscape' : 'portrait'}
      title=""
      loading
    />
  ))
}

/** 四个榜单共用同一个组件，用 ref 操作真实 DOM，不再 querySelector + 硬编码卡宽。 */
export const HotSection = memo(function HotSection({
  title,
  icon: Icon,
  sectionKey,
  items,
  onSelect,
  onZoom
}: {
  title: string
  icon: LucideIcon
  sectionKey: HotSectionKey
  items: MovieItem[]
  onSelect: (name: string) => void
  onZoom?: (src: string, item: MovieItem) => void
}) {
  const rowRef = useRef<HTMLDivElement>(null)
  // 每个榜单独立记忆布局：点「电影榜」的切换只改电影榜，同页其它榜单保持原样
  const layout = useHotSectionLayout(sectionKey)
  // 切换前后把本榜单的标题行钉在视口原位，卡片占位变高变矮都不跳
  const { ref: sectionRef, capture: captureAnchor } = useScrollAnchor<HTMLElement>()

  const scroll = (direction: 'prev' | 'next') => {
    const row = rowRef.current
    if (!row) return
    const card = row.firstElementChild as HTMLElement | null
    const amount = (card?.offsetWidth ?? 150) * 3
    row.scrollBy({ left: direction === 'prev' ? -amount : amount, behavior: 'smooth' })
  }

  const toggleLayout = () => {
    captureAnchor()
    setHotSectionLayout(sectionKey, nextCardLayout(layout))
  }

  return (
    <section className="section-container" data-section={sectionKey} ref={sectionRef}>
      <div className="section-header">
        <div className="section-line" />
        <h2 className="section-title">
          <Icon className="w-5 h-5 opacity-70" aria-hidden /> {title}
        </h2>
        {items.length > 0 && (
          <div className="hot-row-nav">
            <CardLayoutToggle layout={layout} onToggle={toggleLayout} />
            <button type="button" className="nav-btn" aria-label="向左" onClick={() => scroll('prev')}>
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button type="button" className="nav-btn" aria-label="向右" onClick={() => scroll('next')}>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
      <div className="hot-row" data-section={sectionKey} data-layout={layout} ref={rowRef}>
        {items.length > 0
          ? items.map(item => (
              <HotCard key={item.id} item={item} layout={layout} onSelect={onSelect} onZoom={onZoom} />
            ))
          : <SkeletonRow layout={layout} />}
      </div>
    </section>
  )
})

export const SECTIONS = [
  { key: 'movie', field: 'movieList', title: '全球震感·电影榜', icon: Film },
  { key: 'tv', field: 'tvList', title: '全球必追·剧集榜', icon: Tv },
  { key: 'cn', field: 'listCn', title: '华语强档·国产剧', icon: Globe },
  { key: 'krjp', field: 'listKrjp', title: '日韩潮流·剧集/动漫', icon: Sparkles }
] as const
