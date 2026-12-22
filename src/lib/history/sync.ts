'use client'

import { RESOURCES } from '../cache'
import { request } from '../cache/http'
import { encodeHistory, type KvEntry } from './codec'

/**
 * 历史同步客户端：上行合并写、下行拉取。
 *
 * 三条约定，都是为了「云端故障不拖累播放」：
 * 1. 上行单飞行 + 尾随一次——播放中多次触发只保留最后一次内容，
 *    既不会并发覆盖，也不会丢掉最后一次进度。
 * 2. 失败静默——不重试、不弹窗、不排队，下次满阈值自然再发。
 * 3. 下行按会话节流——首屏只拉一次，避免每次点开影片都消耗一次边缘函数调用。
 */

const ENDPOINT = '/api/history'
/** 下行只有一份数据，键固定；换 UID 时按这个键失效。 */
const PULL_KEY = 'self'

let pushing: Promise<void> | null = null
let pending: string | null = null

async function drain(): Promise<void> {
  while (pending !== null) {
    const body = pending
    pending = null
    pushing = request(ENDPOINT, {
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

/** 触发一次上行；重复调用会合并成「最后一份内容」。空快照同样上行，用于清空云端。 */
export function pushHistory(entries: readonly KvEntry[]): void {
  pending = encodeHistory(entries)
  if (!pushing) void drain()
}

/** 下行：写操作与鉴权一律直通，这里只有「拉取」走缓存层做会话内节流。 */
export function pullHistory(): Promise<KvEntry[]> {
  return RESOURCES.historyPull.load(PULL_KEY).then(
    value => value ?? [],
    () => []
  )
}

/** 换 UID 后必须失效，否则会把上一个身份的历史当成自己的。 */
export function resetSync(): void {
  pending = null
  RESOURCES.historyPull.invalidate(PULL_KEY)
}
