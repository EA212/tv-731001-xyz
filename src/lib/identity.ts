'use client'

import { createStoredState, useStoredState } from './storage/local-store'
import { STORAGE_KEYS, STORAGE_VERSION } from './storage/keys'

/**
 * 匿名身份（UID）。
 *
 * 做法对齐 Firebase Installation ID / GA client_id 这一类"匿名设备标识"：
 * 首次访问生成一次随机值、持久化在本机，之后一直复用；不采集指纹、不取 IP/UA。
 *
 * 与 UUID 字符串的区别：
 * - UUID 带 4 个连字符共 36 位，用户手抄/口述容易错；
 * - 这里用 Crockford Base32（去掉 I/L/O/U），20 位 = 100 bit 随机，
 *   十亿用户的碰撞期望约 2e-13，且大小写统一、无易混字符。
 *
 * UID 只用于"把这条 KV 记录定位到这个人"，不含任何身份信息。
 */

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const UID_LENGTH = 20
const GROUP_SIZE = 5

/** 手抄时最常见的形近字符，统一折叠到规范字符。 */
const FOLD: Record<string, string> = { O: '0', I: '1', L: '1' }

export type UidParseResult = { ok: true; uid: string } | { ok: false; reason: 'empty' | 'charset' | 'length' }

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
    if (!ALPHABET.includes(folded)) return null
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

/** 展示用：每 5 位一组，便于核对与口述。 */
export function formatUid(uid: string): string {
  if (!uid) return ''
  const groups: string[] = []
  for (let i = 0; i < uid.length; i += GROUP_SIZE) groups.push(uid.slice(i, i + GROUP_SIZE))
  return groups.join('-')
}

/** 100 bit 随机：每字节低 5 位取一个字符，256 是 32 的整数倍，无模偏差。 */
function generateUid(): string {
  const bytes = new Uint8Array(UID_LENGTH)
  const cryptoApi = typeof globalThis.crypto !== 'undefined' ? globalThis.crypto : undefined

  if (cryptoApi?.getRandomValues) {
    cryptoApi.getRandomValues(bytes)
  } else {
    // 极老浏览器兜底：仅作匿名标识，不承担安全职责。
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  }

  let uid = ''
  for (let i = 0; i < bytes.length; i += 1) uid += ALPHABET[bytes[i] & 31]
  return uid
}

interface Identity {
  uid: string
  /** 本机首次生成或最近一次接管的时间（秒），用于排查"为什么和另一台设备不一致"。 */
  since: number
}

const EMPTY_IDENTITY: Identity = { uid: '', since: 0 }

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

/** 纯读取，不触发写入；没有就返回空串。 */
export function readUid(): string {
  return identityStore.get().uid
}

/**
 * 保证本机有一个 UID。
 * 只在客户端 effect 中调用——服务端没有 localStorage，渲染期生成会造成水合不一致。
 */
export function ensureUid(): string {
  const current = identityStore.get()
  if (current.uid) return current.uid
  const uid = generateUid()
  identityStore.set({ uid, since: Math.floor(Date.now() / 1000) })
  return uid
}

/** 接管另一个 UID（换设备、找回记录）；格式非法时不写入。 */
export function adoptUid(raw: string): UidParseResult {
  const parsed = parseUid(raw)
  if (!parsed.ok) return parsed
  if (parsed.uid === identityStore.get().uid) return parsed
  identityStore.set({ uid: parsed.uid, since: Math.floor(Date.now() / 1000) })
  return parsed
}

export function useUid(): string {
  return useStoredState(identityStore).uid
}
