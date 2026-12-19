/**
 * 采集站影片信息按片名查询：复用搜索结果缓存，供没有原生字段的场景（相似推荐放大层）使用。
 */
import { createCachedResource } from '../cache/request-cache'
import { filmSearchResource } from '../search-query'
import type { SearchResult } from '../types'
import { hasVodProfile } from './from-vod'
import type { VodFields } from './types'

const TTL = 30 * 60_000

const toFields = (item: SearchResult): VodFields => ({
  year: item.vod_year,
  score: item.vod_score,
  class: item.vod_class,
  actor: item.vod_actor,
  director: item.vod_director,
  area: item.vod_area,
  lang: item.vod_lang,
  content: item.vod_content,
  remarks: item.vod_remarks
})

export const vodFieldsResource = createCachedResource<VodFields | null>({
  ttl: TTL,
  maxEntries: 200,
  load: async name => {
    const data = await filmSearchResource.load(name)
    const list = data.list ?? []
    const ordered = [
      ...list.filter(item => item.vod_name === name),
      ...list.filter(item => item.vod_name !== name)
    ]
    for (const item of ordered) {
      const fields = toFields(item)
      if (hasVodProfile(fields)) return fields
    }
    return null
  }
})
