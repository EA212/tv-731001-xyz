/**
 * GET /api/mail-claim?t=<签名令牌> —— 邮件里链接的回调落点。
 * 验签 → 落绑定 / 校验归属 → Set-Cookie 写入签名 UID → 302 到 /jilaotv。
 */

import { createMailHandlers } from '../_lib/mail-handlers.js'

const handlers = createMailHandlers()

export function onRequestGet(context) {
  return handlers.onClaim(context)
}
