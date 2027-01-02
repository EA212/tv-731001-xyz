'use client'

/**
 * 机佬影展共用展示零件（Layer 2 骨架层）：
 * 加载/错误/空态、区块标题、标签、海报、说明行。各栏目只组合这些零件，不各写一套。
 */
import { useEffect, type ReactNode } from 'react'
import { RefreshCw, X } from 'lucide-react'
import { Poster } from '../Poster'
import type { FilmZoomTarget } from '../film-profile/FilmZoomDialog'
import s from './expo.module.css'

export interface ColumnProps {
  /** 点影展里的片：关掉片库并在首页发起片名搜索（复用现有搜索流与点击内参采集） */
  onOpenFilm: (name: string) => void
  /** 放大镜：复用片库层的 FilmZoomDialog（栏目数据自带 TMDb 种子时直接透传） */
  onZoom?: (target: FilmZoomTarget) => void
}

export type PillTone = 'plain' | 'accent' | 'green' | 'warn' | 'solid'

export function Pill({ tone = 'plain', children }: { tone?: PillTone; children: ReactNode }) {
  return (
    <span className={s.pill} data-tone={tone === 'plain' ? undefined : tone}>
      {children}
    </span>
  )
}

export function PanelSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className={s.skelList} aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={s.skelRow} />
      ))}
    </div>
  )
}

export function StateBox({
  title,
  text,
  onRetry,
  retryLabel = '重试'
}: {
  title: string
  text?: string
  onRetry?: () => void
  retryLabel?: string
}) {
  return (
    <div className={s.state} role="status">
      <p className={s.stateTitle}>{title}</p>
      {text ? <p className={s.stateText}>{text}</p> : null}
      {onRetry ? (
        <button type="button" className={s.stateBtn} onClick={onRetry}>
          <RefreshCw className="w-3.5 h-3.5" aria-hidden />
          {retryLabel}
        </button>
      ) : null}
    </div>
  )
}

export function Block({
  title,
  sub,
  action,
  children
}: {
  title: string
  sub?: string
  /** 标题行右侧操作（如卡片布局切换按钮），贴右对齐 */
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className={s.block}>
      <div className={s.blockHead}>
        <h3 className={s.blockTitle}>{title}</h3>
        {sub ? <span className={s.blockSub}>{sub}</span> : null}
        {action ? <span className={s.blockAction}>{action}</span> : null}
      </div>
      {children}
    </section>
  )
}

export function Note({ children }: { children: ReactNode }) {
  return <p className={s.note}>{children}</p>
}

export type PosterSize = 'xs' | 'sm' | 'md' | 'lg'

/** 榜单详情浮层的数据契约：点海报/榜单行后弹出，负责把「图片 + 简介 + 评分 + 去站内找线路」一次交代清楚。 */
export interface DetailSheetData {
  title: string
  subtitle?: string
  poster: string
  score?: number
  scoreLabel?: string
  meta?: string[]
  overview?: string
  actionLabel?: string
  onAction: () => void
}

/** 详情浮层：手机从底部升起，桌面居中卡片；点遮罩 / 右上角 / Esc 关闭。 */
export function DetailSheet({ data, onClose }: { data: DetailSheetData | null; onClose: () => void }) {
  useEffect(() => {
    if (!data) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [data, onClose])

  if (!data) return null
  return (
    <div className={s.sheetScrim} role="presentation" onClick={onClose}>
      <div
        className={s.sheet}
        role="dialog"
        aria-modal="true"
        aria-label={data.title}
        onClick={e => e.stopPropagation()}
      >
        <button type="button" className={s.sheetClose} aria-label="关闭" onClick={onClose}>
          <X className="w-4 h-4" aria-hidden />
        </button>
        <div className={s.sheetTop}>
          <ExpoPoster src={data.poster} alt={data.title} size="lg" />
          <div className={s.sheetInfo}>
            <h3 className={s.sheetTitle}>{data.title}</h3>
            {data.subtitle ? <p className={s.sheetSub}>{data.subtitle}</p> : null}
            {data.meta?.length ? (
              <div className={s.sheetMetaRow}>
                {data.meta.map(item => (
                  <Pill key={item}>{item}</Pill>
                ))}
              </div>
            ) : null}
            {typeof data.score === 'number' && data.score > 0 ? (
              <p className={s.sheetScore}>
                {data.scoreLabel || '评分'}
                <strong>{data.score.toFixed(1)}</strong>
              </p>
            ) : null}
          </div>
        </div>
        {data.overview ? <p className={s.sheetOverview}>{data.overview}</p> : null}
        <button type="button" className={s.sheetAction} onClick={data.onAction}>
          {data.actionLabel || '去站内找线路'}
        </button>
      </div>
    </div>
  )
}

/**
 * TMDb 图片代理是按尺寸实时出图的，档位越小越快：daili 实测 w342≈37KB/1.2s、w500≈119KB/3.5s。
 * 成稿里存的是 w342，但影展多数海报位只有 92–188 显示宽度，所以在这里按 CSS 位降档；
 * 只降不升，非 TMDb 图源（采集站剧照 / TVmaze）原样透传。
 */
const POSTER_SLOT = { xs: 92, sm: 154, md: 188, lg: 342 } as const

function fitTmdbSize(src: string, size: PosterSize): string {
  const m = /^(.*\/t\/p\/)w(\d+)(\/.*)$/.exec(src)
  if (!m) return src
  const stored = Number(m[2])
  const want = POSTER_SLOT[size]
  return Number.isFinite(stored) && stored > want ? `${m[1]}w${want}${m[3]}` : src
}

/** 海报：统一走全站 Poster（失败自动回退占位图），尺寸对应 CSS token 类。 */
export function ExpoPoster({
  src,
  alt,
  size = 'sm',
  className
}: {
  src: string
  alt: string
  size?: PosterSize
  className?: string
}) {
  const sizeClass = { xs: s.posterXs, sm: s.posterSm, md: s.posterMd, lg: s.posterLg }[size]
  return (
    <Poster
      src={fitTmdbSize(src, size)}
      alt={alt}
      className={className ? `${s.poster} ${sizeClass} ${className}` : `${s.poster} ${sizeClass}`}
      referrerPolicy="no-referrer"
    />
  )
}
