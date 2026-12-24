/**
 * GET /api/expo-brief —— A1《今日风向》：只读当日成稿（kind='expo_brief'）。
 *
 * 组合逻辑（多榜交叉焦点）挪到了 _lib/expo/build-brief.js，由每日采集（agents/expo-collect-orchestrator）跑一次；
 * 读者端从此只有「一行 payload」的读取量。
 */
import { EXPO_KINDS, issueResponse } from '../_lib/expo/issue.js'

export const onRequestGet = context =>
  issueResponse(context.env ?? {}, { kind: EXPO_KINDS.brief, errorText: '今日风向还没出刊，等每日采集完成后再来' })
