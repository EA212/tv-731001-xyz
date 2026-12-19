/* eslint-disable @next/next/no-img-element */
'use client'

import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import s from './ImageLightbox.module.css'

interface Props {
  open: boolean
  src: string | null
  alt?: string
  onClose: () => void
}

/** 通用大图预览浮层：Esc / 点击遮罩 / 关闭按钮都能退出，打开期间锁定页面滚动。 */
export function ImageLightbox({ open, src, alt = '', onClose }: Props) {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = prevOverflow
    }
  }, [open, onClose])

  if (!open || !src || typeof document === 'undefined') return null

  return createPortal(
    <div
      className={s.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label={alt ? `查看大图：${alt}` : '查看大图'}
      onClick={onClose}
    >
      <button type="button" className={s.close} aria-label="关闭大图" onClick={onClose}>
        <X aria-hidden />
      </button>
      <img
        className={s.image}
        src={src}
        alt={alt}
        onClick={event => event.stopPropagation()}
      />
    </div>,
    document.body
  )
}
