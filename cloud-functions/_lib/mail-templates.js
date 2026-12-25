/**
 * 邮件正文：一封纯事务邮件，说清三件事——你要做什么、识别码是多少、点哪里。
 *
 * 设计：深色与站点一致、单列卡片、按钮链接 + 可复制的备用链接；
 * 同时给 text 纯文本版（部分客户端/通知栏只读纯文本）。
 * 所有变量都来自服务端校验过的值（uid 字母表、邮箱已归一化），仍统一转义。
 */

import { MAIL_TOKEN_TTL_SECONDS, formatUid } from './mail-protocol.js'

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace"

/**
 * @param {{ purpose: 'bind'|'login', uid: string, link: string, to: string }} input
 * @returns {{ subject: string, html: string, text: string }}
 */
export function buildMailMessage({ purpose, uid, link, to }) {
  const minutes = Math.round(MAIL_TOKEN_TTL_SECONDS / 60)
  const code = formatUid(uid)
  const bind = purpose === 'bind'

  const lead = bind
    ? '你正在为这台设备绑定邮箱。点下面的按钮确认后，以后在任何设备输入这个邮箱，就能把识别码取回来。'
    : '你正在用邮箱取回识别码。点下面的按钮，这台设备会立即切换到这个识别码。'
  const subject = bind ? '机佬TV · 确认绑定邮箱' : '机佬TV · 取回你的识别码'

  const html = `<!doctype html>
<html lang="zh-CN">
<body style="margin:0;padding:24px 12px;background:#0f0f0f;color:#f5f5f5;-webkit-font-smoothing:antialiased">
  <div style="max-width:520px;margin:0 auto;font-family:-apple-system,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif">
    <div style="font-size:13px;letter-spacing:6px;color:#9b9b9b;margin:0 0 18px 2px">机 佬 T V</div>
    <div style="background:#1a1a1a;border:1px solid rgba(255,255,255,.10);border-radius:12px;padding:28px 24px">
      <div style="font-size:19px;font-weight:700;line-height:1.4;margin:0 0 10px">${bind ? '确认绑定邮箱' : '取回你的识别码'}</div>
      <p style="margin:0 0 20px;font-size:14px;line-height:1.7;color:#c9c9c9">${lead}</p>

      <div style="font-size:12px;letter-spacing:.08em;color:#9b9b9b;margin:0 0 8px">你的识别码（UID）</div>
      <div style="background:#0f0f0f;border:1px solid rgba(255,255,255,.10);border-radius:8px;padding:14px 16px;font-family:${MONO};font-size:15px;letter-spacing:.06em;color:#f5f5f5;word-break:break-all">${esc(code)}</div>
      <div style="font-size:12px;line-height:1.6;color:#9b9b9b;margin:8px 0 24px">也可以把这个识别码直接填到站点的「设置 → 身份」里，效果一样。</div>

      <a href="${esc(link)}" style="display:inline-block;padding:12px 26px;background:#e50914;color:#ffffff;text-decoration:none;border-radius:8px;font-size:15px;font-weight:600">${bind ? '确认绑定' : '进入机佬TV'}</a>
      <div style="margin-top:14px;font-size:12px;color:#6f6f6f;word-break:break-all">按钮点不开时，复制这个链接到浏览器打开：<br><span style="color:#9b9b9b">${esc(link)}</span></div>

      <div style="margin-top:26px;padding-top:18px;border-top:1px solid rgba(255,255,255,.08);font-size:12px;line-height:1.7;color:#6f6f6f">
        链接 ${minutes} 分钟内有效，且只能用于本次操作。<br>
        如果这不是你本人发起的，忽略本邮件即可，邮箱与识别码都不会有任何变化。
      </div>
    </div>
    <div style="font-size:11px;color:#4f4f4f;text-align:center;margin-top:16px">此邮件由系统发出，收件人：${esc(to)}</div>
  </div>
</body>
</html>`

  const text = [
    '机佬TV',
    '',
    bind ? '确认绑定邮箱' : '取回你的识别码',
    '',
    lead,
    '',
    `你的识别码（UID）：${code}`,
    '',
    `点开链接完成操作（${minutes} 分钟内有效）：`,
    link,
    '',
    '如果这不是你本人发起的，忽略本邮件即可。'
  ].join('\n')

  return { subject, html, text }
}
