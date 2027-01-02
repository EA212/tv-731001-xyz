'use client'

/**
 * 字像（Layer 2 骨架件）：数据包没有人物照片，用「暗房调色 + 衬线首字母」做排版肖像。
 * 同一 person_id 永远落在同一组调色上；拉丁名取首尾两词首字母，中日韩名取首字。
 */
import ui from './ui.module.css'

const TONES = 8
const CJK = /[\u2e80-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/
const SUFFIX = /^(jr|sr|ii|iii|iv|v|phd)$/i

export function initialsOf(name: string): string {
  const s = name.trim()
  if (!s) return '?'
  const first = Array.from(s)[0]
  if (CJK.test(first)) return first
  const tokens = s
    .replace(/[.,]/g, ' ')
    .split(/\s+/)
    .filter(t => t && !SUFFIX.test(t))
  const head = (tokens[0] ?? s)[0] ?? ''
  const tail = tokens.length > 1 ? tokens[tokens.length - 1][0] ?? '' : ''
  return (head + tail).toUpperCase()
}

function toneOf(seed: number): number {
  let h = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35) >>> 0
  h ^= h >>> 16
  return h % TONES
}

export type MonoSize = 'grid' | 'rail' | 'row' | 'lg' | 'hero'

export function Monogram({
  name,
  seed,
  size = 'grid',
  className
}: {
  name: string
  /** 稳定种子（人物用 person_id，保证换设备 / 换排序后调色不变） */
  seed: number
  size?: MonoSize
  className?: string
}) {
  const glyph = initialsOf(name)
  return (
    <span
      className={className ? `${ui.mono} ${className}` : ui.mono}
      data-tone={toneOf(seed)}
      data-size={size}
      data-len={glyph.length > 1 ? 2 : 1}
      aria-hidden
    >
      <i>{glyph}</i>
    </span>
  )
}
