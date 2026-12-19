'use client'

import { useEffect, useState } from 'react'
import type { SimilarResult } from './film-similar'
import { fetchSimilar } from './film-similar'

export interface SimilarQuery {
  result: SimilarResult | null
  loading: boolean
  error: string
}

const EMPTY: SimilarQuery = { result: null, loading: false, error: '' }

/** 会话内缓存：同一片名切走再切回不重复请求；只缓存成功结果。 */
const cache = new Map<string, SimilarResult>()

/**
 * 相似影片状态。name 为空时不发请求；每次 name 变化都会取消上一次请求，
 * 杜绝竞态与卸载后 setState。面板首次展开时才挂载本 hook，实现按需加载。
 */
export function useFilmSimilar(name: string, enabled = true): SimilarQuery {
  const key = name.trim()
  const active = enabled && Boolean(key)
  const [state, setState] = useState<SimilarQuery>(() =>
    active ? { result: cache.get(key) ?? null, loading: !cache.has(key), error: '' } : EMPTY
  )

  useEffect(() => {
    if (!active) {
      setState(EMPTY)
      return
    }
    const hit = cache.get(key)
    if (hit) {
      setState({ result: hit, loading: false, error: '' })
      return
    }

    const ctrl = new AbortController()
    setState({ result: null, loading: true, error: '' })
    fetchSimilar(key, ctrl.signal)
      .then(result => {
        cache.set(key, result)
        if (!ctrl.signal.aborted) setState({ result, loading: false, error: '' })
      })
      .catch(err => {
        if (ctrl.signal.aborted) return
        setState({ result: null, loading: false, error: err instanceof Error ? err.message : '加载失败' })
      })
    return () => ctrl.abort()
  }, [key, active])

  return state
}
