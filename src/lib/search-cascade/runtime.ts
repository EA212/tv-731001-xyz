/**
 * 运行时装配：把级联状态机接到真实依赖（现有 streamSearch / JSONP 联想链 / TMDb 预言机 / AI 侧车）。
 * 编排层（cascade.ts）保持零网络 import，便于离线模拟验收。
 */
import { streamSearch } from '../search-stream'
import { ensurePinyin } from '../search-rank/enhance'
import { preferencesStore } from '../prefs'
import { filterAiCandidates, requestAiTitles } from './ai'
import { createCascade, type Cascade, type CascadeDeps } from './cascade'
import { createSuggestChain } from './suggest'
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

      // AI 侧车只发原词；多源联想池仍留在 suggest.ts 的确定性深抽/规则层用，不进提示词。
      // 拼音增强供 filterAiCandidates 的读音门使用，与请求并行预热，避免拖慢快路径。
      const [response] = await Promise.all([requestAiTitles({ raw, model, signal }), ensurePinyin()])
      if (signal?.aborted) return { titles: [] }

      const titles = filterAiCandidates(raw, plan, response.titles, response.intent)
      if (response.ok) aiCache.set(cacheKey, titles)
      return { titles, intent: response.intent }
    }
  }
  return createCascade(deps)
}
