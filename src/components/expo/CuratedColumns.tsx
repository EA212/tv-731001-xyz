'use client'

/**
 * 机佬影展 · 策展组栏目（Layer 3 场景）：
 * C1 人物特稿（今日主创 + 片单） / C2 系列片补完计划（collection 时间线） / C3 冷门佳片抢救室（每日母题，读库快照）。
 */
import { useState } from 'react'
import { RESOURCES } from '../../lib/cache/registry'
import { EXPO_KEYS, formatClock, formatCount, issueLabel, type ExpoGemItem } from '../../lib/expo'
import { useResource } from '../../lib/use-resource'
import { useCardLayout, useCardSettings } from '../../lib/prefs'
import { Poster } from '../Poster'
import { FilmCard } from '../film-card/FilmCard'
import { cloudWatchContext, type FilmZoomTarget } from '../media/FilmZoomLightbox'
import s from './expo.module.css'
import {
  Block,
  DetailSheet,
  ExpoPoster,
  Note,
  PanelSkeleton,
  Pill,
  StateBox,
  type ColumnProps,
  type DetailSheetData
} from './primitives'

/* ---------------------------------------------------------------- C1 人物特稿 */

export function ProfileColumn({ onOpenFilm }: ColumnProps) {
  const res = useResource(RESOURCES.expoProfile, EXPO_KEYS.profile)
  const data = res.data

  if (!data) {
    return res.error ? (
      <StateBox
        title="人物特稿暂时拿不到"
        text={res.error}
        onRetry={() => void RESOURCES.expoProfile.refresh(EXPO_KEYS.profile)}
      />
    ) : (
      <PanelSkeleton rows={5} />
    )
  }

  const { person, source, best, underrated, hidden, stats } = data

  return (
    <div>
      <div className={s.profileHero}>
        {person.profile ? (
          <Poster src={person.profile} alt={person.name} className={s.avatar} referrerPolicy="no-referrer" />
        ) : (
          <span className={`${s.avatar} ${s.avatarSpan}`} aria-hidden>
            {person.name.slice(0, 1)}
          </span>
        )}
        <div className={s.profileInfo}>
          <span className={s.profileName}>
            {person.name}
            <Pill tone="accent">{person.role}</Pill>
          </span>
          <span className={s.profileRole}>
            {[person.department, person.birthday, person.placeOfBirth].filter(Boolean).join(' · ')}
          </span>
          {person.biography ? <p className={s.profileBio}>{person.biography}</p> : null}
          <span className={s.profileStats}>
            <span>
              <strong>{stats.works}</strong>部作品
            </span>
            <span>
              <strong>{stats.avgScore || '—'}</strong>作品均分
            </span>
          </span>
        </div>
      </div>

      <p className={s.sourceLine}>
        <Pill tone="accent">本期由</Pill>
        今日风向里的《{source.title}》{source.year ? `（${source.year}）` : ''}带出 · 点片名可去站内找线路
      </p>

      <Block title="必看 5 部" sub="贝叶斯加权 · 代表作优先">
        <div className={s.rail}>
          {best.map(work => (
            <button
              key={work.id}
              type="button"
              className={s.cardBtn}
              onClick={() => onOpenFilm(work.title)}
            >
              <ExpoPoster src={work.poster} alt={work.title} size="md" />
              <span className={s.cardTitle}>{work.title}</span>
              <span className={s.cardMeta}>
                {work.score > 0 ? <span className={s.score}>{work.score.toFixed(1)}</span> : null}
                {work.year ? <span>{work.year}</span> : null}
              </span>
            </button>
          ))}
        </div>
      </Block>

      {underrated.length ? (
        <Block title="被低估的 3 部" sub="评分不低 · 打分的人不多">
          <div className={s.rowList}>
            {underrated.map(work => (
              <button
                key={work.id}
                type="button"
                className={s.row}
                onClick={() => onOpenFilm(work.title)}
              >
                <ExpoPoster src={work.poster} alt={work.title} size="xs" />
                <span className={s.rowBody}>
                  <span className={s.rowTitle}>{work.title}</span>
                  <span className={s.rowSub}>
                    {work.year ? <span>{work.year}</span> : null}
                    <span>仅 {formatCount(work.votes)} 人评分</span>
                  </span>
                </span>
                <span className={s.rowEnd}>
                  <span className={s.score}>{work.score.toFixed(1)}</span>
                </span>
              </button>
            ))}
          </div>
        </Block>
      ) : null}

      {hidden ? (
        <Block title="再挖一部冷门">
          <button type="button" className={s.hiddenCard} onClick={() => onOpenFilm(hidden.title)}>
            <ExpoPoster src={hidden.poster} alt={hidden.title} size="sm" />
            <span className={s.rowBody}>
              <span className={s.rowTitle}>{hidden.title}</span>
              <span className={s.rowSub}>
                {hidden.year ? <span>{hidden.year}</span> : null}
                <span>
                  只有 {formatCount(hidden.votes)} 人打分，但拿了 {hidden.score.toFixed(1)} 分
                </span>
              </span>
            </span>
            <Pill tone="accent">冷门推荐</Pill>
          </button>
        </Block>
      ) : null}

      <Note>
        人物与作品来自 TMDb 档案（combined_credits）· 每日随今日风向轮换人物 · 排序为贝叶斯加权，避免小样本高分挤掉代表作。
      </Note>
    </div>
  )
}

/* ---------------------------------------------------------------- C2 系列片补完计划 */

