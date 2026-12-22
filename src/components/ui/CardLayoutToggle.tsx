'use client'

import { LayoutGrid, LayoutList } from 'lucide-react'
import type { CardLayout } from '../../lib/card-layout'

interface Props {
  layout: CardLayout
  onToggle: () => void
  className?: string
}

/**
 * 卡片布局切换：纯受控图标按钮，不读 store，由各场景把自身布局传进来。
 * 样式复用全局 .nav-btn（与榜单左右箭头同款）；网格态显示列表图标，横屏态显示网格图标。
 */
export function CardLayoutToggle({ layout, onToggle, className }: Props) {
  const landscape = layout === 'list'
  const label = landscape ? '切换为竖版网格' : '切换为横屏布局'

  return (
    <button
      type="button"
      className={['nav-btn', className].filter(Boolean).join(' ')}
      aria-pressed={landscape}
      aria-label={label}
      title={label}
      onClick={onToggle}
    >
      {landscape
        ? <LayoutGrid className="w-4 h-4" aria-hidden />
        : <LayoutList className="w-4 h-4" aria-hidden />}
    </button>
  )
}
