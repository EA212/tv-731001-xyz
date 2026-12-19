'use client'

import { useEffect, useState } from 'react'
import type { FilmDetail } from './film-detail'
import { fetchFilm } from './film-detail'

export interface FilmQuery {
  film: FilmDetail | null
  loading: boolean
  error: string
}

const EMPTY: FilmQuery = { film: null, loading: false, error: '' }

/** 会话内缓存：同一片名切走再切回不重复请求；只缓存成功结果。 */
const cache = new Map<string, FilmDetail>()

/**
 * 影片档案状态。name 为空时不发请求；每次 name 变化都会取消上一次请求，
 * 杜绝竞态与卸载后 setState。面板首次展开时才挂载本 hook，实现按需加载。
 */
export function useFilmDetail(name: string, enabled = true): FilmQuery {
  const key = name.trim()
  const active = enabled && Boolean(key)
  const [state, setState] = useState<FilmQuery>(() =>
    active ? { film: cache.get(key) ?? null, loading: !cache.has(key), error: '' } : EMPTY
  )

  useEffect(() => {
    if (!active) {
      setState(EMPTY)
      return
    }
    const hit = cache.get(key)
    if (hit) {
      setState({ film: hit, loading: false, error: '' })
      return
    }

    const ctrl = new AbortController()
    setState({ film: null, loading: true, error: '' })
    fetchFilm(key, ctrl.signal)
      .then(film => {
        cache.set(key, film)
        if (!ctrl.signal.aborted) setState({ film, loading: false, error: '' })
      })
      .catch(err => {
        if (ctrl.signal.aborted) return
        setState({ film: null, loading: false, error: err instanceof Error ? err.message : '加载失败' })
      })
    return () => ctrl.abort()
  }, [key, active])

  return state
}
