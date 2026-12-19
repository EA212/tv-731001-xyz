'use client'

/**
 * 影片档案数据源编排：按场景偏好选择采集站 / TMDB，并处理互相回退。
 * 采集站信息随搜索结果而来、零请求；TMDB 复用 filmDetailResource 共享缓存。
 */
import { useMemo } from 'react'
import { usePreferences } from '../prefs'
import { filmDetailResource, type FilmDetail } from '../film-detail'
import { useCachedQuery } from '../use-cached-query'
import { tmdbToProfile } from './from-tmdb'
import { vodToProfile } from './from-vod'
import type { FilmProfile, FilmProfileScene, VodFields } from './types'

export interface FilmProfileState {
  profile: FilmProfile | null
  /** TMDB 原始档案：海报解析等仍可复用，不因数据源切换而丢失。 */
  tmdbFilm: FilmDetail | null
  loading: boolean
  error: string
}

const EMPTY: FilmProfileState = { profile: null, tmdbFilm: null, loading: false, error: '' }

interface Options {
  name: string
  scene: FilmProfileScene
  vodFields?: VodFields
  enabled?: boolean
  /** 海报源选了 TMDB 时，即使档案来自采集站也要顺带取 TMDB 海报。 */
  requireTmdb?: boolean
}

export function useFilmProfile({
  name,
  scene,
  vodFields,
  enabled = true,
  requireTmdb = false
}: Options): FilmProfileState {
  const source = usePreferences().filmProfileSources[scene]
  const vod = useMemo(() => vodToProfile(vodFields, name), [vodFields, name])
  const tmdbEnabled = enabled && (source === 'tmdb' || requireTmdb || !vod)
  const { data: tmdbFilm, loading: tmdbLoading, error: tmdbError } = useCachedQuery(
    filmDetailResource,
    name,
    tmdbEnabled
  )
  const tmdb = useMemo(
    () => (tmdbFilm ? tmdbToProfile(tmdbFilm, name) : null),
    [tmdbFilm, name]
  )

  if (!enabled) return EMPTY

  if (source === 'vod') {
    if (vod) return { profile: vod, tmdbFilm, loading: false, error: '' }
    // 历史 / 分享 / 策展入口没有采集站字段时，自动用 TMDB 兜底。
    if (tmdb) return { profile: tmdb, tmdbFilm, loading: false, error: '' }
    return { profile: null, tmdbFilm: null, loading: tmdbLoading, error: tmdbError }
  }

  if (tmdb) return { profile: tmdb, tmdbFilm, loading: false, error: '' }
  if (tmdbLoading) return { profile: null, tmdbFilm: null, loading: true, error: '' }
  // TMDB 查不到时回退采集站，避免档案空缺。
  if (vod) return { profile: vod, tmdbFilm, loading: false, error: '' }
  return { profile: null, tmdbFilm: null, loading: false, error: tmdbError }
}
