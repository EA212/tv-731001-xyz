/**
 * 每日热榜刷新（Layer 2）：回源聚合 → 写 hot_snapshot 快照 → 清理过期快照 → 顺手清接口镜像。
 *
 * 原来挂在 /api/hot-refresh 云函数 + edgeone.json schedules（04:00），
 * 但 schedules 在免费版并不可靠，且云函数单次上限 120s；
 * 现在由 agents/expo-collect-orchestrator（GitHub Actions 每日外部触发）作为第一件事同步执行，
 * 随后再算 7 个影展栏目（brief / radar 需要今天的快照）。
 *
 * 幂等：同一天重复执行按主键 upsert 覆盖；清理/剪枝失败不影响主流程。
 * 也起 PG 保活作用：每天必写一次库，压住免费版 7 天空闲暂停阈值。
 */
import { collectAllSources } from './collect.js'
import { writeSnapshots, cleanupSnapshots } from './snapshot.js'
import { pruneMirror } from '../store-cache.js'

export async function refreshHotSnapshots(env = {}) {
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

  return {
    at: agg.generatedAt,
    written: Boolean(w.written),
    count: w.count,
    snapshotDegraded: w.degraded,
    degraded: agg.degraded,
    notes: agg.notes,
    cleaned,
    pruned
  }
}
