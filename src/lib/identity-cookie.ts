/**
 * 身份 Cookie 的服务端读写：只在 middleware 中引用。
 *
 * uid 是标识不是凭据，因此不设 HttpOnly——个人浮层要展示、复制、编辑它。
 * 有效期一年，每次请求重写，活跃用户不依赖浏览器对脚本存储的保留策略。
 */

import { NextResponse, type NextRequest } from 'next/server'
import { UID_COOKIE, generateUid, isValidUid, parseUid } from './uid'
import { SESSION_TTL_SECONDS, issueValue, readValue } from './session'

export const IDENTITY_PATH = '/api/identity'

function writeUidCookie(
  response: NextResponse,
  request: NextRequest,
  value: string
): NextResponse {
  response.cookies.set({
    name: UID_COOKIE,
    value,
    httpOnly: false,
    secure: request.nextUrl.protocol === 'https:',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  })
  return response
}

/** 保证响应带上合法的 UID Cookie；已有合法值则原样放行。 */
export async function withIdentity(
  request: NextRequest,
  response: NextResponse
): Promise<NextResponse> {
  const current = await readValue(request.cookies.get(UID_COOKIE)?.value)
  if (current && isValidUid(current)) return response
  return writeUidCookie(response, request, await issueValue(generateUid()))
}

/**
 * POST /api/identity：客户端要把本地 UID 换到这台设备时调用。
 * 签名只能由服务端生成，所以必须先验格式再重签下发。
 */
export async function claimIdentity(request: NextRequest): Promise<NextResponse> {
  if (request.method !== 'POST') {
    return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } })
  }
  // Fetch Metadata 由浏览器强制附加、脚本无法伪造；缺失时按旧浏览器放行。
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return new NextResponse(null, { status: 403 })
  }

  const body = await request.json().catch(() => null)
  const parsed = parseUid(typeof body?.uid === 'string' ? body.uid : '')
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const response = NextResponse.json(
    { ok: true, uid: parsed.uid },
    { headers: { 'Cache-Control': 'no-store' } }
  )
  return writeUidCookie(response, request, await issueValue(parsed.uid))
}
