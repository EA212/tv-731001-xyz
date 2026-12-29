'use client'

import { useEffect, useState } from 'react'
import s from './search.module.css'

/**
 * 搜索耗时：首批返回的本地时钟（时:分:秒）· 流式总耗时。
 * 首批到达后右侧秒数开始跳动计时，流式全部收完时定住。
 * 样式对齐页尾构建时间戳（小灰字）；无标签文字。
 */

interface Props {
  /** 首批到达的本地时间戳（ms）；未到达为 null */
  firstAt: number | null
  /** 流式完成后的最终耗时（ms）；未完成或未开始为 null */
  elapsedMs: number | null
  /** 流仍在收后续批次 */
  running: boolean
}

const TICK_MS = 100

function formatClock(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function formatSeconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`
}

export function SearchTiming({ firstAt, elapsedMs, running }: Props) {
  const [liveElapsed, setLiveElapsed] = useState(0)

  useEffect(() => {
    if (firstAt == null || !running || elapsedMs != null) return
    const tick = () => setLiveElapsed(Math.max(0, Date.now() - firstAt))
    tick()
    const timer = window.setInterval(tick, TICK_MS)
    return () => window.clearInterval(timer)
  }, [firstAt, running, elapsedMs])

  if (firstAt == null) return null
  const elapsed = elapsedMs ?? (running ? liveElapsed : 0)
  return (
    <span className={s.timing} aria-hidden="true">
      {formatClock(firstAt)} · {formatSeconds(elapsed)}
    </span>
  )
}
