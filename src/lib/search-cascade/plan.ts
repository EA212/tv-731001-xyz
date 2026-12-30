/**
 * 查询规划（纯函数，零副作用）：把用户原话规划成「采集站存储形态」的 wd 候选。
 *
 * 采集站 provide 是 `vod_name LIKE '%wd%'` 连续子串匹配：用户输入与站内存储字面不一致就整片零召回。
 * 这里只做确定性字面改写（不改语义、不猜别名）：归一化主形 + 规则变体族（续集中文化 / 词序 / 分词 /
 * 虚词脱落 / 去年份 / 基础形），由 cascade 决定在哪个波次发送。
 *
 * 与 `normalizeTitle` 的关键区别：排序侧把数字归一（第二季→第2季），**查询侧绝不能做**——
 * 「庆余年第二季」是 18 站 34 条，归一后的「庆余年第2季」只剩 2 站 14 条。
 */
import { toSimplified } from '../search-rank/enhance'
import { stripTitleNoise } from '../search-rank/normalize'
import { convertNumerals } from '../search-rank/numeral'

export type VariantKind = 'seasonZh' | 'wordOrder' | 'token' | 'deParticle' | 'yearStrip' | 'base'

export interface QueryVariant {
  wd: string
  kind: VariantKind
}

export interface QueryHints {
  sequel: boolean
  particle: boolean
  year: boolean
  noise: boolean
  trad: boolean
  latin: boolean
}

export interface QueryPlan {
  /** 用户原话（trim 后） */
  raw: string
  /** 归一化主形（第一个发上游的 wd） */
  main: string
  /** 规则变体（已去重、已按优先级截到 ≤2 个） */
  variants: QueryVariant[]
  /** 原始意图里的季数（排序通道用）；无则 null */
  season: number | null
  /** 续集解析出的基础形（"庆余年"）；无续集标记时为 '' */
  seasonBase: string
  /** 原始意图里的年份（"流浪地球2019" → 2019）；纯 4 位数字片名时为 null */
  year: string | null
  /** 纯拉丁/数字查询（拼音/首字母路径） */
  latin: boolean
  /** 空格分词后的词（词序变体与多词实体拆分的输入；未做 CJK 压缩） */
  tokens: string[]
  hints: QueryHints
}

/** 查询专属去噪：观看/版本/后缀附注（语种/画质/集数已在 stripTitleNoise 词表里）。 */
const QUERY_NOISE =
  /(?:在线观看|免费观看|免费看|在线看|高清在线|全集|续作|新版|重制版|导演剪辑版|加长版|预告片|原声版|电影解说|解说|抢先版|枪版)/g
const NON_WORD = /[^\p{L}\p{N}]+/gu
const HAN = /\p{Script=Han}/u
const ONLY_HAN = /^\p{Script=Han}+$/u
const SEASON_ZH = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
const VARIANT_BUDGET = 2

export function hasCjk(text: string): boolean {
  return HAN.test(text)
}

function isCjkChar(ch: string): boolean {
  return Boolean(ch) && HAN.test(ch)
}

/** 只压缩 CJK 相邻空格，保留拉丁词间空格（"Initial D" 站内带空格存储）。 */
function compactCjkSpaces(text: string): string {
  const parts = text.split(' ').filter(Boolean)
  let out = ''
  for (const part of parts) {
    if (!out) {
      out = part
      continue
    }
    const prev = out.charAt(out.length - 1)
    const next = part.charAt(0)
    out += isCjkChar(prev) && isCjkChar(next) ? part : ` ${part}`
  }
  return out
}

/**
 * 查询噪声剥离后的可读文本（NFKC/小写/t2s/去噪，保留标点与空格；不压空格、不做数字归一）。
 * 排序侧建查询画像时也先过这里：查询里的「原声版/预告片」等附注不该主导相关度。
 */
