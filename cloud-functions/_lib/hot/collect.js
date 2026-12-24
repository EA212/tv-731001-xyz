/**
 * 热榜聚合器：把所有数据源归一化成统一结构，供 snapshot / rankings 使用。
 *
 * 职责边界（分层）：
 * - 本模块只负责「取源 + 归一化」，不做落库、不做缓存；
 * - 落库在 snapshot.js；对外读在 /api/rankings；定时写入口在每日采集的热榜刷新步骤（_lib/hot/refresh.js）。
 *
 * 任一源失败都只标记 degraded、继续返回其余源，绝不整体失败。
 */

import { tmdbGet, IMG_BASE } from '../tmdb.js'
import { doubanHot } from '../douban.js'
import { makeList, makeSnapshotPayload } from './types.js'
import { collectVodHeat, HEAT_SITE_KEYS, TOTAL_HEAT_SITE_KEYS } from './vod-heat.js'
import { collectExpoGems } from '../expo-gems.js'

/** TMDb 榜单条目 → HotItem。 */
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

/**
 * 汇总所有源。
 * @param {object} env 运行环境（context.env，含 MY_PG_* / RSSHUB_BASE 等）
 * @returns {Promise<object>} { generatedAt, markets: { global: {...}, cn: {...} }, degraded, notes: [] }
 */
export async function collectAllSources(env = {}) {
  const out = { generatedAt: new Date().toISOString(), markets: {}, degraded: false, notes: [] }

  // ---- TMDb（global 市场） ----
  try {
    const [day, week] = await Promise.all([
      tmdbGet('/trending/all/day'),
      tmdbGet('/trending/all/week')
    ])
    if (day || week) {
      out.markets.global = {
        tmdb_day: makeList(mapTmdb(day?.results)),
        tmdb_week: makeList(mapTmdb(week?.results))
      }
    }
    // 网关失败统一返回 null（不抛错），这里显式判空并标 degraded。
    if (!day || !week) {
      out.degraded = true
      out.notes.push(`tmdb: ${!day ? 'day' : 'week'} 为空`)
    }
  } catch (error) {
    out.degraded = true
    out.notes.push(`tmdb: ${String(error?.message ?? error)}`)
  }

  // ---- 豆瓣（cn 市场） ----
  const cn = {}
  try {
    const [hotMovies, hotTvs] = await Promise.all([
      doubanHot('movie', { tag: '热门', limit: 20 }),
      doubanHot('tv', { tag: '热门', limit: 20 })
    ])
    if (hotMovies) cn.douban_movie_hot = makeList(hotMovies)
    if (hotTvs) cn.douban_tv_hot = makeList(hotTvs)
    if (!hotMovies || !hotTvs) {
      out.degraded = true
      out.notes.push(`douban: ${!hotMovies ? 'movie' : 'tv'} 热门为空`)
    }
  } catch (error) {
    out.degraded = true
    out.notes.push(`douban: ${String(error?.message ?? error)}`)
  }
  if (Object.keys(cn).length) out.markets.cn = cn

  // ---- 采集站热度（short 市场：这些片一定有线路，定位是「可播热度」而非权威榜） ----
  try {
    const vod = await collectVodHeat({
      keys: HEAT_SITE_KEYS,
      // 只有累计 hits 的站也拉进来，它们只参与 all 窗口
      extraKeys: TOTAL_HEAT_SITE_KEYS,
      windows: env.VOD_HEAT_WINDOWS ? env.VOD_HEAT_WINDOWS.split(',') : ['day', 'week', 'month', 'all'],
      pages: Number(env.VOD_HEAT_PAGES) || undefined
    })
    if (Object.keys(vod).length) out.markets.short = { ...vod }
    else {
      out.degraded = true
      out.notes.push('vod-heat: 无可用热度数据')
    }
  } catch (error) {
    out.degraded = true
    out.notes.push(`vod-heat: ${String(error?.message ?? error)}`)
  }

  // ---- 影展 · 冷门佳片（expo 市场 → expo_gems）：04:00 与热榜一起落库，/api/expo-gems 只读库 ----
  try {
    const gems = await collectExpoGems()
    if (gems?.items?.length) {
      out.markets.expo = { expo_gems: gems.items }
    } else {
      out.degraded = true
      out.notes.push('expo-gems: 今日片单为空')
    }
  } catch (error) {
    out.degraded = true
    out.notes.push(`expo-gems: ${String(error?.message ?? error)}`)
  }

  return out
}

/** 供 snapshot.js 把 markets 摊平成落库行。 */
export function flattenForSnapshot(markets, generatedAt) {
  const rows = []
  for (const [market, kinds] of Object.entries(markets ?? {})) {
    for (const [kind, items] of Object.entries(kinds ?? {})) {
      rows.push({ kind, market, payload: makeSnapshotPayload(kind, generatedAt, items), source: kind })
    }
  }
  return rows
}
