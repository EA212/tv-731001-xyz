import { toSimplified } from './enhance'
import { convertNumerals } from './numeral'

/**
 * 片名归一化：把「同一部片的不同写法」收敛到同一可比形式。
 * 顺序：NFKC/小写 → 繁化简 → 数字归一 → 版本/画质噪声剥离 → 标点符号转空格。
 * 只做确定性的字面变换，不做别名与语义扩展。
 */

// 版本/语种/画质/集数附注：只剥「同一部片的版本说明」，作品名本身的剧场版/前传等保留
const CN_NOISE =
  /(?:蓝光版|蓝光|高清版|高清|超清版|超清|未删减完整版|未删减版|未删减|完整版|国语版|粤语版|普通话版|普通话|国粤双语|国语|粤语|台语|双语|中文字幕|中英双字|中英字幕|中字|字幕版|已完结|完结|更新至第?\d+集|全\d+集)/g
const LATIN_NOISE =
  /\b(?:hd|hdtv|bd|bdrip|hdrip|dvdrip|web-?dl|bluray|remux|4k|1080p|720p|2160p|h264|h265|x264|x265)\b/g
const NON_WORD = /[^\p{L}\p{N}]+/gu

/** 剥离版本/语种/画质/集数附注（片名语义不变；查询侧与排序侧共用同一份词表）。 */
export function stripTitleNoise(text: string): string {
  return text.replace(CN_NOISE, ' ').replace(LATIN_NOISE, ' ')
}

export function normalizeTitle(raw: string): string {
  if (!raw) return ''
  let text = String(raw).normalize('NFKC').toLowerCase()
  text = toSimplified(text)
  text = convertNumerals(text)
  text = stripTitleNoise(text)
  return text.replace(NON_WORD, ' ').trim()
}

/** 精确比较与分组用的紧凑键：归一化后再去掉全部空白。 */
export function titleKey(raw: string): string {
  return normalizeTitle(raw).replace(/\s+/g, '')
}

/** 归一化后是否同一部片（仅字面等价：繁简/数字/噪声差异不算差异）。 */
export function sameTitle(a: string, b: string): boolean {
  return titleKey(a) === titleKey(b)
}
