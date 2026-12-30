/** 搜索查询改写级联：对外只暴露这一扇门（规划 → 相关过滤 → 波次编排 → 候选层）。 */
export {
  createCascade,
  SETTLE_MS,
  MIN_WAVE1_MS,
  IDLE_MS,
  WAVE2_MIN_MS,
  WAVE2_CAP_MS,
  WAVE2_WAIT_MS,
  DEEP_WAIT_MS,
  RELEVANT_MIN,
  SITE_MIN,
  VARIANT_BUDGET,
  CANDIDATE_BUDGET,
  AI_WAIT_MS,
  AI_CANDIDATE_BUDGET
} from './cascade'
export type {
  Cascade,
  CascadeAiSuggestion,
  CascadeDeps,
  CascadeEvents,
  CascadeStats,
  CascadeSuggestion,
  CascadeTimers,
  StreamHandlers
} from './cascade'
export { createRuntimeCascade } from './runtime'
export { buildQueryPlan, normalizeQueryWd, parseSeason, stripQueryNoise, hasCjk } from './plan'
export type { QueryHints, QueryPlan, QueryVariant, SeasonInfo, VariantKind } from './plan'
export { isRelevant, judgeBatch, itemProfileOf, RELEVANT_TITLE_FLOOR } from './relevance'
export type { BatchVerdict } from './relevance'
export { createJsonpLoader } from './jsonp'
export type { JsonpLoadOptions, JsonpLoader } from './jsonp'
export {
  buildDeepProbeQueries,
  createSuggestChain,
  DEEP_CANDIDATE_MAX,
  DEEP_PROBE_SUFFIXES,
  extractDeepStrong,
  extractPrefixCorrection,
  extractPrefixCorrections,
  extractSuggestionTitles,
  pickDeepCorrections,
  pickSuggestCandidates,
  pickTitleCandidates,
  SUGGEST_ENGINES,
  SUGGEST_LONG_TAIL
} from './suggest'
export type {
  DeepCandidate,
  SuggestChain,
  SuggestChainOptions,
  SuggestEngine,
  SuggestPick,
  SuggestResult
} from './suggest'
export { canonicalTitle, parseTmdbCandidates } from './tmdb-parse'
export type { TmdbKnownFor, TmdbSearchItem, TmdbSearchPayload } from './tmdb-parse'
export { fetchTmdbCandidates } from './tmdb-oracle'
