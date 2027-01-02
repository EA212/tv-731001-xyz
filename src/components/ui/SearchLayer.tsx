'use client'

/**
 * 搜索层外壳（Layer 2 骨架）：全屏虚化遮罩 + 吸顶玻璃栏 + 红圆按钮三态 + 胶囊输入框 + 最近搜索。
 * 红圆按钮三态（与首页搜索一致）：输入为空 → 打叉退出；输入与当前结果一致 → 打叉清空关键词；输入了新内容 → 放大镜提交。
 * 只负责搜索体验外壳；结果头（head）与结果主体（children）由场景层传入——
 * 影片全局搜索（search/SearchOverlay）与机佬演员搜索（actors/ActorSearchLayer）共用这一份。
 */
import { useEffect, useRef, useState, type ReactNode, type UIEvent } from 'react'
import { Search, X } from 'lucide-react'
import ui from './ui.module.css'
import s from './SearchLayer.module.css'

export interface SearchLayerHistory {
  terms: string[]
  onSelect: (term: string) => void
  onClear: () => void
}

interface Props {
  open: boolean
  /** 已提交的关键词（URL 的 q / aq）；为空时展示最近搜索 */
  query: string
  /** 输入框草稿词（受控） */
  keyword: string
  onKeywordChange: (value: string) => void
  onSubmit: (keyword: string) => void
  /** 清空关键词但留在搜索层 */
  onClear: () => void
  onClose: () => void
  ariaLabel?: string
  placeholder?: string
  /** 最近搜索（空关键词时展示） */
  history?: SearchLayerHistory
  /** 无历史时的空态提示 */
  emptyHint?: string
  /** 结果区头部（标题 / 计时 / 布局切换等，由场景层给；仅提交过关键词时渲染） */
  head?: ReactNode
  /** 结果区主体（仅提交过关键词时渲染） */
  children?: ReactNode
}

export function SearchLayer({
  open,
  query,
  keyword,
  onKeywordChange,
  onSubmit,
  onClear,
  onClose,
  ariaLabel = '搜索',
  placeholder = '请输入你要查询的内容',
  history,
  emptyHint = '输入关键词开始搜索',
  head,
  children
}: Props) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // 与首页顶栏一致：滚动超过阈值才加玻璃底，初始透明
  const [scrolled, setScrolled] = useState(false)

  // 打开 / 提交 / 清空或外部改词（URL 的 query 变化）时回到顶部、恢复透明栏并聚焦输入框
  useEffect(() => {
    if (!open) {
      setScrolled(false)
      return
    }
    setScrolled(false)
    overlayRef.current?.scrollTo(0, 0)
    inputRef.current?.focus()
  }, [open, query])

  const onOverlayScroll = (event: UIEvent<HTMLDivElement>) => {
    const next = event.currentTarget.scrollTop > 50
    if (next !== scrolled) setScrolled(next)
  }

  // Esc 关闭本层；上层详情层 / 放大层等其它可见浮层盖在上面时不越过它
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (document.querySelector('[data-detail-layer][data-open="true"]')) return
      const self = overlayRef.current
      const above = Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"]')).some(
        dialog => dialog !== self && getComputedStyle(dialog).visibility !== 'hidden'
      )
      if (above) return
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  const trimmedKeyword = keyword.trim()
  const mode: 'close' | 'clear' | 'search' =
    !trimmedKeyword ? 'close' : query && trimmedKeyword === query.trim() ? 'clear' : 'search'
  const actionLabel = mode === 'close' ? '关闭搜索' : mode === 'clear' ? '清除搜索' : '搜索'

  const submit = () => {
    const kw = keyword.trim()
    if (kw) onSubmit(kw)
  }

  const onAction = () => {
    if (mode === 'close') onClose()
    else if (mode === 'clear') {
      onKeywordChange('')
      onClear()
    } else submit()
  }

  const terms = history?.terms ?? []

  return (
    <div
      ref={overlayRef}
      className={s.overlay}
      data-search-layer
      data-open={open}
      aria-hidden={!open}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onScroll={onOverlayScroll}
    >
      <div className={`${s.sticky}${scrolled ? ' glass-bar' : ''}`}>
        <div className={s.bar}>
          <button
            type="button"
            className={ui.searchBtn}
            aria-label={actionLabel}
            title={actionLabel}
            data-mode={mode}
            onClick={onAction}
          >
            {mode === 'search' ? <Search aria-hidden /> : <X aria-hidden />}
          </button>
          <input
            ref={inputRef}
            type="search"
            value={keyword}
            onChange={event => onKeywordChange(event.target.value)}
            onKeyDown={event => {
              // 中文输入法选词时的回车不算提交，否则会拿半截拼音去搜。
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              submit()
            }}
            className={`${ui.searchField} ${s.fieldInBar}`}
            placeholder={placeholder}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
        </div>
      </div>

      <div className={s.body}>
        {query ? (
          <>
            {head}
            {children}
          </>
        ) : (
          <div className={s.recent}>
            <div className={s.recentHead}>
              <span>最近搜索</span>
              {terms.length > 0 && history ? (
                <button type="button" className={s.clear} onClick={history.onClear}>清空</button>
              ) : null}
            </div>
            {terms.length > 0 && history ? (
              <div className={s.chips}>
                {terms.map(term => (
                  <button
                    key={term}
                    type="button"
                    className={s.chip}
                    onClick={() => history.onSelect(term)}
                  >
                    {term}
                  </button>
                ))}
              </div>
            ) : (
              <p className="empty-hint">{emptyHint}</p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
