/**
 * 影展夜间任务编排（Layer 2）：把 7 个栏目的成稿算出来并落库。
 *
 * 谁调用它：
 * - /api/expo-collect —— 云函数入口（单次上限 120s，所以按栏目拆步骤）；
 * - agents/expo-collect-orchestrator —— 沙箱编排器（单请求可达 30 分钟，不怕冷启动，逐步调 /api/expo-collect）。
 *
 * 步骤之间互不牵连：某一步失败只让它自己保持「未出刊」，其余照常入库。
 */
import { EXPO_KINDS, writeCollectLock, writeExpoIssue } from './issue.js'
import { buildBriefDoc } from './build-brief.js'
import { buildRadarDoc } from './build-radar.js'
import { buildTonightDoc } from './build-tonight.js'
import { buildRatingsDoc } from './build-ratings.js'
import { buildProfileDoc } from './build-profile.js'
import { buildCollectionDoc } from './build-collection.js'
import { buildOnDemandDoc } from './build-ondemand.js'

/** 步骤名 → 构建器。brief/radar 只读库，放最后（等榜单落库后再组合）。 */
const STEPS = [
  { name: 'tonight', kind: EXPO_KINDS.tonight, build: () => buildTonightDoc() },
  { name: 'ratings', kind: EXPO_KINDS.ratings, build: env => buildRatingsDoc(env) },
  { name: 'profile', kind: EXPO_KINDS.profile, build: env => buildProfileDoc(env) },
  { name: 'collection', kind: EXPO_KINDS.collection, build: env => buildCollectionDoc(env) },
  { name: 'ondemand', kind: EXPO_KINDS.ondemand, build: (env, ctx) => buildOnDemandDoc({ env, origin: ctx.origin }) },
  { name: 'brief', kind: EXPO_KINDS.brief, build: env => buildBriefDoc(env) },
  { name: 'radar', kind: EXPO_KINDS.radar, build: env => buildRadarDoc(env) }
]

export const STEP_NAMES = STEPS.map(s => s.name)

/** 解析 ?steps= / body.steps：支持 all 与逗号列表，非法步骤名忽略。 */
export function pickSteps(raw) {
  const list = String(raw ?? 'all').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  if (!list.length || list.includes('all')) return STEPS
  const chosen = STEPS.filter(s => list.includes(s.name))
  return chosen.length ? chosen : STEPS
}

/**
 * 跑一批步骤。
 * 每一步的结果形状固定为 { ok, skipped, ms, error }，调用方可以按同一套字段判断与聚合。
 * @param {object} ctx { env, origin, steps?(选中的步骤对象), skip?(name), onDone?(name, result) }
 * @returns {Promise<Record<string, {ok:boolean, skipped:boolean, ms:number, error:string}>>}
 */
export async function runNightlySteps(ctx = {}) {
  const { env = {}, origin = '', steps = STEPS, skip, onDone } = ctx
  const result = {}
  for (const step of steps) {
    if (skip?.(step.name)) {
      result[step.name] = { ok: false, skipped: true, ms: 0, error: '' }
      continue
    }
    const t0 = Date.now()
    try {
      const doc = await step.build(env, { origin })
      if (!doc) {
        result[step.name] = { ok: false, skipped: false, ms: Date.now() - t0, error: 'empty' }
        continue
      }
      const stored = await writeExpoIssue(env, { kind: step.kind, doc })
      // 只在真的落库成功时上锁：失败的步骤留给下一次定时触发重试
      if (stored) await writeCollectLock(env, step.name)
      result[step.name] = { ok: Boolean(stored), skipped: false, ms: Date.now() - t0, error: stored ? '' : 'write-failed' }
    } catch (error) {
      result[step.name] = { ok: false, skipped: false, ms: Date.now() - t0, error: String(error?.message ?? error) }
    }
    onDone?.(step.name, result[step.name])
  }
  return result
}
