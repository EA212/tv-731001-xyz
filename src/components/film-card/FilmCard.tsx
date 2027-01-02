'use client'

import { memo, useEffect, useRef } from 'react'
import { Star } from 'lucide-react'
import type { MouseEvent as ReactMouseEvent, ReactNode, RefObject } from 'react'
import { ZoomButton } from '../media/ZoomButton'
import { FavoriteButton } from '../FavoriteButton'
import { PosterFrame } from '../ui/PosterFrame'
import { DEFAULT_CARD_SCENE_SETTINGS, type CardSceneSettings } from '../../lib/card-elements'
import type { WatchContext } from '../../lib/watch-history'
import s from './film-card.module.css'

/** 场景 variant：只影响卡片宽度与横滑对齐，不改变信息结构。 */
export type FilmCardVariant = 'hot' | 'search' | 'similar' | 'library' | 'gems' | 'actors'

/** 卡片布局：portrait 竖版（默认，现网样式）；landscape 横屏（左海报 1 份、右详情 2 份）。 */
export type FilmCardLayout = 'portrait' | 'landscape'

/** 横屏详情列补充信息：有数据才渲染，各场景按自身数据源填充。 */
export interface FilmCardDetail {
  genre?: string
  actors?: string
  director?: string
  lang?: string
  overview?: string
  /** 详情列最下方的数据来源标注（如 采集站 / TMDB），与放大镜档案的「数据来源 · xx」同文案 */
  source?: string
  /** 场景自有信息行（如演员的 性别 / 生卒 / 出生地）：与 导演/主演/语言 同一套 label + value 样式，追加在其后 */
  rows?: { label: string; value: string }[]
}

/** 每个场景可独立开关的元素，定义在 lib/card-elements，设置面板与骨架共用同一份。 */
export type CardElementSettings = CardSceneSettings

/** 默认全开：数据缺失时自动跳过。 */
export const DEFAULT_SETTINGS: CardElementSettings = DEFAULT_CARD_SCENE_SETTINGS

/** 采集站多值字段用 , / 、 | 分隔，统一成「美国 · 加拿大」。 */
function normalizeArea(raw?: string): string {
  if (!raw) return ''
  const parts = raw.split(/[,，、/|;；]+/).map(part => part.trim()).filter(Boolean)
  return Array.from(new Set(parts)).slice(0, 3).join(' · ')
}

/** 正文区容器：竖版直排；横版包一层绝对定位滚动层，行高只由海报决定。 */
function Body({ landscape, children }: { landscape: boolean; children: ReactNode }) {
  if (landscape) {
    return (
      <div className={`${s.body} ${s.bodyLandscape}`}>
        <div className={s.scroll}>{children}</div>
      </div>
    )
  }
  return <div className={s.body}>{children}</div>
}

interface Props {
  variant: FilmCardVariant

  /** 海报节点：由调用方决定用 Poster / ProgressiveImage。loading 时可省略。 */
  poster?: ReactNode

  /** 片名（必显）。 */
  title: string

  /** 片名上方 meta 行的整段覆盖（演员卡用：职业 · 地区 · 出生年）；传了就不再按 year / area / sourceCount 拼 */
  metaOverride?: string

  /** 海报右上角的文字角标（演员卡放热度档位，如「顶级」）：复用影片卡右上角评分角标同一套样式 */
  posterBadge?: string

  /** 卡片根节点 ref（演员卡用它接 IntersectionObserver，进视口才去 TMDB 取人像） */
  rootRef?: RefObject<HTMLDivElement | null>

  /** 数据：有就传，缺失自动跳过。 */
  score?: number
  year?: string
  area?: string
  sourceCount?: number
  remarks?: string
  /** 海报下方专属信息条（如冷门佳片的「仅 N 人评分」）：只在 settings.showVotes 且传入时渲染，不占用备注位 */
  posterNote?: string
  zoomSrc?: string

  /** 横屏布局的详情补充字段，缺失自动跳过。 */
  detail?: FilmCardDetail

  /** 卡片布局，默认 portrait（保持现网竖版）。 */
  layout?: FilmCardLayout

  /** 收藏上下文：传入后横屏卡片标题行右侧显示收藏按钮（与放大层同一份上下文）。 */
  favoriteContext?: WatchContext

  /** 元素开关，按场景覆盖默认值。 */
  settings?: Partial<CardElementSettings>

  /** 骨架态：与真实卡片同结构，避免加载完成时布局跳动。 */
  loading?: boolean

  onSelect?: () => void
  onZoom?: () => void

  className?: string
}

