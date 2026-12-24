/**
 * 读接口的对外缓存契约（服务端唯一出处）。
 *
 * 第一性原理：缓存只是「某个数据版本的副本」。
 * - 版本由源站决定：ETag 派生自数据身份（kind + 日期 + generatedAt/savedAt），数据变了 ETag 才变；
 * - 新鲜度按数据类别给一张表（DAILY_READ），边缘、浏览器、客户端缓存层都只照抄这一张表，不再各自拍 TTL。
 *
 * 契约（每日刊 / 读模型：expo 8 栏、expo-gems、rankings、library）：
 *   Cache-Control: public, max-age=0, s-maxage=300, stale-while-revalidate=3600
 *     - s-maxage=300 → EdgeOne 边缘缓存 5 分钟（EdgeOne 默认缓存策略优先级：s-maxage > max-age > Expires）
 *     - max-age=0    → 浏览器不直接复用（客户端资源层按 s-maxage 换算自己的 fresh 窗口，见 src/lib/cache/http.ts）
 *     - swr=3600     → 客户端 fresh 过期后 1 小时内可先回旧值、后台校验版本
 *   ETag: "<散列>"   → 客户端重新校验时带 If-None-Match，命中即回 304（无 body，续期用）
 *
 * 出刊 / 重跑的可见时延：最晚 = min(客户端 fresh 300s, 边缘 s-maxage 300s) 后的一次校验即生效；
 * 不再像以前那样把「客户端 IDB TTL + 浏览器缓存 + 边缘 max-age」逐层叠加。
 */

/** 每日刊 / 读模型（expo 成稿、expo-gems、rankings、library）共用的缓存档位。 */
export const DAILY_READ = Object.freeze({
  /** 边缘共享缓存时长（秒）。 */
  sMaxAge: 300,
  /** 浏览器声明的 max-age（秒）；0 = 浏览器不直接复用。 */
  maxAge: 0,
  /** 客户端 fresh 过期后的回退窗口（秒）。 */
  staleWhileRevalidate: 3600
})

/** 拼 Cache-Control 字符串。 */
export function cacheControlOf(tier = DAILY_READ) {
  const parts = ['public', `max-age=${tier.maxAge}`]
  if (tier.sMaxAge > 0) parts.push(`s-maxage=${tier.sMaxAge}`)
  if (tier.staleWhileRevalidate > 0) parts.push(`stale-while-revalidate=${tier.staleWhileRevalidate}`)
  return parts.join(', ')
}

/**
 * 由「数据身份」派生 ETag：同一份数据永远得到同一个 tag，任何一段变了就换 tag。
 * 用 FNV-1a 双 32 位散列拼成 16 位十六进制，避免把中文/长串直接塞进响应头。
 */
export function etagOf(...parts) {
  const raw = parts
    .filter(part => part !== undefined && part !== null && part !== '')
    .map(String)
    .join('|')
  if (!raw) return ''
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i)
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ code, 0x811c9dc5) >>> 0
  }
  return `"${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}"`
}

/** If-None-Match 是否命中当前 ETag（忽略弱校验前缀 W/，支持列表与 *）。 */
function matchesIfNoneMatch(header, etag) {
  if (!header || !etag) return false
  const target = etag.replace(/^W\//, '')
  return header.split(',').some(part => {
    const value = part.trim()
    return value === '*' || value.replace(/^W\//, '') === target
  })
}

/**
 * 读接口统一出口：
 * - 200：带 Cache-Control + ETag 的 JSON；
 * - 请求头 If-None-Match 命中当前 ETag → 304（无 body），客户端沿用本地副本并续期。
 *
 * @param {Request|undefined} request 用于读取 If-None-Match（无 request 时退化为总是 200）
 * @param {any} data 响应体
 * @param {{ etag?: string, status?: number, tier?: typeof DAILY_READ }} [options]
 */
export function cachedJson(request, data, { etag = '', status = 200, tier = DAILY_READ } = {}) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheControlOf(tier)
  }
  if (etag) headers.ETag = etag

  if (status === 200 && etag && request && matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers })
  }
  return new Response(JSON.stringify(data), { status, headers })
}
