/**
 * GET /api/expo-profile —— C1《人物特稿》：只读当日成稿（kind='expo_profile'）。
 *
 * TMDb 的 credits / combined_credits 取数与贝叶斯排序移到 _lib/expo/build-profile.js，
 * 由每日采集（agents/expo-collect-orchestrator）执行一次。
 */
import { EXPO_KINDS, issueResponse } from '../_lib/expo/issue.js'

export const onRequestGet = context =>
  issueResponse(context.env ?? {}, { kind: EXPO_KINDS.profile, errorText: '今日人物特稿还没出刊，等每日采集完成后再来' })
