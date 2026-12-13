/**
 * 会话 Cookie 的签名与校验：只在服务端（middleware / 边缘函数思路一致）引用。
 *
 * 加密 vs 签名：这里不做加密——UID 本来就要给用户看、给用户改。
 * 需要的是防篡改：值保持明文，后面挂一段 HMAC。改动任何一个字符，
 * 签名立刻对不上，服务端拒绝；想自己补一个合法签名又没有密钥。
 *
 * 这也是"改 sl 时间戳无用"的原因：时间改了签名就废，
 * 想拿到合法的新签名只能等服务器在下一次成功写入后重新下发。
 */

import { signPayload } from './gate'

/** Cookie 一年有效：每次访问重新下发，活跃用户永不过期。 */
export const SESSION_TTL_SECONDS = 365 * 24 * 60 * 60

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** `<value>.<签名>`。 */
export async function issueValue(value: string): Promise<string> {
  return `${value}.${await signPayload(value)}`
}

/** 验签通过返回原始值，否则 null。格式不合法不进入签名计算。 */
export async function readValue(signed: string | null | undefined): Promise<string | null> {
  if (!signed) return null
  const index = signed.lastIndexOf('.')
  if (index <= 0) return null
  const value = signed.slice(0, index)
  const signature = signed.slice(index + 1)
  if (!/^[0-9a-f]{64}$/.test(signature)) return null
  try {
    return timingSafeEqual(signature, await signPayload(value)) ? value : null
  } catch {
    return null
  }
}

/** 从 Cookie 头里取一个值（不解析 URL 编码，这里的值只有字母数字与点）。 */
export function readCookie(header: string | null | undefined, name: string): string | null {
  if (!header) return null
  for (const part of header.split(';')) {
    const item = part.trim()
    if (item.startsWith(`${name}=`)) return item.slice(name.length + 1)
  }
  return null
}
