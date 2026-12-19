import {
  DEFAULT_TMDB_POSTER_SIZE,
  largerTmdbSize,
  withTmdbSize,
  type TmdbPosterSize
} from '../tmdb'
import type { ImageLoadMode, ImageSource } from './types'

export interface PosterResolutionInput {
  source: ImageSource
  mode: ImageLoadMode
  /** 目标大图档位；默认 w500，progressive 的小图占位始终用最小档 w92。 */
  size?: TmdbPosterSize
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
  size = DEFAULT_TMDB_POSTER_SIZE,
  tmdbPoster,
  vodPoster
}: PosterResolutionInput): PosterResolution {
  const progressive = mode === 'progressive'
  const tmdbTarget = withTmdbSize(tmdbPoster, size)

  if (source === 'tmdb') {
    if (tmdbTarget) {
      const placeholder = progressive && tmdbTarget !== tmdbPoster ? tmdbPoster ?? null : null
      return { src: tmdbTarget, placeholder, pending: false }
    }
    return { src: vodPoster ?? null, placeholder: null, pending: false }
  }

  const big = vodPoster ?? (vodPoster === null ? tmdbTarget : null)
  return {
    src: big,
    placeholder: progressive ? tmdbPoster ?? null : null,
    pending: !progressive && vodPoster === undefined
  }
}

/** 放大浏览用的高清地址：优先图床原图，其次 TMDB 大图（不低于 w500）。 */
export function resolveZoomPoster(
  tmdbPoster?: string | null,
  vodPoster?: string | null,
  size: TmdbPosterSize = DEFAULT_TMDB_POSTER_SIZE
): string | null {
  return vodPoster || withTmdbSize(tmdbPoster, largerTmdbSize(size, 'w500')) || tmdbPoster || null
}
