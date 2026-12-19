'use client'

import { memo, useEffect, useMemo, useState } from 'react'
import { filmSimilarResource, type SimilarFilm } from '../lib/film-similar'
import { useCachedQuery } from '../lib/use-cached-query'
import { usePreferences } from '../lib/prefs'
import { useVodPosters } from '../lib/use-poster-lookup'
import { resolvePosterSources, resolveZoomPoster } from '../lib/image-loading/resolve'
import type { ImageLoadMode } from '../lib/image-loading/types'
import { ProgressiveImage } from './media/ProgressiveImage'
import { ZoomButton } from './media/ZoomButton'
import { ImageLightbox } from './media/ImageLightbox'
import s from './SimilarPanel.module.css'

interface Props {
  name: string
  open: boolean
  onSelect: (title: string) => void
}

const SKELETON_ITEMS = Array.from({ length: 6 }, (_, i) => i)

const Card = ({
  film,
  src,
  placeholder,
  pending,
  mode,
  onSelect,
  onZoom
}: {
  film: SimilarFilm
  src: string | null
  placeholder: string | null
  pending: boolean
  mode: ImageLoadMode
  onSelect: (title: string) => void
  onZoom: () => void
}) => (
  <div className={s.card}>
    <button type="button" className={s.hit} onClick={() => onSelect(film.title)}>
      <span className={pending ? `${s.thumb} ${s.skeleton}` : s.thumb}>
        {pending ? null : (
          <ProgressiveImage
            src={src}
            placeholder={placeholder}
            mode={mode}
            alt=""
            fallback={<span className={s.thumbFallback}>{film.title.slice(0, 1)}</span>}
          />
        )}
        {!pending && film.voteAverage > 0 && (
          <span className={s.score}>★ {film.voteAverage.toFixed(1)}</span>
        )}
      </span>
      <span className={`${s.title} text-clamp-2`}>{film.title}</span>
      <span className={s.year}>{film.year || '—'}</span>
    </button>
    {!pending && (src || placeholder) && <ZoomButton onClick={onZoom} />}
  </div>
)

function SimilarPanelBase({ name, open, onSelect }: Props) {
  const { data: result, loading, error } = useCachedQuery(filmSimilarResource, name, open)
  const { posterImageSources, posterLoadModes, posterImageSizes } = usePreferences()
  const source = posterImageSources.similar
  const mode = posterLoadModes.similar
  const size = posterImageSizes.similar
  const useVod = source === 'vod'
  const names = useMemo(() => (result?.films ?? []).map(f => f.title), [result])
  const vod = useVodPosters(names, open && useVod)
  const [zoom, setZoom] = useState<{ src: string; alt: string } | null>(null)

  useEffect(() => {
    setZoom(null)
  }, [name, open])

  const imageOf = (film: SimilarFilm) =>
    resolvePosterSources({
      source,
      mode,
      size,
      tmdbPoster: film.poster,
      vodPoster: useVod ? vod[film.title] : undefined
    })

  const openZoom = (film: SimilarFilm) => {
    const zoomSrc = resolveZoomPoster(film.poster, useVod ? vod[film.title] : null, size)
    if (zoomSrc) setZoom({ src: zoomSrc, alt: film.title })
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
                  <div key={i} className={s.card} aria-hidden="true">
                    <span className={`${s.thumb} ${s.skeleton}`} />
                    <span className={`${s.skeleton} ${s.skTitle}`} />
                    <span className={`${s.skeleton} ${s.skYear}`} />
                  </div>
                ))}
              </div>
            )}
            {!loading && error && <div className={s.state}>{error}</div>}
            {!loading && !error && result && result.films.length === 0 && (
              <div className={s.state}>没找到相似影片，换个片名试试。</div>
            )}
            {!loading && !error && result && result.films.length > 0 && (
              <div className={s.grid}>
                {result.films.map(film => {
                  const { src, placeholder, pending } = imageOf(film)
                  return (
                    <Card
                      key={film.id}
                      film={film}
                      src={src}
                      placeholder={placeholder}
                      pending={pending}
                      mode={mode}
                      onSelect={onSelect}
                      onZoom={() => openZoom(film)}
                    />
                  )
                })}
              </div>
            )}
            {result && result.films.length > 0 && (
              <div className={s.src}>
                数据来源 · TMDB 相似影片推荐{useVod && ' · 海报来自采集站'}
              </div>
            )}
          </div>
        </div>
      </div>
      <ImageLightbox
        open={!!zoom}
        src={zoom?.src ?? null}
        alt={zoom?.alt}
        onClose={() => setZoom(null)}
      />
    </>
  )
}

export const SimilarPanel = memo(SimilarPanelBase)
