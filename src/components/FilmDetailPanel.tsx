'use client'

import { memo } from 'react'
import { usePreferences } from '../lib/prefs'
import { useFilmDetail } from '../lib/use-film-detail'
import { useVodPosters } from '../lib/use-vod-posters'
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
  const source = usePreferences().detailImageSource
  const vod = useVodPosters([name], open && source === 'vod')
  // 图传优先，取不到则回退 TMDB 图，避免空图。
  const poster = source === 'vod' ? (vod[name] ?? film?.poster ?? null) : (film?.poster ?? null)

  return (
    <div className={`${s.panel} ${open ? s.open : ''}`} aria-hidden={!open}>
      <div className={s.clip}>
        <div className={s.inner}>
          {loading && (
            <div className={s.state}>
              <span className={s.dots}><i /><i /><i /></span> 正在查询影片档案…
            </div>
          )}
          {!loading && error && <div className={s.state}>{error}</div>}
          {!loading && !error && film && (
            <div className={s.card}>
              <div className={s.head}>
                {poster && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className={s.poster} src={poster} alt="" loading="lazy" />
                )}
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
