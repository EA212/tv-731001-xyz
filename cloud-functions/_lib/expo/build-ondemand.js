/**
 * B2《可播热度周报》成稿构建（Layer 2）。
 *
 * - fresh / mostWired：调站内已有的片库分页接口 /api/library?type=latest（首页搜索那套聚合逻辑原样复用，这里只调用不修改）；
 * - heatAll：当日快照的 short.vod_all_hot；
 * - stats：本页收录数、多站同播数（≥3 条线路）、平均线路数。
 *
 * 聚合搜索是重活（要并行走完采集站列表），所以只在夜间跑一次并落库，读者端不再触发。
 */
import { posterUrl, ymd } from '../expo.js'
import { readSnapshot } from '../hot/snapshot.js'

const FRESH_LIMIT = 14
const WIRED_LIMIT = 10
const HEAT_LIMIT = 12
const LIBRARY_TIMEOUT_MS = 90_000

const parseRemarks = raw => {
  const label = String(raw ?? '').trim()
  if (!label) return { state: 'unknown', label: '', episode: 0 }
  if (/完结|全集|全\s*\d+\s*集/.test(label)) return { state: 'complete', label, episode: 0 }
  const ep = /(?:更新至?|更至|已更新)\s*第?\s*(\d+)\s*集/.exec(label)
  if (ep) return { state: 'updating', label, episode: Number(ep[1]) }
  if (/TC|TS|枪版|抢先|清晰|HD|BD|1080|4K/i.test(label)) return { state: 'quality', label, episode: 0 }
  return { state: 'other', label, episode: 0 }
}

export async function buildOnDemandDoc({ env = {}, origin = '' } = {}) {
  let degraded = false
  let stats = { total: 0, multi: 0, avgSources: 0 }
  let fresh = []
  let mostWired = []

  if (origin) {
    try {
      const res = await fetch(`${origin}/api/library?type=latest&pg=1`, {
        signal: AbortSignal.timeout(LIBRARY_TIMEOUT_MS),
        headers: { Accept: 'application/json' }
      })
      const data = res.ok ? await res.json() : null
      const items = (Array.isArray(data?.list) ? data.list : []).map(it => {
        const sources = Array.isArray(it.sources) ? it.sources : []
        return {
          name: String(it.name ?? '').trim(),
          year: String(it.year ?? ''),
          area: String(it.area ?? ''),
          genre: String(it.genre ?? ''),
          score: Math.round((Number.parseFloat(it.score) || 0) * 10) / 10,
          remarks: String(it.remarks ?? ''),
          remark: parseRemarks(it.remarks),
          overview: String(it.overview ?? ''),
          poster: String(it.pic ?? ''),
          sources: sources.length,
          sites: sources.slice(0, 4).map(s => s.site_name).filter(Boolean)
        }
      }).filter(it => it.name)
      const total = items.length
      stats = {
        total,
        multi: items.filter(it => it.sources >= 3).length,
        avgSources: total ? Math.round((items.reduce((sum, it) => sum + it.sources, 0) / total) * 10) / 10 : 0
      }
      fresh = items.slice(0, FRESH_LIMIT)
      mostWired = [...items]
        .sort((a, b) => b.sources - a.sources || b.score - a.score || b.year.localeCompare(a.year))
        .slice(0, WIRED_LIMIT)
    } catch {
      degraded = true
    }
  } else {
    degraded = true
  }

  const snap = await readSnapshot(env, { date: ymd(), kind: 'vod_all_hot', market: 'short', timeoutMs: 15_000 })
  const heatAll = (Array.isArray(snap?.items) ? snap.items : []).slice(0, HEAT_LIMIT).map(it => ({
    rank: Number(it.rank) || 0,
    title: String(it.title ?? '').trim(),
    year: String(it.year ?? ''),
    poster: posterUrl(it.poster, 'w185'),
    heat: Number(it.heat) || 0
  })).filter(it => it.title)

  if (!fresh.length && !heatAll.length) return null

  return {
    generatedAt: new Date().toISOString(),
    degraded,
    fresh,
    mostWired,
    heatAll,
    stats
  }
}
