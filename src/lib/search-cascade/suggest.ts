/**
 * 联想纠错层：联想引擎（浏览器本地 JSONP 直连）+ 长尾矫正词抽取 + 候选过滤闸 + 闭包会话缓存。
 *
 * 真实数据结论（2026-12 实测）：
 *  - 百度 sugrec 直连 p50≈70ms，且返回的是「带长尾的矫正词头」：
 *    流浪地求 → 「流浪地球游戏 / 流浪地球观后感…」；夏洛特烦脑 → 「夏洛特烦恼演员…」。
 *    旧闸门因长尾/长度把这类高价值候选全部拒掉；现在先从建议前缀里抽「与查询等长/±1」的矫正跨度。
 *  - 正常查询（庆余年/沙丘2/千与千寻/流浪地球…）强矫正为空，可用于「提前纠错」而不误伤。
 *  - 360 联想接口在实测中不可达（DNS/fetch failed），链路顺序调整为 百度 → 必应 → 360。
 *
 * 复用：rapidfuzz-js/damerau-levenshtein（编辑距离）、pinyin-pro.match（经 enhance.pinyinMatch 整串覆盖）。
 */
import { distance as damerauDistance } from 'rapidfuzz-js/damerau-levenshtein'
import { ensurePinyin, pinyinMatch } from '../search-rank/enhance'
import { createJsonpLoader, type JsonpLoader } from './jsonp'
import { buildQueryPlan, hasCjk, normalizeQueryWd, parseSeason, type QueryPlan } from './plan'

/** 长尾污染词：普通候选命中即丢（“强矫正跨度抽取”不依赖此表，能从前缀里把矫正词头抽出来） */
export const SUGGEST_LONG_TAIL =
  /(?:在线观看|免费观看|免费看|完整版|高清|下载|迅雷|全集|剧情|演员|简介|歌曲|头像|台词|小说|原著|关系|是什么|有哪些|多少|哪里|什么时候)/

export const CANDIDATE_MIN_LEN = 2
export const CANDIDATE_MAX_LEN = 12
export const CANDIDATE_MAX_EDIT = 2
export const CANDIDATE_MAX = 2
const LATIN_PROMPT_MAX = 10
const ENGINE_TIMEOUT_MS = 800
const NUMERAL_CHAR = /[0-9零〇○一二两三四五六七八九十百千万]/

