/**
 * 站内数据镜像（Layer 2）：把「一次很贵、一天内答案基本不变」的接口响应存一份，
 * 后续请求直接读镜像，超过保质期才回源一次并覆盖。
 *
 * 复用 hot_snapshot 表，不新建表、不写 DDL：
 * - market 固定 'cache'，与热榜（global/cn/short）和影展成稿（expo）互不干扰；
 *   热榜侧的整日读取已改成 market 白名单，镜像行不会混进片库首页的榜单响应；
 * - kind = 命名空间 + 键指纹（djb2 → base36），避免筛选参数里的 | 、中文、空格进查询串出问题；
 * - date 用写入当天的北京日期，30 天清理沿用热榜刷新现成的 cleanupSnapshots；
 *   同一键每天一行，读取取 date 最新的一行，再用 payload.doc.savedAt 算真实年龄。
 *
 * 与 _lib/expo/issue.js 的区别：那份是「每天定刊发一次」的栏目成稿（由采集任务写），
 * 这份是「谁先访问谁触发回源」的按需镜像（由读接口自己写）。
 */
import { pgDelete, pgInsert, pgSelect } from './pg.js'

export const MIRROR_MARKET = 'cache'
/** 镜像保质期：24 小时。 */
export const MIRROR_MAX_AGE_MS = 24 * 3600_000

/** 北京日期（YYYY-MM-DD），与 _lib/expo.js 的 ymd、_lib/hot/snapshot.js 的 today 同口径。 */
const dayKey = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)

function fingerprint(text) {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0
  return h.toString(36)
}

/** 行键：命名空间 + 键指纹，避免筛选参数里的 | 、中文、空格进查询串出问题。 */
const rowKind = (namespace, key) => `${namespace}_${fingerprint(key)}`

/**
 * 同一实例内的读屏蔽。
 *
 * 不是数据源、也不是缓存层替代品：免费档 PG 冷启动时单行查询会抖到 10–25s，
 * 一旦超过镜像预算就变成「假未命中」，白跑一次 32 站聚合。这里把刚读过 / 刚写过的
 * 结果在实例内留住一分钟，让同一实例上的连续同键请求根本不碰 PG。
 * 只留 12 条（一片列表 JSON 约 60–200KB，最坏 2MB 出头），超出按插入顺序淘汰。
 */
const MEMO_TTL_MS = 60_000
const MEMO_MAX = 12
const memo = new Map()

function memoGet(row) {
  const hit = memo.get(row)
  if (!hit) return null
  if (Date.now() - hit.at > MEMO_TTL_MS || Date.now() - hit.savedAt > MIRROR_MAX_AGE_MS) {
    memo.delete(row)
    return null
  }
  return hit
}

function memoSet(row, { query, data, savedAt }) {
  memo.delete(row)
  memo.set(row, { at: Date.now(), savedAt, data, query })
  while (memo.size > MEMO_MAX) memo.delete(memo.keys().next().value)
}

/**
 * 读镜像。
 * @returns {Promise<{data:any, savedAt:number, ageMs:number}|null>} 命中且未过期时返回，否则 null
 */
export async function readMirror(env, { namespace, key, maxAgeMs = MIRROR_MAX_AGE_MS, timeoutMs = 6_000 }) {
  if (!namespace || !key) return null
  const row = rowKind(namespace, key)
  const local = memoGet(row)
  if (local) return { data: local.data, savedAt: local.savedAt, ageMs: Date.now() - local.savedAt }

  const rows = await pgSelect('hot_snapshot', {
    select: 'date,payload',
    filters: { kind: row, market: MIRROR_MARKET },
    limit: 1,
    order: 'date.desc',
    timeoutMs
  }, env)
  const doc = rows?.[0]?.payload?.doc
  const savedAt = Date.parse(doc?.savedAt ?? '')
  if (!doc || !Number.isFinite(savedAt)) return null
  const ageMs = Date.now() - savedAt
  if (ageMs > maxAgeMs) return null
  memoSet(row, { query: doc.query, data: doc.data, savedAt })
  return { data: doc.data, savedAt, ageMs }
}

/**
 * 写镜像（覆盖同日同键那一行，并同步刷新实例内的读屏蔽）。
 * savedAt 可由调用方传入（调用方会在响应体里回显同一个 cachedAt，ETag 也由它派生——必须同一时刻）。
 */
export async function writeMirror(env, { namespace, key, data, savedAt: savedAtInput }) {
  if (!namespace || !key || data === undefined || data === null) return false
  const now = savedAtInput || new Date().toISOString()
  const savedAt = Date.parse(now)
  const row = rowKind(namespace, key)
  const ok = await pgInsert('hot_snapshot', [{
    date: dayKey(),
    kind: row,
    market: MIRROR_MARKET,
    source: namespace,
    payload: { source: namespace, generatedAt: now, items: [], doc: { query: key, savedAt: now, data } }
  }], { onConflict: 'date,kind,market' }, env)
  if (ok) memoSet(row, { query: key, data, savedAt })
  return ok
}

/** 北京日期偏移（days 天前），与 dayKey 同口径。 */
const dayOffset = days => new Date(Date.now() + 8 * 3600_000 - days * 86_400_000).toISOString().slice(0, 10)

/**
 * 清理过期镜像行：保质期 24 小时，但行是按天分区留在 hot_snapshot 里的，
 * 超过两天的一定已经不会被命中（读的时候按 date 取最新一行 + 年龄判断），直接删掉。
 * 只在每日采集的热榜刷新（_lib/hot/refresh.js）里顺带跑一次，失败不影响主流程。
 */
export async function pruneMirror(env) {
  return await pgDelete('hot_snapshot', {
    market: MIRROR_MARKET,
    date: { op: 'lt', value: dayOffset(2) }
  }, env)
}

/** 把查询参数折成稳定键：与参数顺序无关，避免同一个筛选因为 query 顺序产生两份镜像。 */
export function stableQueryKey(searchParams) {
  return [...searchParams.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('&')
}