/** 统一卡片骨架：四个场景共用同一套 DOM 与样式，横屏只是同一信息结构的另一种排布。 */
export const FilmCard = memo(function FilmCard({
  variant,
  poster,
  title,
  metaOverride,
  posterBadge,
  rootRef,
  score,
  year,
  area,
  sourceCount,
  remarks,
  posterNote,
  zoomSrc,
  detail,
  layout = 'portrait',
  favoriteContext,
  settings: settingsPartial,
  loading = false,
  onSelect,
  onZoom,
  className
}: Props) {
  const settings = { ...DEFAULT_SETTINGS, ...settingsPartial }
  const landscape = layout === 'landscape'
  const rootClassName = [
    s.root,
    s[`variant-${variant}`],
    landscape ? s['layout-landscape'] : '',
    className
  ].filter(Boolean).join(' ')

  // ---- meta 行：年份 · 地区 · 源数（统一放在片名上方，不重复展示年份） ----
  const yearText = year?.trim() || ''
  const areaText = normalizeArea(area)
  const metaParts: string[] = []
  if (settings.showMetaYear && yearText) metaParts.push(yearText)
  if (settings.showMetaArea && areaText) metaParts.push(areaText)
  if (settings.showMetaSources && sourceCount !== undefined && sourceCount > 1) metaParts.push(`${sourceCount} 源`)
  const meta = metaOverride !== undefined ? metaOverride.trim() : metaParts.join(' · ')

  // meta 文案超出卡片宽度时，交给内层轨道无缝循环滚动展示全量文案；不触发重渲染
  const metaRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = metaRef.current
    const track = el?.firstElementChild as HTMLElement | null
    const part = track?.firstElementChild as HTMLElement | null
    if (!el || !track || !part) return
    const GAP = 24
    const fit = () => {
      const textWidth = part.getBoundingClientRect().width
      if (textWidth <= el.clientWidth + 1) {
        el.dataset.scroll = ''
        return
      }
      const span = textWidth + GAP
      el.dataset.scroll = '1'
      el.style.setProperty('--meta-shift', `-${span}px`)
      el.style.setProperty('--meta-dur', `${(span / 28).toFixed(1)}s`)
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [meta, landscape])

  // 片名超出卡片宽度时同样交给内层轨道无缝循环滚动（单行裁切，不越出卡片）；竖版外层是 span、横版外层是按钮
  const titleRef = useRef<HTMLSpanElement>(null)
  const titleHitRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const el: HTMLElement | null = landscape ? titleHitRef.current : titleRef.current
    const track = el?.firstElementChild as HTMLElement | null
    const part = track?.firstElementChild as HTMLElement | null
    if (!el || !track || !part) return
    const GAP = 24
    const fit = () => {
      const textWidth = part.getBoundingClientRect().width
      if (textWidth <= el.clientWidth + 1) {
        el.dataset.scroll = ''
        return
      }
      const span = textWidth + GAP
      el.dataset.scroll = '1'
      el.style.setProperty('--title-shift', `-${span}px`)
      el.style.setProperty('--title-dur', `${(span / 28).toFixed(1)}s`)
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    ro.observe(part)
    return () => ro.disconnect()
  }, [title, landscape])

  if (loading) {
    return (
      <div ref={rootRef} className={rootClassName} aria-hidden>
        <div className={landscape ? s.hitLandscape : s.hit}>
          <PosterFrame className={s.posterCol}>
            <span className={s.skPoster} />
          </PosterFrame>
          <Body landscape={landscape}>
            <span className={`${s.skLine} ${s.skShort}`} />
            <span className={s.skLine} />
          </Body>
        </div>
      </div>
    )
  }

  // ---- 数据合法性 ----
  const hasScore = score !== undefined && score > 0
  const hasSources = sourceCount !== undefined && sourceCount > 0
  const hasSourcesOnMeta = sourceCount !== undefined && sourceCount > 1
  const hasRemarks = !!remarks?.trim()
  const hasPosterNote = settings.showVotes && !!posterNote?.trim()

  // ---- 横屏详情列：顺序对齐放大镜里的影片档案——
  //      标题（收藏同排右侧）→ 年份/地区/源数胶囊 → 类型标签 → 剧情介绍 → 导演/主演/语言 → 数据来源
  //      评分 / 源数 / 备注仍留在海报角标上（与竖版旧布局一致），右列不重复展示 ----
  const genres = (detail?.genre ?? '')
    .split(/[,，、/|;；]+/)
    .map(item => item.trim())
    .filter(Boolean)
    .slice(0, 6)
  const areaParts = areaText ? areaText.split(' · ') : []
  const peopleRows: { label: string; value: string }[] = []
  if (detail?.director?.trim()) peopleRows.push({ label: '导演', value: detail.director.trim() })
  if (detail?.actors?.trim()) peopleRows.push({ label: '主演', value: detail.actors.trim() })
  if (detail?.lang?.trim()) peopleRows.push({ label: '语言', value: detail.lang.trim() })
  const overview = detail?.overview?.replace(/\s+/g, ' ').trim() ?? ''
  const source = detail?.source?.trim() ?? ''
  const hasLandscapePills =
    (settings.showMetaYear && !!yearText) ||
    (settings.showMetaArea && areaParts.length > 0) ||
    (settings.showMetaSources && hasSourcesOnMeta)

  // 海报节点：竖版 / 横屏共用同一份结构与角标（评分、源数、备注都留在海报图片上，不落到附加条上）。
  // 下方可选的专属信息条（posterNote）与海报同一圆角外框，整体比常规海报多出这一截。
  // 海报框本体复用 Layer 2（PosterFrame：圆角描边 2:3 画框），这里只往框里放海报与角标
  const posterNode = (
    <PosterFrame className={s.posterCol} note={hasPosterNote ? posterNote : undefined}>
      {poster}

      {(settings.showScore && hasScore) || (settings.showSourcesOnPoster && hasSources) || posterBadge ? (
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
          {posterBadge ? <span className={s.badgeRating}>{posterBadge}</span> : null}
        </div>
      ) : null}

      {settings.showRemarks && hasRemarks && (
        <span className={s.remarks}>{remarks}</span>
      )}
    </PosterFrame>
  )

  const zoomButton = settings.showZoom && zoomSrc && onZoom ? <ZoomButton onClick={onZoom} /> : null

  // 竖版：保持原 DOM 与按钮语义不变
  if (!landscape) {
    return (
      <div ref={rootRef} className={rootClassName}>
        <button type="button" className={s.hit} onClick={onSelect}>
          {posterNode}
          <div className={s.body}>
            {meta && (
              <span ref={metaRef} className={s.meta}>
                <span className={s.metaTrack}>
                  <span className={s.metaPart}>{meta}</span>
                  <span className={`${s.metaPart} ${s.metaDup}`} aria-hidden="true">{meta}</span>
                </span>
              </span>
            )}
            <span ref={titleRef} className={s.title}>
              <span className={s.titleTrack}>
                <span className={s.titlePart}>{title}</span>
                <span className={`${s.titlePart} ${s.titleDup}`} aria-hidden="true">{title}</span>
              </span>
            </span>
          </div>
        </button>
        {zoomButton}
      </div>
    )
  }

  // 横屏点击区：点到收藏等内部按钮时不算选中影片
  const handleSurfaceClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return
    onSelect?.()
  }

  return (
    <div ref={rootRef} className={rootClassName}>
      <div className={s.hitLandscape} onClick={handleSurfaceClick}>
        {posterNode}

        <div className={`${s.body} ${s.bodyLandscape}`}>
          <div className={s.scroll}>
            {/* 标题与收藏同一行：都在滚动层内，随内容一起上移，不会固定挡住下面的信息 */}
            <div className={s.titleRow}>
              <button
                type="button"
                ref={titleHitRef}
                className={`${s.title} ${s.titleLandscape} ${s.titleHit}`}
                onClick={onSelect}
              >
                <span className={s.titleTrack}>
                  <span className={s.titlePart}>{title}</span>
                  <span className={`${s.titlePart} ${s.titleDup}`} aria-hidden="true">{title}</span>
                </span>
              </button>
              {favoriteContext && (
                <span className={s.favInline}>
                  <FavoriteButton context={favoriteContext} />
                </span>
              )}
            </div>
            {hasLandscapePills && (
              <div className={s.pillRow}>
                {settings.showMetaYear && yearText && <span className={s.pill}>{yearText}</span>}
                {settings.showMetaArea && areaParts.map(part => (
                  <span className={`${s.pill} ${s.pillRegion}`} key={part}>{part}</span>
                ))}
                {settings.showMetaSources && hasSourcesOnMeta && <span className={s.pill}>{sourceCount} 源</span>}
              </div>
            )}
            {genres.length > 0 && (
              <div className={s.genreRow}>
                {genres.map(genre => <span className={s.genreTag} key={genre}>{genre}</span>)}
              </div>
            )}
            {overview && <p className={s.overview}>{overview}</p>}
            {peopleRows.length > 0 && (
              <div className={s.peopleRows}>
                {peopleRows.map(row => (
                  <div className={s.detailRow} key={row.label}>
                    <span className={s.rowLabel}>{row.label}</span>
                    <span className={s.rowValue}>{row.value}</span>
                  </div>
                ))}
              </div>
            )}
            {detail?.rows && detail.rows.length > 0 && (
              <div className={s.peopleRows}>
                {detail.rows.map(row => (
                  <div className={s.detailRow} key={row.label}>
                    <span className={s.rowLabel}>{row.label}</span>
                    <span className={s.rowValue}>{row.value}</span>
                  </div>
                ))}
              </div>
            )}
            {source && <div className={s.source}>数据来源 · {source}</div>}
          </div>
        </div>
      </div>

      {zoomButton}
    </div>
  )
})
