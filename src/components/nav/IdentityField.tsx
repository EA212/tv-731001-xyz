'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { adoptUid, formatUid } from '../../lib/identity'

interface IdentityFieldProps {
  uid: string
}

type Feedback = 'idle' | 'copied' | 'saved' | 'invalid' | 'network'

const FEEDBACK_TTL = 1600

/**
 * 个人中心的 UID 行：可编辑、可复制。
 *
 * 交互约定（对齐表单类组件惯例）：
 * - 回车或失焦提交，Esc 还原；
 * - 输入按 Crockford 规则归一（大小写、连字符、O/I/L 形近字符）；
 * - 非法输入不写库，原地标红并给出唯一一条提示，不弹窗。
 */
export function IdentityField({ uid }: IdentityFieldProps) {
  const [draft, setDraft] = useState(() => formatUid(uid))
  const [feedback, setFeedback] = useState<Feedback>('idle')
  const inputRef = useRef<HTMLInputElement>(null)
  const focused = useRef(false)
  /** 提交/取消已经处理过，避免紧随其后的 blur 再提交一次。 */
  const settled = useRef(false)

  // 别处（另一个标签页）改了 UID 时同步；正在输入时不打断。
  useEffect(() => {
    if (!focused.current) setDraft(formatUid(uid))
  }, [uid])

  useEffect(() => {
    if (feedback === 'idle') return
    const timer = window.setTimeout(() => setFeedback('idle'), FEEDBACK_TTL)
    return () => window.clearTimeout(timer)
  }, [feedback])

  const commit = async () => {
    const current = formatUid(uid)
    if (draft.trim() === current) {
      setDraft(current)
      return
    }
    // 切换 UID 必须由服务端重签 Cookie，前端算不出签名。
    const result = await adoptUid(draft)
    if (!result.ok) {
      setFeedback(result.reason === 'network' ? 'network' : 'invalid')
      return
    }
    setDraft(formatUid(result.uid))
    setFeedback('saved')
  }

  const revert = () => {
    setDraft(formatUid(uid))
    setFeedback('idle')
  }

  const copy = async () => {
    const text = formatUid(uid)
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // 非安全上下文没有 clipboard API，退回到选区复制。
      inputRef.current?.select()
      document.execCommand('copy')
    }
    // 草稿非法时不覆盖错误提示，避免"复制成功"掩盖了输入问题。
    setFeedback(prev => (prev === 'invalid' ? prev : 'copied'))
  }

  const invalid = feedback === 'invalid'

  return (
    <div className="identity">
      <div className="identity-head">
        <span className="identity-label">UID</span>
        <span
          className="identity-hint"
          role="status"
          aria-live="polite"
          data-tone={invalid || feedback === 'network' ? 'error' : feedback === 'saved' ? 'ok' : undefined}
        >
          {invalid ? '格式不正确' : feedback === 'network' ? '切换失败' : feedback === 'saved' ? '已切换' : ''}
        </span>
      </div>
      <div className="identity-row">
        <input
          ref={inputRef}
          className="identity-input"
          value={draft}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="characters"
          inputMode="text"
          aria-label="UID"
          aria-invalid={invalid || undefined}
          placeholder="生成中"
          onFocus={event => {
            focused.current = true
            settled.current = false
            event.currentTarget.select()
          }}
          onChange={event => {
            setDraft(event.target.value)
            if (feedback === 'invalid') setFeedback('idle')
          }}
          onBlur={() => {
            focused.current = false
            if (settled.current) {
              settled.current = false
              return
            }
            void commit()
          }}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void commit()
              settled.current = true
              event.currentTarget.blur()
            } else if (event.key === 'Escape') {
              event.preventDefault()
              // 先取消编辑，不要把整层浮层一起关掉。
              event.stopPropagation()
              revert()
              settled.current = true
              event.currentTarget.blur()
            }
          }}
        />
        <button
          type="button"
          className="identity-copy"
          aria-label="复制 UID"
          onClick={copy}
          disabled={!uid}
        >
          {feedback === 'copied' ? (
            <Check className="w-4 h-4" aria-hidden />
          ) : (
            <Copy className="w-4 h-4" aria-hidden />
          )}
        </button>
      </div>
    </div>
  )
}
