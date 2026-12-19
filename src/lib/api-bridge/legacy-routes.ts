/**
 * 轻量路由：对应线上 [[default]].js 的 Express 路由（search / detail / check / hot）。
 *
 * 为什么不用 Express app 本身？那个文件顶层有启动日志副作用，且 Express 的
 * Node req/res 模型需要 mock 才能塞进 Web 运行时，脆弱且易漂移。这里改为复用
 * 它赖以工作的同一份核心 `_lib/search-core.js`（SITES / searchAll），用原生
 * fetch 重写薄薄一层 HTTP 适配——逻辑来源与线上完全一致，只是换了入口外壳。
 *
 * 统一约定：所有分支都返回标准 Web Response，错误走结构化 JSON，不抛给前端。
 */

import { SITES, searchAll } from '../../../cloud-functions/_lib/search-core.js'

interface Site {
  key: string
  name: string
  api: string
  active: boolean
}

interface SearchItem {
  vod_name: string
  vod_pic: string
  vod_id: string
  site_key: string
  site_name: string
  latency: number
  vod_year?: string
  vod_score?: string
  vod_class?: string
  vod_actor?: string
  vod_director?: string
  vod_area?: string
  vod_lang?: string
  vod_content?: string
  vod_remarks?: string
}

const sites = SITES as Site[]

/** searchAll 是 JS 模块，TS 推断的 options 类型不完整，在此补齐 calling contract。 */
interface SearchOptions {
  deadline?: number
  onBatch?: (batch: { site: string; items: SearchItem[] }) => void
  signal?: AbortSignal
}
const searchAllTyped = searchAll as (
  wd: string,
  options?: SearchOptions
) => Promise<unknown>

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

/** GET /api/search?wd= —— 一次性检索，流式端点的降级目标。 */
export async function search(request: Request): Promise<Response> {
  const wd = (new URL(request.url).searchParams.get('wd') ?? '').trim().slice(0, 80)
  if (!wd) return json({ list: [] })

  const list: SearchItem[] = []
  await searchAllTyped(wd, {
    deadline: 12_000,
    onBatch: ({ items }) => list.push(...items)
  })
  return json({ list })
}

/** GET /api/detail?site_key=&id= —— 转发采集站详情。 */
export async function detail(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  const siteKey = params.get('site_key') ?? ''
  const id = params.get('id') ?? ''
  const site = sites.find(s => s.key === siteKey)
  if (!site) return json({ error: 'Site not found' }, 404)

  try {
    const res = await fetch(`${site.api}?ac=detail&ids=${encodeURIComponent(id)}&out=json`, {
      signal: AbortSignal.timeout(6000)
    })
    if (!res.ok) throw new Error(`upstream ${res.status}`)
    return json(await res.json())
  } catch {
    return json({ error: 'Source Error' }, 500)
  }
}

/** GET /api/check?key= —— 站点测速，失败回 9999 的固定哨兵值。 */
export async function check(request: Request): Promise<Response> {
  const key = (new URL(request.url).searchParams.get('key') ?? '').trim()
  const site = sites.find(s => s.key === key)
  if (!site) return json({ latency: 9999 })

  const started = Date.now()
  try {
    await fetch(`${site.api}?ac=list&pg=1`, { signal: AbortSignal.timeout(3000) })
    return json({ latency: Date.now() - started })
  } catch {
    return json({ latency: 9999 })
  }
}

/** GET /api/hot —— 热门片单，按站点顺序取第一个非空结果。 */
export async function hot(): Promise<Response> {
  const preferred = ['ffzy', 'bfzy', 'lzi', 'dbzy']
  const candidates = sites.filter(s => preferred.includes(s.key))

  for (const site of candidates) {
    try {
      const res = await fetch(`${site.api}?ac=list&pg=1&h=24&out=json`, {
        signal: AbortSignal.timeout(3000)
      })
      if (!res.ok) continue
      const body = (await res.json()) as { list?: unknown[]; data?: unknown[] }
      const list = body.list ?? body.data
      if (Array.isArray(list) && list.length > 0) return json({ list: list.slice(0, 12) })
    } catch {
      // 换下一个站点
    }
  }
  return json({ list: [] })
}
