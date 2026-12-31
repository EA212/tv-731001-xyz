'use client'

/**
 * 吸顶筛选栏骨架（Layer 2）：片库（年份 / 地区）与演员名册（成人 / 热度 / 年龄 / 性别 / 出生地）共用同一套结构——
 * 折叠态一行摘要（可带右侧小字与操作区），点开是分段网格组成的维度区。
 * 维度只有两种：FilterChoice（单选分段，复用 SegmentedControl）与 FilterTriState（三态多选：不选 → 含 → 剔）。
 * 样式全部来自 ui.module.css 与 Layer 1 的 .segmented / .segmented-check，场景层只传配置与回调。
 */
import { useId, useState, type ReactNode } from 'react'
import { Check, ChevronDown, SlidersHorizontal, X } from 'lucide-react'
import { SegmentedControl } from './SegmentedControl'
import ui from './ui.module.css'

/* ---------------------------------------------------------------- 筛选栏外壳 */

interface FilterBarProps {
  /** 折叠态摘要：只列已生效的条件，不带维度名 */
  summary: ReactNode
  /** 摘要右侧的小字（数据时刻 / 结果数）；为空不渲染 */
  note?: ReactNode
  /** 摘要右侧的操作（排序按钮 + 布局切换），由场景传入 */
  actions?: ReactNode
  /** 展开后的筛选维度 */
  children: ReactNode
  testId?: string
}

export function FilterBar({ summary, note, actions, children, testId }: FilterBarProps) {
  const [expanded, setExpanded] = useState(false)
  const bodyId = useId()
  return (
    <div className={ui.filters} data-pull-ignore data-testid={testId}>
      <div className={ui.filterRow}>
        <button
          type="button"
          className={ui.filterToggle}
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => setExpanded(prev => !prev)}
        >
          <SlidersHorizontal className={ui.filterIcon} aria-hidden />
          <span className={ui.filterSummary}>{summary}</span>
          <ChevronDown className={ui.filterChevron} aria-hidden />
        </button>
        {note ? <span className={ui.filterNote}>{note}</span> : null}
        {actions ? <div className={ui.filterActions}>{actions}</div> : null}
      </div>

      {expanded && (
        <div id={bodyId} className={ui.filterBody}>
          {children}
        </div>
      )}
    </div>
  )
}

/* ---------------------------------------------------------------- 维度一：单选分段 */

interface FilterChoiceProps<T extends string> {
  /** 维度名（只给读屏器，视觉上选项本身自解释） */
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
  columns?: number
}

export function FilterChoice<T extends string>({
  label,
  value,
  options,
  onChange,
  columns
}: FilterChoiceProps<T>) {
  const id = useId()
  return (
    <>
      <span id={id} className="sr-only">{label}</span>
      <SegmentedControl labelledBy={id} value={value} options={options} onChange={onChange} columns={columns} />
    </>
  )
}

/* ---------------------------------------------------------------- 维度二：三态多选（不选 → 含 → 剔） */

interface FilterTriStateProps<T extends string> {
  /** 维度名（只给读屏器） */
  label: string
  /** 选项区上方的用法提示（可选） */
  hint?: string
  options: readonly { value: T; label: string }[]
  /** 已勾选（含）：与其他已含项取并集 */
  included: readonly T[]
  /** 已打叉（剔除）：从结果里排除 */
  excluded: readonly T[]
  onChange: (next: { include: T[]; exclude: T[] }) => void
  columns?: number
  /** 折叠时只露出前 N 项，其余点「更多」展开；0 / 省略 = 全部露出 */
  limit?: number
}

/** 单个选项的点击循环：未选 → 含（打勾）→ 剔（打叉）→ 未选。 */
function cyclePick<T extends string>(
  value: T,
  include: readonly T[],
  exclude: readonly T[]
): { include: T[]; exclude: T[] } {
  if (include.includes(value)) {
    return { include: include.filter(item => item !== value), exclude: [...exclude, value] }
  }
  if (exclude.includes(value)) {
    return { include: [...include], exclude: exclude.filter(item => item !== value) }
  }
  return { include: [...include, value], exclude: [...exclude] }
}

export function FilterTriState<T extends string>({
  label,
  hint,
  options,
  included,
  excluded,
  onChange,
  columns = 3,
  limit = 0
}: FilterTriStateProps<T>) {
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  const collapsible = limit > 0 && options.length > limit
  const shown = collapsible && !expanded ? options.slice(0, limit) : options

  return (
    <div className={ui.pickField}>
      <span id={id} className="sr-only">{label}</span>
      {hint ? <p className={ui.filterHint}>{hint}</p> : null}
      <div
        className={`segmented ${ui.pickGrid}`}
        data-cols={columns === 2 ? undefined : columns}
        role="group"
        aria-labelledby={id}
      >
        {shown.map(option => {
          const state = included.includes(option.value)
            ? 'include'
            : excluded.includes(option.value)
              ? 'exclude'
              : undefined
          const stateText = state === 'include' ? '已选' : state === 'exclude' ? '已剔除' : '未选'
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={state === 'include'}
              data-state={state}
              aria-label={`${option.label}：${stateText}`}
              title={`${option.label} · ${stateText}`}
              onClick={() => onChange(cyclePick(option.value, included, excluded))}
            >
              {state === 'exclude'
                ? <X className="segmented-check" strokeWidth={3} aria-hidden />
                : <Check className="segmented-check" aria-hidden />}
              <span className="segmented-label">{option.label}</span>
            </button>
          )
        })}
      </div>
      {collapsible ? (
        <button
          type="button"
          className={ui.filterMore}
          aria-expanded={expanded}
          onClick={() => setExpanded(prev => !prev)}
        >
          {expanded ? '收起' : `更多（还有 ${options.length - limit} 项）`}
          <ChevronDown aria-hidden />
        </button>
      ) : null}
    </div>
  )
}
