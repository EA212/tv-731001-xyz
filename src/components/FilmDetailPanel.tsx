'use client'

import { memo, useEffect, useState } from 'react'
import { usePreferences } from '../lib/prefs'
import { useFilmProfile } from '../lib/film-profile/use-film-profile'
import { hasVodProfile } from '../lib/film-profile/from-vod'
import type { VodFields } from '../lib/film-profile/types'
import { useScenePoster } from '../lib/image-loading/use-scene-poster'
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
  /** 搜索/历史/分享入口已持有的采集站封面：图源一致时直接复用。 */
  vodPoster?: string | null
  /** 详情接口仍在请求中：先等它的字段回填，暂不发起按片名补查。 */
  vodPending?: boolean
}

function FilmDetailPanelBase({ name, open, vodFields, vodPoster, vodPending }: Props) {
  const preferences = usePreferences()
  const willLoadTmdbProfile =
    preferences.filmProfileSources.detail === 'tmdb' || !hasVodProfile(vodFields)

  const { profile, tmdbFilm, loading, error } = useFilmProfile({
    name,
    scene: 'detail',
    vodFields,
    vodPending,
    enabled: open
  })

  const { src, placeholder, pending, zoomSrc, mode, source } = useScenePoster(name, 'detail', {
    enabled: open,
    vodSeed: vodPoster,
    tmdbSeed: tmdbFilm ? tmdbFilm.poster : undefined,
    deferTmdbLoad: willLoadTmdbProfile && loading
  })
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
                footerNote={source === 'vod' ? ' · 海报来自采集站' : ''}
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
