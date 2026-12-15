/**
 * GET /api/history 读，PUT /api/history 写。
 *
 * 三条约束全部在服务端强制，客户端改不了：
 * 1. 身份：UID 从签名 Cookie 取，签名不对 401；前端算不出签名。
 * 2. 限流：上次成功写入时刻记在签名 Cookie `sl` 里，不足 10 分钟 429（清空除外）；
 *    改时间戳会破坏签名，想拿合法签名只能等下一次真实写入。
 * 3. 载荷：行格式、条数、字节数校验，脏行丢弃而不是尝试修复。
 *
 * 存储通过 resolveStore 注入，KV / Blob 只替换这一层，HTTP 语义不变。
 */

import {
  MAX_BODY_BYTES,
  SESSION_TTL,
  SYNC_COOKIE,
  UID_COOKIE,
  isUid,
  normalizeHistory,
  readCookie,
  readSecret,
  readSigned,
  retryAfterSeconds,
  sign
} from './history-protocol.js'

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
 * @param {() => Promise<{ read(uid: string): Promise<string>, write(uid: string, text: string): Promise<void> }>} resolveStore
 */
export function createHistoryHandlers(resolveStore) {
  async function identify(context) {
    const secret = readSecret(context.env)
    const uid = readSigned(readCookie(context.request, UID_COOKIE), secret)
    return { uid: uid && isUid(uid) ? uid : null, secret }
  }

  /** 存储不可用只影响本端点，统一降级成 503，不把 SDK 错误抛给前端。 */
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

    let body = ''
    try {
      body = await context.request.text()
    } catch {
      return json({ error: 'bad-request' }, 400)
    }
    if (body.length > MAX_BODY_BYTES) return json({ error: 'payload-too-large' }, 413)

    const now = Date.now()
    const history = normalizeHistory(body)
    if (history) {
      const retryAfter = retryAfterSeconds(now, readSigned(readCookie(context.request, SYNC_COOKIE), secret))
      if (retryAfter > 0) return json({ error: 'too-frequent', retryAfter }, 429)
    }

    const store = await open()
    if (!store) return json({ error: 'storage-unavailable' }, 503)

    try {
      await store.write(uid, history)
    } catch {
      return json({ error: 'storage-unavailable' }, 503)
    }

    const secure = context.request.url.startsWith('https:') ? '; Secure' : ''
    return new Response(JSON.stringify({ ok: true }), {
      headers: {
        ...JSON_HEADERS,
        'set-cookie': `${SYNC_COOKIE}=${now}.${sign(String(now), secret)}; Path=/; Max-Age=${SESSION_TTL}; SameSite=Lax${secure}`
      }
    })
  }

  return { onGet, onPut }
}
