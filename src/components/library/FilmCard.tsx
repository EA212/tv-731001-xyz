/** 片库卡片薄壳：内部调共用骨架组件，结构、元素、hover 动画与其他场景完全一致。 */
'use client'

import { memo } from 'react'
import { Poster } from '../Poster'
import { FilmCard as FilmCardBase } from '../film-card/FilmCard'
import { useCardLayout, useCardSettings } from '../../lib/prefs'
import { cloudWatchContext } from '../film-profile/FilmZoomDialog'
import type { LibraryFilm } from '../../lib/library'

interface Props {
  film: LibraryFilm
  onSelect: (film: LibraryFilm) => void
  onZoom?: (film: LibraryFilm) => void
}

export const FilmCard = memo(function FilmCard({ film, onSelect, onZoom }: Props) {
  const score = parseFloat(film.score) || undefined
  const sourceCount = film.sources.length || undefined
  const settings = useCardSettings('library')
  const layout = useCardLayout('library')

  return (
    <FilmCardBase
      variant="library"
      layout={layout === 'list' ? 'landscape' : 'portrait'}
      settings={settings}
      detail={{ genre: film.genre || undefined, overview: film.overview, source: '采集站' }}
      favoriteContext={cloudWatchContext(film.name, film.pic)}
      poster={<Poster src={film.pic} alt={film.name} referrerPolicy="no-referrer" />}
      title={film.name}
      score={Number.isFinite(score) ? score : undefined}
      year={film.year || undefined}
      area={film.area || undefined}
      sourceCount={sourceCount}
      remarks={film.remarks || undefined}
      zoomSrc={film.pic || undefined}
      onSelect={() => onSelect(film)}
      onZoom={onZoom ? () => onZoom(film) : undefined}
    />
  )
})
