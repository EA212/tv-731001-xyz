/** 片库筛选：折叠式分段网格。复用设置面板的折叠触发器与分段框，不做横向滑动。 */
'use client'

import { useId, useState } from 'react'
import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import { AREA_OPTIONS, TYPE_GROUPS, YEAR_OPTIONS, type LibraryQuery } from '../../lib/library'
import { setCardLayout, useCardLayout } from '../../lib/prefs'
import { nextCardLayout } from '../../lib/card-layout'
import { SegmentedControl } from '../ui/SegmentedControl'
import { CardLayoutToggle } from '../ui/CardLayoutToggle'
import ui from '../ui/ui.module.css'

/** 每行三个：手机上拇指可点，又不会像横向滚动那样藏选项。 */
const COLUMNS = 3

const ALL = { value: '', label: '全部' }

interface Props {
  query: LibraryQuery
  onChange: (patch: Partial<LibraryQuery>) => void
  /** 摘要右侧的小字（数据生成时刻）；为空则不渲染。 */
  note?: string
}

/** type 归属的分组：子分类归母组，latest 自成一组。 */
function groupOf(type: string) {
  return (
    TYPE_GROUPS.find(group => group.id === type || group.types.some(item => item.id === type)) ??
    TYPE_GROUPS[0]
  )
}

/** 折叠态摘要：只列已生效的条件，不带维度名。 */
function summaryOf(query: LibraryQuery) {
  const group = groupOf(query.type)
  const typeLabel = group.types.find(item => item.id === query.type)?.label ?? group.label
  return [typeLabel, query.year, query.area].filter(Boolean).join(' · ')
}

export function FilterBar({ query, onChange, note }: Props) {
  const [expanded, setExpanded] = useState(false)
  const bodyId = useId()
  const groupsLabelId = useId()
  const typesLabelId = useId()
  const yearsLabelId = useId()
  const areasLabelId = useId()

  const group = groupOf(query.type)
  const layout = useCardLayout('library')

  /** 切分组即落到该组第一个子分类；latest 无子分类，直接用分组 id。 */
  const pickGroup = (id: string) => {
    const next = TYPE_GROUPS.find(item => item.id === id)
    if (next) onChange({ type: next.types[0]?.id ?? next.id })
  }

  return (
    <div className={ui.filters} data-pull-ignore>
      {/* 摘要行右侧直接带上布局切换，与筛选同行、不额外占行 */}
      <div className={ui.filterRow}>
        <button
          type="button"
          className={ui.filterToggle}
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => setExpanded(prev => !prev)}
        >
          <SlidersHorizontal className={ui.filterIcon} aria-hidden />
          <span className={ui.filterSummary}>{summaryOf(query)}</span>
          <ChevronDown className={ui.filterChevron} aria-hidden />
        </button>
        {/* 数据时刻：与摘要同一行的小字，说明这份片单是服务器什么时候取的 */}
        {note ? <span className={ui.filterNote}>{note}</span> : null}
        <CardLayoutToggle
          layout={layout}
          onToggle={() => setCardLayout('library', nextCardLayout(layout))}
        />
      </div>

      {expanded && (
        <div id={bodyId} className={ui.filterBody}>
          <span id={groupsLabelId} className="sr-only">分类分组</span>
          <SegmentedControl
            labelledBy={groupsLabelId}
            value={group.id}
            options={TYPE_GROUPS.map(item => ({ value: item.id, label: item.label }))}
            onChange={pickGroup}
            columns={COLUMNS}
          />

          {group.types.length > 0 && (
            <>
              <span id={typesLabelId} className="sr-only">子分类</span>
              <SegmentedControl
                labelledBy={typesLabelId}
                value={query.type}
                options={group.types.map(item => ({ value: item.id, label: item.label }))}
                onChange={type => onChange({ type })}
                columns={COLUMNS}
              />
            </>
          )}

          <span id={yearsLabelId} className="sr-only">年份</span>
          <SegmentedControl
            labelledBy={yearsLabelId}
            value={query.year}
            options={[ALL, ...YEAR_OPTIONS.map(year => ({ value: year, label: year }))]}
            onChange={year => onChange({ year })}
            columns={COLUMNS}
          />

          <span id={areasLabelId} className="sr-only">地区</span>
          <SegmentedControl
            labelledBy={areasLabelId}
            value={query.area}
            options={[ALL, ...AREA_OPTIONS.map(area => ({ value: area, label: area }))]}
            onChange={area => onChange({ area })}
            columns={COLUMNS}
          />
        </div>
      )}
    </div>
  )
}
