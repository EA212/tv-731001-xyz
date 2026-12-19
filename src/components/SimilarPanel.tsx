'use client'

import { memo, useMemo } from 'react'
import type { SimilarFilm } from '../lib/film-similar'
import { useFilmSimilar } from '../lib/use-film-similar'
import { usePreferences } from '../lib/prefs'
import { useVodPosters } from '../lib/use-poster-lookup'
import type { ImageLoadMode } from '../lib/image-loading/types'
import { ProgressiveImage } from './media/ProgressiveImage'
import s from './SimilarPanel.module.css'

interface Props {
  name: string
  open: boolean
  onSelect: (title: string) => void
}

const SKELETON_ITEMS = Array.from({ length: 8 }, (_, i) => i)

const Card = ({
  film,
  src,
  placeholder,
  pending,
  mode,
  onSelect
}: {
  film: SimilarFilm
  src: string | null
  placeholder: string | null
  pending: boolean
  mode: ImageLoadMode
  onSelect: (title: string) => void
}) => (
  <button type="button" className={s.card} onClick={() => onSelect(film.title)}>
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
    <span className={s.title}>{film.title}</span>
    <span className={s.year}>{film.year || '—'}</span>
  </button>
)

function SimilarPanelBase({ name, open, onSelect }: Props) {
  const { result, loading, error } = useFilmSimilar(name, open)
  const { similarImageSource: source, posterLoadModes } = usePreferences()
  const mode = posterLoadModes.similar
  const useVod = source === 'vod'
  const names = useMemo(() => (result?.films ?? []).map(f => f.title), [result])
  const vod = useVodPosters(names, open && useVod)

  // 图床源：大图用图床地址，确认无图时回退 TMDB；小图占位为 TMDB w92。
  const imageOf = (film: SimilarFilm) => {
    if (!useVod) return { src: film.poster ?? null, placeholder: null, pending: false }
    const vodPoster = vod[film.title]
    return {
      src: vodPoster ?? (vodPoster === null ? film.poster ?? null : null),
      placeholder: mode === 'progressive' ? film.poster ?? null : null,
      pending: mode === 'direct' && vodPoster === undefined
    }
  }

  return (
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
  )
}

export const SimilarPanel = memo(SimilarPanelBase)
