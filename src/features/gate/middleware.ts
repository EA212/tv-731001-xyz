/**
 * 门禁的 HTTP 适配层：把 policy 的决策翻译成响应，并维护 jt Cookie。
 * 这里只做传输层的事，规则本身在 policy.ts。
 */

import { NextResponse, type NextRequest } from 'next/server'
import { GATE_COOKIE, TTL, issueToken, verifyToken } from '../../lib/gate'
import { withIdentity } from '../../lib/identity-cookie'
import { GATE_ENABLED } from './config'
import { decideGate } from './policy'

/** 解锁端点。密钥只在服务端，签发后以 HttpOnly Cookie 下发，前端永远拿不到。 */
const UNLOCK_PATH = '/api/unlock'

async function issueUnlock(request: NextRequest): Promise<NextResponse> {
  const response = NextResponse.json(
    { ok: true },
    { headers: { 'Cache-Control': 'no-store' } }
  )
  response.cookies.set({
    name: GATE_COOKIE,
    value: await issueToken(),
    httpOnly: true,
    secure: request.nextUrl.protocol === 'https:',
    sameSite: 'lax',
    path: '/',
    maxAge: TTL,
  })
  return response
}

export async function handleGate(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl

  if (pathname === UNLOCK_PATH) {
    if (!GATE_ENABLED) return new NextResponse(null, { status: 404 })
    if (request.method !== 'POST') {
      return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } })
    }
    if (request.headers.get('sec-fetch-site') === 'cross-site') {
      return new NextResponse(null, { status: 403 })
    }
    return issueUnlock(request)
  }

  // 关闭锁屏时不必验签，省掉一次 HMAC。
  const unlocked = GATE_ENABLED && (await verifyToken(request.cookies.get(GATE_COOKIE)?.value))

  const decision = decideGate({
    enabled: GATE_ENABLED,
    pathname,
    search,
    unlocked,
    next: request.nextUrl.searchParams.get('next'),
  })

  if (decision.type === 'redirect') {
    return withIdentity(request, NextResponse.redirect(new URL(decision.to, request.url)))
  }

  return withIdentity(request, NextResponse.next())
}
