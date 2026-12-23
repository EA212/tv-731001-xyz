/**
 * OMDb 网关（评分补充）：按 IMDb id 或片名查一条，补 IMDb / 烂番茄 / Metacritic 评分。
 *
 * 密钥存放方式与 TMDb 完全一致（模仿 cloud-functions/_lib/tmdb.js）：
 * - 源码里只有两份随机份额（omdb-shares.js），运行时经 key-shares.js 还原；
 * - 明文不出现在源码 / 环境变量 / 构建产物里，只在发请求的那一刻存在于内存；
 * - 轮换：OMDB_API_KEY=<新key> npm run key:rotate:omdb
 * 边界：OMDb 免费档 1000 次/天，且没有榜单接口——只做「按片查评分」，不要当榜单源用。
 */
import { SEED_A, SHARE_A, SEED_B, SHARE_B } from './omdb-shares.js'
import { deriveKeyFromShares } from './key-shares.js'

const BASE = 'https://www.omdbapi.com/'
const TIMEOUT_MS = 8000

function deriveKey() {
  return deriveKeyFromShares({
    seedA: SEED_A,
    shareA: SHARE_A,
    seedB: SEED_B,
    shareB: SHARE_B,
    length: 8,
    label: 'OMDb'
  })
}

/**
 * 查一条 OMDb 记录。`imdbId` 优先；否则用 `title`（可带 `year`）。
 * 命中返回 OMDb 原始对象（Response === 'True'），未命中 / 失败返回 null。
 *
 * @param {{ imdbId?: string, title?: string, year?: string|number }} query
 */
export async function omdbLookup({ imdbId, title, year } = {}) {
  const params = new URLSearchParams({ apikey: deriveKey() })
  if (imdbId) params.set('i', String(imdbId))
  else if (title) {
    params.set('t', String(title))
    if (year) params.set('y', String(year))
  } else {
    return null
  }

  try {
    const res = await fetch(`${BASE}?${params}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'application/json' }
    })
    if (!res.ok) return null
    const data = await res.json()
    return data?.Response === 'True' ? data : null
  } catch {
    return null
  }
}
