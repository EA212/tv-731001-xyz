/**
 * 机佬影展公共工具（Layer 2）：各 /api/expo-* 端点共用。
 *
 * 只放跨端点复用的纯函数与快照读取，不放业务栏目逻辑；
 * 约定与其它云函数一致：成功返回 JSON，失败返回结构化 { error }，不抛 502 给前端。
 */
import { readLatestSnapshots } from './hot/snapshot.js'

const TMDB_IMG = 'https://daili.smdhb.com/t/p'

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

export const clampInt = (value, min, max, fallback) => {
  const n = Number.parseInt(value ?? '', 10)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

/** TMDb 图片地址：海报路径补全为指定尺寸；已有 http(s) 地址只升级 w92 小图到目标档位。 */
export function posterUrl(pathOrUrl, size = 'w342') {
  const raw = String(pathOrUrl ?? '').trim()
  if (!raw) return ''
  if (/^https?:\/\//i.test(raw)) return raw.replace('/t/p/w92/', `/t/p/${size}/`)
  return `${TMDB_IMG}/${size}${raw.startsWith('/') ? raw : `/${raw}`}`
}

/** 跨源同名合并用的片名归一（与采集站热度 RRF 的归一思路一致）。 */
export function normTitle(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[《》【】\[\]()（）·．.,，。、!！?？:：;；'"“”‘’\-—_/\\|~`^*]/g, '')
    .slice(0, 60)
}

/** 北京时间（Asia/Shanghai）的 YYYY-MM-DD；不依赖运行环境时区。 */
export function ymd(date = new Date()) {
  return new Date(date.getTime() + 8 * 3600_000).toISOString().slice(0, 10)
}

export function shiftDate(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** 一年中的第几天（UTC 零点起算，仅用于每日轮换母题）。 */
export function dayOfYear(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`)
  const start = Date.UTC(d.getUTCFullYear(), 0, 1)
  return Math.floor((d.getTime() - start) / 86_400_000) + 1
}

/** 去 HTML 标签并截断（TVmaze summary 是 HTML）。 */
export function stripHtml(raw, max = 140) {
  return String(raw ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

/**
 * 读最新热榜快照：今天（北京时间）还没采到就回退昨天，
 * 保证 04:00 定时任务之前的几个小时里影展仍能正常出刊。
 */
export async function readSnapshotWithDate(env) {
  const todayStr = ymd()
  // 当天的整份快照（含多个榜 + 影展片单）合计数百 KB，免费档 PG 偶尔要 10–18s：当天单独放宽到 22s 只查一次；
  // 今天确实没有（04:00 采集前）再快速回退昨天。
  const attempts = [
    [todayStr, 22_000],
    [shiftDate(todayStr, -1), 12_000]
  ]
  for (const [date, timeoutMs] of attempts) {
    const snap = await readLatestSnapshots(env, { date, timeoutMs })
    if (snap && Object.keys(snap.markets ?? {}).length) return { date, ...snap }
  }
  return null
}
