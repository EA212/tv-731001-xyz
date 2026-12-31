'use client'

/**
 * 名册筛选工具栏（机佬演员 · Layer 3）：结构与片库筛选条完全同款——
 * 吸顶一行摘要（当前条件 + 结果数 + 布局切换），点开是分段网格（职业 / 排序）。
 * 样式全部来自 Layer 2（ui.module.css 的 filters / filterRow / …），不重复造一套。
 */
import { useId, useState } from 'react'
import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import type { CardLayout } from '../../lib/card-layout'
import type { ActorDept } from '../../lib/actors/query'
import type { ActorSort } from '../../lib/actors/roster'
import { CardLayoutToggle } from '../ui/CardLayoutToggle'
import { SegmentedControl } from '../ui/SegmentedControl'
import ui from '../ui/ui.module.css'

const COLUMNS = 3

const DEPT_OPTIONS: { value: ActorDept; label: string }[] = [
  { value: '', label: '全部影人' },
  { value: 'acting', label: '演员' },
  { value: 'directing', label: '导演' },
  { value: 'writing', label: '编剧' },
  { value: 'crew', label: '幕后' }
]

const SORT_OPTIONS: { value: ActorSort; label: string }[] = [
  { value: 'heat', label: '按热度' },
  { value: 'name', label: '按姓名' },
  { value: 'year', label: '按出生年' }
]

export function ActorFilterBar({
  dept,
  sort,
  summary,
  note,
  layout,
  onDept,
  onSort,
  onToggleLayout
}: {
  dept: ActorDept
  sort: ActorSort
  /** 折叠态摘要：已生效的条件，不带维度名 */
  summary: string
  /** 摘要右侧小字（结果人数） */
  note: string
  layout: CardLayout
  onDept: (dept: ActorDept) => void
  onSort: (sort: ActorSort) => void
  onToggleLayout: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const bodyId = useId()
  const deptLabelId = useId()
  const sortLabelId = useId()

  return (
    <div className={ui.filters} data-pull-ignore>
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
        <CardLayoutToggle layout={layout} onToggle={onToggleLayout} />
      </div>

      {expanded && (
        <div id={bodyId} className={ui.filterBody}>
          <span id={deptLabelId} className="sr-only">职业</span>
          <SegmentedControl
            labelledBy={deptLabelId}
            value={dept}
            options={DEPT_OPTIONS}
            onChange={onDept}
            columns={COLUMNS}
          />
          <span id={sortLabelId} className="sr-only">排序</span>
          <SegmentedControl
            labelledBy={sortLabelId}
            value={sort}
            options={SORT_OPTIONS}
            onChange={onSort}
            columns={COLUMNS}
          />
        </div>
      )}
    </div>
  )
}