export function CollectionColumn({ onOpenFilm }: ColumnProps) {
  const res = useResource(RESOURCES.expoCollection, EXPO_KEYS.collection)
  const data = res.data

  if (!data) {
    return res.error ? (
      <StateBox
        title="系列片暂时拿不到"
        text={res.error}
        onRetry={() => void RESOURCES.expoCollection.refresh(EXPO_KEYS.collection)}
      />
    ) : (
      <PanelSkeleton rows={6} />
    )
  }

  const { collection, source } = data
  const { parts, stats } = collection

  return (
    <div>
      <div className={s.gemsHero}>
        <span className={s.gemTheme}>系列补完 · {issueLabel(data.generatedAt.slice(0, 10))} 刊</span>
        <span className={s.rateTitle}>{collection.name}</span>
        {collection.overview ? <p className={s.gemBlurb}>{collection.overview}</p> : null}
        <div className={s.collStats}>
          <Pill tone="accent">共 {stats.count} 部</Pill>
          {stats.span ? <Pill>{stats.span}</Pill> : null}
          {stats.avgScore > 0 ? <Pill tone="green">均分 {stats.avgScore}</Pill> : null}
          {source ? <Pill>今日由《{source.title}》带出</Pill> : null}
        </div>
      </div>

      <Block title="按上映顺序补完" sub="点条目可去站内找线路">
        <div className={s.timeline}>
          {parts.map(part => {
            const isBest = stats.bestId === part.id
            const isWeakest = stats.weakestId === part.id
            return (
              <button
                key={part.id}
                type="button"
                className={s.tlItem}
                onClick={() => onOpenFilm(part.title)}
              >
                <span className={s.tlYear}>{part.year || '—'}</span>
                <ExpoPoster src={part.poster} alt={part.title} size="xs" />
                <span className={s.tlBody}>
                  <span className={s.tlTitleLine}>
                    <span className={s.tlTitle}>{part.title}</span>
                    {isBest ? <Pill tone="green">口碑最佳</Pill> : null}
                    {isWeakest ? <Pill tone="accent">系列垫底</Pill> : null}
                  </span>
                  <span className={s.rowSub}>
                    {part.votes > 0 ? <span>{formatCount(part.votes)} 人评分</span> : <span>暂无评分</span>}
                    {part.overview ? <span>{part.overview}</span> : null}
                  </span>
                </span>
                <span className={s.rowEnd}>
                  {part.score > 0 ? <span className={s.score}>{part.score.toFixed(1)}</span> : null}
                </span>
              </button>
            )
          })}
        </div>
      </Block>

      <Note>
        系列归属与条目来自 TMDb Collection（/collection/&#123;id&#125;）· 按公映日期排序 · 「口碑最佳 / 垫底」只在票数 ≥ 30 的条目里评选。
      </Note>
    </div>
  )
}

/* ---------------------------------------------------------------- C3 冷门佳片抢救室 */

export function GemsColumn({ onOpenFilm, onZoom }: ColumnProps) {
  const res = useResource(RESOURCES.expoGems, EXPO_KEYS.gems)
  const data = res.data
  const settings = useCardSettings('gems')
  const layout = useCardLayout('gems')
  const [sheet, setSheet] = useState<DetailSheetData | null>(null)

  const zoomOf = (item: ExpoGemItem): FilmZoomTarget => ({
    src: item.poster,
    alt: item.title,
    name: item.title,
    scene: 'search',
    tmdbSeed: {
      title: item.title,
      year: item.year,
      voteAverage: item.score,
      voteCount: item.votes,
      overview: item.overview,
      poster: item.poster || null
    },
    context: cloudWatchContext(item.title, item.poster)
  })

  const openDetail = (item: ExpoGemItem) => {
    setSheet({
      title: item.title,
      subtitle: [item.year, `仅 ${formatCount(item.votes)} 人评分`].filter(Boolean).join(' · '),
      poster: item.poster,
      score: item.score,
      scoreLabel: 'TMDb 评分',
      meta: [data?.theme.label ?? '', '冷门佳片抢救室'].filter(Boolean),
      overview: item.overview || '简介暂缺，点下方按钮去站内搜索线路。',
      actionLabel: `去站内找《${item.title}》`,
      onAction: () => {
        setSheet(null)
        onOpenFilm(item.title)
      }
    })
  }

  if (!data) {
    return res.error ? (
      <StateBox
        title="片单暂时拿不到"
        text={res.error}
        onRetry={() => void RESOURCES.expoGems.refresh(EXPO_KEYS.gems)}
      />
    ) : (
      <PanelSkeleton rows={5} />
    )
  }

  return (
    <div>
      <div className={s.gemsHero}>
        <span className={s.gemTheme}>本期母题 · {data.theme.label}</span>
        <p className={s.gemBlurb}>{data.theme.blurb}</p>
        <span className={s.blockSub}>
          {data.date} 入库 · 筛出 {data.items.length} 部 · 快照 {formatClock(data.generatedAt)}
        </span>
      </div>

      <Block title="今日抢救名单">
        <div className={s.gemsGrid} data-layout={layout}>
          {data.items.map(item => (
            <FilmCard
              key={item.id}
              variant="gems"
              layout={layout === 'list' ? 'landscape' : 'portrait'}
              settings={settings}
              detail={{ overview: item.overview, source: 'TMDB' }}
              favoriteContext={cloudWatchContext(item.title, item.poster)}
              poster={<Poster src={item.poster} alt={item.title} referrerPolicy="no-referrer" />}
              title={item.title}
              score={item.score}
              year={item.year}
              remarks={item.votes > 0 ? `仅 ${formatCount(item.votes)} 人评分` : undefined}
              zoomSrc={item.poster || undefined}
              onSelect={() => openDetail(item)}
              onZoom={onZoom ? () => onZoom(zoomOf(item)) : undefined}
            />
          ))}
        </div>
      </Block>

      <DetailSheet data={sheet} onClose={() => setSheet(null)} />
    </div>
  )
}
