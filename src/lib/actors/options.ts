/**
 * 机佬演员筛选配置（Layer 0 · 纯数据/纯函数）：筛选栏的选项文案与筛选引擎的判定口径只写这一份，
 * 视图（ActorFilterBar）与数据层（roster.filterActorRows）都从这里读，选项与判定永不漂移。
 */
import type { ActorAdult, ActorAge, ActorDept, ActorGender, ActorHeat, ActorQuery } from './query'

export interface FilterOption<T extends string> {
  value: T
  label: string
}

export const DEPT_OPTIONS: readonly FilterOption<ActorDept>[] = [
  { value: '', label: '全部影人' },
  { value: 'acting', label: '演员' },
  { value: 'directing', label: '导演' },
  { value: 'writing', label: '编剧' },
  { value: 'crew', label: '幕后' }
]

export const ADULT_OPTIONS: readonly FilterOption<ActorAdult>[] = [
  { value: '', label: '全部' },
  { value: 'no', label: '非成人' },
  { value: 'yes', label: '成人' }
]

/** 热度三档：高 = 高 / 很高 / 超高 / 顶级；中 = 中低 / 中；低 = 无 / 极低 / 低（按数据包 popTier 0..8 分档）。 */
export const HEAT_OPTIONS: readonly FilterOption<ActorHeat>[] = [
  { value: '', label: '全部' },
  { value: 'high', label: '高热度' },
  { value: 'mid', label: '中热度' },
  { value: 'low', label: '低热度' }
]

/** 年龄段：在世按今年周岁、已故按享年（忌年 − 生年）；生日未收录者不落入任何区间。 */
export const AGE_OPTIONS: readonly FilterOption<ActorAge>[] = [
  { value: '', label: '全部' },
  { value: 'u30', label: '30 以下' },
  { value: '30-44', label: '30–44' },
  { value: '45-59', label: '45–59' },
  { value: '60-74', label: '60–74' },
  { value: '75+', label: '75 以上' }
]

export const GENDER_OPTIONS: readonly FilterOption<ActorGender>[] = [
  { value: '', label: '全部' },
  { value: 'male', label: '男' },
  { value: 'female', label: '女' },
  { value: 'non_binary', label: '非二元' },
  { value: 'not_specified', label: '未标注' }
]

/* ---------------------------------------------------------------- 判定口径（筛选引擎消费） */

const HEAT_BANDS: Record<Exclude<ActorHeat, ''>, readonly [number, number]> = {
  high: [5, 8],
  mid: [3, 4],
  low: [0, 2]
}

const AGE_BANDS: Record<Exclude<ActorAge, ''>, readonly [number, number]> = {
  u30: [0, 29],
  '30-44': [30, 44],
  '45-59': [45, 59],
  '60-74': [60, 74],
  '75+': [75, 200]
}

export function heatMatches(tier: number, heat: ActorHeat): boolean {
  if (!heat) return true
  const [min, max] = HEAT_BANDS[heat]
  return tier >= min && tier <= max
}

/** age < 0 表示生日未收录：任何年龄段条件都不命中。 */
export function ageMatches(age: number, band: ActorAge): boolean {
  if (!band) return true
  if (age < 0) return false
  const [min, max] = AGE_BANDS[band]
  return age >= min && age <= max
}

export function adultMatches(adult: boolean, want: ActorAdult): boolean {
  if (!want) return true
  return (want === 'yes') === adult
}

/* ---------------------------------------------------------------- 折叠态摘要 */

function labelOf<T extends string>(options: readonly FilterOption<T>[], value: T): string {
  return options.find(option => option.value === value)?.label ?? ''
}

/** 摘要只列已生效的条件（不带维度名）；什么都没选时是「全部影人」。 */
export function actorSummary(query: ActorQuery, placeLabel: (code: string) => string): string {
  const parts: string[] = []
  if (query.adult) parts.push(labelOf(ADULT_OPTIONS, query.adult))
  if (query.heat) parts.push(labelOf(HEAT_OPTIONS, query.heat))
  if (query.age) parts.push(labelOf(AGE_OPTIONS, query.age))
  if (query.gender) parts.push(labelOf(GENDER_OPTIONS, query.gender))
  if (query.dept) parts.push(labelOf(DEPT_OPTIONS, query.dept))
  if (query.include.length > 0) parts.push(`含 ${query.include.map(placeLabel).join('、')}`)
  if (query.exclude.length > 0) parts.push(`除 ${query.exclude.map(placeLabel).join('、')}`)
  return parts.length > 0 ? parts.join(' · ') : '全部影人'
}
