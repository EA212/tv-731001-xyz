/** 片库筛选：折叠式分段网格。外壳与维度组来自 Layer 2 筛选框架（ui/FilterBar），这里只声明片库的维度配置。 */
'use client'

import { AREA_OPTIONS, TYPE_GROUPS, YEAR_OPTIONS, type LibraryQuery } from '../../lib/library'
import { setCardLayout, useCardLayout } from '../../lib/prefs'
import { nextCardLayout } from '../../lib/card-layout'
import { CardLayoutToggle } from '../ui/CardLayoutToggle'
import { FilterBar as FilterBarFrame, FilterChoice } from '../ui/FilterBar'
import { SearchButton } from '../ui/SearchBar'

/** 每行三个：手机上拇指可点，又不会像横向滚动那样藏选项。 */
const COLUMNS = 3

const ALL = { value: '', label: '全部' }

interface Props {
  query: LibraryQuery
  onChange: (patch: Partial<LibraryQuery>) => void
  /** 摘要右侧的小字（数据生成时刻）；为空则不渲染。 */
  note?: string
  /** 布局切换按钮左侧的放大镜：打开全局搜索层（搜索影片） */
  onSearch: () => void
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

export function FilterBar({ query, onChange, note, onSearch }: Props) {
  const group = groupOf(query.type)
  const layout = useCardLayout('library')

  /** 切分组即落到该组第一个子分类；latest 无子分类，直接用分组 id。 */
  const pickGroup = (id: string) => {
    const next = TYPE_GROUPS.find(item => item.id === id)
    if (next) onChange({ type: next.types[0]?.id ?? next.id })
  }

  return (
    <FilterBarFrame
      summary={summaryOf(query)}
      note={note}
      actions={
        <>
          <SearchButton size="sm" onClick={onSearch} label="搜索影片" />
          <CardLayoutToggle
            layout={layout}
            onToggle={() => setCardLayout('library', nextCardLayout(layout))}
          />
        </>
      }
    >
      <FilterChoice
        label="分类分组"
        value={group.id}
        options={TYPE_GROUPS.map(item => ({ value: item.id, label: item.label }))}
        onChange={pickGroup}
        columns={COLUMNS}
      />

      {group.types.length > 0 && (
        <FilterChoice
          label="子分类"
          value={query.type}
          options={group.types.map(item => ({ value: item.id, label: item.label }))}
          onChange={type => onChange({ type })}
          columns={COLUMNS}
        />
      )}

      <FilterChoice
        label="年份"
        value={query.year}
        options={[ALL, ...YEAR_OPTIONS.map(year => ({ value: year, label: year }))]}
        onChange={year => onChange({ year })}
        columns={COLUMNS}
      />

      <FilterChoice
        label="地区"
        value={query.area}
        options={[ALL, ...AREA_OPTIONS.map(area => ({ value: area, label: area }))]}
        onChange={area => onChange({ area })}
        columns={COLUMNS}
      />
    </FilterBarFrame>
  )
}
