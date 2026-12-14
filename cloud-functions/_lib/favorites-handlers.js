/**
 * GET /api/favorites 读，PUT /api/favorites 写。
 *
 * 与 /api/history 同一套身份与限流规则，但用自己的限流 Cookie（`fl`）：
 * 两条通道各写各的，收藏一次不该把观看历史的 10 分钟窗口一起吃掉。
 *
 * 身份仍然只认签名 Cookie 里的 UID，前端无法伪造；
 * 载荷是一行一个片名的纯文本，脏行丢弃，不做猜测性修复。
 */

import {
  MAX_BODY_BYTES,
  SESSION_TTL,
  UID_COOKIE,
  isUid,
  readCookie,
  readSecret,
  readSigned,
  retryAfterSeconds,
  sign
} from './history-protocol.js'

export const FAVORITES_SYNC_COOKIE = 'fl'
const MAX_LINES = 200
const MAX_NAME_LENGTH = 60

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store'
}

const TEXT_HEADERS = {
  'content-type': 'text/plain; charset=utf-8',
  'cache-control': 'no-store'
}

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS })

/**
 * 只放行像片名的行：去掉控制字符、截断超长、丢弃空行。
 * 一行一个片名，不需要转义，也不接受任何分隔符语义。
 */
export function normalizeFavorites(text) {
  const lines = []
  const seen = new Set()
  for (const raw of String(text || '').split('\n')) {
    const name = raw.replace(/[\u0000-\u001f|]/g, ' ').trim().slice(0, MAX_NAME_LENGTH)
    if (!name || seen.has(name)) continue
    seen.add(name)
    lines.push(name)
    if (lines.length >= MAX_LINES) break
  }
  return lines.join('\n')
}

/**
 * @param {() => Promise<{ read(uid: string): Promise<string>, write(uid: string, text: string): Promise<void> }>} resolveStore
 */
export function createFavoritesHandlers(resolveStore) {
  async function identify(context) {
    const secret = readSecret(context.env)
    const uid = readSigned(readCookie(context.request, UID_COOKIE), secret)
    return { uid: uid && isUid(uid) ? uid : null, secret }
  }

  async function open() {
    try {
      return await resolveStore()
    } catch {
      return null
    }
  }

  async function onGet(context) {
    const { uid } = await identify(context)
    if (!uid) return json({ error: 'no-identity' }, 401)

    const store = await open()
    if (!store) return json({ error: 'storage-unavailable' }, 503)

    try {
      return new Response(await store.read(uid), { headers: TEXT_HEADERS })
    } catch {
      return json({ error: 'storage-unavailable' }, 503)
    }
  }

  async function onPut(context) {
    const { uid, secret } = await identify(context)
    if (!uid) return json({ error: 'no-identity' }, 401)

    const now = Date.now()
    const retryAfter = retryAfterSeconds(
      now,
      readSigned(readCookie(context.request, FAVORITES_SYNC_COOKIE), secret)
    )
    if (retryAfter > 0) return json({ error: 'too-frequent', retryAfter }, 429)

    let body = ''
    try {
      body = await context.request.text()
    } catch {
      return json({ error: 'bad-request' }, 400)
    }
    if (body.length > MAX_BODY_BYTES) return json({ error: 'payload-too-large' }, 413)

    const store = await open()
    if (!store) return json({ error: 'storage-unavailable' }, 503)

    try {
      await store.write(uid, normalizeFavorites(body))
    } catch {
      return json({ error: 'storage-unavailable' }, 503)
    }

    const secure = context.request.url.startsWith('https:') ? '; Secure' : ''
    return new Response(JSON.stringify({ ok: true }), {
      headers: {
        ...JSON_HEADERS,
        'set-cookie': `${FAVORITES_SYNC_COOKIE}=${now}.${sign(String(now), secret)}; Path=/; Max-Age=${SESSION_TTL}; SameSite=Lax${secure}`
      }
    })
  }

  return { onGet, onPut }
}
