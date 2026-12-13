'use client'

import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { matchesPattern, GESTURE_PATTERN } from './pattern'

const SIZE = 300
const HIT_RADIUS = 34
const RESET_DELAY = 600

const DOTS = Array.from({ length: 9 }, (_, index) => ({
  x: 60 + (index % 3) * 90,
  y: 60 + Math.floor(index / 3) * 90,
}))

/**
 * 手势解锁屏幕。
 * 只负责"画线、判定、回调"，不发请求、不跳转，换掉它不影响门禁其余部分。
 */
export function GestureScreen({ onUnlock }: { onUnlock: () => void }) {
  const svgRef = useRef<SVGSVGElement>(null)
  const pathRef = useRef<number[]>([])
  const drawing = useRef(false)
  const resetTimer = useRef<number | null>(null)
  const [path, setPath] = useState<number[]>([])
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => () => {
    if (resetTimer.current !== null) window.clearTimeout(resetTimer.current)
  }, [])

  const track = (clientX: number, clientY: number) => {
    const svg = svgRef.current
    if (!drawing.current || !svg) return

    const box = svg.getBoundingClientRect()
    const point = {
      x: ((clientX - box.left) * SIZE) / box.width,
      y: ((clientY - box.top) * SIZE) / box.height,
    }
    setCursor(point)

    let nearest = HIT_RADIUS
    let hit = -1
    DOTS.forEach((dot, index) => {
      const distance = Math.hypot(dot.x - point.x, dot.y - point.y)
      if (distance < nearest && !pathRef.current.includes(index)) {
        nearest = distance
        hit = index
      }
    })
    if (hit >= 0) {
      pathRef.current = [...pathRef.current, hit]
      setPath(pathRef.current)
    }
  }

  const start = (event: ReactPointerEvent<SVGSVGElement>) => {
    // 捕获指针：手指划出画面仍能继续连线，松手时才判定。
    event.currentTarget.setPointerCapture(event.pointerId)
    if (resetTimer.current !== null) window.clearTimeout(resetTimer.current)
    drawing.current = true
    pathRef.current = []
    setPath([])
    setFailed(false)
    track(event.clientX, event.clientY)
  }

  const finish = () => {
    if (!drawing.current) return
    drawing.current = false
    setCursor(null)

    if (matchesPattern(pathRef.current)) {
      onUnlock()
      return
    }

    setFailed(true)
    resetTimer.current = window.setTimeout(() => {
      pathRef.current = []
      setPath([])
      setFailed(false)
    }, RESET_DELAY)
  }

  return (
    <>
      <svg
        ref={svgRef}
        viewBox="0 0 300 300"
        role="img"
        aria-label="手势解锁，按虚线依次连接圆点"
        className="w-[270px] h-[270px] touch-none select-none"
        style={{ touchAction: 'none' }}
        onPointerDown={start}
        onPointerMove={event => track(event.clientX, event.clientY)}
        onPointerUp={finish}
        onPointerCancel={finish}
      >
        <polyline
          points={GESTURE_PATTERN.map(i => `${DOTS[i].x},${DOTS[i].y}`).join(' ')}
          fill="none"
          stroke="rgba(255,255,255,0.18)"
          strokeWidth={2}
          strokeDasharray="1 11"
          strokeLinecap="round"
        />
        {path.length > 0 && (
          <polyline
            points={[
              ...path.map(i => `${DOTS[i].x},${DOTS[i].y}`),
              cursor ? `${cursor.x},${cursor.y}` : '',
            ].join(' ')}
            fill="none"
            stroke={failed ? '#ef4444' : 'rgba(255,255,255,0.9)'}
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {DOTS.map((dot, index) => {
          const active = path.includes(index)
          const color = failed ? '#ef4444' : active ? '#ffffff' : '#52525b'
          return (
            <circle
              key={index}
              cx={dot.x}
              cy={dot.y}
              r={active ? 11 : 8}
              fill={active || failed ? color : '#09090b'}
              stroke={color}
              strokeWidth={2}
            />
          )
        })}
      </svg>

      <p className={`mt-8 text-sm ${failed ? 'text-red-400' : 'text-neutral-500'}`}>
        {failed ? '没画对，再来一次' : '按虚线画一遍'}
      </p>
    </>
  )
}
