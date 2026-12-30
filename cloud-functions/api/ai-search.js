/**
 * POST /api/ai-search —— 弱查询纠错候选（AI 侧车）。
 *
 * 只做一件事：根据原词返回 ≤2 个规范中文片名候选。
 * 不返回结果卡片、不参与排序；候选必须再走采集站流与 judgeBatch 真实验证。
 *
 * 安全与降级：
 * - 请求体 ≤4KB；query ≤80 字；不能指定提示词/地址/密钥；
 * - 模型只认 models.js 白名单（未知 id 回落默认），密钥只从 context.env 读；
 * - 缺 key / 429 / 超时 / 坏输出一律 HTTP 200 + 空 titles + reason，客户端静默走原链路；
 * - 任何情况下都不回传密钥、提示词或上游原始错误体。
 */
import { AI_MODELS, resolveAiModelId } from '../_lib/models.js'
import { callAiModel } from '../_lib/upstream.js'

const MAX_BODY_BYTES = 4 * 1024
const MAX_QUERY_LEN = 80
const MAX_TITLE_LEN = 16
const MAX_TOKENS = 640
const CALL_TIMEOUT = 4000

/** 明确的长尾噪声后缀；不能收「电影/小说/剧情」等会误伤真实片名的词。 */
const TITLE_NOISE = /(?:在线观看|免费观看|免费看|完整版|高清|超清|蓝光|1080P|下载|迅雷|全集|豆瓣|观后感|解说|预告片|国语版|粤语版|普通话版|资源|在线播放|手机版|网页版)/

const INTENTS = new Set(['title', 'person', 'alias', 'pinyin', 'natural', 'genre', 'other'])

const SYSTEM_PROMPT = '影视片名纠错，只输出真实存在的片名。输出{"titles":["..."]}，最多2个，不确定给[]。'

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

/** 仅清洗输出：长度、类型、长尾后缀、去重；是否与输入足够接近由客户端相似度门再判。 */
function cleanTitles(value) {
  const out = []
  if (!Array.isArray(value)) return out
  for (const entry of value) {
    if (typeof entry !== 'string') continue
    const title = entry.replace(/[\r\n\t]+/g, ' ').trim()
    if (!title) continue
    const len = Array.from(title).length
    if (len < 2 || len > MAX_TITLE_LEN) continue
    if (TITLE_NOISE.test(title)) continue
    if (!/[\u4e00-\u9fffA-Za-z0-9]/.test(title)) continue
    if (out.some(existing => existing.toLowerCase() === title.toLowerCase())) continue
    out.push(title)
    if (out.length >= 2) break
  }
  return out
}

/** 解析模型输出：处理 `<think>`、代码块、附带解释、截断 JSON；失败返回空结果。 */
export function parseModelOutput(content) {
  let text = String(content ?? '')
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, '')
  if (/<\/think>/i.test(text)) text = text.slice(text.search(/<\/think>/i) + '</think>'.length)
  text = text.replace(/<answer>([\s\S]*?)<\/answer>/gi, '$1')
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) text = fenced[1]
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) text = text.slice(start, end + 1)

  let parsed = null
  try {
    parsed = JSON.parse(text)
  } catch {
    // 退化/截断输出：从 titles 数组里尽力提取已经出现的字符串
    const m = text.match(/"titles"\s*:\s*\[([\s\S]*?)(?:\]|$)/)
    if (!m) return { titles: [], intent: 'other', ok: false }
    const titles = [...m[1].matchAll(/"([^"]{1,40})"/g)].map(x => x[1])
    return { titles: cleanTitles(titles), intent: 'other', ok: true }
  }
  const intent = INTENTS.has(String(parsed?.intent ?? '')) ? String(parsed.intent) : 'other'
  return { titles: cleanTitles(parsed?.titles), intent, ok: true }
}

function userMessage(query) {
  return `搜索词：${query}`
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
    return json({ error: '请求体必须是 JSON' }, 400)
  }

  const rawQuery = typeof payload?.query === 'string' ? payload.query.replace(/\s+/g, ' ').trim() : ''
  if (!rawQuery) return json({ error: '缺少 query' }, 400)
  const query = Array.from(rawQuery).slice(0, MAX_QUERY_LEN).join('')

  const id = resolveAiModelId(payload?.model)
  const call = await callAiModel({
    model: id,
    env,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userMessage(query) }
    ],
    temperature: 0.1,
    maxTokens: MAX_TOKENS,
    timeoutMs: CALL_TIMEOUT
  })

  const meta = { provider: id, model: AI_MODELS[id].model, latencyMs: call.latencyMs }
  if (!call.ok) {
    return json({ titles: [], intent: 'other', confidence: 0, reason: call.reason || 'model_error', ...meta })
  }

  const parsed = parseModelOutput(call.content)
  const reason = parsed.ok ? (parsed.titles.length ? '' : 'empty') : 'bad_output'
  return json({
    titles: parsed.titles,
    intent: parsed.intent,
    confidence: 0,
    reason,
    ...meta
  })
}
