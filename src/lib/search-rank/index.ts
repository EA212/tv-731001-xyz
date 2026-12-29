/** 搜索相关度：归一化 → 多信号打分 → 稳定重排。对外只暴露这一扇门。 */
export { normalizeTitle, titleKey, sameTitle } from './normalize'
export { ensureEnhancers, normalizationVersion } from './enhance'
export { createRanker, DEFAULT_WEIGHTS } from './ranker'
export type { Ranker, RankWeights } from './ranker'
