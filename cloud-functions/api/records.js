/**
 * /api/records —— 统一信封的个人数据端点（PG 版）。
 *
 * 与 /api/history 的分工：
 * - history 是既有的有损行格式备份（Blob，已上线，旧客户端仍在用），本次不动它；
 * - records 是新的统一信封存储（PG user_records），换后端 / 导出导入都不需要格式转换。
 * 两者共用同一套签名鉴权与节流协议，见 _lib/records-handlers.js。
 */

import { createRecordsHandlers } from '../_lib/records-handlers.js'

const handlers = createRecordsHandlers()

export function onRequestGet(context) {
  return handlers.onGet(context)
}

export function onRequestPut(context) {
  return handlers.onPut(context)
}

export function onRequestDelete(context) {
  return handlers.onDelete(context)
}
