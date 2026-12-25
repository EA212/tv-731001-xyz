/**
 * agents/expo-collect-orchestrator —— 影展每日采集（Agent 运行时 / 沙箱；路由 POST /expo-collect-orchestrator）
 *
 * 为什么放这里：每日采集要串 7 个栏目的外部取数（TMDb / OMDb / Trakt / TVmaze）加一次片库聚合，
 * 前面还要先刷热榜快照。Cloud Functions 单次上限 120s，Agent 单请求可跑 30 分钟（agents.timeout=1800）。
 *
 * 触发：平台没有「定时调 Agent」的能力（schedules 只能打 Makers Functions、不能带自定义头），
 * 所以由外部定时器 .github/workflows/expo-collect.yml（GitHub Actions，每日 04:20 北京时间，
 * 也可手动 workflow_dispatch）发来：
 *   POST /expo-collect-orchestrator
 *   Makers-Conversation-Id: expo-daily-collect      （Agent 路由必带，缺失/不合法平台直接 400）
 *   x-collect-token: <token>                        （鉴权）
 *   {"steps":"all"}                                 （可选，缺省 all）
 *
 * 鉴权：token 以份额存储（npm run key:rotate:collect 由 scripts/generate-key-shares.js 生成），
 * 与 TMDb 密钥同一套还原算法，仓库里没有明文；请求头与还原值做常量时间比较。
 * 公开仓库里份额可被还原，所以它只是第一道筛，真正兜底的是下面的 PG 状态闸。
 *
 * 限流 / 幂等（状态存 PG hot_snapshot，market='expo'）：
 *   - 今天想要的栏目都已出刊            → 200 skipped（一天最多一次有效采集，天然间隔一天）
 *   - 今天有 expo_run 标记且 startedAt 不足 30 分钟、还没 finishedAt → 429 running
 *   - 最近一次尝试不是 completed 且 finishedAt 不足 30 分钟            → 429 cooldown
 *   - 通过 → 先写 startedAt 标记 → 非重试场次先刷热榜快照 → 本进程内顺序跑 7 个缺失栏目 → 写 finishedAt
 *
 * 没有云函数参与：构建器直接从 cloud-functions/_lib 共享库导入，写库走同一个 pg 适配层。
 *
 * 运行时契约（别再改回 Web Request 写法，官方 @edgeone/types 的 AgentContextRequest 写得很明确）：
 *   Agent 的 context.request 是普通对象 —— headers 是键全小写的 Record（没有 headers.get()），
 *   body 已由平台按 Content-Type 解析好（没有 request.json()），另有 query / url / signal 字段；
 *   云函数（Node Functions）那边才是「增强版 Web Request」。读头/取体一律走下面的 headerOf / bodyOf。
 */
import { deriveKeyFromShares } from '../../cloud-functions/_lib/key-shares.js'
import { SEED_A, SHARE_A, SEED_B, SHARE_B } from '../../cloud-functions/_lib/collect-shares.js'
import { readLatestExpoRun, readTodayPublishedKinds, writeExpoRunState } from '../../cloud-functions/_lib/expo/issue.js'
import { pickSteps, runNightlySteps } from '../../cloud-functions/_lib/expo/nightly.js'
import { refreshHotSnapshots } from '../../cloud-functions/_lib/hot/refresh.js'
import { ymd } from '../../cloud-functions/_lib/expo.js'

/** 进行中标记 / 失败后冷却时长：30 分钟内不重复开跑（防重试风暴、防双站同时跑）。 */
const RUN_LOCK_MS = 30 * 60_000
const TOKEN_HEADER = 'x-collect-token'
const RESPONSE_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }

/** 还原影展采集 token（32 位 hex）。份额不匹配时 deriveKeyFromShares 会抛错，宁可失败不发请求。 */
function deriveCollectToken() {
  return deriveKeyFromShares({
    seedA: SEED_A,
    shareA: SHARE_A,
    seedB: SEED_B,
    shareB: SHARE_B,
    length: 32,
    label: 'EXPO_COLLECT'
  })
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/**
 * 读请求头：Agent 运行时的 context.request 是普通对象（`headers: Record<string,string>`，键全小写），
 * 不是云函数那种增强版 Web Request，所以没有 headers.get()。
 * 这里两种形态都认，避免哪天这段逻辑被搬回云函数又踩一遍。
 */
function headerOf(request, name) {
  const headers = request?.headers
  if (!headers) return ''
  if (typeof headers.get === 'function') return String(headers.get(name) ?? '')
  return String(headers[String(name).toLowerCase()] ?? '')
}

/**
 * 读请求体：Agent 运行时平台已按 Content-Type 解析好（`request.body`），也没有 request.json()；
 * 标准 Request / 云函数形态才需要自己 json()。三者都兼容。
 */
async function bodyOf(request) {
  const raw = request?.body
  if (raw && typeof raw === 'object') return raw
  if (typeof raw === 'string' && raw) {
    try {
      return JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (typeof request?.json === 'function') {
    try {
      return await request.json()
    } catch {
      return null
    }
  }
  return null
}

/** 所有分支共用的响应体形状：{ ok, outcome, at, steps, skipped, reason, hot, retryAfter }。 */
function result(ok, outcome, extra = {}) {
  return {
    ok,
    outcome,
    at: new Date().toISOString(),
    steps: {},
    skipped: [],
    reason: '',
    hot: null,
    retryAfter: 0,
    ...extra
  }
}

function reply(status, body, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...RESPONSE_HEADERS, ...headers } })
}

