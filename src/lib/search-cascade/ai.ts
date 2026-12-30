/**
 * 弱路径 AI 候选层：请求 /api/ai-search + 相似度门 + 安全长尾过滤。
 *
 * 与现有链路的关系：
 * - 不直接联网猜片名，而是把「原词 + 联想引擎多源候选池」交给服务端白名单模型裁决；
 * - 输出只是候选检索词，最多 2 个；最终是否展示仍由采集站真实流 + judgeBatch 决定；
 * - 相似度门防止「真实但错误」的片名（上游能搜到 ≠ AI 猜对）：
 *   Damerau 距离 ≤1 或无声调全拼相等或互为子串；拉丁查询要求整串拼音覆盖；
 *   自然语言/别名等开放查询才放宽。
 */
import { distance as damerauDistance } from 'rapidfuzz-js/damerau-levenshtein'
import { HttpError, request } from '../cache/http'
import { pinyinMatch, pinyinOf } from '../search-rank/enhance'
import { normalizeQueryWd, type QueryPlan } from './plan'
import { SUGGEST_LONG_TAIL } from './suggest'

export const AI_REQUEST_TIMEOUT_MS = 4_500
export const AI_CANDIDATE_MAX = 2
const AI_CANDIDATE_MAX_LEN = 16

export interface AiSearchResponse {
  titles: string[]
  intent: string
  /** true = 服务端有明确回答（含空数组）；false = 网络/超时/服务端降级，不缓存 */
  ok: boolean
  reason: string
}

/** 自然语言/需求型查询：模型抽出的实体/片名不必与输入字面相似，才允许跳过相似度门。 */
const OPEN_QUERY = /(?:想看|想找|有没有|推荐|类似|演的|主演|导演|出演|拍的|好看|看什么|电影|电视剧|剧集|动漫|动画|综艺)/

export function isOpenQuery(raw: string): boolean {
  const text = String(raw ?? '').trim()
  return Array.from(text).length >= 8 || OPEN_QUERY.test(text)
}

/** 拉丁查询（拼音/缩写）用整串拼音覆盖判断；中文拼音靠 pinyinOf.full 对比。 */
function samePinyin(a: string, b: string): boolean {
  const pa = pinyinOf(a)?.full ?? ''
  const pb = pinyinOf(b)?.full ?? ''
  return pa.length >= 2 && pa === pb
}

function trailingDigits(text: string): string {
  const match = text.match(/(\d+)$/)
  return match ? match[1] : ''
}

/**
 * 相似度门 + 去重 + 清洗。返回归一化后的候选 wd（≤2）。
 * @param intent 服务端返回的意图，仅用于 alias/natural 等开放查询的有限放宽
 */
export function filterAiCandidates(raw: string, plan: QueryPlan, titles: string[], intent = ''): string[] {
  const out: string[] = []
  const main = plan.main
  if (!main) return out
  const open = isOpenQuery(raw)
  const mainDigits = trailingDigits(main)

  for (const rawTitle of titles) {
    if (typeof rawTitle !== 'string') continue
    const title = rawTitle.trim()
    if (!title || SUGGEST_LONG_TAIL.test(title)) continue
    const wd = normalizeQueryWd(title)
    const len = Array.from(wd).length
    if (len < 2 || len > AI_CANDIDATE_MAX_LEN) continue
    if (wd === main || out.includes(wd)) continue

    if (!open) {
      const aliasLike = intent === 'alias' && trailingDigits(wd) !== '' && trailingDigits(wd) === mainDigits
      const latin = plan.latin
      const latinMatch = latin ? pinyinMatch(wd, main.replace(/\s+/g, '')) === true : false
      const lenDiff = Math.abs(len - Array.from(main).length)
      // 互为子串只放行长度差 ≤1 的（漏字/多一字）；避免把「鼓惑」这类截断词当成纠错
      const contains = lenDiff <= 1 && (wd.includes(main) || main.includes(wd))
      const similar =
        damerauDistance(wd, main) <= 1 ||
        samePinyin(wd, main) ||
        contains ||
        latinMatch ||
        aliasLike
      if (!similar) continue
    }

    out.push(wd)
    if (out.length >= AI_CANDIDATE_MAX) break
  }
  return out
}

export interface AiRequestParams {
  raw: string
  model: string
  candidates: string[]
  signal?: AbortSignal
}

/** 请求服务端 AI 候选接口；任何网络/超时/HTTP 错误都收敛为空结果，不打断原搜索。 */
export async function requestAiTitles(params: AiRequestParams): Promise<AiSearchResponse> {
  try {
    const res = await request('/api/ai-search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: params.raw,
        model: params.model,
        candidates: params.candidates.slice(0, 12)
      }),
      signal: params.signal,
      timeout: AI_REQUEST_TIMEOUT_MS
    })
    const body = (await res.json().catch(() => null)) as
      | { titles?: unknown; intent?: unknown; reason?: unknown }
      | null
    if (!body) return { titles: [], intent: 'other', ok: false, reason: 'bad_response' }
    const titles = Array.isArray(body.titles)
      ? body.titles.filter((item): item is string => typeof item === 'string')
      : []
    const intent = typeof body.intent === 'string' ? body.intent : 'other'
    const reason = typeof body.reason === 'string' ? body.reason : ''
    return { titles, intent, ok: reason === '' || reason === 'empty', reason }
  } catch (error) {
    const aborted =
      params.signal?.aborted === true ||
      (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError'))
    const reason = aborted ? 'aborted' : error instanceof HttpError ? `http_${error.status}` : 'network_error'
    return { titles: [], intent: 'other', ok: false, reason }
  }
}
