/**
 * GET /api/expo-radar —— A2《榜单雷达 · 昨日第几》：基于 hot_snapshot 历史算变化与月榜。
 *
 * 数据全部来自 PG hot_snapshot（保留 30 天），不额外请求上游：
 * - 每条片：当前名次、上一期名次、升降 delta（正=上升）、是否 NEW、连续在榜天数、近 10 期名次 spark；
 * - monthly：窗口内综合在榜次数 / 平均名次 / 最高名次，弥补 TMDb 没有原生月榜的缺口（口径见 note）。
 */
import { pgSelect } from '../_lib/pg.js'
import { clampInt, json, normTitle, posterUrl, shiftDate, ymd } from '../_lib/expo.js'

const TRACKS = [
  { kind: 'tmdb_day', market: 'global', label: 'TMDb 日趋势', source: 'TMDb' },
  { kind: 'tmdb_week', market: 'global', label: 'TMDb 周趋势', source: 'TMDb' },
  { kind: 'douban_movie_hot', market: 'cn', label: '豆瓣电影热', source: '豆瓣' },
  { kind: 'vod_day_hot', market: 'short', label: '站内可播日热', source: '采集站' }
]
const SPARK_LEN = 10
const ITEM_LIMIT = 12

export async function onRequestGet(context) {
  const params = new URL(context.request.url).searchParams
  const days = clampInt(params.get('days'), 7, 30, 14)
  const cutoff = shiftDate(ymd(), -(days - 1))

  const query = {
    select: 'date,kind,market,payload',
    filters: { date: { op: 'gte', value: cutoff } },
    limit: 900,
    order: 'date.asc'
  }
  // 免费档 PG 空闲后首查偶尔超过 pgSelect 的 10s 超时：失败重试一次，比直接 503 稳
  let rows = await pgSelect('hot_snapshot', query, context.env)
  if (rows === null) rows = await pgSelect('hot_snapshot', query, context.env)
  if (rows === null) return json({ error: 'storage-unavailable' }, 503)
  if (!rows.length) return json({ error: '暂无历史快照，等每日采集积累几天后再来' }, 503)

  // trackKey → date → Map(normTitle → item)
  const byTrack = new Map()
  for (const row of rows) {
    const key = `${row.kind}|${row.market}`
    if (!byTrack.has(key)) byTrack.set(key, new Map())
    const parsed = new Map()
    for (const it of Array.isArray(row.payload?.items) ? row.payload.items : []) {
      const k = normTitle(it?.title)
      if (k) parsed.set(k, it)
    }
    byTrack.get(key).set(row.date, parsed)
  }

  const dates = [...new Set(rows.map(r => r.date))].sort()
  const latestDate = dates[dates.length - 1]
  const prevDate = dates.length > 1 ? dates[dates.length - 2] : ''

  const tracks = []
  const monthlyMap = new Map()

  for (const def of TRACKS) {
    const trackDates = byTrack.get(`${def.kind}|${def.market}`)
    if (!trackDates) continue
    const tDates = [...trackDates.keys()].sort()
    const todayMap = trackDates.get(tDates[tDates.length - 1]) ?? new Map()
    const prevMap = tDates.length > 1 ? trackDates.get(tDates[tDates.length - 2]) ?? new Map() : new Map()

    for (const date of tDates) {
      for (const [k, it] of trackDates.get(date)) {
        const rank = Number(it.rank) || 99
        let acc = monthlyMap.get(k)
        if (!acc) {
          acc = {
            title: it.title,
            year: it.year || '',
            poster: posterUrl(it.poster, 'w185'),
            appearances: 0,
            sumRank: 0,
            bestRank: 99
          }
          monthlyMap.set(k, acc)
        }
        acc.appearances += 1
        acc.sumRank += rank
        if (rank < acc.bestRank) acc.bestRank = rank
        if (!acc.poster && it.poster) acc.poster = posterUrl(it.poster, 'w185')
        if (!acc.year && it.year) acc.year = it.year
      }
    }

    const items = [...todayMap.entries()]
      .sort((a, b) => (Number(a[1].rank) || 99) - (Number(b[1].rank) || 99))
      .slice(0, ITEM_LIMIT)
      .map(([k, it]) => {
        const rank = Number(it.rank) || 0
        const prev = prevMap.get(k)
        const prevRank = prev ? Number(prev.rank) || 0 : null
        let streak = 0
        for (let i = tDates.length - 1; i >= 0; i--) {
          if (trackDates.get(tDates[i])?.has(k)) streak += 1
          else break
        }
        const spark = tDates.slice(-SPARK_LEN).map(d => {
          const hit = trackDates.get(d)?.get(k)
          return hit ? Number(hit.rank) || null : null
        })
        return {
          title: it.title,
          year: it.year || '',
          poster: posterUrl(it.poster, 'w185'),
          mediaType: it.mediaType || '',
          rank,
          prevRank,
          delta: prevRank === null ? null : prevRank - rank,
          isNew: tDates.length > 1 && prevRank === null,
          streak,
          spark
        }
      })

    tracks.push({ id: def.kind, label: def.label, source: def.source, snapshots: tDates.length, items })
  }

  const monthly = [...monthlyMap.values()]
    .map(m => ({
      title: m.title,
      year: m.year,
      poster: m.poster,
      appearances: m.appearances,
      avgRank: Math.round((m.sumRank / m.appearances) * 10) / 10,
      bestRank: m.bestRank
    }))
    .sort((a, b) => b.appearances - a.appearances || a.avgRank - b.avgRank)
    .slice(0, 12)

  return json({
    generatedAt: new Date().toISOString(),
    days,
    dates,
    latestDate,
    prevDate,
    tracks,
    monthly
  })
}
