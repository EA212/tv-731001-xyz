/**
 * POST /api/bench —— 各模型「发一句话 → 整段回完」要多久。
 *
 * 口径跟真实策展一致：非流式，一次请求，关掉思维链，短回复。
 * 策展接口本身不传 stream，前端要等整段 JSON 回完才渲染，
 * 所以这里不量首包（首包用户根本看不见），量的是完整往返耗时。
 *
 * 每个模型只发一次、模型之间串行：策展一次也只发一次请求，
 * 反复并发只会撞上厂商的并发限额，把「排队」误测成「模型慢」。
 * 只回 id、模型串与毫秒数，不回传任何密钥。
 */

import { PROVIDERS, resolveProvider } from '../_lib/models.js'
import { channelOf, createClient, keyOf, requestModel } from '../_lib/upstream.js'

/** 单次 15 秒还没回完，就当这个模型当前不可用，不拖住后面的模型。 */
const ATTEMPT_TIMEOUT = 15_000
/** 整轮预算：串行测完六七个模型的上限，到点就把没轮到的标成未测。 */
const BUDGET = 45_000
const MAX_MODELS = 8
const MAX_BODY_BYTES = 1024
/** 同一家厂商连打会撞账户级速率限制（429/1302），两次测量之间留出间隔。 */
const SPACING = 1200
/** 只要一句话，跟真实使用一样短；回复越长总耗时越不可比。 */
const MAX_TOKENS = 128

/** 跟真实使用一样：给一个字，让它短答。 */
const TOPICS = ['雨', '夜', '海', '雪', '风', '灯']
const benchPrompt = () =>
  `用一句话推荐一部和「${TOPICS[Math.floor(Math.random() * TOPICS.length)]}」气质相近的电影，只写片名和一句理由。`

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

/**
 * 把 SDK 的错误拆开：状态码、错误类型、上游原始 body、请求 id。
 * 网关经常只回一句「Provider network request failed」，
 * 真正原因（key 没绑、模型没开通、上游 429）藏在上游 body 里。
 */
const message = error => {
  if (error?.name === 'AbortError' || /abort|timeout/i.test(String(error?.message ?? ''))) return '超时未响应'

  const parts = []
  if (error?.status) parts.push(`HTTP ${error.status}`)
  if (error?.type) parts.push(String(error.type))
  if (error?.code) parts.push(String(error.code))
  if (error?.message) parts.push(String(error.message))

  try {
    const body = error?.error ?? error?.cause
    if (body) {
      const text = typeof body === 'string' ? body : JSON.stringify(body)
      if (text && text !== '{}') parts.push(text)
    }
  } catch {
    // 序列化失败就只保留状态码与 message，不影响测速本身
  }

  if (error?.request_id) parts.push(`rid=${error.request_id}`)
  return (parts.join(' · ') || String(error)).slice(0, 240)
}

/** 跑一次，返回完整往返的毫秒数；没产出任何文本视为失败。 */
async function measureOnce(client, providerId, prompt, skipThinking = false) {
  const provider = PROVIDERS[providerId]
  const params = {
    model: requestModel(provider),
    temperature: 0.8,
    max_tokens: MAX_TOKENS,
    messages: [{ role: 'user', content: prompt }]
  }
  if (provider.thinking && !skipThinking) params.thinking = provider.thinking

  const startedAt = performance.now()
  const completion = await client.chat.completions.create(params, {
    signal: AbortSignal.timeout(ATTEMPT_TIMEOUT)
  })
  const reply = completion?.choices?.[0]?.message
  if (!reply?.content && !reply?.reasoning_content) return null
  return Math.round(performance.now() - startedAt)
}

/**
 * 个别模型不认 thinking 字段，400 时去掉重发一次——这是参数兜底，不是重复采样。
 * 重发用同一句话，两次请求除 thinking 外完全一致，耗时才可比。
 */
async function measureWithFallback(client, providerId, prompt) {
  try {
    return await measureOnce(client, providerId, prompt)
  } catch (error) {
    if (error?.status !== 400 || !PROVIDERS[providerId].thinking) throw error
    return measureOnce(client, providerId, prompt, true)
  }
}

async function benchModel(providerId, env, deadline) {
  const provider = PROVIDERS[providerId]
  const base = { id: providerId, model: requestModel(provider), ok: false, latency: null, error: '' }

  if (Date.now() >= deadline) return { ...base, error: '超出本轮时间预算，未测' }
  if (!keyOf(providerId, env)) return { ...base, error: `未配置 ${channelOf(providerId).keyEnv}` }

  try {
    const client = await createClient(providerId, env, {
      timeout: ATTEMPT_TIMEOUT,
      maxRetries: 0
    })
    const latency = await measureWithFallback(client, providerId, benchPrompt())
    if (latency == null) return { ...base, error: '没有返回任何内容' }
    return { ...base, ok: true, latency }
  } catch (error) {
    return { ...base, error: message(error) }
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

  const deadline = Date.now() + BUDGET

  // 串行：一次只打一个模型，不触发厂商的并发限额，也让每个数字都干净。
  const results = []
  let prevChannel = ''
  for (const id of ids) {
    const channel = PROVIDERS[id].channel
    if (prevChannel && channel === prevChannel && channel === 'zhipu') {
      await new Promise(resolve => setTimeout(resolve, SPACING))
    }
    results.push(await benchModel(id, context?.env, deadline))
    prevChannel = channel
  }

  return json({ results, at: Date.now() })
}
