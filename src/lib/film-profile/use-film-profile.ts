'use client'

/**
 * 影片档案数据源编排：按场景偏好选择采集站 / TMDB，并处理互相回退。
 * 采集站字段随搜索结果传入时零请求；缺失时按片名即时查询并复用同一份缓存；
 * TMDB 字段随上游响应传入时（相似推荐）直接用，不再重复请求影片详情。
 */
import { useMemo } from 'react'
import { usePreferences } from '../prefs'
import { filmDetailResource, type FilmDetail } from '../film-detail'
import { useCachedQuery } from '../use-cached-query'
import { tmdbToProfile } from './from-tmdb'
import { vodToProfile } from './from-vod'
import { vodFieldsResource } from './vod-lookup'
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
  /** 详情接口仍在请求中：先等它回填字段，避免同一部片再触发一次全网片名搜索。 */
  vodPending?: boolean
  /** 上游响应已带回的 TMDB 字段（相似推荐），可直接成档。 */
  tmdbSeed?: Partial<FilmDetail>
}

export function useFilmProfile({
  name,
  scene,
  vodFields,
  enabled = true,
  vodPending = false,
  tmdbSeed
}: Options): FilmProfileState {
  const source = usePreferences().filmProfileSources[scene]
  const seedVod = useMemo(() => vodToProfile(vodFields, name), [vodFields, name])
  const needLookup = enabled && source === 'vod' && !seedVod && !vodPending
  const vodQuery = useCachedQuery(vodFieldsResource, name, needLookup)
  const lookedVod = useMemo(
    () => (vodQuery.data ? vodToProfile(vodQuery.data, name) : null),
    [vodQuery.data, name]
  )
  const vod = seedVod ?? lookedVod

  const seedTmdb = useMemo(() => (tmdbSeed ? tmdbToProfile(tmdbSeed, name) : null), [tmdbSeed, name])
  const tmdbEnabled =
    enabled && !seedTmdb && (source === 'tmdb' || (!vodPending && !vod && !vodQuery.loading))
  const { data: tmdbFilm, loading: tmdbLoading, error: tmdbError } = useCachedQuery(
    filmDetailResource,
    name,
    tmdbEnabled
  )
  const tmdb = useMemo(
    () => (tmdbFilm ? tmdbToProfile(tmdbFilm, name) : seedTmdb),
    [tmdbFilm, seedTmdb, name]
  )

  if (!enabled) return EMPTY

  // 采集站详情还在路上：先等它把原生字段带回来，期间既不补查也不提前降级 TMDB。
  if (vodPending && source === 'vod' && !vod) {
    return { profile: null, tmdbFilm: null, loading: true, error: '' }
  }

  if (source === 'vod') {
    if (vod) return { profile: vod, tmdbFilm, loading: false, error: '' }
    if (vodQuery.loading) return { profile: null, tmdbFilm: null, loading: true, error: '' }
    // 采集站查不到时，自动用 TMDB 兜底。
    if (tmdb) return { profile: tmdb, tmdbFilm, loading: false, error: '' }
    return { profile: null, tmdbFilm: null, loading: tmdbLoading, error: tmdbError }
  }

  if (tmdb) return { profile: tmdb, tmdbFilm, loading: false, error: '' }
  if (tmdbLoading) return { profile: null, tmdbFilm: null, loading: true, error: '' }
  // TMDB 查不到时回退采集站，避免档案空缺。
  if (vod) return { profile: vod, tmdbFilm, loading: false, error: '' }
  if (vodQuery.loading) return { profile: null, tmdbFilm: null, loading: true, error: '' }
  return { profile: null, tmdbFilm: null, loading: false, error: tmdbError }
}
