/** 采集站字段 → FilmProfile：纯函数映射，缺失字段给安全默认值。 */
import type { FilmProfile, VodFields } from './types'

const FIELD_KEYS = [
  'year',
  'score',
  'class',
  'actor',
  'director',
  'area',
  'lang',
  'content',
  'remarks'
] as const

/** 合并同名影片的多站字段：先到的非空值胜出，保证结果稳定。 */
export function mergeVodFields(prev: VodFields | undefined, next: VodFields): VodFields {
  const merged: VodFields = { ...prev }
  for (const key of FIELD_KEYS) {
    const value = next[key]?.trim()
    if (!value) continue
    if (!merged[key]) {
      merged[key] = value
      continue
    }
    // 评分：先到的站常给 0.0，不能挡住后面有效评分
    if (key === 'score' && !isValidScore(merged[key]) && isValidScore(value)) {
      merged[key] = value
    }
  }
  return merged
}

/** 采集站评分合法区间 0~10，0 视为未评分。 */
const isValidScore = (raw: string): boolean => {
  const value = Number.parseFloat(raw)
  return Number.isFinite(value) && value > 0 && value <= 10
}

/** 采集站列表常用 , / 、 | 分隔多值，英文人名中的空格不拆。 */
const splitList = (raw: string | undefined, limit: number): string[] => {
  if (!raw) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of raw.split(/[,，、/|;；]+/)) {
    const value = part.trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    out.push(value)
    if (out.length >= limit) break
  }
  return out
}

const parseYear = (raw?: string): string => raw?.match(/\d{4}/)?.[0] ?? ''
const parseScore = (raw?: string): number => {
  const value = Number.parseFloat(raw ?? '')
  return Number.isFinite(value) && value > 0 && value <= 10 ? Math.round(value * 10) / 10 : 0
}

/** 有任一可展示字段才算有效档案，避免历史/分享入口凭空卡片。 */
export function hasVodProfile(fields?: VodFields): boolean {
  if (!fields) return false
  return FIELD_KEYS.some(key => Boolean(fields[key]?.trim()))
}

export function vodToProfile(fields: VodFields | undefined, name: string): FilmProfile | null {
  if (!fields || !hasVodProfile(fields)) return null
  return {
    query: name,
    source: 'vod',
    title: name,
    originalTitle: '',
    year: parseYear(fields.year),
    runtime: 0,
    voteAverage: parseScore(fields.score),
    genres: splitList(fields.class, 8),
    countries: splitList(fields.area, 6),
    languages: splitList(fields.lang, 6),
    overview: fields.content?.trim() ?? '',
    director: splitList(fields.director, 4),
    cast: splitList(fields.actor, 12),
    cinematography: [],
    music: [],
    collection: null,
    companies: [],
    keywords: [],
    tagline: '',
    imdbId: '',
    remarks: fields.remarks?.trim() ?? '',
    poster: null,
    backdrop: null
  }
}
