'use client'

import type { ReactNode } from 'react'
import type { WatchContext } from '../../lib/watch-history'
import type { FilmProfileScene, VodFields } from '../../lib/film-profile/types'
import type { FilmDetail } from '../../lib/film-detail'
import { ZoomLightbox } from '../media/ZoomLightbox'
import { FavoriteButton } from '../FavoriteButton'
import { FilmProfileSummary } from './FilmProfileSummary'

/** 影片放大层入参（场景层契约）：一张海报 + 它的影片档案。 */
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
 * 影片场景的放大层：复用 Layer 2 外壳 ZoomLightbox（大图 + 下拉）+
 * 影片档案 FilmProfileSummary（下拉详情，透明白字 ProfileSheet）+ 收藏按钮。
 * 首页 / 搜索 / 相似 / 片库 / 影展共用；演员场景不走这里，直接传 ActorProfileDetail。
 */
export function FilmZoomDialog({ target, onClose, showDetail = true }: Props) {
  const detail =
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

  return (
    <ZoomLightbox
      target={target ? { src: target.src, alt: target.alt } : null}
      detail={detail}
      onClose={onClose}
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