export interface SuggestEngine {
  id: 'baidu' | 'bing' | '360'
  callbackParam: string
  buildUrl: (query: string) => string
  pick: (data: unknown) => string[]
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {}

function pickBaidu(data: unknown): string[] {
  const g = asRecord(data).g
  if (!Array.isArray(g)) return []
  return g.map(entry => String(asRecord(entry).q ?? '')).filter(Boolean)
}

function pickBing(data: unknown): string[] {
  const results = asRecord(asRecord(data).AS).Results
  if (!Array.isArray(results)) return []
  const out: string[] = []
  for (const row of results) {
    const suggests = asRecord(row).Suggests
    if (!Array.isArray(suggests)) continue
    for (const item of suggests) {
      const text = String(asRecord(item).Txt ?? '')
      if (text) out.push(text)
    }
  }
  return out
}

function pick360(data: unknown): string[] {
  const result = asRecord(data).result
  if (!Array.isArray(result)) return []
  return result.map(entry => String(asRecord(entry).word ?? '')).filter(Boolean)
}

/**
 * 实测顺序：百度（~70ms，可用）→ 必应（跳板可达、中文正常）→ 360（实测不可达，放最后兜底）。
 */
export const SUGGEST_ENGINES: SuggestEngine[] = [
  {
    id: 'baidu',
    callbackParam: 'cb',
    buildUrl: query => `https://www.baidu.com/sugrec?prod=pc&wd=${encodeURIComponent(query)}`,
    pick: pickBaidu
  },
  {
    id: 'bing',
    callbackParam: 'cb',
    buildUrl: query => `https://api.bing.com/qsonhs.aspx?q=${encodeURIComponent(query)}&type=cb&mkt=zh-CN`,
    pick: pickBing
  },
  {
    id: '360',
    callbackParam: 'callback',
    buildUrl: query =>
      `https://suggest.so.360.cn/suggest?encodein=utf-8&encodeout=utf-8&format=json&word=${encodeURIComponent(query)}`,
    pick: pick360
  }
]

function charLen(text: string): number {
  return Array.from(text).length
}

function trailingDigits(text: string): string {
  const match = text.match(/(\d+)$/)
  return match ? match[1] : ''
}

/** 与原词同一意图（数字归一/季数形态等价）：庆余年2 ↔ 庆余年第二季 可放行 */
function sameIntent(candidate: string, plan: QueryPlan): boolean {
  if (candidate === plan.main) return true
  if (plan.season != null && plan.seasonBase) {
    const parsed = parseSeason(candidate)
    return parsed.season === plan.season && parsed.base === plan.seasonBase
  }
  return false
}

/**
 * 从单条建议里抽「前缀矫正跨度」：只取建议开头、长度 = 查询长度 ±1 的跨度。
 *  - 同长：Damerau 距离 ≤2（替换/换位/同音形近错字）；
 *  - 少 1 字：距离=1 且不是原词连续子串（中间删字，如 夏洛特的烦恼→夏洛特烦恼；排除「余年/文字d」这类残词）；
 *  - 多 1 字：距离=1 且末字相同（中间/开头漏字，如 唐街探案3→唐人街探案3；排除尾部加字/续集数字）；
 *  - 前后尾数字必须一致（排除 庆余年→庆余年2、流浪地球→流浪地球3/二）；尾部数字字符不得变数字义。
 * 只取前缀：滑动窗口会在长尾里切出「余年第」「洛特的烦恼演」这类高相似噪声（实测）。
 */
export function extractPrefixCorrection(raw: string, suggestion: string, plan?: QueryPlan): { candidate: string; edits: number } | null {
  const queryPlan = plan ?? buildQueryPlan(raw)
  const main = queryPlan.main
  const mainChars = Array.from(main)
  if (mainChars.length < 2 || queryPlan.latin) return null
  const chars = Array.from(normalizeQueryWd(suggestion))
  if (!chars.length) return null
  const mainDigits = trailingDigits(main)
  const mainLast = main.charAt(main.length - 1)
  let best: { candidate: string; edits: number; lenDiff: number } | null = null
  for (const len of [mainChars.length - 1, mainChars.length, mainChars.length + 1]) {
    if (len < 2 || len > CANDIDATE_MAX_LEN || len > chars.length) continue
    const span = chars.slice(0, len).join('')
    if (span === main || !hasCjk(span)) continue
    if (trailingDigits(span) !== mainDigits) continue
    const edits = damerauDistance(span, main)
    const diff = len - mainChars.length
    if (diff === 0) {
      if (edits < 1 || edits > CANDIDATE_MAX_EDIT) continue
    } else if (diff === -1) {
      if (edits !== 1 || main.includes(span)) continue
    } else {
      if (edits !== 1) continue
      if (span.charAt(span.length - 1) !== mainLast) continue
      if (NUMERAL_CHAR.test(span.slice(-1))) continue
    }
    const better =
      !best ||
      edits < best.edits ||
      (edits === best.edits && Math.abs(diff) < Math.abs(best.lenDiff))
    if (better) best = { candidate: span, edits, lenDiff: diff }
  }
  return best ? { candidate: best.candidate, edits: best.edits } : null
}

/** 普通候选闸门（Wave2 兜底用）：比强矫正略宽（沿用引擎原顺序），但仍收敛掉加尾巴/改数字。 */
export function pickTitleCandidates(raw: string, candidates: string[], plan?: QueryPlan): string[] {
  const queryPlan = plan ?? buildQueryPlan(raw)
  const main = queryPlan.main
  const mainLen = charLen(main)
  if (!main || mainLen < 2) return []
  const queryDigits = trailingDigits(main)
  const mainLast = main.charAt(main.length - 1)
  const latinQuery = main.replace(/\s+/g, '')
  const out: string[] = []

  for (const rawCandidate of candidates) {
    if (out.length >= CANDIDATE_MAX) break
    const original = String(rawCandidate ?? '').trim()
    if (!original || SUGGEST_LONG_TAIL.test(original)) continue

    const candidate = normalizeQueryWd(original)
    if (!candidate || candidate === main) continue
    const len = charLen(candidate)
    if (len < CANDIDATE_MIN_LEN || len > CANDIDATE_MAX_LEN) continue

    let pass = sameIntent(candidate, queryPlan)
    if (!pass) {
      const candDigits = trailingDigits(candidate)
      if (candDigits !== queryDigits) continue
      const diff = len - mainLen
      if (Math.abs(diff) > 1) continue
      const edits = damerauDistance(candidate, main)
      if (diff === 0) pass = edits <= CANDIDATE_MAX_EDIT
      else if (diff === -1) pass = edits === 1 && !main.includes(candidate)
      else pass = edits === 1 && candidate.charAt(candidate.length - 1) === mainLast && !NUMERAL_CHAR.test(candidate.slice(-1))
    }

    if (!pass && queryPlan.latin) {
      const pinned = pinyinMatch(candidate, latinQuery)
      if (pinned === true && len <= LATIN_PROMPT_MAX) pass = true
    }
    if (!pass) continue
    if (out.includes(candidate)) continue
    out.push(candidate)
  }
  return out
}

export interface SuggestPick {
  /** 强矫正：高置信纠错词（可直接提前发流） */
  strong: string[]
  /** 普通候选：Wave2 兜底（≤2） */
  titles: string[]
}

/** 从一条查询的全部引擎建议里，分别得到「强矫正」与「普通候选」 */
export function pickSuggestCandidates(raw: string, candidates: string[], plan?: QueryPlan): SuggestPick {
  const queryPlan = plan ?? buildQueryPlan(raw)
  const main = queryPlan.main
  const strong: string[] = []
  const latinQuery = main.replace(/\s+/g, '')

  if (queryPlan.latin && charLen(main) >= 2) {
    for (const suggestion of candidates) {
      if (strong.length >= CANDIDATE_MAX) break
      const candidate = normalizeQueryWd(suggestion)
      if (!candidate || candidate === main) continue
      if (!hasCjk(candidate) || charLen(candidate) > LATIN_PROMPT_MAX) continue
      if (pinyinMatch(candidate, latinQuery) !== true) continue
      if (!strong.includes(candidate)) strong.push(candidate)
    }
  } else if (charLen(main) >= 2) {
    for (const suggestion of candidates) {
      if (strong.length >= CANDIDATE_MAX) break
      const hit = extractPrefixCorrection(raw, suggestion, queryPlan)
      if (!hit || strong.includes(hit.candidate)) continue
      strong.push(hit.candidate)
    }
  }

  const titles = pickTitleCandidates(raw, candidates, queryPlan)
  return { strong, titles }
}

export interface SuggestResult {
  strong: string[]
  titles: string[]
  engine: string | null
}

export interface SuggestChainOptions {
  engines?: SuggestEngine[]
  loader?: JsonpLoader
  timeoutMs?: number
}

export interface SuggestChain {
  /** 链式取候选：首个「有建议返回」的引擎即停（过滤后为空也不再打下一家）；全失败静默返回空 */
  suggest(raw: string): Promise<SuggestResult>
  clear(): void
}

export function createSuggestChain(options: SuggestChainOptions = {}): SuggestChain {
  const engines = options.engines ?? SUGGEST_ENGINES
  const loader = options.loader ?? createJsonpLoader()
  const timeoutMs = options.timeoutMs ?? ENGINE_TIMEOUT_MS
  // 会话缓存建在工厂闭包里（不落模块级 Map，同词重搜/预取与 Wave2 共用同一次结果）
  const cache = new Map<string, Promise<SuggestResult>>()

  const run = async (raw: string): Promise<SuggestResult> => {
    const plan = buildQueryPlan(raw)
    if (!plan.main) return { strong: [], titles: [], engine: null }
    if (plan.latin) await ensurePinyin()
    // 用归一化主形问联想（去噪/简繁/紧凑后更准）：頭文字D→头文字d、庆余年粤语→庆余年
    const query = plan.main
    for (const engine of engines) {
      try {
        const data = await loader.load<unknown>(engine.buildUrl(query), {
          callbackParam: engine.callbackParam,
          timeoutMs
        })
        const picked = engine.pick(data)
        // 引擎成功返回建议即停：即使被闸门全部拒绝，也说明该词在这家没有更好的纠错
        if (!picked.length) continue
        const selected = pickSuggestCandidates(raw, picked, plan)
        return { ...selected, engine: engine.id }
      } catch {
        // 该引擎失败/超时/被拦截 → 静默落到下一家
      }
    }
    return { strong: [], titles: [], engine: null }
  }

  return {
    suggest(raw: string): Promise<SuggestResult> {
      const key = buildQueryPlan(raw).main
      if (!key) return Promise.resolve({ strong: [], titles: [], engine: null })
      let task = cache.get(key)
      if (!task) {
        task = run(raw).catch(() => ({ strong: [], titles: [], engine: null }))
        cache.set(key, task)
      }
      return task
    },
    clear() {
      cache.clear()
    }
  }
}
