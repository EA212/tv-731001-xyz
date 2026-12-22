'use client'

import { useId } from 'react'
import { Check } from 'lucide-react'
import { setAutoplayNext, setShortDrama, usePreferences } from '../../lib/prefs'
import s from './PlaybackSettingsPanel.module.css'

/**
 * 播放设置面板：交互与「影片详情 / 相似推荐」一致，点工具条按钮后在下方内联展开。
 * 视觉复用首页设置：.panel 骨架 + 卡片元素设置同款 .segmented-toggles 打勾按钮。
 * 新增设置项：在 .segmented-toggles 里追加一个按钮即可（aria-pressed 即打勾态）。
 */
export function PlaybackSettingsPanel({ open }: { open: boolean }) {
  const preferences = usePreferences()
  const groupLabelId = useId()

  return (
    <div className={`${s.panel} ${open ? s.open : ''}`} aria-hidden={!open}>
      <div className={s.clip}>
        <div className={s.inner}>
          <div className={`panel ${s.card}`}>
            <div className="panel-head">
              <div className="panel-title-lg">播放设置</div>
            </div>

            <div className="panel-section">
              <div className="panel-label" id={groupLabelId}>播放行为</div>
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
          </div>
        </div>
      </div>
    </div>
  )
}