export function stripQueryNoise(raw: string): string {
  if (!raw) return ''
  let text = String(raw).normalize('NFKC').toLowerCase()
  text = toSimplified(text)
  text = text.replace(QUERY_NOISE, ' ')
  return stripTitleNoise(text)
}

/** 归一化但不压 CJK 空格：只用于取词（tokens）。 */
function normalizeSpaced(raw: string): string {
  return stripQueryNoise(raw).replace(NON_WORD, ' ').trim().replace(/\s+/g, ' ')
}

/**
 * 查询侧主形：NFKC → 小写 → 繁化简 → 去噪 → 标点转空格 → 只压 CJK 空格。
 * 不做数字归一（保留「第二季」原形态），不做别名/语义扩展。
 */
export function normalizeQueryWd(raw: string): string {
  return compactCjkSpaces(normalizeSpaced(raw))
}

export interface SeasonInfo {
  /** 季/部/集/期数字；无则 null */
  season: number | null
  /** 去掉季数标记后的基础形；无季数标记时为 '' */
  base: string
  /** 片名 + 尾部年份连写时摘出的年份；纯 4 位数字片名不算年份 */
  year: string | null
}

function numeralToInt(token: string): number | null {
  const digits = convertNumerals(token).replace(/[^\d]/g, '')
  if (!digits) return null
  const value = Number(digits)
  return Number.isFinite(value) && value >= 1 && value <= 99 ? value : null
}

function extractYear(text: string): string | null {
  if (/^\d{4}$/.test(text.replace(/\s+/g, ''))) return null
  const match = text.match(/(?:^|[^\d])(\d{3,4})(?!\d)/)
  return match ? match[1] : null
}

function trailingDigits(text: string): { base: string; digits: string } | null {
  const match = text.match(/(\d+)$/)
  if (!match) return null
  const digits = match[1]
  const base = text.slice(0, text.length - digits.length).trim()
  return { base, digits }
}

/** 在已归一化（normalizeQueryWd 产物）文本上解析季数：主形与候选片名共用同一规则。 */
function parseSeasonNormalized(text: string): SeasonInfo {
  if (!text) return { season: null, base: '', year: null }
  const year = extractYear(text)

  // 1) 显式「第X季/部/集/期」（任意位置优先）
  const explicit = text.match(/第\s*([0-9零〇○一二两三四五六七八九十]+)\s*[季部集期]/)
  if (explicit) {
    const season = numeralToInt(explicit[1])
    if (season != null) {
      const start = explicit.index ?? 0
      const rest = `${text.slice(0, start)} ${text.slice(start + explicit[0].length)}`
      const base = compactCjkSpaces(rest.replace(/\s+/g, ' ').trim())
      return { season, base, year }
    }
  }

  // 2) 拉丁写法 Season N / S N
  const latinSeason = text.match(/\bseason\s*(\d{1,2})\b/) ?? text.match(/\bs(\d{1,2})\b/)
  if (latinSeason) {
    const season = Number(latinSeason[1])
    if (season >= 1 && season <= 99) {
      const rest = text.replace(latinSeason[0], ' ').replace(/\s+/g, ' ').trim()
      return { season, base: compactCjkSpaces(rest), year }
    }
  }

  // 3) 尾部裸数字 1–2 位（≥3 位是年份，不当季数）
  const tail = trailingDigits(text)
  if (tail) {
    if (tail.base && tail.digits.length <= 2) {
      const season = Number(tail.digits)
      if (season >= 1 && season <= 99) return { season, base: tail.base, year }
    }
    return { season: null, base: '', year }
  }

  // 4) 尾部罗马数字 / 中文数字（经 convertNumerals 归一后按尾部数字判断）
  const converted = convertNumerals(text)
  if (converted !== text && trailingDigits(converted)) {
    const token = text.match(/([零〇○一二两三四五六七八九十百]+|ii|iii|iv|vi|vii|viii|ix|xi|xii)$/i)
    if (token) {
      const value = numeralToInt(token[1])
      if (value != null) {
        const base = text.slice(0, text.length - token[1].length).trim()
        if (base) return { season: value, base, year }
      }
    }
  }

  return { season: null, base: '', year }
}

