/**
 * POST /api/bench —— 设置里「测速」的服务端实现（只测白名单两模型）。
 *
 * 口径：逐个模型发一句极短的真实对话，量「服务端发出 → 模型整段回完」；
 * 非流式，所以不量首包。缺失密钥/超时/429 都作为该模型的失败结果返回，
 * 错误信息只说明原因（可含环境变量名），绝不回传密钥。
 */
import { AI_MODEL_IDS, AI_MODELS, aiChannel, aiConfigured } from '../_lib/models.js'
import { callAiModel } from '../_lib/upstream.js'

const MAX_BODY_BYTES = 1024
const BENCH_TIMEOUT = 12_000
const BENCH_MAX_TOKENS = 64

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

function requestedIds(payload) {
  if (payload?.models == null) return AI_MODEL_IDS.slice()
  if (!Array.isArray(payload.models)) return null
  const out = []
  for (const entry of payload.models) {
    const id = String(entry ?? '')
    if (!Object.hasOwn(AI_MODELS, id)) continue
    if (!out.includes(id)) out.push(id)
  }
  return out.length ? out : null
}

export async function onRequestPost(context) {
  const request = context.request
  const env = context.env ?? {}

  const declared = Number.parseInt(request.headers.get('content-length') ?? '', 10)
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return json({ error: '请求体过大' }, 413)
  }

  let payload = null
  try {
    payload = await request.json()
  } catch {
    payload = {}
  }

  const ids = requestedIds(payload)
  if (!ids) return json({ error: '模型不在白名单', allowed: AI_MODEL_IDS }, 400)

  const results = []
  for (const id of ids) {
    const base = { id, model: AI_MODELS[id].model }
    if (!aiConfigured(id, env)) {
      results.push({ ...base, ok: false, latency: null, error: `未配置 ${aiChannel(id).keyEnv}` })
      continue
    }
    const call = await callAiModel({
      model: id,
      env,
      messages: [{ role: 'user', content: '只输出 JSON：{"ok":true}' }],
      temperature: 0.1,
      maxTokens: BENCH_MAX_TOKENS,
      timeoutMs: BENCH_TIMEOUT
    })
    const ok = call.ok && Boolean(call.content)
    results.push({
      ...base,
      ok,
      latency: ok ? call.latencyMs : null,
      error: ok ? '' : call.error || '没有返回内容'
    })
  }

  return json({ results })
}
