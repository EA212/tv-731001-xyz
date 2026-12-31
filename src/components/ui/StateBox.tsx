'use client'

/** 状态块（Layer 2 骨架件）：标题 + 说明 + 可选重试按钮，空态 / 错态 / 加载失败共用。 */
import { RefreshCw } from 'lucide-react'
import ui from './ui.module.css'

export function StateBox({
  title,
  text,
  onRetry,
  retryLabel = '重试'
}: {
  title: string
  text?: string
  onRetry?: () => void
  retryLabel?: string
}) {
  return (
    <div className={ui.state} role="status">
      <p className={ui.stateTitle}>{title}</p>
      {text ? <p className={ui.stateText}>{text}</p> : null}
      {onRetry ? (
        <button type="button" className={ui.stateBtn} onClick={onRetry}>
          <RefreshCw className="w-3.5 h-3.5" aria-hidden />
          {retryLabel}
        </button>
      ) : null}
    </div>
  )
}
