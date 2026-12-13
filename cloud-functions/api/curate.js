/**
 * POST /api/curate —— 一次请求返回完整影展。
 *
 * AI 只产出「片名 + 文案」，海报与线路由采集站检索补齐；
 * 模型不可用时退化为关键词检索，任何失败都返回可用结果而不是 502。
 * 密钥按 Cloud Functions 契约只从 context.env 读取。
 *
 * 入口两道闸，顺序不可换（越便宜越靠前）：
 * 1. 体积：content-length 超限直接 413，别让 6 MB 的 body 先被 JSON.parse；
 * 2. 长度：主题最多 200 字，超了 413。前端怎么改都绕不过这里。
 */

/**
 * 模型白名单。前端只能报 id，地址、模型名、密钥变量名全部留在这里：
 * 否则任何人都能通过请求体把请求指向任意地址，把 key 带去别处。
 *
 * 全部走同一个 Makers 网关，格式就是官方文档里的「厂商/模型」：
 * - @makers/ 前缀是平台内置模型，用内置额度；
 * - zai/ 前缀是智谱 BYOK，厂商 key 在控制台绑定并由平台托管，
 *   代码里仍然只带 MAKERS_MODELS_KEY，不该出现任何厂商密钥。
 *
 * 两个字段按模型能力区分，写错会直接 400：
 * - jsonMode：只有内置 deepseek 支持 response_format；
 * - thinking：GLM-4.5 / 4.6 / 4.7 支持关闭思维链，GLM-4 与 4.1V-Thinking 不支持。
 */
const GATEWAY = 'https://ai-gateway.edgeone.link/v1'
const MODEL_KEY_ENV = 'MAKERS_MODELS_KEY'
const NO_THINKING = { type: 'disabled' }

const PROVIDERS = {
  'deepseek-v4-flash': {
    model: '@makers/deepseek-v4-flash',
    jsonMode: true,
    thinking: null
  },
  'glm-4.5-flash': {
    model: 'zai/glm-4.5-flash',
    jsonMode: false,
    thinking: NO_THINKING
  },
  'glm-4-flash': {
    model: 'zai/glm-4-flash-250414',
    jsonMode: false,
    thinking: null
  },
  'glm-4.6v-flash': {
    model: 'zai/glm-4.6v-flash',
    jsonMode: false,
    thinking: NO_THINKING
  },
  'glm-4.7-flash': {
    model: 'zai/glm-4.7-flash',
    jsonMode: false,
    thinking: NO_THINKING
  },
  'glm-4.1v': {
    model: 'zai/glm-4.1v-thinking-flash',
    jsonMode: false,
    thinking: null
  }
}
const DEFAULT_PROVIDER = 'deepseek-v4-flash'

const MAX_FILMS = 12
const AI_TIMEOUT = 30_000
const SITE_TIMEOUT = 4_000
const BUDGET = 52_000

/** 主题上限：超长输入既没有业务价值，也是在给 prompt 注入留空间。 */
export const MAX_TOPIC_LENGTH = 200
/** 一个主题的 JSON 正常在 1 KB 以内，4 KB 已经是很宽松的上限。 */
const MAX_BODY_BYTES = 4 * 1024

const SITES = [
  { key: 'ffzy', name: '非凡影视', api: 'https://api.ffzyapi.com/api.php/provide/vod' },
  { key: 'bfzy', name: '暴风资源', api: 'https://bfzyapi.com/api.php/provide/vod' },
  { key: 'jisu', name: '极速资源', api: 'https://jszyapi.com/api.php/provide/vod' },
  { key: 'lzi', name: '量子资源', api: 'https://cj.lziapi.com/api.php/provide/vod' },
  { key: 'dbzy', name: '豆瓣资源', api: 'https://dbzy.tv/api.php/provide/vod' }
]

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }

// ---------------------------------------------------------------- utils

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

const text = (value, max) => String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max)

