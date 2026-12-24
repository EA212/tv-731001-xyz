/**
 * GET /api/expo-radar —— A2《榜单雷达 · 昨日第几》：只读当日成稿（kind='expo_radar'）。
 *
 * 原来每次请求都要把近 14 天上百行快照拖回来（数百 KB、免费档 PG 实测 8–25s），
 * 现在这份计算由每日采集（agents/expo-collect-orchestrator）做一次，接口只读一行。
 * 成稿里的 days/dates 决定展示口径（当前固定 14 天窗口）。
 */
import { EXPO_KINDS, issueResponse } from '../_lib/expo/issue.js'

export const onRequestGet = context =>
  issueResponse(context.env ?? {}, { kind: EXPO_KINDS.radar, errorText: '雷达还在积累历史快照，等每日采集完成后再来' })
