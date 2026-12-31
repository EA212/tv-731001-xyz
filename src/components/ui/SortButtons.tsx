'use client'

/**
 * 排序按钮组（Layer 2 骨架）：若干枚图标按钮并排，当前排序项高亮并带出「顺序 / 倒序」双箭头；
 * 再点一次已激活的项，由场景决定切换升序 / 降序（组件只受控、不持有状态）。
 * 双箭头（SortArrows）与相似推荐排序选项的指示器是同一份实现。
 */
import type { ReactNode } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import ui from './ui.module.css'

export type SortDirection = 'asc' | 'desc'

/** 顺序 / 倒序双箭头：选中方向主题色，另一方向弱化；父项未激活时两枚都弱化。 */
export function SortArrows({ direction, active = false }: { direction: SortDirection; active?: boolean }) {
  return (
    <span className={ui.sortArrows} aria-hidden>
      <ArrowUp className={active && direction === 'asc' ? ui.arrowActive : ui.arrowIdle} />
      <ArrowDown className={active && direction === 'desc' ? ui.arrowActive : ui.arrowIdle} />
    </span>
  )
}

export interface SortChoice<T extends string> {
  value: T
  label: string
  icon: ReactNode
}

interface SortButtonsProps<T extends string> {
  value: T
  direction: SortDirection
  options: readonly SortChoice<T>[]
  /** 点当前项 → 切换升序 / 降序；点其它项 → 切到该项（默认方向由场景决定） */
  onPick: (value: T) => void
  /** 读屏器用的组名 */
  label?: string
}

export function SortButtons<T extends string>({
  value,
  direction,
  options,
  onPick,
  label = '排序方式'
}: SortButtonsProps<T>) {
  const dirText = direction === 'asc' ? '升序' : '降序'
  return (
    <div className={ui.sortGroup} role="group" aria-label={label}>
      {options.map(option => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            className={ui.sortBtn}
            aria-pressed={active}
            aria-label={active ? `${option.label}，当前${dirText}，再点切换` : option.label}
            title={active ? `${option.label}（${dirText}）· 再点切换` : option.label}
            onClick={() => onPick(option.value)}
          >
            <span className={ui.sortGlyph} aria-hidden>{option.icon}</span>
            {active ? <SortArrows direction={direction} active /> : null}
          </button>
        )
      })}
    </div>
  )
}
