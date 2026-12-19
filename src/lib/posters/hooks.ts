'use client'

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { ImageSource } from '../image-loading/types'
import {
  getPoster,
  loadPoster,
  subscribePoster,
  type PosterValue
} from './store'

/** 单个片名的海报状态：同步读仓库，缺失时按需加载。 */
export function usePosterSource(
  name: string,
  source: ImageSource,
  enabled = true
): PosterValue {
  const subscribe = useCallback(
    (onChange: () => void) =>
      name ? subscribePoster(name, source, onChange) : () => {},
    [name, source]
  )
  const value = useSyncExternalStore(
    subscribe,
    () => (name ? getPoster(name, source) : undefined),
    () => undefined
  )

  useEffect(() => {
    if (!enabled || !name || value !== undefined) return
    void loadPoster(name, source)
  }, [enabled, name, source, value])

  return value
}

/** 批量片名的海报映射：用于相似推荐等一次渲染多张卡片的场景。 */
export function usePosterMap(
  names: readonly string[],
  source: ImageSource,
  enabled: boolean
): Record<string, PosterValue> {
  const namesKey = JSON.stringify(names)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (names.length === 0) return
    const bump = () => setVersion(current => current + 1)
    const unsubscribes = names.map(name => subscribePoster(name, source, bump))
    if (enabled) {
      for (const name of names) {
        if (name && getPoster(name, source) === undefined) void loadPoster(name, source)
      }
    }
    return () => unsubscribes.forEach(unsubscribe => unsubscribe())
    // names 由 namesKey 表达，避免数组引用变化触发重复订阅。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [namesKey, source, enabled])

  return useMemo(() => {
    const map: Record<string, PosterValue> = {}
    for (const name of names) map[name] = getPoster(name, source)
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [namesKey, source, version])
}
