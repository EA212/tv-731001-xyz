/**
 * item 级相关过滤（纯函数）：junk 抑制与饱和计数共用同一判定。
 *
 * 采集站返回常混入两类垃圾：wd 被忽略的 junk 机（zuid 永远吐热播）与模糊站空匹配兜底。
 * 判定复用 `search-rank/signals` 的字段通道：标题字面 ≥0.3，或演职员/年份命中。
 * 关键约定：批级判定必须用**该流自己的 wd** 建查询画像（候选流 qyqx→千与千寻 才不会被原词误杀）。
 */
import type { Group, SearchResult } from '../types'
import {
  buildItemProfile,
  buildQueryProfile,
  castRelevance,
  titleRelevance,
  yearRelevance,
  type ItemProfile,
  type QueryProfile
} from '../search-rank/signals'
import { hasCjk } from './plan'

/** 标题相关度有效下限：低于此值且演职员/年份都不命中 → 判 junk。 */
export const RELEVANT_TITLE_FLOOR = 0.3

/** SearchResult 的最小组形状：字段与 groupResults 的 toVodFields 同口径。 */
function toGroup(item: SearchResult): Group {
  return {
    name: item.vod_name ?? '',
    pic: item.vod_pic ?? '',
    sources: [
      {
        site_name: item.site_name ?? '',
        site_key: item.site_key ?? '',
        vod_id: item.vod_id ?? '',
        latency: item.latency
      }
    ],
    vod: {
      year: item.vod_year,
      score: item.vod_score,
      class: item.vod_class,
      actor: item.vod_actor,
      director: item.vod_director,
      area: item.vod_area,
      lang: item.vod_lang,
      content: item.vod_content,
      remarks: item.vod_remarks
    }
  }
}

export function itemProfileOf(item: SearchResult): ItemProfile {
  return buildItemProfile(toGroup(item))
}

export function isRelevant(item: SearchResult, query: QueryProfile, profile?: ItemProfile): boolean {
  const itemProfile = profile ?? itemProfileOf(item)
  return (
    titleRelevance(query, itemProfile) >= RELEVANT_TITLE_FLOOR ||
    castRelevance(query, itemProfile) > 0 ||
    yearRelevance(query, itemProfile) > 0
  )
}

export interface BatchVerdict {
  /** 整批丢弃：CJK 流且全批零相关（拉丁流不丢，防跨语言真结果被误杀） */
  drop: boolean
  /** 批内相关条数 */
  relevant: number
  /** 批内相关条目的站点（取条目自身 site_key，缺失时回退批次 site） */
  sites: string[]
  /** 逐条是否相关（与 items 同序，供上层累加计数，避免二次计算） */
  flags: boolean[]
}

/**
 * 批级判定。
 * @param items 该批条目
 * @param wd 产出该批的那条流自己的 wd
 * @param site 批次携带的站点名（条目缺 site_key 时兜底）
 */
export function judgeBatch(items: SearchResult[], wd: string, site?: string): BatchVerdict {
  const query = buildQueryProfile(wd)
  const flags: boolean[] = []
  const sites: string[] = []
  let relevant = 0
  for (const item of items) {
    const ok = isRelevant(item, query)
    flags.push(ok)
    if (!ok) continue
    relevant += 1
    const key = item.site_key || site || ''
    if (key && !sites.includes(key)) sites.push(key)
  }
  const drop = hasCjk(wd) && relevant === 0
  return { drop, relevant, sites, flags }
}
