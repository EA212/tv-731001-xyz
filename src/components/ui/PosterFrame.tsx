'use client'

/**
 * 海报框（Layer 2 骨架）：2:3 竖版画框 = 圆角描边外框 + 铺满裁切的媒体槽（posterMedia）。
 * 片库影片卡放海报，演员卡放 TMDB 照片（无照片 / 未加载时放字像），同一只框、同一套圆角与比例。
 * 仅负责「框」，内容与角标由调用方作为 children 传入；可选 note 渲染在画框下方的专属信息条里。
 */
import type { ReactNode } from 'react'
import ui from './ui.module.css'

interface Props {
  children: ReactNode
  /** 追加在画框上的场景类名（如横屏网格定位） */
  className?: string
  /** 画框下方的专属信息条（如「仅 N 人评分」）；为空不渲染 */
  note?: string
}

export function PosterFrame({ children, className, note }: Props) {
  return (
    <div className={className ? `${ui.posterFrame} ${className}` : ui.posterFrame}>
      <div className={ui.posterMedia}>{children}</div>
      {note ? <span className={ui.posterNote}>{note}</span> : null}
    </div>
  )
}
