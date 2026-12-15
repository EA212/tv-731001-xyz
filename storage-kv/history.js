/**
 * 观看历史云端备份：EdgeOne 边缘函数（V8），读写 KV。
 *
 * 状态：暂缓启用。KV 开通后按 README 把这个文件放回 edge-functions/api/，
 * 当前线上由 cloud-functions/api/history.js（Blob 版）接管同一路由。
 *
 * 路由：GET /api/history（读），PUT /api/history（写）
 *
 * 三条约束，全部在服务端强制，客户端改不了：
 * 1. 身份：UID 从签名 Cookie 里取，签名不对直接 401。前端算不出签名。
 * 2. 限流：上次成功写入时刻记在签名 Cookie `sl` 里，不足 10 分钟返回 429。
 *    改时间戳会破坏签名，想拿到合法签名只能等下一次真实写入。
 * 3. 载荷：单行格式、条数、字节数全部校验，脏行丢弃而不是尝试修复。
 *
 * KV 是模块级全局变量（控制台绑定时命名），不在 context.env 上。
 * 本地没有 KV 运行时，用 globalThis.HISTORY_KV 注入内存实现即可联调。
 */

const UID_COOKIE = 'uid'
const SYNC_COOKIE = 'sl'
const KV_NAME = 'HISTORY_KV'
const UID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

const MIN_INTERVAL_MS = 10 * 60 * 1000
const MAX_BODY_BYTES = 64 * 1024
const MAX_ENTRIES = 200
const MAX_LINE_LENGTH = 200
const SESSION_TTL = 365 * 24 * 60 * 60
const DEFAULT_SECRET = 'jilaotv:gate:v1'

const encoder = new TextEncoder()

const STATIC_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
}

function readSecret(env) {
  return (env && env.GATE_SECRET) || DEFAULT_SECRET
}

let keyCache = { secret: null, promise: null }

function hmacKey(secret) {
  if (keyCache.secret !== secret) {
    keyCache = {
      secret,
      promise: crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
      ),
    }
  }
  return keyCache.promise
}

function toHex(buffer) {
  const bytes = new Uint8Array(buffer)
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0')
  return out
}

async function sign(text, secret) {
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(text))
  return toHex(signature)
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** 验签通过返回原始值，否则 null。 */
async function readSigned(value, secret) {
  if (!value) return null
  const index = value.lastIndexOf('.')
  if (index <= 0) return null
  const body = value.slice(0, index)
  const signature = value.slice(index + 1)
  if (!/^[0-9a-f]{64}$/.test(signature)) return null
  try {
    return timingSafeEqual(signature, await sign(body, secret)) ? body : null
  } catch {
    return null
  }
}

function readCookie(request, name) {
  const header = request.headers.get('cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const item = part.trim()
    if (item.startsWith(name + '=')) return item.slice(name.length + 1)
  }
  return null
}

function isUid(uid) {
  if (uid.length !== 20) return false
  for (const char of uid) if (!UID_ALPHABET.includes(char)) return false
  return true
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: STATIC_HEADERS })
}

function getKv() {
  const kv = globalThis[KV_NAME]
  if (!kv) throw new Error(`KV namespace 未绑定：请在控制台创建命名空间并绑定为 ${KV_NAME}`)
  return kv
}

/** 只放行符合线格式的行；脏行丢弃，不做猜测性修复。 */
function normalize(text) {
  const lines = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.length > MAX_LINE_LENGTH) continue
    // 天 2 位、分钟与集各 1~2 位：位数即语义上限，超出的不是本格式的数据。
    if (!/^[0-9A-Z]{2}\|[0-9A-Z]{1,2}\|[0-9A-Z]{1,2}\|/.test(line)) continue
    lines.push(line)
    if (lines.length >= MAX_ENTRIES) break
  }
  return lines.join('\n')
}

async function identify(context) {
  const secret = readSecret(context.env)
  const uid = await readSigned(readCookie(context.request, UID_COOKIE), secret)
  if (!uid || !isUid(uid)) return { uid: null, secret }
  return { uid, secret }
}

export async function onRequestGet(context) {
  const { uid } = await identify(context)
  if (!uid) return json({ error: 'no-identity' }, 401)

  try {
    const text = await getKv().get(`h_${uid}`)
    return new Response(text || '', {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    })
  } catch {
    return json({ error: 'storage-unavailable' }, 503)
  }
}

export async function onRequestPut(context) {
  const { uid, secret } = await identify(context)
  if (!uid) return json({ error: 'no-identity' }, 401)

  let body = ''
  try {
    body = await context.request.text()
  } catch {
    return json({ error: 'bad-request' }, 400)
  }
  if (body.length > MAX_BODY_BYTES) return json({ error: 'payload-too-large' }, 413)

  const now = Date.now()
  const history = normalize(body)
  if (history) {
    const lastRaw = await readSigned(readCookie(context.request, SYNC_COOKIE), secret)
    if (lastRaw) {
      const last = Number(lastRaw)
      // 签名有效但时间戳不可解析，说明是异常值，直接拒绝而不是放行。
      if (!Number.isFinite(last) || now - last < MIN_INTERVAL_MS) {
        const retryAfter = Number.isFinite(last)
          ? Math.max(1, Math.ceil((MIN_INTERVAL_MS - (now - last)) / 1000))
          : 600
        return json({ error: 'too-frequent', retryAfter }, 429)
      }
    }
  }

  try {
    await getKv().put(`h_${uid}`, history)
  } catch {
    return json({ error: 'storage-unavailable' }, 503)
  }

  const secure = context.request.url.startsWith('https:') ? '; Secure' : ''
  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      ...STATIC_HEADERS,
      'set-cookie': `${SYNC_COOKIE}=${now}.${await sign(String(now), secret)}; Path=/; Max-Age=${SESSION_TTL}; SameSite=Lax${secure}`,
    },
  })
}
