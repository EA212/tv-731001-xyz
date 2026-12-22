'use client'

import { memo, useEffect, useId, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown } from 'lucide-react'
import type { SimilarFilm } from '../lib/film-similar'
import type { FilmDetail } from '../lib/film-detail'
import { RESOURCES } from '../lib/cache'
import { useResource } from '../lib/use-resource'
import { setCardLayout, useCardLayout, useCardSettings, usePreferences } from '../lib/prefs'
import { nextCardLayout } from '../lib/card-layout'
import { seedPoster } from '../lib/posters/store'
import { usePosterMap } from '../lib/posters/hooks'
import { resolvePosterSources, resolveZoomPoster } from '../lib/image-loading/resolve'
import type { ImageLoadMode } from '../lib/image-loading/types'
import { ProgressiveImage } from './media/ProgressiveImage'
import { FilmZoomLightbox, cloudWatchContext } from './media/FilmZoomLightbox'
import { SegmentedControl } from './ui/SegmentedControl'
import { CardLayoutToggle } from './ui/CardLayoutToggle'
import { FilmCard } from './film-card/FilmCard'
import type { WatchContext } from '../lib/watch-history'
import { titleRelevance } from '../lib/title-relevance'
import s from './SimilarPanel.module.css'

interface Props {
  name: string
  open: boolean
  onSelect: (title: string) => void
}

const SKELETON_ITEMS = Array.from({ length: 6 }, (_, i) => i)

type SimilarSort = 'original' | 'rating' | 'year' | 'title'
type SortDirection = 'asc' | 'desc'

const SORT_OPTIONS: readonly { value: SimilarSort; label: string }[] = [
  { value: 'original', label: '原始顺序' },
  { value: 'rating', label: '评分' },
  { value: 'year', label: '年份' },
  { value: 'title', label: '片名相关' }
]

/** 各排序项首次选中时的默认方向：评分最高、年份最新、片名最相关在前；原始顺序保持上游原序。 */
const DEFAULT_DIRECTIONS: Record<SimilarSort, SortDirection> = {
  original: 'desc',
  rating: 'desc',
  year: 'desc',
  title: 'desc'
}

const yearValue = (film: SimilarFilm) => Number(film.year) || 0

/** 相似推荐没有播放线路，沿用云端书签的 id 规则按片名收藏。 */
const favoriteContextOfFilm = (film: SimilarFilm): WatchContext => cloudWatchContext(film.title, film.poster ?? '')

function sortFilms(
  films: readonly SimilarFilm[],
  sort: SimilarSort,
  direction: SortDirection,
  references: readonly string[]
): SimilarFilm[] {
  if (sort === 'original') return direction === 'asc' ? [...films].reverse() : [...films]
  const relevance = (title: string) =>
    Math.max(...references.map(reference => titleRelevance(title, reference)))
  const factor = direction === 'asc' ? 1 : -1
  return [...films].sort((a, b) => {
    const base =
      sort === 'rating'
        ? a.voteAverage - b.voteAverage || yearValue(a) - yearValue(b)
        : sort === 'year'
          ? yearValue(a) - yearValue(b) || a.voteAverage - b.voteAverage
          : relevance(a.title) - relevance(b.title) || a.voteAverage - b.voteAverage
    return base * factor
  })
}

function SimilarCard({
  film,
  src,
  placeholder,
  pending,
  mode,
  zoomSrc,
  onSelect,
  onZoom
}: {
  film: SimilarFilm
  src: string | null
  placeholder: string | null
  pending: boolean
  mode: ImageLoadMode
  zoomSrc: string | null
  onSelect: (title: string) => void
  onZoom: () => void
}) {
  const settings = useCardSettings('similar')
  const layout = useCardLayout('similar')
  const landscape = layout === 'list' ? 'landscape' : 'portrait'

  if (pending) {
    return <FilmCard variant="similar" layout={landscape} title="" loading />
  }

  return (
    <FilmCard
      variant="similar"
      layout={landscape}
      settings={settings}
      detail={{ overview: film.overview, source: 'TMDB' }}
      favoriteContext={favoriteContextOfFilm(film)}
      poster={
        <ProgressiveImage
          src={src}
          placeholder={placeholder}
          mode={mode}
          alt=""
          fallback={<span className={s.thumbFallback}>{film.title.slice(0, 1)}</span>}
        />
      }
      title={film.title}
      year={film.year || '—'}
      score={film.voteAverage}
      zoomSrc={zoomSrc || undefined}
      onSelect={() => onSelect(film.title)}
      onZoom={zoomSrc ? onZoom : undefined}
    />
  )
}

function SimilarCardSkeleton() {
  const layout = useCardLayout('similar')
  return <FilmCard variant="similar" layout={layout === 'list' ? 'landscape' : 'portrait'} title="" loading />
}

