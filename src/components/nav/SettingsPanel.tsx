'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { setTheme, usePreferences, type ThemePreference } from '../../lib/prefs'
import { IMAGE_SCENES } from '../../lib/image-loading/scenes'
import { resetAndReload } from '../../lib/reset'
import { useUid } from '../../lib/identity'
import { IdentityField } from './IdentityField'
import { EmailField } from './EmailField'
import { PosterSceneSettings } from './PosterSceneSettings'
import { CardElementsSettings } from './CardElementsSettings'
import { SegmentedOption } from '../ui/SegmentedControl'
import { PlaybackSettingsOptions } from '../PlaybackSettingsOptions'
import { AiSearchSettings } from './AiSearchSettings'

const CONFIRM_WINDOW_MS = 4_000

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'dark', label: '深色' },
  { value: 'light', label: '浅色' }
]
/**
 * 设置浮层：只放「全局」项。
 * 单个 store 的清理（观看历史、搜索记录）留在个人浮层，两边不互相调用。
 */
export function SettingsPanel() {
  const preferences = usePreferences()
  const uid = useUid()
  const [confirming, setConfirming] = useState(false)
  const [playbackOpen, setPlaybackOpen] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [expoOpen, setExpoOpen] = useState(false)
  const playbackBodyId = useId()
  const aiBodyId = useId()
  const expoBodyId = useId()
  const confirmTimer = useRef<number | null>(null)
  const soloScenes = IMAGE_SCENES.filter(scene => scene.group !== 'expo')
  const expoScenes = IMAGE_SCENES.filter(scene => scene.group === 'expo')

  useEffect(() => () => {
    if (confirmTimer.current) window.clearTimeout(confirmTimer.current)
  }, [])

  const resetEverything = () => {
    if (!confirming) {
      setConfirming(true)
      confirmTimer.current = window.setTimeout(() => setConfirming(false), CONFIRM_WINDOW_MS)
      return
    }
    if (confirmTimer.current) window.clearTimeout(confirmTimer.current)
    setConfirming(false)
    // 不再逐个调 clearHistory / clearSearchHistory：那清的是「内容」，
    // 这里要清的是「这个人」，连偏好与 Cookie 一起换掉，刷新后由服务端重发 UID。
    void resetAndReload()
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-title-lg">设置</div>
      </div>

      <SegmentedOption
        label="外观"
        value={preferences.theme}
        options={THEME_OPTIONS}
        onChange={setTheme}
      />

      <div className="panel-section">
        <button
          type="button"
          className="panel-collapse-trigger"
          aria-expanded={playbackOpen}
          aria-controls={playbackBodyId}
          onClick={() => setPlaybackOpen(prev => !prev)}
        >
          <span className="panel-label">播放设置</span>
          <ChevronDown className="panel-collapse-icon" aria-hidden />
        </button>
        {playbackOpen && (
          <div id={playbackBodyId} className="panel-collapse-body">
            <PlaybackSettingsOptions />
          </div>
        )}
      </div>

      <div className="panel-section">
        <button
          type="button"
          className="panel-collapse-trigger"
          aria-expanded={aiOpen}
          aria-controls={aiBodyId}
          onClick={() => setAiOpen(prev => !prev)}
        >
          <span className="panel-label">AI 搜索</span>
          <ChevronDown className="panel-collapse-icon" aria-hidden />
        </button>
        {aiOpen && (
          <div id={aiBodyId} className="panel-collapse-body">
            <AiSearchSettings />
          </div>
        )}
      </div>

      {soloScenes.map(scene => (
        <PosterSceneSettings key={scene.id} scene={scene} />
      ))}

      {/* 影展栏目统一收在「机佬影展」分组下：目前只有冷门佳片，后续栏目加进 IMAGE_SCENES(group:'expo') 即可自动出现 */}
      {expoScenes.length > 0 && (
        <div className="panel-section">
          <button
            type="button"
            className="panel-collapse-trigger"
            aria-expanded={expoOpen}
            aria-controls={expoBodyId}
            onClick={() => setExpoOpen(prev => !prev)}
          >
            <span className="panel-label">机佬影展</span>
            <ChevronDown className="panel-collapse-icon" aria-hidden />
          </button>
          {expoOpen && (
            <div id={expoBodyId} className="panel-collapse-body">
              {expoScenes.map(scene => (
                <PosterSceneSettings key={scene.id} scene={scene} />
              ))}
            </div>
          )}
        </div>
      )}

      <CardElementsSettings />

      <div className="panel-section">
        <div className="panel-label">身份</div>
        <IdentityField uid={uid} />
        <EmailField />
      </div>

      <div className="panel-section">
        <div className="panel-label">重置</div>
        <button
          type="button"
          className="panel-danger"
          data-confirm={confirming}
          onClick={resetEverything}
        >
          {confirming ? '再次点击确认清空' : '清空全部数据并重置 UID'}
        </button>
      </div>
    </div>
  )
}
