/**
 * GET /api/expo-ondemand —— B2《可播热度周报》：只读当日成稿（kind='expo_ondemand'）。
 *
 * 「跨站合并最新入库片库 + 多线路统计」是重活，原样复用首页那套 /api/library 聚合，
 * 但只在夜间由 _lib/expo/build-ondemand.js 调一次并落库；本接口不再触发聚合搜索。
 */
import { EXPO_KINDS, issueResponse } from '../_lib/expo/issue.js'

export const onRequestGet = context =>
  issueResponse(context.env ?? {}, { kind: EXPO_KINDS.ondemand, errorText: '可播热度周报还没出刊，等 04:00 采集完成后再来' })
