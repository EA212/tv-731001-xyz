import type { CardScene } from './card-elements'

/**
 * 卡片布局模式的单一数据源：四个场景各自独立记忆，默认保持原来的网格 / 竖版卡片。
 * - grid：现有网格（榜单为横滑行），卡片为竖版（海报在上、信息在下）；
 * - list：每行一张横屏卡片——左海报占 1 份、右详情占 2 份，详情过多时右列内部滚动。
 */
export type CardLayout = 'grid' | 'list'

export type CardLayouts = Record<CardScene, CardLayout>

export const DEFAULT_CARD_LAYOUTS: CardLayouts = {
  hot: 'grid',
  search: 'grid',
  similar: 'grid',
  library: 'grid',
  gems: 'grid',
  actors: 'grid'
}

/**
 * 首页四个榜单：卡片布局按榜单各自记忆，点某个榜单的切换按钮只改它自己，
 * 不会把同页其它榜单一起改掉。
 */
export const HOT_SECTION_KEYS = ['movie', 'tv', 'cn', 'krjp'] as const

export type HotSectionKey = (typeof HOT_SECTION_KEYS)[number]

export type HotSectionLayouts = Record<HotSectionKey, CardLayout>

export const DEFAULT_HOT_SECTION_LAYOUTS: HotSectionLayouts = {
  movie: 'grid',
  tv: 'grid',
  cn: 'grid',
  krjp: 'grid'
}

export function isCardLayout(value: unknown): value is CardLayout {
  return value === 'grid' || value === 'list'
}

/** 切换后的下一个布局。 */
export function nextCardLayout(layout: CardLayout): CardLayout {
  return layout === 'grid' ? 'list' : 'grid'
}
