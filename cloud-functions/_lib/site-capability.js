/**
 * 站点能力查询 —— 业务层唯一入口。
 *
 * 上层只问「这个站支持什么」，不关心能力从哪来（探测生成、人工维护、将来换成 KV）。
 * 未收录的站点一律按默认值处理：不限制筛选、分类回退到运行时别名匹配。
 */
import { SITE_CAPABILITIES } from './site-capabilities.js'

/** 规范分类在该站的分类 ID；0 表示未知，由调用方回退。 */
export function typeIdOf(siteKey, typeKey) {
  return SITE_CAPABILITIES[siteKey]?.types?.[typeKey] ?? 0
}

/** 该站是否认这个地区词：未声明一律视为不支持，避免下发无效参数。 */
export function supportsArea(siteKey, area) {
  if (!area) return true
  return Boolean(SITE_CAPABILITIES[siteKey]?.area)
}

/** 该站是否支持年份筛选。 */
export function supportsYear(siteKey, year) {
  if (!year) return true
  return Boolean(SITE_CAPABILITIES[siteKey]?.year)
}

/** 该站是否已收录能力数据（false 表示只能走运行时回退）。 */
export function hasCapability(siteKey) {
  return Boolean(SITE_CAPABILITIES[siteKey])
}
