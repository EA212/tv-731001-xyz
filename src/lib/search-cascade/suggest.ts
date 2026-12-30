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
import { ensurePinyin, pinyinMatch, pinyinOf } from '../search-rank/enhance'
import { createJsonpLoader, type JsonpLoader } from './jsonp'
import { buildQueryPlan, hasCjk, normalizeQueryWd, parseSeason, type QueryPlan } from './plan'

/**
 * 长尾污染词：普通候选命中即丢（“强矫正跨度抽取”不依赖此表，能从前缀里把矫正词头抽出来）。
 * 只收明确的长尾后缀，不收可能出现在真实片名里的词（如 电影/小说/剧情/演员/关系），
 * 否则「低俗小说」「天堂电影院」会被误杀（2026-12 实测踩坑）。
 */
export const SUGGEST_LONG_TAIL =
  /(?:在线观看|免费观看|免费看|完整版|高清|超清|蓝光|1080P|下载|迅雷|全集|豆瓣|观后感|解说|预告片|国语版|粤语版|普通话版|资源|在线播放|手机版|网页版|是什么|有哪些|多少|哪里|什么时候)/

/** AI 提示用的联想候选池上限：清洗后最多给模型多少个片名候选。 */
export const SUGGEST_POOL_MAX = 12

/**
 * 把联想建议清洗成「片名候选池」：按长尾词切出前缀，长度 2–16，去重后保序截断。
 * 只做确定性清洗，不在这里判对错——是不是用户想要的片名由 AI/后续流验证决定。
 */
const TRAILING_NOISE = /(?:电影|电视剧|动画片|动漫|综艺|高清|完整版|全集)$/

export function extractSuggestionTitles(suggestions: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const suggestion of suggestions) {
    const text = String(suggestion ?? '').trim().replace(/\s+/g, ' ')
    if (!text) continue
    let candidate = text.split(SUGGEST_LONG_TAIL)[0].trim()
    // 尾部通用词再剥一层（电影/高清…），但不能伤到「天堂电影院」这类本身以「电影」开头的片名
    while (Array.from(candidate).length > 2 && TRAILING_NOISE.test(candidate)) {
      candidate = candidate.replace(TRAILING_NOISE, '').trim()
    }
    if (!candidate) continue
    const len = Array.from(candidate).length
    if (len < 2 || len > 16) continue
    if (!/[\u4e00-\u9fffA-Za-z]/.test(candidate)) continue
    const key = normalizeQueryWd(candidate)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(candidate)
    if (out.length >= SUGGEST_POOL_MAX) break
  }
  return out
}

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
/** 取值器：返回同一建议前缀里的全部合法矫正跨度（±1 长度各一个，用于深抽投票）。 */
export function extractPrefixCorrections(raw: string, suggestion: string, plan?: QueryPlan): { candidate: string; edits: number }[] {
  const queryPlan = plan ?? buildQueryPlan(raw)
  const main = queryPlan.main
  const mainChars = Array.from(main)
  if (mainChars.length < 2 || queryPlan.latin) return []
  const chars = Array.from(normalizeQueryWd(suggestion))
  if (!chars.length) return []
  const mainDigits = trailingDigits(main)
  const mainLast = main.charAt(main.length - 1)
  const out: { candidate: string; edits: number }[] = []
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
    out.push({ candidate: span, edits })
  }
  return out
}

/**
 * 快通道（t=0 立即发流）只取单个最佳跨度：编辑距离优先、其次长度差最小。
 * 更宽的“多跨度”结果交给门控后的深抽（extractDeepStrong）使用，避免快速通道误报。
 */
