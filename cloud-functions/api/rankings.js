/**
 * GET /api/rankings —— 聚合热榜（P0 端点）。
 *
 * 数据源（按可靠性排序）：
 * - TMDb：/trending/all/day、/trending/all/week（经项目自有密钥通道 tmdbGet）；
 * - 豆瓣：实时热门电影/电视、一周口碑（经 RSSHub，见 _lib/douban-rss.js）。
 * 采集站 vod_hits 热度榜后续并入，本端点结构不变。
 *
 * 分层兜底：任何上游失败都标记 degraded 并继续返回；PG 不可用或表未建时
 * 跳过落库（snapshotDegraded），绝不因此失败或返回空。
 */
import { tmdbGet, IMG_BASE } from '../_lib/tmdb.js'
import { doubanHot, doubanRanking } from '../_lib/douban.js'
import { pgInsert } from '../_lib/pg.js'

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

/** TMDb 榜单条目 → 统一 HotItem（Layer 2 契约）。 */
function mapTmdb(results) {
  return (results ?? []).map((it, i) => ({
    rank: i + 1,
    id: String(it.id ?? ''),
    title: it.title ?? it.name ?? '',
    mediaType: it.media_type ?? 'movie',
    year: (it.release_date ?? it.first_air_date ?? '').slice(0, 4),
    poster: it.poster_path ? `${IMG_BASE}${it.poster_path}` : '',
    score: it.vote_average ?? 0,
    source: 'tmdb'
  }))
}

export async function onRequestGet(context) {
  const env = context.env ?? {}
  const out = { generatedAt: new Date().toISOString(), markets: {}, degraded: false }

  // TMDb：主源。失败会标记 degraded，但继续走完，不提前抛错。
  try {
    const day = await tmdbGet('/trending/all/day')
    const week = await tmdbGet('/trending/all/week')
    out.markets.global = {
      tmdb_day: mapTmdb(day?.results),
      tmdb_week: mapTmdb(week?.results)
    }
  } catch (error) {
    out.degraded = true
    out.tmdbError = String(error?.message ?? error)
  }

  // 豆瓣：国内热度维度。主用豆瓣自有 JSON（可达）；配了可达的 RSSHUB_BASE 时再加口碑榜。
  try {
    const [hotMovies, hotTvs] = await Promise.all([
      doubanHot('movie', { tag: '热门', limit: 20 }),
      doubanHot('tv', { tag: '热门', limit: 20 })
    ])
    const cn = {}
    if (hotMovies) cn.douban_movie_hot = hotMovies
    if (hotTvs) cn.douban_tv_hot = hotTvs

    const weeklyBest = await doubanRanking('/douban/list/movie_weekly_best', { limit: 20, mediaType: 'movie' }, env)
    if (weeklyBest) cn.douban_weekly_best = weeklyBest

    if (Object.keys(cn).length) out.markets.cn = cn
  } catch {
    // 静默：豆瓣不可用不视为整站故障
  }

  // 快照落库（best-effort）。表未建 / 库不可用 → 返回 false，只降级、不失败。
  const date = new Date().toISOString().slice(0, 10)
  const writes = []
  for (const [market, kinds] of Object.entries(out.markets)) {
    for (const [kind, items] of Object.entries(kinds)) {
      writes.push({
        date,
        kind,
        market,
        payload: { source: kind, generatedAt: out.generatedAt, items },
        source: kind
      })
    }
  }
  const snapshotWritten = writes.length
    ? await pgInsert('hot_snapshot', writes, { onConflict: 'date,kind,market' }, env)
    : false
  out.snapshotWritten = snapshotWritten
  if (writes.length && !snapshotWritten) out.snapshotDegraded = true

  return json(out)
}
