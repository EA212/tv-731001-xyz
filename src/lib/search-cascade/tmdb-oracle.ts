/**
 * TMDb 预言机适配器：复用现有 tmdb 通道（buildTmdbUrl + cache/http.getJson），
 * 与 registry.ts 的 tmdbPosterProvider 同一条出口（服务端/代理持密钥，不新增后端）。
 */
import { getJson } from '../cache/http'
import { buildTmdbUrl } from '../tmdb'
import { parseTmdbCandidates, type TmdbSearchPayload } from './tmdb-parse'

const TMDB_TIMEOUT_MS = 800

/** 失败/超时/取消一律静默返回空数组（不阻塞其它路径，不弹错）。 */
export async function fetchTmdbCandidates(raw: string, signal?: AbortSignal, timeoutMs = TMDB_TIMEOUT_MS): Promise<string[]> {
  try {
    // 注意：禁止打印该 URL（含 api_key）
    const data = await getJson<TmdbSearchPayload>(
      buildTmdbUrl('/search/multi', { query: raw, language: 'zh-CN', page: '1' }),
      { signal, timeout: timeoutMs }
    )
    return parseTmdbCandidates(raw, data)
  } catch {
    return []
  }
}
