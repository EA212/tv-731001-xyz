/**
 * AI 上游调用：统一封装「白名单模型 → 通道 → 密钥 → OpenAI 兼容 chat/completions」。
 *
 * 约束：
 * - 密钥只从 context.env 经 models.js 读取，不落日志、不回传；
 * - 网络失败/超时/429 都收敛成 { ok:false, reason }，由调用方决定降级或报错；
 * - 默认不重试：搜索弱路径有硬超时，重试只会拖长等待（限流由调用方决定是否重试）。
 */
import { AI_CHANNELS, AI_MODELS, resolveAiModelId, aiKeyOf } from './models.js'

const ERROR_MAX = 300

const clip = (value, max = ERROR_MAX) => String(value ?? '').slice(0, max)

function upstreamError(body, fallback) {
  const message = body?.error?.message ?? body?.message ?? body?.error?.code ?? ''
  return clip(message || fallback)
}

/**
 * @param {{
 *   model: string,
 *   env: Record<string, string | undefined>,
 *   messages: Array<{ role: string, content: string }>,
 *   temperature?: number,
 *   maxTokens?: number,
 *   timeoutMs?: number
 * }} options
 */
export async function callAiModel(options) {
  const id = resolveAiModelId(options?.model)
  const cfg = AI_MODELS[id]
  const channel = AI_CHANNELS[cfg.channel]
  const key = aiKeyOf(id, options?.env ?? {})
  const base = { id, provider: cfg.channel, model: cfg.model }

  if (!key) {
    return {
      ...base,
      ok: false,
      reason: 'no_key',
      status: 0,
      latencyMs: 0,
      content: '',
      reasoning: '',
      usage: null,
      error: `未配置 ${channel.keyEnv}`
    }
  }

  const payload = {
    model: cfg.model,
    messages: options.messages,
    temperature: typeof options.temperature === 'number' ? options.temperature : 0.1,
    max_tokens: typeof options.maxTokens === 'number' ? options.maxTokens : 640
  }

  const started = Date.now()
  try {
    const res = await fetch(channel.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(typeof options.timeoutMs === 'number' ? options.timeoutMs : 4000)
    })
    const latencyMs = Date.now() - started
    const raw = await res.text()
    let body = null
    try {
      body = JSON.parse(raw)
    } catch {
      /* 非 JSON 响应按原文截断处理 */
    }
    if (!res.ok) {
      return {
        ...base,
        ok: false,
        reason: res.status === 429 ? 'rate_limited' : 'model_error',
        status: res.status,
        latencyMs,
        content: '',
        reasoning: '',
        usage: null,
        error: upstreamError(body, raw || `HTTP ${res.status}`)
      }
    }
    const message = body?.choices?.[0]?.message
    const content = clip(message?.content ?? '', 8000)
    const reasoning = clip(message?.reasoning_content ?? '', 8000)
    if (!content && !reasoning) {
      return { ...base, ok: false, reason: 'empty', status: res.status, latencyMs, content: '', reasoning: '', usage: body?.usage ?? null, error: '模型没有返回任何内容' }
    }
    return {
      ...base,
      ok: true,
      reason: '',
      status: res.status,
      latencyMs,
      content,
      reasoning,
      usage: body?.usage ?? null,
      error: ''
    }
  } catch (error) {
    const latencyMs = Date.now() - started
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError'
    return {
      ...base,
      ok: false,
      reason: timedOut ? 'timeout' : 'network_error',
      status: 0,
      latencyMs,
      content: '',
      reasoning: '',
      usage: null,
      error: timedOut ? '超时未响应' : clip(error?.message ?? error, 120)
    }
  }
}
