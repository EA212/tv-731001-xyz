/**
 * 热榜快照读写（Layer 2，唯一落库点）。
 *
 * 写：每日采集的热榜刷新（_lib/hot/refresh.js）调用 writeSnapshots；
 * 读：/api/rankings 调用 readLatestSnapshots，未命中再回源。
 *
 * 兜底：PG 不可用或表未建时返回 null / written=false，调用方降级，不失败。
 */

import { pgSelect, pgInsert, pgDelete } from '../pg.js'
import { flattenForSnapshot } from './collect.js'

/**
 * 快照日期口径：北京时间（YYYY-MM-DD）。
 *
 * 影展是「按天出刊」的内容，读者看到的刊期必须是北京时间；
 * 之前写入用 UTC 日期、读取用北京日期，04:00 那一轮正好落在两个日期之间，
 * 导致按 kind 单行读时取不到当天数据。现在写读统一到北京时间（与 _lib/expo.js 的 ymd 同口径，
 * 这里不复用是为了避免 hot/snapshot.js ← expo.js 之间的循环引用）。
 */
export function today() {
  return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
}

/**
 * 把 markets 摊平成行并 upsert 到 hot_snapshot。
 * @returns {Promise<{written:boolean, degraded:boolean, count:number}>}
 */
export async function writeSnapshots(env, markets, generatedAt, { date } = {}) {
  const d = date || today()
  const rows = flattenForSnapshot(markets, generatedAt).map(r => ({ ...r, date: d }))
  const written = rows.length ? await pgInsert('hot_snapshot', rows, { onConflict: 'date,kind,market' }, env) : false
  return { written, degraded: rows.length > 0 && !written, count: rows.length }
}

/**
 * 读单条快照 payload。
 * @returns {Promise<object|null>}
 */
export async function readSnapshot(env, { date, kind, market = 'global', timeoutMs } = {}) {
  const rows = await pgSelect('hot_snapshot', {
    select: 'payload',
    filters: { date, kind, market },
    limit: 1,
    ...(timeoutMs ? { timeoutMs } : {})
  }, env)
  return rows?.length ? rows[0].payload : null
}

/**
 * 读当天全部快照，重组回 { generatedAt, markets: { market: { kind: HotItem[] } } }。
 * 未命中（表未建 / 当日无数据）返回 null。
 */
export async function readLatestSnapshots(env, { date, timeoutMs } = {}) {
  const d = date || today()
  const rows = await pgSelect('hot_snapshot', {
    select: 'date,kind,market,payload',
    // 热榜只认这三个市场：market='expo' 是影展整篇成稿、'cache' 是接口镜像（单行几十 KB），
    // 混进来会把片库首页这一条查询的返回体量放大好几倍。新增派生数据请用别的 market。
    filters: { date: d, market: ['global', 'cn', 'short'] },
    limit: 100,
    order: 'kind.asc',
    ...(timeoutMs ? { timeoutMs } : {})
  }, env)
  if (!rows?.length) return null

  const markets = {}
  let generatedAt = ''
  for (const r of rows) {
    markets[r.market] ??= {}
    markets[r.market][r.kind] = Array.isArray(r.payload?.items) ? r.payload.items : []
    if (!generatedAt && r.payload?.generatedAt) generatedAt = r.payload.generatedAt
  }
  return { generatedAt, markets }
}

/**
 * 清理过期快照：直接按 date 条件 DELETE，不需要在库里预建 SQL 函数。
 *
 * 说明：MVCC 下 DELETE 不立即回收空间，但热榜每天最多十几行、保留 30 天，
 * 体量可忽略，不必上 TRUNCATE/分区。
 *
 * @returns {Promise<{ok:boolean, cutoff:string}>}
 */
export async function cleanupSnapshots(env, { keepDays = 30 } = {}) {
  const cutoff = new Date(Date.now() - keepDays * 86_400_000).toISOString().slice(0, 10)
  const ok = await pgDelete('hot_snapshot', { date: { op: 'lt', value: cutoff } }, env)
  return { ok, cutoff }
}
