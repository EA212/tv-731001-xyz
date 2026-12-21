/** 片库卡片：海报 + 片名 + 年份·地区；评分与更新状态浮在海报上。 */
'use client'

import { memo } from 'react'
import { Play, Star } from 'lucide-react'
import { Poster } from '../Poster'
import type { LibraryFilm } from '../../lib/library'
import s from './library.module.css'

interface Props {
  film: LibraryFilm
  onSelect: (film: LibraryFilm) => void
}

export const FilmCard = memo(function FilmCard({ film, onSelect }: Props) {
  const score = parseFloat(film.score)
  const meta = [film.year, film.area, film.sources.length > 1 ? `${film.sources.length} 源` : '']
    .filter(Boolean)
    .join(' · ')

  return (
    <button type="button" className={s.card} data-testid="library-card" onClick={() => onSelect(film)}>
      <div className={s.poster}>
        <Poster src={film.pic} alt={film.name} referrerPolicy="no-referrer" />
        {Number.isFinite(score) && score > 0 && (
          <span className={s.score}>
            <Star className="w-3 h-3 fill-current" aria-hidden />
            {score.toFixed(1)}
          </span>
        )}
        {film.remarks && <span className={s.remarks}>{film.remarks}</span>}
        <span className={s.play} aria-hidden>
          <Play className="w-5 h-5 fill-current" />
        </span>
      </div>
      <div className={s.body}>
        <div className={s.name} data-testid="film-name">{film.name}</div>
        <div className={s.meta}>{meta || ' '}</div>
      </div>
    </button>
  )
})