/** 季数解析（查询与候选片名共用）：先做查询侧归一化（t2s + 去噪 + 紧凑），再按规则解析。 */
export function parseSeason(raw: string): SeasonInfo {
  return parseSeasonNormalized(normalizeQueryWd(raw))
}

function seasonWord(season: number): string {
  return season >= 1 && season <= 10 ? SEASON_ZH[season] : String(season)
}

/**
 * 查询规划：main + 规则变体族（预算 ≤2，优先级 seasonZh > wordOrder > token > deParticle > yearStrip > base）。
 * 无可剥/无标记的查询（单字、纯数字片名）不产生任何变体 → 不级联。
 */
export function buildQueryPlan(raw: string): QueryPlan {
  const input = String(raw ?? '').trim()
  const spaced = normalizeSpaced(input)
  const main = compactCjkSpaces(spaced)
  const tokens = spaced ? spaced.split(' ') : []
  const info = main ? parseSeasonNormalized(main) : { season: null, base: '', year: null }
  const key = main.replace(/\s+/g, '')
  const latin = /^[a-z0-9]+$/.test(key) && /[a-z]/.test(key)

  const rawLower = input.normalize('NFKC').toLowerCase()
  const simplified = toSimplified(rawLower)
  const trad = simplified !== rawLower
  const noise = simplified.replace(NON_WORD, '') !== main.replace(NON_WORD, '')

  const variants: QueryVariant[] = []
  const push = (wd: string, kind: VariantKind) => {
    const clean = wd.trim()
    if (!clean || clean === main) return
    if (variants.some(variant => variant.wd === clean)) return
    if (variants.length >= VARIANT_BUDGET) return
    variants.push({ wd: clean, kind })
  }

  // ① 续集中文化：庆余年2 → 庆余年第二季（A 类只认存储形态）
  if (info.season != null && info.base) {
    push(`${info.base}第${seasonWord(info.season)}季`, 'seasonZh')
  }

  if (info.season == null && tokens.length === 2 && tokens.every(token => ONLY_HAN.test(token)) && tokens[0] !== tokens[1]) {
    // ② 词序变体：柯南 名侦探 → 名侦探柯南（A 类整串 LIKE 不认倒序）
    push(`${tokens[1]}${tokens[0]}`, 'wordOrder')
    // ③ 多词实体拆分：吴京 流浪地球 → 流浪地球 / 吴京（长词优先，人名走演员/人物通道）
    const tokenCandidates = tokens
      .filter(token => ONLY_HAN.test(token) && Array.from(token).length >= 2)
      .sort((a, b) => Array.from(b).length - Array.from(a).length)
    for (const token of tokenCandidates) push(token, 'token')
  }

  // ④ 虚词脱落：夏洛特的烦恼 → 夏洛特烦恼
  if (/[的之]/.test(main)) {
    const stripped = compactCjkSpaces(main.replace(/[的之]/g, ' ').replace(/\s+/g, ' ').trim())
    if (Array.from(stripped).length >= 2) push(stripped, 'deParticle')
  }

  // ⑤ 年份剥离：流浪地球2019 → 流浪地球（纯 4 位数字片名不处理）
  if (info.year) {
    const stripped = compactCjkSpaces(main.replace(/\d{3,4}/g, ' ').replace(/\s+/g, ' ').trim())
    if (stripped && stripped !== main) push(stripped, 'yearStrip')
  }

  // ⑥ 基础形：庆余年2 → 庆余年（系列总览兜底，优先级最低）
  if (info.season != null && info.base) push(info.base, 'base')

  return {
    raw: input,
    main,
    variants,
    season: info.season,
    seasonBase: info.base,
    year: info.year,
    latin,
    tokens,
    hints: {
      sequel: info.season != null,
      particle: /[的之]/.test(main),
      year: info.year != null,
      noise,
      trad,
      latin
    }
  }
}
