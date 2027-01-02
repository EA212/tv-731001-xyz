'use client'

import { useId, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { CARD_ELEMENTS, CARD_SCENES, cardElementApplies, type CardScene } from '../../lib/card-elements'
import { setCardElement, useCardLayout, useCardSettings } from '../../lib/prefs'
import { FilmCard } from '../film-card/FilmCard'
import { Poster } from '../Poster'

/** 预览用固定样张：本地静态图，不依赖网络。 */
const PREVIEW_POSTER = '/static-images/c6b1ab8659cb24c34686a969.jpg'
const PREVIEW = {
  title: '沙丘2',
  year: '2024',
  score: 8.4,
  area: '美国 · 加拿大',
  sourceCount: 3,
  remarks: '已完结'
}

/**
 * 卡片元素设置：场景与元素都复用「深色/浅色」那套分段框，
 * 下方是同一张 FilmCard 的实时预览，改哪个开关立刻能看到效果。
 */
export function CardElementsSettings() {
  const [expanded, setExpanded] = useState(false)
  const [scene, setScene] = useState<CardScene>('hot')
  const settings = useCardSettings(scene)
  const layout = useCardLayout(scene)
  const elementLabelId = useId()
  const bodyId = useId()

  return (
    <div className="panel-section">
      <button
        type="button"
        className="panel-collapse-trigger"
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={() => setExpanded(prev => !prev)}
      >
        <span className="panel-label">卡片元素</span>
        <ChevronDown className="panel-collapse-icon" aria-hidden />
      </button>
      {expanded && (
        <div id={bodyId} className="panel-collapse-body">
          <div className="segmented" role="group" aria-label="卡片场景">
            {CARD_SCENES.map(item => (
              <button
                key={item.id}
                type="button"
                aria-pressed={scene === item.id}
                onClick={() => setScene(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="panel-fields">
            <div className="panel-field">
              <div className="panel-field-label" id={elementLabelId}>显示内容</div>
              <div className="segmented segmented-toggles" role="group" aria-labelledby={elementLabelId}>
                {CARD_ELEMENTS.filter(element => cardElementApplies(element, scene)).map(element => (
                  <button
                    key={element.key}
                    type="button"
                    aria-pressed={settings[element.key]}
                    onClick={() => setCardElement(scene, element.key, !settings[element.key])}
                  >
                    <Check className="segmented-check" aria-hidden />
                    {element.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="card-preview" data-layout={layout}>
            <FilmCard
              {...(scene === 'actors'
                ? { title: '克林特·伊斯特伍德', metaOverride: '演员 · 1930–2026' }
                : PREVIEW)}
              variant={scene}
              layout={layout === 'list' ? 'landscape' : 'portrait'}
              poster={<Poster src={PREVIEW_POSTER} alt="" />}
              settings={settings}
              posterNote={scene === 'gems' ? '仅 1,234 人评分' : undefined}
              zoomSrc={PREVIEW_POSTER}
              onZoom={() => {}}
              onSelect={() => {}}
            />
          </div>
        </div>
      )}
    </div>
  )
}
