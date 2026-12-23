'use client'

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'

/**
 * 切换布局时把被点击的区域钉在视口原位。
 *
 * 用法：点击切换前调 `capture()` 记下锚点元素相对视口的 top，
 * 布局变更引起的重渲染提交后（绘制前）用反向滚动把差值补回来——
 * 卡片占位变高变矮都不会让这一行上下跳。
 * 注意 html 设了 scroll-behavior: smooth，这里必须用 instant，否则会看到滚动动画。
 *
 * 如果切换时页面已经在最底部，高度变矮会让浏览器把 scrollY 往回夹、光靠滚动补不回来；
 * 这时在页尾临时垫一段留白（spacer），刚好垫出能滚到目标位置的净高，这一行依然纹丝不动。
 * 下次再切换、内容高度回来时，留白会自动收掉，不会留下多余空白。
 */
export function useScrollAnchor<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const pendingRef = useRef<{ top: number } | null>(null)
  const spacerRef = useRef<HTMLDivElement | null>(null)

  const capture = useCallback(() => {
    const el = ref.current
    if (!el) return
    pendingRef.current = { top: el.getBoundingClientRect().top }
  }, [])

  useLayoutEffect(() => {
    const pending = pendingRef.current
    if (!pending) return
    pendingRef.current = null
    const el = ref.current
    if (!el) return

    const root = document.documentElement
    const delta = el.getBoundingClientRect().top - pending.top
    let spacer = spacerRef.current

    if (Math.abs(delta) >= 0.5) {
      const target = Math.max(0, window.scrollY + delta)
      const max = Math.max(0, root.scrollHeight - window.innerHeight)
      if (target > max + 0.5) {
        if (!spacer || !spacer.isConnected) {
          spacer = document.createElement('div')
          spacer.setAttribute('aria-hidden', 'true')
          spacer.style.cssText = 'height:0;pointer-events:none'
          document.body.appendChild(spacer)
          spacerRef.current = spacer
        }
        // 按内容净高算需要的留白，重复触发也不会叠加
        const current = parseFloat(spacer.style.height) || 0
        const contentHeight = root.scrollHeight - current
        const needed = target + window.innerHeight - contentHeight
        if (needed > current + 0.5) {
          spacer.style.height = `${Math.min(480, Math.ceil(needed))}px`
        }
      }
      window.scrollTo({ top: target, behavior: 'instant' as ScrollBehavior })
      return
    }

    // 没产生位移：内容高度若涨回来了，把之前垫的留白收掉
    if (spacer && spacer.isConnected) {
      const current = parseFloat(spacer.style.height) || 0
      const contentHeight = root.scrollHeight - current
      const keep = Math.max(0, window.scrollY + window.innerHeight - contentHeight)
      if (keep <= 0.5) {
        spacer.remove()
        spacerRef.current = null
      } else if (keep < current - 0.5) {
        spacer.style.height = `${Math.ceil(keep)}px`
      }
    }
  })

  // 组件卸载（如首页切到搜索结果）时清掉临时留白
  useEffect(() => () => {
    spacerRef.current?.remove()
    spacerRef.current = null
  }, [])

  return { ref, capture }
}