function SimilarPanelBase({ name, open, onSelect }: Props) {
  const { data: result, loading, error } = useResource(RESOURCES.filmSimilar, name, open)
  const { posterImageSources, posterLoadModes, posterImageSizes } = usePreferences()
  const layout = useCardLayout('similar')
  const source = posterImageSources.similar
  const mode = posterLoadModes.similar
  const size = posterImageSizes.similar
  const useVod = source === 'vod'
  const names = useMemo(() => (result?.films ?? []).map(f => f.title), [result])
  const vod = usePosterMap(names, 'vod', open && useVod)
  const tmdb = usePosterMap(names, 'tmdb', false)
  // seed 在打开放大层时一次性生成，避免每次渲染都重建对象。
  const [zoom, setZoom] = useState<{ src: string; film: SimilarFilm; seed: Partial<FilmDetail> } | null>(null)
  const [sort, setSort] = useState<SimilarSort>('original')
  const [direction, setDirection] = useState<SortDirection>(DEFAULT_DIRECTIONS.original)
  const [sortOpen, setSortOpen] = useState(false)
  const sortLabelId = useId()
  const sortOptionsId = useId()
  const references = useMemo(
    () => Array.from(new Set([name, result?.sourceTitle].filter((value): value is string => !!value))),
    [name, result]
  )
  const films = useMemo(
    () => sortFilms(result?.films ?? [], sort, direction, references),
    [result, sort, direction, references]
  )
  const sortLabel = SORT_OPTIONS.find(option => option.value === sort)?.label ?? ''

  /** 同一排序项重复点击切换正序/倒序；换排序项时回到该项默认方向。 */
  const selectSort = (next: SimilarSort) => {
    if (next === sort) {
      setDirection(prev => (prev === 'asc' ? 'desc' : 'asc'))
      return
    }
    setSort(next)
    setDirection(DEFAULT_DIRECTIONS[next])
  }

  const sortOptions = SORT_OPTIONS.map(option => {
    const active = option.value === sort
    return {
      ...option,
      indicator: (
        <span className={s.sortArrows} aria-hidden>
          <ArrowUp className={active && direction === 'asc' ? s.arrowActive : s.arrowIdle} />
          <ArrowDown className={active && direction === 'desc' ? s.arrowActive : s.arrowIdle} />
        </span>
      )
    }
  })

  useEffect(() => {
    setZoom(null)
  }, [name, open])

  useEffect(() => {
    if (!result) return
    for (const film of result.films) seedPoster(film.title, 'tmdb', film.poster)
  }, [result])

  const imageOf = (film: SimilarFilm) =>
    resolvePosterSources({
      source,
      mode,
      size,
      tmdbPoster: film.poster ?? tmdb[film.title] ?? null,
      vodPoster: vod[film.title]
    })

  const openZoom = (film: SimilarFilm) => {
    const zoomSrc = resolveZoomPoster(
      film.poster ?? tmdb[film.title] ?? null,
      useVod ? vod[film.title] ?? null : null,
      size
    )
    if (!zoomSrc) return
    // 列表响应已经带回片名/年份/评分/简介/封面：直接作为 TMDB 档案种子，放大层不再请求详情。
    setZoom({
      src: zoomSrc,
      film,
      seed: {
        title: film.title,
        year: film.year,
        voteAverage: film.voteAverage,
        overview: film.overview,
        poster: film.poster
      }
    })
  }

  return (
    <>
      <div className={`${s.panel} ${open ? s.open : ''}`} aria-hidden={!open}>
        <div className={s.clip}>
          <div className={s.inner}>
            {loading && (
              <div className={s.grid} aria-busy="true">
                <span className="sr-only" role="status">正在从 TMDB 找相似影片…</span>
                {SKELETON_ITEMS.map(i => (
                  <SimilarCardSkeleton key={i} />
                ))}
              </div>
            )}
            {!loading && error && <div className={s.state}>{error}</div>}
            {!loading && !error && result && result.films.length === 0 && (
              <div className={s.state}>没找到相似影片，换个片名试试。</div>
            )}
            {!loading && !error && result && result.films.length > 0 && (
              <>
                <div className={s.sortBar}>
                  <div className={s.sortLead}>
                  <button
                    type="button"
                    className={s.sortTrigger}
                    aria-expanded={sortOpen}
                    aria-controls={sortOptionsId}
                    onClick={() => setSortOpen(prev => !prev)}
                  >
                    <span id={sortLabelId}>排序</span>
                    <span className={s.sortValue}>{sortLabel}</span>
                    {sort !== 'original' && (
                      direction === 'asc'
                        ? <ArrowUp className={s.sortDir} aria-hidden />
                        : <ArrowDown className={s.sortDir} aria-hidden />
                    )}
                    {sort !== 'original' && (
                      <span className="sr-only">{direction === 'asc' ? '正序' : '倒序'}</span>
                    )}
                    <ChevronDown className={s.sortIcon} aria-hidden />
                  </button>
                  {sortOpen && (
                    <div id={sortOptionsId} className={s.sortOptions}>
                      <SegmentedControl
                        labelledBy={sortLabelId}
                        value={sort}
                        options={sortOptions}
                        onChange={selectSort}
                      />
                    </div>
                  )}
                  </div>
                  <CardLayoutToggle
                    layout={layout}
                    onToggle={() => setCardLayout('similar', nextCardLayout(layout))}
                  />
                </div>
                <div className={s.grid} data-layout={layout}>
                  {films.map(film => {
                    const { src, placeholder, pending } = imageOf(film)
                    const zoomSrc = resolveZoomPoster(
                      film.poster ?? tmdb[film.title] ?? null,
                      useVod ? vod[film.title] ?? null : null,
                      size
                    )
                    return (
                      <SimilarCard
                        key={film.id}
                        film={film}
                        src={src}
                        placeholder={placeholder}
                        pending={pending}
                        mode={mode}
                        zoomSrc={zoomSrc}
                        onSelect={onSelect}
                        onZoom={() => openZoom(film)}
                      />
                    )
                  })}
                </div>
              </>
            )}
            {result && result.films.length > 0 && (
              <div className={s.src}>
                数据来源 · TMDB 相似影片推荐{useVod && ' · 海报来自采集站'}
              </div>
            )}
          </div>
        </div>
      </div>
      <FilmZoomLightbox
        target={
          zoom
            ? {
                src: zoom.src,
                alt: zoom.film.title,
                name: zoom.film.title,
                scene: 'similar',
                tmdbSeed: zoom.seed,
                context: favoriteContextOfFilm(zoom.film)
              }
            : null
        }
        onClose={() => setZoom(null)}
      />
    </>
  )
}

export const SimilarPanel = memo(SimilarPanelBase)
