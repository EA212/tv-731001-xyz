'use client'

import { decodeHistory, encodeHistory, type KvEntry } from './codec'

/**
 * 历史同步客户端：上行合并写、下行拉取。
 *
 * 三条约定，都是为了"云端故障不拖累播放"：
 * 1. 上行单飞行 + 尾随一次——播放中多次触发只保留最后一次内容，
 *    既不会并发覆盖，也不会丢掉最后一次进度。
 * 2. 失败静默——不重试、不弹窗、不排队，下次满 10 分钟自然再发。
 * 3. 下行按会话节流——首屏只拉一次，避免每次点开影片都消耗一次边缘函数调用。
 */

const ENDPOINT = '/api/history'
const PULL_TTL_MS = 5 * 60_000

let pushing: Promise<void> | null = null
let pending: string | null = null

let pulling: Promise<KvEntry[]> | null = null
let pulledAt = 0

async function drain(): Promise<void> {
  while (pending !== null) {
    const body = pending
    pending = null
    pushing = fetch(ENDPOINT, {
      method: 'PUT',
      headers: { 'content-type': 'text/plain; charset=utf-8' },
      body,
      credentials: 'same-origin',
      // 页面正在关闭时也能发出：keepalive 上限 64 KB，当前载荷约 4 KB。
      keepalive: true
    })
      .then(() => undefined)
      .catch(() => undefined)
    await pushing
    pushing = null
  }
}

/** 触发一次上行；重复调用会合并成"最后一份内容"。 */
export function pushHistory(entries: readonly KvEntry[]): void {
  const body = encodeHistory(entries)
  if (!body) return
  pending = body
  if (!pushing) void drain()
}

export function pullHistory(): Promise<KvEntry[]> {
  if (pulling) return pulling
  if (pulledAt > 0 && Date.now() - pulledAt < PULL_TTL_MS) return Promise.resolve([])

  pulling = fetch(ENDPOINT, { credentials: 'same-origin', headers: { accept: 'text/plain' } })
    .then(async response => {
      if (!response.ok) return []
      const text = await response.text()
      pulledAt = Date.now()
      return decodeHistory(text)
    })
    .catch(() => [])
    .finally(() => {
      pulling = null
    })

  return pulling
}

/** 换 UID 后必须失效，否则会把上一个身份的历史当成自己的。 */
export function resetSync(): void {
  pending = null
  pulledAt = 0
}
