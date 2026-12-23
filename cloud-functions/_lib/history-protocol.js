/**
 * 观看历史的协议层：验签、限流判定、线格式清洗。
 *
 * 这里不碰存储、不碰 HTTP 状态码，所以规则本身与 KV 版完全一致；
 * 单测直接调这些纯函数即可。当前实现依赖 node:crypto，若搬回 V8 边缘函数，
 * 只需把 sign / readSigned 换成 Web Crypto（KV 版里已有现成实现）。
 *
 * 与 Next 侧共享的约定（必须完全一致，否则 401）：
 * - Cookie：`uid` = UID + "." + HMAC(UID)，`sl` = 时间戳 + "." + HMAC(时间戳)
 * - 密钥：GATE_SECRET，未配置时回退内置默认值
 */

import { createHmac, timingSafeEqual } from 'node:crypto'

export const UID_COOKIE = 'uid'
export const SYNC_COOKIE = 'sl'
/** 统一记录端点（/api/records）的限流时刻 Cookie，与历史端点分开计时。 */
export const RECORD_COOKIE = 'sr'

export const UID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** 同一身份两次写入的最小间隔：满 10 分钟才允许覆盖云端。 */
export const MIN_INTERVAL_MS = 10 * 60 * 1000
export const MAX_BODY_BYTES = 64 * 1024
export const MAX_ENTRIES = 200
export const MAX_LINE_LENGTH = 200
export const SESSION_TTL = 365 * 24 * 60 * 60

const DEFAULT_SECRET = 'jilaotv:gate:v1'

export function readSecret(env) {
  return (env && env.GATE_SECRET) || DEFAULT_SECRET
}

/** HMAC-SHA256 → 64 位十六进制。 */
export function sign(text, secret) {
  return createHmac('sha256', secret).update(text).digest('hex')
}

/** `<value>.<签名>`；验签通过返回 value，否则 null。 */
export function readSigned(value, secret) {
  if (!value) return null
  const index = value.lastIndexOf('.')
  if (index <= 0) return null
  const body = value.slice(0, index)
  const signature = value.slice(index + 1)
  if (!/^[0-9a-f]{64}$/.test(signature)) return null
  const expected = sign(body, secret)
  // 长度已由正则保证一致，timingSafeEqual 不会抛。
  return timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ? body : null
}

export function readCookie(request, name) {
  const header = request.headers.get('cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const item = part.trim()
    if (item.startsWith(name + '=')) return item.slice(name.length + 1)
  }
  return null
}

export function isUid(uid) {
  if (uid.length !== 20) return false
  for (const char of uid) if (!UID_ALPHABET.includes(char)) return false
  return true
}

/**
 * 只放行符合线格式的行；脏行丢弃，不做猜测性修复。
 * 格式：天 2 位（base62，区分大小写 0-9 A-Z a-z）、分钟 1~2 位、
 * 集 1~2 位（均为 base36 大写）、收藏 0/1；片名放最后。
 */
export function normalizeHistory(text) {
  const lines = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.length > MAX_LINE_LENGTH) continue
    if (!/^[0-9A-Za-z]{2}\|[0-9A-Z]{1,2}\|[0-9A-Z]{1,2}\|[01]\|/.test(line)) continue
    lines.push(line)
    if (lines.length >= MAX_ENTRIES) break
  }
  return lines.join('\n')
}

/**
 * 距离下次可写还有多少秒；0 表示现在就能写。
 * 时间戳解析不了按 600 秒处理——签名合法但值异常，宁可多等一轮。
 */
export function retryAfterSeconds(now, lastRaw) {
  if (!lastRaw) return 0
  const last = Number(lastRaw)
  if (!Number.isFinite(last)) return 600
  const remaining = MIN_INTERVAL_MS - (now - last)
  return remaining > 0 ? Math.max(1, Math.ceil(remaining / 1000)) : 0
}
