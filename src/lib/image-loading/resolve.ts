import { withTmdbSize } from '../tmdb'
import type { ImageLoadMode, ImageSource } from './types'

export interface PosterResolutionInput {
  source: ImageSource
  mode: ImageLoadMode
  /** TMDB 海报（w92 最小档）：TMDB 源的目标图 / 图床源的小图占位。 */
  tmdbPoster?: string | null
  /** 图床海报：undefined 加载中、null 确认无图、字符串为地址。 */
  vodPoster?: string | null
}

export interface PosterResolution {
  src: string | null
  placeholder: string | null
  /** direct 模式下图床大图仍在解析，用骨架占位。 */
  pending: boolean
}

/** 统一解析「图源 + 加载方式」下的目标大图与小图占位，供所有海报场景复用。 */
export function resolvePosterSources({
  source,
  mode,
  tmdbPoster,
  vodPoster
}: PosterResolutionInput): PosterResolution {
  const progressive = mode === 'progressive'

  if (source === 'tmdb') {
    if (!tmdbPoster) return { src: null, placeholder: null, pending: false }
    return progressive
      ? { src: withTmdbSize(tmdbPoster, 'w500'), placeholder: tmdbPoster, pending: false }
      : { src: tmdbPoster, placeholder: null, pending: false }
  }

  const big = vodPoster ?? (vodPoster === null ? tmdbPoster ?? null : null)
  return {
    src: big,
    placeholder: progressive ? tmdbPoster ?? null : null,
    pending: !progressive && vodPoster === undefined
  }
}

/** 放大浏览用的高清地址：优先图床原图，其次 TMDB 大图。 */
export function resolveZoomPoster(
  tmdbPoster?: string | null,
  vodPoster?: string | null
): string | null {
  return vodPoster || withTmdbSize(tmdbPoster, 'w500') || tmdbPoster || null
}
