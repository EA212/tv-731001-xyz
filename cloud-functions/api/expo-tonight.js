/**
 * GET /api/expo-tonight —— A3《今晚播出 · 追剧值班表》
 *
 * 只读夜间采集好的成稿（market='expo'，kind='expo_tonight'），不再实时打 TVmaze / Trakt / TMDb。
 * 写入口：/api/expo-collect?steps=tonight（定时任务经 agents/expo-collect-orchestrator 编排）。
 */
import { EXPO_KINDS, issueResponse } from '../_lib/expo/issue.js'

export const onRequestGet = context =>
  issueResponse(context.env ?? {}, { kind: EXPO_KINDS.tonight, errorText: '今晚排期还没出刊，等 04:00 采集完成后再来' })
