/**
 * 片名数字归一：中文数字 / 罗马数字 → 阿拉伯数字（纯函数，零依赖）。
 *
 * 片名里的数字写法高度受限：中文数字（一~九、十百千万亿、两、廿、卅、财务大写）、
 * 逐位写法（二〇一二）、Unicode 罗马数字（Ⅰ~Ⅻ，经 NFKC 会先变成 ASCII）与
 * 独立罗马记号（II、III、IV…）。只要求「查询与候选走同一规则后可比较」，
 * 不追求语言学上的正确性；无法确定含义的一律原样保留。
 */

const DIGITS: Record<string, number> = {
  '零': 0, '〇': 0, '○': 0,
  '一': 1, '壹': 1,
  '二': 2, '贰': 2, '貳': 2, '两': 2, '兩': 2,
  '三': 3, '叁': 3, '參': 3,
  '四': 4, '肆': 4,
  '五': 5, '伍': 5,
  '六': 6, '陆': 6, '陸': 6,
  '七': 7, '柒': 7,
  '八': 8, '捌': 8,
  '九': 9, '玖': 9
}

const UNITS: Record<string, number> = {
  '十': 10, '拾': 10,
  '百': 100, '佰': 100,
  '千': 1000, '仟': 1000,
  '万': 10000, '萬': 10000,
  '亿': 100000000, '億': 100000000
}

const CN_RUN = /[零〇○一二三四五六七八九十百千万亿两廿卅壹贰貳叁參肆伍陆陸柒捌玖拾佰仟萬億]+/g
const ROMAN_TOKEN = /\b(ii|iii|iv|vi|vii|viii|ix|xi|xii)\b/gi
const ROMAN_VALUES: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }

/** 解析一段中文数字；无法确定含义（如单独的「万」「千」）时返回 null 原样保留。 */
function parseChineseRun(run: string): string | null {
  const chars = Array.from(run.replace(/廿/g, '二十').replace(/卅/g, '三十'))
  if (chars.length === 0) return null

  if (!chars.some(ch => ch in UNITS)) {
    if (!chars.every(ch => ch in DIGITS)) return null
    return chars.map(ch => DIGITS[ch]).join('')
  }

  let total = 0
  let section = 0
  let number = 0
  for (const ch of chars) {
    if (ch in DIGITS) {
      number = DIGITS[ch]
      continue
    }
    const unit = UNITS[ch]
    if (!unit) return null
    if (unit >= 10000) {
      if (section === 0 && number === 0) return null
      if (unit === 100000000) total = (total + section + number) * unit
      else total += (section + number) * unit
      section = 0
      number = 0
      continue
    }
    if (number === 0) {
      // 十可以单独开头（十三 = 13）；百/千必须有前置数字，否则「千与千寻」会被误读
      if (unit === 10 && section === 0 && total === 0) number = 1
      else return null
    }
    section += number * unit
    number = 0
  }
  return String(total + section + number)
}

function romanToArabic(token: string): string | null {
  const chars = token.toLowerCase()
  if (!/^[ivxlcdm]+$/.test(chars)) return null
  let total = 0
  for (let index = 0; index < chars.length; index += 1) {
    const value = ROMAN_VALUES[chars[index]]
    const next = ROMAN_VALUES[chars[index + 1]] ?? 0
    total += value < next ? -value : value
  }
  return total > 0 && total <= 3999 ? String(total) : null
}

export function convertNumerals(text: string): string {
  if (!text) return text
  return text
    .replace(CN_RUN, run => parseChineseRun(run) ?? run)
    .replace(ROMAN_TOKEN, token => romanToArabic(token) ?? token)
}
