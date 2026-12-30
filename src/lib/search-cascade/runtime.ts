/**
 * 运行时装配：把级联状态机接到真实依赖（现有 streamSearch / JSONP 联想链 / TMDb 预言机 / AI 侧车）。
 * 编排层（cascade.ts）保持零网络 import，便于离线模拟验收。
 */
import { streamSearch } from '../search-stream'
import { ensurePinyin } from '../search-rank/enhance'
import { preferencesStore } from '../prefs'
import { filterAiCandidates, requestAiTitles } from './ai'
import { createCascade, type Cascade, type CascadeDeps } from './cascade'
import { createSuggestChain, extractSuggestionTitles } from './suggest'
import { fetchTmdbCandidates } from './tmdb-oracle'

export function createRuntimeCascade(): Cascade {
  // 会话缓存建在闭包里：随 hook 生命周期存在，不落模块级
  const suggest = createSuggestChain()
  // AI 结果缓存：只缓存「模型明确回答」的结果，按 模型 + 归一化主形 分桶；
  // 网络错误/超时/限流/无 key 不缓存；切模型自然换 key。
  const aiCache = new Map<string, string[]>()

  const deps: CascadeDeps = {
    stream: (wd, handlers) =>
      streamSearch(wd, {
        signal: handlers.signal,
        onBatch: handlers.onBatch,
        onDone: () => handlers.onDone?.()
      }),
    suggest: async raw => {
      const result = await suggest.suggest(raw)
      return { strong: result.strong, titles: result.titles }
    },
    deepSuggest: raw => suggest.deepSuggest(raw),
    oracle: (raw, signal) => fetchTmdbCandidates(raw, signal),
    aiSuggest: async (raw, plan, signal) => {
      const model = preferencesStore.get().aiModel
      const cacheKey = `${model}\u0000${plan.main}`
      const cached = aiCache.get(cacheKey)
      if (cached) return { titles: cached }

      // 联想多源池（百度/必应/360）在 t=0 已预热；这里与拼音增强并行等待，避免拖慢快路径
      const [pool] = await Promise.all([suggest.pool(raw).catch(() => [] as string[]), ensurePinyin()])
      if (signal?.aborted) return { titles: [] }

      const candidates = extractSuggestionTitles(pool)
      const response = await requestAiTitles({ raw, model, candidates, signal })
      if (signal?.aborted) return { titles: [] }

      const titles = filterAiCandidates(raw, plan, response.titles, response.intent)
      if (response.ok) aiCache.set(cacheKey, titles)
      return { titles, intent: response.intent }
    }
  }
  return createCascade(deps)
}
