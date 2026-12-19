/**
 * 图片加载策略：
 * - progressive：先显示小图占位，大图加载完成后替换；
 * - direct：不展示小图占位，直接加载目标大图。
 */
export type ImageLoadMode = 'progressive' | 'direct'

/** 海报图源：vod 采集站图床，tmdb TMDB 海报。 */
export type ImageSource = 'vod' | 'tmdb'
