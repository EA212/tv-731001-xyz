/**
 * JSONP 加载器（浏览器直连联想/补全接口的唯一出口，不触碰全局 fetch）。
 *
 * 为什么手写而不是引 jsonp 库：需要按引擎自定义回调参数名（百度 cb / 360 callback / 必应 cb）、
 * 800ms 超时、AbortSignal 取消、返回后立即移除 script 并 delete window 回调。
 * 工厂闭包持有递增序号，回调名 `__jlsug_N` 不落模块级变量池。
 */

export interface JsonpLoadOptions {
  /** 回调参数名（百度 cb / 360 callback / 必应 cb） */
  callbackParam: string
  /** 单引擎超时（毫秒），默认 800 */
  timeoutMs?: number
  signal?: AbortSignal
}

export interface JsonpLoader {
  load: <T = unknown>(url: string, options: JsonpLoadOptions) => Promise<T>
}

const DEFAULT_TIMEOUT_MS = 800

export function createJsonpLoader(): JsonpLoader {
  let seq = 0

  const load = <T,>(url: string, options: JsonpLoadOptions): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      if (typeof document === 'undefined' || typeof window === 'undefined') {
        reject(new Error('jsonp unavailable'))
        return
      }
      seq += 1
      const cbName = `__jlsug_${seq}`
      const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
      const script = document.createElement('script')
      const win = window as unknown as Record<string, unknown>
      let settled = false
      let timer = 0

      const cleanup = () => {
        window.clearTimeout(timer)
        options.signal?.removeEventListener('abort', onAbort)
        script.onload = null
        script.onerror = null
        if (script.parentNode) script.parentNode.removeChild(script)
        try {
          delete win[cbName]
        } catch {
          win[cbName] = undefined
        }
      }

      const settle = (ok: boolean, value?: T, error?: Error) => {
        if (settled) return
        settled = true
        cleanup()
        if (ok) resolve(value as T)
        else reject(error ?? new Error('jsonp failed'))
      }

      const onAbort = () => settle(false, undefined, new Error('jsonp aborted'))

      if (options.signal?.aborted) {
        settle(false, undefined, new Error('jsonp aborted'))
        return
      }

      timer = window.setTimeout(() => settle(false, undefined, new Error('jsonp timeout')), timeoutMs)
      options.signal?.addEventListener('abort', onAbort, { once: true })

      win[cbName] = (data: T) => settle(true, data)
      script.onerror = () => settle(false, undefined, new Error('jsonp error'))
      script.async = true
      const separator = url.includes('?') ? '&' : '?'
      script.src = `${url}${separator}${options.callbackParam}=${encodeURIComponent(cbName)}`
      document.head.appendChild(script)
    })

  return { load }
}
