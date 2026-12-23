/**
 * 点击行为采集契约（站内点击率内参，纯数据监控）（云函数与前端共用的单一来源，与 library-map.js 同一层次）。
 *
 * 用途：站内点击内参（点击率监控）。设备本地 store（src/lib/click-log.ts）、
 * /api/records 的 clicks kind 校验（_lib/records.js）、/api/clicks-summary 聚合三处共用
 * 同一套 kind 枚举、上限、去重窗口与清洗规则，避免三处各写一份后漂移。
 *
 * 字段：
 * - kind   film=影片点击 / section=片库版块切换 / feature=影展栏目或卡片点击
 * - target 影片名 / 版块 id / 影展栏目或卡片 id
 * - at     epoch 毫秒；同目标（kind + target）10 分钟窗口内只留最新一次，与服务端节流同口径
 */

export const CLICK_KINDS = ['film', 'section', 'feature']
export const MAX_CLICK_ENTRIES = 120
export const MAX_CLICK_TARGET = 80
/** 同一目标去重窗口 = /api/records 对 clicks 的服务端节流窗口（10 分钟）。 */
export const CLICK_DEDUPE_MS = 10 * 60 * 1000

export function isClickKind(value) {
  return typeof value === 'string' && CLICK_KINDS.includes(value)
}

/**
 * 把任意输入收敛成合法 ClickEntry[]（按目标 10 分钟窗口去重、时间倒序、截断上限）。
 * 输入不是数组返回 null；空数组返回 []，调用方据此判断「结构合法但没有内容」。
 */
export function sanitizeClickEntries(value) {
  if (!Array.isArray(value)) return null
  const latest = new Map()
  for (const raw of value.slice(0, MAX_CLICK_ENTRIES * 2)) {
    if (!raw || typeof raw !== 'object') continue
    if (!isClickKind(raw.kind)) continue
    const target =
      typeof raw.target === 'string'
        ? raw.target.replace(/\s+/g, ' ').trim().slice(0, MAX_CLICK_TARGET)
        : ''
    const at = Number(raw.at)
    if (!target || !Number.isFinite(at) || at <= 0) continue
    const time = Math.floor(at)
    const bucket = Math.floor(time / CLICK_DEDUPE_MS)
    const key = `${raw.kind}|${target.toLowerCase()}|${bucket}`
    const prev = latest.get(key)
    if (!prev || time > prev.at) latest.set(key, { kind: raw.kind, target, at: time })
  }
  return [...latest.values()].sort((a, b) => b.at - a.at).slice(0, MAX_CLICK_ENTRIES)
}
