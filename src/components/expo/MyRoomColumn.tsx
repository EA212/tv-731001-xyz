'use client'

/**
 * 机佬影展 · D1《我的放映室》：只读本机/云端同步好的个人记录（观看历史、收藏、搜索足迹），
 * 生成一份年度观影报告与私人片单；没有任何上传或新接口，复用现有 store 与 useResource 体系外的本地 hook。
 */
import { useMemo } from 'react'
import { useSearchHistory } from '../../lib/search-history'
import { useWatchHistory, type WatchEntry } from '../../lib/watch-history'
import { formatCount } from '../../lib/expo'
import s from './expo.module.css'
import { Block, ExpoPoster, Note, Pill, StateBox, type ColumnProps } from './primitives'

const TIME_BUCKETS = [
  { label: '凌晨 0–6', from: 0, to: 6 },
  { label: '上午 6–12', from: 6, to: 12 },
  { label: '下午 12–18', from: 12, to: 18 },
  { label: '深夜 18–24', from: 18, to: 24 }
]

function monthKey(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function lastMonths(count: number): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = []
  const now = new Date()
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    out.push({ key: monthKey(d.getTime()), label: `${d.getMonth() + 1} 月` })
  }
  return out
}

interface Stat {
  label: string
  value: string
  unit: string
}

export function MyRoomColumn({ onOpenFilm }: ColumnProps) {
  const history = useWatchHistory()
  const searches = useSearchHistory()

  const report = useMemo(() => {
    const entries: WatchEntry[] = history
    const watched = entries.filter(e => e.position > 0 || e.completed)
    const completed = entries.filter(e => e.completed)
    const favorites = entries.filter(e => e.fav)
    const totalMinutes = Math.round(entries.reduce((sum, e) => sum + Math.max(0, e.position), 0) / 60)

    const tiles: Stat[] =
      totalMinutes >= 60
        ? [
            { label: '看过', value: String(watched.length), unit: '部' },
            { label: '累计时长', value: (totalMinutes / 60).toFixed(1), unit: '小时' },
            { label: '看完', value: String(completed.length), unit: '部' },
            { label: '收藏', value: String(favorites.length), unit: '部' }
          ]
        : [
            { label: '看过', value: String(watched.length), unit: '部' },
            { label: '累计时长', value: String(totalMinutes), unit: '分钟' },
            { label: '看完', value: String(completed.length), unit: '部' },
            { label: '收藏', value: String(favorites.length), unit: '部' }
          ]

    const siteMap = new Map<string, number>()
    for (const entry of entries) {
      const site = entry.siteName || entry.siteKey
      if (!site) continue
      siteMap.set(site, (siteMap.get(site) ?? 0) + 1)
    }
    const sites = [...siteMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)

    const buckets = TIME_BUCKETS.map(bucket => ({
      label: bucket.label,
      count: entries.filter(e => {
        const h = new Date(e.updatedAt).getHours()
        return h >= bucket.from && h < bucket.to
      }).length
    }))

    const months = lastMonths(6).map(m => ({
      label: m.label,
      count: entries.filter(e => monthKey(e.updatedAt) === m.key).length
    }))

    const maxSite = Math.max(1, ...sites.map(([, n]) => n))
    const maxBucket = Math.max(1, ...buckets.map(b => b.count))
    const maxMonth = Math.max(1, ...months.map(m => m.count))

    return { tiles, sites, maxSite, buckets, maxBucket, months, maxMonth, favorites: favorites.slice(0, 12), totalMinutes }
  }, [history])

  if (history.length === 0 && searches.length === 0) {
    return (
      <StateBox
        title="你的放映室还是空的"
        text="去片库看一部、收藏一部，或者搜几部片——这里就会长出你的私人观影报告与片单。"
      />
    )
  }

  return (
    <div>
      <div className={s.myTiles}>
        {report.tiles.map(tile => (
          <div key={tile.label} className={s.myTile}>
            <span className={s.myNum}>
              {tile.value}
              <small>{tile.unit}</small>
            </span>
            <span className={s.myLabel}>{tile.label}</span>
          </div>
        ))}
      </div>

      {report.sites.length ? (
        <Block title="常走的站点" sub="按观看记录统计">
          <div className={s.barList}>
            {report.sites.map(([site, count]) => (
              <div key={site} className={s.barRow}>
                <span className={s.barName}>{site}</span>
                <span className={s.barTrack}>
                  <span
                    className={s.barFill}
                    style={{ width: `${Math.max(6, Math.round((count / report.maxSite) * 100))}%` }}
                  />
                </span>
                <span className={s.barVal}>{count} 条</span>
              </div>
            ))}
          </div>
        </Block>
      ) : null}

      {history.length ? (
        <div className={s.twoCol}>
          <Block title="观影时段" sub="按最近一次打开的时间">
            <div className={s.barList}>
              {report.buckets.map(bucket => (
                <div key={bucket.label} className={s.barRow}>
                  <span className={s.barName}>{bucket.label}</span>
                  <span className={s.barTrack}>
                    <span
                      className={s.barFill}
                      style={{ width: `${Math.round((bucket.count / report.maxBucket) * 100)}%` }}
                    />
                  </span>
                  <span className={s.barVal}>{bucket.count}</span>
                </div>
              ))}
            </div>
          </Block>

          <Block title="最近 6 个月" sub="按记录更新时间">
            <div className={s.barList}>
              {report.months.map(month => (
                <div key={month.label} className={s.barRow}>
                  <span className={s.barName}>{month.label}</span>
                  <span className={s.barTrack}>
                    <span
                      className={s.barFill}
                      style={{ width: `${Math.round((month.count / report.maxMonth) * 100)}%` }}
                    />
                  </span>
                  <span className={s.barVal}>{month.count}</span>
                </div>
              ))}
            </div>
          </Block>
        </div>
      ) : null}

      <Block title="我的收藏" sub={report.favorites.length ? `${report.favorites.length} 部在架` : undefined}>
        {report.favorites.length ? (
          <div className={s.rail}>
            {report.favorites.map(entry => (
              <button
                key={entry.id}
                type="button"
                className={s.cardBtn}
                onClick={() => onOpenFilm(entry.name)}
              >
                <ExpoPoster src={entry.pic} alt={entry.name} size="md" />
                <span className={s.cardTitle}>{entry.name}</span>
                <span className={s.cardMeta}>
                  {entry.completed ? <Pill tone="green">看完</Pill> : entry.position > 0 ? <span>看到 {Math.floor(entry.position / 60)} 分钟</span> : <span>待看</span>}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className={s.blockSub}>还没有收藏：在影片详情里点收藏，这里就会变成你的私人片单。</p>
        )}
      </Block>

      {searches.length ? (
        <Block title="最近搜过" sub={`${searches.length} 条`}>
          <div className={s.chipWrap}>
            {searches.map(entry => (
              <button
                key={entry.term}
                type="button"
                className={s.pill}
                onClick={() => onOpenFilm(entry.term)}
              >
                {entry.term}
              </button>
            ))}
          </div>
        </Block>
      ) : null}

      <Note>
        报告只读取本机观看历史与搜索记录（云端记录同步而来，最多 200 部 / 20 个搜索词）；共用设备时可能包含家人看过的片。累计 {formatCount(history.length)} 条记录。
      </Note>
    </div>
  )
}
