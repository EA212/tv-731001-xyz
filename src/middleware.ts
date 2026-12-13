/**
 * middleware 只做路由分发：身份相关交给 identity，其余交给门禁。
 * 具体规则在各自模块里，这里不出现业务判断。
 */

import type { NextRequest } from 'next/server'
import { IDENTITY_PATH, claimIdentity } from './lib/identity-cookie'
import { handleGate } from './features/gate/middleware'

export async function middleware(request: NextRequest) {
  if (request.nextUrl.pathname === IDENTITY_PATH) return claimIdentity(request)
  return handleGate(request)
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
