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
 * 发一个请求并返回原始响应（非 2xx 抛 HttpError）。
 *
 * 调用方信号与超时信号合并成一个：调用方主动取消时上游立即中止，
 * 超时则由这里兜底，避免悬挂的请求把限流额度占住。
 */
export async function request(url: string, init: HttpInit = {}): Promise<Response> {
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
    const response = await fetch(url, { ...rest, signal: controller.signal })
    if (!response.ok) throw await toHttpError(response)
    return response
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    signal?.removeEventListener('abort', forward)
  }
}

export async function getJson<T>(url: string, init?: HttpInit): Promise<T> {
  const response = await request(url, init)
  return (await response.json()) as T
}

export async function getText(url: string, init?: HttpInit): Promise<string> {
  const response = await request(url, init)
  return await response.text()
}
