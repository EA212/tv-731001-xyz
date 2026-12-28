'use client'

/**
 * 机佬影展栏目清单（Layer 3 场景注册表）：
 * 封面墙的排列顺序、封面分组、刊头标题与导语都只在这里改；新增栏目 = 加一条 + 写一个栏目组件。
 */
import type { ComponentType } from 'react'
import { BriefColumn, RadarColumn, TonightColumn } from './NewsColumns'
import { ImdbColumn, OnDemandColumn, RatingsColumn } from './VerdictColumns'
import { CollectionColumn, GemsColumn, ProfileColumn } from './CuratedColumns'
import { MyRoomColumn } from './MyRoomColumn'
import type { ColumnProps, PillTone } from './primitives'

/** 封面分组：沿用各栏目注释里 A 新闻 / B 口碑 / C 策展 / D 个人四组划分，只决定封面上的分组徽标与色调。 */
export type ExpoGroup = 'news' | 'verdict' | 'curated' | 'mine'

export const EXPO_GROUPS: Record<ExpoGroup, { label: string; tone: PillTone }> = {
  news: { label: '新闻', tone: 'accent' },
  verdict: { label: '口碑', tone: 'green' },
  curated: { label: '策展', tone: 'warn' },
  mine: { label: '个人', tone: 'plain' }
}

/** 封面墙刊头：总标题与本期导语。 */
export const EXPO_MASTHEAD = {
  title: '机佬影展',
  lede: '十档栏目，每天一刊。挑一张封面翻进去，看今天的片单、口碑与冷门。'
}

export interface ExpoColumn {
  id: string
  /** 封面卡与内页上的短名 */
  tab: string
  /** 内页大标题 */
  title: string
  /** 封面与内页导语（一句话说明这栏讲什么） */
  lede: string
  /** 封面墙分组 */
  group: ExpoGroup
  Component: ComponentType<ColumnProps>
}

export const EXPO_COLUMNS: ExpoColumn[] = [
  {
    id: 'brief',
    tab: '今日风向',
    title: '今日风向',
    group: 'news',
    lede: '不报单榜，报交叉：同一部片同时登上几个榜，才是今天的头条。',
    Component: BriefColumn
  },
  {
    id: 'radar',
    tab: '榜单雷达',
    title: '榜单雷达 · 昨日第几',
    group: 'news',
    lede: '新闻里最值钱的是变化：谁新上榜、谁一夜飙升、谁悄悄连榜。',
    Component: RadarColumn
  },
  {
    id: 'tonight',
    tab: '今晚播出',
    title: '今晚播出 · 追剧值班表',
    group: 'news',
    lede: '今晚播什么、哪些未播先热、哪些正在热播——追剧人的排班表。',
    Component: TonightColumn
  },
  {
    id: 'ratings',
    tab: '四种分数',
    title: '四个世界，四种分数',
    group: 'verdict',
    lede: '同一部片在 TMDb、豆瓣、IMDb、烂番茄、Metacritic 各拿几分？分歧最大的先看。',
    Component: RatingsColumn
  },
  {
    id: 'ondemand',
    tab: '可播热度',
    title: '可播热度周报',
    group: 'verdict',
    lede: '热度是虚的，点开能播才是真的：跨站线路数、更新进度、最新入库。',
    Component: OnDemandColumn
  },
  {
    id: 'imdb',
    tab: 'IMDb 影史榜',
    title: 'IMDb 174 万条评分里的影史榜',
    group: 'verdict',
    lede: '贝叶斯加权，把「票数不多但 8 分以上」和真正的影史经典放在同一把尺子上。',
    Component: ImdbColumn
  },
  {
    id: 'profile',
    tab: '人物特稿',
    title: '人物特稿 · 今日主创',
    group: 'curated',
    lede: '从今天最热的电影里请出一位主创：必看 5 部、被低估 3 部、再挖 1 部冷门。',
    Component: ProfileColumn
  },
  {
    id: 'collection',
    tab: '系列补完',
    title: '系列片补完计划',
    group: 'curated',
    lede: '今日热门带出的一个系列：按上映顺序排好，标出口碑最佳与垫底的那部。',
    Component: CollectionColumn
  },
  {
    id: 'gems',
    tab: '冷门佳片',
    title: '冷门佳片抢救室',
    group: 'curated',
    lede: '每天一个母题，只推票数不多、分数很硬的片——票少不等于差。',
    Component: GemsColumn
  },
  {
    id: 'myroom',
    tab: '我的放映室',
    title: '我的放映室',
    group: 'mine',
    lede: '你的观看时长、常走站点、收藏片单与搜索足迹，汇成一份私人观影报告。',
    Component: MyRoomColumn
  }
]

/** URL 里的 col 只认清单内的 id，其余一律回落到封面墙（返回 null）。 */
export function resolveExpoColumn(id: string | null | undefined): ExpoColumn | null {
  return EXPO_COLUMNS.find(column => column.id === id) ?? null
}
