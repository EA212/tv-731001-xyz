/**
 * GET /api/expo-tonight —— A3《今晚播出 · 追剧值班表》
 *
 * 只读夜间采集好的成稿（market='expo'，kind='expo_tonight'），不再实时打 TVmaze / Trakt / TMDb。
 * 写入口：每日采集 agents/expo-collect-orchestrator（由 GitHub Actions 定时触发）。
 */
import { EXPO_KINDS, issueResponse } from '../_lib/expo/issue.js'

export const onRequestGet = context =>
  issueResponse(context.env ?? {}, { kind: EXPO_KINDS.tonight, errorText: '今晚排期还没出刊，等每日采集完成后再来' })
