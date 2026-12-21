'use client'

import type { ReactNode } from 'react'
import { useFilmProfile } from '../../lib/film-profile/use-film-profile'
import type { FilmProfileScene, VodFields } from '../../lib/film-profile/types'
import type { FilmDetail } from '../../lib/film-detail'
import { FilmProfileCard } from './FilmProfileCard'
import s from './FilmProfileSummary.module.css'

interface Props {
  name: string
  scene: FilmProfileScene
  vodFields?: VodFields
  /** 上游响应已带回的 TMDB 字段（相似推荐）：有它就直接成档，不再请求影片详情。 */
  tmdbSeed?: Partial<FilmDetail>
  /** 放大层可选操作区：直接复用详情页的工具条样式，不另起一套视觉。 */
  action?: ReactNode
}

/** 放大层下方信息：复用影片档案契约与卡片，按场景偏好自动选采集站或 TMDB。 */
export function FilmProfileSummary({ name, scene, vodFields, tmdbSeed, action }: Props) {
  const { profile, loading, error } = useFilmProfile({ name, scene, vodFields, tmdbSeed, enabled: true })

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
  return <FilmProfileCard profile={profile} variant="sheet" action={action} />
}
