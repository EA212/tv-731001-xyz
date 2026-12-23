/**
 * GET /api/expo-profile —— C1《人物特稿》：从今日热门里找一位主创，做一期人物小传 + 片单。
 *
 * 选人：今日 TMDb 日趋势前 4 部电影，优先取导演，没有导演取男/女一号；
 * 数据：TMDb person + combined_credits（必看 5 部按贝叶斯加权排序、被低估 3 部、
 * 一部冷门 = 票数很少但评分不低）；全部来自 TMDb，随热点每天轮换。
 */
import { tmdbGet } from '../_lib/tmdb.js'
import { json, posterUrl, readSnapshotWithDate, stripHtml } from '../_lib/expo.js'

const CANDIDATE_MOVIES = 4
const BEST_LIMIT = 5
const UNDERRATED_LIMIT = 3

const ROLE_LABEL = { Directing: '导演', Acting: '演员', Writing: '编剧', Production: '制片', Sound: '配乐', Camera: '摄影' }

export async function onRequestGet(context) {
  const snap = await readSnapshotWithDate(context.env ?? {})
  const movies = (snap?.markets?.global?.tmdb_day ?? [])
    .filter(it => (it.mediaType || 'movie') === 'movie')
    .slice(0, CANDIDATE_MOVIES)
  if (!movies.length) return json({ error: '暂无快照数据，稍后再试' }, 503)

  const details = await Promise.all(
    movies.map(it => tmdbGet(`/movie/${it.id}`, { language: 'zh-CN', append_to_response: 'credits' }))
  )

  let picked = null
  for (const detail of details) {
    if (!detail) continue
    const director = (detail.credits?.crew ?? []).find(c => c.job === 'Director')
    const lead = (detail.credits?.cast ?? [])[0]
    const who = director || lead
    if (!who) continue
    picked = {
      id: who.id,
      name: who.name,
      department: director ? 'Directing' : 'Acting',
      role: director ? '导演' : '主演',
      source: {
        title: detail.title,
        year: String(detail.release_date ?? '').slice(0, 4),
        poster: posterUrl(detail.poster_path, 'w185')
      }
    }
    break
  }
  if (!picked) return json({ error: '人物数据暂时拿不到，稍后再试' }, 502)

  const person = await tmdbGet(`/person/${picked.id}`, { language: 'zh-CN', append_to_response: 'combined_credits' })
  if (!person) return json({ error: '人物数据暂时拿不到，稍后再试' }, 502)

  const department = person.known_for_department || picked.department
  const role = ROLE_LABEL[department] || picked.role
  const credits = person.combined_credits ?? { cast: [], crew: [] }
  let rawWorks = []
  if (department === 'Directing') {
    rawWorks = (credits.crew ?? []).filter(w => w.job === 'Director')
  } else if (department === 'Acting') {
    rawWorks = credits.cast ?? []
  } else {
    rawWorks = [...(credits.crew ?? []), ...(credits.cast ?? [])]
  }

  const seen = new Set()
  const works = []
  for (const w of rawWorks) {
    const title = String(w?.title || w?.name || '').trim()
    if (!title || !w?.id || seen.has(w.id)) continue
    seen.add(w.id)
    works.push({
      id: w.id,
      title,
      year: String(w.release_date || w.first_air_date || '').slice(0, 4),
      poster: posterUrl(w.poster_path, 'w185'),
      score: Math.round((Number(w.vote_average) || 0) * 10) / 10,
      votes: Number(w.vote_count) || 0,
      mediaType: w.media_type || (w.first_air_date ? 'tv' : 'movie')
    })
  }

  const rated = works.filter(w => w.votes > 0 && w.score > 0)
  const mean = rated.length ? rated.reduce((sum, w) => sum + w.score, 0) / rated.length : 7
  // 贝叶斯加权：票数少的片不会仅凭 9.5 分挤掉公认代表作
  const M = 400
  const weight = w => (w.votes / (w.votes + M)) * w.score + (M / (w.votes + M)) * mean

  const sorted = [...rated].sort((a, b) => weight(b) - weight(a) || b.votes - a.votes)
  const best = sorted.slice(0, BEST_LIMIT)
  const bestIds = new Set(best.map(w => w.id))

  const underrated = rated
    .filter(w => !bestIds.has(w.id) && w.score >= 6.8 && w.votes >= 30 && w.votes <= 900)
    .sort((a, b) => b.score - a.score || a.votes - b.votes)
    .slice(0, UNDERRATED_LIMIT)

  const usedIds = new Set([...bestIds, ...underrated.map(w => w.id)])
  const hidden =
    rated
      .filter(w => !usedIds.has(w.id) && w.score >= 6.5 && w.votes >= 10 && w.votes <= 300)
      .sort((a, b) => a.votes - b.votes || b.score - a.score)[0] ?? null

  const avgScore = rated.length
    ? Math.round((rated.reduce((sum, w) => sum + w.score, 0) / rated.length) * 10) / 10
    : 0

  return json({
    generatedAt: new Date().toISOString(),
    degraded: false,
    person: {
      id: person.id,
      name: person.name,
      profile: posterUrl(person.profile_path, 'w342'),
      department,
      role,
      birthday: person.birthday || '',
      placeOfBirth: person.place_of_birth || '',
      biography: stripHtml(person.biography, 220)
    },
    source: picked.source,
    best,
    underrated,
    hidden,
    stats: { works: works.length, avgScore }
  })
}
