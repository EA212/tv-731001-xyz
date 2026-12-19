'use client'

import { memo, useMemo } from 'react'
import type { SimilarFilm } from '../lib/film-similar'
import { useFilmSimilar } from '../lib/use-film-similar'
import { usePreferences } from '../lib/prefs'
import { useVodPosters } from '../lib/use-vod-posters'
import { isBadPic } from '../lib/poster'
import s from './SimilarPanel.module.css'

interface Props {
  name: string
  open: boolean
  onSelect: (title: string) => void
}

const SKELETON_ITEMS = Array.from({ length: 8 }, (_, i) => i)

const Card = ({
  film,
  poster,
  pending,
  onSelect
}: {
  film: SimilarFilm
  poster: string | null
  pending: boolean
  onSelect: (title: string) => void
}) => (
  <button type="button" className={s.card} onClick={() => onSelect(film.title)}>
    <span className={pending ? `${s.thumb} ${s.skeleton}` : s.thumb}>
      {pending ? null : poster && !isBadPic(poster) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={poster} alt="" loading="lazy" />
      ) : (
        <span className={s.thumbFallback}>{film.title.slice(0, 1)}</span>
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
  const { similarImageSource: source, vodPosterMode } = usePreferences()
  const progressive = vodPosterMode === 'progressive'
  const names = useMemo(() => (result?.films ?? []).map(f => f.title), [result])
  const vod = useVodPosters(names, open && source === 'vod')

  // 图床源：progressive 先拿 TMDB 小图占位；direct 等图床大图，未到前显示骨架。
  const posterOf = (film: SimilarFilm): { poster: string | null; pending: boolean } => {
    if (source === 'tmdb') return { poster: film.poster ?? null, pending: false }
    const vodPoster = vod[film.title]
    if (progressive) return { poster: vodPoster ?? film.poster ?? null, pending: false }
    return {
      poster: vodPoster ?? (vodPoster === null ? film.poster ?? null : null),
      pending: vodPoster === undefined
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
                const { poster, pending } = posterOf(film)
                return (
                  <Card
                    key={film.id}
                    film={film}
                    poster={poster}
                    pending={pending}
                    onSelect={onSelect}
                  />
                )
              })}
            </div>
          )}
          {result && result.films.length > 0 && (
            <div className={s.src}>
              数据来源 · TMDB 相似影片推荐{source === 'vod' && ' · 海报来自采集站'}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export const SimilarPanel = memo(SimilarPanelBase)
