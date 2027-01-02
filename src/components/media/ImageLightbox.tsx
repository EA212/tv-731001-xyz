/* eslint-disable @next/next/no-img-element */
'use client'

import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useBodyScrollLock } from '../../lib/use-body-scroll-lock'
import s from './ImageLightbox.module.css'

interface Props {
  open: boolean
  src: string | null
  alt?: string
  /** 无图时的大图位替身（演员没有照片时放字像 Monogram）：与 src 二选一，有它就照常开层并能下拉看详情。 */
  fallback?: ReactNode
  /** 可选的补充信息：置于图片下方，下拉即可看到，不占首屏。 */
  detail?: ReactNode
  onClose: () => void
}

/** 通用大图预览浮层：Esc / 点击遮罩 / 关闭按钮都能退出，打开期间锁定页面滚动、内部可下拉看详情。 */
export function ImageLightbox({ open, src, alt = '', fallback, detail, onClose }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  useBodyScrollLock(open)

  useEffect(() => {
    if (open) scrollRef.current?.scrollTo({ top: 0 })
  }, [open, src])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open || (!src && !fallback) || typeof document === 'undefined') return null

  const revealDetail = () => {
    const scroller = scrollRef.current
    if (scroller) scroller.scrollTo({ top: scroller.clientHeight, behavior: 'smooth' })
  }

  return createPortal(
    <div
      ref={scrollRef}
      className={s.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label={alt ? `查看大图：${alt}` : '查看大图'}
      onClick={onClose}
    >
      <button type="button" className={s.close} aria-label="关闭大图" onClick={onClose}>
        <X aria-hidden />
      </button>
      <div className={s.stage}>
        {src ? (
          <img
            className={s.image}
            src={src}
            alt={alt}
            onClick={event => event.stopPropagation()}
          />
        ) : (
          <div className={s.fallback}>{fallback}</div>
        )}
        {detail && (
          <button
            type="button"
            className={s.cue}
            aria-label="向下查看影片信息"
            onClick={event => {
              event.stopPropagation()
              revealDetail()
            }}
          >
            <ChevronDown aria-hidden />
          </button>
        )}
      </div>
      {detail && (
        <div className={s.detail} onClick={event => event.stopPropagation()}>
          {detail}
        </div>
      )}
    </div>,
    document.body
  )
}
