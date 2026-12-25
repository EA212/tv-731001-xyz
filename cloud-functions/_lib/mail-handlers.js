/**
 * 邮箱绑定 / 取回 —— 服务端业务层（HTTP 语义在这里；存储走 pg.js，发信走 mail-transport.js）。
 *
 * 四个端点（对应 cloud-functions/api/mail-*.js）：
 *   GET  /api/mail-status —— 当前设备（UID Cookie）绑定的邮箱掩码
 *   POST /api/mail-send   —— 输入邮箱：未绑定 → 发「确认绑定」信；已绑定 → 发「取回识别码」信
 *   GET  /api/mail-claim  —— 邮件里链接的落点（回调）：验签 → 落绑定 / 校验归属 → 种 UID Cookie → 302
 *   POST /api/mail-unbind —— 解绑当前 UID 的邮箱
 *
 * 身份仍沿用同一套签名 UID Cookie（history-protocol.js 的 readSigned / sign）。
 * 安全定位与站点一致：UID 是标识不是凭据；邮箱只是「把识别码送到邮箱、并能在另一台设备取回」的便利通道。
 * 不设密码、不发验证码，只发签名链接；所有写库都以签名载荷里的 uid / emailHash 为准，不信任请求体。
 */

import {
  SESSION_TTL,
  UID_COOKIE,
  isUid,
  readCookie,
  readSecret,
  readSigned,
  sign
} from './history-protocol.js'
import { pgDelete, pgInsert, pgSelect } from './pg.js'
import {
  MAIL_COOKIE,
  MAIL_MIN_INTERVAL_MS,
  emailHash,
  issueMailToken,
  maskEmail,
  normalizeEmail,
  readMailToken,
  retryAfterSeconds
} from './mail-protocol.js'
import { buildMailMessage } from './mail-templates.js'
import { sendMail } from './mail-transport.js'

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store'
}

