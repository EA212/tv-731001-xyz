/**
 * GET /api/hot-refresh —— 定时任务入口（edgeone.json schedules 每日触发）。
 *
 * 职责：回源聚合 → 写 hot_snapshot 快照 → 清理过期快照。
 * 幂等：同一天重复执行会按主键 upsert 覆盖；清理失败不影响写入。
 *
 * 也起到 PG 保活作用：每天必写一次库，压住免费版 7 天空闲暂停阈值。
 */

import { collectAllSources } from '../_lib/hot/collect.js'
import { writeSnapshots, cleanupSnapshots } from '../_lib/hot/snapshot.js'
import { pruneMirror } from '../_lib/store-cache.js'

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

export async function onRequestGet(context) {
  const env = context.env ?? {}
  const agg = await collectAllSources(env)
  const w = await writeSnapshots(env, agg.markets, agg.generatedAt)

  let cleaned = null
  try {
    cleaned = await cleanupSnapshots(env, { keepDays: 30 })
  } catch {
    // 清理失败不影响结果
  }

  // 接口镜像（market='cache'）只保 24 小时有用，过期行在采集时顺手删掉
  let pruned = null
  try {
    pruned = await pruneMirror(env)
  } catch {
    // 同上，删不掉也不影响出刊
  }

  return json({
    ok: true,
    at: agg.generatedAt,
    written: w.written,
    snapshotDegraded: w.degraded,
    degraded: agg.degraded,
    notes: agg.notes,
    cleaned,
    pruned
  })
}
