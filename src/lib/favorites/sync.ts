'use client'

import { favoritesSnapshot, mergeRemoteFavorites } from '../favorites'

/**
 * 收藏的云端备份：10 分钟一次，载荷只有片名。
 *
 * 与观看历史共用同一套约束（签名 Cookie 认人、10 分钟限流、失败静默），
 * 但走独立的端点与独立的 Blob 命名空间——收藏是"人的口味"，
 * 跟"看到第几分钟"不是一回事，混在一条记录里会让两边都缩水。
 *
 * 前端自己也做一次 10 分钟节流：连续点几个爱心只会在窗口结束后落一次，
 * 既省函数调用，也不会把服务端的 429 当正常路径去撞。
 */

const ENDPOINT = '/api/favorites'
const PULL_TTL_MS = 5 * 60_000
export const PUSH_INTERVAL_MS = 10 * 60_000

let pushing: Promise<void> | null = null
let pending: string | null = null
let lastPushAt = 0
let timer: number | null = null

let pulling: Promise<string[]> | null = null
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
      // 关页面时也能发出；载荷是片名，几十条也就几百字节。
      keepalive: true
    })
      .then(() => undefined)
      .catch(() => undefined)
    await pushing
    pushing = null
  }
}

function push(): void {
  const body = favoritesSnapshot()
  // 全部取消收藏时也要同步：空载荷是"这人没有收藏"，不是"没数据"。
  pending = body
  lastPushAt = Date.now()
  if (!pushing) void drain()
}

/**
 * 收藏变化后调用。10 分钟窗口内只记下最新快照，到点统一发一次；
 * 窗口外立即发，第一次收藏不用等。
 */
export function queueFavoritesSync(): void {
  const wait = Math.max(0, PUSH_INTERVAL_MS - (Date.now() - lastPushAt))
  if (timer !== null) window.clearTimeout(timer)
  if (wait === 0) {
    timer = null
    push()
    return
  }
  timer = window.setTimeout(() => {
    timer = null
    push()
  }, wait)
}

/** 打开面板/详情时拉一次；5 分钟内重复打开不重复请求。 */
export function pullFavorites(): Promise<string[]> {
  if (pulling) return pulling
  if (pulledAt > 0 && Date.now() - pulledAt < PULL_TTL_MS) return Promise.resolve([])

  pulling = fetch(ENDPOINT, { credentials: 'same-origin', headers: { accept: 'text/plain' } })
    .then(async response => {
      if (!response.ok) return []
      const text = await response.text()
      pulledAt = Date.now()
      return text.split('\n').map(line => line.trim()).filter(Boolean)
    })
    .catch(() => [])
    .finally(() => {
      pulling = null
    })

  return pulling
}

/** 拉取并合并到本地，调用方不必关心返回结构。 */
export function syncFavoritesFromCloud(): void {
  void pullFavorites().then(mergeRemoteFavorites)
}

/** 换 UID 后必须失效，否则会把上一个人的收藏合并进来。 */
export function resetFavoritesSync(): void {
  pending = null
  pulledAt = 0
  lastPushAt = 0
  if (timer !== null) {
    window.clearTimeout(timer)
    timer = null
  }
}
