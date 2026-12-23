/**
 * /api/records —— 个人数据统一信封端点。
 *
 * GET    /api/records            → { records: RecordEnvelope[] }
 * PUT    /api/records            ← { records: RecordEnvelope[] }
 * DELETE /api/records?kind=xxx   → 清空该 kind
 *
 * 鉴权与节流完全复用 /api/history 的那一套（签名 UID Cookie + 签名时间戳 Cookie），
 * 不另造身份体系：前端算不出签名，伪造不了身份，也绕不过限流。
 * 与历史端点的区别只有一处——存储从 Blob 换成 PG，载荷从有损行格式换成原样 JSON。
 */

import {
  RECORD_COOKIE,
  SESSION_TTL,
  UID_COOKIE,
  isUid,
  readCookie,
  readSecret,
  readSigned,
  sign
} from './history-protocol.js'
import {
  MAX_RECORDS_BYTES,
  RECORD_MIN_INTERVAL_MS,
  isRecordKind,
  normalizeRecords,
  recordDelete,
  recordSelect,
  recordUpsert
} from './records.js'

const json = (data, status = 200, headers) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }
  })

/**
 * 节流戳 Cookie 的载荷：`history:1699999999999|settings:1700000000000`。
 * 用 `|` 而不是逗号：RFC 6265 的 cookie-octet 不含逗号，部分浏览器会把整个 Cookie 丢掉。
 */
function readStamps(raw, secret) {
  const body = readSigned(raw, secret)
  if (!body) return {}
  const stamps = {}
  for (const part of body.split('|')) {
    const [kind, value] = part.split(':')
    const at = Number(value)
    if (kind && Number.isFinite(at) && at > 0) stamps[kind] = at
  }
  return stamps
}

function writeStamps(stamps, now) {
  // 只保留还在窗口内的记录，避免 Cookie 无限增长。
  return Object.entries(stamps)
    .filter(([, at]) => now - at < 24 * 60 * 60 * 1000)
    .map(([kind, at]) => `${kind}:${at}`)
    .join('|')
}

function retryFor(kind, stamps, now) {
  const last = stamps[kind]
  if (!last) return 0
  const remaining = (RECORD_MIN_INTERVAL_MS[kind] ?? 0) - (now - last)
  return remaining > 0 ? Math.max(1, Math.ceil(remaining / 1000)) : 0
}

export function createRecordsHandlers() {
  function identify(context) {
    const secret = readSecret(context.env)
    const uid = readSigned(readCookie(context.request, UID_COOKIE), secret)
    return { uid: uid && isUid(uid) ? uid : null, secret }
  }

  async function onGet(context) {
    const { uid } = identify(context)
    if (!uid) return json({ error: 'no-identity' }, 401)

    const records = await recordSelect(uid, context.env)
    if (records === null) return json({ error: 'storage-unavailable' }, 503)
    return json({ records })
  }

  async function onPut(context) {
    const { uid, secret } = identify(context)
    if (!uid) return json({ error: 'no-identity' }, 401)

    let body = ''
    try {
      body = await context.request.text()
    } catch {
      return json({ error: 'bad-request' }, 400)
    }
    if (body.length > MAX_RECORDS_BYTES) return json({ error: 'payload-too-large' }, 413)

    let parsed
    try {
      parsed = JSON.parse(body)
    } catch {
      return json({ error: 'bad-json' }, 400)
    }

    const records = normalizeRecords(parsed?.records)
    if (!records) return json({ error: 'bad-records' }, 400)

    const now = Date.now()
    const stamps = readStamps(readCookie(context.request, RECORD_COOKIE), secret)

    // 部分 kind 在节流期内时只丢掉那部分，能让另一个 kind 的显式操作立刻生效。
    const allowed = []
    const waiting = []
    for (const rec of records) {
      const retryAfter = retryFor(rec.kind, stamps, now)
      if (retryAfter > 0) waiting.push({ kind: rec.kind, retryAfter })
      else allowed.push(rec)
    }
    if (!allowed.length) {
      const retryAfter = Math.min(...waiting.map(item => item.retryAfter))
      return json({ error: 'too-frequent', retryAfter, waiting }, 429)
    }

    const ok = await recordUpsert(uid, allowed, context.env)
    if (!ok) return json({ error: 'storage-unavailable' }, 503)

    for (const rec of allowed) stamps[rec.kind] = now
    const stamped = writeStamps(stamps, now)
    const value = `${stamped}.${sign(stamped, secret)}`
    const secure = context.request.url.startsWith('https:') ? '; Secure' : ''
    return json(
      // waiting 带各自的 retryAfter：客户端据此按 kind 退避，而不是整体盲等或反复撞门。
      { ok: true, kinds: allowed.map(rec => rec.kind), waiting },
      200,
      {
        'set-cookie': `${RECORD_COOKIE}=${value}; Path=/; Max-Age=${SESSION_TTL}; SameSite=Lax${secure}`
      }
    )
  }

  async function onDelete(context) {
    const { uid } = identify(context)
    if (!uid) return json({ error: 'no-identity' }, 401)

    // 不带 kind 一律拒绝：宁可让客户端显式写 kind=all，也不给「漏带参数=删该用户全部数据」留机会。
    const kind = new URL(context.request.url).searchParams.get('kind') || ''
    if (kind !== 'all' && !isRecordKind(kind)) return json({ error: 'bad-kind' }, 400)

    const ok = await recordDelete(uid, kind === 'all' ? '' : kind, context.env)
    if (!ok) return json({ error: 'delete-failed' }, 503)
    return json({ ok: true, kind })
  }

  return { onGet, onPut, onDelete }
}
