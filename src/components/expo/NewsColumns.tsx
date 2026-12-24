'use client'

/**
 * 机佬影展 · 新闻组栏目（Layer 3 场景）：
 * A1 今日风向（多榜交叉） / A2 榜单雷达（名次变化） / A3 今晚播出（追剧值班表）。
 * 数据只从缓存层资源读取，加载/错误/空态统一走 primitives。
 */
import { useEffect, useState } from 'react'
import { RESOURCES } from '../../lib/cache/registry'
import { EXPO_KEYS, formatClock, issueLabel } from '../../lib/expo'
import { useResource } from '../../lib/use-resource'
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

/* ---------------------------------------------------------------- A1 今日风向 */

export function BriefColumn({ onOpenFilm }: ColumnProps) {
  const res = useResource(RESOURCES.expoBrief, EXPO_KEYS.brief)
  const data = res.data
  const [listId, setListId] = useState('')

  useEffect(() => {
    if (data?.lists.length && !data.lists.some(list => list.id === listId)) {
      setListId(data.lists[0].id)
    }
  }, [data, listId])

  if (!data) {
    return res.error ? (
      <StateBox
        title="今日风向暂时拿不到"
        text={res.error}
        onRetry={() => void RESOURCES.expoBrief.refresh(EXPO_KEYS.brief)}
      />
    ) : (
      <PanelSkeleton rows={6} />
    )
  }

  const active = data.lists.find(list => list.id === listId) ?? data.lists[0]
  const sources = data.lists.map(list => list.source).filter((v, i, all) => all.indexOf(v) === i)

  return (
    <div>
      <Block
        title="跨榜交叉焦点"
        sub={data.spotlight.length ? `${data.spotlight.length} 部同时登上多个榜` : '今天各榜各看各的'}
      >
        {data.spotlight.length ? (
          <div className={s.spotGrid}>
            {data.spotlight.map(item => (
              <button
                key={item.title}
                type="button"
                className={s.spotCard}
                onClick={() => onOpenFilm(item.title)}
              >
                <ExpoPoster src={item.poster} alt={item.title} size="sm" />
                <span className={s.spotBody}>
                  <span className={s.spotTitle}>
                    {item.title}
                    {item.year ? ` (${item.year})` : ''}
                  </span>
                  <span className={s.spotBadges}>
                    {item.entries.map(entry => (
                      <Pill
                        key={entry.listId}
                        tone={
                          entry.source === 'TMDb' ? 'accent' : entry.source === '豆瓣' ? 'green' : 'warn'
                        }
                      >
                        {entry.listLabel} #{entry.rank}
                      </Pill>
                    ))}
                  </span>
                  <span className={s.spotHits}>{item.hits} 个榜同时在榜</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className={s.blockSub}>
            今天的几个榜没有重叠，说明热度各说各话——往下看各榜明细。
          </p>
        )}
      </Block>

      <Block title="分榜速览" sub={`快照 ${formatClock(data.snapshotAt) || '—'} · ${issueLabel(data.date)} 刊`}>
        <div className={s.segChips} role="tablist" aria-label="来源榜">
          {data.lists.map(list => (
            <button
              key={list.id}
              type="button"
              role="tab"
              aria-selected={list.id === active.id}
              className={s.pill}
              data-active={list.id === active.id || undefined}
              onClick={() => setListId(list.id)}
            >
              {list.label}
            </button>
          ))}
        </div>
        <div className={s.rowList}>
          {active.items.map(item => (
            <button
              key={`${active.id}-${item.rank}-${item.title}`}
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
                  {item.mediaType === 'tv' ? <span>剧集</span> : item.mediaType === 'movie' ? <span>电影</span> : null}
                  <span>{active.source}</span>
                </span>
              </span>
              <span className={s.rowEnd}>
                {item.score > 0 ? (
                  <span className={s.score}>{item.score.toFixed(1)}</span>
                ) : item.heat > 0 ? (
                  <Pill tone="warn">热度 {item.heat}</Pill>
                ) : null}
              </span>
            </button>
          ))}
        </div>
      </Block>

      <Note>
        来源：{sources.join(' / ')} · 每日 04:00 自动采集快照 · 点片名可去站内找线路
      </Note>
    </div>
  )
}

/* ---------------------------------------------------------------- A2 榜单雷达 */

function Spark({ values }: { values: (number | null)[] }) {
  const width = 64
  const height = 22
  const pad = 3
  const present = values.filter((v): v is number => typeof v === 'number')
  if (present.length < 2) {
    return (
      <svg className={s.spark} width={width} height={height} aria-hidden>
        <line x1={pad} y1={height / 2} x2={width - pad} y2={height / 2} stroke="currentColor" strokeOpacity="0.25" />
      </svg>
    )
  }
  const min = Math.min(...present)
  const max = Math.max(...present)
  const span = Math.max(1, max - min)
  const x = (i: number) => pad + (i / Math.max(1, values.length - 1)) * (width - pad * 2)
  const y = (rank: number) => pad + ((rank - min) / span) * (height - pad * 2)

  // 断榜的地方断开折线，各段单独成 path
  const segments: string[] = []
  let current: string[] = []
  values.forEach((value, i) => {
    if (typeof value === 'number') {
      current.push(`${current.length ? 'L' : 'M'}${x(i).toFixed(1)} ${y(value).toFixed(1)}`)
    } else if (current.length) {
      segments.push(current.join(' '))
      current = []
    }
  })
  if (current.length) segments.push(current.join(' '))

  let lastIndex = -1
  let lastValue: number | null = null
  values.forEach((v, i) => {
    if (typeof v === 'number') {
      lastIndex = i
      lastValue = v
    }
  })

  return (
    <svg className={s.spark} width={width} height={height} aria-hidden>
      {segments.map((d, i) => (
        <path key={i} className={s.sparkLine} d={d} />
      ))}
      {lastIndex >= 0 && lastValue !== null ? (
        <circle className={s.sparkDot} cx={x(lastIndex)} cy={y(lastValue)} r={2} />
      ) : null}
    </svg>
  )
}

function DeltaTag({ item }: { item: { delta: number | null; isNew: boolean } }) {
  if (item.isNew) return <span className={s.delta} data-dir="new">NEW</span>
  if (item.delta === null) return <span className={s.delta} data-dir="flat">—</span>
  if (item.delta > 0) return <span className={s.delta} data-dir="up">▲ {item.delta}</span>
  if (item.delta < 0) return <span className={s.delta} data-dir="down">▼ {Math.abs(item.delta)}</span>
  return <span className={s.delta} data-dir="flat">持平</span>
}

export function RadarColumn({ onOpenFilm }: ColumnProps) {
  const res = useResource(RESOURCES.expoRadar, EXPO_KEYS.radar)
  const data = res.data
  const [trackId, setTrackId] = useState('')
  const [monthlyMode, setMonthlyMode] = useState(false)

  useEffect(() => {
    if (data?.tracks.length && !data.tracks.some(track => track.id === trackId)) {
      setTrackId(data.tracks[0].id)
    }
  }, [data, trackId])

  if (!data) {
    return res.error ? (
      <StateBox
        title="榜单雷达暂时拿不到"
        text={res.error}
        onRetry={() => void RESOURCES.expoRadar.refresh(EXPO_KEYS.radar)}
      />
    ) : (
      <PanelSkeleton rows={6} />
    )
  }

  const active = data.tracks.find(track => track.id === trackId) ?? data.tracks[0]
  const allItems = data.tracks.flatMap(track => track.items.map(item => ({ ...item, trackLabel: track.label })))
  const freshest = allItems.filter(item => item.isNew)[0] ?? null
  const riser = [...allItems].filter(item => (item.delta ?? 0) > 0).sort((a, b) => (b.delta ?? 0) - (a.delta ?? 0))[0] ?? null
  const streaker = [...allItems].filter(item => item.streak >= 3).sort((a, b) => b.streak - a.streak)[0] ?? null
  const maxVotes = Math.max(1, ...data.monthly.map(m => m.appearances))

  const movers = [
    { label: '今日新上榜', item: freshest, text: freshest ? `${freshest.trackLabel} · 第 ${freshest.rank} 名` : '今天没有新面孔' },
    { label: '上升最快', item: riser, text: riser ? `${riser.trackLabel} · ▲ ${riser.delta} 位` : '今天名次很稳' },
    { label: '连榜最久', item: streaker, text: streaker ? `连续 ${streaker.streak} 期在榜` : '暂无连续 3 期以上' }
  ]

  return (
    <div>
      <Block title="今日异动" sub={`${data.latestDate}${data.prevDate ? ` 对比 ${data.prevDate}` : ''}`}>
        <div className={s.movers}>
          {movers.map(mover => (
            <button
              key={mover.label}
              type="button"
              className={s.mover}
              disabled={!mover.item}
              onClick={() => mover.item && onOpenFilm(mover.item.title)}
            >
              <span className={s.moverLabel}>{mover.label}</span>
              <span className={s.moverTitle}>{mover.item ? mover.item.title : '—'}</span>
              <span className={s.moverText}>{mover.text}</span>
            </button>
          ))}
        </div>
      </Block>

      <Block title="分榜名次变化" sub={`近 ${data.dates.length} 期快照`}>
        <div className={s.segChips} role="tablist" aria-label="追踪榜单">
          {data.tracks.map(track => (
            <button
              key={track.id}
              type="button"
              role="tab"
              aria-selected={track.id === active.id}
              className={s.pill}
              data-active={track.id === active.id || undefined}
              onClick={() => setTrackId(track.id)}
            >
              {track.label}
            </button>
          ))}
        </div>
        <div className={s.rowList}>
          {active.items.map(item => (
            <button
              key={`${active.id}-${item.title}`}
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
                  <DeltaTag item={item} />
                  {item.streak > 1 ? <span>连榜 {item.streak} 期</span> : null}
                  {item.year ? <span>{item.year}</span> : null}
                </span>
              </span>
              <span className={s.rowEnd}>
                <Spark values={item.spark} />
              </span>
            </button>
          ))}
        </div>
      </Block>

      <Block title={`机佬月榜 · 近 ${data.days} 天综合`} sub="上榜次数 × 平均名次">
        <div className={s.segChips} role="tablist" aria-label="综合口径">
          <button
            type="button"
            role="tab"
            aria-selected={!monthlyMode}
            className={s.pill}
            data-active={!monthlyMode || undefined}
            onClick={() => setMonthlyMode(false)}
          >
            上榜次数
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={monthlyMode}
            className={s.pill}
            data-active={monthlyMode || undefined}
            onClick={() => setMonthlyMode(true)}
          >
            平均名次
          </button>
        </div>
        <div className={s.rail}>
          {[...data.monthly]
            .sort((a, b) => (monthlyMode ? a.avgRank - b.avgRank : b.appearances - a.appearances || a.avgRank - b.avgRank))
            .map((item, i) => (
              <button
                key={item.title}
                type="button"
                className={s.monthCard}
                onClick={() => onOpenFilm(item.title)}
              >
                <span className={s.monthPosterWrap}>
                  <ExpoPoster src={item.poster} alt={item.title} size="md" />
                  <span className={s.monthRank}>#{i + 1}</span>
                </span>
                <span className={s.cardTitle}>{item.title}</span>
                <span className={s.cardMeta}>
                  {monthlyMode ? `均名 #${item.avgRank}` : `上榜 ${item.appearances} 次 · 最高 #${item.bestRank}`}
                </span>
                <span className={s.heatBar}>
                  <span
                    className={s.heatFill}
                    style={{ width: `${Math.max(8, Math.round((item.appearances / maxVotes) * 100))}%` }}
                  />
                </span>
              </button>
            ))}
        </div>
      </Block>

      <Note>
        口径：对比相邻两期热榜快照（保留 30 天），NEW = 上期未在榜；月榜按窗口内上榜次数与平均名次综合，补 TMDb 无原生月榜。
      </Note>
    </div>
  )
}

/* ---------------------------------------------------------------- A3 今晚播出 */

export function TonightColumn({ onOpenFilm }: ColumnProps) {
  const res = useResource(RESOURCES.expoTonight, EXPO_KEYS.tonight)
  const data = res.data

  if (!data) {
    return res.error ? (
      <StateBox
        title="排期暂时拿不到"
        text={res.error}
        onRetry={() => void RESOURCES.expoTonight.refresh(EXPO_KEYS.tonight)}
      />
    ) : (
      <PanelSkeleton rows={6} />
    )
  }

  return (
    <div>
      <Block title="今晚播出" sub={`${data.date} · 美东 / 流媒体`}>
        {data.tonight.length ? (
          <div className={s.rowList}>
            {data.tonight.map(item => (
              <button
                key={item.id}
                type="button"
                className={s.row}
                onClick={() => onOpenFilm(item.show)}
              >
                <span className={s.timeTag}>
                  <span className={s.timeMain}>{item.airtime || '—'}</span>
                  <span className={s.timeSub}>{item.network || 'Web'}</span>
                </span>
                <ExpoPoster src={item.poster} alt={item.show} size="xs" />
                <span className={s.rowBody}>
                  <span className={s.rowTitle}>{item.show}</span>
                  <span className={s.rowSub}>
                    {item.episode ? <span>{item.episode}</span> : null}
                    {item.count > 1 ? (
                      <Pill tone="accent">连播 {item.count} 集</Pill>
                    ) : item.web ? (
                      <Pill tone="accent">流媒体</Pill>
                    ) : null}
                    {item.genres.slice(0, 2).map(g => (
                      <span key={g}>{g}</span>
                    ))}
                  </span>
                </span>
                {item.rating > 0 ? <span className={s.rowEnd}><span className={s.score}>{item.rating.toFixed(1)}</span></span> : null}
              </button>
            ))}
          </div>
        ) : (
          <p className={s.blockSub}>今天美剧和流媒体排期都比较空，看看下面两块。</p>
        )}
      </Block>

      <div className={s.twoCol}>
        <Block title="未播先热" sub="Trakt 想看榜">
          {data.anticipated.length ? (
            <div className={s.rail}>
              {data.anticipated.map(item => (
                <button
                  key={item.title}
                  type="button"
                  className={s.subRailCard}
                  onClick={() => onOpenFilm(item.title)}
                >
                  <ExpoPoster src={item.poster} alt={item.title} size="md" />
                  <span className={s.cardTitle}>{item.title}</span>
                  <span className={s.cardMeta}>
                    {item.year ? <span>{item.year}</span> : null}
                    <Pill tone="accent">{item.listCount} 人想看</Pill>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className={s.blockSub}>期待榜暂时没有数据。</p>
          )}
        </Block>

        <Block title="正在热播" sub="TMDb 本周在播">
          {data.onAir.length ? (
            <div className={s.rail}>
              {data.onAir.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className={s.subRailCard}
                  onClick={() => onOpenFilm(item.title)}
                >
                  <ExpoPoster src={item.poster} alt={item.title} size="md" />
                  <span className={s.cardTitle}>{item.title}</span>
                  <span className={s.cardMeta}>
                    {item.year ? <span>{item.year}</span> : null}
                    {item.score > 0 ? <span className={s.score}>{item.score.toFixed(1)}</span> : null}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className={s.blockSub}>在播榜暂时没有数据。</p>
          )}
        </Block>
      </div>

      <Note>{data.attribution} · 时间为美东时间，站内已有资源的剧可直接点片名查找线路。</Note>
    </div>
  )
}
