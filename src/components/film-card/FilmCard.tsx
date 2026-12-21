'use client'

import { memo } from 'react'
import { Star } from 'lucide-react'
import type { ReactNode } from 'react'
import { ZoomButton } from '../media/ZoomButton'
import s from './film-card.module.css'

/** 四个场景 variant：只影响卡片宽度与横滑对齐，不改变信息结构。 */
export type FilmCardVariant = 'hot' | 'search' | 'similar' | 'library'

/** 每个场景可独立开关的元素。默认值见 DEFAULT_SETTINGS。 */
export interface CardElementSettings {
  showZoom: boolean             // 放大镜（卡片左上角）
  showScore: boolean            // 评分 badge（海报右上）
  showSourcesOnPoster: boolean  // 源数 badge（海报右上，评分下方）
  showRemarks: boolean          // 备注（海报左下）
  showMetaYear: boolean         // meta 行 - 年份
  showMetaArea: boolean         // meta 行 - 地区
  showMetaSources: boolean      // meta 行 - 源数
}

/**
 * 统一默认：信息类元素全开，数据缺失时自动跳过。
 */
export const DEFAULT_SETTINGS: CardElementSettings = {
  showZoom: true,
  showScore: true,
  showSourcesOnPoster: true,
  showRemarks: true,
  showMetaYear: true,
  showMetaArea: true,
  showMetaSources: true
}

/** 采集站多值字段用 , / 、 | 分隔，统一成「美国 · 加拿大」。 */
function normalizeArea(raw?: string): string {
  if (!raw) return ''
  const parts = raw.split(/[,，、/|;；]+/).map(part => part.trim()).filter(Boolean)
  return Array.from(new Set(parts)).slice(0, 3).join(' · ')
}

interface Props {
  variant: FilmCardVariant

  /** 海报节点：由调用方决定用 Poster / ProgressiveImage。loading 时可省略。 */
  poster?: ReactNode

  /** 片名（必显）。 */
  title: string

  /** 数据：有就传，缺失自动跳过。 */
  score?: number
  year?: string
  area?: string
  sourceCount?: number
  remarks?: string
  zoomSrc?: string

  /** 元素开关，按场景覆盖默认值。 */
  settings?: Partial<CardElementSettings>

  /** 骨架态：与真实卡片同结构，避免加载完成时布局跳动。 */
  loading?: boolean

  onSelect?: () => void
  onZoom?: () => void

  className?: string
}

/** 统一卡片骨架：四个场景共用同一套 DOM 与样式。 */
export const FilmCard = memo(function FilmCard({
  variant,
  poster,
  title,
  score,
  year,
  area,
  sourceCount,
  remarks,
  zoomSrc,
  settings: settingsPartial,
  loading = false,
  onSelect,
  onZoom,
  className
}: Props) {
  const settings = { ...DEFAULT_SETTINGS, ...settingsPartial }
  const rootClassName = [s.root, s[`variant-${variant}`], className].filter(Boolean).join(' ')

  if (loading) {
    return (
      <div className={rootClassName} aria-hidden>
        <div className={s.hit}>
          <div className={s.poster}>
            <span className={s.skPoster} />
          </div>
          <div className={s.body}>
            <span className={`${s.skLine} ${s.skShort}`} />
            <span className={s.skLine} />
          </div>
        </div>
      </div>
    )
  }

  // ---- 数据合法性 ----
  const hasScore = score !== undefined && score > 0
  const hasSources = sourceCount !== undefined && sourceCount > 0
  const hasSourcesOnMeta = sourceCount !== undefined && sourceCount > 1
  const yearText = year?.trim() || ''
  const areaText = normalizeArea(area)
  const hasRemarks = !!remarks?.trim()

  // ---- meta 行：年份 · 地区 · 源数（统一放在片名上方，不重复展示年份） ----
  const metaParts: string[] = []
  if (settings.showMetaYear && yearText) metaParts.push(yearText)
  if (settings.showMetaArea && areaText) metaParts.push(areaText)
  if (settings.showMetaSources && hasSourcesOnMeta) metaParts.push(`${sourceCount} 源`)
  const meta = metaParts.join(' · ')

  return (
    <div className={rootClassName}>
      <button type="button" className={s.hit} onClick={onSelect}>
        <div className={s.poster}>
          {poster}

          {(settings.showScore && hasScore) || (settings.showSourcesOnPoster && hasSources) ? (
            <div className={s.badgeStack}>
              {settings.showScore && hasScore && (
                <span className={s.badgeRating}>
                  <Star aria-hidden />
                  {score!.toFixed(1)}
                </span>
              )}
              {settings.showSourcesOnPoster && hasSources && (
                <span className={s.badgeSources}>{sourceCount} 源</span>
              )}
            </div>
          ) : null}

          {settings.showRemarks && hasRemarks && (
            <span className={s.remarks}>{remarks}</span>
          )}
        </div>

        <div className={s.body}>
          {meta && <span className={s.meta}>{meta}</span>}
          <span className={`${s.title} text-clamp-2`}>{title}</span>
        </div>
      </button>

      {settings.showZoom && zoomSrc && onZoom && (
        <ZoomButton onClick={onZoom} />
      )}
    </div>
  )
})
