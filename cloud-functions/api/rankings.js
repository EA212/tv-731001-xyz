/**
 * GET /api/rankings —— 热榜对外读端点。
 *
 * 读优先：当天快照命中直接返回（snapshot: true）；未命中回源聚合并尽力落库。
 * 定时抓取在 /api/hot-refresh（edgeone.json schedules 每日触发）。
 *
 * 分层兜底：任何上游失败 → degraded 标记但继续返回；PG 不可用 → 回源仍返回数据。
 */

import { collectAllSources } from '../_lib/hot/collect.js'
import { writeSnapshots, readLatestSnapshots } from '../_lib/hot/snapshot.js'

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

export async function onRequestGet(context) {
  const env = context.env ?? {}

  const snap = await readLatestSnapshots(env)
  if (snap && Object.keys(snap.markets ?? {}).length) {
    return json({
      generatedAt: snap.generatedAt,
      markets: snap.markets,
      snapshot: true,
      degraded: false
    })
  }

  const agg = await collectAllSources(env)
  const w = await writeSnapshots(env, agg.markets, agg.generatedAt)
  return json({
    ...agg,
    snapshot: false,
    snapshotWritten: w.written,
    snapshotDegraded: w.degraded
  })
}
