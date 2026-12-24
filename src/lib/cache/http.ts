/**
 * 全站唯一 fetch 出口。
 *
 * 收口的意义不在「少写几行 fetch」，而在于超时、错误分类、取消语义只有一份定义：
 * 分散时每个调用点的失败口径都不一样，排障只能靠猜。
 *
 * 直通（bypass）请求——播放源、历史上报、门禁、身份——也必须走这里，
 * 只是不经过缓存读写。
 */

/** 默认超时：覆盖服务端 12 秒的检索窗口，又不至于让界面无限等待。 */
const DEFAULT_TIMEOUT = 20_000

export interface HttpInit extends Omit<RequestInit, 'signal'> {
  signal?: AbortSignal
  /** 毫秒；0 表示不设超时（流式响应必须自己管生命周期）。 */
  timeout?: number
}

/** 带上游状态码的错误：让 provider 能区分「没有这部片」与「上游挂了」。 */
export class HttpError extends Error {
  readonly status: number
  /** 限流响应（429）给出的等待秒数；没有该字段时 undefined。 */
  readonly retryAfterSeconds?: number

  constructor(status: number, message: string, retryAfterSeconds?: number) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.retryAfterSeconds = retryAfterSeconds
  }
}

/** 上游错误体统一带 error 字段，优先把它作为消息，避免把状态码甩给用户。 */
async function toHttpError(response: Response): Promise<HttpError> {
  const body = (await response.json().catch(() => null)) as
    | { error?: string; retryAfter?: unknown }
    | null
  const retryAfter =
    typeof body?.retryAfter === 'number' && Number.isFinite(body.retryAfter) && body.retryAfter > 0
      ? body.retryAfter
      : undefined
  return new HttpError(response.status, body?.error || `HTTP ${response.status}`, retryAfter)
}

/**
 * 发一个请求并返回原始响应（不做 ok 判定）。
 *
 * 调用方信号与超时信号合并成一个：调用方主动取消时上游立即中止，
 * 超时则由这里兜底，避免悬挂的请求把限流额度占住。
 */
async function send(url: string, init: HttpInit = {}): Promise<Response> {
  const { timeout = DEFAULT_TIMEOUT, signal, ...rest } = init

  const controller = new AbortController()
  const forward = () => controller.abort(signal?.reason)
  if (signal) {
    if (signal.aborted) forward()
    else signal.addEventListener('abort', forward, { once: true })
  }
  const timer =
    timeout > 0
      ? setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), timeout)
      : undefined

  try {
    return await fetch(url, { ...rest, signal: controller.signal })
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    signal?.removeEventListener('abort', forward)
  }
}

/**
 * 发一个请求并返回原始响应（非 2xx 抛 HttpError）。
 */
export async function request(url: string, init: HttpInit = {}): Promise<Response> {
  const response = await send(url, init)
  if (!response.ok) throw await toHttpError(response)
  return response
}

export async function getJson<T>(url: string, init?: HttpInit): Promise<T> {
  const response = await request(url, init)
  return (await response.json()) as T
}

export async function getText(url: string, init?: HttpInit): Promise<string> {
  const response = await request(url, init)
  return await response.text()
}

/* ---------------------------------------------------------------- 响应头驱动的缓存契约 */

/**
 * 响应头里声明的缓存元信息（与服务端 cloud-functions/_lib/http-cache.js 的 DAILY_READ 一一对应）。
 *
 * - ttl：客户端 fresh 时长（ms）= s-maxage（优先）或 max-age，扣掉 CDN 的 Age 之后剩下的部分；
 * - staleTtl：fresh 过期后仍可先回旧值的窗口（ms）= stale-while-revalidate；
 * - etag：数据版本；下次重新校验时回传为 If-None-Match。
 */
export interface HttpCacheMeta {
  ttl: number
  staleTtl: number
  etag: string
}

export interface PolicyJson<T> {
  /** 304 时为 null（沿用调用方持有的旧数据）。 */
  data: T | null
  /** true = 服务端确认「自上次 etag 以来没变」（304 Not Modified）。 */
  notModified: boolean
  meta: HttpCacheMeta
}

const parseSeconds = (text: string | null | undefined): number | null => {
  const value = Number.parseInt(String(text ?? ''), 10)
  return Number.isFinite(value) && value >= 0 ? value : null
}

/** 把响应的 Cache-Control / Age / ETag 换算成客户端缓存元信息。 */
function readHttpCacheMeta(response: Response): HttpCacheMeta {
  const directives = new Map(
    (response.headers.get('cache-control') ?? '')
      .split(',')
      .map(part => part.trim())
      .filter(Boolean)
      .map(part => {
        const [name, ...rest] = part.split('=')
        return [name.toLowerCase(), rest.join('=')] as const
      })
  )
  const sMaxAge = parseSeconds(directives.get('s-maxage'))
  const maxAge = parseSeconds(directives.get('max-age'))
  const swr = parseSeconds(directives.get('stale-while-revalidate')) ?? 0
  const age = parseSeconds(response.headers.get('age')) ?? 0
  // 客户端 fresh 与边缘共享同一张表（s-maxage）；响应来自 CDN 命中时 Age 已消耗掉一部分，要扣掉
  const freshSeconds = sMaxAge ?? maxAge ?? 0
  return {
    ttl: Math.max(0, (freshSeconds - age) * 1000),
    staleTtl: swr * 1000,
    etag: response.headers.get('etag') ?? ''
  }
}

/**
 * 带缓存契约的 JSON 取数：只给「读模型」类接口（影展各栏、片库）用。
 *
 * - 浏览器 HTTP 缓存退出（cache: 'no-store'）：客户端资源层（IDB）已经是缓存，双份缓存只会让「多久生效」不可控；
 * - 请求带上一次响应的 etag（If-None-Match）；服务端数据没变会回 304，这里翻成 notModified，调用方沿用旧数据并续期；
 * - 返回的 meta 由 resource.ts 写进条目：fresh / stale 窗口从这里来，不再由前端手写 TTL。
 */
export async function getJsonWithPolicy<T>(
  url: string,
  init: HttpInit & { etag?: string } = {}
): Promise<PolicyJson<T>> {
  const { etag, headers, ...rest } = init
  const merged = new Headers(headers)
  if (!merged.has('accept')) merged.set('accept', 'application/json')
  if (etag) merged.set('if-none-match', etag)

  const response = await send(url, { ...rest, cache: 'no-store', headers: merged })
  const meta = readHttpCacheMeta(response)
  if (response.status === 304) return { data: null, notModified: true, meta }
  if (!response.ok) throw await toHttpError(response)
  return { data: (await response.json()) as T, notModified: false, meta }
}
