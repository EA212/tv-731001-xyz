/**
 * GET /api/clicks-summary —— 点击内参聚合（站内点击内参（点击率监控）读取端）。
 *
 * 数据从 user_records 里 kind='clicks' 的各设备信封聚合而来（与 /api/records 同一张表、同一套身份）。
 * 口径：
 * - clicks = 窗口内去重后的点击条数（同设备同目标 10 分钟内只算一次）；
 * - users  = 点过该目标的独立设备数（按 uid 去重，排序主键，防单设备刷量）；
 * - kind 可选 film / section / feature；days 可选 1~90，默认 7，传 0 表示全部；
 * - 读不到库时返回 503，不把错误甩给前端。
 */

import { pgSelect } from '../_lib/pg.js'
import { CLICK_KINDS, sanitizeClickEntries } from '../_lib/clicks.js'

const DEFAULT_DAYS = 7
const MAX_DAYS = 90
const MAX_ROWS = 1000
const MAX_ITEMS = 200

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

const clampInt = (value, min, max, fallback) => {
  const n = Number.parseInt(value ?? '', 10)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

export async function onRequestGet(context) {
  const params = new URL(context.request.url).searchParams
  const kind = CLICK_KINDS.includes(params.get('kind') ?? '') ? params.get('kind') : ''
  const days = clampInt(params.get('days'), 0, MAX_DAYS, DEFAULT_DAYS)
  const limit = clampInt(params.get('limit'), 1, MAX_ITEMS, 100)
  const now = Date.now()
  const since = days > 0 ? now - days * 86_400_000 : 0

  const rows = await pgSelect(
    'user_records',
    {
      select: 'uid,payload,updated_at',
      filters: { kind: 'clicks' },
      limit: MAX_ROWS,
      order: 'updated_at.desc'
    },
    context.env
  )
  if (rows === null) return json({ error: 'storage-unavailable' }, 503)

  const byTarget = new Map()
  let totalClicks = 0
  let devices = 0

  for (const row of rows) {
    const uid = String(row?.uid ?? '')
    if (!uid) continue
    devices++
    // 读侧同样过一遍共享清洗：老数据 / 脏数据不会污染统计口径
    const entries = sanitizeClickEntries(row?.payload) ?? []
    for (const entry of entries) {
      if (kind && entry.kind !== kind) continue
      if (since && entry.at < since) continue

      totalClicks++
      const key = `${entry.kind}|${entry.target.toLowerCase()}`
      let bucket = byTarget.get(key)
      if (!bucket) {
        bucket = { kind: entry.kind, target: entry.target, clicks: 0, users: new Set(), lastAt: 0 }
        byTarget.set(key, bucket)
      }
      bucket.clicks++
      bucket.users.add(uid)
      if (entry.at > bucket.lastAt) bucket.lastAt = entry.at
    }
  }

  const items = [...byTarget.values()]
    .map(bucket => ({
      kind: bucket.kind,
      target: bucket.target,
      clicks: bucket.clicks,
      users: bucket.users.size,
      lastAt: bucket.lastAt
    }))
    .sort((a, b) => b.users - a.users || b.clicks - a.clicks || b.lastAt - a.lastAt)
    .slice(0, limit)

  return json({
    generatedAt: new Date(now).toISOString(),
    kind: kind || 'all',
    days,
    since: since ? new Date(since).toISOString() : null,
    devices,
    totalClicks,
    items
  })
}
