/**
 * GET /api/expo-ondemand —— B2《可播热度周报》：采集站视角的「真能看」专栏。
 *
 * - fresh / mostWired：直接复用片库分页接口（/api/expo 内部调用 library 云函数，type=latest 第 1 页），
 *   拿到跨站合并后的 60 部片与每部的 sources（线路数）/ 更新备注 / 简介；
 * - heatAll：来自今日快照的 short.vod_all_hot（采集站累计热度榜）；
 * - stats：本页收录数、多站同播数（≥3 条线路）、平均线路数。
 */
import { onRequestGet as libraryLatestGet } from './library.js'
import { json, posterUrl, readSnapshotWithDate } from '../_lib/expo.js'

const FRESH_LIMIT = 14
const WIRED_LIMIT = 10
const HEAT_LIMIT = 12

const parseRemarks = raw => {
  const label = String(raw ?? '').trim()
  if (!label) return { state: 'unknown', label: '', episode: 0 }
  if (/完结|全集|全\s*\d+\s*集/.test(label)) return { state: 'complete', label, episode: 0 }
  const ep = /(?:更新至?|更至|已更新)\s*第?\s*(\d+)\s*集/.exec(label)
  if (ep) return { state: 'updating', label, episode: Number(ep[1]) }
  if (/TC|TS|枪版|抢先|清晰|HD|BD|1080|4K/i.test(label)) return { state: 'quality', label, episode: 0 }
  return { state: 'other', label, episode: 0 }
}

export async function onRequestGet(context) {
  const env = context.env ?? {}
  let degraded = false
  let stats = { total: 0, multi: 0, avgSources: 0 }
  let fresh = []
  let mostWired = []

  try {
    const response = await libraryLatestGet({
      request: new Request('http://internal/api/library?type=latest&pg=1'),
      env,
      params: {}
    })
    if (response?.ok) {
      const data = await response.json()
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
      const multi = items.filter(it => it.sources >= 3).length
      const avgSources = total ? Math.round((items.reduce((sum, it) => sum + it.sources, 0) / total) * 10) / 10 : 0
      stats = { total, multi, avgSources }
      fresh = items.slice(0, FRESH_LIMIT)
      mostWired = [...items]
        .sort((a, b) => b.sources - a.sources || b.score - a.score || b.year.localeCompare(a.year))
        .slice(0, WIRED_LIMIT)
    } else {
      degraded = true
    }
  } catch {
    degraded = true
  }

  const snap = await readSnapshotWithDate(env)
  const heatAll = (snap?.markets?.short?.vod_all_hot ?? []).slice(0, HEAT_LIMIT).map(it => ({
    rank: Number(it.rank) || 0,
    title: String(it.title ?? '').trim(),
    year: String(it.year ?? ''),
    poster: posterUrl(it.poster, 'w185'),
    heat: Number(it.heat) || 0
  })).filter(it => it.title)

  if (!fresh.length && !heatAll.length) return json({ error: '片库和热榜暂时都没响应，稍后再试' }, 503)

  return json({
    generatedAt: new Date().toISOString(),
    degraded,
    fresh,
    mostWired,
    heatAll,
    stats
  })
}
