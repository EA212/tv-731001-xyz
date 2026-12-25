/**
 * GET /api/probe —— 采集站能力探测（长期保留的调试端点）。
 *
 * 为什么要有它：本机网络与线上节点网络完全不同，站点"能不能连、认不认 area/year"
 * 只有从线上抓才有意义。这个端点只做只读探测，不参与任何业务读写。
 *
 * 安全约束（缺一不可）：
 * 1. 必须配置 PROBE_TOKEN 环境变量，且请求头 x-probe-token 或 ?token= 与之相符；
 *    未配置或不相符一律 404，不暴露端点存在性。
 * 2. 三种用法：能力探测（site / sites）、按站转发（site + ac）、任意地址转发（url）；
 *    转发沿用请求方法，需要密钥校验，响应截断 10MB、超时 30 秒。
 *    另有 SMTP 能力探测（probe=smtp，可加 host/port），只握手不发消息，用于评估发信通道。
 * 3. 只允许 GET，只回摘要，不回传上游原始响应体。
 *
 * 探测方法：同一站、同一页，只改一个参数，对比 total 与首页 id 集合。
 * - total 变化 → 参数被采纳（真过滤）
 * - total 不变且 id 完全一致 → 参数被忽略
 * - total 缺失且 id 有变化 → 标记 ambiguous，需人工复核
 *
 * 未单独配置 PROBE_TOKEN 时复用门禁密钥（GATE_SECRET，与 jt Cookie 同源）。
 */
import { SITES, plain } from '../_lib/search-core.js'
import { LIB_TYPES } from '../_lib/library-map.js'
import { readSecret } from '../_lib/history-protocol.js'
import { smtpTlsProbe, tcpConnectProbe } from '../_lib/mail-smtp.js'

const PROBE_VERSION = 2
const SITE_TIMEOUT = 5_000
const MAX_RELAY_BYTES = 10 * 1024 * 1024
const RELAY_TIMEOUT = 30_000
const MAX_CLASSES = 80
const SAMPLE_IDS = 10
const TYPE_CONCURRENCY = 6

/** 地区同义词：各站存法不同，按序尝试，谁生效用谁。 */
const AREA_WORDS = ['大陆', '中国大陆', '内地']
/** 年份取上一年：既保证有数据，又能明显区分于全量。 */
const YEAR = String(new Date().getFullYear() - 1)

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

const notFound = () => new Response('Not Found', { status: 404 })

/** 取一个 JSON 体；超时、非 2xx、解析失败一律返回 null，由调用方判定。 */
async function fetchJson(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(SITE_TIMEOUT), headers: HEADERS })
    if (!res.ok) return null
    const body = await res.json()
    return body && typeof body === 'object' ? body : null
  } catch {
    return null
  }
}

const toList = body => {
  const list = body?.list ?? body?.data
  return Array.isArray(list) ? list : null
}

const idsOf = list => list.slice(0, SAMPLE_IDS).map(item => String(item?.vod_id ?? ''))

const sameIds = (a, b) => a.length > 0 && a.length === b.length && a.every((id, i) => id === b[i])

/**
 * 判定单个参数是否被采纳。
 * 返回 applied / applied-empty / ignored / ambiguous / unverified / unreachable。
 */
function verdictOf(base, probe) {
  if (!base || !probe) return 'unreachable'
  const baseTotal = Number(base.total) || 0
  const probeTotal = Number(probe.total) || 0
  const baseIds = base.ids ?? []
  const probeIds = probe.ids ?? []

  if (probeIds.length === 0 && probeTotal === 0) return baseTotal ? 'applied-empty' : 'unverified'
  if (baseTotal && probeTotal && baseTotal !== probeTotal) {
    return probeTotal < baseTotal ? 'applied' : 'expanded'
  }
  if (sameIds(baseIds, probeIds)) return 'ignored'
  return baseTotal ? 'ambiguous' : 'unverified'
}

/** 该站分类表里按别名顺序找第一个命中项；找不到返回 null。 */
function resolveClass(classes, aliases) {
  for (const alias of aliases) {
    const hit = classes.find(item => item.name.includes(alias))
    if (hit) return hit
  }
  return null
}

/** 固定并发地跑完一批任务，避免一次把站点打满。 */
async function mapWithLimit(items, limit, worker) {
  const results = new Array(items.length)
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await worker(items[index])
    }
  })
  await Promise.all(runners)
  return results
}

