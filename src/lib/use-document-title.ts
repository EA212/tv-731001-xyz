import { useEffect } from 'react'

/**
 * 把标题同步到浏览器标签页。
 *
 * 只做 DOM 写入：不发请求、不改 URL、不进业务状态。
 * Next 的 metadata 会在水合提交时把静态 <title> 回写回来，所以挂一个观察器兜底：
 * 只要 <head> 里的标题被别的来源改动，就重新写回当前内容标题；卸载时自动断开。
 */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    const apply = () => {
      if (document.title !== title) document.title = title
    }
    apply()
    const observer = new MutationObserver(apply)
    observer.observe(document.head, { subtree: true, childList: true, characterData: true })
    return () => observer.disconnect()
  }, [title])
}
