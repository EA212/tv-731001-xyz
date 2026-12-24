/**
 * 影展成稿库（Layer 2）：影展每个栏目的「每日成品 JSON」唯一读写点。
 *
 * 设计要点：
 * - 复用 hot_snapshot 表，market 固定 'expo'，一个栏目一行（date + kind + market 唯一）；
 *   payload 用 { source, generatedAt, items: [], doc } 形状，doc 就是接口要返回的成品；
 * - 热榜侧的整日读取（readLatestSnapshots）已排除 market='expo'，这些成稿不会污染片库榜单；
 * - 写只发生在 agents/expo-collect-orchestrator（每日采集，GitHub Actions 外部触发），
 *   读只发生在这 7 个 GET 接口，单次读 = 一行 payload，页面不再为外部 API 买单。
 */
import { pgInsert, pgSelect } from '../pg.js'
import { json, shiftDate, ymd } from '../expo.js'
import { cachedJson, etagOf } from '../http-cache.js'

/**
 * 读者端统一出口：命中成稿就原样返回（统一缓存契约 + ETag，If-None-Match 命中回 304），
 * 没出刊就给一句可读的错误。这里不再有"实时兜底打外部"的分支 —— 那是本次改造要消灭的东西。
 */
export async function issueResponse(context, { kind, errorText }) {
  const env = context.env ?? {}
  const hit = await readExpoIssue(env, { kind })
  if (!hit) return json({ error: errorText }, 503)
  const doc = hit.doc
  // ETag 派生自数据身份（栏目 + 刊期 + 成稿构建时间）：出新刊或重跑换 tag，客户端据此 304 续期或取新内容
  const etag = etagOf(kind, doc?.date, doc?.generatedAt)
  return cachedJson(context.request, doc, { etag })
}

/** 今天是否已经出过刊（定时任务据此跳过已成功的栏目，只重试失败的）。 */
export async function hasExpoIssueToday(env, kind) {
    // 只是采集前的「今天是否已出刊」判断：PG 冷的时候要 8–11s，给小了会误判成没出刊而白跑一轮外部采集
    return Boolean(await readExpoIssue(env, { kind, backDays: 0, timeoutMs: 12_000 }))
}

export const EXPO_MARKET = 'expo'

/** 栏目的成稿 kind（与 /api/expo-* 一一对应）。 */
export const EXPO_KINDS = Object.freeze({
  brief: 'expo_brief',
  radar: 'expo_radar',
  tonight: 'expo_tonight',
  ratings: 'expo_ratings',
  ondemand: 'expo_ondemand',
  profile: 'expo_profile',
  collection: 'expo_collection'
})

/** 写一栏成稿。payload 里保留 items: [] 只为兼容旧的整日读取形状。 */
export async function writeExpoIssue(env, { kind, doc, date, market = EXPO_MARKET }) {
  if (!kind || !doc) return false
  const d = date || ymd()
  return await pgInsert('hot_snapshot', [{
    date: d,
    kind,
    market,
    source: kind,
    payload: { source: kind, generatedAt: new Date().toISOString(), items: [], doc }
  }], { onConflict: 'date,kind,market' }, env)
}

/**
 * 读一栏成稿：今天没出刊就回退昨天（04:00 之前那几个小时仍能出刊）。
 * 两个日期并发查、优先取今天，最坏耗时等于一次查询而不是两次串起来。
 * 单行 payload 只有几 KB，但免费档 PG 冷启动实测要 8–11s，所以预算给 12s；
 * 超时返回 null 交给调用方报错（前端全局 fetch 上限 20s，留得出回退余量）。
 */
async function fetchIssueDates(env, { kind, timeoutMs, dates }) {
  const rows = await Promise.all(dates.map(date => pgSelect('hot_snapshot', {
    select: 'payload',
    filters: { date, kind, market: EXPO_MARKET },
    limit: 1,
    timeoutMs
  }, env)))
  for (let i = 0; i < dates.length; i++) {
    const doc = rows[i]?.[0]?.payload?.doc
    if (doc) return { doc, date: dates[i] }
  }
  return null
}

export async function readExpoIssue(env, { kind, timeoutMs = 12_000, backDays = 1 }) {
  const base = ymd()
  const dates = [base]
  for (let i = 1; i <= backDays; i++) dates.push(shiftDate(base, -i))
  return await fetchIssueDates(env, { kind, timeoutMs, dates })
}

/**
 * 采集节流锁：同一栏 30 分钟内只允许跑一次。
 * 定时任务的 schedule 无法带鉴权头，所以用「幂等 + 限频」代替密钥：
 * 重复触发最多浪费一次已跑过的采集，不会把外网配额打爆。
 */
export const COLLECT_LOCK_MS = 30 * 60_000

export async function readCollectLock(env, step) {
  const rows = await pgSelect('hot_snapshot', {
    select: 'payload',
    filters: { date: ymd(), kind: `expo_lock_${step}`, market: EXPO_MARKET },
    limit: 1,
    timeoutMs: 6_000
  }, env)
  const at = Date.parse(rows?.[0]?.payload?.doc?.at ?? '')
  return Number.isFinite(at) ? at : 0
}

export async function writeCollectLock(env, step) {
  return await pgInsert('hot_snapshot', [{
    date: ymd(),
    kind: `expo_lock_${step}`,
    market: EXPO_MARKET,
    source: step,
    payload: { source: step, generatedAt: new Date().toISOString(), items: [], doc: { at: new Date().toISOString() } }
  }], { onConflict: 'date,kind,market' }, env)
}

/* ---------------------------------------------------------------- 每日采集的运行状态（限流/幂等） */

/** 采集运行标记的 kind：每天一行，doc = { date, startedAt, finishedAt, outcome, steps }。 */
export const EXPO_RUN_KIND = 'expo_run'

/**
 * 当日已出刊的栏目 kind 集合（一次查询查 7 个 kind）。
 * 查询失败返回 null —— 调用方必须按「状态不可用」处理，绝不能当成「今天还没出刊」去白跑一轮。
 */
export async function readTodayPublishedKinds(env, date = ymd()) {
  const rows = await pgSelect('hot_snapshot', {
    select: 'kind',
    filters: { date, market: EXPO_MARKET, kind: Object.values(EXPO_KINDS) },
    limit: 20,
    timeoutMs: 15_000
  }, env)
  if (!rows) return null
  return new Set(rows.map(r => r.kind).filter(Boolean))
}

/** 最近一次采集运行标记的 doc（按 date 倒序取一行）；没有或读取失败返回 null。 */
export async function readLatestExpoRun(env) {
  const rows = await pgSelect('hot_snapshot', {
    select: 'payload',
    filters: { market: EXPO_MARKET, kind: EXPO_RUN_KIND },
    order: 'date.desc',
    limit: 1,
    timeoutMs: 12_000
  }, env)
  return rows?.[0]?.payload?.doc ?? null
}

/** 写当日采集运行标记（同一天一行 upsert）。 */
export async function writeExpoRunState(env, { date, doc }) {
  if (!doc) return false
  return await pgInsert('hot_snapshot', [{
    date: date || ymd(),
    kind: EXPO_RUN_KIND,
    market: EXPO_MARKET,
    source: EXPO_RUN_KIND,
    payload: { source: EXPO_RUN_KIND, generatedAt: new Date().toISOString(), items: [], doc }
  }], { onConflict: 'date,kind,market' }, env)
}
