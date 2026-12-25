/**
 * GET /api/mail-status —— 当前设备（签名 UID Cookie）绑定的邮箱掩码。
 * 未绑定或没有合法身份一律返回 { bound: false }，不报错、不引导。
 */

import { createMailHandlers } from '../_lib/mail-handlers.js'

const handlers = createMailHandlers()

export function onRequestGet(context) {
  return handlers.onStatus(context)
}
