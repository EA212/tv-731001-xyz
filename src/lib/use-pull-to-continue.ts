import { useEffect, useRef, type RefObject } from 'react'

const DRAG = 120  // 触屏续滑距离
const WHEEL = 480 // 滚轮累积距离
const IDLE = 480  // 滚轮停顿多久算新的一次手势
const FLICK = 1.1 // px/ms：快滑是滚动惯性，不算续拉手势
/** fromHintOnly 模式下，提示条四周额外认这么宽的触摸区（"摸到提示文字附近"就算摸到）。 */
const HINT_SLACK = 22
/** 这些区域里的滑动/点击交给控件自己，别被当成续拉。 */
const NO_PULL = '[data-pull-ignore],button,a,input,textarea,select,[role="button"]'

/**
 * 翻到头之后继续拉一下就触发，两头共用一套：
 * edge='end'   页面/容器滚到底，继续下滑（触屏手指上滑）
 * edge='start' 滚到顶，继续上拉（触屏手指下拉）
 * 传入 scrollRef 时按该容器判断，不传按整个页面。
 * 只认「起手时已经在头/尾」的手势：一路翻到底不会顺手触发，
 * 需要停下来再拉一下，意图更明确。进度写进 --pull，不触发 React 重渲染。
 *
 * 防误触四道闸：
 * 1. 起手点落在控件上（按钮/链接/输入框/标记了 data-pull-ignore 的区域）→ 不参与；
 * 2. 横向为主的滑动（卡片横滑、图片拖动）→ 不参与；
 * 3. 快滑（惯性滚动）→ 不参与，只认匀速慢拉；
 * 4. fromHintOnly=true 时：触屏必须起手在提示条（如「在此下拉回到首页」）附近、
 *    滚轮必须指针停在提示条上才认——片库与影展共用这一条，防止在内容区随便一拉就退出。
 */
export function usePullToContinue(
  onTrigger: () => void,
  enabled: boolean,
  hintRef: RefObject<HTMLElement | null>,
  scrollRef?: RefObject<HTMLElement | null>,
  edge: 'end' | 'start' = 'end',
  fromHintOnly = false
) {
  const handler = useRef(onTrigger)
  useEffect(() => { handler.current = onTrigger }, [onTrigger])

  useEffect(() => {
    if (!enabled) return
    const hint = hintRef.current
    const root = scrollRef?.current ?? null
    const start = edge === 'start'
    let startY = 0
    let startX = 0
    let startAt = 0
    let pulled = 0
    let locked = false
    let touchReady = false
    let wheelReady = false
    let lastWheel = 0
    let idle = 0
    let frame = 0

    const atEdge = start
      ? () => (root ? root.scrollTop : window.scrollY) <= 2
      : () => root
          ? root.scrollTop + root.clientHeight >= root.scrollHeight - 2
          : window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2

    // 事件必须落在自己的滚动容器里：上层详情浮层的滑动不能带着空间退出；
    // 起手落在控件或声明了 data-pull-ignore 的区域也不认，交还给控件自己处理。
    const inRoot = (e: Event) => {
      const target = e.target
      if (root && !(target instanceof Node && root.contains(target))) return false
      return !(target instanceof Element && target.closest(NO_PULL))
    }

    // 是否摸在提示条附近：提示条被滚出视口时一律不认；四周各放宽 HINT_SLACK 像素当作"附近"。
    const nearHint = (clientX: number, clientY: number, target: EventTarget | null) => {
      if (!hint) return false
      const rect = hint.getBoundingClientRect()
      if (rect.bottom <= 0 || rect.top >= window.innerHeight) return false
      const inside =
        clientX >= rect.left - HINT_SLACK &&
        clientX <= rect.right + HINT_SLACK &&
        clientY >= rect.top - HINT_SLACK &&
        clientY <= rect.bottom + HINT_SLACK
      return inside || (target instanceof Node && hint.contains(target))
    }

    const paint = (progress: number) => {
      if (!hint) return
      if (frame) cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = 0
        hint.style.setProperty('--pull', String(Math.min(1, Math.max(0, progress))))
        hint.classList.toggle('pulling', progress > 0)
      })
    }

    const reset = () => {
      pulled = 0
      paint(0)
    }

    const fire = () => {
      locked = true
      reset()
      handler.current()
    }

    const onTouchStart = (e: TouchEvent) => {
      locked = false
      const touch = e.touches[0]
      const onHint = !fromHintOnly || (touch ? nearHint(touch.clientX, touch.clientY, e.target) : false)
      touchReady = inRoot(e) && atEdge() && onHint
      startY = touch.clientY
      startX = touch.clientX
      startAt = performance.now()
      pulled = 0
      paint(0)
    }

    const onTouchMove = (e: TouchEvent) => {
      if (locked || !touchReady || e.touches.length > 1 || !inRoot(e)) return
      if (!atEdge()) return reset()
      const touch = e.touches[0]
      // 到尽头后手指继续往同一方向拉
      const dy = start ? touch.clientY - startY : startY - touch.clientY
      if (dy <= 0) return reset()
      // 横向位移更大：当作横滑/图片拖动，不认
      if (Math.abs(touch.clientX - startX) > dy) return reset()
      // 一抬手就滑出去几十像素的是惯性滚动，不认这次手势
      if (dy / Math.max(1, performance.now() - startAt) > FLICK) {
        touchReady = false
        return reset()
      }
      pulled = dy
      if (pulled >= DRAG) return fire()
      paint(pulled / DRAG)
    }

    const onTouchEnd = () => {
      locked = false
      touchReady = false
      reset()
    }

    const onWheel = (e: WheelEvent) => {
      if (locked || !inRoot(e)) return
      if (fromHintOnly && !nearHint(e.clientX, e.clientY, e.target)) return
      const delta = start ? -e.deltaY : e.deltaY
      const now = Date.now()
      if (!atEdge() || delta <= 0) {
        lastWheel = now
        wheelReady = false
        return reset()
      }
      // 停顿过再滚才算新的一次；连续滚到尽头不会顺势触发
      if (now - lastWheel > IDLE) wheelReady = true
      lastWheel = now
      if (!wheelReady) return
      pulled += delta
      if (pulled >= WHEEL) return fire()
      paint(pulled / WHEEL)
      clearTimeout(idle)
      idle = window.setTimeout(reset, IDLE)
    }

    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchmove', onTouchMove, { passive: true })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    window.addEventListener('touchcancel', onTouchEnd, { passive: true })
    window.addEventListener('wheel', onWheel, { passive: true })

    return () => {
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchEnd)
      window.removeEventListener('wheel', onWheel)
      clearTimeout(idle)
      if (frame) cancelAnimationFrame(frame)
      hint?.style.removeProperty('--pull')
      hint?.classList.remove('pulling')
    }
  }, [enabled, hintRef, scrollRef, edge, fromHintOnly])
}
