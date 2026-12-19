'use client'

import { useEffect } from 'react'
import { usePreferences } from '../prefs'
import { isBadPic } from '../poster'
import { seedPoster, type PosterValue } from '../posters/store'
import { usePosterSource } from '../posters/hooks'
import { resolvePosterSources, resolveZoomPoster } from './resolve'
import type { ImageScene } from './scenes'
import type { ImageLoadMode } from './types'

export interface ScenePosterOptions {
  enabled?: boolean
  /** 已知采集站封面（如搜索结果 group.pic）。 */
  vodSeed?: string | null
  /** 已知 TMDB 封面（如影片档案接口返回值）；null 表示确认无图。 */
  tmdbSeed?: PosterValue
  /** 暂缓 TMDB 查询（影片档案正在返回同源海报时避免重复请求）。 */
  deferTmdbLoad?: boolean
}

export interface ScenePosterResult {
  src: string | null
  placeholder: string | null
  pending: boolean
  zoomSrc: string | null
  mode: ImageLoadMode
  /** 当前生效的图源。 */
  source: 'vod' | 'tmdb'
}

/**
 * 单张海报的场景化解析：读取该场景的图源/加载方式/尺寸偏好，
 * 从海报仓库复用已有结果，仅对缺失图源发起补查。
 */
export function useScenePoster(
  name: string,
  scene: ImageScene,
  { enabled = true, vodSeed, tmdbSeed, deferTmdbLoad = false }: ScenePosterOptions = {}
): ScenePosterResult {
  const prefs = usePreferences()
  const source = prefs.posterImageSources[scene]
  const mode = prefs.posterLoadModes[scene]
  const size = prefs.posterImageSizes[scene]

  const vodSource = source === 'vod'
  const seedVod = vodSeed && !isBadPic(vodSeed) ? vodSeed : undefined
  const tmdbSeedKnown = tmdbSeed !== undefined

  const tmdbLoadEnabled =
    enabled &&
    !tmdbSeedKnown &&
    (!vodSource || mode === 'progressive') &&
    !deferTmdbLoad
  const storedTmdb = usePosterSource(name, 'tmdb', tmdbLoadEnabled)
  const tmdbPoster = storedTmdb || tmdbSeed || null
  const tmdbResolvedAbsent =
    tmdbPoster === null && (storedTmdb !== undefined || tmdbSeedKnown)

  const vodLoadEnabled =
    enabled &&
    !seedVod &&
    (vodSource || tmdbResolvedAbsent)
  const storedVod = usePosterSource(name, 'vod', vodLoadEnabled)

  useEffect(() => {
    if (seedVod) seedPoster(name, 'vod', seedVod)
  }, [name, seedVod])

  useEffect(() => {
    if (tmdbSeedKnown) seedPoster(name, 'tmdb', tmdbSeed)
  }, [name, tmdbSeedKnown, tmdbSeed])

  const vodPoster = seedVod ?? storedVod
  const resolution = resolvePosterSources({
    source,
    mode,
    size,
    tmdbPoster,
    vodPoster
  })
  const zoomSrc = resolveZoomPoster(tmdbPoster, vodSource ? vodPoster ?? null : null, size)

  const tmdbPending =
    source === 'tmdb' &&
    !tmdbPoster &&
    storedTmdb === undefined &&
    !tmdbSeedKnown
  const pending =
    resolution.pending ||
    (tmdbPending && !resolution.src && !resolution.placeholder)

  return {
    src: resolution.src,
    placeholder: resolution.placeholder,
    pending,
    zoomSrc,
    mode,
    source
  }
}
