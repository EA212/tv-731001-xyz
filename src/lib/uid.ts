/**
 * 匿名 UID 的纯逻辑层：生成、归一化、校验、格式化。
 *
 * 单独成文件（不带 'use client'）的原因：middleware 在服务端下发 Cookie、
 * 客户端组件在面板里编辑，两边必须用同一套字母表与归一规则，
 * 否则会出现"服务端签发的 UID 客户端判定为非法"这类幽灵 bug。
 *
 * 编码对齐 Crockford Base32：去掉 I/L/O/U，避免手抄口述歧义；
 * 20 位 = 100 bit 随机，十亿用户量级的碰撞期望约 2e-13。
 */

export const UID_LENGTH = 20
export const UID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const UID_COOKIE = 'uid'
/** 上次成功同步时刻的 Cookie 名，值形如 `<秒级时间戳>.<签名>`。 */
export const SYNC_COOKIE = 'sl'
/** 收藏那条通道的同步时刻：与 sl 分开，收藏一次不该吃掉观看历史的 10 分钟窗口。 */
export const FAVORITES_SYNC_COOKIE = 'fl'

const GROUP_SIZE = 5

/** 手抄时最常见的形近字符，统一折叠到规范字符。 */
const FOLD: Record<string, string> = { O: '0', I: '1', L: '1' }

export type UidParseResult =
  | { ok: true; uid: string }
  | { ok: false; reason: 'empty' | 'charset' | 'length' | 'network' }

/**
 * 归一化：忽略大小写、连字符与空格，折叠形近字符。
 * 含字母表之外的字符时返回 null——不能"删掉非法字符"后再放行，
 * 否则粘贴一段乱码也会被静默截成一个看似合法的 ID。
 */
export function normalizeUid(raw: string): string | null {
  const stripped = raw.toUpperCase().replace(/[^0-9A-Z]/g, '')
  let out = ''
  for (const char of stripped) {
    const folded = FOLD[char] ?? char
    if (!UID_ALPHABET.includes(folded)) return null
    out += folded
  }
  return out || null
}

export function parseUid(raw: string): UidParseResult {
  if (!raw.trim()) return { ok: false, reason: 'empty' }
  const normalized = normalizeUid(raw)
  if (normalized === null) return { ok: false, reason: 'charset' }
  if (normalized.length !== UID_LENGTH) return { ok: false, reason: 'length' }
  return { ok: true, uid: normalized }
}

/** 服务端快速判定：已归一化的字符串是否就是合法 UID。 */
export function isValidUid(uid: string): boolean {
  if (uid.length !== UID_LENGTH) return false
  for (const char of uid) if (!UID_ALPHABET.includes(char)) return false
  return true
}

/** 展示用：每 5 位一组，便于核对与口述。 */
export function formatUid(uid: string): string {
  if (!uid) return ''
  const groups: string[] = []
  for (let i = 0; i < uid.length; i += GROUP_SIZE) groups.push(uid.slice(i, i + GROUP_SIZE))
  return groups.join('-')
}

/** 100 bit 随机：每字节低 5 位取一个字符，256 是 32 的整数倍，无模偏差。 */
export function generateUid(): string {
  const bytes = new Uint8Array(UID_LENGTH)
  const cryptoApi = typeof globalThis.crypto !== 'undefined' ? globalThis.crypto : undefined

  if (cryptoApi?.getRandomValues) {
    cryptoApi.getRandomValues(bytes)
  } else {
    // 极老浏览器兜底：仅作匿名标识，不承担安全职责。
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  }

  let uid = ''
  for (let i = 0; i < bytes.length; i += 1) uid += UID_ALPHABET[bytes[i] & 31]
  return uid
}
