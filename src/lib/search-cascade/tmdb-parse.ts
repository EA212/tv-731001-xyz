/**
 * TMDb /search/multi 响应 → 规范形候选（纯函数，零网络）。
 *
 * 能力边界（实测）：TMDb 不纠错（"变形金钢5" 返回空），只负责
 * 跨语言别名（Initial D → 头文字D）、人物 known_for（周星驰 → 功夫/少林足球）、续集 → 系列基础形。
 */
import { hasCjk, normalizeQueryWd, parseSeason } from './plan'

export interface TmdbKnownFor {
  title?: string
  name?: string
}

export interface TmdbSearchItem {
  media_type?: string
  title?: string
  name?: string
  original_title?: string
  original_name?: string
  popularity?: number
  known_for?: TmdbKnownFor[]
}

export interface TmdbSearchPayload {
  results?: TmdbSearchItem[]
}

const TOP_K = 5
const TITLE_MIN_LEN = 2
const TITLE_MAX_LEN = 12

function charLen(text: string): number {
  return Array.from(text).length
}

/** 规范形：查询侧归一化 → 剥续集标记/尾部数字得基础形；过长或过短丢弃。 */
export function canonicalTitle(title: string): string {
  const normalized = normalizeQueryWd(title)
  if (!normalized) return ''
  const parsed = parseSeason(normalized)
  const base = parsed.season != null && parsed.base ? parsed.base : normalized
  const len = charLen(base)
  if (len < TITLE_MIN_LEN || len > TITLE_MAX_LEN) return ''
  return base
}

function personMatches(query: string, personName: string): boolean {
  const q = query.replace(/\s+/g, '')
  const p = personName.replace(/\s+/g, '')
  if (!q || !p) return false
  if (q === p) return true
  if (charLen(q) < 2 || charLen(p) < 2) return false
  // 多词查询（"吴京 流浪地球"）里人名 token 被整串包含
  return q.includes(p) || p.includes(q)
}

/**
 * 解析候选：movie/tv 取 CJK 标题（含 original_*）剥基础形；person 取近似 top-1 人物的 known_for 前 2。
 * 结果按基础形字数升序（最短基础形优先：Initial D 的 OVA 长标题排在《头文字D》之后），去重截断 ≤limit。
 */
export function parseTmdbCandidates(raw: string, payload: TmdbSearchPayload | null | undefined, limit = 2): string[] {
  const results = Array.isArray(payload?.results) ? payload.results.slice(0, TOP_K) : []
  if (!results.length) return []
  const query = normalizeQueryWd(raw)
  const collected: string[] = []

  const push = (value: unknown) => {
    const original = String(value ?? '').trim()
    if (!original || !hasCjk(original)) return
    const base = canonicalTitle(original)
    if (!base || collected.includes(base)) return
    collected.push(base)
  }

  for (const item of results) {
    const media = item.media_type
    if (media === 'movie' || media === 'tv') {
      push(item.title)
      push(item.name)
      push(item.original_title)
      push(item.original_name)
    } else if (media === 'person') {
      const personName = normalizeQueryWd(String(item.name ?? ''))
      if (!personName || !personMatches(query, personName)) continue
      const known = Array.isArray(item.known_for) ? item.known_for.slice(0, 2) : []
      for (const related of known) push(related.title ?? related.name)
    }
  }

  return collected.sort((a, b) => charLen(a) - charLen(b)).slice(0, limit)
}
