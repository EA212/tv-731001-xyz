'use client'

/**
 * 机佬影展（Layer 3 场景外壳）：不再做上下滑切栏目，和片库一样整页正常纵向滚动。
 *
 * - 吸顶刊头：大标题 + 同行小字（刊期 · 每日更新）+ 栏目计数，下面是可横滑的栏目条（点击切换）；
 * - 面板：正常文档流，由片库外层统一滚动；切换栏目时淡入并从栏目顶部开始看；
 * - 每次切换栏目记一次 feature 点击进站内点击内参（不展示任何投票交互）。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { recordClick } from '../../lib/click-log'
import { issueLabel } from '../../lib/expo'
import { EXPO_COLUMNS } from './columns'
import type { ColumnProps } from './primitives'
import s from './expo.module.css'

function todayIssue(): string {
  const d = new Date()
  return issueLabel(
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  )
}

export function ExpoSection({ onOpenFilm }: ColumnProps) {
  const [index, setIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const tabsRef = useRef<HTMLElement>(null)
  const indexRef = useRef(0)
  indexRef.current = index

  const goTo = useCallback((next: number) => {
    const target = Math.min(EXPO_COLUMNS.length - 1, Math.max(0, next))
    if (target === indexRef.current) return
    setIndex(target)
    // 站内点击内参：栏目切换记一次 feature 点击，供内部统计各栏目点击率
    recordClick('feature', `column:${EXPO_COLUMNS[target].id}`)
    // 新栏目从顶部开始看（外层滚动容器滚回栏目起点）
    requestAnimationFrame(() => rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }, [])

  // 切换后把当前栏目条滚到可视区中间
  useEffect(() => {
    const active = tabsRef.current?.querySelector<HTMLElement>('[data-active]')
    active?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
  }, [index])

  const column = EXPO_COLUMNS[index]
  const Active = column.Component

  return (
    <div className={s.expo} ref={rootRef} data-testid="expo" data-column={column.id}>
      <header className={s.head}>
        <div className={s.titleRow}>
          <h2 className={s.title}>{column.title}</h2>
          <span className={s.meta}>{todayIssue()} 刊 · 每日更新</span>
          <span className={s.counter}>
            {String(index + 1).padStart(2, '0')} / {String(EXPO_COLUMNS.length).padStart(2, '0')}
          </span>
        </div>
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

      <section
        key={column.id}
        id="expo-panel"
        className={s.panel}
        data-enter="next"
        role="tabpanel"
        aria-label={column.title}
        data-testid={`expo-panel-${column.id}`}
      >
        <Active onOpenFilm={onOpenFilm} />
      </section>
    </div>
  )
}
