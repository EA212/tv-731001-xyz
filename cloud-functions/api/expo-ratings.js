/**
 * GET /api/expo-ratings —— B1《四个世界，四种分数》：同一部片的多站评分对照。
 *
 * 候选来自今日快照的 TMDb 周趋势（取电影），逐部补 TMDb 详情拿 IMDb id → OMDb 拉
 * IMDb / 烂番茄 / Metacritic；豆瓣分从今日豆瓣热榜里按片名匹配（匹配不到记 null）。
 * 分歧指数 = 已有评分折算成 10 分制后的最高 - 最低；只做对照展示，不合成"总分"。
 *
 * OMDb 免费 1000 次/天：这里做 12 小时模块级缓存 + 并发 4，避免重复消耗。
 */
import { omdbLookup } from '../_lib/omdb.js'
import { tmdbGet } from '../_lib/tmdb.js'
import { json, normTitle, posterUrl, readSnapshotWithDate } from '../_lib/expo.js'

const MAX_ITEMS = 10
const WORKERS = 4
const OMDB_TTL_MS = 12 * 3600_000
const OMDB_CACHE_MAX = 120
const omdbCache = new Map()

async function cachedOmdb(imdbId) {
  const hit = omdbCache.get(imdbId)
  if (hit && Date.now() - hit.at < OMDB_TTL_MS) return hit.data
  const data = await omdbLookup({ imdbId })
  if (data) {
    if (omdbCache.size >= OMDB_CACHE_MAX) omdbCache.delete(omdbCache.keys().next().value)
    omdbCache.set(imdbId, { at: Date.now(), data })
  }
  return data
}

function parseScore(value) {
  const n = Number.parseFloat(String(value ?? '').replace('%', ''))
  return Number.isFinite(n) ? n : null
}

function verdictOf(spread, count, douban, imdb) {
  if (count < 3) return '样本不足'
  if (spread >= 2.2) return '口碑分裂'
  if (spread <= 0.8) return '多榜一致'
  if (douban !== null && imdb !== null && douban - imdb >= 1.2) return '华语偏爱'
  return '各有看法'
}

export async function onRequestGet(context) {
  const snap = await readSnapshotWithDate(context.env ?? {})
  const week = snap?.markets?.global?.tmdb_week
  if (!Array.isArray(week) || !week.length) return json({ error: '暂无快照数据，稍后再试' }, 503)

  const doubanMap = new Map()
  for (const it of snap.markets?.cn?.douban_movie_hot ?? []) {
    const key = normTitle(it.title)
    if (key) doubanMap.set(key, Number(it.score) || 0)
  }

  const movies = week.filter(it => (it.mediaType || 'movie') === 'movie').slice(0, MAX_ITEMS)
  const queue = [...movies]
  const items = []

  const worker = async () => {
    while (queue.length) {
      const candidate = queue.shift()
      if (!candidate) continue
      const detail = await tmdbGet(`/movie/${candidate.id}`, { language: 'zh-CN' })
      if (!detail) continue
      const imdbId = String(detail.imdb_id || '')
      const omdb = imdbId ? await cachedOmdb(imdbId) : null
      const ratings = Array.isArray(omdb?.Ratings) ? omdb.Ratings : []

      const tmdb = Math.round((Number(detail.vote_average) || Number(candidate.score) || 0) * 10) / 10
      const douban = doubanMap.get(normTitle(candidate.title)) ?? doubanMap.get(normTitle(detail.title)) ?? null
      const imdb = parseScore(omdb?.imdbRating)
      const rtRaw = parseScore(ratings.find(r => /Rotten Tomatoes/i.test(String(r?.Source)))?.Value)
      const mcRaw = parseScore(omdb?.Metascore)
      const rt = rtRaw === null ? null : Math.round(rtRaw) / 10
      const mc = mcRaw === null ? null : Math.round(mcRaw) / 10

      const values = [tmdb || null, douban || null, imdb, rt, mc].filter(v => typeof v === 'number' && v > 0)
      const spread = values.length >= 2 ? Math.round((Math.max(...values) - Math.min(...values)) * 10) / 10 : 0

      items.push({
        id: detail.id || candidate.id,
        title: detail.title || candidate.title,
        originalTitle: detail.original_title || '',
        year: String(detail.release_date || '').slice(0, 4),
        poster: posterUrl(detail.poster_path || candidate.poster, 'w342'),
        imdbId,
        scores: {
          tmdb,
          tmdbVotes: Number(detail.vote_count) || 0,
          douban,
          imdb,
          rt,
          mc
        },
        spread,
        verdict: verdictOf(spread, values.length, douban, imdb),
        genre: (detail.genres ?? []).map(g => g.name).slice(0, 3).join(' / ') || omdb?.Genre || '',
        director: omdb?.Director && omdb.Director !== 'N/A' ? omdb.Director : '',
        awards: omdb?.Awards && omdb.Awards !== 'N/A' ? omdb.Awards : '',
        boxOffice: omdb?.BoxOffice && omdb.BoxOffice !== 'N/A' ? omdb.BoxOffice : '',
        overview: String(detail.overview || '').slice(0, 120)
      })
    }
  }

  await Promise.all(Array.from({ length: WORKERS }, worker))
  if (!items.length) return json({ error: '口碑数据暂时拿不到，稍后再试' }, 502)

  items.sort((a, b) => b.spread - a.spread || b.scores.tmdbVotes - a.scores.tmdbVotes)

  return json({
    generatedAt: new Date().toISOString(),
    snapshotAt: snap.generatedAt,
    degraded: items.some(item => !item.scores.imdb),
    items,
    note: '评分来自 TMDb / 豆瓣 / OMDb（IMDb · 烂番茄 · Metacritic），折算 10 分制仅作对照'
  })
}
