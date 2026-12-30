/**
 * /api/ai-lab —— dev 分支专用的 AI 模型测试跳板（只读诊断 + 受控对话调用）。
 *
 * 为什么要有它：本机没有部署环境的密钥（MAKERS_MODELS_KEY / ZHIPU_API_KEY），
 * 模型真实耗时、可用性与提示词效果只能在线上节点验证；这个端点只做测试转发，
 * 不参与任何业务读写。正式功能（AI 搜索/模型测速）落地时另行收敛。
 *
 * 安全约束：
 * 1. 只允许白名单内的模型 id，请求体不能指定 baseURL / 密钥；
 * 2. 密钥只从 context.env 读取，永不回传、不写日志；
 * 3. 请求体 ≤ 8 KB，max_tokens ≤ 1024，单次调用超时 30 秒，错误截断；
 * 4. GET 只回「各通道密钥是否已配置」的布尔值，不回传任何环境变量值。
 */

const MESSAGES_MAX = 6000
const MAX_BODY_BYTES = 8 * 1024
const CALL_TIMEOUT = 30_000
const CONTENT_MAX = 4000

const CHANNELS = {
  makers: { url: 'https://ai-gateway.edgeone.link/v1/chat/completions', keyEnv: 'MAKERS_MODELS_KEY' },
  zhipu: { url: 'https://open.bigmodel.cn/api/paas/v4/chat/completions', keyEnv: 'ZHIPU_API_KEY' }
}

/**
 * 可测试模型：
 * - zhipu 通道：旧仓库白名单的 6 个模型（glm-4-flash-latest 为测试用的新别名）；
 * - makers 通道：旧仓库的 @makers/deepseek-v4-flash 与 EdgeOne Makers 内置免费模型列表
 *   （以 Makers 控制台/文档为准，仅用于 dev 跳板测试）。
 */
