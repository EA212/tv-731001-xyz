'use client'

/**
 * 演员名册筛选工具栏（机佬演员 · Layer 3）：外壳、交互、样式全部来自 Layer 2 筛选框架（ui/FilterBar）——
 * 与片库筛选条同一只吸顶栏：摘要行（当前条件 + 结果数 + 排序按钮 + 布局切换）+ 展开后的维度网格。
 * 这里只声明演员的维度配置：是否成人 / 热度 / 年龄段 / 性别 / 职业 / 出生地（三态多选：不选 → 含 → 剔）。
 */
import { useMemo } from 'react'
import { ArrowDownAZ, CalendarDays, Flame } from 'lucide-react'
import type { CardLayout } from '../../lib/card-layout'
import type { ActorQuery, ActorSort } from '../../lib/actors/query'
import { ACTOR_SORT_DEFAULT_DIR } from '../../lib/actors/query'
import { countryLabel } from '../../lib/actors/format'
import { placeOptionsOf, PLACE_VISIBLE, type ActorRoster } from '../../lib/actors/roster'
import {
  ADULT_OPTIONS,
  AGE_OPTIONS,
  DEPT_OPTIONS,
  GENDER_OPTIONS,
  HEAT_OPTIONS,
  actorSummary
} from '../../lib/actors/options'
import { CardLayoutToggle } from '../ui/CardLayoutToggle'
import { FilterBar, FilterChoice, FilterTriState } from '../ui/FilterBar'
import { SearchButton } from '../ui/SearchBar'
import { SortButtons, type SortChoice } from '../ui/SortButtons'

/** 与片库筛选一致：每行三个，手机上拇指可点。 */
const COLUMNS = 3

/** 排序图标按钮：顺序固定在布局切换（打横 / 打竖）左边；默认按热度，再点当前项切升序 / 降序。 */
const SORT_CHOICES: readonly SortChoice<ActorSort>[] = [
  { value: 'heat', label: '按热度', icon: <Flame aria-hidden /> },
  { value: 'name', label: '按姓名 A–Z', icon: <ArrowDownAZ aria-hidden /> },
  { value: 'year', label: '按出生年', icon: <CalendarDays aria-hidden /> }
]

interface Props {
  query: ActorQuery
  roster: ActorRoster
  /** 当前筛选结果人数（摘要右侧小字） */
  resultCount: number
  layout: CardLayout
  onQuery: (patch: Partial<ActorQuery>) => void
  onToggleLayout: () => void
  /** 布局切换按钮左侧的放大镜：打开演员搜索层（搜索对象 = 演员，外壳复用 SearchLayer） */
  onSearch: () => void
}

export function ActorFilterBar({
  query,
  roster,
  resultCount,
  layout,
  onQuery,
  onToggleLayout,
  onSearch
}: Props) {
  const places = useMemo(() => placeOptionsOf(roster), [roster])
  const summary = actorSummary(query, countryLabel)

  /** 点已激活的排序项 → 正序 / 倒序互换；点其它项 → 切到该项并回到它的默认方向。 */
  const pickSort = (value: ActorSort) => {
    if (value === query.sort) {
      onQuery({ sort: value, dir: query.dir === 'asc' ? 'desc' : 'asc' })
    } else {
      onQuery({ sort: value, dir: ACTOR_SORT_DEFAULT_DIR[value] })
    }
  }

  return (
    <FilterBar
      testId="actors-filters"
      summary={summary}
      note={`${resultCount.toLocaleString()} 位`}
      actions={
        <>
          <SortButtons
            value={query.sort}
            direction={query.dir}
            options={SORT_CHOICES}
            onPick={pickSort}
            label="演员排序方式"
          />
          <SearchButton size="sm" onClick={onSearch} label="搜索演员" />
          <CardLayoutToggle layout={layout} onToggle={onToggleLayout} />
        </>
      }
    >
      <FilterChoice
        label="是否成人"
        value={query.adult}
        options={ADULT_OPTIONS}
        onChange={adult => onQuery({ adult })}
        columns={COLUMNS}
      />

      <FilterChoice
        label="热度"
        value={query.heat}
        options={HEAT_OPTIONS}
        onChange={heat => onQuery({ heat })}
        columns={COLUMNS}
      />

      <FilterChoice
        label="年龄段"
        value={query.age}
        options={AGE_OPTIONS}
        onChange={age => onQuery({ age })}
        columns={COLUMNS}
      />

      <FilterChoice
        label="性别"
        value={query.gender}
        options={GENDER_OPTIONS}
        onChange={gender => onQuery({ gender })}
        columns={COLUMNS}
      />

      <FilterChoice
        label="职业"
        value={query.dept}
        options={DEPT_OPTIONS}
        onChange={dept => onQuery({ dept })}
        columns={COLUMNS}
      />

      <FilterTriState
        label="出生地"
        hint="点一下只看此地（可多选，取并集）· 再点打叉剔除 · 再点恢复不选"
        options={places}
        included={query.include}
        excluded={query.exclude}
        onChange={({ include, exclude }) => onQuery({ include, exclude })}
        columns={COLUMNS}
        limit={PLACE_VISIBLE}
      />
    </FilterBar>
  )
}