const normalize = (value) =>
  String(value ?? '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '')

/** 坏图或 http 图床统一丢弃：https 页面里加载 http 图会被浏览器直接拦掉。 */
const safePic = (pic) => {
  const url = String(pic ?? '').trim()
  if (!url || /mac_default|nopic|undefined/i.test(url)) return ''
  return url.replace(/^http:\/\//i, 'https://')
}

/** 每个请求独立计时，绝不复用外层已经跑过头的 signal。 */
async function querySite(site, wd, ms) {
  const url = `${site.api}?ac=detail&wd=${encodeURIComponent(wd)}&out=json`
  const res = await fetch(url, { signal: AbortSignal.timeout(ms), headers: HEADERS })
  if (!res.ok) return []
  const data = await res.json()
  return Array.isArray(data?.list) ? data.list : []
}

// ---------------------------------------------------------------- 关键词直搜（兜底）

/** 既是 AI 不可用时的底稿，也顺手把海报与线路一次拿全。 */
async function searchByKeyword(topic) {
  const lists = await Promise.all(
    SITES.map(site => querySite(site, topic, 6_000).catch(() => []))
  )
  const seen = new Set()
  const films = []

  lists.forEach((list, i) => {
    if (films.length >= MAX_FILMS) return
    for (const item of list) {
      const name = text(item.vod_name, 40)
      const key = normalize(name)
      if (!name || seen.has(key)) continue
      seen.add(key)
      films.push({
        name,
        year: text(item.vod_year, 8),
        note: text(item.vod_remarks || item.type_name, 60) || '全网实时检索',
        pic: safePic(item.vod_pic),
        sources: item.vod_id
          ? [{ site_name: SITES[i].name, site_key: SITES[i].key, vod_id: String(item.vod_id), latency: 999 }]
          : []
      })
      if (films.length >= MAX_FILMS) break
    }
  })

  if (!films.length) return null
  return {
    eyebrow: '',
    title: `关于「${topic}」`,
    subtitle: '这片单由实时检索拼成',
    tag: '实时检索',
    accent: '',
    layout: 'gallery',
    intro: '',
    films,
    ai: false
  }
}

// ---------------------------------------------------------------- 一次 AI 调用

/** JSON Output 要求 prompt 含 "json" 字样并给出目标结构样例。 */
function buildPrompt(topic) {
  return [
    '你是资深电影策展人，为给定主题策划一场只属于观众一人的私人影展。',
    '只输出一个 json 对象，不要解释文字、不要 markdown 代码块。',
    '严格遵循下面的结构，键名与类型完全一致：',
    '{"eyebrow":"英文氛围短句 3-6 词 全大写","title":"影展标题 8-16 字",',
    '"subtitle":"副标题 10-20 字","tag":"四字标签","accent":"#RRGGBB 主题色",',
    '"layout":"gallery 或 spotlight","intro":"50-80 字策展导语",',
    '"films":[{"name":"通用中文片名","year":"年份","note":"15-30 字推荐语"}]}',
    '要求：films 8-12 部，必须真实存在、与主题强相关，用最通用的中文译名，',
    '不编造、不重复，按推荐优先级排列。',
    'accent 要与主题气质相符，且在深色背景上鲜亮可读，不要接近黑色或纯灰。',
    'layout：有一个明确主角时用 spotlight，群像或主题分散时用 gallery。',
    '只给片名与文案，不要提供海报、链接或播放地址。',
    `主题：${topic}`
  ].join('\n')
}

function parsePlan(raw, topic) {
  const source = String(raw ?? '')
  // 不支持 response_format 的模型（如 GLM-4.5-Flash）常把 JSON 包进代码块，
  // 或在前后加一句「好的，这是你的影展」。两种都剥掉再解析。
  const fenced = source.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const body = (fenced ? fenced[1] : source).trim()
  const braced = body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1)

  let parsed = null
  for (const candidate of [body, braced]) {
    if (!candidate) continue
    try {
      parsed = JSON.parse(candidate)
      break
    } catch {
      /* 换下一个候选 */
    }
  }

  if (!parsed) {
    // 推理模型可能把 token 预算耗在思考上，正文被截断：截到最后一个完整影片对象再补全数组
    const cut = body.lastIndexOf('"}')
    if (cut < 0) return null
    try {
      parsed = JSON.parse(`${body.slice(0, cut + 2)}]}`)
    } catch {
      return null
    }
  }
  if (!Array.isArray(parsed?.films) || parsed.films.length === 0) return null

  const seen = new Set()
  const accent = String(parsed?.accent ?? '').trim()
  const films = parsed.films
    .map(f => ({
      name: text(f?.name, 40),
      year: text(f?.year, 8),
      note: text(f?.note, 60),
      pic: '',
      sources: []
    }))
    .filter(f => {
      const key = normalize(f.name)
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, MAX_FILMS)

  if (!films.length) return null
  return {
    eyebrow: text(parsed.eyebrow, 32),
    title: text(parsed.title, 40) || `${topic} · 私人影展`,
    subtitle: text(parsed.subtitle, 60) || '为你挑选的一份片单',
    tag: text(parsed.tag, 12) || '私人策展',
    accent: /^#[0-9a-f]{6}$/i.test(accent) ? accent : '',
    layout: parsed.layout === 'spotlight' ? 'spotlight' : 'gallery',
    intro: text(parsed.intro, 200),
    films,
    ai: true
  }
}

async function askModel(topic, providerId, key) {
  const provider = PROVIDERS[providerId]
  // 延迟加载：依赖缺失或打包异常时只让 AI 这一步失败，不会把整个函数拖成 502
  const { default: OpenAI } = await import('openai')
  const client = new OpenAI({
    apiKey: key,
    baseURL: GATEWAY,
    timeout: AI_TIMEOUT,
    maxRetries: 0 // 默认重试 2 次，会凭空多烧两次额度
  })

  const params = {
    model: provider.model,
    temperature: 0.8,
    max_tokens: 4096, // 带推理的模型 1400 会被思考耗尽导致正文截断
    messages: [{ role: 'user', content: buildPrompt(topic) }]
  }
  if (provider.jsonMode) params.response_format = { type: 'json_object' }
  if (provider.thinking) params.thinking = provider.thinking

  let completion
  try {
    completion = await client.chat.completions.create(params, { signal: AbortSignal.timeout(AI_TIMEOUT) })
  } catch (error) {
    // thinking 是可选的加速项：只有「参数不合法」(400) 才可能是它引起的，
    // 去掉重发一次；超时、401 之类原样抛出，别把一次失败变成两次等待。
    if (!provider.thinking || error?.status !== 400) throw error
    delete params.thinking
    completion = await client.chat.completions.create(params, { signal: AbortSignal.timeout(AI_TIMEOUT) })
  }
  return parsePlan(completion.choices?.[0]?.message?.content, topic)
}

// ---------------------------------------------------------------- 补海报与线路

async function resolveFilm(name) {
  const lists = await Promise.all(
    SITES.map(site => querySite(site, name, SITE_TIMEOUT).catch(() => []))
  )
  const target = normalize(name)
  let pic = ''
  const sources = []

  lists.forEach((list, i) => {
    const hit =
      list.find(item => normalize(item.vod_name) === target) ??
      list.find(item => normalize(item.vod_name).startsWith(target))
    if (!hit) return
    if (!pic && safePic(hit.vod_pic)) pic = safePic(hit.vod_pic)
    if (hit.vod_id) {
      sources.push({
        site_name: SITES[i].name,
        site_key: SITES[i].key,
        vod_id: String(hit.vod_id),
        latency: 999
      })
    }
  })
  return { pic, sources }
}

/** 只补缺图或缺线路的片子；4 路并发，到预算就停，已拿到的照常返回。 */
async function enrich(plan, deadline) {
  const films = plan.films.slice()
  const todo = films
    .map((film, i) => ({ film, i }))
    .filter(({ film }) => !film.pic || film.sources.length === 0)

  let cursor = 0
  const worker = async () => {
    while (cursor < todo.length && Date.now() < deadline) {
      const { film, i } = todo[cursor++]
      const found = await resolveFilm(film.name).catch(() => null)
      if (!found) continue
      films[i] = {
        ...film,
        pic: film.pic || found.pic,
        sources: film.sources.length ? film.sources : found.sources
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  return { ...plan, films }
}

// ---------------------------------------------------------------- 出口

export async function onRequestPost(context) {
  const request = context.request

  // 闸一：体积。声明就超限的请求不必解析，省掉一次大对象分配。
  const declared = Number.parseInt(request.headers.get('content-length') ?? '', 10)
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return json({ error: '请求体过大' }, 413)
  }

  // 闸二：长度。按原文判定，不静默截断——截断会把「写了 300 字」
  // 变成一条查不到片的空结果，用户只会觉得站坏了。
  let payload = null
  try {
    payload = await request.json()
  } catch {
    return json({ error: '请求体必须是 JSON' }, 400)
  }
  const rawTopic = payload?.topic ?? ''
  if (typeof rawTopic !== 'string') return json({ error: '主题必须是字符串' }, 400)
  const topic = text(rawTopic, MAX_TOPIC_LENGTH)
  if (!topic) return json({ error: '请输入导演或主题' }, 400)
  if (String(rawTopic).replace(/\s+/g, ' ').trim().length > MAX_TOPIC_LENGTH) {
    return json({ error: `主题最多 ${MAX_TOPIC_LENGTH} 个字` }, 413)
  }

  // 未知的 model 一律回落默认，绝不让请求体决定去调哪一家、往哪发。
  const providerId = Object.hasOwn(PROVIDERS, payload?.model ?? '') ? payload.model : DEFAULT_PROVIDER
  const provider = PROVIDERS[providerId]
  const key = context?.env?.[MODEL_KEY_ENV] ?? ''
  const deadline = Date.now() + BUDGET

  try {
    // AI 与直搜同时起跑：模型慢或失败时，兜底结果已经在路上，不会出现空白 502。
    const [ai, fallback] = await Promise.all([
      key ? askModel(topic, providerId, key).catch(() => null) : Promise.resolve(null),
      searchByKeyword(topic).catch(() => null)
    ])

    const plan = ai ?? fallback
    if (!plan) {
      // 密钥缺失不该伪装成「查不到片」：用户在设置里切了模型，得知道是没配好。
      const error = key
        ? '没有找到相关片单，换一个导演或主题试试'
        : '当前模型还没有配置密钥，先切回另一个模型试试'
      return json({ error, films: [], provider: providerId, model: provider.model })
    }

    // provider 回传实际使用的模型，便于在浏览器网络面板确认切换是否生效
    return json({ ...(await enrich(plan, deadline)), provider: providerId, model: provider.model })
  } catch {
    return json({ error: '生成失败，请稍后重试', films: [], provider: providerId, model: provider.model })
  }
}
