'use client'

import { PlaybackSettingsOptions } from '../PlaybackSettingsOptions'
import s from './PlaybackSettingsPanel.module.css'

/**
 * 详情页播放设置面板：交互与「影片详情 / 相似推荐」一致，点工具条按钮后在下方内联展开。
 * 选项内容复用 PlaybackSettingsOptions（与首页设置同源），这里只负责折叠壳与卡片外观。
 */
export function PlaybackSettingsPanel({ open }: { open: boolean }) {
  return (
    <div className={`${s.panel} ${open ? s.open : ''}`} aria-hidden={!open}>
      <div className={s.clip}>
        <div className={s.inner}>
          <div className={`panel ${s.card}`}>
            <div className="panel-head">
              <div className="panel-title-lg">播放设置</div>
            </div>
            <div className="panel-section">
              <PlaybackSettingsOptions />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
