'use client'

import { memo } from 'react'
import { usePreferences } from '../lib/prefs'
import { useFilmDetail } from '../lib/use-film-detail'
import { useVodPosters } from '../lib/use-poster-lookup'
import { ProgressiveImage } from './media/ProgressiveImage'
import s from './FilmDetailPanel.module.css'

const CN_COUNTRY: Record<string, string> = {
  China: '中国',
  'United States': '美国',
  'United Kingdom': '英国',
  Japan: '日本',
  France: '法国',
  Germany: '德国',
  'South Korea': '韩国',
  Canada: '加拿大',
  India: '印度'
}
const country = (value: string) => CN_COUNTRY[value] ?? value

const Row = ({ label, values }: { label: string; values: string[] }) =>
  values.length > 0 ? (
    <div className={s.row}>
      <span className={s.rowLabel}>{label}</span>
      <span className={s.rowValue}>{values.join(' · ')}</span>
    </div>
  ) : null

function FilmDetailPanelBase({ name, open }: { name: string; open: boolean }) {
  const { film, loading, error } = useFilmDetail(name, open)
  const { detailImageSource: source, posterLoadModes } = usePreferences()
  const mode = posterLoadModes.detail
  const useVod = source === 'vod'
  const vod = useVodPosters([name], open && useVod)
  const vodPoster = vod[name]
  // 图床源：大图用图床地址，确认无图时回退 TMDB；小图占位为 TMDB w92。
  const bigPoster = useVod
    ? vodPoster ?? (vodPoster === null ? film?.poster ?? null : null)
    : film?.poster ?? null
  const smallPoster = useVod && mode === 'progressive' ? film?.poster ?? null : null
  const posterPending = useVod && mode === 'direct' && vodPoster === undefined

  return (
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
          {!loading && !error && film && (
            <div className={s.card}>
              <div className={s.head}>
                {posterPending ? (
                  <span className={`${s.poster} ${s.skeleton}`} aria-hidden="true" />
                ) : bigPoster || smallPoster ? (
                  <span className={s.poster} aria-hidden="true">
                    <ProgressiveImage
                      src={bigPoster}
                      placeholder={smallPoster}
                      mode={mode}
                      alt=""
                    />
                  </span>
                ) : null}
                <div className={s.headText}>
                  <h2 className={s.title}>{film.title}</h2>
                  {film.originalTitle && film.originalTitle !== film.title && (
                    <div className={s.original}>{film.originalTitle}</div>
                  )}
                  {film.tagline && <p className={s.tagline}>{film.tagline}</p>}
                  <div className={s.meta}>
                    {film.year && <span>{film.year}</span>}
                    {film.runtime > 0 && <span>{film.runtime} 分钟</span>}
                    {film.voteAverage > 0 && (
                      <span className={s.score}>★ {film.voteAverage.toFixed(1)}</span>
                    )}
                  </div>
                </div>
              </div>

              <div className={s.tags}>
                {film.genres.map(g => <span className={s.tag} key={g}>{g}</span>)}
                {film.countries.map(c => <span className={`${s.tag} ${s.tagCountry}`} key={c}>{country(c)}</span>)}
              </div>

              {film.overview && <p className={s.overview}>{film.overview}</p>}

              <div className={s.rows}>
                <Row label="导演" values={film.director} />
                <Row label="主演" values={film.cast} />
                <Row label="摄影" values={film.cinematography} />
                <Row label="配乐" values={film.music} />
                {film.collection && <Row label="系列" values={[film.collection]} />}
                {film.companies.length > 0 && <Row label="出品" values={film.companies.slice(0, 4)} />}
              </div>

              {film.keywords.length > 0 && (
                <div className={s.keywords}>
                  {film.keywords.map(k => <span className={s.keyword} key={k}>{k}</span>)}
                </div>
              )}
              <div className={s.src}>数据来源 · TMDB{source === 'vod' && ' · 海报来自采集站'}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export const FilmDetailPanel = memo(FilmDetailPanelBase)
