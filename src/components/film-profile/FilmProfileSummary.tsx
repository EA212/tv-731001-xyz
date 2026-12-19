'use client'

import { useFilmProfile } from '../../lib/film-profile/use-film-profile'
import type { FilmProfileScene, VodFields } from '../../lib/film-profile/types'
import { FilmProfileCard } from './FilmProfileCard'
import s from './FilmProfileSummary.module.css'

interface Props {
  name: string
  scene: FilmProfileScene
  vodFields?: VodFields
}

/** 放大层下方信息：复用影片档案契约与卡片，按场景偏好自动选采集站或 TMDB。 */
export function FilmProfileSummary({ name, scene, vodFields }: Props) {
  const { profile, loading, error } = useFilmProfile({ name, scene, vodFields, enabled: true })

  if (loading) {
    return (
      <div className={s.skeletonCard} aria-busy="true">
        <span className="sr-only" role="status">正在加载影片信息…</span>
        <span className={`${s.line} ${s.skTitle}`} aria-hidden="true" />
        <span className={`${s.line} ${s.skShort}`} aria-hidden="true" />
        <span className={`${s.line} ${s.skTagRow}`} aria-hidden="true" />
        <span className={`${s.line}`} aria-hidden="true" />
        <span className={`${s.line} ${s.skShort}`} aria-hidden="true" />
      </div>
    )
  }

  if (error) return <div className={s.state}>{error}</div>
  if (!profile) return null
  return <FilmProfileCard profile={profile} variant="sheet" />
}
