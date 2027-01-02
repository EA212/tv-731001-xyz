'use client'

/**
 * 机佬影展 · 策展组栏目（Layer 3 场景）：
 * C1 人物特稿（今日主创 + 片单） / C2 系列片补完计划（collection 时间线） / C3 冷门佳片抢救室（每日母题，读库快照）。
 */
import { RESOURCES } from '../../lib/cache/registry'
import { EXPO_KEYS, formatClock, formatCount, issueLabel, type ExpoGemItem } from '../../lib/expo'
import { useResource } from '../../lib/use-resource'
import { setCardLayout, useCardLayout, useCardSettings, usePreferences } from '../../lib/prefs'
import type { CardSceneSettings } from '../../lib/card-elements'
import { nextCardLayout, type CardLayout } from '../../lib/card-layout'
import { useScenePoster } from '../../lib/image-loading/use-scene-poster'
import { FALLBACK } from '../../lib/poster'
import { Poster } from '../Poster'
import { ProgressiveImage } from '../media/ProgressiveImage'
import { FilmCard } from '../film-card/FilmCard'
import { CardLayoutToggle } from '../ui/CardLayoutToggle'
import { cloudWatchContext, type FilmZoomTarget } from '../film-profile/FilmZoomDialog'
import s from './expo.module.css'
import {
  Block,
  ExpoPoster,
  Note,
  PanelSkeleton,
  Pill,
  StateBox,
  type ColumnProps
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

/** 放大镜里冷门佳片专属信息块：母题 + TMDb 评分 + 评分人数；只随 FilmZoomTarget.extra 传入，不影响其它场景的放大镜 */
function GemsZoomNote({ theme, blurb, score, votes }: { theme: string; blurb: string; score: number; votes: number }) {
  return (
    <div className={s.gemsZoomNote}>
      <span className={s.gemsZoomTheme}>本期母题 · {theme}</span>
      {blurb ? <p className={s.gemsZoomBlurb}>{blurb}</p> : null}
      <div className={s.gemsZoomStats}>
        <span className={s.gemsZoomScore}>TMDb 评分 {score.toFixed(1)}</span>
        <span>仅 {formatCount(votes)} 人评分</span>
      </div>
    </div>
  )
}

/** 单张冷门佳片卡：继承共用 FilmCard 框架 + 海报下方「评分人数」专属条；海报遵循「冷门佳片」场景图源设置 */
function GemCard({
  item,
  themeLabel,
  themeBlurb,
  layout,
  settings,
  onOpenFilm,
  onZoom
}: {
  item: ExpoGemItem
  themeLabel: string
  themeBlurb: string
  layout: CardLayout
  settings: CardSceneSettings
  onOpenFilm: (name: string) => void
  onZoom?: (target: FilmZoomTarget) => void
}) {
  const preferences = usePreferences()
  const poster = useScenePoster(item.title, 'gems', { tmdbSeed: item.poster || null })
  const sourceLabel = preferences.filmProfileSources.gems === 'vod' ? '采集站' : 'TMDB'
  const cardLayout = layout === 'list' ? 'landscape' : 'portrait'

  if (poster.pending) {
    return <FilmCard variant="gems" layout={cardLayout} title="" loading />
  }

  const zoomSrc = poster.zoomSrc || item.poster || ''
  const target: FilmZoomTarget = {
    src: zoomSrc,
    alt: item.title,
    name: item.title,
    scene: 'gems',
    tmdbSeed: {
      title: item.title,
      year: item.year,
      voteAverage: item.score,
      voteCount: item.votes,
      overview: item.overview,
      poster: item.poster || null
    },
    context: cloudWatchContext(item.title, item.poster),
    extra: <GemsZoomNote theme={themeLabel} blurb={themeBlurb} score={item.score} votes={item.votes} />
  }

  return (
    <FilmCard
      variant="gems"
      layout={cardLayout}
      settings={settings}
      detail={{ overview: item.overview, source: sourceLabel }}
      favoriteContext={cloudWatchContext(item.title, item.poster)}
      poster={
        <ProgressiveImage
          src={poster.src}
          placeholder={poster.placeholder}
          mode={poster.mode}
          alt={item.title}
          referrerPolicy="no-referrer"
          fallback={<Poster src={FALLBACK} alt={item.title} />}
        />
      }
      title={item.title}
      score={item.score}
      year={item.year}
      posterNote={item.votes > 0 ? `仅 ${formatCount(item.votes)} 人评分` : undefined}
      zoomSrc={zoomSrc || undefined}
      onSelect={() => onOpenFilm(item.title)}
      onZoom={onZoom ? () => onZoom(target) : undefined}
    />
  )
}

export function GemsColumn({ onOpenFilm, onZoom }: ColumnProps) {
  const res = useResource(RESOURCES.expoGems, EXPO_KEYS.gems)
  const data = res.data
  const settings = useCardSettings('gems')
  const layout = useCardLayout('gems')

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

      <Block
        title="今日抢救名单"
        action={
          <CardLayoutToggle
            layout={layout}
            onToggle={() => setCardLayout('gems', nextCardLayout(layout))}
            className={s.layoutToggle}
          />
        }
      >
        <div className={s.gemsGrid} data-layout={layout}>
          {data.items.map(item => (
            <GemCard
              key={item.id}
              item={item}
              themeLabel={data.theme.label}
              themeBlurb={data.theme.blurb}
              layout={layout}
              settings={settings}
              onOpenFilm={onOpenFilm}
              onZoom={onZoom}
            />
          ))}
        </div>
      </Block>
    </div>
  )
}
