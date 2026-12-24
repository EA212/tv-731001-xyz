/**
 * GET|POST /api/expo-collect —— 影展夜间采集入口（唯一写「影展成稿」的地方）。
 *
 * 参数：
 * - steps：要跑哪些栏目，逗号分隔或 all（tonight / ratings / profile / collection / ondemand / brief / radar）
 * - force：1 = 忽略 30 分钟限频锁，强制重算
 * - mode=agent：把整轮任务派给沙箱（agents/expo-nightly，单请求可跑 30 分钟），本函数立即返回
 *
 * 鉴权：这个路径要给 edgeone.json 的 schedules 打，而 schedule 不能带自定义头，
 * 所以默认靠「幂等 + 30 分钟限频锁」兜住重复触发；若配置了 env.COLLECT_TOKEN，则必须带 ?token= 才放行。
 */
import { json } from '../_lib/expo.js'
import { COLLECT_LOCK_MS, hasExpoIssueToday, readCollectLock } from '../_lib/expo/issue.js'
import { pickSteps, runNightlySteps } from '../_lib/expo/nightly.js'

const AGENT_PATH = '/expo-nightly'
const AGENT_CONVERSATION = 'expo-nightly-cron'
const DISPATCH_WAIT_MS = 1_500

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

  // 派发给沙箱：定时任务只需要"把活交出去"，长等待由沙箱扛
  if (arg('mode') === 'agent') {
    const job = fetch(origin + AGENT_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Makers-Conversation-Id': AGENT_CONVERSATION },
      body: JSON.stringify({ steps: arg('steps') || 'all' })
    }).then(async res => ({ status: res.status, body: await res.text().catch(() => '') })).catch(error => ({ error: String(error?.message ?? error) }))
    if (typeof context.waitUntil === 'function') {
      context.waitUntil(job)
      return json({ ok: true, dispatched: 'agent', waitUntil: true, at: new Date().toISOString() })
    }
    // 运行时不支持 waitUntil 时最多等一小会儿，让沙箱有机会接到
    const outcome = await Promise.race([job, new Promise(resolve => setTimeout(() => resolve({ timeout: true }), DISPATCH_WAIT_MS))])
    return json({ ok: true, dispatched: 'agent', waitUntil: false, outcome, at: new Date().toISOString() })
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
  const done = Object.entries(steps).filter(([, r]) => r.ok).map(([name]) => name)
  return json({
    ok: done.length > 0 || skipped.size > 0,
    at: new Date().toISOString(),
    skipped: [...skipped],
    steps
  }, done.length || skipped.size === wanted.length ? 200 : 502)
}

export const onRequestPost = onRequestGet
