'use client'

import { useCallback, useSyncExternalStore } from 'react'

/**
 * 极小的 localStorage 状态容器。
 *
 * 设计要点（与常见"随手 setItem"写法的区别）：
 * 1. 单实例 + 快照缓存：getSnapshot 必须返回稳定引用，否则 useSyncExternalStore 会死循环。
 * 2. 版本信封：结构升级时旧数据直接丢弃，绝不把脏数据渲染进组件。
 * 3. 全链路容错：隐私模式、禁用存储、配额超限、JSON 损坏都不抛错，降级为内存态。
 * 4. 跨标签页同步：监听 storage 事件，另一个标签页写入后本页立即刷新。
 */

interface Envelope<T> {
  v: number
  data: T
}

export interface StoredStateOptions<T> {
  key: string
  version: number
  fallback: T
  /** 把任意来源的 JSON 收敛成合法状态；返回 null 表示丢弃。 */
  sanitize: (value: unknown) => T | null
}

export interface StoredState<T> {
  get: () => T
  set: (update: T | ((prev: T) => T)) => void
  subscribe: (listener: () => void) => () => void
  reset: () => void
}

export function createStoredState<T>({ key, version, fallback, sanitize }: StoredStateOptions<T>): StoredState<T> {
  const listeners = new Set<() => void>()
  let cache: T | null = null
  let crossTabBound = false
  let quotaWarned = false

  const notify = () => {
    listeners.forEach(listener => listener())
  }

  function onStorage(event: StorageEvent) {
    if (event.key !== null && event.key !== key) return
    cache = null
    notify()
  }

  const read = (): T => {
    if (cache !== null) return cache
    let next = fallback
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(key)
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<Envelope<unknown>> | null
          if (parsed && parsed.v === version) {
            const data = sanitize(parsed.data)
            if (data !== null) next = data
          }
        }
      } catch {
        // 存储被禁用或数据损坏：回落默认值，不阻塞首屏。
      }
    }
    cache = next
    return next
  }

  const persist = (value: T) => {
    if (typeof window === 'undefined') return
    try {
      const envelope: Envelope<T> = { v: version, data: value }
      window.localStorage.setItem(key, JSON.stringify(envelope))
    } catch {
      if (!quotaWarned) {
        quotaWarned = true
        console.warn(`[storage] 写入失败，本次会话仅保留内存状态：${key}`)
      }
    }
  }

  const set = (update: T | ((prev: T) => T)) => {
    const prev = read()
    const next = typeof update === 'function' ? (update as (prev: T) => T)(prev) : update
    if (Object.is(next, prev)) return
    cache = next
    persist(next)
    notify()
  }

  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    if (!crossTabBound && typeof window !== 'undefined') {
      crossTabBound = true
      window.addEventListener('storage', onStorage)
    }
    return () => {
      listeners.delete(listener)
    }
  }

  return { get: read, set, subscribe, reset: () => set(() => fallback) }
}

export function useStoredState<T>(store: StoredState<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}

/**
 * 带选择器的订阅：选择器必须返回原始值（或在状态未变时保持同一引用），
 * 这样高频写入（如播放进度）不会把整个页面拖进无意义的重渲染。
 */
export function useStoredSelector<T, S>(store: StoredState<T>, selector: (state: T) => S): S {
  const getSnapshot = useCallback(() => selector(store.get()), [store, selector])
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot)
}
