/** 筛选栏：类型（分组）/ 年份 / 地区三行吸顶 chip，行内横向滚动。 */
'use client'

import { AREA_OPTIONS, TYPE_GROUPS, YEAR_OPTIONS, type LibraryQuery } from '../../lib/library'
import s from './library.module.css'

interface Props {
  query: LibraryQuery
  onChange: (patch: Partial<LibraryQuery>) => void
}

function Chip({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" className={s.chip} data-on={on ? '' : undefined} aria-pressed={on} onClick={onClick}>
      {label}
    </button>
  )
}

export function FilterBar({ query, onChange }: Props) {
  return (
    <div className={s.filters} role="group" aria-label="片库筛选">
      <div className={s.chipRow}>
        <span className={s.rowLabel}>类型</span>
        {TYPE_GROUPS.map(group => (
          <span key={group.id} style={{ display: 'contents' }}>
            {group.types.length === 0 ? (
              <Chip label={group.label} on={query.type === group.id} onClick={() => onChange({ type: group.id })} />
            ) : (
              group.types.map(type => (
                <Chip key={type.id} label={type.label} on={query.type === type.id} onClick={() => onChange({ type: type.id })} />
              ))
            )}
          </span>
        ))}
      </div>
      <div className={s.chipRow}>
        <span className={s.rowLabel}>年份</span>
        <Chip label="全部" on={!query.year} onClick={() => onChange({ year: '' })} />
        {YEAR_OPTIONS.map(year => (
          <Chip key={year} label={year} on={query.year === year} onClick={() => onChange({ year })} />
        ))}
      </div>
      <div className={s.chipRow}>
        <span className={s.rowLabel}>地区</span>
        <Chip label="全部" on={!query.area} onClick={() => onChange({ area: '' })} />
        {AREA_OPTIONS.map(area => (
          <Chip key={area} label={area} on={query.area === area} onClick={() => onChange({ area })} />
        ))}
      </div>
    </div>
  )
}
