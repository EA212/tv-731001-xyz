'use client'

import { useEffect, useRef, useState } from 'react'
import { setModel, setTheme, usePreferences } from '../../lib/prefs'
import { resetAndReload } from '../../lib/reset'

const CONFIRM_WINDOW_MS = 4_000

/**
 * 设置浮层：只放「全局」项。
 * 单个 store 的清理（观看历史、搜索记录）留在个人浮层，两边不互相调用。
 */
export function SettingsPanel() {
  const preferences = usePreferences()
  const [confirming, setConfirming] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => () => {
    if (timerRef.current) window.clearTimeout(timerRef.current)
  }, [])

  const resetEverything = () => {
    if (!confirming) {
      setConfirming(true)
      timerRef.current = window.setTimeout(() => setConfirming(false), CONFIRM_WINDOW_MS)
      return
    }
    if (timerRef.current) window.clearTimeout(timerRef.current)
    setConfirming(false)
    // 不再逐个调 clearHistory / clearSearchHistory：那清的是「内容」，
    // 这里要清的是「这个人」，连偏好与 Cookie 一起换掉，刷新后由服务端重发 UID。
    resetAndReload()
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-title-lg">设置</div>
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
        <div className="panel-label" id="settings-model-label">策展模型</div>
        <div
          className="segmented-cap"
          data-value={preferences.model}
          role="group"
          aria-labelledby="settings-model-label"
        >
          <span className="segmented-cap-thumb" aria-hidden="true" />
          <span className="segmented-cap-divider" aria-hidden="true" />
          <button
            type="button"
            aria-pressed={preferences.model === 'makers'}
            onClick={() => setModel('makers')}
          >
            DeepSeek
          </button>
          <button
            type="button"
            aria-pressed={preferences.model === 'zhipu'}
            onClick={() => setModel('zhipu')}
          >
            GLM-4.5
          </button>
        </div>
        <p className="panel-note">
          切换后重新生成片单才生效，两种模型的缓存互不影响。GLM-4.5 走智谱的独立额度。
        </p>
      </div>

      <div className="panel-section">
        <div className="panel-label">重置</div>
        <button
          type="button"
          className="panel-danger"
          data-confirm={confirming}
          aria-describedby="settings-reset-note"
          onClick={resetEverything}
        >
          {confirming ? '再次点击确认清空' : '清空全部数据并重置身份'}
        </button>
        <p className="panel-note" id="settings-reset-note">
          删除本机保存的观看记录、搜索记录、偏好与 Cookie，并生成一个全新的匿名 ID，相当于第一次访问。其他标签页同时失效，无法撤销。
        </p>
      </div>
    </div>
  )
}
