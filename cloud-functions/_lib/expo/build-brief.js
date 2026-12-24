/**
 * A1《今日风向》成稿构建（Layer 2）。
 *
 * 只读当日快照的四个榜（TMDb 日/周趋势、豆瓣电影热、站内可播日热），
 * 同一部片同时出现在两个以上榜里就进 spotlight（多榜同热）。
 * 榜单本身由 /api/hot-refresh 采集，这里只做组合，不再打上游。
 */
import { normTitle, posterUrl, ymd, shiftDate } from '../expo.js'
import { readSnapshot } from '../hot/snapshot.js'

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

const sumRank = entry => entry.entries.reduce((sum, item) => sum + item.rank, 0)

export async function buildBriefDoc(env = {}) {
  // 与写入端（writeSnapshots）同一个日期口径：今天没采到就退一天
  const base = ymd()
  const dates = [base, shiftDate(base, -1)]
  const snaps = await Promise.all(
    LISTS.map(async def => {
      for (const date of dates) {
        const payload = await readSnapshot(env, { date, kind: def.id, market: def.market, timeoutMs: 15_000 })
        if (Array.isArray(payload?.items) && payload.items.length) return { def, payload, date }
      }
      return null
    })
  )

  const lists = []
  const index = new Map()
  // 与其它 6 个栏目同一口径：generatedAt 是成稿构建时间；榜单快照的采集时间单独放 snapshotAt
  let snapshotAt = ''
  let date = ''

  for (const hit of snaps) {
    if (!hit) continue
    const { def, payload } = hit
    date = date || hit.date
    const at = String(payload.generatedAt || '')
    if (at > snapshotAt) snapshotAt = at
    const items = payload.items.slice(0, LIST_LIMIT).map(mapItem).filter(it => it.title)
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
      entry.entries.push({ listId: def.id, listLabel: def.label, source: def.source, rank: it.rank, score: it.score })
    }
  }

  if (!lists.length) return null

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

  return { generatedAt: new Date().toISOString(), snapshotAt, date, degraded: lists.length < LISTS.length, lists, spotlight }
}
