'use client'

import type { ReactNode } from 'react'
import { ImageLightbox } from './ImageLightbox'

/** 放大层通用入参（Layer 2）：大图地址 + 无障碍描述 + 无图时的替身节点。 */
export interface ZoomTarget {
  src: string
  alt: string
  /** 无图（如演员没有照片）时的大图位替身（字像等），与 src 二选一 */
  fallback?: ReactNode
}

interface Props {
  target: ZoomTarget | null
  /** 下拉后展示的详情节点（由场景层传入：影片传 FilmProfileSummary，演员传 ActorProfileDetail） */
  detail?: ReactNode
  onClose: () => void
}

/**
 * 统一放大层外壳（Layer 2）：大图 + 向下箭头（bob）+ 下拉看详情。
 * 不认识任何场景档案——影片场景走 film-profile/FilmZoomDialog，演员场景直接传 detail，
 * 因此 Layer 2 不反向依赖 Layer 3。
 */
export function ZoomLightbox({ target, detail, onClose }: Props) {
  return (
    <ImageLightbox
      open={!!target}
      src={target?.src || null}
      alt={target?.alt}
      fallback={target?.fallback}
      detail={detail}
      onClose={onClose}
    />
  )
}
