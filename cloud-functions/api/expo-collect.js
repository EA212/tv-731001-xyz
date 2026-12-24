/**
 * GET|POST /api/expo-collect —— 影展每日采集入口（唯一写「影展成稿」的地方）。
 *
 * 参数：
 * - steps：要跑哪些栏目，逗号分隔或 all（tonight / ratings / profile / collection / ondemand / brief / radar）
 * - force：1 = 忽略 30 分钟限频锁，强制重算
 * - mode=agent：把整轮任务派给沙箱编排器（agents/expo-collect-orchestrator，单请求可跑 30 分钟）
 *
 * 返回体所有分支共用同一形状：{ ok, outcome, at, steps, skipped, dispatch }
 * - ok：本次调用是否成功（同步跑 = 没有被跳过的步骤全部成功，或全部被跳过；派发 = 编排器已受理）
 * - outcome：completed / partial / failed / skipped / dispatched / dispatch_failed
 * - steps：{ 步骤名: { ok, skipped, ms, error } }，派发分支为空对象
 * - skipped：被跳过的步骤名列表
 * - dispatch：仅 mode=agent 有值，{ ok, status, ms, error }；其余分支为 null
 *
 * 鉴权：这个路径要给 edgeone.json 的 schedules 打，而 schedule 不能带自定义头，
 * 所以默认靠「幂等 + 30 分钟限频锁」兜住重复触发；若配置了 env.COLLECT_TOKEN，则必须带 ?token= 才放行。
 */
import { json } from '../_lib/expo.js'
import { COLLECT_LOCK_MS, hasExpoIssueToday, readCollectLock } from '../_lib/expo/issue.js'
import { pickSteps, runNightlySteps } from '../_lib/expo/nightly.js'

const ORCHESTRATOR_PATH = '/expo-collect-orchestrator'
const ORCHESTRATOR_CONVERSATION = 'expo-collect-orchestrator'
const DISPATCH_WAIT_MS = 1_500

/** 统一出口：成功 200、失败 502，响应体六个字段在所有分支里都存在。 */
function respond({ ok, outcome, steps = {}, skipped = [], dispatch = null }) {
  return json({ ok, outcome, at: new Date().toISOString(), steps, skipped, dispatch }, ok ? 200 : 502)
}

export async function onRequestGet(context) {
  const env = context.env ?? {}
  const url = new URL(context.request.url)
  const origin = url.origin
  // schedules 只能带 JSON body（payload 字段），不能带自定义头 —— 参数优先取 body，再退回 query
  const body = context.request.method === 'POST'
    ? await context.request.json().catch(() => null)
    : null
  const arg = name => String(body?.[name] ?? url.searchParams.get(name) ?? '')

  const secret = env.COLLECT_TOKEN ?? ''
  if (secret && arg('token') !== secret) {
    return json({ error: 'unauthorized' }, 401)
  }

  // 派发给沙箱编排器：定时任务只需要"把活交出去"，长等待由编排器扛
  if (arg('mode') === 'agent') {
    const t0 = Date.now()
    const job = fetch(origin + ORCHESTRATOR_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Makers-Conversation-Id': ORCHESTRATOR_CONVERSATION },
      body: JSON.stringify({ steps: arg('steps') || 'all' })
    }).then(async res => {
      let error = ''
      if (!res.ok) {
        const text = (await res.text().catch(() => '')).trim()
        // 网关/运行时返回的 JSON 错误体留着方便排查；HTML 错误页只留状态码
        error = /^[\[{]/.test(text) ? text.slice(0, 300) : `HTTP ${res.status}`
      }
      return { ok: res.ok, status: res.status, error }
    }).catch(error => ({ ok: false, status: 0, error: String(error?.message ?? error) }))

    if (typeof context.waitUntil === 'function') {
      context.waitUntil(job)
      return respond({ ok: true, outcome: 'dispatched', dispatch: { ok: true, status: 0, ms: Date.now() - t0, error: '' } })
    }
    // 运行时不支持 waitUntil 时最多等一小会儿，让编排器有机会接到
    const settled = await Promise.race([
      job,
      new Promise(resolve => setTimeout(() => resolve({ ok: false, status: 0, error: 'timeout' }), DISPATCH_WAIT_MS))
    ])
    const dispatch = { ok: settled.ok, status: settled.status, ms: Date.now() - t0, error: settled.error }
    return respond({ ok: dispatch.ok, outcome: dispatch.ok ? 'dispatched' : 'dispatch_failed', dispatch })
  }

  const wanted = pickSteps(arg('steps') || 'all')
  const force = arg('force') === '1'
  const skipped = new Set()
  if (!force) {
    // 当天已出刊 或 30 分钟内刚跑过 → 跳过；失败的栏目不会被记为「已出刊」，下一轮定时触发会自动重试
    const now = Date.now()
    const flags = await Promise.all(wanted.map(async step => {
      const [published, lockedAt] = await Promise.all([
        hasExpoIssueToday(env, step.kind),
        readCollectLock(env, step.name)
      ])
      return published || (lockedAt > 0 && now - lockedAt < COLLECT_LOCK_MS)
    }))
    wanted.forEach((step, i) => { if (flags[i]) skipped.add(step.name) })
  }

  const steps = await runNightlySteps({ env, origin, steps: wanted, skip: name => skipped.has(name) })
  const names = Object.keys(steps)
  const skippedNames = names.filter(name => steps[name].skipped)
  const done = names.filter(name => steps[name].ok)
  const failed = names.filter(name => !steps[name].ok && !steps[name].skipped)
  const ok = failed.length === 0
  const outcome = skippedNames.length === names.length
    ? 'skipped'
    : failed.length === 0
      ? 'completed'
      : done.length > 0
        ? 'partial'
        : 'failed'
  return respond({ ok, outcome, steps, skipped: skippedNames })
}

export const onRequestPost = onRequestGet
