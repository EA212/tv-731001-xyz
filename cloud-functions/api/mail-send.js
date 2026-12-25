/**
 * POST /api/mail-send —— 输入邮箱发送确认/取回邮件。
 * 未绑定：把当前 UID 与邮箱绑定；已绑定：把该邮箱对应的 UID 取回到当前设备。两种情况回执一致。
 */

import { createMailHandlers } from '../_lib/mail-handlers.js'

const handlers = createMailHandlers()

export function onRequestPost(context) {
  return handlers.onSend(context)
}
