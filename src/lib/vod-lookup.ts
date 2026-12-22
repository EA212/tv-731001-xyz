/**
 * 采集站按片名即时查询的响应契约：封面与影片档案共用同一份数据。
 *
 * 与服务端 /api/vod-lookup 对应：服务端「首站命中即停」，客户端同片名只请求一次，
 * 因此同一部片不会再被「取封面」和「取简介」各扫一遍全网。
 */
import type { VodFields } from './film-profile/types'

export interface VodLookupResult {
  pic: string | null
  fields: VodFields | null
}
