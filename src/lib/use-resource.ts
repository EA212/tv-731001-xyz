'use client'

/**
 * 资源消费 hook：视图层唯一的取数入口。
 *
 * 与内核的分工：
 * - 内核负责「什么时候打上游、要不要回退、怎么落盘」；
 * - 这里只负责「把内核状态映射成渲染所需的三态」，并订阅内核的后续更新
 *   （别的组件先加载完、后台刷新完成都会推送过来）。
 *
 * 刻意不传 AbortSignal：组件卸载不得打断别人正在共享的请求。
 */
import { useEffect, useState } from 'react'
import type { CacheResult, Resource, Snapshot } from './cache'

const IDLE_SNAPSHOT: Snapshot<never> = { data: undefined, state: 'miss' }
const EMPTY_RESULT: CacheResult<never> = { data: null, state: 'miss', loading: false, error: '' }

interface Status {
  key: string
  loading: boolean
  error: string
}

const IDLE_STATUS: Status = { key: '', loading: false, error: '' }

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : '加载失败'

export function useResource<T>(
  resource: Resource<T>,
  rawKey: string,
  enabled = true
): CacheResult<T> {
  const key = rawKey.trim()
  const active = enabled && key !== ''

  // 订阅内核写入：内存层读取是同步的，这里只需要一次重渲染触发，不必缓存快照对象。
  const [, forceRender] = useState(0)
  useEffect(() => {
    if (!active) return
    return resource.subscribe(key, () => forceRender(current => current + 1))
  }, [resource, key, active])

  const snapshot = active ? resource.inspect(key) : IDLE_SNAPSHOT

  const [status, setStatus] = useState<Status>(IDLE_STATUS)
  useEffect(() => {
    if (!active) {
      setStatus(IDLE_STATUS)
      return
    }
    const current = resource.inspect(key)
    // fresh（含负缓存命中）不必再进内核：它会直接返回，绕一圈只多一次异步。
    if (current.data !== undefined && current.state === 'fresh') {
      setStatus({ key, loading: false, error: '' })
      return
    }

    let cancelled = false
    // stale 先回显旧值，不转圈；只有完全未知才进入 loading。
    setStatus({ key, loading: current.data === undefined, error: '' })
    resource.load(key).then(
      () => {
        if (!cancelled) setStatus({ key, loading: false, error: '' })
      },
      error => {
        if (!cancelled) setStatus({ key, loading: false, error: messageOf(error) })
      }
    )
    return () => {
      cancelled = true
    }
  }, [resource, key, active])

  if (!active) return EMPTY_RESULT

  const matched = status.key === key
  return {
    data: snapshot.data ?? null,
    state: snapshot.state,
    loading: matched ? status.loading : snapshot.data === undefined,
    error: matched ? status.error : ''
  }
}
