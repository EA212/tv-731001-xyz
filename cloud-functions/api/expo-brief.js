/**
 * GET /api/expo-brief —— A1《今日风向》：当日多源热榜 + 跨榜交叉焦点。
 *
 * 只读 hot_snapshot（每日 04:00 由 /api/hot-refresh 写入），不再额外打上游；
 * 同一部片同时出现在多个榜里就进 spotlight（「多榜同热」），其余按来源分榜展示。
 */
import { json, normTitle, posterUrl, readSnapshotWithDate } from '../_lib/expo.js'

const LISTS = [
  { id: 'tmdb_day', market: 'global', label: 'TMDb 日趋势', source: 'TMDb' },
  { id: 'tmdb_week', market: 'global', label: 'TMDb 周趋势', source: 'TMDb' },
  { id: 'douban_movie_hot', market: 'cn', label: '豆瓣电影热', source: '豆瓣' },
  { id: 'vod_day_hot', market: 'short', label: '站内可播日热', source: '采集站' }
]
const LIST_LIMIT = 12

const mapItem = item => ({
  rank: Number(item?.rank) || 0,
  title: String(item?.title ?? '').trim(),
  year: String(item?.year ?? ''),
  poster: posterUrl(item?.poster, 'w185'),
  score: Math.round((Number(item?.score) || 0) * 10) / 10,
  mediaType: item?.mediaType ?? '',
  heat: Number(item?.heat) || 0
})

export async function onRequestGet(context) {
  const snap = await readSnapshotWithDate(context.env ?? {})
  if (!snap) return json({ error: '暂无热榜快照，等下一次采集或先手动触发 /api/hot-refresh' }, 503)

  const lists = []
  const index = new Map()

  for (const def of LISTS) {
    const raw = snap.markets?.[def.market]?.[def.id]
    if (!Array.isArray(raw) || !raw.length) continue
    const items = raw.slice(0, LIST_LIMIT).map(mapItem).filter(it => it.title)
    if (!items.length) continue
    lists.push({ id: def.id, label: def.label, source: def.source, items })

    for (const it of items) {
      const key = normTitle(it.title)
      if (!key) continue
      let entry = index.get(key)
      if (!entry) {
        entry = { key, title: it.title, year: it.year, poster: it.poster, mediaType: it.mediaType, entries: [] }
        index.set(key, entry)
      }
      if (!entry.poster && it.poster) entry.poster = it.poster
      if (!entry.year && it.year) entry.year = it.year
      entry.entries.push({
        listId: def.id,
        listLabel: def.label,
        source: def.source,
        rank: it.rank,
        score: it.score
      })
    }
  }

  if (!lists.length) return json({ error: '今日快照里还没有可用的榜单数据' }, 503)

  const spotlight = [...index.values()]
    .filter(entry => entry.entries.length >= 2)
    .map(entry => ({
      title: entry.title,
      year: entry.year,
      poster: entry.poster,
      mediaType: entry.mediaType,
      hits: entry.entries.length,
      entries: entry.entries.sort((a, b) => a.rank - b.rank)
    }))
    .sort((a, b) => b.hits - a.hits || sumRank(a) - sumRank(b))
    .slice(0, 6)

  return json({
    generatedAt: snap.generatedAt,
    date: snap.date,
    degraded: lists.length < LISTS.length,
    lists,
    spotlight
  })
}

function sumRank(entry) {
  return entry.entries.reduce((sum, item) => sum + item.rank, 0)
}
