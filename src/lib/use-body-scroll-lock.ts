import { useEffect } from 'react'

interface BodyStyleSnapshot {
  position: string
  top: string
  width: string
  overflow: string
}

let lockCount = 0
let savedScrollY = 0
let savedStyle: BodyStyleSnapshot | null = null

function acquireLock(): void {
  if (lockCount === 0) {
    const { body } = document
    savedScrollY = window.scrollY
    savedStyle = {
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
      overflow: body.style.overflow
    }
    body.style.position = 'fixed'
    body.style.top = `-${savedScrollY}px`
    body.style.width = '100%'
    body.style.overflow = 'hidden'
  }
  lockCount += 1
}

function releaseLock(): void {
  lockCount = Math.max(0, lockCount - 1)
  if (lockCount > 0 || !savedStyle) return
  const { body } = document
  body.style.position = savedStyle.position
  body.style.top = savedStyle.top
  body.style.width = savedStyle.width
  body.style.overflow = savedStyle.overflow
  savedStyle = null
  window.scrollTo({ top: savedScrollY, behavior: 'instant' as ScrollBehavior })
}

/**
 * 锁定页面滚动：固定 body 并保留当前滚动位置，释放时原样恢复。
 * 固定定位而非仅 overflow:hidden，可避免触屏浏览器把浮层内的滑动穿透到背后页面；
 * 引用计数保证多层浮层叠加（如详情页上再开大图）时只有最后一次释放才恢复页面。
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return
    acquireLock()
    return releaseLock
  }, [locked])
}
