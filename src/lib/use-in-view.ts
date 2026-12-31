'use client'

/**
 * 进入视口才取数的懒加载触发（只观察一次，进入即断开）：
 * 演员卡片用它决定何时按 person_id 去 TMDB 取照片 / 档案，首屏只取看得到的那几张。
 * rootMargin 给一屏左右的预取边距；不支持 IntersectionObserver 的环境直接视为可见（退回即时取数）。
 */
import { useEffect, useRef, useState, type RefObject } from 'react'

export function useInView<T extends Element>(rootMargin = '280px'): [RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null)
  const [inView, setInView] = useState(false)

  useEffect(() => {
    if (inView) return
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true)
      return
    }
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          setInView(true)
          observer.disconnect()
        }
      },
      { rootMargin }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [inView, rootMargin])

  return [ref, inView]
}
