/** 纯数据层：分组与剧集解析都不依赖 React，便于复用与测试。 */
import { getJson } from './cache/http'
import { isBadPic } from './poster'
import { mergeVodFields } from './film-profile/from-vod'
import type { SearchResult, Group, Episode } from './types'
import type { VodFields } from './film-profile/types'

/** 详情接口原样透传采集站条目，分类字段在不同站叫法不同。 */
export interface VodDetailItem extends Partial<SearchResult> {
  vod_type_name?: string
  vod_play_url?: string
}

/**
 * 播放源解析：时效性强，一律直通不缓存。
 *
 * 线路随时可能失效，缓存一份「能点开但播不了」的地址，比多打一次请求糟糕得多。
 */
export async function fetchVodDetail(
  siteKey: string,
  vodId: string,
  signal?: AbortSignal
): Promise<VodDetailItem | null> {
  const res = await getJson<{ list?: VodDetailItem[] }>(
    `/api/detail?site_key=${encodeURIComponent(siteKey)}&id=${encodeURIComponent(vodId)}`,
    { signal }
  )
  return res.list?.[0] ?? null
}

/** 线路测速：只影响排序，直通不缓存；失败回 999 的固定哨兵值。 */
export async function probeSiteLatency(siteKey: string, signal?: AbortSignal): Promise<number> {
  try {
    const res = await getJson<{ latency?: number }>(`/api/check?key=${encodeURIComponent(siteKey)}`, {
      signal
    })
    return res.latency ?? 999
  } catch {
    return 999
  }
}

/** 采集站文本可能带 HTML（详情接口未清洗），统一压成纯文本再进档案。 */
const cleanText = (raw?: string): string | undefined => {
  if (raw == null) return undefined
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

/** 采集站原生条目 → 档案字段：搜索列表与详情响应共用同一套取字段规则。 */
export const toVodFields = (item: VodDetailItem): VodFields => ({
  year: cleanText(item.vod_year),
  score: cleanText(item.vod_score),
  class: cleanText(item.vod_class ?? item.vod_type_name),
  actor: cleanText(item.vod_actor),
  director: cleanText(item.vod_director),
  area: cleanText(item.vod_area),
  lang: cleanText(item.vod_lang),
  content: cleanText(item.vod_content),
  remarks: cleanText(item.vod_remarks)
})

/** 按片名聚合多站点结果，线路多的排前面。 */
export function groupResults(list: SearchResult[]): Group[] {
  const groups = new Map<string, Group>()
  for (const item of list) {
    let group = groups.get(item.vod_name)
    if (!group) {
      group = { name: item.vod_name, pic: item.vod_pic, sources: [] }
      groups.set(item.vod_name, group)
    }
    if (isBadPic(group.pic) && !isBadPic(item.vod_pic)) group.pic = item.vod_pic
    group.vod = mergeVodFields(group.vod, toVodFields(item))
    group.sources.push({
      site_name: item.site_name,
      site_key: item.site_key,
      vod_id: item.vod_id,
      latency: item.latency ?? 999
    })
  }
  return [...groups.values()].sort((a, b) => b.sources.length - a.sources.length)
}

/** 解析 m3u8/普通播放地址串，优先 m3u8 分组。 */
export function parseEpisodes(raw?: string): Episode[] {
  if (!raw) return []
  const sets = raw.split('$$$')
  const source = sets.find(s => s.toLowerCase().includes('m3u8')) ?? sets[0]
  return source
    .split('#')
    .map(part => {
      const [name, url] = part.split('$')
      return url ? { name, url } : { name: '正片', url: name }
    })
    .filter(ep => Boolean(ep.url))
}
