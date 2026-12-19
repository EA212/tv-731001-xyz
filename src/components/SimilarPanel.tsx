'use client'

import { memo } from 'react'
import type { SimilarFilm } from '../lib/film-similar'
import { useFilmSimilar } from '../lib/use-film-similar'
import { isBadPic } from '../lib/poster'
import s from './SimilarPanel.module.css'

interface Props {
  name: string
  open: boolean
  onSelect: (title: string) => void
}

const Card = ({ film, onSelect }: { film: SimilarFilm; onSelect: (title: string) => void }) => (
  <button type="button" className={s.card} onClick={() => onSelect(film.title)}>
    <span className={s.thumb}>
      {film.poster && !isBadPic(film.poster) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={film.poster} alt="" loading="lazy" />
      ) : (
        <span className={s.thumbFallback}>{film.title.slice(0, 1)}</span>
      )}
      {film.voteAverage > 0 && <span className={s.score}>★ {film.voteAverage.toFixed(1)}</span>}
    </span>
    <span className={s.title}>{film.title}</span>
    <span className={s.year}>{film.year || '—'}</span>
  </button>
)

function SimilarPanelBase({ name, open, onSelect }: Props) {
  const { result, loading, error } = useFilmSimilar(name, open)

  return (
    <div className={`${s.panel} ${open ? s.open : ''}`} aria-hidden={!open}>
      <div className={s.clip}>
        <div className={s.inner}>
          {loading && (
            <div className={s.state}>
              <span className={s.dots}><i /><i /><i /></span> 正在从 TMDB 找相似影片…
            </div>
          )}
          {!loading && error && <div className={s.state}>{error}</div>}
          {!loading && !error && result && result.films.length === 0 && (
            <div className={s.state}>没找到相似影片，换个片名试试。</div>
          )}
          {!loading && !error && result && result.films.length > 0 && (
            <div className={s.grid}>
              {result.films.map(film => (
                <Card key={film.id} film={film} onSelect={onSelect} />
              ))}
            </div>
          )}
          {result && result.films.length > 0 && (
            <div className={s.src}>数据来源 · TMDB 相似影片推荐</div>
          )}
        </div>
      </div>
    </div>
  )
}

export const SimilarPanel = memo(SimilarPanelBase)
