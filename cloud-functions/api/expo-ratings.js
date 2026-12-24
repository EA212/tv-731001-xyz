/**
 * GET /api/expo-ratings —— B1《四个世界，四种分数》
 *
 * 只读成稿（kind='expo_ratings'）：TMDb / 豆瓣 / OMDb 的取数与对照已在夜间做完，
 * 打开页面不再产生 10 部 × 2 源的外网往返，OMDb 配额也只消耗一轮/天。
 */
import { EXPO_KINDS, issueResponse } from '../_lib/expo/issue.js'

export const onRequestGet = context =>
  issueResponse(context.env ?? {}, { kind: EXPO_KINDS.ratings, errorText: '口碑对照还没出刊，等 04:00 采集完成后再来' })