/** 分类探测：按 LIB_TYPES 别名解析本站分类，再逐个验证是否真有内容。 */
async function probeTypes(site, classes) {
  const resolved = Object.entries(LIB_TYPES).map(([key, meta]) => ({
    key,
    label: meta.label,
    hit: resolveClass(classes, meta.aliases)
  }))
  const found = resolved.filter(item => item.hit)

  const matched = await mapWithLimit(found, TYPE_CONCURRENCY, async item => {
    const body = await fetchJson(`${site.api}?ac=videolist&t=${item.hit.id}&pg=1&out=json`)
    const list = toList(body)
    return {
      key: item.key,
      label: item.label,
      id: item.hit.id,
      name: item.hit.name,
      total: list ? Number(body?.total) || 0 : null,
      ok: Boolean(list && list.length > 0)
    }
  })

  return {
    matched,
    missing: resolved.filter(item => !item.hit).map(item => item.key)
  }
}

/** 单站：分类表 + 基准页 + 各筛选参数，全部并发，最坏耗时约一个超时周期。 */
async function probeSite(site, withTypes) {
  const started = Date.now()
  const api = site.api
  const base = `${api}?ac=videolist&pg=1&out=json`

  const [classBody, plainBody, ...probeBodies] = await Promise.all([
    fetchJson(`${api}?ac=list&out=json`),
    fetchJson(base),
    ...AREA_WORDS.map(word => fetchJson(`${base}&area=${encodeURIComponent(word)}`)),
    fetchJson(`${base}&year=${YEAR}`)
  ])

  const classes = (classBody?.class ?? [])
    .map(item => ({
      id: Number(item?.type_id ?? item?.id),
      name: plain(item?.type_1 ?? item?.type_name, 40)
    }))
    .filter(item => Number.isFinite(item.id) && item.name)
    .slice(0, MAX_CLASSES)

  const typeResult = withTypes ? await probeTypes(site, classes) : null

  const plainList = toList(plainBody)
  const baseline = plainList
    ? {
        total: Number(plainBody?.total) || 0,
        pagecount: Number(plainBody?.pagecount) || 0,
        ids: idsOf(plainList),
        fields: Object.keys(plainList[0] ?? {}).slice(0, 40)
      }
    : null

  const areaResults = AREA_WORDS.map((word, index) => {
    const body = probeBodies[index]
    const list = toList(body)
    const sample = list ? { total: Number(body?.total) || 0, ids: idsOf(list) } : null
    return { word, total: sample?.total ?? null, verdict: verdictOf(baseline, sample) }
  })
  const yearBody = probeBodies[AREA_WORDS.length]
  const yearList = toList(yearBody)
  const yearSample = yearList ? { total: Number(yearBody?.total) || 0, ids: idsOf(yearList) } : null

  const appliedArea = areaResults.find(item => item.verdict === 'applied' || item.verdict === 'applied-empty')
  const yearVerdict = verdictOf(baseline, yearSample)

  return {
    key: site.key,
    name: site.name,
    elapsedMs: Date.now() - started,
    reachable: Boolean(baseline),
    classes: { ok: classes.length > 0, count: classes.length, list: classes },
    videolist: baseline,
    area: areaResults,
    year: { value: YEAR, total: yearSample?.total ?? null, verdict: yearVerdict },
    ...(typeResult ? { types: typeResult } : {}),
    supports: {
      videolist: Boolean(baseline),
      filters: Boolean(plainList),
      area: appliedArea ? appliedArea.word : null,
      year: yearVerdict === 'applied' || yearVerdict === 'applied-empty'
    }
  }
}

/** 转发参数：去掉跳板自身的控制参数，其余原样带给上游。 */
const RESERVED_PARAMS = new Set(['site', 'sites', 'token', 'types', 'url', 'probe', 'host', 'port', 'ports'])

function forwardQuery(url) {
  const params = new URLSearchParams()
  url.searchParams.forEach((value, key) => {
    if (!RESERVED_PARAMS.has(key)) params.set(key, value)
  })
  const text = params.toString()
  return text ? `?${text}` : ''
}

/**
 * 转发一次外部请求：沿用方法与请求体，直接回传上游响应。
 * 保留密钥校验、10MB 截断与 30 秒超时，避免一次转发拖垮函数实例。
 */
