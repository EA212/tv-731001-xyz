/**
 * 运行时装配：把级联状态机接到真实依赖（现有 streamSearch / JSONP 联想链 / TMDb 预言机）。
 * 编排层（cascade.ts）保持零网络 import，便于离线模拟验收。
 */
import { streamSearch } from '../search-stream'
import { createCascade, type Cascade, type CascadeDeps } from './cascade'
import { createSuggestChain } from './suggest'
import { fetchTmdbCandidates } from './tmdb-oracle'

export function createRuntimeCascade(): Cascade {
  // 会话缓存（联想同词只发一次）建在闭包里：随 hook 生命周期存在，不落模块级
  const suggest = createSuggestChain()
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
    oracle: (raw, signal) => fetchTmdbCandidates(raw, signal)
  }
  return createCascade(deps)
}
