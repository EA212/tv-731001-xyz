/**
 * TVmaze 网关（剧集信息 / 排期；免 key）。
 *
 * 文档：https://www.tvmaze.com/api
 * 基址：https://api.tvmaze.com
 * 限额：至少 20 次/10 秒/IP，超限 429；响应缓存 60 分钟；数据 CC BY-SA（须署名并链回 TVmaze）。
 * 失败统一返回 null，不抛错——调用方判空即可，和 tmdb/omdb/trakt 网关同一约定。
 *
 * 常用姿势：
 *   tvmazeGet('/shows/1')
 *   tvmazeGet('/shows/1', { 'embed[]': ['seasons', 'cast'] })
 *   tvmazeGet('/search/shows', { q: 'breaking' })
 *   tvmazeGet('/schedule', { country: 'US', date: '2026-12-23' })
 */
const BASE = 'https://api.tvmaze.com'
const TIMEOUT_MS = 8000

/**
 * GET 一个 TVmaze 接口，返回解析后的 JSON；失败（超时 / 非 2xx / 解析失败）返回 null。
 * 数组参数会展开成重复 key（TVmaze 的 embed[] 语法依赖重复 key）。
 *
 * @param {string} path
 * @param {Record<string, string|number|Array<string|number>|undefined|null>} params
 */
export async function tvmazeGet(path, params = {}) {
  const url = new URL(`${BASE}${path}`)
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue
    if (Array.isArray(value)) {
      for (const item of value) url.searchParams.append(key, String(item))
    } else {
      url.searchParams.set(key, String(value))
    }
  }

  try {
    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'application/json' }
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}
