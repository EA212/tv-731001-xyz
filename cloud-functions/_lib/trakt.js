/**
 * Trakt 网关：公开榜单（trending / watched 周月榜 / played / anticipated），
 * 补一套「社区观看热度」，和 TMDb 趋势榜互补（不是评分榜）。
 *
 * 密钥存放方式与 TMDb / OMDb 一致（份额文件 + 运行时还原，见 key-shares.js）：
 * - 源码里只有两份随机份额（trakt-shares.js），明文只在发请求那一刻存在于内存；
 * - 轮换：TRAKT_CLIENT_ID=<新id> npm run key:rotate:trakt（Client ID 区分大小写）。
 *
 * 只用公开榜单：请求头带 `trakt-api-key`（Client ID）+ `trakt-api-version: 2` 即可，
 * 不需要用户 OAuth，也不需要 Redirect URI；Client Secret 也不需要（PKCE 应用不发）。
 */
import { SEED_A, SHARE_A, SEED_B, SHARE_B } from './trakt-shares.js'
import { deriveKeyFromShares } from './key-shares.js'

const BASE = 'https://api.trakt.tv'
const TIMEOUT_MS = 8000

function deriveKey() {
  return deriveKeyFromShares({
    seedA: SEED_A,
    shareA: SHARE_A,
    seedB: SEED_B,
    shareB: SHARE_B,
    length: 43,
    label: 'Trakt',
    // Client ID 是大小写敏感的字母数字串，不能套十六进制校验
    pattern: /^[A-Za-z0-9]{43}$/
  })
}

/**
 * 取一个 Trakt 公开接口（路径如 `/movies/trending`、`/movies/watched/weekly`）。
 * 失败（超时 / 非 2xx / 解析失败）返回 null。
 *
 * @param {string} path
 * @param {Record<string, string|number|undefined|null>} params
 */
export async function traktGet(path, params = {}) {
  const url = new URL(`${BASE}${path}`)
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value))
  }

  try {
    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        'content-type': 'application/json',
        'trakt-api-version': '2',
        'trakt-api-key': deriveKey(),
        accept: 'application/json'
      }
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}
