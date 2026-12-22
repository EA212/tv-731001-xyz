'use client'

import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

interface PopoverMenuProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  label: string
  icon: LucideIcon
  children: ReactNode
  /** 外层定位容器附加类名（场景层用来做布局，如推到行尾） */
  rootClassName?: string
  triggerClassName?: string
  panelClassName?: string
}

/**
 * 图标按钮 + 锚定浮层（通用骨架）：顶栏设置/我的、详情页播放设置共用。
 *
 * 行为约定（对齐常见桌面端设计系统）：
 * - 同一时刻只允许一个浮层展开，由父级用 open/onOpenChange 统一调度；
 * - 点击外部、按 Esc 关闭，Esc 关闭后焦点回到触发按钮；
 * - 打开时自动聚焦浮层内第一个可交互元素，键盘用户不用先 Tab 一圈。
 */
export function PopoverMenu({
  open,
  onOpenChange,
  label,
  icon: Icon,
  children,
  rootClassName,
  triggerClassName = 'nav-icon-btn',
  panelClassName = 'popover-panel'
}: PopoverMenuProps) {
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
      // 文本输入（如 UID 输入框）自己处理 Esc 取消编辑；勾选/单选不拦截，照常关闭浮层。
      if (
        target instanceof HTMLElement &&
        target.closest(
          'input:not([type="checkbox"]):not([type="radio"]), textarea, [contenteditable="true"]'
        )
      ) {
        return
      }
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
    <div className={`popover-menu${rootClassName ? ` ${rootClassName}` : ''}`} ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className={triggerClassName}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => onOpenChange(!open)}
      >
        <Icon className="w-5 h-5" aria-hidden />
      </button>

      {open && (
        <div ref={panelRef} id={panelId} role="dialog" aria-label={label} className={panelClassName}>
          {children}
        </div>
      )}
    </div>
  )
}
