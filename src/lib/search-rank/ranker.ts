import type { Group } from '../types'
import { normalizationVersion } from './enhance'
import {
  buildItemProfile,
  buildQueryProfile,
  castRelevance,
  metaRelevance,
  pinyinRelevance,
  seasonRelevance,
  titleRelevance,
  yearRelevance,
  type ItemProfile,
  type QueryProfile
} from './signals'

/**
 * 搜索重排器：在采集站返回的「无状态、无排序、无相关性」原始结果之上，
 * 按归一化后的多信号相关度做稳定排序。
 *
 * 设计约定：
 *  - 工厂而非模块单例：候选画像缓存挂在实例闭包里，不落模块级 Map（符合缓存审计）；
 *  - 稳定排序：同分保持传入顺序（分组层已按线路数降序，等同于可信度兜底）；
 *  - 只在真有点击价值时计算：空查询 / 少于 2 组直接原样返回。
 */

/** 各加分通道权重：标题字面分是主体（权重 1），其余为加分项，最终截到 1。 */
export interface RankWeights {
  pinyin: number
  cast: number
  year: number
  season: number
  meta: number
}

export const DEFAULT_WEIGHTS: RankWeights = {
  pinyin: 0.32,
  cast: 0.34,
  year: 0.12,
  season: 0.3,
  meta: 0.06
}

export interface Ranker {
  /** 按相关度稳定重排：同分保持传入顺序。 */
  rank(groups: Group[], query: string): Group[]
  clear(): void
}

/** 候选画像缓存上限：一次查询几百组，跨查询复用；超限整体清空防泄漏。 */
const MAX_CACHE = 2048

export function createRanker(overrides: Partial<RankWeights> = {}): Ranker {
  const weights: RankWeights = { ...DEFAULT_WEIGHTS, ...overrides }
  const cache = new Map<string, ItemProfile>()
  let cachedVersion = -1

  const profileOf = (group: Group): ItemProfile => {
    const signature = profileSignature(group)
    const hit = cache.get(signature)
    if (hit) return hit
    if (cache.size >= MAX_CACHE) cache.clear()
    const profile = buildItemProfile(group)
    cache.set(signature, profile)
    return profile
  }

  return {
    rank(groups: Group[], query: string): Group[] {
      const profile = buildQueryProfile(query)
      if (!profile.key || groups.length < 2) return groups

      // 归一化增强器（繁简/拼音）就绪后版本号变化：旧画像作废重算
      const version = normalizationVersion()
      if (version !== cachedVersion) {
        cache.clear()
        cachedVersion = version
      }

      const scored = groups.map(group => ({
        group,
        score: scoreGroup(profile, profileOf(group), weights)
      }))
      scored.sort((a, b) => b.score - a.score)
      return scored.map(entry => entry.group)
    },
    clear() {
      cache.clear()
    }
  }
}

function scoreGroup(query: QueryProfile, item: ItemProfile, weights: RankWeights): number {
  const score =
    titleRelevance(query, item) +
    weights.pinyin * pinyinRelevance(query, item) +
    weights.cast * castRelevance(query, item) +
    weights.year * yearRelevance(query, item) +
    weights.season * seasonRelevance(query, item) +
    weights.meta * metaRelevance(query, item)
  return Math.min(1, score)
}

/** 片名 + 会随流式批次合并变化的字段：字段补齐后签名变化自动重建画像。 */
function profileSignature(group: Group): string {
  const vod = group.vod
  return [
    group.name,
    vod?.actor ?? '',
    vod?.director ?? '',
    vod?.class ?? '',
    vod?.remarks ?? '',
    vod?.year ?? ''
  ].join('\u0001')
}
