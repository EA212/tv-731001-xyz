/**
 * /api/favorites —— 收藏云端备份（Blob 版）。
 *
 * 与 /api/history 同构：Cloud Functions + @edgeone/pages-blob，
 * 因为 Blob 只有 Node SDK，V8 边缘函数读不了。
 *
 * 独立的命名空间 `jilaotv-favorites`，Key 前缀 `f_`，值与历史互不干扰。
 */

import { createFavoritesHandlers } from '../_lib/favorites-handlers.js'
import { openFavoritesStore } from '../_lib/favorites-store.js'

const handlers = createFavoritesHandlers(openFavoritesStore)

export function onRequestGet(context) {
  return handlers.onGet(context)
}

export function onRequestPut(context) {
  return handlers.onPut(context)
}
