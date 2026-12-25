'use client'

import { HttpError, request } from './cache/http'

/**
 * 邮箱绑定的数据层（与 src/lib/identity.ts 同层，组件只调这里，不直接碰 cache/http）。
 *
 * 三个动作各自只做一件事：
 * - fetchMailStatus：读当前 UID 绑定的邮箱掩码；
 * - requestMailLink：提交邮箱，服务端决定发「确认绑定」还是「取回识别码」信；
 * - unbindMail：解绑当前 UID 的邮箱。
 * 失败不抛异常，统一翻成可展示的原因码（与 identity.ts 的 UidParseResult 同思路）。
 */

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

export async function fetchMailStatus(): Promise<MailStatus> {
  try {
    const response = await request('/api/mail-status', {
      credentials: 'same-origin',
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
  try {
    await request('/api/mail-send', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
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
  try {
    await request('/api/mail-unbind', { method: 'POST', credentials: 'same-origin' })
    return true
  } catch {
    return false
  }
}
