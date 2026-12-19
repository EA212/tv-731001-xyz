'use client'

import { ZoomIn } from 'lucide-react'
import s from './ZoomButton.module.css'

/** 海报右上角的放大按钮，点击打开大图预览；样式位置由外层已定位容器决定。 */
export function ZoomButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className={s.zoom}
      aria-label="放大查看海报"
      title="放大查看"
      onClick={event => {
        event.stopPropagation()
        onClick()
      }}
    >
      <ZoomIn aria-hidden />
    </button>
  )
}
