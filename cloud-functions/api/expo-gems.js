/**
 * GET /api/expo-gems —— C3《冷门佳片抢救室》（只读库版本）。
 *
 * 数据由每日采集（agents/expo-collect-orchestrator 的第 0 步热榜刷新）写入 hot_snapshot（market='expo'，kind='expo_gems'），
 * 这里只读库：今天没有就回退昨天；母题按快照日期复算，和入库时同一套轮换规则。
 */
import { readSnapshot } from '../_lib/hot/snapshot.js'
import { GEMS_NOTE, pickGemsTheme } from '../_lib/expo-gems.js'
import { json, shiftDate, ymd } from '../_lib/expo.js'
import { cachedJson, etagOf } from '../_lib/http-cache.js'

const MARKET = 'expo'
const KIND = 'expo_gems'

async function readGems(env, date) {
  // 单行 payload 很小，但免费档 PG 冷启动偶尔超过默认 10s：放宽到 15s 一次查完
  return await readSnapshot(env, { date, kind: KIND, market: MARKET, timeoutMs: 15_000 })
}

export async function onRequestGet(context) {
  const env = context.env ?? {}
  const today = ymd()
  for (const date of [today, shiftDate(today, -1)]) {
    const payload = await readGems(env, date)
    const items = Array.isArray(payload?.items) ? payload.items : []
    if (!items.length) continue
    const theme = pickGemsTheme(date)
    const body = {
      generatedAt: payload.generatedAt || new Date().toISOString(),
      degraded: false,
      date,
      theme: { id: theme.id, label: theme.label, blurb: theme.blurb },
        items,
        note: GEMS_NOTE
      }
    return cachedJson(context.request, body, { etag: etagOf(KIND, date, body.generatedAt) })
  }
  return json({ error: '今日冷门佳片还没入库，等每日采集完成后再来' }, 503)
}
