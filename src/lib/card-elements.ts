/**
 * 卡片元素开关的单一数据源。
 * 场景与元素都只在这里声明一次，设置面板、偏好存储、骨架组件全部从这里读，
 * 新增一个可开关元素只需改这个文件。
 */

/** 卡片场景，与 FilmCard 的 variant 一一对应。 */
export const CARD_SCENES = [
  { id: 'hot', label: '首页榜单' },
  { id: 'search', label: '搜索结果' },
  { id: 'similar', label: '相似推荐' },
  { id: 'library', label: '机佬片库' },
  { id: 'gems', label: '冷门佳片' },
  { id: 'actors', label: '机佬演员' }
] as const

export type CardScene = (typeof CARD_SCENES)[number]['id']

/** 可独立开关的卡片元素。key 同时是 CardSceneSettings 的字段名。 */
export const CARD_ELEMENTS = [
  { key: 'showZoom', label: '放大镜' },
  // 以下影片专属元素（评分 / 源数 / 备注 / 年份 / 地区 / 信息源数）演员卡没有对应数据，演员场景不展示这些开关
  { key: 'showScore', label: '评分', hiddenIn: ['actors'] as const },
  { key: 'showSourcesOnPoster', label: '海报源数', hiddenIn: ['actors'] as const },
  { key: 'showRemarks', label: '备注', hiddenIn: ['actors'] as const },
  { key: 'showMetaYear', label: '年份', hiddenIn: ['actors'] as const },
  { key: 'showMetaArea', label: '地区', hiddenIn: ['actors'] as const },
  { key: 'showMetaSources', label: '信息源数', hiddenIn: ['actors'] as const },
  // 冷门佳片专属：海报下方「仅 N 人评分」信息条；其它场景没有该数据，不展示这个开关
  { key: 'showVotes', label: '评分人数', scenes: ['gems'] as const }
] as const

export type CardElementKey = (typeof CARD_ELEMENTS)[number]['key']

/** 该元素开关是否属于指定场景（scenes 白名单 / hiddenIn 黑名单都未命中则全场景通用）。 */
export function cardElementApplies(element: (typeof CARD_ELEMENTS)[number], scene: CardScene): boolean {
  if ('hiddenIn' in element && (element.hiddenIn as readonly CardScene[]).includes(scene)) return false
  return !('scenes' in element) || (element.scenes as readonly CardScene[]).includes(scene)
}

export type CardSceneSettings = Record<CardElementKey, boolean>

export type CardElementsSettings = Record<CardScene, CardSceneSettings>

/** 默认全开：数据缺失时组件自己跳过渲染。 */
export const DEFAULT_CARD_SCENE_SETTINGS: CardSceneSettings = {
  showZoom: true,
  showScore: true,
  showSourcesOnPoster: true,
  showRemarks: true,
  showMetaYear: true,
  showMetaArea: true,
  showMetaSources: true,
  showVotes: true
}

export const DEFAULT_CARD_ELEMENTS: CardElementsSettings = {
  hot: { ...DEFAULT_CARD_SCENE_SETTINGS },
  search: { ...DEFAULT_CARD_SCENE_SETTINGS },
  similar: { ...DEFAULT_CARD_SCENE_SETTINGS },
  library: { ...DEFAULT_CARD_SCENE_SETTINGS },
  gems: { ...DEFAULT_CARD_SCENE_SETTINGS },
  actors: { ...DEFAULT_CARD_SCENE_SETTINGS }
}
