/**
 * 采集站按片名即时查询：封面与影片档案共用同一份缓存。
 *
 * 与服务端 /api/vod-lookup 对应：服务端「首站命中即停」，客户端同片名只请求一次，
 * 因此同一部片不会再被「取封面」和「取简介」各扫一遍全网。
 */
import { fetchJson } from './api'
import { createCachedResource } from './cache/request-cache'
import { createLimiter } from './cache/limiter'
import type { VodFields } from './film-profile/types'

export interface VodLookupResult {
  pic: string | null
  fields: VodFields | null
}

/** 相似推荐会一次要 12 张图，限并发 2：既不让上游瞬间爆量，也不拖慢首屏。 */
const limit = createLimiter(2)

export const vodLookupResource = createCachedResource<VodLookupResult>({
  ttl: 30 * 60_000,
  maxEntries: 200,
  load: name =>
    limit(() => fetchJson<VodLookupResult>(`/api/vod-lookup?name=${encodeURIComponent(name)}`))
})
