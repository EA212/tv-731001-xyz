import { NextResponse, type NextRequest } from 'next/server'
import { GATE_COOKIE, TTL, issueToken, verifyToken } from './lib/gate'
import { sanitizeNext } from './lib/deeplink'
import { UID_COOKIE, generateUid, isValidUid, parseUid } from './lib/uid'
import { SESSION_TTL_SECONDS, issueValue, readValue } from './lib/session'

const UNLOCK_PATH = '/api/unlock'
const IDENTITY_PATH = '/api/identity'

function writeUidCookie(response: NextResponse, request: NextRequest, value: string): NextResponse {
  response.cookies.set({
    name: UID_COOKIE,
    value,
    // 不能 HttpOnly：个人中心要展示、复制、编辑这串 UID。它只是标识，不是凭据。
    httpOnly: false,
    secure: request.nextUrl.protocol === 'https:',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  })
  return response
}

/**
 * 保证响应带上合法的 UID Cookie。
 * 有效期一年且每次访问重写——活跃用户的身份不依赖浏览器对脚本存储的保留策略。
 */
async function withIdentity(request: NextRequest, response: NextResponse): Promise<NextResponse> {
  const current = await readValue(request.cookies.get(UID_COOKIE)?.value)
  if (current && isValidUid(current)) return response
  return writeUidCookie(response, request, await issueValue(generateUid()))
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl

  // 解锁端点：密钥只在服务端，签发后以 HttpOnly cookie 下发，前端永远拿不到。
  if (pathname === UNLOCK_PATH) {
    if (request.method !== 'POST') {
      return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } })
    }
    // Fetch Metadata 由浏览器强制附加、脚本无法伪造；缺失时按旧浏览器放行。
    if (request.headers.get('sec-fetch-site') === 'cross-site') {
      return new NextResponse(null, { status: 403 })
    }

    const token = await issueToken()
    const res = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
    res.cookies.set({
      name: GATE_COOKIE,
      value: token,
      httpOnly: true,
      secure: request.nextUrl.protocol === 'https:',
      sameSite: 'lax',
      path: '/',
      maxAge: TTL,
    })
    return res
  }

  // 接管 UID：客户端算不出合法签名，必须由服务端重签后下发。
  if (pathname === IDENTITY_PATH) {
    if (request.method !== 'POST') {
      return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } })
    }
    if (request.headers.get('sec-fetch-site') === 'cross-site') {
      return new NextResponse(null, { status: 403 })
    }

    const body = await request.json().catch(() => null)
    const parsed = parseUid(typeof body?.uid === 'string' ? body.uid : '')
    if (!parsed.ok) {
      return NextResponse.json({ ok: false }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
    }

    const res = NextResponse.json(
      { ok: true, uid: parsed.uid },
      { headers: { 'Cache-Control': 'no-store' } }
    )
    return writeUidCookie(res, request, await issueValue(parsed.uid))
  }

  const ok = await verifyToken(request.cookies.get(GATE_COOKIE)?.value)
  const isGate = pathname === '/'

  if (isGate) {
    if (!ok) return withIdentity(request, NextResponse.next())
    // 已解锁：优先跳回分享链接里的原始目标，否则回默认首页。
    const dest = sanitizeNext(request.nextUrl.searchParams.get('next')) ?? '/jilaotv'
    return withIdentity(request, NextResponse.redirect(new URL(dest, request.url)))
  }

  if (ok) return withIdentity(request, NextResponse.next())

  // 未解锁：完整 pathname+search 装进 next，解锁后原样跳回，绝不丢参数。
  const url = request.nextUrl.clone()
  url.pathname = '/'
  url.search = ''
  url.searchParams.set('next', pathname + search)
  return withIdentity(request, NextResponse.redirect(url))
}

export const config = {
  matcher: [
    '/',
    '/api/unlock',
    '/api/identity',
    '/jilaotv',
    '/jilaotv/:path*',
    '/jltv',
    '/jltv/:path*'
  ],
}
