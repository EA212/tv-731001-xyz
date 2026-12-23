'use client'

/**
 * 机佬影展（Layer 3 场景外壳）：一屏一栏目，上下滑切换。
 *
 * - 顶部：刊头（品牌 / 刊期 / 栏目计数）+ 大标题 + 导语 + 可横滑的栏目条（点击直达）；
 * - 中间：当前栏目面板（独立内滚，overscroll 不串到外层）；
 * - 切换：面板内到顶继续下滑 = 上一栏目，到底继续上滑 = 下一栏目；竖向位移须 ≥56px 且明显大于横向。
 *   鼠标/键盘（↑↓）同样可用；每次切换记一次 feature 点击进站内点击内参（不展示任何投票交互）。
 * - 底部：上滑/下滑提示。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Clapperboard } from 'lucide-react'
import { recordClick } from '../../lib/click-log'
import { issueLabel } from '../../lib/expo'
import { EXPO_COLUMNS } from './columns'
import type { ColumnProps } from './primitives'
import s from './expo.module.css'

/** 竖向滑动阈值：位移够长且明显是竖向（避免横滑卡片时误切栏目）。 */
const SWIPE_DISTANCE = 56
const SWIPE_AXIS_RATIO = 1.3

function todayIssue(): string {
  const d = new Date()
  return issueLabel(
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  )
}

export function ExpoSection({ onOpenFilm }: ColumnProps) {
  const [index, setIndex] = useState(0)
  /** 来的方向：next = 从下方滑入，prev = 从上方滑入（对应上滑/下滑手势） */
  const [enter, setEnter] = useState<'next' | 'prev'>('next')
  const stageRef = useRef<HTMLDivElement>(null)
  const tabsRef = useRef<HTMLElement>(null)
  const indexRef = useRef(0)
  indexRef.current = index

  const goTo = useCallback((next: number) => {
    const target = Math.min(EXPO_COLUMNS.length - 1, Math.max(0, next))
    if (target === indexRef.current) return
    setEnter(target > indexRef.current ? 'next' : 'prev')
    setIndex(target)
    // 站内点击内参：栏目切换记一次 feature 点击，供内部统计各栏目点击率
    recordClick('feature', `column:${EXPO_COLUMNS[target].id}`)
  }, [])

  // 切换后把当前栏目条滚到可视区中间
  useEffect(() => {
    const active = tabsRef.current?.querySelector<HTMLElement>('[data-active]')
    active?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
  }, [index])

  // 上下滑切栏目：触屏走原生滚动 + 边界判断（不抢滚动），鼠标拖拽在非边界时也可切换
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return

    const scroller = () => stage.querySelector<HTMLElement>('[data-expo-scroll]')
    const atTop = () => {
      const el = scroller()
      return !el || el.scrollTop <= 2
    }
    const atBottom = () => {
      const el = scroller()
      return !el || el.scrollTop + el.clientHeight >= el.scrollHeight - 4
    }
    const handleSwipe = (dx: number, dy: number) => {
      if (Math.abs(dy) < SWIPE_DISTANCE || Math.abs(dy) < Math.abs(dx) * SWIPE_AXIS_RATIO) return
      if (dy < 0) {
        // 手指上滑：内容已到底才切下一栏目
        if (atBottom()) goTo(indexRef.current + 1)
      } else if (atTop()) {
        goTo(indexRef.current - 1)
      }
    }

    let touch: { x: number; y: number } | null = null
    const onTouchStart = (e: TouchEvent) => {
      touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null
    }
    const onTouchEnd = (e: TouchEvent) => {
      if (!touch) return
      const t = e.changedTouches[0]
      const start = touch
      touch = null
      if (t) handleSwipe(t.clientX - start.x, t.clientY - start.y)
    }

    let mouse: { x: number; y: number; id: number } | null = null
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button === 0) mouse = { x: e.clientX, y: e.clientY, id: e.pointerId }
    }
    const onPointerUp = (e: PointerEvent) => {
      if (!mouse || e.pointerId !== mouse.id) return
      const dx = e.clientX - mouse.x
      const dy = e.clientY - mouse.y
      mouse = null
      handleSwipe(dx, dy)
    }

    stage.addEventListener('touchstart', onTouchStart, { passive: true })
    stage.addEventListener('touchend', onTouchEnd, { passive: true })
    stage.addEventListener('pointerdown', onPointerDown)
    stage.addEventListener('pointerup', onPointerUp)
    return () => {
      stage.removeEventListener('touchstart', onTouchStart)
      stage.removeEventListener('touchend', onTouchEnd)
      stage.removeEventListener('pointerdown', onPointerDown)
      stage.removeEventListener('pointerup', onPointerUp)
    }
  }, [goTo])

  const column = EXPO_COLUMNS[index]
  const Active = column.Component
  const atFirst = index === 0
  const atLast = index === EXPO_COLUMNS.length - 1

  return (
    <div
      className={s.expo}
      data-testid="expo"
      data-column={column.id}
      onKeyDown={e => {
        if (e.key === 'ArrowDown') {
          e.preventDefault()
          goTo(indexRef.current + 1)
        } else if (e.key === 'ArrowUp') {
          e.preventDefault()
          goTo(indexRef.current - 1)
        }
      }}
    >
      <header className={s.head}>
        <div className={s.brandRow}>
          <span className={s.brand}>
            <Clapperboard className="w-4 h-4" aria-hidden />
            机佬影展
          </span>
          <span className={s.issue}>{todayIssue()} 刊 · 每日更新</span>
          <span className={s.counter}>
            {String(index + 1).padStart(2, '0')} / {String(EXPO_COLUMNS.length).padStart(2, '0')}
          </span>
        </div>
        <h2 className={s.title}>{column.title}</h2>
        <p className={s.lede}>{column.lede}</p>
        <nav className={s.tabs} ref={tabsRef} role="tablist" aria-label="影展栏目">
          {EXPO_COLUMNS.map((item, i) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-controls="expo-panel"
              className={s.tab}
              data-active={i === index || undefined}
              data-testid={`expo-tab-${item.id}`}
              onClick={() => goTo(i)}
            >
              <span className={s.tabNo}>{String(i + 1).padStart(2, '0')}</span>
              {item.tab}
            </button>
          ))}
        </nav>
      </header>

      <div className={s.stage} ref={stageRef} data-testid="expo-stage">
        <section
          key={column.id}
          id="expo-panel"
          className={s.panel}
          data-expo-scroll
          data-enter={enter}
          role="tabpanel"
          aria-label={column.title}
          data-testid={`expo-panel-${column.id}`}
        >
          <Active onOpenFilm={onOpenFilm} />
        </section>
      </div>

      <div className={s.foot} aria-hidden>
        {atFirst ? null : <ChevronUp className="w-3.5 h-3.5" />}
        <span>
          {atLast
            ? atFirst
              ? '点上方栏目切换'
              : '到最后一个栏目了 · 下滑回上一栏目'
            : atFirst
              ? '上滑看下一栏目'
              : '上滑下一栏目 · 下滑上一栏目'}
        </span>
        {atLast ? null : <ChevronDown className="w-3.5 h-3.5" />}
      </div>
    </div>
  )
}
