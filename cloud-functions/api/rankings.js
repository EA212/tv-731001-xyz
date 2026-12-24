/**
 * GET /api/rankings —— 热榜对外读端点。
 *
 * 读优先：当天快照命中直接返回（snapshot: true）；未命中回源聚合并尽力落库。
 * 定时抓取在每日采集的热榜刷新步骤（agents/expo-collect-orchestrator，GitHub Actions 每日触发）。
 *
 * 兜底由前端负责（拿不到数据就不更新、沿用本地/静态首屏），
 * 所以这里不做多层回落：有快照给快照，没有就回源，回源拿不到就如实返回 degraded。
 * 任一上游失败只标记 degraded，仍返回其余源。
 */

import { collectAllSources } from '../_lib/hot/collect.js'
import { writeSnapshots, readLatestSnapshots } from '../_lib/hot/snapshot.js'
import { cachedJson, etagOf } from '../_lib/http-cache.js'

export async function onRequestGet(context) {
  const env = context.env ?? {}

  const snap = await readLatestSnapshots(env)
  if (snap && Object.keys(snap.markets ?? {}).length) {
    return cachedJson(context.request, {
      generatedAt: snap.generatedAt,
      markets: snap.markets,
      snapshot: true,
      degraded: false
    }, { etag: etagOf('rankings', snap.generatedAt) })
  }

  const agg = await collectAllSources(env)
  const w = await writeSnapshots(env, agg.markets, agg.generatedAt)
  return cachedJson(context.request, {
    ...agg,
    snapshot: false,
    snapshotWritten: w.written,
    snapshotDegraded: w.degraded
  }, { etag: etagOf('rankings', agg.generatedAt) })
}
