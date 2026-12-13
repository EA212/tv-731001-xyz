/**
 * POST /api/bench —— 对比白名单里各模型的首包延迟（TTFT）。
 *
 * 口径按业界压测的通行做法，而不是「点一下看感觉」：
 * 1. 用流式请求量「请求发出 → 第一个文本增量到达」，非流式的 total 里混着整段生成；
 * 2. 每个模型先跑一次不记分的预热，替掉 TLS 握手与网关首次调度的冷启动开销；
 * 3. 正式采样 3 次取中位数，单次异常（抖动、限流）不至于把结论带偏；
 * 4. temperature 0、固定 prompt、固定 max_tokens，且每次带随机编号，
 *    避免命中 prompt 缓存把首包测得偏快；
 * 5. 拿到第一个增量立刻断开，剩下的 token 不生成、不计费。
 *
 * 各模型并行起跑、单个模型内部串行采样：并行是为了快，串行是为了不自我争抢。
 * 只回 id、模型串与毫秒数，不回传任何密钥。
 */

import { GATEWAY, MODEL_KEY_ENV, PROVIDERS, resolveProvider } from '../_lib/models.js'

/** 预热 1 次 + 采样 3 次：再多只是重复，再少分不清抖动和真实差距。 */
const WARMUP_RUNS = 1
const SAMPLE_RUNS = 3
/** 单次 8 秒还没吐字，就当这个模型当前不可用，不拖住整轮测速。 */
const ATTEMPT_TIMEOUT = 8_000
/** 整轮预算：预热 + 采样都受它约束，到点就用手上已有的样本出结果。 */
const BUDGET = 25_000
const MAX_MODELS = 8
const MAX_BODY_BYTES = 1024
const MAX_TOKENS = 256

const BENCH_PROMPT = (nonce) => `【编号 ${nonce}】用一句话介绍黑泽明的电影风格。`

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

/** 中位数：偶数个样本取中间两个的均值，比平均值更抗单次抖动。 */
function median(values) {
  if (!values.length) return null
  const sorted = values.slice().sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2)
}

const nonce = () => Math.random().toString(36).slice(2, 8)

/**
 * 跑一次，返回首包毫秒数；失败抛错，由调用方决定是重试还是记为该模型不可用。
 * 拿到首个文本增量就 break——SDK 会在 break 时中止底层请求。
 */
async function measureOnce(client, providerId, skipThinking = false) {
  const provider = PROVIDERS[providerId]
  const params = {
    model: provider.model,
    temperature: 0,
    max_tokens: MAX_TOKENS,
    stream: true,
    messages: [{ role: 'user', content: BENCH_PROMPT(nonce()) }]
  }
  if (provider.thinking && !skipThinking) params.thinking = provider.thinking

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT)
  const startedAt = performance.now()

  try {
    const stream = await client.chat.completions.create(params, { signal: controller.signal })
    for await (const chunk of stream) {
      const delta = chunk?.choices?.[0]?.delta
      // 思维链也算首包：字节开始流动，用户就不再盯着空白。
      if (delta?.content || delta?.reasoning_content) return performance.now() - startedAt
    }
    return null // 流正常结束但一个文本增量都没有，等同于超时
  } finally {
    clearTimeout(timer)
  }
}

/** 个别模型不认 thinking 字段，400 时去掉重跑一次；记住结论，后续样本不再重复试错。 */
async function measureWithFallback(client, providerId, state) {
  try {
    return await measureOnce(client, providerId, state.skipThinking)
  } catch (error) {
    if (error?.status !== 400 || !PROVIDERS[providerId].thinking) throw error
    state.skipThinking = true
    return measureOnce(client, providerId, true)
  }
}

async function benchModel(client, providerId, deadline) {
  const provider = PROVIDERS[providerId]
  const state = { skipThinking: false }
  const samples = []
  let lastError = ''

  for (let i = 0; i < WARMUP_RUNS + SAMPLE_RUNS && Date.now() < deadline; i++) {
    try {
      const ttft = await measureWithFallback(client, providerId, state)
      if (i >= WARMUP_RUNS && ttft != null) samples.push(Math.round(ttft))
    } catch (error) {
      lastError = String(error?.message ?? error).slice(0, 120)
      // 预热就失败（缺 key、模型未开通）说明这条链路整体不可用，不必再采样
      if (i < WARMUP_RUNS) break
    }
  }

  if (!samples.length) {
    return { id: providerId, model: provider.model, ok: false, ttft: null, samples: [], error: lastError || '超时' }
  }
  return {
    id: providerId,
    model: provider.model,
    ok: true,
    ttft: median(samples),
    min: Math.min(...samples),
    samples,
    error: ''
  }
}

export async function onRequestPost(context) {
  const request = context.request

  const declared = Number.parseInt(request.headers.get('content-length') ?? '', 10)
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return json({ error: '请求体过大' }, 413)
  }

  let payload = null
  try {
    payload = await request.json()
  } catch {
    payload = null // 不带 body 视为「测全部」，不算错误
  }

  const requested = Array.isArray(payload?.models) ? payload.models.slice(0, MAX_MODELS) : []
  const ids = requested.length
    ? [...new Set(requested.map(resolveProvider))]
    : Object.keys(PROVIDERS)

  const key = context?.env?.[MODEL_KEY_ENV] ?? ''
  if (!key) return json({ error: '当前环境还没有配置模型密钥' }, 503)

  const { default: OpenAI } = await import('openai')
  // 一个 client 复用连接：同一网关、同一把 key，连池共享，避免每模型各建一次 TCP/TLS。
  const client = new OpenAI({ apiKey: key, baseURL: GATEWAY, timeout: ATTEMPT_TIMEOUT, maxRetries: 0 })
  const deadline = Date.now() + BUDGET

  const results = await Promise.all(ids.map(id => benchModel(client, id, deadline)))
  return json({ results, at: Date.now() })
}
