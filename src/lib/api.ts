/**
 * 脚本按需加载：同一个 src 全局只插入一次。
 *
 * 网络请求已全部收敛到 lib/cache/http.ts（全站唯一 fetch 出口），这里不再提供请求封装——
 * 留一个 fetchJson 就等于留一条绕过缓存层的合法通道。
 */

const scripts = new Map<string, Promise<void>>()

/** 同一个 src 全局只插入一次 <script>，并返回可复用的 Promise。 */
export function loadScript(src: string): Promise<void> {
  const cached = scripts.get(src)
  if (cached) return cached

  const promise = new Promise<void>((resolve, reject) => {
    const el = document.createElement('script')
    el.src = src
    el.async = true
    el.crossOrigin = 'anonymous'
    el.referrerPolicy = 'no-referrer'
    el.onload = () => resolve()
    el.onerror = () => {
      scripts.delete(src)
      reject(new Error(`脚本加载失败: ${src}`))
    }
    document.body.appendChild(el)
  })
  scripts.set(src, promise)
  return promise
}
