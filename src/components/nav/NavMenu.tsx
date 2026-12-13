'use client'

import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

interface NavMenuProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  label: string
  icon: LucideIcon
  /** 右上角角标，0 或未传则不显示。 */
  badge?: number
  children: ReactNode
}

/**
 * 顶栏图标按钮 + 锚定浮层。
 *
 * 行为约定（对齐常见桌面端设计系统）：
 * - 同一时刻只允许一个浮层展开，由父级用 open/onOpenChange 统一调度；
 * - 点击外部、按 Esc 关闭，关闭后焦点回到触发按钮；
 * - 打开时自动聚焦浮层内第一个可交互元素，键盘用户不用先 Tab 一圈。
 */
export function NavMenu({ open, onOpenChange, label, icon: Icon, badge = 0, children }: NavMenuProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const panelId = useId()

  useEffect(() => {
    if (!open) return

    panelRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus()

    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) onOpenChange(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // 内层控件（如 UID 输入框）已处理过 Esc：先取消编辑，不关浮层。
      const target = event.target
      if (event.defaultPrevented) return
      if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable="true"]')) return
      event.stopPropagation()
      onOpenChange(false)
      buttonRef.current?.focus()
    }

    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onOpenChange])

  return (
    <div className="nav-menu" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className="nav-icon-btn"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => onOpenChange(!open)}
      >
        <Icon className="w-5 h-5" aria-hidden />
        {badge > 0 && <span className="nav-badge">{badge > 99 ? '99+' : badge}</span>}
      </button>

      {open && (
        <div ref={panelRef} id={panelId} role="dialog" aria-label={label} className="nav-popover">
          {children}
        </div>
      )}
    </div>
  )
}
