'use client'

import type { ReactNode } from 'react'
import type { FilmProfile } from '../../lib/film-profile/types'
import {
  ProfileSheet,
  type ProfileSheetMeta,
  type ProfileSheetRow,
  type ProfileSheetTag
} from '../ui/ProfileSheet'
import s from './FilmProfileCard.module.css'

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

const SOURCE_LABEL = { vod: '采集站', tmdb: 'TMDB' } as const

const Row = ({ label, values }: { label: string; values: string[] }) =>
  values.length > 0 ? (
    <div className={s.row}>
      <span className={s.rowLabel}>{label}</span>
      <span className={s.rowValue}>{values.join(' · ')}</span>
    </div>
  ) : null

/** 横屏/面板与放大层共用的信息行：只收非空字段。 */
function sheetRows(profile: FilmProfile): ProfileSheetRow[] {
  const rows: ProfileSheetRow[] = []
  const add = (label: string, values: string[]) => {
    if (values.length > 0) rows.push({ label, value: values.join(' · ') })
  }
  add('导演', profile.director)
  add('主演', profile.cast)
  add('语言', profile.languages)
  add('摄影', profile.cinematography)
  add('配乐', profile.music)
  if (profile.collection) add('系列', [profile.collection])
  if (profile.companies.length > 0) add('出品', profile.companies.slice(0, 4))
  return rows
}

interface Props {
  profile: FilmProfile
  /** 海报节点（详情面板传入带放大按钮的海报；放大层无需重复展示）。 */
  poster?: ReactNode
  variant?: 'panel' | 'sheet'
  footerNote?: string
  /** 标题行右侧操作（如收藏按钮），与标题并列。 */
  action?: ReactNode
}

/** 影片档案展示：只消费统一契约，不区分数据来自采集站还是 TMDB。 */
export function FilmProfileCard({ profile, poster, variant = 'panel', footerNote, action }: Props) {
  // 放大层（sheet）：透明白字详情，结构全部来自 Layer 2 ProfileSheet，与演员放大层共用同一份样式
  if (variant === 'sheet') {
    const meta: ProfileSheetMeta[] = []
    if (profile.year) meta.push({ text: profile.year })
    if (profile.runtime > 0) meta.push({ text: `${profile.runtime} 分钟` })
    if (profile.voteAverage > 0) meta.push({ text: `★ ${profile.voteAverage.toFixed(1)}`, tone: 'score' })
    if (profile.remarks) meta.push({ text: profile.remarks })
    const tags: ProfileSheetTag[] = [
      ...profile.genres.map(genre => ({ label: genre })),
      ...profile.countries.map(code => ({ label: country(code), tone: 'gold' as const }))
    ]
    return (
      <ProfileSheet
        title={profile.title}
        originalTitle={profile.originalTitle}
        poster={poster}
        action={action}
        tagline={profile.tagline || undefined}
        meta={meta}
        tags={tags}
        overview={profile.overview || undefined}
        rows={sheetRows(profile)}
        keywords={profile.keywords}
        source={SOURCE_LABEL[profile.source]}
        sourceNote={footerNote}
      />
    )
  }

  return (
    <div className={s.card}>
      <div className={s.head}>
        {poster != null && <span className={s.poster}>{poster}</span>}
        <div className={s.headText}>
          <div className={s.titleRow}>
            <h2 className={s.title}>{profile.title}</h2>
            {action != null && <span className={s.action}>{action}</span>}
          </div>
          {profile.originalTitle && profile.originalTitle !== profile.title && (
            <div className={s.original}>{profile.originalTitle}</div>
          )}
          {profile.tagline && <p className={s.tagline}>{profile.tagline}</p>}
          <div className={s.meta}>
            {profile.year && <span>{profile.year}</span>}
            {profile.runtime > 0 && <span>{profile.runtime} 分钟</span>}
            {profile.voteAverage > 0 && (
              <span className={s.score}>★ {profile.voteAverage.toFixed(1)}</span>
            )}
            {profile.remarks && <span>{profile.remarks}</span>}
          </div>
        </div>
      </div>

      <div className={s.tags}>
        {profile.genres.map(g => <span className={s.tag} key={g}>{g}</span>)}
        {profile.countries.map(c => (
          <span className={`${s.tag} ${s.tagCountry}`} key={c}>{country(c)}</span>
        ))}
      </div>

      {profile.overview && <p className={s.overview}>{profile.overview}</p>}

      <div className={s.rows}>
        <Row label="导演" values={profile.director} />
        <Row label="主演" values={profile.cast} />
        <Row label="语言" values={profile.languages} />
        <Row label="摄影" values={profile.cinematography} />
        <Row label="配乐" values={profile.music} />
        {profile.collection && <Row label="系列" values={[profile.collection]} />}
        {profile.companies.length > 0 && <Row label="出品" values={profile.companies.slice(0, 4)} />}
      </div>

      {profile.keywords.length > 0 && (
        <div className={s.keywords}>
          {profile.keywords.map(k => <span className={s.keyword} key={k}>{k}</span>)}
        </div>
      )}
      <div className={s.src}>数据来源 · {SOURCE_LABEL[profile.source]}{footerNote ?? ''}</div>
    </div>
  )
}
