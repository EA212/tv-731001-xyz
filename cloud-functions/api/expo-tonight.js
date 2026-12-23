/**
 * GET /api/expo-tonight —— A3《今晚播出 · 追剧值班表》。
 *
 * 三块数据：
 * - tonight：TVmaze 美剧排期（US）+ 流媒体/网剧排期（web），按日期合并去重；
 * - anticipated：Trakt shows/anticipated（未播先热），用 TMDb 补中文名 / 海报 / 评分；
 * - onAir：TMDb tv/on_the_air（本周在播）。
 * 任一上游失败只标 degraded 并返回其余块；三块全空才报 502。
 */
import { tmdbGet } from '../_lib/tmdb.js'
import { traktGet } from '../_lib/trakt.js'
import { tvmazeGet } from '../_lib/tvmaze.js'
import { json, posterUrl, stripHtml, ymd } from '../_lib/expo.js'

const TONIGHT_LIMIT = 20
const ANTICIPATED_LIMIT = 6
const ONAIR_LIMIT = 10

/** 日间新闻 / 脱口秀 / 体育这类"栏目"不是观众追的剧，今晚值班表只留剧集、动画、纪录与真人秀。 */
const EXCLUDED_TYPES = new Set(['News', 'Talk Show', 'Sports', 'Game Show', 'Award Show'])
/** 流媒体排期里全世界的小语种网剧太多，只保留华语 + 英语 + 日韩，且必须有真实剧照。 */
const WEB_LANGUAGES = new Set(['English', 'Chinese', 'Japanese', 'Korean'])

const mapSchedule = (list, date, web) =>
  (Array.isArray(list) ? list : [])
    .map(item => {
      // US 排期把剧集放在 show；/schedule/web 放在 _embedded.show
      const show = item?.show ?? item?._embedded?.show ?? {}
      const name = String(show.name ?? '').trim()
      if (!name) return null
      const season = Number(item?.season)
      const number = Number(item?.number)
      const code =
        Number.isFinite(season) && Number.isFinite(number)
          ? `S${String(season).padStart(2, '0')}E${String(number).padStart(2, '0')}`
          : ''
      const episodeName = String(item?.name ?? '').trim()
      const episode = [code, episodeName].filter(Boolean).join(' · ')
      return {
        id: String(item?.id ?? `${show.id ?? name}-${season}-${number}`),
        show: name,
        episode,
        code,
        episodeName,
        airdate: item?.airdate || date,
        airtime: item?.airtime || '',
        airstamp: item?.airstamp || '',
        network: show.network?.name || show.webChannel?.name || (web ? 'Web' : ''),
        genres: Array.isArray(show.genres) ? show.genres.slice(0, 3) : [],
        rating: Number(show.rating?.average) || 0,
        poster: show.image?.medium || show.image?.original || '',
        summary: stripHtml(show.summary, 120),
        language: String(show.language ?? ''),
        type: String(show.type ?? ''),
        web: Boolean(web)
      }
    })
    .filter(Boolean)

export async function onRequestGet(context) {
  const date = ymd()
  const [us, web, anticipatedRaw, onAirRaw] = await Promise.all([
    tvmazeGet('/schedule', { country: 'US', date }),
    tvmazeGet('/schedule/web', { date }),
    traktGet('/shows/anticipated', { limit: 8 }),
    tmdbGet('/tv/on_the_air', { language: 'zh-CN', page: 1 })
  ])

  const seen = new Set()
  const usItems = mapSchedule(us, date, false).filter(item => !EXCLUDED_TYPES.has(item.type))
  const webItems = mapSchedule(web, date, true).filter(
    item => WEB_LANGUAGES.has(item.language) && Boolean(item.poster)
  )
  const sorted = [...usItems, ...webItems]
    .filter(item => {
      const key = `${item.show}|${item.episode}`.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort((a, b) => (a.airstamp || '9999').localeCompare(b.airstamp || '9999') || a.show.localeCompare(b.show))

  // 同一部剧今晚连播多集（如 S01E17–E20）合并成一行，避免列表被同一张海报刷屏
  const grouped = new Map()
  for (const item of sorted) {
    const key = item.show.toLowerCase()
    const exist = grouped.get(key)
    if (!exist) {
      grouped.set(key, { ...item, codes: item.code ? [item.code] : [], names: item.episodeName ? [item.episodeName] : [], count: 1 })
    } else {
      exist.count += 1
      if (item.code) exist.codes.push(item.code)
      if (item.episodeName) exist.names.push(item.episodeName)
    }
  }
  const tonight = [...grouped.values()].slice(0, TONIGHT_LIMIT).map(entry => {
    const { codes, names, code, episodeName, ...rest } = entry
    let episode = [code, episodeName].filter(Boolean).join(' · ')
    if (entry.count > 1) {
      const parsed = codes.map(c => /^S(\d+)E(\d+)$/.exec(c)).filter(Boolean)
      const sameSeason = parsed.length > 1 && parsed.every(m => m[1] === parsed[0][1])
      if (sameSeason) {
        const numbers = parsed.map(m => Number(m[2])).sort((a, b) => a - b)
        episode = `S${parsed[0][1]}E${String(numbers[0]).padStart(2, '0')}–E${String(numbers[numbers.length - 1]).padStart(2, '0')} · 连播 ${entry.count} 集`
      } else if (names.length) {
        episode = `${names[0]} 等 ${entry.count} 集`
      }
    }
    return { ...rest, episode, count: entry.count }
  })

  const anticipated = []
  if (Array.isArray(anticipatedRaw)) {
    const picks = anticipatedRaw.slice(0, ANTICIPATED_LIMIT)
    const details = await Promise.all(
      picks.map(item => {
        const tmdbId = Number(item?.show?.ids?.tmdb)
        return tmdbId ? tmdbGet(`/tv/${tmdbId}`, { language: 'zh-CN' }) : Promise.resolve(null)
      })
    )
    picks.forEach((item, i) => {
      const show = item?.show ?? {}
      const detail = details[i]
      const title = String(detail?.name || show.title || '').trim()
      if (!title) return
      anticipated.push({
        title,
        year: String(detail?.first_air_date || show.year || '').slice(0, 4),
        poster: posterUrl(detail?.poster_path, 'w342'),
        overview: stripHtml(detail?.overview || show.overview || '', 120),
        score: Math.round((Number(detail?.vote_average) || 0) * 10) / 10,
        listCount: Number(item?.list_count) || 0
      })
    })
  }

  const onAir = (onAirRaw?.results ?? []).slice(0, ONAIR_LIMIT).map(item => ({
    id: item.id,
    title: String(item.name ?? '').trim(),
    year: String(item.first_air_date ?? '').slice(0, 4),
    poster: posterUrl(item.poster_path, 'w342'),
    score: Math.round((Number(item.vote_average) || 0) * 10) / 10,
    overview: stripHtml(item.overview, 110)
  })).filter(item => item.title)

  const degraded = !us && !web
  if (!tonight.length && !anticipated.length && !onAir.length) {
    return json({ error: '排期数据暂时拿不到，稍后再试' }, 502)
  }

  return json({
    generatedAt: new Date().toISOString(),
    date,
    degraded,
    tonight,
    anticipated,
    onAir,
    attribution: '排期：TVmaze（CC BY-SA，已链回） · 期待榜：Trakt · 在播：TMDb'
  })
}
