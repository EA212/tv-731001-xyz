/**
 * 本地 API 桥接入口（catch-all）。
 *
 * 纯本地 Next.js 不加载 cloud-functions，这个路由补上那一层「分发胶水」：
 * 把 `/api/*` 交给 dispatch，复用线上同一份 handler / 核心逻辑。
 * 线上仍走 EdgeOne 云函数，本文件不影响线上行为。
 *
 * 单个文件只做三件事：声明 Node 运行时、透传请求、兜底异常。
 */

import type { NextRequest } from 'next/server'
import { dispatch } from '@/lib/api-bridge/dispatch'

// 云函数依赖 openai SDK 与 Blob SDK，按 Node 运行时执行更贴近线上环境。
export const runtime = 'nodejs'

interface RouteContext {
  params: Promise<{ path?: string[] }>
}

async function handle(request: NextRequest, context: RouteContext): Promise<Response> {
  try {
    const { path = [] } = await context.params
    return await dispatch(request, path)
  } catch {
    return new Response(
      JSON.stringify({ error: '接口暂时不可用，请稍后重试' }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
      }
    )
  }
}

export const GET = handle
export const POST = handle
export const PUT = handle
// /api/records 的「删除我的云端数据」用 DELETE；缺这一行 Next 会在进 dispatch 前就回 405。
export const DELETE = handle
