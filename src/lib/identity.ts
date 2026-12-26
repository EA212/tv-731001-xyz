'use client'

import { request } from './cache/http'
import { createStoredState, useStoredState } from './storage/local-store'
import { STORAGE_KEYS, STORAGE_VERSION } from './storage/keys'
import { UID_COOKIE, generateUid, parseUid, type UidParseResult } from './uid'
import { resetSync } from './history/sync'

export { formatUid, normalizeUid, parseUid } from './uid'
export type { UidParseResult } from './uid'

/**
 * 匿名身份（UID）的客户端视图。
 *
 * 真正的权威是 **Cookie**：由 middleware 在每次请求时校验并下发（带签名），
 * 因此它能活过 Safari 对脚本可写存储的 7 天清理，也不会随 localStorage 一起丢。
 * 这里的 localStorage 只是镜像——用于 Cookie 尚未下发时的首帧展示，
 * 以及跨标签页变更的广播通道（Cookie 变化不触发 storage 事件）。
 *
 * UID 只用于"把这条 KV 记录定位到这个人"，不含任何身份信息。
 */

interface Identity {
  uid: string
  /** 最近一次生成/接管的时间（秒），用于排查"为什么和另一台设备不一致"。 */
  since: number
}

const EMPTY_IDENTITY: Identity = { uid: '', since: 0 }

export function readUidFromCookie(): string {
  if (typeof document === 'undefined') return ''
  const needle = `${UID_COOKIE}=`
  for (const part of document.cookie.split(';')) {
    const item = part.trim()
    if (!item.startsWith(needle)) continue
    // 值形如 `<UID>.<签名>`，签名只给服务端校验用。
    const value = item.slice(needle.length).split('.')[0]
    return parseUid(value).ok ? value : ''
  }
  return ''
}

function sanitizeIdentity(value: unknown): Identity | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (typeof raw.uid !== 'string') return null
  const parsed = parseUid(raw.uid)
  if (!parsed.ok) return null
  return {
    uid: parsed.uid,
    since: typeof raw.since === 'number' && Number.isFinite(raw.since) ? raw.since : 0
  }
}

export const identityStore = createStoredState<Identity>({
  key: STORAGE_KEYS.identity,
  version: STORAGE_VERSION,
  fallback: EMPTY_IDENTITY,
  sanitize: sanitizeIdentity
})

function mirror(uid: string): void {
  const current = identityStore.get()
  if (current.uid === uid) return
  identityStore.set({ uid, since: Math.floor(Date.now() / 1000) })
}

/** 纯读取：Cookie 优先，镜像兜底；不触发写入。 */
export function readUid(): string {
  return readUidFromCookie() || identityStore.get().uid
}

/**
 * 保证本机有一个可用的 UID。
 * 正常路径下 Cookie 已由 middleware 下发，这里只做镜像；
 * 只有 middleware 未覆盖到的极端情况（如静态预览）才现场生成，下次导航时由服务端补签。
 */
export function ensureUid(): string {
  const fromCookie = readUidFromCookie()
  if (fromCookie) {
    mirror(fromCookie)
    return fromCookie
  }
  const current = identityStore.get().uid
  if (current) return current
  const uid = generateUid()
  identityStore.set({ uid, since: Math.floor(Date.now() / 1000) })
  return uid
}

/**
 * 接管另一个 UID（换设备、找回记录）。
 * 必须走服务端重签 Cookie——前端算不出合法签名，自己写 cookie 会被边缘函数拒绝。
 */
export async function adoptUid(raw: string): Promise<UidParseResult> {
  const parsed = parseUid(raw)
  if (!parsed.ok) return parsed
  if (parsed.uid === readUid()) return parsed

  try {
    // 身份属于安全边界：直通统一出口，不读缓存也不写缓存。
    await request('/api/identity', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ uid: parsed.uid }),
      credentials: 'same-origin'
    })
  } catch {
    return { ok: false, reason: 'network' }
  }

  identityStore.set({ uid: parsed.uid, since: Math.floor(Date.now() / 1000) })
  resetSync()
  return parsed
}

/**
 * 邮件链接回到站点后的落点：登录服务确认后把 `?claim=<UID>` 带在地址上，
 * 这里用现成的 adoptUid 换签本站 Cookie，并把地址栏的参数清掉。
 */
export async function adoptUidFromUrl(): Promise<void> {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  const claim = url.searchParams.get('claim')
  if (!claim) return
  url.searchParams.delete('claim')
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  await adoptUid(claim)
}

/** 订阅 UID 变化（跨标签页靠镜像的 storage 事件）。 */
export function useUid(): string {
  return useStoredState(identityStore).uid
}
