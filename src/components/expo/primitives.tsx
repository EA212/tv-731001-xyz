'use client'

/**
 * 机佬影展共用展示零件（Layer 2 骨架层）：
 * 加载/错误/空态、区块标题、标签、海报、说明行。各栏目只组合这些零件，不各写一套。
 */
import type { ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { Poster } from '../Poster'
import s from './expo.module.css'

export interface ColumnProps {
  /** 点影展里的片：关掉片库并在首页发起片名搜索（复用现有搜索流与点击内参采集） */
  onOpenFilm: (name: string) => void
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
  children
}: {
  title: string
  sub?: string
  children: ReactNode
}) {
  return (
    <section className={s.block}>
      <div className={s.blockHead}>
        <h3 className={s.blockTitle}>{title}</h3>
        {sub ? <span className={s.blockSub}>{sub}</span> : null}
      </div>
      {children}
    </section>
  )
}

export function Note({ children }: { children: ReactNode }) {
  return <p className={s.note}>{children}</p>
}

export type PosterSize = 'xs' | 'sm' | 'md' | 'lg'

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
      src={src}
      alt={alt}
      className={className ? `${s.poster} ${sizeClass} ${className}` : `${s.poster} ${sizeClass}`}
      referrerPolicy="no-referrer"
    />
  )
}
