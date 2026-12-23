'use client'

import type { CSSProperties } from 'react'
import type { LucideIcon } from 'lucide-react'
import s from './library.module.css'

export interface DialItem {
  id: string
  label: string
  icon: LucideIcon
  kind: 'exit' | 'section'
}

interface Props {
  items: DialItem[]
  /** 连续位置：0 = 退出，1.. = 各版块；带小数时就是旋钮转到一半的状态。 */
  pos: number
  /** 相邻两项的横向间距（px）。 */
  step: number
  /** 点选某一项（含左右邻居）。 */
  onPick: (index: number) => void
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

/**
 * 旋钮式版块头：正中一项最清晰、在最前；左右两侧按圆筒角度旋转、缩小、虚化、变淡，
 * 像汽车旋钮挡位 / 收音机调频刻度。位置完全由 pos 决定，可停在任意小数（拖拽中）。
 */
export function RotaryDial({ items, pos, step, onPick }: Props) {
  return (
    <div className={s.dial} data-testid="library-dial" role="tablist" aria-label="片库版块">
      {items.map((item, i) => {
        const delta = i - pos
        const dist = Math.abs(delta)
        const d = clamp(delta, -2.4, 2.4)
        const ad = Math.abs(d)
        const scale = 1 - Math.min(ad, 1) * 0.13 - Math.max(0, Math.min(ad - 1, 1)) * 0.09
        const opacity = ad < 0.02 ? 1 : Math.max(0, 1 - Math.pow(ad, 0.82) * 0.62)
        const blur = Math.min(ad, 2.2) * 1.35
        // 指示条只在正中亮起，越靠近两侧越淡
        const on = clamp(1 - dist, 0, 1)
        const isActive = dist < 0.5
        const Icon = item.icon
        const style: CSSProperties = {
          transform: `translate3d(calc(-50% + ${(delta * step).toFixed(2)}px), -50%, 0) perspective(640px) translateZ(${(-ad * 26).toFixed(1)}px) rotateY(${(d * 38).toFixed(2)}deg) scale(${scale.toFixed(4)})`,
          opacity,
          filter: blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : undefined,
          zIndex: isActive ? 2 : 1,
          pointerEvents: ad > 1.8 ? 'none' : undefined
        }
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            className={s.dialItem}
            data-kind={item.kind}
            data-active={isActive || undefined}
            data-testid={`dial-${item.id}`}
            style={style}
            onClick={() => onPick(i)}
          >
            <Icon className={s.dialIcon} aria-hidden />
            <span className={s.dialLabel}>{item.label}</span>
            {item.kind === 'section' && (
              <span
                className={s.dialMark}
                style={{ opacity: on * on, transform: `translateX(-50%) scaleX(${(0.4 + on * 0.6).toFixed(3)})` }}
                aria-hidden
              />
            )}
          </button>
        )
      })}
    </div>
  )
}
