'use client'

/**
 * 机佬影展（Layer 3 场景外壳）：入口是「封面墙」网格，点封面进入对应栏目内页。
 *
 * - 封面墙：刊头 + 10 张封面卡（期号 / 分组 / 栏目名 / 导语），网格一次排全，不再横滑栏目条；
 * - 内页：吸顶刊头带「全部栏目」返回与上一栏 / 下一栏，面板正常文档流，由片库外层统一滚动；
 * - 当前停在封面墙还是某个栏目受控于 URL（col 参数），本组件只负责渲染与发事件；
 * - 每次进入栏目记一次 feature 点击进站内点击内参（不展示任何投票交互）。
 */
import { useEffect, useRef } from 'react'
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { recordClick } from '../../lib/click-log'
import { issueLabel } from '../../lib/expo'
import { EXPO_COLUMNS, EXPO_GROUPS, EXPO_MASTHEAD, resolveExpoColumn } from './columns'
import { Pill, type ColumnProps } from './primitives'
import s from './expo.module.css'

function todayIssue(): string {
  const d = new Date()
  return issueLabel(
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  )
}

const pad2 = (n: number) => String(n).padStart(2, '0')

export interface ExpoSectionProps extends ColumnProps {
  /** 当前打开的栏目 id（URL 的 col）；空串 = 停在封面墙 */
  column: string
  /** 进入某栏目（传 id）或回到封面墙（传空串），URL 由上层统一写入 */
  onColumn: (id: string) => void
}

/** 封面墙：十张杂志封面式目录卡，一点即进对应栏目。 */
function CoverWall({ issue, onEnter }: { issue: string; onEnter: (id: string) => void }) {
  return (
    <>
      <header className={s.masthead}>
        <div className={s.kickerRow}>
          <span className={s.kicker}>{issue} 刊 · 每日更新</span>
          <span className={s.counter}>共 {EXPO_COLUMNS.length} 档栏目</span>
        </div>
        <h2 className={s.mastheadTitle}>{EXPO_MASTHEAD.title}</h2>
        <p className={s.lede}>{EXPO_MASTHEAD.lede}</p>
      </header>

      <ol className={s.covers}>
        {EXPO_COLUMNS.map((item, i) => (
          <li key={item.id} className={s.coverItem}>
            <button
              type="button"
              className={s.cover}
              data-group={item.group}
              data-testid={`expo-cover-${item.id}`}
              onClick={() => onEnter(item.id)}
            >
              <span className={s.coverTop}>
                <span className={s.coverNo} aria-hidden>
                  {pad2(i + 1)}
                </span>
                <Pill tone={EXPO_GROUPS[item.group].tone}>{EXPO_GROUPS[item.group].label}</Pill>
              </span>
              <span className={s.coverBody}>
                <span className={s.coverTitle}>{item.tab}</span>
                <span className={s.coverLede}>{item.lede}</span>
              </span>
              <span className={s.coverFoot}>
                进入栏目
                <ArrowRight aria-hidden />
              </span>
            </button>
          </li>
        ))}
      </ol>
    </>
  )
}

export function ExpoSection({ onOpenFilm, column, onColumn }: ExpoSectionProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const lastColumn = useRef(column)
  const active = resolveExpoColumn(column)
  const issue = todayIssue()

  // 进入栏目 / 栏内换刊 / 回封面墙：外层（片库层）滚回影展顶部；直落首帧不滚。
  useEffect(() => {
    if (lastColumn.current === column) return
    lastColumn.current = column
    rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [column])

  const enter = (id: string) => {
    recordClick('feature', `column:${id}`)
    onColumn(id)
  }

  const index = active ? EXPO_COLUMNS.indexOf(active) : -1
  const prev = index > 0 ? EXPO_COLUMNS[index - 1] : null
  const next = index >= 0 && index < EXPO_COLUMNS.length - 1 ? EXPO_COLUMNS[index + 1] : null
  const Active = active?.Component

  return (
    <div
      className={s.expo}
      ref={rootRef}
      data-testid="expo"
      data-view={active ? 'column' : 'covers'}
      data-column={active?.id}
    >
      {active && Active ? (
        <>
          <header className={s.head}>
            <div className={s.bar}>
              <button type="button" className={s.ghostBtn} onClick={() => onColumn('')} data-testid="expo-back">
                <ArrowLeft aria-hidden />
                全部栏目
              </button>
              <span className={s.counter}>
                {pad2(index + 1)} / {pad2(EXPO_COLUMNS.length)}
              </span>
              <div className={s.nav}>
                <button
                  type="button"
                  className={s.navBtn}
                  disabled={!prev}
                  aria-label={prev ? `上一栏：${prev.tab}` : '已是第一栏'}
                  onClick={() => prev && enter(prev.id)}
                  data-testid="expo-prev"
                >
                  <ChevronLeft aria-hidden />
                </button>
                <button
                  type="button"
                  className={s.navBtn}
                  disabled={!next}
                  aria-label={next ? `下一栏：${next.tab}` : '已是最后一栏'}
                  onClick={() => next && enter(next.id)}
                  data-testid="expo-next"
                >
                  <ChevronRight aria-hidden />
                </button>
              </div>
            </div>
            <div className={s.titleRow}>
              <h2 className={s.title}>{active.title}</h2>
              <span className={s.meta}>{issue} 刊 · 每日更新</span>
            </div>
            <p className={s.lede}>{active.lede}</p>
          </header>

          <section
            key={active.id}
            id="expo-panel"
            className={s.panel}
            data-enter="next"
            aria-label={active.title}
            data-testid={`expo-panel-${active.id}`}
          >
            <Active onOpenFilm={onOpenFilm} />
          </section>
        </>
      ) : (
        <CoverWall issue={issue} onEnter={enter} />
      )}
    </div>
  )
}
