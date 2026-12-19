/* eslint-disable @next/next/no-img-element */
'use client'

import { memo, useState } from 'react'
import type { ReactNode } from 'react'
import { isBadPic } from '../../lib/poster'
import type { ImageLoadMode } from '../../lib/image-loading/types'
import s from './ProgressiveImage.module.css'

interface Props {
  /** 目标大图地址；为空或坏图时自动降级到占位图 / fallback。 */
  src?: string | null
  /** 小图占位地址，仅在 progressive 模式下使用。 */
  placeholder?: string | null
  /** 加载策略；direct 直接出大图，progressive 先小图后大图。 */
  mode?: ImageLoadMode
  alt?: string
  /** 附加在 <img> 上的类名（布局尺寸由外层已定位容器决定）。 */
  className?: string
  loading?: 'lazy' | 'eager'
  decoding?: 'async' | 'sync' | 'auto'
  referrerPolicy?: 'no-referrer' | 'origin' | 'unsafe-url'
  /** 大图与占位图都不可用时渲染的内容。 */
  fallback?: ReactNode
}

const valid = (url?: string | null): url is string => Boolean(url) && !isBadPic(url)

const join = (...names: (string | undefined)[]) => names.filter(Boolean).join(' ')

/**
 * 可复用的渐进图片组件：统一处理「先小图后大图 / 直接出大图」、大图加载完成后淡入、
 * 加载失败降级。只负责图片本身，尺寸与圆角交给外层已定位（position: relative）的容器。
 */
export const ProgressiveImage = memo(function ProgressiveImage({
  src,
  placeholder,
  mode = 'direct',
  alt = '',
  className,
  loading = 'lazy',
  decoding = 'async',
  referrerPolicy,
  fallback = null
}: Props) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)
  const [failedSrc, setFailedSrc] = useState<string | null>(null)

  const big = valid(src) && failedSrc !== src ? src : null
  const small =
    valid(placeholder) && placeholder !== big && failedSrc !== placeholder ? placeholder : null

  if (!big && !small) return <>{fallback}</>

  // 没有大图时退化为占位图（例如大图尚未解析或加载失败）。
  if (!big) {
    return (
      <img
        src={small!}
        alt={alt}
        className={join(s.img, className)}
        loading={loading}
        decoding={decoding}
        referrerPolicy={referrerPolicy}
      />
    )
  }

  if (mode !== 'progressive') {
    return (
      <img
        src={big}
        alt={alt}
        className={join(s.img, className)}
        loading={loading}
        decoding={decoding}
        referrerPolicy={referrerPolicy}
        onError={() => setFailedSrc(big)}
      />
    )
  }

  const loaded = loadedSrc === big
  return (
    <>
      {small && (
        <img
          key="small"
          src={small}
          alt=""
          aria-hidden="true"
          className={join(s.img, s.small, className)}
          loading={loading}
          decoding={decoding}
          onError={() => setFailedSrc(small)}
        />
      )}
      <img
        key="big"
        src={big}
        alt={alt}
        className={join(s.img, s.big, className)}
        data-loaded={loaded ? '' : undefined}
        loading={loading}
        decoding={decoding}
        referrerPolicy={referrerPolicy}
        onLoad={() => setLoadedSrc(big)}
        onError={() => setFailedSrc(big)}
      />
    </>
  )
})
