'use client'

import { useEffect, useState } from 'react'
import { lookupVodPoster } from './poster'

/**
 * 按片名批量取图床海报。lookupVodPoster 自带缓存 / 请求合并 / TTL，
 * 本 hook 只负责组件生命周期内的竞态取消与结果回填。
 * names 用 join 后的字符串做依赖，避免每次渲染的新数组触发重取。
 */
export function useVodPosters(names: string[], enabled: boolean): Record<string, string> {
  const [map, setMap] = useState<Record<string, string>>({})
  const key = names.join('|')

  useEffect(() => {
    if (!enabled || names.length === 0) return
    const ctrl = new AbortController()
    for (const name of names) {
      lookupVodPoster(name, ctrl.signal).then(url => {
        if (url && !ctrl.signal.aborted) setMap(prev => ({ ...prev, [name]: url }))
      })
    }
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled])

  return map
}
