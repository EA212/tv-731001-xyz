import { partialRatio, ratio, tokenSortRatio, weightedRatio } from 'rapidfuzz-js/fuzz'
import { similarity as diceSimilarity } from 'rapidfuzz-js/dice'
import { similarity as jaroWinkler } from 'rapidfuzz-js/jaro-winkler'
import type { Group } from '../types'
import { pinyinOf } from './enhance'
import { normalizeTitle, titleKey } from './normalize'

/**
 * 相关度信号层：把「查询 × 候选」拆成可独立演进的几个通道。
 * 标题字面用 rapidfuzz-js 的多策略合成；拼音/演职员/年份/类型备注是加分通道。
 */

/** 查询画像：一次查询只算一次。 */
export interface QueryProfile {
  /** 归一化文本（保留单空格分词） */
  text: string
  /** 归一化后去空白的紧凑键（精确比较） */
  key: string
  /** 纯拉丁/数字查询时的紧凑键，用于拼音通道；否则为空 */
  latin: string
  /** 4 位纯数字年份查询 */
  isYear: boolean
}

/** 候选画像：按片名+字段签名缓存。 */
export interface ItemProfile {
  text: string
  key: string
  actor: string
  director: string
  genre: string
  remarks: string
  year: string
  pinyinFull: string
  pinyinInitials: string
}

/** 标题字面相似度的合成权重（和为 1，各分量均为 0~1）。 */
const TITLE_MIX = {
  exact: 0.26,
  containment: 0.22,
  weighted: 0.18,
  tokenSort: 0.12,
  jaro: 0.08,
  dice: 0.14
} as const

const PURE_DIGITS = /^\d+$/
/** 标题相关度最低有效分：低于此值多为单字偶合，不参与排序（避免把无关结果顶到前面）。 */
const TITLE_FLOOR = 0.25
/** 拼音通道最低有效分：低于此值多为拉丁串与无关汉字首字母的偶合，不参与排序。 */
const PINYIN_FLOOR = 0.72

export function buildQueryProfile(raw: string): QueryProfile {
  const text = normalizeTitle(raw)
  const key = text.replace(/\s+/g, '')
  const latin = /^[a-z0-9]+$/.test(key) && /[a-z]/.test(key) ? key : ''
  return { text, key, latin, isYear: /^\d{4}$/.test(key) }
}

export function buildItemProfile(group: Group): ItemProfile {
  const text = normalizeTitle(group.name ?? '')
  const key = text.replace(/\s+/g, '')
  const vod = group.vod
  const pinyin = pinyinOf(text)
  return {
    text,
    key,
    actor: titleKey(vod?.actor ?? ''),
    director: titleKey(vod?.director ?? ''),
    genre: titleKey(vod?.class ?? ''),
    remarks: titleKey(vod?.remarks ?? ''),
    year: titleKey(vod?.year ?? ''),
    pinyinFull: pinyin?.full ?? '',
    pinyinInitials: pinyin?.initials ?? ''
  }
}

/**
 * 标题相关度 0~1。
 *  - exact：归一化后全等（简繁/数字/噪声差异已被抹平）
 *  - containment：子串包含（partialRatio 双向取大）
 *  - weighted：RapidFuzz WRatio，自动在子串/词序策略里取最优
 *  - tokenSort：词序无关（英文词序颠倒）
 *  - jaro：前缀敏感（短片名打字错位友好）
 *  - dice：字符 bigram 多重集重叠（漏字/多字容错）
 */
export function titleRelevance(query: QueryProfile, item: ItemProfile): number {
  if (!query.key || !item.key) return 0
  // 纯数字查询（年份/续集序号）只认字面命中，不做模糊：2019 不应被 2020 的相似度抬高
  if (PURE_DIGITS.test(query.key)) {
    if (query.key === item.key) return 1
    return item.key.includes(query.key) ? 0.55 : 0
  }
  const exact = query.key === item.key ? 1 : 0
  const containment = Math.max(partialRatio(query.text, item.text), partialRatio(query.key, item.key)) / 100
  const weighted = weightedRatio(query.text, item.text) / 100
  const tokenSort = tokenSortRatio(query.text, item.text) / 100
  const jaro = jaroWinkler(query.key, item.key)
  const dice = diceSimilarity(query.key, item.key)
  const total =
    exact * TITLE_MIX.exact +
    containment * TITLE_MIX.containment +
    weighted * TITLE_MIX.weighted +
    tokenSort * TITLE_MIX.tokenSort +
    jaro * TITLE_MIX.jaro +
    dice * TITLE_MIX.dice
  return total >= TITLE_FLOOR ? total : 0
}

/** 拼音通道 0~1：全拼 / 首字母（查询是拉丁串时才生效）；前缀命中给略低满分。 */
export function pinyinRelevance(query: QueryProfile, item: ItemProfile): number {
  if (!query.latin || (!item.pinyinFull && !item.pinyinInitials)) return 0
  let best = 0
  for (const candidate of [item.pinyinInitials, item.pinyinFull]) {
    if (!candidate) continue
    best = Math.max(best, ratio(query.latin, candidate) / 100)
    if (query.latin.length >= 3) {
      best = Math.max(best, (partialRatio(query.latin, candidate) / 100) * 0.92)
    }
  }
  return best >= PINYIN_FLOOR ? best : 0
}

/** 演职员通道 0~1：演员/导演字段命中（解决「搜演员名不出其作品」）。 */
export function castRelevance(query: QueryProfile, item: ItemProfile): number {
  if (query.key.length < 2) return 0
  return Math.max(fieldHit(query.key, item.actor), fieldHit(query.key, item.director))
}

/** 年份通道：4 位年份查询命中 vod_year。 */
export function yearRelevance(query: QueryProfile, item: ItemProfile): number {
  return query.isYear && item.year ? (item.year.includes(query.key) ? 1 : 0) : 0
}

/** 类型 / 备注通道：弱信号。 */
export function metaRelevance(query: QueryProfile, item: ItemProfile): number {
  if (query.key.length < 2) return 0
  return Math.max(fieldHit(query.key, item.genre), fieldHit(query.key, item.remarks))
}

/** 字段命中：包含即满分；否则只认足够像的模糊匹配，避免弱巧合抬分。 */
function fieldHit(key: string, field: string): number {
  if (!field || field.length < 2) return 0
  if (field.includes(key)) return 1
  if (key.length < 3) return 0
  const similarity = partialRatio(key, field) / 100
  return similarity >= 0.62 ? similarity * 0.65 : 0
}
