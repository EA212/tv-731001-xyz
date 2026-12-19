/**
 * 原生 handler 注册表。
 *
 * 这些云函数是 EdgeOne 约定 `onRequestGet/Post(context)` 的纯函数，
 * 返回标准 Web Response。本地桥接直接 import 并调用，与线上共用同一份逻辑。
 *
 * 各 handler 对环境的依赖不同，本地可用性分层（详见 dispatch 层注释）：
 * - 不依赖 env：search-stream / film-detail —— 完全可用；
 * - 依赖 AI 密钥：curate / bench —— 本地缺 key 时按各自兜底逻辑降级；
 * - 依赖 Blob SDK：history —— 本地缺存储环境时按 503 降级。
 */

import { onRequestGet as historyGet, onRequestPut as historyPut } from '../../../cloud-functions/api/history.js'
import { onRequestGet as filmDetailGet } from '../../../cloud-functions/api/film-detail.js'
import { onRequestGet as filmSimilarGet } from '../../../cloud-functions/api/film-similar.js'
import { onRequestGet as searchStreamGet } from '../../../cloud-functions/api/search-stream.js'
import { onRequestPost as curatePost } from '../../../cloud-functions/api/curate.js'
import { onRequestPost as benchPost } from '../../../cloud-functions/api/bench.js'

import type { CloudContext, CloudHandler } from './types'

/** 只做一次类型收窄：云函数 JS 无类型声明，在此统一标注契约。 */
const asHandler = (fn: (context: CloudContext) => unknown): CloudHandler => fn as CloudHandler

export const nativeHandlers = {
  historyGet: asHandler(historyGet),
  historyPut: asHandler(historyPut),
  filmDetail: asHandler(filmDetailGet),
  filmSimilar: asHandler(filmSimilarGet),
  searchStream: asHandler(searchStreamGet),
  curate: asHandler(curatePost),
  bench: asHandler(benchPost)
} as const
