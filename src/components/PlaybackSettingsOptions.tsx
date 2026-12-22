'use client'

import { useId } from 'react'
import { Check } from 'lucide-react'
import { setAutoplayNext, setShortDrama, usePreferences } from '../lib/prefs'

/**
 * 播放行为选项组：首页设置浮层与详情页播放设置面板共用同一份实现与偏好存储，
 * 两端改任意一处都会即时同步。新增选项时在按钮组里追加一个按钮即可（aria-pressed 即打勾态）。
 */
export function PlaybackSettingsOptions() {
  const preferences = usePreferences()
  const groupLabelId = useId()

  return (
    <div className="panel-field">
      <div className="panel-field-label" id={groupLabelId}>播放行为</div>
      <div className="segmented segmented-toggles" role="group" aria-labelledby={groupLabelId}>
        <button
          type="button"
          aria-pressed={preferences.autoplayNext}
          onClick={() => setAutoplayNext(!preferences.autoplayNext)}
        >
          <Check className="segmented-check" aria-hidden />
          自动播放
        </button>
        {/* 播放行为待接入：后续直接读 preferences.shortDrama */}
        <button
          type="button"
          aria-pressed={preferences.shortDrama}
          onClick={() => setShortDrama(!preferences.shortDrama)}
        >
          <Check className="segmented-check" aria-hidden />
          短剧模式
        </button>
      </div>
    </div>
  )
}
