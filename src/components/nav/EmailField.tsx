'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Mail, Unlink } from 'lucide-react'
import { useUid } from '../../lib/identity'
import { fetchMailStatus, requestMailLink, unbindMail } from '../../lib/mail'

type Feedback = { text: string; tone?: 'ok' | 'error' } | null

const FEEDBACK_TTL = 4000
const CONFIRM_WINDOW_MS = 4000
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/

/**
 * 个人中心的邮箱行：与 IdentityField 同构——一行标题+提示、一行输入+图标按钮。
 *
 * 状态只有两种：
 * - 未绑定：输入邮箱回车/点图标提交。服务端按「这个邮箱有没有绑定过」自动分叉：
 *   没绑过 → 发确认信（绑定当前识别码）；绑过 → 发取回信（把识别码取回到这台设备）；
 * - 已绑定：显示掩码，图标按钮解绑（两次点击确认，4 秒超时，与设置面板的重置按钮同节奏）。
 *
 * 邮件里的链接由登录服务确认后跳回 /jilaotv?claim=<UID>，页面启动时统一换签 UID Cookie，
 * 所以这里不需要手动 adoptUid；面板重新获得焦点时刷新一次绑定状态即可。
 */
export function EmailField() {
  const uid = useUid()
  const [bound, setBound] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>(null)
  const [confirming, setConfirming] = useState(false)
  const confirmTimer = useRef<number | null>(null)

  const refresh = useCallback(async () => {
    const status = await fetchMailStatus()
    setBound(status.bound && typeof status.email === 'string' ? status.email : null)
  }, [])

  // 身份切换（接管 / 找回 / 重置 UID）后，绑定邮箱的状态跟着换人。
  useEffect(() => {
    void refresh()
  }, [refresh, uid])

  // 在邮件里点完链接切回这个标签页时，把「已绑定」状态刷出来。
  useEffect(() => {
    const onFocus = () => {
      void refresh()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])

  useEffect(() => {
    if (!feedback) return
    const timer = window.setTimeout(() => setFeedback(null), FEEDBACK_TTL)
    return () => window.clearTimeout(timer)
  }, [feedback])

  useEffect(
    () => () => {
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current)
    },
    []
  )

  const submit = async () => {
    const email = draft.trim()
    if (busy) return
    if (!EMAIL_RE.test(email)) {
      setFeedback({ text: '邮箱格式不正确', tone: 'error' })
      return
    }
    setBusy(true)
    const result = await requestMailLink(email)
    setBusy(false)
    if (result.ok) {
      setDraft('')
      setFeedback({ text: '邮件已发送 · 15 分钟内有效', tone: 'ok' })
      return
    }
    if (result.reason === 'too-frequent') {
      setFeedback({ text: `发送太频繁，${result.retryAfter ?? 60} 秒后再试`, tone: 'error' })
    } else if (result.reason === 'invalid-email') {
      setFeedback({ text: '邮箱格式不正确', tone: 'error' })
    } else if (result.reason === 'mail-unavailable') {
      setFeedback({ text: '邮件服务暂不可用', tone: 'error' })
    } else {
      setFeedback({ text: '发送失败，稍后再试', tone: 'error' })
    }
  }

  const unbind = async () => {
    if (busy) return
    if (!confirming) {
      setConfirming(true)
      setFeedback({ text: '再次点击确认解绑', tone: 'error' })
      confirmTimer.current = window.setTimeout(() => {
        setConfirming(false)
        setFeedback(null)
      }, CONFIRM_WINDOW_MS)
      return
    }
    if (confirmTimer.current) window.clearTimeout(confirmTimer.current)
    setConfirming(false)
    setBusy(true)
    const ok = await unbindMail()
    setBusy(false)
    if (ok) {
      setBound(null)
      setFeedback({ text: '已解绑', tone: 'ok' })
    } else {
      setFeedback({ text: '解绑失败，稍后再试', tone: 'error' })
    }
  }

  return (
    <div className="identity email">
      <div className="identity-head">
        <span className="identity-label">邮箱</span>
        <span className="identity-hint" role="status" aria-live="polite" data-tone={feedback?.tone}>
          {feedback?.text ?? ''}
        </span>
      </div>

      {bound ? (
        <div className="identity-row">
          <input className="identity-input" value={bound} readOnly aria-label="已绑定邮箱" />
          <button
            type="button"
            className="identity-copy"
            data-confirm={confirming || undefined}
            aria-label={confirming ? '再次点击确认解绑' : '解绑邮箱'}
            disabled={busy}
            onClick={() => void unbind()}
          >
            <Unlink className="w-4 h-4" aria-hidden />
          </button>
        </div>
      ) : (
        <div className="identity-row">
          <input
            className="identity-input"
            type="email"
            inputMode="email"
            autoComplete="email"
            spellCheck={false}
            placeholder="name@example.com"
            aria-label="邮箱"
            value={draft}
            onChange={event => {
              setDraft(event.target.value)
            }}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void submit()
              }
            }}
          />
          <button
            type="button"
            className="identity-copy"
            aria-label="发送确认邮件"
            disabled={busy || !draft.trim()}
            onClick={() => void submit()}
          >
            <Mail className="w-4 h-4" aria-hidden />
          </button>
        </div>
      )}

      {!bound && (
        <p className="email-note">
          输入邮箱完成绑定；若已在别的设备绑定过，输入同一邮箱可把识别码取回到这台设备。
        </p>
      )}
    </div>
  )
}
