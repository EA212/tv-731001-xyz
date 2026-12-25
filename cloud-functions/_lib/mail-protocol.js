/**
 * 邮箱绑定的协议层：邮箱归一化 / 掩码 / 哈希，一次性令牌的签发与校验，发信节流。
 *
 * 设计取向与 history-protocol.js 一致：
 * - 不碰 HTTP、不碰存储，纯函数，便于单测；
 * - 签名复用同一把 GATE_SECRET（与 Next 侧 uid Cookie 同源，`<载荷>.<HMAC-SHA256 十六进制>`）；
 * - 令牌不是新体系：内容就是「这个 UID 用这个邮箱、为了什么目的、到什么时候为止」。
 *
 * 令牌格式：`m1|<purpose>|<uid>|<emailHash>|<emailMask>|<exp 秒>.<HMAC>`
 * purpose 只有两个：
 * - bind  —— 邮箱还没归属任何人：点链接即把（当前设备的）uid 与该邮箱绑定；
 * - login —— 邮箱已绑定某个 uid：点链接把这台设备切到那个 uid（取回识别码）。
 * 令牌 15 分钟过期。邮箱不落明文：库里只有哈希（找回时按哈希查）与掩码（面板回显）。
 */

import { createHash } from 'node:crypto'
import { isUid, readSigned, sign } from './history-protocol.js'

/** 发信节流时刻 Cookie（与 sl / sr 同形态：`<毫秒时间戳>.<签名>`）。 */
export const MAIL_COOKIE = 'ml'
/** 同一浏览器两次发信的最小间隔。 */
export const MAIL_MIN_INTERVAL_MS = 60 * 1000
/** 邮件里链接的有效期。 */
export const MAIL_TOKEN_TTL_SECONDS = 15 * 60

const VERSION = 'm1'
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/
const HASH_RE = /^[0-9a-f]{64}$/

/**
 * 归一化邮箱；非法返回 null。
 * 只接受 ASCII 常见字符集（EAI 中文地址、带引号/注释的写法一律拒绝）——
 * 校验越窄，掩码与哈希的输入面就越可控。
 */
export function normalizeEmail(raw) {
  if (typeof raw !== 'string') return null
  const email = raw.trim().toLowerCase()
  if (!email || email.length > 254) return null
  if (!EMAIL_RE.test(email)) return null
  const at = email.indexOf('@')
  const local = email.slice(0, at)
  const domain = email.slice(at + 1)
  if (!local || !domain || local.length > 64) return null
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null
  if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) return null
  return email
}

/** 展示用掩码：保留本地部前 2 位与完整域名，如 `zh***@qq.com`。 */
export function maskEmail(email) {
  const at = email.indexOf('@')
  const local = email.slice(0, at)
  const domain = email.slice(at + 1)
  const head = local.slice(0, 2)
  return `${head}***@${domain}`
}

/** 邮箱哈希：域分离前缀 + sha256 十六进制。`user_email.email_hash` 即此值。 */
export function emailHash(email) {
  return createHash('sha256').update(`jltv-mail:${email}`).digest('hex')
}

/** 与 src/lib/uid.ts 的 formatUid 同形：每 5 位一组，便于手抄核对。 */
export function formatUid(uid) {
  if (!uid) return ''
  const groups = []
  for (let i = 0; i < uid.length; i += 5) groups.push(uid.slice(i, i + 5))
  return groups.join('-')
}

/** 签发邮件令牌。返回 token 与过期时刻（秒）。 */
export function issueMailToken({ purpose, uid, emailHash: hash, emailMask, secret, now = Date.now() }) {
  const exp = Math.floor(now / 1000) + MAIL_TOKEN_TTL_SECONDS
  const payload = [VERSION, purpose, uid, hash, emailMask, exp].join('|')
  return { token: `${payload}.${sign(payload, secret)}`, exp }
}

/**
 * 校验邮件令牌：签名不对、版本不对、字段不合法、已过期，一律返回 null。
 * 不查库——绑定关系是否存在由调用方决定（bind 与 login 的判定不同）。
 */
export function readMailToken(token, secret, now = Date.now()) {
  if (!token) return null
  const payload = readSigned(token, secret)
  if (!payload) return null
  const parts = payload.split('|')
  if (parts.length !== 6 || parts[0] !== VERSION) return null
  const [, purpose, uid, hash, emailMask, expRaw] = parts
  if (purpose !== 'bind' && purpose !== 'login') return null
  if (!isUid(uid) || !HASH_RE.test(hash) || !emailMask || emailMask.length > 254) return null
  const exp = Number(expRaw)
  if (!Number.isFinite(exp) || exp * 1000 <= now) return null
  return { purpose, uid, emailHash: hash, emailMask, exp }
}

/**
 * 发信节流：距离下次可发还有多少秒；0 表示现在就能发。
 * 时间戳来自签过名的 Cookie，改数值会破坏签名；解析不了按整窗等待处理。
 */
export function retryAfterSeconds(now, lastRaw, minIntervalMs = MAIL_MIN_INTERVAL_MS) {
  if (!lastRaw) return 0
  const last = Number(lastRaw)
  if (!Number.isFinite(last)) return Math.max(1, Math.ceil(minIntervalMs / 1000))
  const elapsed = now - last
  // 时间戳落在未来（时钟回拨 / 异常值）：最多按一个完整窗口等待，不能无限期堵住。
  if (elapsed < 0) return Math.max(1, Math.ceil(minIntervalMs / 1000))
  const remaining = minIntervalMs - elapsed
  return remaining > 0 ? Math.max(1, Math.ceil(remaining / 1000)) : 0
}
