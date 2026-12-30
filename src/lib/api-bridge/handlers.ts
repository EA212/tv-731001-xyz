/**
 * 原生 handler 注册表。
 *
 * 这些云函数是 EdgeOne 约定 `onRequestGet/Post(context)` 的纯函数，
 * 返回标准 Web Response。本地桥接直接 import 并调用，与线上共用同一份逻辑。
 *
 * 各 handler 对环境的依赖不同，本地可用性分层（详见 dispatch 层注释）：
 * - 不依赖 env：search-stream / film-detail / library —— 完全可用；
 * - 依赖 Blob SDK：history —— 本地缺存储环境时按 503 降级；
 * - 依赖 AI 通道密钥：ai-lab（dev 分支测试跳板）—— 缺 key 时按各自逻辑降级。
 */

import { onRequestGet as historyGet, onRequestPut as historyPut } from '../../../cloud-functions/api/history.js'
import { onRequestGet as filmDetailGet } from '../../../cloud-functions/api/film-detail.js'
import { onRequestGet as filmSimilarGet } from '../../../cloud-functions/api/film-similar.js'
import { onRequestGet as searchStreamGet } from '../../../cloud-functions/api/search-stream.js'
import { onRequestGet as libraryGet } from '../../../cloud-functions/api/library.js'
import { onRequestGet as vodLookupGet } from '../../../cloud-functions/api/vod-lookup.js'
import { onRequestGet as probeGet } from '../../../cloud-functions/api/probe.js'
import { onRequestGet as aiLabGet, onRequestPost as aiLabPost } from '../../../cloud-functions/api/ai-lab.js'
import { onRequestPost as aiSearchPost } from '../../../cloud-functions/api/ai-search.js'
import { onRequestPost as benchPost } from '../../../cloud-functions/api/bench.js'
import { onRequestGet as rankingsGet } from '../../../cloud-functions/api/rankings.js'
import { onRequestGet as clicksSummaryGet } from '../../../cloud-functions/api/clicks-summary.js'
import { onRequestGet as expoBriefGet } from '../../../cloud-functions/api/expo-brief.js'
import { onRequestGet as expoRadarGet } from '../../../cloud-functions/api/expo-radar.js'
import { onRequestGet as expoTonightGet } from '../../../cloud-functions/api/expo-tonight.js'
import { onRequestGet as expoRatingsGet } from '../../../cloud-functions/api/expo-ratings.js'
import { onRequestGet as expoOnDemandGet } from '../../../cloud-functions/api/expo-ondemand.js'
import { onRequestGet as expoProfileGet } from '../../../cloud-functions/api/expo-profile.js'
import { onRequestGet as expoCollectionGet } from '../../../cloud-functions/api/expo-collection.js'
import { onRequestGet as expoGemsGet } from '../../../cloud-functions/api/expo-gems.js'
import {
  onRequestGet as recordsGet,
  onRequestPut as recordsPut,
  onRequestDelete as recordsDelete
} from '../../../cloud-functions/api/records.js'

import type { CloudContext, CloudHandler } from './types'

/** 只做一次类型收窄：云函数 JS 无类型声明，在此统一标注契约。 */
const asHandler = (fn: (context: CloudContext) => unknown): CloudHandler => fn as CloudHandler

export const nativeHandlers = {
  historyGet: asHandler(historyGet),
  historyPut: asHandler(historyPut),
  filmDetail: asHandler(filmDetailGet),
  filmSimilar: asHandler(filmSimilarGet),
  searchStream: asHandler(searchStreamGet),
  library: asHandler(libraryGet),
  vodLookup: asHandler(vodLookupGet),
  probe: asHandler(probeGet),
  aiLabGet: asHandler(aiLabGet),
  aiLabPost: asHandler(aiLabPost),
  aiSearch: asHandler(aiSearchPost),
  bench: asHandler(benchPost),
  rankings: asHandler(rankingsGet),
  clicksSummary: asHandler(clicksSummaryGet),
  expoBrief: asHandler(expoBriefGet),
  expoRadar: asHandler(expoRadarGet),
  expoTonight: asHandler(expoTonightGet),
  expoRatings: asHandler(expoRatingsGet),
  expoOnDemand: asHandler(expoOnDemandGet),
  expoProfile: asHandler(expoProfileGet),
  expoCollection: asHandler(expoCollectionGet),
  expoGems: asHandler(expoGemsGet),
  recordsGet: asHandler(recordsGet),
  recordsPut: asHandler(recordsPut),
  recordsDelete: asHandler(recordsDelete)
} as const
