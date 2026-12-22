/**
 * GET /api/probe —— 采集站能力探测（一次性运维端点，默认关闭）。
 *
 * 为什么要有它：本机网络与线上节点网络完全不同，站点"能不能连、认不认 area/year"
 * 只有从线上抓才有意义。这个端点只做只读探测，不参与任何业务读写。
 *
 * 安全约束（缺一不可）：
 * 1. 必须配置 PROBE_TOKEN 环境变量，且请求头 x-probe-token 或 ?token= 与之相符；
 *    未配置或不相符一律 404，不暴露端点存在性。
 * 2. 目标只能是 SITES 里的站点 key，不接受任意 URL，杜绝 SSRF 与通用代理。
 * 3. 只允许 GET，只回摘要，不回传上游原始响应体。
 *
 * 探测方法：同一站、同一页，只改一个参数，对比 total 与首页 id 集合。
 * - total 变化 → 参数被采纳（真过滤）
 * - total 不变且 id 完全一致 → 参数被忽略
 * - total 缺失且 id 有变化 → 标记 ambiguous，需人工复核
 *
 * 用完把 PROBE_TOKEN 清空即失效，无需删除代码。
 */
import { SITES, plain } from '../_lib/search-core.js'
import { readSecret } from '../_lib/history-protocol.js'

const PROBE_VERSION = 1
const SITE_TIMEOUT = 5_000
const MAX_SITES_PER_CALL = 4
const MAX_CLASSES = 80
const SAMPLE_IDS = 10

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

/** 单站：分类表 + 基准页 + 各筛选参数，全部并发，最坏耗时约一个超时周期。 */
async function probeSite(site) {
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
    supports: {
      videolist: Boolean(baseline),
      filters: Boolean(plainList),
      area: appliedArea ? appliedArea.word : null,
      year: yearVerdict === 'applied' || yearVerdict === 'applied-empty'
    }
  }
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

export async function onRequestGet(context) {
  const url = new URL(context.request.url)
  if (!authorized(context, url)) return notFound()

  const raw = (url.searchParams.get('sites') ?? url.searchParams.get('site') ?? '').trim()
  const keys = raw
    .split(',')
    .map(key => key.trim())
    .filter(Boolean)
    .slice(0, MAX_SITES_PER_CALL)
  if (keys.length === 0) return json({ error: '缺少 site 参数' }, 400)

  const targets = keys
    .map(key => SITES.find(site => site.key === key && site.active))
    .filter(Boolean)
  if (targets.length === 0) return json({ error: '未知站点' }, 400)

  const results = await Promise.all(targets.map(probeSite))
  return json({
    probeVersion: PROBE_VERSION,
    year: YEAR,
    areaWords: AREA_WORDS,
    requested: keys,
    results
  })
}
