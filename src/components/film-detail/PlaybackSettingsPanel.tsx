'use client'

import { useId } from 'react'
import { setAutoplayNext, setShortDrama, usePreferences } from '../../lib/prefs'

/**
 * 播放设置面板：只收「视频播放行为」相关选项，视觉复用首页设置浮层的 .panel 体系。
 * 新增设置项时在下方按「.panel-section + .panel-row」追加一段即可；
 * 浮层外壳（外部点击 / Esc / 聚焦）由 PopoverMenu 负责，这里只关心内容。
 */
export function PlaybackSettingsPanel() {
  const preferences = usePreferences()
  const autoplayId = useId()

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-title-lg">播放设置</div>
      </div>

      <div className="panel-section">
        <div className="panel-row">
          <label className="panel-row-label" htmlFor={autoplayId}>自动播放</label>
          <label className="switch">
            <input
              id={autoplayId}
              type="checkbox"
              data-autofocus=""
              checked={preferences.autoplayNext}
              onChange={event => setAutoplayNext(event.target.checked)}
            />
            <span className="switch-track" aria-hidden />
          </label>
        </div>

        <div className="panel-row">
          <span className="panel-row-label">短剧模式</span>
          {/* 播放行为待接入：后续直接读 preferences.shortDrama，按钮与状态链路已就绪 */}
          <button
            type="button"
            className="panel-pill"
            aria-pressed={preferences.shortDrama}
            onClick={() => setShortDrama(!preferences.shortDrama)}
          >
            {preferences.shortDrama ? '已开启' : '开启'}
          </button>
        </div>
      </div>
    </div>
  )
}
