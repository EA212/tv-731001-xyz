'use client'

/**
 * 机佬影展 · 口碑/数据组栏目（Layer 3 场景）：
 * B1 四个世界四种分数（多站评分对照） / B2 可播热度周报（采集站线路与更新） / B3 IMDb 影史榜（本地离线数据）。
 */
import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { RESOURCES } from '../../lib/cache/registry'
import {
  EXPO_KEYS,
  formatClock,
  formatCount,
  type ExpoOnDemandItem,
  type ImdbBoardItem
} from '../../lib/expo'
import { useResource } from '../../lib/use-resource'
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

/* ---------------------------------------------------------------- B1 四个世界，四种分数 */

const RATE_CELLS = [
  { key: 'tmdb', name: 'TMDb' },
  { key: 'douban', name: '豆瓣' },
  { key: 'imdb', name: 'IMDb' },
  { key: 'rt', name: '烂番茄' },
  { key: 'mc', name: 'MC' }
] as const

export function RatingsColumn({ onOpenFilm }: ColumnProps) {
  const res = useResource(RESOURCES.expoRatings, EXPO_KEYS.ratings)
  const data = res.data

  if (!data) {
    return res.error ? (
      <StateBox
        title="口碑对照暂时拿不到"
        text={res.error}
        onRetry={() => void RESOURCES.expoRatings.refresh(EXPO_KEYS.ratings)}
      />
    ) : (
      <PanelSkeleton rows={5} />
    )
  }

  return (
    <div>
      <Block title="口碑落差榜" sub={`${data.items.length} 部 · 按分歧指数从高到低`}>
        <div className={s.rail}>
          {data.items.map(item => (
            <article key={item.id} className={s.rateCard}>
              <div className={s.rateTop}>
                <ExpoPoster src={item.poster} alt={item.title} size="md" />
                <div className={s.rateInfo}>
                  <span className={s.rateTitle}>{item.title}</span>
                  <span className={s.rateSub}>
                    {[item.year, item.genre, item.director ? `导演 ${item.director}` : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  <span className={s.rateVerdict}>
                    <span className={s.rateSpread}>
                      {item.spread.toFixed(1)}
                      <small>分歧指数</small>
                    </span>
                    <Pill
                      tone={
                        item.verdict === '口碑分裂'
                          ? 'accent'
                          : item.verdict === '多榜一致'
                            ? 'green'
                            : 'warn'
                      }
                    >
                      {item.verdict}
                    </Pill>
                  </span>
                </div>
              </div>

              <div className={s.rateGrid}>
                {RATE_CELLS.map(cell => {
                  const value = item.scores[cell.key]
                  const has = typeof value === 'number' && value > 0
                  return (
                    <div key={cell.key} className={s.rateCell}>
                      <span className={s.rateCellName}>{cell.name}</span>
                      <span className={s.rateCellVal} data-empty={!has || undefined}>
                        {has ? value.toFixed(1) : '—'}
                      </span>
                      <span className={s.rateBar}>
                        <span
                          className={s.rateBarFill}
                          style={{ width: has ? `${Math.min(100, Math.max(4, value * 10))}%` : '0%' }}
                        />
                      </span>
                    </div>
                  )
                })}
              </div>

              <div className={s.rateFoot}>
                {item.awards ? <span>奖项 · {item.awards}</span> : null}
                {item.boxOffice ? <span>北美票房 · {item.boxOffice}</span> : null}
                {item.overview ? <span>{item.overview}</span> : null}
                <button type="button" className={s.pill} onClick={() => onOpenFilm(item.title)}>
                  去站内找线路 →
                </button>
              </div>
            </article>
          ))}
        </div>
      </Block>
      <Note>
        {data.note} · 票数：TMDb {formatCount(data.items[0]?.scores.tmdbVotes ?? 0)} 量级 · 快照 {formatClock(data.snapshotAt)}
      </Note>
    </div>
  )
}

/* ---------------------------------------------------------------- B2 可播热度周报 */

type DemandMode = 'fresh' | 'wired' | 'heat'

function remarkTone(item: ExpoOnDemandItem): 'green' | 'warn' | 'plain' {
  if (item.remark.state === 'updating') return 'green'
  if (item.remark.state === 'quality') return 'warn'
  return 'plain'
}

export function OnDemandColumn({ onOpenFilm }: ColumnProps) {
  const res = useResource(RESOURCES.expoOnDemand, EXPO_KEYS.onDemand)
  const data = res.data
  const [mode, setMode] = useState<DemandMode>('fresh')

  if (!data) {
    return res.error ? (
      <StateBox
        title="片库线路暂时拿不到"
        text={res.error}
        onRetry={() => void RESOURCES.expoOnDemand.refresh(EXPO_KEYS.onDemand)}
      />
    ) : (
      <PanelSkeleton rows={6} />
    )
  }

  const maxHeat = Math.max(1, ...data.heatAll.map(item => item.heat))
  const titleOfMode = mode === 'fresh' ? '今日入库速递' : mode === 'wired' ? '线路最稳' : '长期高热'
  const subOfMode =
    mode === 'fresh' ? '跨站最新入库 · 按线路数标稳' : mode === 'wired' ? '同名合并后线路最多的片' : '采集站累计热度榜'

  return (
    <div>
      <div className={s.statRow}>
        <div className={s.statTile}>
          <span className={s.statNum}>
            {data.stats.total}
            <small>部</small>
          </span>
          <span className={s.statLabel}>本页新收录</span>
        </div>
        <div className={s.statTile}>
          <span className={s.statNum}>
            {data.stats.multi}
            <small>部</small>
          </span>
          <span className={s.statLabel}>多站同播（≥3 线路）</span>
        </div>
        <div className={s.statTile}>
          <span className={s.statNum}>
            {data.stats.avgSources}
            <small>条</small>
          </span>
          <span className={s.statLabel}>场均线路</span>
        </div>
      </div>

      <Block title={titleOfMode} sub={subOfMode}>
        <div className={s.segChips} role="tablist" aria-label="可播榜口径">
          {(
            [
              ['fresh', '今日入库'],
              ['wired', '线路最稳'],
              ['heat', '长期高热']
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mode === id}
              className={s.pill}
              data-active={mode === id || undefined}
              onClick={() => setMode(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {mode === 'fresh' ? (
          <div className={s.rowList}>
            {data.fresh.map(item => (
              <button
                key={item.name}
                type="button"
                className={s.row}
                onClick={() => onOpenFilm(item.name)}
              >
                <ExpoPoster src={item.poster} alt={item.name} size="xs" />
                <span className={s.rowBody}>
                  <span className={s.rowTitle}>{item.name}</span>
                  <span className={s.rowSub}>
                    {[item.year, item.area, item.genre].filter(Boolean).slice(0, 2).join(' · ')}
                    {item.remarks ? <Pill tone={remarkTone(item)}>{item.remarks}</Pill> : null}
                  </span>
                </span>
                <span className={s.rowEnd}>
                  {item.score > 0 ? <span className={s.score}>{item.score.toFixed(1)}</span> : null}
                  <Pill tone={item.sources >= 3 ? 'green' : 'plain'}>{item.sources} 线路</Pill>
                </span>
              </button>
            ))}
          </div>
        ) : null}

        {mode === 'wired' ? (
          <div className={s.rail}>
            {data.mostWired.map(item => (
              <button
                key={item.name}
                type="button"
                className={s.wireCard}
                onClick={() => onOpenFilm(item.name)}
              >
                <span className={s.wirePosterWrap}>
                  <ExpoPoster src={item.poster} alt={item.name} size="md" />
                  <span className={s.wireCount}>×{item.sources} 线路</span>
                </span>
                <span className={s.cardTitle}>{item.name}</span>
                <span className={s.cardMeta}>
                  {item.score > 0 ? <span className={s.score}>{item.score.toFixed(1)}</span> : null}
                  {item.year ? <span>{item.year}</span> : null}
                </span>
              </button>
            ))}
          </div>
        ) : null}

        {mode === 'heat' ? (
          <div className={s.rowList}>
            {data.heatAll.map(item => (
              <button
                key={`${item.rank}-${item.title}`}
                type="button"
                className={s.row}
                onClick={() => onOpenFilm(item.title)}
              >
                <span className={s.rankNo} data-top={item.rank <= 3 || undefined}>
                  {item.rank}
                </span>
                <ExpoPoster src={item.poster} alt={item.title} size="xs" />
                <span className={s.rowBody}>
                  <span className={s.rowTitle}>{item.title}</span>
                  <span className={s.rowSub}>
                    {item.year ? <span>{item.year}</span> : null}
                    <span className={s.heatBar} style={{ flex: 1, minWidth: 60 }}>
                      <span
                        className={s.heatFill}
                        style={{ width: `${Math.max(6, Math.round((item.heat / maxHeat) * 100))}%` }}
                      />
                    </span>
                  </span>
                </span>
                <span className={s.rowEnd}>
                  <Pill tone="warn">热度 {formatCount(item.heat)}</Pill>
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </Block>

      <Note>
        口径：片库接口实时跨站合并去重，同名合并后线路数越多越稳；「今日入库」为该页最新收录；热度为采集站原始累计值，站间量纲不同，仅作参考。
      </Note>
    </div>
  )
}

/* ---------------------------------------------------------------- B3 IMDb 影史榜 */

type ImdbMode = 'movies' | 'decades' | 'gems'

const imdbName = (item: ImdbBoardItem): string => item.zhTitle || item.title

function useImdbDetail(onOpenFilm: (name: string) => void) {
  const [sheet, setSheet] = useState<DetailSheetData | null>(null)
  const open = (item: ImdbBoardItem) => {
    const name = imdbName(item)
    setSheet({
      title: name,
      subtitle: [item.zhTitle ? item.title : '', String(item.year)].filter(Boolean).join(' · '),
      poster: item.poster || '',
      score: item.rating,
      scoreLabel: 'IMDb 评分',
      meta: [...item.genres, `${formatCount(item.votes)} 人评分`],
      overview: item.overview || '本地离线数据里还没有这部片的中文简介，点下方按钮可去站内搜索线路。',
      actionLabel: `去站内找《${name}》`,
      onAction: () => {
        setSheet(null)
        onOpenFilm(name)
      }
    })
  }
  return { sheet, open, close: () => setSheet(null) }
}

export function ImdbColumn({ onOpenFilm }: ColumnProps) {
  const res = useResource(RESOURCES.imdbTop, EXPO_KEYS.imdb)
  const data = res.data
  const [mode, setMode] = useState<ImdbMode>('movies')
  const [showAll, setShowAll] = useState(false)
  const detail = useImdbDetail(onOpenFilm)

  if (!data) {
    return res.error ? (
      <StateBox
        title="IMDb 影史榜暂时拿不到"
        text="静态数据还没生成或加载失败，可在本地执行 npm run build:imdb 重新生成。"
        onRetry={() => void RESOURCES.imdbTop.refresh(EXPO_KEYS.imdb)}
      />
    ) : (
      <PanelSkeleton rows={6} />
    )
  }

  const podium = data.movies.slice(0, 3)
  const restAll = data.movies.slice(3)
  const rest = showAll ? restAll : restAll.slice(0, 17)
  const withPoster = data.movies.filter(item => item.poster).length

  return (
    <div>
      <div className={s.segChips} role="tablist" aria-label="IMDb 榜单">
        {(
          [
            ['movies', '加权总榜'],
            ['decades', '年代之最'],
            ['gems', '冷门高分']
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={mode === id}
            className={s.pill}
            data-active={mode === id || undefined}
            onClick={() => setMode(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === 'movies' ? (
        <Block title="贝叶斯加权总榜 Top 100" sub={`票数 ≥ ${formatCount(data.method.m)} · 点条目看详情`}>
          <div className={s.podium}>
            {podium.map(item => (
              <button
                key={item.id ?? item.title}
                type="button"
                className={s.podiumCard}
                data-place={item.rank}
                onClick={() => detail.open(item)}
              >
                <span className={s.podiumPosterWrap}>
                  <ExpoPoster src={item.poster || ''} alt={imdbName(item)} />
                  <span className={s.podiumNum} aria-hidden>
                    {item.rank}
                  </span>
                </span>
                <span className={s.podiumTitle}>{imdbName(item)}</span>
                <span className={s.podiumMeta}>
                  <span>{item.year}</span>
                  <span className={s.imdbScore}>{item.rating.toFixed(1)}</span>
                </span>
              </button>
            ))}
          </div>

          <div className={s.rowList}>
            {rest.map(item => (
              <button
                key={item.id ?? item.title}
                type="button"
                className={s.row}
                onClick={() => detail.open(item)}
              >
                <span className={s.rankNo} data-top={(item.rank ?? 99) <= 10 || undefined}>
                  {item.rank}
                </span>
                <ExpoPoster src={item.poster || ''} alt={imdbName(item)} size="xs" />
                <span className={s.rowBody}>
                  <span className={s.rowTitle}>{imdbName(item)}</span>
                  <span className={s.rowSub}>
                    <span>{item.year}</span>
                    <span className={s.genreText}>{item.genres.join(' · ')}</span>
                  </span>
                </span>
                <span className={s.rowEnd}>
                  <span className={s.votesText}>{formatCount(item.votes)} 票</span>
                  <span className={s.imdbScore}>{item.rating.toFixed(1)}</span>
                </span>
              </button>
            ))}
          </div>

          {restAll.length > 17 ? (
            <button type="button" className={s.loadMore} onClick={() => setShowAll(v => !v)}>
              {showAll ? <ChevronUp className="w-4 h-4" aria-hidden /> : <ChevronDown className="w-4 h-4" aria-hidden />}
              {showAll ? '收起，只看前面' : `展开全部 ${data.movies.length} 部`}
            </button>
          ) : null}
        </Block>
      ) : null}

      {mode === 'decades' ? (
        <Block title="每个年代最高分的那部片" sub="票数 ≥ 5000 · 每十年取前 8">
          <div className={s.decadeGrid}>
            {data.decades.map(decade => (
              <div key={decade.decade} className={s.decadeCard}>
                <span className={s.decadeLabel}>{decade.decade}</span>
                {decade.items.slice(0, 6).map(item => (
                  <button
                    key={item.id ?? item.title}
                    type="button"
                    className={s.decadeItem}
                    onClick={() => detail.open(item)}
                  >
                    <span className={s.decadeItemName}>
                      {imdbName(item)} <span className={s.genreText}>({item.year})</span>
                    </span>
                    <span className={s.decadeItemScore}>{item.rating.toFixed(1)}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </Block>
      ) : null}

      {mode === 'gems' ? (
        <Block title="票数不多，但 8 分以上" sub="票数 3000–24999 · 均分 ≥ 8.0">
          <div className={s.rowList}>
            {data.gems.map(item => (
              <button
                key={item.id ?? item.title}
                type="button"
                className={s.row}
                onClick={() => detail.open(item)}
              >
                <ExpoPoster src={item.poster || ''} alt={imdbName(item)} size="xs" />
                <span className={s.rowBody}>
                  <span className={s.rowTitle}>{imdbName(item)}</span>
                  <span className={s.rowSub}>
                    <span>{item.year}</span>
                    <span className={s.genreText}>{item.genres.join(' · ')}</span>
                    <span>仅 {formatCount(item.votes)} 人评分</span>
                  </span>
                </span>
                <span className={s.rowEnd}>
                  <span className={s.imdbScore}>{item.rating.toFixed(1)}</span>
                </span>
              </button>
            ))}
          </div>
        </Block>
      ) : null}

      <Note>
        {data.source} · 本地离线快照 {data.generatedAt.slice(0, 10)}
        {data.enrichedAt ? ` · 海报/中文名/简介补全于 ${data.enrichedAt.slice(0, 10)}` : ''} · 公式 {data.method.formula}（m=
        {data.method.m}，C={data.method.c}）· 点条目看详情，海报与简介来自 TMDb（{withPoster}/{data.movies.length}）。
      </Note>

      <DetailSheet data={detail.sheet} onClose={detail.close} />
    </div>
  )
}
