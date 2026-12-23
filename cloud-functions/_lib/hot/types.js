/**
 * 热榜公共契约（Layer 2）。
 *
 * 所有数据源（TMDb / 豆瓣 / 采集站 / RSSHub / 后续新源）都归一化到同一个 HotItem，
 * 再由 collect.js 汇总、snapshot.js 落库。视图层只认 HotItem，不感知来源。
 *
 * 字段说明：
 * - rank      榜单内序号（1 起）
 * - id        外部稳定 id（TMDb id / 豆瓣 id / 采集站 vod_id）；没有则为 ''
 * - title     片名
 * - mediaType 'movie' | 'tv' | ''（无法判定时留空）
 * - year      年份字符串（'' 表示未知）
 * - poster    海报 URL（'' 表示无）
 * - score     0-10 浮点（0 表示无）
 * - heat      原始热度计数（采集站 hits 等；无则为 0，仅用于调试与二次排序）
 * - source    来源标记（tmdb / douban / vod / imdb / ...）
 * - url       跳转或详情页地址（可选）
 */

/** 统一热榜条目。 */
export function normalizeItem(item) {
  return {
    rank: Number(item?.rank) || 0,
    id: String(item?.id ?? ''),
    title: String(item?.title ?? '').replace(/\s+/g, ' ').trim(),
    mediaType: item?.mediaType ?? '',
    year: String(item?.year ?? ''),
    poster: item?.poster ?? '',
    score: Number(item?.score) || 0,
    heat: Number(item?.heat) || 0,
    source: item?.source ?? '',
    url: item?.url ?? ''
  }
}

/** 由榜单条目数组生成统一 payload 片段。 */
export function makeList(items, { limit = 30 } = {}) {
  return (Array.isArray(items) ? items : []).slice(0, limit).map(normalizeItem).filter(it => it.title)
}

/** 统一快照 payload 结构。 */
export function makeSnapshotPayload(source, generatedAt, items) {
  return { source, generatedAt, items }
}
