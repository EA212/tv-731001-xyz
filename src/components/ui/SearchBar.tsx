'use client'

/**
 * 搜索条（Layer 2 骨架）：与首页搜索同款——红色圆形放大镜按钮 + 52px 胶囊输入框（:active scale(0.92) 按压动效）。
 * 首页搜索入口、筛选栏放大镜都复用它 / 同款的 SearchButton；只改用途不改视觉。
 */
import { useRef, type InputHTMLAttributes, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import ui from './ui.module.css'

/** 红色圆形放大镜按钮（Layer 2）：md = 搜索条 / 搜索层 52px；sm = 筛选栏里布局切换左侧的 34px 小号。 */
export function SearchButton({
  onClick,
  size = 'md',
  label = '搜索',
  children
}: {
  onClick?: () => void
  size?: 'md' | 'sm'
  label?: string
  children?: ReactNode
}) {
  return (
    <button
      type="button"
      className={size === 'sm' ? `${ui.searchBtn} ${ui.searchBtnSm}` : ui.searchBtn}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children ?? <Search aria-hidden />}
    </button>
  )
}

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> {
  value: string
  onChange?: (value: string) => void
  onSearchClick?: () => void
}

export function SearchBar({ value, onChange, onSearchClick, ...rest }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <div className={ui.searchBar}>
      <SearchButton onClick={() => (onSearchClick ? onSearchClick() : inputRef.current?.focus())} />
      <div className={ui.searchFieldWrap}>
        <input
          ref={inputRef}
          type="search"
          className={ui.searchField}
          value={value}
          onChange={event => onChange?.(event.target.value)}
          {...rest}
        />
      </div>
    </div>
  )
}
