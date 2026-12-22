'use client'

import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

interface NavMenuProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  label: string
  icon: LucideIcon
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
export function NavMenu({ open, onOpenChange, label, icon: Icon, children }: NavMenuProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const onOpenChangeRef = useRef(onOpenChange)
  const panelId = useId()

  // 回调放进 ref：父级重渲染（如切换偏好）不会重新执行下面的打开副作用，避免焦点被拉回顶部。
  useEffect(() => {
    onOpenChangeRef.current = onOpenChange
  }, [onOpenChange])

  useEffect(() => {
    if (!open) return

    panelRef.current
      ?.querySelector<HTMLElement>('[data-autofocus]')
      ?.focus({ preventScroll: true })

    // 关闭只认「点外面」：用 click 而不是 pointerdown。
    // 手指从浮层边缘起滑时先落 pointerdown，滚动本来不该关面板，浏览器也不会为滚动补发 click。
    const onClick = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) onOpenChangeRef.current(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // 内层控件（如 UID 输入框）已处理过 Esc：先取消编辑，不关浮层。
      const target = event.target
      if (event.defaultPrevented) return
      if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable="true"]')) return
      event.stopPropagation()
      onOpenChangeRef.current(false)
      buttonRef.current?.focus()
    }

    document.addEventListener('click', onClick, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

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
      </button>

      {open && (
        <div ref={panelRef} id={panelId} role="dialog" aria-label={label} className="nav-popover">
          {children}
        </div>
      )}
    </div>
  )
}
