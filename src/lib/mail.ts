'use client'

import { HttpError, request } from './cache/http'
import { UID_COOKIE } from './uid'

/**
 * 邮箱绑定的数据层（邮件服务已拆为独立仓库 login-731001-xyz，这里只调它的端点）。
 *
 * 身份仍靠本站的 `uid` Cookie：它未设 HttpOnly，前端可读原文（`<UID>.<签名>`），
 * 放进请求头 x-uid 带给登录服务，对端用同一把 GATE_SECRET 验签。
 * 基址取构建期环境变量 NEXT_PUBLIC_LOGIN_ORIGIN；未配置时各动作按不可用降级。
 *
 * 三个动作各自只做一件事：
 * - fetchMailStatus：读当前 UID 绑定的邮箱掩码；
 * - requestMailLink：提交邮箱，服务端决定发「确认绑定」还是「取回识别码」信；
 * - unbindMail：解绑当前 UID 的邮箱。
 * 失败不抛异常，统一翻成可展示的原因码（与 identity.ts 的 UidParseResult 同思路）。
 */

const LOGIN_ORIGIN = (process.env.NEXT_PUBLIC_LOGIN_ORIGIN ?? '').trim().replace(/\/+$/, '')

export interface MailStatus {
  bound: boolean
  /** 已绑定时的掩码，如 `ab***@qq.com` */
  email?: string
}

export type MailSendResult =
  | { ok: true }
  | {
      ok: false
      reason: 'invalid-email' | 'too-frequent' | 'mail-unavailable' | 'network' | 'failed'
      retryAfter?: number
    }

/** 读 `uid` Cookie 的完整原文（`<UID>.<签名>`），登录服务验签用。 */
function signedUid(): string {
  if (typeof document === 'undefined') return ''
  const needle = `${UID_COOKIE}=`
  for (const part of document.cookie.split(';')) {
    const item = part.trim()
    if (item.startsWith(needle)) return item.slice(needle.length)
  }
  return ''
}

export async function fetchMailStatus(): Promise<MailStatus> {
  if (!LOGIN_ORIGIN) return { bound: false }
  try {
    const response = await request(`${LOGIN_ORIGIN}/api/mail-status`, {
      headers: { 'x-uid': signedUid() },
      credentials: 'include',
      cache: 'no-store'
    })
    const data = (await response.json()) as Partial<MailStatus> | null
    if (data && data.bound === true && typeof data.email === 'string') {
      return { bound: true, email: data.email }
    }
    return { bound: false }
  } catch {
    return { bound: false }
  }
}

export async function requestMailLink(email: string): Promise<MailSendResult> {
  if (!LOGIN_ORIGIN) return { ok: false, reason: 'mail-unavailable' }
  try {
    await request(`${LOGIN_ORIGIN}/api/mail-send`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json', 'x-uid': signedUid() },
      body: JSON.stringify({ email })
    })
    return { ok: true }
  } catch (error) {
    if (error instanceof HttpError) {
      if (error.status === 429) {
        return { ok: false, reason: 'too-frequent', retryAfter: error.retryAfterSeconds }
      }
      if (error.status === 400) return { ok: false, reason: 'invalid-email' }
      if (error.status === 503) return { ok: false, reason: 'mail-unavailable' }
      return { ok: false, reason: 'failed' }
    }
    return { ok: false, reason: 'network' }
  }
}

export async function unbindMail(): Promise<boolean> {
  if (!LOGIN_ORIGIN) return false
  try {
    await request(`${LOGIN_ORIGIN}/api/mail-unbind`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'x-uid': signedUid() }
    })
    return true
  } catch {
    return false
  }
}