export function extractPrefixCorrection(raw: string, suggestion: string, plan?: QueryPlan): { candidate: string; edits: number } | null {
  const queryPlan = plan ?? buildQueryPlan(raw)
  const main = queryPlan.main
  const mainLen = charLen(main)
  const mainLast = main.charAt(main.length - 1)
  let best: { candidate: string; edits: number; lenDiff: number } | null = null
  for (const hit of extractPrefixCorrections(raw, suggestion, queryPlan)) {
    const spanLen = charLen(hit.candidate)
    // 仅用于 tie-break：上一行已保证 span 是前缀且尾字满足约束（+1 时末字等于原词末字）
    const diff = spanLen - mainLen
    if (diff === 1 && hit.candidate.charAt(spanLen - 1) !== mainLast) continue
    const better = !best || hit.edits < best.edits || (hit.edits === best.edits && Math.abs(diff) < Math.abs(best.lenDiff))
    if (better) best = { candidate: hit.candidate, edits: hit.edits, lenDiff: diff }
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

/* ---------------------------------------------------------------- 二跳探测（门控后才启用）

 * 实测（179 条电影错字数据集，真实百度）：
 *  - 无条件四路探测会让正常片名的「强候选非空」达 50.9%（误发错误候选流）→ 不能默认开；
 *  - 仅在「首轮无强候选 + 主查询 1000ms 仍零相关」时启用二跳：raw 无强候选的 21/103 条里最多救回 13 条；
 *  - 增强抽取（分段 + 多建议投票）同样只在二跳路径启用（raw 单路立即发流时实测误报 10.9%）。
 */

/** 二跳探测后缀：真实百度上 +在线观看 / +电影 能把低俗说→低俗小说 这类正确词带出来 */
export const DEEP_PROBE_SUFFIXES = ['在线观看', '电影'] as const
export const DEEP_CANDIDATE_MAX = 2
const DEEP_SEGMENT_SPLIT =
  /(?:还是|或者|和|与|哪个|什么意思|是什么|有哪些|怎么|为什么|哪里|在线观看|免费观看|免费看|完整版|高清|演员表|演员|电视剧|电影|剧情|歌曲|主题曲|票房|豆瓣|百度|图片|头像|台词|简介|小说|原著|游戏|观后感|下载|观看|上映|导演|主演|列表|大全|排名|什么时候|多少|全集|解说|预告片|续作)/g

export interface DeepCandidate {
  wd: string
  edits: number
  lenDiff: number
  votes: number
  order: number
}

/**
 * 二跳探测词：只用归一化主形（避免噪声/繁体带偏联想），全拼 + 后缀模板；纯拉丁/单字不探测。
 * 需要 pinyin-pro 已就绪（suggest 链会在调用前 ensurePinyin）。
 */
export function buildDeepProbeQueries(raw: string, plan?: QueryPlan): string[] {
  const queryPlan = plan ?? buildQueryPlan(raw)
  const main = queryPlan.main
  const mainLen = charLen(main)
  if (!main || mainLen < 2 || queryPlan.latin) return []
  const out: string[] = []
  if (hasCjk(main)) {
    const pair = pinyinOf(main)
    if (pair?.full && pair.full !== main && /^[a-z0-9]+$/.test(pair.full)) out.push(pair.full)
  }
  for (const suffix of DEEP_PROBE_SUFFIXES) out.push(`${main} ${suffix}`)
  return [...new Set(out)].filter(query => query && query !== main)
}

/**
 * 深抽：整句前缀 + 分段前缀（切掉“还是/演员表/在线观看/电影”等连接词，覆盖中段正确词），
 * 跨建议、跨探测投票合并；排序 = 编辑距离 → 长度差 → 票数 → 出现顺序。
 */
export function extractDeepStrong(raw: string, suggestionLists: string[][], plan?: QueryPlan): DeepCandidate[] {
  const queryPlan = plan ?? buildQueryPlan(raw)
  const main = queryPlan.main
  const mainLen = charLen(main)
  if (!main || mainLen < 2 || queryPlan.latin) return []
  const map = new Map<string, DeepCandidate>()
  let order = 0
  const addCandidate = (wd: string, edits: number) => {
    if (!wd || wd === main) return
    const hit = map.get(wd)
    if (hit) {
      hit.votes += 1
      return
    }
    map.set(wd, { wd, edits, lenDiff: charLen(wd) - mainLen, votes: 1, order: order++ })
  }
  for (const list of suggestionLists) {
    for (const rawSuggestion of list) {
      const text = String(rawSuggestion ?? '').trim()
      if (!text) continue
      // 同一条建议只记 1 票（整句前缀与分段前缀命中同一候选不重复计票）
      const local = new Map<string, number>()
      const collect = (hits: { candidate: string; edits: number }[]) => {
        for (const hit of hits) if (!local.has(hit.candidate)) local.set(hit.candidate, hit.edits)
      }
      collect(extractPrefixCorrections(raw, text, queryPlan))
      const segments = text
        .split(DEEP_SEGMENT_SPLIT)
        .map(segment => normalizeQueryWd(segment))
        .filter(Boolean)
      for (const segment of segments) collect(extractPrefixCorrections(raw, segment, queryPlan))
      // 截断抑制：同建议里已有“多一字”合法跨度时，其等长前缀（低俗小 vs 低俗小说）多是残词噪声
      const entries = [...local.entries()]
      for (const [candidate, edits] of entries) {
        const isTruncation = charLen(candidate) === mainLen &&
          entries.some(([other]) => charLen(other) === mainLen + 1 && other.startsWith(candidate))
        if (!isTruncation) addCandidate(candidate, edits)
      }
    }
  }
  return [...map.values()].sort(
    (a, b) => a.edits - b.edits || Math.abs(a.lenDiff) - Math.abs(b.lenDiff) || b.votes - a.votes || a.order - b.order
  )
}

/** 二跳最终候选（≤2，按置信度排序） */
export function pickDeepCorrections(raw: string, suggestionLists: string[][], plan?: QueryPlan): string[] {
  return extractDeepStrong(raw, suggestionLists, plan).slice(0, DEEP_CANDIDATE_MAX).map(candidate => candidate.wd)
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
  /** 快速路径：首个「有建议返回」的引擎即停（过滤后为空也不再打下一家）；全失败静默返回空 */
  suggest(raw: string): Promise<SuggestResult>
  /**
   * 多源候选池：百度 / 必应 / 360 并行取原始建议并合并去重。
   * 只给弱路径（二跳深抽 / AI 候选裁决）使用，不参与快路径的强矫正计时；
   * 快路径调用 suggest() 时会顺手预热本池，门控命中时通常已就绪。
   */
  pool(raw: string): Promise<string[]>
  /** 二跳探测（仅在级联门控命中后调用）：全拼/在线观看/电影探测 + 多源候选池，深抽聚合 → ≤2 候选 */
  deepSuggest(raw: string): Promise<string[]>
  clear(): void
}

interface RawSuggestResult {
  list: string[]
  engine: string | null
}

export function createSuggestChain(options: SuggestChainOptions = {}): SuggestChain {
  const engines = options.engines ?? SUGGEST_ENGINES
  const loader = options.loader ?? createJsonpLoader()
  const timeoutMs = options.timeoutMs ?? ENGINE_TIMEOUT_MS
  // 会话缓存建在工厂闭包里（不落模块级 Map，同词重搜/预取/二跳共用同一次引擎结果）
  const cache = new Map<string, Promise<SuggestResult>>()
  const deepCache = new Map<string, Promise<string[]>>()
  const rawCache = new Map<string, Promise<RawSuggestResult>>()
  const poolCache = new Map<string, Promise<string[]>>()
  /** 单引擎结果缓存：快速链与多源池对同一词只打一次引擎。 */
  const engineCache = new Map<string, Promise<string[]>>()

  const fetchEngine = (engine: SuggestEngine, query: string): Promise<string[]> => {
    const key = `${engine.id}\u0000${query}`
    let task = engineCache.get(key)
    if (!task) {
      task = loader
        .load<unknown>(engine.buildUrl(query), { callbackParam: engine.callbackParam, timeoutMs })
        .then(data => engine.pick(data))
        .catch(() => [])
      engineCache.set(key, task)
    }
    return task
  }

  const fetchRaw = async (query: string): Promise<RawSuggestResult> => {
    for (const engine of engines) {
      const picked = await fetchEngine(engine, query)
      // 引擎成功返回建议即停：即使被闸门全部拒绝，也说明该词在这家没有更好的纠错
      if (!picked.length) continue
      return { list: picked, engine: engine.id }
    }
    return { list: [], engine: null }
  }

  const ensurePool = (raw: string): Promise<string[]> => {
    const plan = buildQueryPlan(raw)
    if (!plan.main) return Promise.resolve([])
    const key = plan.main
    let task = poolCache.get(key)
    if (!task) {
      // 并行问所有引擎；某家失败/超时由 fetchEngine 吞掉，不拖累其它家
      task = Promise.all(engines.map(engine => fetchEngine(engine, plan.main))).then(lists =>
        [...new Set(lists.flat())]
      )
      poolCache.set(key, task)
    }
    return task
  }

  const fetchRawCached = (query: string): Promise<RawSuggestResult> => {
    let task = rawCache.get(query)
    if (!task) {
      task = fetchRaw(query).catch(() => ({ list: [], engine: null }))
      rawCache.set(query, task)
    }
    return task
  }

  const run = async (raw: string): Promise<SuggestResult> => {
    const plan = buildQueryPlan(raw)
    if (!plan.main) return { strong: [], titles: [], engine: null }
    if (plan.latin) await ensurePinyin()
    // 快路径只要百度等首家的速度：先发强矫正查询；同时后台预热多源池给弱路径/AI 用
    void ensurePool(raw).catch(() => [])
    // 用归一化主形问联想（去噪/简繁/紧凑后更准）：頭文字D→头文字d、庆余年粤语→庆余年
    const result = await fetchRawCached(plan.main)
    if (!result.list.length) return { strong: [], titles: [], engine: null }
    const selected = pickSuggestCandidates(raw, result.list, plan)
    return { ...selected, engine: result.engine }
  }

  const runDeep = async (raw: string): Promise<string[]> => {
    const plan = buildQueryPlan(raw)
    if (!plan.main || charLen(plan.main) < 2 || plan.latin) return []
    await ensurePinyin()
    const probes = buildDeepProbeQueries(raw, plan)
    // 多源候选池（百度+必应+360）与探测一起作为深抽输入：不调用 AI 也能吃到必应的正解
    const [poolList, probeResults] = await Promise.all([
      ensurePool(raw).catch(() => [] as string[]),
      Promise.allSettled(probes.map(query => fetchRawCached(query)))
    ])
    const lists: string[][] = []
    if (poolList.length) lists.push(poolList)
    for (const result of probeResults) {
      if (result.status === 'fulfilled' && result.value.list.length) lists.push(result.value.list)
    }
    return pickDeepCorrections(raw, lists, plan)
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
    pool(raw: string): Promise<string[]> {
      return ensurePool(raw).catch(() => [])
    },
    deepSuggest(raw: string): Promise<string[]> {
      const key = buildQueryPlan(raw).main
      if (!key) return Promise.resolve([])
      let task = deepCache.get(key)
      if (!task) {
        task = runDeep(raw).catch(() => [])
        deepCache.set(key, task)
      }
      return task
    },
    clear() {
      cache.clear()
      deepCache.clear()
      rawCache.clear()
      poolCache.clear()
      engineCache.clear()
    }
  }
}
