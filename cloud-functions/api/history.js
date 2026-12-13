/**
 * /api/history —— 观看历史云端备份（Blob 版）。
 *
 * 端点放在 Cloud Functions 而不是边缘函数，原因只有一个：Blob 目前只有
 * Node SDK（@edgeone/pages-blob），边缘函数是 V8 运行时，读不了。
 * 协议、Cookie、10 分钟限流、线格式与 KV 版完全一致，前端无感知。
 *
 * 命名空间由 SDK 首次调用时自动创建（`jilaotv-history`），控制台不用配。
 * 将来 KV 开通后切回边缘函数：见 storage-kv/README.md，Key 与 Value 可直接搬迁。
 */

import { createHistoryHandlers } from '../_lib/history-handlers.js'
import { openHistoryStore } from '../_lib/history-store.js'

const handlers = createHistoryHandlers(openHistoryStore)

export function onRequestGet(context) {
  return handlers.onGet(context)
}

export function onRequestPut(context) {
  return handlers.onPut(context)
}
