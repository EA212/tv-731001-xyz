/**
 * 采集站影片信息按片名查询：与封面共用同一份「按片名即时查询」缓存。
 *
 * 服务端首站命中即停，客户端同片名只请求一次；
 * 因此相似推荐放大层取简介时，不会为同一部片再扫一遍全网。
 */
import type { CachedResource } from '../cache/request-cache'
import { vodLookupResource } from '../vod-lookup'
import { hasVodProfile } from './from-vod'
import type { VodFields } from './types'

/** 已确认查不到时返回空对象：让调用方走既有兜底，而不是反复发起查询。 */
const ABSENT: VodFields = {}

export const vodFieldsResource: CachedResource<VodFields> = {
  peek(name) {
    const hit = vodLookupResource.peek(name)
    if (hit === undefined) return undefined
    return hit.fields && hasVodProfile(hit.fields) ? hit.fields : ABSENT
  },
  load(name) {
    return vodLookupResource
      .load(name)
      .then(result => (result.fields && hasVodProfile(result.fields) ? result.fields : ABSENT))
  },
  clear() {
    vodLookupResource.clear()
  }
}