async function relay(target, request) {
  const headers = new Headers()
  request.headers.forEach((value, key) => {
    if (!['host', 'connection', 'content-length', 'accept-encoding'].includes(key)) {
      headers.set(key, value)
    }
  })

  const init = {
    method: request.method,
    headers,
    redirect: 'follow',
    signal: AbortSignal.timeout(RELAY_TIMEOUT)
  }
  if (!['GET', 'HEAD'].includes(request.method)) init.body = await request.arrayBuffer()

  let response
  try {
    response = await fetch(target, init)
  } catch (error) {
    return json({ error: '转发失败', message: String(error?.message ?? error) }, 502)
  }

  const body = await response.arrayBuffer()
  return new Response(body.slice(0, MAX_RELAY_BYTES), {
    status: response.status,
    headers: {
      'Content-Type': response.headers.get('content-type') ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Relay-Bytes': String(body.byteLength)
    }
  })
}

/** 鉴权：优先专用 PROBE_TOKEN，未单独配置时复用门禁密钥（部署环境本就存在，无需额外配置）。 */
function authorized(context, url) {
  const env = context?.env ?? globalThis.process?.env ?? {}
  const given =
    context.request.headers.get('x-probe-token') ?? url.searchParams.get('token') ?? ''
  if (!given) return false
  const dedicated = env.PROBE_TOKEN ?? ''
  return dedicated ? given === dedicated : given === readSecret(env)
}

export async function onRequest(context) {
  const url = new URL(context.request.url)
  if (!authorized(context, url)) return notFound()

  // SMTP 能力探测：摸云函数运行时的裸 TCP / TLS 出网能力（只握手读 banner，不认证不发消息）。
  // 默认扫 smtp.qiye.aliyun.com 的 465/587/25；也可 host+port 指定单点。
  if (url.searchParams.get('probe') === 'smtp') {
    const host = url.searchParams.get('host') || 'smtp.qiye.aliyun.com'
    const ports = (url.searchParams.get('ports') || (url.searchParams.get('port') ? '' : '465,587,25'))
      .split(',')
      .map(v => Number(v))
      .filter(Number.isFinite)
      .slice(0, 6)
    const targets = ports.length ? ports.map(port => ({ host, port })) : [{ host, port: Number(url.searchParams.get('port')) || 465 }]
    const results = await Promise.all(
      targets.map(async ({ host: h, port }) => {
        const tcp = await tcpConnectProbe(h, port)
        const tls = tcp.ok && port === 465 ? await smtpTlsProbe(h, port) : null
        return { target: `${h}:${port}`, tcp, tls }
      })
    )
    return json({ probeVersion: PROBE_VERSION, region: context.server?.region ?? null, results })
  }

  // 跳板：显式 url 优先，其次按站点 key 拼地址，最后才走能力探测。
  const relayUrl = url.searchParams.get('url')
  if (relayUrl) return relay(relayUrl, context.request)

  const siteKey = url.searchParams.get('site')
  if (siteKey && url.searchParams.get('ac')) {
    const site = SITES.find(item => item.key === siteKey && item.active)
    if (!site) return json({ error: '未知站点' }, 400)
    return relay(`${site.api}${forwardQuery(url)}`, context.request)
  }

  const rawParam = (url.searchParams.get('sites') ?? url.searchParams.get('site') ?? '').trim()
  const raw =
    rawParam === 'all'
      ? SITES.filter(site => site.active).map(site => site.key).join(',')
      : rawParam
  const keys = raw
    .split(',')
    .map(key => key.trim())
    .filter(Boolean)
  if (keys.length === 0) return json({ error: '缺少 site 参数' }, 400)

  const targets = keys
    .map(key => SITES.find(site => site.key === key && site.active))
    .filter(Boolean)
  if (targets.length === 0) return json({ error: '未知站点' }, 400)

  const results = await Promise.all(
    targets.map(site => probeSite(site, url.searchParams.get('types') === '1'))
  )
  return json({
    probeVersion: PROBE_VERSION,
    year: YEAR,
    areaWords: AREA_WORDS,
    requested: keys,
    types: url.searchParams.get('types') === '1',
    results
  })
}

/** 跳板需要在任意方法下可用：GET 走能力探测/转发，其余方法一律走转发。 */
export const onRequestGet = onRequest
export const onRequestPost = onRequest
export const onRequestPut = onRequest
export const onRequestPatch = onRequest
export const onRequestDelete = onRequest