export const LAB_MODELS = {
  'deepseek-v4-flash': { channel: 'makers', model: '@makers/deepseek-v4-flash' },
  'glm-4.5-flash': { channel: 'zhipu', model: 'glm-4.5-flash', thinking: { type: 'disabled' } },
  'glm-4-flash': { channel: 'zhipu', model: 'glm-4-flash-250414' },
  'glm-4-flash-latest': { channel: 'zhipu', model: 'glm-4-flash' },
  'glm-4.6v-flash': { channel: 'zhipu', model: 'glm-4.6v-flash', thinking: { type: 'disabled' } },
  'glm-4.7-flash': { channel: 'zhipu', model: 'glm-4.7-flash', thinking: { type: 'disabled' } },
  'glm-4.1v': { channel: 'zhipu', model: 'glm-4.1v-thinking-flash' },
  '@makers/deepseek-v4-flash': { channel: 'makers', model: '@makers/deepseek-v4-flash' },
  '@makers/deepseek-flash': { channel: 'makers', model: '@makers/deepseek-flash' },
  '@makers/deepseek-v4-pro': { channel: 'makers', model: '@makers/deepseek-v4-pro' },
  '@makers/kimi-k2.6': { channel: 'makers', model: '@makers/kimi-k2.6' },
  '@makers/minimax-m3': { channel: 'makers', model: '@makers/minimax-m3' },
  '@makers/minimax-m2.7': { channel: 'makers', model: '@makers/minimax-m2.7' },
  '@makers/hy4': { channel: 'makers', model: '@makers/hy4' },
  '@makers/hy4-flash': { channel: 'makers', model: '@makers/hy4-flash' },
  '@makers/hy3': { channel: 'makers', model: '@makers/hy3' },
  '@makers/zhuque-text': { channel: 'makers', model: '@makers/zhuque-text' },
  '@makers/jev': { channel: 'makers', model: '@makers/jev' }
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

const notFound = () => new Response('Not Found', { status: 404 })

/** dev 测试跳板默认关闭：只有部署环境显式设置 AI_LAB_ENABLED=1 才开放。 */
const labEnabled = env => env?.AI_LAB_ENABLED === '1'

const text = (value, max) => String(value ?? '').slice(0, max)

function configuredModels(env) {
  return Object.entries(LAB_MODELS).map(([id, cfg]) => ({
    id,
    channel: cfg.channel,
    model: cfg.model,
    configured: Boolean(env?.[CHANNELS[cfg.channel].keyEnv])
  }))
}

/** GET：诊断环境是否配置了对应通道密钥 + 列出可测试模型（只回布尔值）。 */
export function onRequestGet(context) {
  const env = context?.env ?? {}
  if (!labEnabled(env)) return notFound()
  const providers = {}
  for (const [name, cfg] of Object.entries(CHANNELS)) providers[name] = Boolean(env[cfg.keyEnv])
  return json({
    ok: true,
    service: 'ai-lab',
    version: 1,
    providers,
    models: configuredModels(env),
    at: Date.now()
  })
}

function readMessages(payload) {
  if (typeof payload?.prompt === 'string') {
    return [{ role: 'user', content: payload.prompt }]
  }
  if (!Array.isArray(payload?.messages)) return null
  const out = []
  let total = 0
  for (const item of payload.messages.slice(0, 24)) {
    const role = String(item?.role ?? '')
    const content = String(item?.content ?? '')
    if (!['system', 'user', 'assistant'].includes(role) || !content) return null
    total += content.length
    if (total > MESSAGES_MAX) return null
    out.push({ role, content })
  }
  return out.length ? out : null
}

const errorMessage = body =>
  text(body?.error?.message ?? body?.message ?? body?.error?.code ?? '', 300)

/** POST：{ model, prompt } 或 { model, messages, temperature?, max_tokens?, thinking_disabled? } */
export async function onRequestPost(context) {
  const request = context?.request
  const env = context?.env ?? {}
  if (!labEnabled(env)) return notFound()

  const declared = Number.parseInt(request.headers.get('content-length') ?? '', 10)
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return json({ ok: false, error: '请求体过大' }, 413)

  let payload = null
  try {
    payload = await request.json()
  } catch {
    return json({ ok: false, error: '请求体必须是 JSON' }, 400)
  }

  const id = String(payload?.model ?? '')
  const cfg = Object.hasOwn(LAB_MODELS, id) ? LAB_MODELS[id] : null
  if (!cfg) return json({ ok: false, error: '模型不在白名单', allowed: Object.keys(LAB_MODELS) }, 400)

  const messages = readMessages(payload)
  if (!messages) return json({ ok: false, error: 'messages/prompt 不合法或过长' }, 400)

  const channel = CHANNELS[cfg.channel]
  const key = env?.[channel.keyEnv] ?? ''
  if (!key) {
    return json({ ok: false, id, channel: cfg.channel, requestedModel: cfg.model, error: `未配置 ${channel.keyEnv}` })
  }

  const temperatureRaw = Number(payload?.temperature)
  const temperature = Number.isFinite(temperatureRaw) ? Math.min(1, Math.max(0, temperatureRaw)) : 0.1
  const maxRaw = Number(payload?.max_tokens)
  const maxTokens = Number.isFinite(maxRaw) ? Math.min(1024, Math.max(1, Math.round(maxRaw))) : 256

  const body = { model: cfg.model, messages, temperature, max_tokens: maxTokens }
  if (payload?.thinking_disabled === true || (!payload?.thinking_disabled && cfg.thinking)) {
    body.thinking = { type: 'disabled' }
  }
  if (payload?.json_mode === true) body.response_format = { type: 'json_object' }

  const started = Date.now()
  try {
    const res = await fetch(channel.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(CALL_TIMEOUT)
    })
    const latencyMs = Date.now() - started
    const raw = await res.text()
    let data = null
    try {
      data = JSON.parse(raw)
    } catch {
      /* 非 JSON 响应按原文截断返回 */
    }
    if (!res.ok) {
      return json({
        ok: false,
        id,
        channel: cfg.channel,
        requestedModel: cfg.model,
        status: res.status,
        latencyMs,
        error: errorMessage(data) || text(raw, 300) || `HTTP ${res.status}`
      })
    }
    const choice = data?.choices?.[0]
    const content = text(choice?.message?.content ?? '', CONTENT_MAX)
    const reasoning = text(choice?.message?.reasoning_content ?? '', CONTENT_MAX)
    if (!content && !reasoning) {
      return json({ ok: false, id, channel: cfg.channel, requestedModel: cfg.model, status: res.status, latencyMs, error: '没有返回任何内容' })
    }
    return json({
      ok: true,
      id,
      channel: cfg.channel,
      requestedModel: cfg.model,
      status: res.status,
      latencyMs,
      content,
      reasoning,
      usage: data?.usage ?? null
    })
  } catch (error) {
    const latencyMs = Date.now() - started
    const aborted = error?.name === 'AbortError' || error?.name === 'TimeoutError'
    return json({
      ok: false,
      id,
      channel: cfg.channel,
      requestedModel: cfg.model,
      latencyMs,
      error: aborted ? '超时未响应' : text(error?.message ?? error, 200)
    })
  }
}
