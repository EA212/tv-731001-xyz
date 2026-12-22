/**
 * 缓存键规范：归一化的唯一实现。
 *
 * 两个原则：
 * 1. 归一化只作用于「存储寻址」，上游请求一律用调用方原始入参——
 *    否则一次无害的清洗就会悄悄改掉搜索词，行为在没人察觉时变了。
 * 2. 归一化分两档，档位差在「是否剥离季集与清晰度标记」：
 *    片名→线路/搜索/详情这类资源剥离会把不同季合并成同一份数据，必须保守；
 *    按片名找图本来就要剥干净才能命中同一张图，行为与改造前一致。
 */

/** 全角转半角（含全角空格），避免「沙丘２」与「沙丘2」各占一条缓存。 */
function toHalfWidth(raw: string): string {
  return raw
    .replace(/[\uFF01-\uFF5E]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
}

/** 保守归一化：不改变语义，只消除「同一个片名的不同写法」。 */
export function normalizeName(raw: string): string {
  return toHalfWidth(raw).replace(/\s+/g, ' ').trim().toLowerCase()
}

/**
 * 海报查询用的片名清洗：剥离季集与清晰度标记。
 *
 * 与改造前 poster.ts 的 cleanTitle 逐条一致——TMDB 侧的行为不能因为接入缓存层而变。
 */
export function cleanPosterName(raw: string): string {
  return raw
    .replace(/第[0-9一二三四五六七八九十]+[季部]/g, '')
    .replace(/Season\s*\d+/gi, '')
    .replace(/S\d{1,2}/gi, '')
    .replace(/(HD|BD|1080P|720P|4K|202\d|TC|TS).*/i, '')
    .trim()
}

/** 海报类资源的存储键：清洗后再做保守归一化，让同一部片的不同写法共用一张图。 */
export function normalizePosterName(raw: string): string {
  return normalizeName(cleanPosterName(raw))
}

/** 片库入参的分段符：type|year|area|pg。 */
export const LIBRARY_SEPARATOR = '|'

export interface LibraryKeyParts {
  type: string
  year: string
  area: string
  pg: number
}

export function buildLibraryKey({ type, year, area, pg }: LibraryKeyParts): string {
  return [type, year, area, String(pg)].join(LIBRARY_SEPARATOR)
}

export function parseLibraryKey(raw: string): LibraryKeyParts {
  const [type = '', year = '', area = '', pg = '1'] = raw.split(LIBRARY_SEPARATOR)
  return {
    type,
    year,
    area,
    pg: Math.max(1, Number.parseInt(pg, 10) || 1)
  }
}

/**
 * 片库存储键：丢掉页码。
 *
 * 一个筛选条件一条条目、内部存页数组，切页/回退都命中同一条，失效也只失效一条。
 */
export function normalizeLibraryKey(raw: string): string {
  return raw
    .split(LIBRARY_SEPARATOR)
    .slice(0, 3)
    .map(part => part.trim())
    .filter(Boolean)
    .join(LIBRARY_SEPARATOR)
}

/** 统一键格式：版本号打头，schema 一升级旧条目整体失效，无需逐条清理。 */
export function buildKey(version: number, name: string, normalized: string): string {
  return `v${version}:${name}:${normalized}`
}
