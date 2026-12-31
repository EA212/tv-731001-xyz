'use client'

/**
 * 浮层骨架（Layer 2）：手机从底部升起、桌面居中卡片；点遮罩 / 右上角 / Esc 关闭。
 * 带 data-detail-layer 标记：上层手势（片库旋钮、方向键）见到它就自动让路；
 * 带 data-swipe-ignore：浮层内横滑不触发片库旋钮换挡。
 */
import { useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'
import ui from './ui.module.css'

export function Sheet({
  open,
  label,
  onClose,
  children
}: {
  open: boolean
  /** 无障碍名称（通常是标题人名 / 片名） */
  label: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div
      className={ui.sheetScrim}
      role="presentation"
      data-detail-layer
      data-open="true"
      data-swipe-ignore
      onClick={onClose}
    >
      <div
        className={ui.sheet}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={e => e.stopPropagation()}
      >
        <button type="button" className={ui.sheetClose} aria-label="关闭" onClick={onClose}>
          <X className="w-4 h-4" aria-hidden />
        </button>
        {children}
      </div>
    </div>
  )
}
