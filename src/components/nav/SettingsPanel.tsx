'use client'

import { useEffect, useRef, useState } from 'react'
import { resetPreferences, setTheme, usePreferences } from '../../lib/prefs'
import { clearHistory } from '../../lib/watch-history'

const CONFIRM_WINDOW_MS = 4_000

export function SettingsPanel() {
  const preferences = usePreferences()
  const [confirming, setConfirming] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => () => {
    if (timerRef.current) window.clearTimeout(timerRef.current)
  }, [])

  const wipeLocalData = () => {
    if (!confirming) {
      setConfirming(true)
      timerRef.current = window.setTimeout(() => setConfirming(false), CONFIRM_WINDOW_MS)
      return
    }
    if (timerRef.current) window.clearTimeout(timerRef.current)
    clearHistory()
    resetPreferences()
    setConfirming(false)
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <div className="panel-title-lg">设置</div>
          <p className="panel-note">偏好只保存在本机浏览器</p>
        </div>
      </div>

      <div className="panel-section">
        <div className="panel-label" id="settings-theme-label">外观</div>
        <div className="segmented" role="group" aria-labelledby="settings-theme-label">
          <button
            type="button"
            data-autofocus={preferences.theme === 'dark' ? '' : undefined}
            aria-pressed={preferences.theme === 'dark'}
            onClick={() => setTheme('dark')}
          >
            深色
          </button>
          <button
            type="button"
            data-autofocus={preferences.theme === 'light' ? '' : undefined}
            aria-pressed={preferences.theme === 'light'}
            onClick={() => setTheme('light')}
          >
            浅色
          </button>
        </div>
      </div>

      <div className="panel-section">
        <div className="panel-label">本地数据</div>
        <p className="panel-note">观看历史、播放进度与偏好均不上传服务器。</p>
        <button type="button" className="panel-danger" data-confirm={confirming} onClick={wipeLocalData}>
          {confirming ? '再次点击确认清除' : '清除观看历史与偏好'}
        </button>
      </div>
    </div>
  )
}
