/**
 * 统一分发器：把 `/api/<path>` 映射到具体 handler，并集中处理横切关注点。
 *
 * 设计要点：
 * 1. 门禁路径（unlock / identity）显式 404 —— 它们由 middleware 精确处理，
 *    这里主动拒绝，避免 catch-all 误接管导致鉴权被绕过。
 * 2. 方法白名单：不匹配返回 405 并带 Allow 头，语义与线上一致。
 * 3. 异常兜底：任何 handler 抛错都转成结构化 500，不把堆栈甩给前端。
 * 4. 环境差异只在注释说明，不在代码里写 if(local) 分支——handler 自带降级逻辑。
 */

import type { NextRequest } from 'next/server'
import { createContext } from './context'
import { nativeHandlers } from './handlers'
import * as legacy from './legacy-routes'
import type { CloudHandler, HttpMethod } from './types'

interface Route {
  handler: CloudHandler
  methods: readonly HttpMethod[]
}

const json = (data: unknown, status: number, headers?: HeadersInit): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers
    }
  })

/** 这些路径归 middleware 管，catch-all 一律不碰。 */
const MIDDLEWARE_PATHS = new Set(['unlock', 'identity'])

/** 路由表：路径段 → handler + 允许的方法。 */
const ROUTES: Record<string, Route> = {
  search: { handler: ctx => legacy.search(ctx.request), methods: ['GET'] },
  detail: { handler: ctx => legacy.detail(ctx.request), methods: ['GET'] },
  check: { handler: ctx => legacy.check(ctx.request), methods: ['GET'] },
  'search-stream': { handler: nativeHandlers.searchStream, methods: ['GET'] },
  'film-detail': { handler: nativeHandlers.filmDetail, methods: ['GET'] },
  'film-similar': { handler: nativeHandlers.filmSimilar, methods: ['GET'] },
  history: {
    handler: ctx => (ctx.request.method === 'PUT' ? nativeHandlers.historyPut(ctx) : nativeHandlers.historyGet(ctx)),
    methods: ['GET', 'PUT']
  },
  library: { handler: nativeHandlers.library, methods: ['GET'] },
  'vod-lookup': { handler: nativeHandlers.vodLookup, methods: ['GET'] },
  probe: { handler: nativeHandlers.probe, methods: ['GET'] },
  // dev 测试跳板：默认关闭，仅当部署环境设置 AI_LAB_ENABLED=1 时开放（handler 内再做 404）
  'ai-lab': {
    handler: ctx => (ctx.request.method === 'POST' ? nativeHandlers.aiLabPost(ctx) : nativeHandlers.aiLabGet(ctx)),
    methods: ['GET', 'POST']
  },
  'ai-search': { handler: nativeHandlers.aiSearch, methods: ['POST'] },
  bench: { handler: nativeHandlers.bench, methods: ['POST'] },
  rankings: { handler: nativeHandlers.rankings, methods: ['GET'] },
  'clicks-summary': { handler: nativeHandlers.clicksSummary, methods: ['GET'] },
  'expo-brief': { handler: nativeHandlers.expoBrief, methods: ['GET'] },
  'expo-radar': { handler: nativeHandlers.expoRadar, methods: ['GET'] },
  'expo-tonight': { handler: nativeHandlers.expoTonight, methods: ['GET'] },
  'expo-ratings': { handler: nativeHandlers.expoRatings, methods: ['GET'] },
  'expo-ondemand': { handler: nativeHandlers.expoOnDemand, methods: ['GET'] },
  'expo-profile': { handler: nativeHandlers.expoProfile, methods: ['GET'] },
  'expo-collection': { handler: nativeHandlers.expoCollection, methods: ['GET'] },
  'expo-gems': { handler: nativeHandlers.expoGems, methods: ['GET'] },
  records: {
    handler: ctx => {
      const { method } = ctx.request
      if (method === 'PUT') return nativeHandlers.recordsPut(ctx)
      if (method === 'DELETE') return nativeHandlers.recordsDelete(ctx)
      return nativeHandlers.recordsGet(ctx)
    },
    methods: ['GET', 'PUT', 'DELETE']
  }
}

/**
 * 分发一个 API 请求。
 * @param request 原始请求
 * @param segments catch-all 捕获的路径段，如 `['film-detail']`
 */
export async function dispatch(request: NextRequest, segments: string[]): Promise<Response> {
  const path = segments[0] ?? ''

  if (!path || segments.length > 1 || MIDDLEWARE_PATHS.has(path)) {
    return json({ error: 'Not found' }, 404)
  }

  const route = ROUTES[path]
  if (!route) return json({ error: 'Not found' }, 404)

  if (!route.methods.includes(request.method as HttpMethod)) {
    return json(
      { error: 'Method not allowed' },
      405,
      { Allow: route.methods.join(', ') }
    )
  }

  try {
    const response = await route.handler(createContext(request))
    return response instanceof Response
      ? response
      : json({ error: 'Invalid handler response' }, 500)
  } catch {
    return json({ error: '接口暂时不可用，请稍后重试' }, 500)
  }
}
