/**
 * 图片加载策略：
 * - progressive：先显示小图占位，大图加载完成后替换；
 * - direct：不展示小图占位，直接加载目标大图。
 */
export type ImageLoadMode = 'progressive' | 'direct'
