'use client'

import { useId, useState } from 'react'
import { Check } from 'lucide-react'
import { CARD_ELEMENTS, CARD_SCENES, type CardScene } from '../../lib/card-elements'
import { setCardElement, useCardSettings } from '../../lib/prefs'
import { FilmCard } from '../film-card/FilmCard'
import { Poster } from '../Poster'

/** 预览用固定样张：本地静态图，不依赖网络。 */
const PREVIEW_POSTER = '/static-images/0ade8a220850cc476e119723.jpg'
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
  const [scene, setScene] = useState<CardScene>('hot')
  const settings = useCardSettings(scene)
  const sceneLabelId = useId()
  const elementLabelId = useId()

  return (
    <div className="panel-section">
      <div className="panel-label" id={sceneLabelId}>卡片元素</div>
      <div className="segmented" role="group" aria-labelledby={sceneLabelId}>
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
            {CARD_ELEMENTS.map(element => (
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

      <div className="card-preview">
        <FilmCard
          {...PREVIEW}
          variant={scene}
          poster={<Poster src={PREVIEW_POSTER} alt="" />}
          settings={settings}
          zoomSrc={PREVIEW_POSTER}
          onZoom={() => {}}
          onSelect={() => {}}
        />
      </div>
    </div>
  )
}
