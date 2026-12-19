'use client'

import { useEffect, useState } from 'react'
import type { CachedResource } from './cache/request-cache'

export interface CachedQuery<T> {
  data: T | null
  loading: boolean
  error: string
}

const EMPTY = { data: null, loading: false, error: '' }

interface InternalState<T> extends CachedQuery<T> {
  key: string
}

/**
 * 基于共享缓存的查询 hook：命中缓存立即返回，未命中才发起请求；
 * 组件卸载或参数变化只取消结果回填，不中断共享请求。
 */
export function useCachedQuery<T>(
  resource: CachedResource<T>,
  key: string,
  enabled = true
): CachedQuery<T> {
  const normalized = key.trim()
  const active = enabled && Boolean(normalized)
  const cached = active ? resource.peek(normalized) : undefined
  const [state, setState] = useState<InternalState<T>>({ key: '', ...EMPTY })

  useEffect(() => {
    if (!active) {
      setState({ key: '', ...EMPTY })
      return
    }
    const hit = resource.peek(normalized)
    if (hit !== undefined) {
      setState({ key: normalized, data: hit, loading: false, error: '' })
      return
    }

    setState({ key: normalized, data: null, loading: true, error: '' })
    let cancelled = false
    resource
      .load(normalized)
      .then(data => {
        if (!cancelled) setState({ key: normalized, data, loading: false, error: '' })
      })
      .catch(err => {
        if (cancelled) return
        setState({
          key: normalized,
          data: null,
          loading: false,
          error: err instanceof Error ? err.message : '加载失败'
        })
      })
    return () => {
      cancelled = true
    }
  }, [resource, normalized, active])

  if (!active) return EMPTY
  if (cached !== undefined) return { data: cached, loading: false, error: '' }
  if (state.key !== normalized) return { data: null, loading: true, error: '' }
  return { data: state.data, loading: state.loading, error: state.error }
}
