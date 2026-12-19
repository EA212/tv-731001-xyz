'use client'

import { useId, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import {
  setFilmProfileSource,
  setPosterImageSize,
  setPosterImageSource,
  setPosterLoadMode,
  usePreferences
} from '../../lib/prefs'
import {
  IMAGE_LOAD_MODE_OPTIONS,
  IMAGE_SIZE_OPTIONS,
  IMAGE_SOURCE_OPTIONS,
  type ImageSceneDefinition
} from '../../lib/image-loading/scenes'
import { FILM_PROFILE_SOURCE_OPTIONS } from '../../lib/film-profile/options'
import { SegmentedField } from '../ui/SegmentedControl'

/** 单个海报场景的独立设置：可折叠，尺寸仅在 TMDB 图源下展示。 */
export function PosterSceneSettings({ scene }: { scene: ImageSceneDefinition }) {
  const preferences = usePreferences()
  const [expanded, setExpanded] = useState(false)
  const bodyId = useId()
  const source = preferences.posterImageSources[scene.id]

  return (
    <div className="panel-section">
      <button
        type="button"
        className="panel-collapse-trigger"
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={() => setExpanded(prev => !prev)}
      >
        <span className="panel-label">{scene.label}</span>
        <ChevronDown className="panel-collapse-icon" aria-hidden />
      </button>
      {expanded && (
        <div id={bodyId} className="panel-fields panel-collapse-body">
          <SegmentedField
            label="图片源"
            value={source}
            options={IMAGE_SOURCE_OPTIONS}
            onChange={next => setPosterImageSource(scene.id, next)}
          />
          <SegmentedField
            label="加载方式"
            value={preferences.posterLoadModes[scene.id]}
            options={IMAGE_LOAD_MODE_OPTIONS}
            onChange={mode => setPosterLoadMode(scene.id, mode)}
          />
          {source === 'tmdb' && (
            <SegmentedField
              label="图片尺寸"
              value={preferences.posterImageSizes[scene.id]}
              options={IMAGE_SIZE_OPTIONS}
              onChange={size => setPosterImageSize(scene.id, size)}
              columns={4}
            />
          )}
          {scene.profileSource && (
            <SegmentedField
              label="详情数据源"
              value={preferences.filmProfileSources[scene.id]}
              options={FILM_PROFILE_SOURCE_OPTIONS}
              onChange={next => setFilmProfileSource(scene.id, next)}
            />
          )}
        </div>
      )}
    </div>
  )
}
