/**
 * C2《系列片补完计划》成稿构建（Layer 2）。
 *
 * 从当日 TMDb 周/日趋势里找第一部「属于某个 collection」的电影，
 * 拉 /collection/{id} 拿全系列 parts，按上映日期排序并标出口碑最佳 / 垫底。
 */
import { tmdbGet } from '../tmdb.js'
import { posterUrl, stripHtml, ymd } from '../expo.js'
import { readSnapshot } from '../hot/snapshot.js'

const MAX_CANDIDATES = 8

export async function buildCollectionDoc(env = {}) {
  const date = ymd()
  const [weekSnap, daySnap] = await Promise.all([
    readSnapshot(env, { date, kind: 'tmdb_week', market: 'global', timeoutMs: 15_000 }),
    readSnapshot(env, { date, kind: 'tmdb_day', market: 'global', timeoutMs: 15_000 })
  ])
  const week = Array.isArray(weekSnap?.items) ? weekSnap.items : []
  const day = Array.isArray(daySnap?.items) ? daySnap.items : []
  const candidates = [...week, ...day].filter(it => (it.mediaType || 'movie') === 'movie').slice(0, MAX_CANDIDATES)
  if (!candidates.length) return null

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
  if (!collection?.parts?.length) return null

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

  if (!parts.length) return null

  const rated = parts.filter(p => p.votes >= 30 && p.score > 0)
  const best = [...rated].sort((a, b) => b.score - a.score || b.votes - a.votes)[0] ?? null
  const weakest = rated.length >= 3 ? [...rated].sort((a, b) => a.score - b.score || a.votes - b.votes)[0] ?? null : null
  const years = parts.map(p => p.year).filter(Boolean)

  return {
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
  }
}
