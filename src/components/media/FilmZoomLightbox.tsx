'use client'

import type { ReactNode } from 'react'
import type { WatchContext } from '../../lib/watch-history'
import type { FilmProfileScene, VodFields } from '../../lib/film-profile/types'
import type { FilmDetail } from '../../lib/film-detail'
import { FilmProfileSummary } from '../film-profile/FilmProfileSummary'
import { FavoriteButton } from '../FavoriteButton'
import { ImageLightbox } from './ImageLightbox'

/** 放大层的统一入参：一张海报 + 它对应的影片档案。 */
export interface FilmZoomTarget {
  src: string
  alt: string
  name: string
  scene: FilmProfileScene
  vodFields?: VodFields
  /** 列表响应已带回的 TMDB 字段：有它就不再重复请求影片详情。 */
  tmdbSeed?: Partial<FilmDetail>
  /** 有收藏上下文才显示收藏按钮（无采集站信息的片子用 cloud: 占位）。 */
  context?: WatchContext
  /** 详情顶部的场景专属附加块（如冷门佳片的母题/评分人数条）；不传则原有放大镜界面完全不变 */
  extra?: ReactNode
}

interface Props {
  target: FilmZoomTarget | null
  onClose: () => void
  /** 影片详情面板内再放大时可关闭，避免详情重复出现。 */
  showDetail?: boolean
}

/**
 * 统一放大层：图片 + 影片详情 + 收藏。
 * 四个场景（首页 / 搜索 / 相似 / 片库）共用，不再各写一套 ImageLightbox。
 */
export function FilmZoomLightbox({ target, onClose, showDetail = true }: Props) {
  return (
    <ImageLightbox
      open={!!target}
      src={target?.src ?? null}
      alt={target?.alt}
      onClose={onClose}
      detail={
        target && showDetail ? (
          <>
            {target.extra}
            <FilmProfileSummary
              name={target.name}
              scene={target.scene}
              vodFields={target.vodFields}
              tmdbSeed={target.tmdbSeed}
              action={target.context ? <FavoriteButton context={target.context} /> : undefined}
            />
          </>
        ) : undefined
      }
    />
  )
}

/** 无采集站信息的片子（首页榜单、片库列表）用它构造收藏上下文。 */
export function cloudWatchContext(name: string, pic: string): WatchContext {
  return {
    id: `cloud:${name}`,
    name,
    pic,
    siteKey: '',
    vodId: '',
    siteName: '',
    episodeIndex: 0,
    episodeName: '正片'
  }
}