/** @param {any} context Agent 运行时注入：request / env / store / tools */
export async function onRequest(context) {
  const env = context.env ?? {}
  const request = context.request

  // ---- 1) 鉴权：份额还原 token ↔ 请求头常量时间比较 ----
  let expected = ''
  try {
    expected = deriveCollectToken()
  } catch {
    return reply(500, result(false, 'error', { reason: 'token-shares-invalid' }))
  }
  const given = headerOf(request, TOKEN_HEADER).trim()
  if (!given || !safeEqual(given, expected)) {
    return reply(401, result(false, 'unauthorized', { reason: 'bad-token' }))
  }

  // ---- 2) 参数 + 当日出刊状态（一次查询） ----
  const body = await bodyOf(request)
  const url = new URL(request.url)
  const origin = url.origin
  const wanted = pickSteps(String(body?.steps ?? request.query?.steps ?? url.searchParams.get('steps') ?? 'all'))

  const now = Date.now()
  const today = ymd()

  const published = await readTodayPublishedKinds(env, today)
  if (published === null) {
    return reply(503, result(false, 'state-unavailable', { reason: 'cannot-read-published' }))
  }

  const missing = wanted.filter(step => !published.has(step.kind))
  if (missing.length === 0) {
    const steps = Object.fromEntries(wanted.map(step => [step.name, { ok: false, skipped: true, ms: 0, error: '' }]))
    return reply(200, result(true, 'skipped', { steps, skipped: wanted.map(step => step.name), reason: 'already-published' }))
  }

  // ---- 3) 运行标记：进行中 → 429 running；上次失败未冷却 → 429 cooldown ----
  const last = await readLatestExpoRun(env)
  if (last?.startedAt && !last.finishedAt) {
    const age = now - Date.parse(last.startedAt)
    if (Number.isFinite(age) && age >= 0 && age < RUN_LOCK_MS) {
      const wait = Math.max(1, Math.ceil((RUN_LOCK_MS - age) / 1000))
      return reply(429, result(false, 'running', { reason: 'in-progress', retryAfter: wait }), { 'Retry-After': String(wait) })
    }
  }
  if (last?.finishedAt && last?.outcome && last.outcome !== 'completed') {
    const age = now - Date.parse(last.finishedAt)
    if (Number.isFinite(age) && age >= 0 && age < RUN_LOCK_MS) {
      const wait = Math.max(1, Math.ceil((RUN_LOCK_MS - age) / 1000))
      return reply(429, result(false, 'cooldown', { reason: `last-${last.outcome}`, retryAfter: wait }), { 'Retry-After': String(wait) })
    }
  }

  // ---- 4) 占位：写 startedAt（同一天一行，覆盖今天旧标记） ----
  const startedAt = new Date(now).toISOString()
  const marked = await writeExpoRunState(env, {
    date: today,
    doc: { date: today, startedAt, finishedAt: '', outcome: '', steps: {} }
  })
  if (!marked) {
    return reply(503, result(false, 'state-unavailable', { reason: 'cannot-write-run-marker' }))
  }

  // ---- 5) 首轮（还没任何栏目出刊）先刷热榜快照；重试场次不重复刷 ----
  let hot = null
  if (!wanted.some(step => published.has(step.kind))) {
    try {
      const r = await refreshHotSnapshots(env)
      hot = { written: r.written, count: r.count, degraded: r.degraded || r.snapshotDegraded, notes: r.notes }
    } catch (error) {
      hot = { written: false, count: 0, degraded: true, notes: [String(error?.message ?? error)] }
    }
  }

  // ---- 6) 本进程内顺序跑缺失栏目（已出刊的跳过；失败的不会被记锁，留给下一轮补） ----
  const alreadyNames = wanted.filter(step => published.has(step.kind)).map(step => step.name)
  const steps = await runNightlySteps({
    env,
    origin,
    steps: wanted,
    skip: name => alreadyNames.includes(name)
  })

  const names = Object.keys(steps)
  const done = names.filter(name => steps[name].ok)
  const failed = names.filter(name => !steps[name].ok && !steps[name].skipped)
  const ok = failed.length === 0
  const outcome = ok ? 'completed' : done.length > 0 ? 'partial' : 'failed'

  // 收尾写 finishedAt + outcome（写失败不改变本次结果，最坏是下一轮少一层冷却）
  await writeExpoRunState(env, {
    date: today,
    doc: { date: today, startedAt, finishedAt: new Date().toISOString(), outcome, steps }
  })

  return reply(ok ? 200 : 502, result(ok, outcome, {
    steps,
    skipped: alreadyNames,
    reason: ok ? '' : 'step-failed',
    hot
  }))
}
