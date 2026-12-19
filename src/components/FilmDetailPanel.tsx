'use client'

import { memo, useEffect, useState } from 'react'
import { usePreferences } from '../lib/prefs'
import { useFilmProfile } from '../lib/film-profile/use-film-profile'
import type { VodFields } from '../lib/film-profile/types'
import { useVodPosters } from '../lib/use-poster-lookup'
import { resolvePosterSources, resolveZoomPoster } from '../lib/image-loading/resolve'
import { ProgressiveImage } from './media/ProgressiveImage'
import { ZoomButton } from './media/ZoomButton'
import { ImageLightbox } from './media/ImageLightbox'
import { FilmProfileCard } from './film-profile/FilmProfileCard'
import s from './FilmDetailPanel.module.css'

interface Props {
  name: string
  open: boolean
  /** 当前影片随搜索结果带来的采集站原生字段。 */
  vodFields?: VodFields
}

function FilmDetailPanelBase({ name, open, vodFields }: Props) {
  const { posterImageSources, posterLoadModes, posterImageSizes } = usePreferences()
  const source = posterImageSources.detail
  const mode = posterLoadModes.detail
  const size = posterImageSizes.detail
  const useVod = source === 'vod'

  const { profile, tmdbFilm, loading, error } = useFilmProfile({
    name,
    scene: 'detail',
    vodFields,
    enabled: open,
    requireTmdb: !useVod
  })

  const vod = useVodPosters([name], open && useVod)
  const vodPoster = vod[name]
  const tmdbPoster = tmdbFilm?.poster ?? null
  const { src, placeholder, pending } = resolvePosterSources({
    source,
    mode,
    size,
    tmdbPoster,
    vodPoster
  })
  const zoomSrc = resolveZoomPoster(tmdbPoster, useVod ? vodPoster : null, size)
  const [zoomed, setZoomed] = useState(false)

  useEffect(() => {
    setZoomed(false)
  }, [name, open])

  return (
    <>
      <div className={`${s.panel} ${open ? s.open : ''}`} aria-hidden={!open}>
        <div className={s.clip}>
          <div className={s.inner}>
            {loading && (
              <div className={s.card} aria-busy="true">
                <span className="sr-only" role="status">正在查询影片档案…</span>
                <div className={s.head} aria-hidden="true">
                  <span className={`${s.poster} ${s.skeleton}`} />
                  <div className={s.headText}>
                    <span className={`${s.skeleton} ${s.skTitle}`} />
                    <span className={`${s.skeleton} ${s.skSub}`} />
                    <div className={s.skMeta}>
                      <span className={`${s.skeleton} ${s.skPill}`} />
                      <span className={`${s.skeleton} ${s.skPill}`} />
                      <span className={`${s.skeleton} ${s.skPill}`} />
                    </div>
                  </div>
                </div>
                <div className={s.tags} aria-hidden="true">
                  <span className={`${s.skeleton} ${s.skTag}`} />
                  <span className={`${s.skeleton} ${s.skTag}`} />
                  <span className={`${s.skeleton} ${s.skTag}`} />
                </div>
                <div className={s.rows} aria-hidden="true">
                  <span className={`${s.skeleton} ${s.skLine}`} />
                  <span className={`${s.skeleton} ${s.skLine}`} />
                  <span className={`${s.skeleton} ${s.skLine}`} />
                </div>
              </div>
            )}
            {!loading && error && <div className={s.state}>{error}</div>}
            {!loading && !error && profile && (
              <FilmProfileCard
                profile={profile}
                footerNote={useVod ? ' · 海报来自采集站' : ''}
                poster={
                  pending ? (
                    <span />
                  ) : src || placeholder ? (
                    <>
                      <ProgressiveImage src={src} placeholder={placeholder} mode={mode} alt="" />
                      {zoomSrc && <ZoomButton onClick={() => setZoomed(true)} />}
                    </>
                  ) : undefined
                }
              />
            )}
          </div>
        </div>
      </div>
      <ImageLightbox
        open={zoomed}
        src={zoomSrc}
        alt={profile?.title ?? name}
        onClose={() => setZoomed(false)}
      />
    </>
  )
}

export const FilmDetailPanel = memo(FilmDetailPanelBase)
