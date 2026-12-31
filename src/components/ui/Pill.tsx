'use client'

/** 胶囊标签（Layer 2 骨架件）：信息密度低、语气分档用 tone 表达（中性 / 主题红 / 绿 / 琥珀 / 反白）。 */
import type { ReactNode } from 'react'
import ui from './ui.module.css'

export type PillTone = 'plain' | 'accent' | 'green' | 'warn' | 'solid'

export function Pill({ tone = 'plain', children }: { tone?: PillTone; children: ReactNode }) {
  return (
    <span className={ui.pill} data-tone={tone === 'plain' ? undefined : tone}>
      {children}
    </span>
  )
}
