/**
 * 点击内参统计契约：GET /api/clicks-summary 的响应与查询键。
 *
 * 与 cloud-functions/api/clicks-summary.js 一一对应；前端读取统一走
 * RESOURCES.clicksSummary（src/lib/cache/registry.ts）+ useClickSummary，不直接 fetch。
 */
import type { ClickKind } from './click-log'

export interface ClickStatItem {
  kind: ClickKind
  /** 影片名 / 版块 id / 影展栏目或卡片 id */
  target: string
  /** 窗口内去重后的点击条数（同设备同目标 10 分钟只算一次） */
  clicks: number
  /** 独立设备数（按 uid 去重），排序主键，防单设备刷量 */
  users: number
  lastAt: number
}

export interface ClickSummary {
  generatedAt: string
  kind: ClickKind | 'all'
  /** 统计窗口天数；0 表示全部 */
  days: number
  since: string | null
  /** 参与统计的设备数（有 clicks 记录的 uid 数） */
  devices: number
  totalClicks: number
  items: ClickStatItem[]
}

export interface ClickSummaryQuery {
  kind?: ClickKind | ''
  /** 1~90，默认 7；0 表示全部 */
  days?: number
  /** 返回条数上限，默认 100 */
  limit?: number
}

export const CLICK_QUERY_SEPARATOR = '|'
export const DEFAULT_CLICK_DAYS = 7
export const DEFAULT_CLICK_LIMIT = 100

/** 缓存键：kind|days|limit，取值区间与服务端 clamp 口径保持一致。 */
export function buildClickSummaryKey(query: ClickSummaryQuery = {}): string {
  const kind = query.kind ?? ''
  const days = Math.min(90, Math.max(0, Math.trunc(query.days ?? DEFAULT_CLICK_DAYS)))
  const limit = Math.min(200, Math.max(1, Math.trunc(query.limit ?? DEFAULT_CLICK_LIMIT)))
  return [kind, String(days), String(limit)].map(part => part.trim().toLowerCase()).join(CLICK_QUERY_SEPARATOR)
}

export function parseClickSummaryKey(key: string): { kind: string; days: number; limit: number } {
  const [kind = '', days = '', limit = ''] = key.split(CLICK_QUERY_SEPARATOR)
  const parsedDays = Number.parseInt(days, 10)
  const parsedLimit = Number.parseInt(limit, 10)
  return {
    kind,
    days: Number.isFinite(parsedDays) ? parsedDays : DEFAULT_CLICK_DAYS,
    limit: Number.isFinite(parsedLimit) ? parsedLimit : DEFAULT_CLICK_LIMIT
  }
}
