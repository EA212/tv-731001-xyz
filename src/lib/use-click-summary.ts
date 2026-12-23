'use client'

/**
 * 点击内参统计消费 hook：站内点击率监控的唯一取数入口。
 * 只做「查询对象 → 缓存键」的归一，加载、回退、落盘全交给缓存层（与其它资源一致）。
 */
import { useMemo } from 'react'
import { RESOURCES } from './cache/registry'
import { buildClickSummaryKey, type ClickSummaryQuery } from './click-stats'
import { useResource } from './use-resource'

export function useClickSummary(
  { kind = '', days, limit }: ClickSummaryQuery = {},
  enabled = true
) {
  const key = useMemo(
    () => buildClickSummaryKey({ kind, days, limit }),
    [kind, days, limit]
  )
  return useResource(RESOURCES.clicksSummary, key, enabled)
}
