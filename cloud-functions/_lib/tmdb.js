/**
 * 服务端 TMDB 网关：密钥只在云函数内存中还原，前端不接触。
 *
 * 份额算法与 scripts/generate-key-shares.js、src/lib/tmdb 完全一致；
 * 轮换密钥时由脚本同步改写 tmdb-shares.js，服务端无需重新发版即可生效。
 */
import { SEED_A, SHARE_A, SEED_B, SHARE_B } from './tmdb-shares.js'

const BASE = 'https://daili.smdhb.com/3'
// 卡片显示宽度在 104px 级别，统一用最小档 w92（约 17KB），最省流量。
export const IMG_BASE = 'https://daili.smdhb.com/t/p/w92'

const TIMEOUT_MS = 8000

function stream(seed, n) {
  let x = seed >>> 0
  const out = []
  for (let i = 0; i < n; i++) {
    x ^= x << 13
    x >>>= 0
    x ^= x >>> 17
    x >>>= 0
    x ^= x << 5
    x >>>= 0
    out.push(x & 0xff)
  }
  return out
}

function deriveKey() {
  const a = SHARE_A.slice()
  const b = SHARE_B.slice()
  const fromB = stream(SEED_B, a.length)
  const fromA = stream(SEED_A, b.length)
  const chars = []
  for (let i = 0; i < a.length; i++) {
    chars.push((a[i] ^ fromB[i]) ^ (b[i] ^ fromA[i]))
  }
  a.fill(0)
  b.fill(0)
  fromA.fill(0)
  fromB.fill(0)
  const key = String.fromCharCode(...chars)
  chars.fill(0)
  if (!/^[a-f0-9]{32}$/.test(key)) throw new Error('TMDB 密钥份额不匹配')
  return key
}

const CACHE_TTL_MS = 10 * 60_000
const CACHE_MAX = 200
/** 按「路径 + 业务参数」缓存：详情与相似推荐共用同一次 /search/movie。 */
const cache = new Map()
const inflight = new Map()

const cacheKey = (path, params) =>
  `${path}?${Object.keys(params).sort().map(key => `${key}=${params[key]}`).join('&')}`

function readCache(key) {
  const hit = cache.get(key)
  if (!hit) return null
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key)
    return null
  }
  // 命中即续期排序，超上限时先淘汰最久未用的。
  cache.delete(key)
  cache.set(key, hit)
  return hit.data
}

function writeCache(key, data) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value)
  cache.set(key, { at: Date.now(), data })
}

/** 还原密钥并发起一次 GET；URL 含 key，绝不写日志。 */
async function request(path, params) {
  const url = new URL(`${BASE}${path}`)
  url.searchParams.set('api_key', deriveKey())
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v))

  const res = await fetch(url.toString(), {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { accept: 'application/json' }
  })
  if (!res.ok) throw new Error(`TMDB ${res.status}`)
  return res.json()
}

/**
 * 带短期缓存与请求合并的 GET。
 * 详情与相似推荐各自都要先查一次同名 /search/movie，合并后同一次查询只出一次外网请求。
 */
export async function tmdbGet(path, params = {}) {
  const key = cacheKey(path, params)
  const cached = readCache(key)
  if (cached !== null) return cached

  const running = inflight.get(key)
  if (running) return running

  const task = request(path, params)
    .then(data => {
      writeCache(key, data)
      return data
    })
    .finally(() => inflight.delete(key))
  inflight.set(key, task)
  return task
}