const json = (data, status = 200, headers) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...headers }
  })

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 邮件链接落点失败时的说明页：克制的单卡片，给一句原因和一个回站点的入口。 */
function errorPage(status, title, detail) {
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · 机佬TV</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#0f0f0f;color:#f5f5f5;
    font-family:-apple-system,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif}
  .card{width:100%;max-width:420px;background:#1a1a1a;border:1px solid rgba(255,255,255,.10);border-radius:12px;padding:26px 24px}
  .brand{font-size:12px;letter-spacing:6px;color:#9b9b9b;margin:0 0 16px}
  h1{margin:0 0 10px;font-size:19px;line-height:1.4}
  p{margin:0 0 20px;font-size:14px;line-height:1.7;color:#c9c9c9}
  a{display:inline-block;padding:10px 20px;background:#e50914;color:#fff;text-decoration:none;border-radius:8px;
    font-size:14px;font-weight:600}
</style>
</head>
<body>
  <div class="card">
    <div class="brand">机佬TV</div>
    <h1>${esc(title)}</h1>
    <p>${esc(detail)}</p>
    <a href="/jilaotv">回机佬TV</a>
  </div>
</body>
</html>`
  return new Response(html, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
  })
}

export function createMailHandlers() {
  function identify(context) {
    const secret = readSecret(context.env)
    const uid = readSigned(readCookie(context.request, UID_COOKIE), secret)
    return { uid: uid && isUid(uid) ? uid : null, secret }
  }

  async function onStatus(context) {
    const { uid } = identify(context)
    if (!uid) return json({ bound: false })

    const rows = await pgSelect(
      'user_email',
      { select: 'email_mask', filters: { uid }, limit: 1 },
      context.env
    )
    if (rows === null) return json({ error: 'storage-unavailable' }, 503)
    const row = rows[0]
    return json(row ? { bound: true, email: row.email_mask } : { bound: false })
  }

  async function onSend(context) {
    // 与 claimIdentity 同款防跨站：fetch metadata 由浏览器强制附加，脚本伪造不了。
    if (context.request.headers.get('sec-fetch-site') === 'cross-site') {
      return json({ error: 'forbidden' }, 403)
    }

    const { uid, secret } = identify(context)
    let body = null
    try {
      body = await context.request.json()
    } catch {
      // 落到下面的 invalid-email
    }
    const email = normalizeEmail(body?.email)
    if (!email) return json({ error: 'invalid-email' }, 400)

    const now = Date.now()
    const last = readSigned(readCookie(context.request, MAIL_COOKIE), secret)
    const wait = retryAfterSeconds(now, last)
    if (wait > 0) return json({ error: 'too-frequent', retryAfter: wait }, 429)

    const hash = emailHash(email)
    const rows = await pgSelect(
      'user_email',
      { select: 'uid', filters: { email_hash: hash }, limit: 1 },
      context.env
    )
    if (rows === null) return json({ error: 'storage-unavailable' }, 503)

    // 已绑定的邮箱 → 发「取回识别码」信，收件人点开即切到那个 UID；
    // 未绑定 → 用当前设备的 UID 发「确认绑定」信。两种情况回执完全一致，不泄露邮箱是否已绑定。
    const bound = rows[0] ?? null
    const purpose = bound ? 'login' : 'bind'
    const targetUid = bound ? bound.uid : uid
    if (!targetUid || !isUid(targetUid)) return json({ error: 'no-identity' }, 401)

    const { token } = issueMailToken({
      purpose,
      uid: targetUid,
      emailHash: hash,
      emailMask: maskEmail(email),
      secret,
      now
    })
    const origin = new URL(context.request.url).origin
    const link = `${origin}/api/mail-claim?t=${encodeURIComponent(token)}`
    const message = buildMailMessage({ purpose, uid: targetUid, link, to: email })

    const sent = await sendMail(context.env, { to: email, ...message })
    if (!sent.ok) return json({ error: 'mail-unavailable' }, 503)

    const secure = context.request.url.startsWith('https:') ? '; Secure' : ''
    const stamp = `${now}.${sign(String(now), secret)}`
    return json({ ok: true }, 200, {
      'set-cookie': `${MAIL_COOKIE}=${stamp}; Path=/; Max-Age=${Math.ceil(
        MAIL_MIN_INTERVAL_MS / 1000
      )}; SameSite=Lax${secure}`
    })
  }

  async function onClaim(context) {
    const { secret } = identify(context)
    const token = new URL(context.request.url).searchParams.get('t') || ''
    const now = Date.now()
    const payload = readMailToken(token, secret, now)
    if (!payload) {
      return errorPage(400, '链接无效或已过期', '请回到站点「设置 → 身份 → 邮箱」重新发送确认邮件。')
    }

    const { purpose, uid, emailHash: hash, emailMask: mask } = payload
    const rows = await pgSelect(
      'user_email',
      { select: 'uid', filters: { email_hash: hash }, limit: 1 },
      context.env
    )
    if (rows === null) {
      return errorPage(503, '服务暂时不可用', '请稍后再点一次邮件里的链接。')
    }

    if (purpose === 'bind') {
      const holder = rows[0] ?? null
      if (holder && holder.uid !== uid) {
        return errorPage(
          409,
          '这个邮箱已绑定其他识别码',
          '如果要在本设备取回那个识别码，请回到站点设置输入该邮箱；如果要改绑到当前识别码，请先到原来那台设备的设置里解绑。'
        )
      }
      if (!holder) {
        // 按 uid 落库：该 uid 之前绑过别的邮箱时，新邮箱覆盖旧邮箱（旧邮箱随即释放）。
        const ok = await pgInsert(
          'user_email',
          [{ uid, email_hash: hash, email_mask: mask }],
          { onConflict: 'uid' },
          context.env
        )
        if (!ok) return errorPage(503, '保存失败', '请稍后再点一次邮件里的链接。')
      }
    } else {
      const holder = rows[0] ?? null
      if (!holder || holder.uid !== uid) {
        return errorPage(400, '链接已失效', '该邮箱的绑定关系已变更，请回到站点重新发送确认邮件。')
      }
    }

    // 回调的最后一棒：把签名 UID Cookie 种进这台设备的浏览器，再整页跳回应用。
    const secure = context.request.url.startsWith('https:') ? '; Secure' : ''
    const cookie = `${UID_COOKIE}=${uid}.${sign(uid, secret)}; Path=/; Max-Age=${SESSION_TTL}; SameSite=Lax${secure}`
    return new Response(null, {
      status: 302,
      headers: { location: '/jilaotv', 'set-cookie': cookie, 'cache-control': 'no-store' }
    })
  }

  async function onUnbind(context) {
    if (context.request.headers.get('sec-fetch-site') === 'cross-site') {
      return json({ error: 'forbidden' }, 403)
    }
    const { uid } = identify(context)
    if (!uid) return json({ error: 'no-identity' }, 401)

    const ok = await pgDelete('user_email', { uid }, context.env)
    if (!ok) return json({ error: 'storage-unavailable' }, 503)
    return json({ ok: true })
  }

  return { onStatus, onSend, onClaim, onUnbind }
}
