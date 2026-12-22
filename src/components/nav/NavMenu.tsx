'use client'

import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { PopoverMenu } from '../ui/PopoverMenu'

interface NavMenuProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  label: string
  icon: LucideIcon
  children: ReactNode
}

/**
 * 顶栏图标按钮 + 锚定浮层：交互与聚焦行为全部来自通用骨架 PopoverMenu，
 * 这里只固定顶栏的按钮规格（圆形 nav-icon-btn）。
 */
export function NavMenu(props: NavMenuProps) {
  return <PopoverMenu {...props} triggerClassName="nav-icon-btn" />
}
