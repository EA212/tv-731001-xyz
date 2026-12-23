/**
 * GET /api/expo-collection —— C2《系列片补完计划》：今日热门里的系列片全时间线。
 *
 * 从今日 TMDb 周/日趋势里找第一部「属于某个 collection」的电影，
 * 拉 /collection/{id} 拿全系列 parts，按上映日期排序并标出口碑最佳 / 垫底。
 */
import { tmdbGet } from '../_lib/tmdb.js'
import { json, posterUrl, readSnapshotWithDate, stripHtml } from '../_lib/expo.js'

const MAX_CANDIDATES = 8

export async function onRequestGet(context) {
  const snap = await readSnapshotWithDate(context.env ?? {})
  const week = snap?.markets?.global?.tmdb_week ?? []
  const day = snap?.markets?.global?.tmdb_day ?? []
  const candidates = [...week, ...day].filter(it => (it.mediaType || 'movie') === 'movie').slice(0, MAX_CANDIDATES)
  if (!candidates.length) return json({ error: '暂无快照数据，稍后再试' }, 503)

  let source = null
  let collection = null
  for (const candidate of candidates) {
    const detail = await tmdbGet(`/movie/${candidate.id}`, { language: 'zh-CN' })
    const col = detail?.belongs_to_collection
    if (!col?.id) continue
    source = {
      title: detail.title,
      year: String(detail.release_date ?? '').slice(0, 4),
      poster: posterUrl(detail.poster_path, 'w185')
    }
    collection = await tmdbGet(`/collection/${col.id}`, { language: 'zh-CN' })
    break
  }
  if (!collection) return json({ error: '今天的热门里没找到系列片，稍后再试' }, 404)

  const parts = (collection.parts ?? [])
    .map(p => ({
      id: p.id,
      title: String(p.title ?? '').trim(),
      year: String(p.release_date ?? '').slice(0, 4),
      date: p.release_date || '',
      poster: posterUrl(p.poster_path, 'w342'),
      score: Math.round((Number(p.vote_average) || 0) * 10) / 10,
      votes: Number(p.vote_count) || 0,
      overview: stripHtml(p.overview, 110)
    }))
    .filter(p => p.title && p.id)
    .sort((a, b) => a.date.localeCompare(b.date))

  if (!parts.length) return json({ error: '这个系列暂时没有可展示的条目' }, 404)

  const rated = parts.filter(p => p.votes >= 30 && p.score > 0)
  const best = [...rated].sort((a, b) => b.score - a.score || b.votes - a.votes)[0] ?? null
  const weakest = rated.length >= 3 ? [...rated].sort((a, b) => a.score - b.score || a.votes - b.votes)[0] ?? null : null
  const years = parts.map(p => p.year).filter(Boolean)

  return json({
    generatedAt: new Date().toISOString(),
    degraded: false,
    source,
    collection: {
      id: collection.id,
      name: collection.name,
      overview: stripHtml(collection.overview, 180),
      poster: posterUrl(collection.poster_path, 'w342'),
      backdrop: posterUrl(collection.backdrop_path, 'w780'),
      parts,
      stats: {
        count: parts.length,
        span: years.length ? `${years[0]}–${years[years.length - 1]}` : '',
        avgScore: rated.length
          ? Math.round((rated.reduce((sum, p) => sum + p.score, 0) / rated.length) * 10) / 10
          : 0,
        bestId: best?.id ?? null,
        weakestId: weakest?.id ?? null
      }
    }
  })
}
