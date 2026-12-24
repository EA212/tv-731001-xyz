/**
 * GET /api/expo-collection —— C2《系列片补完计划》：只读当日成稿（kind='expo_collection'）。
 *
 * 「从热门里找出系列片 → 拉全系列 parts」这段 TMDb 逐部试探挪到 _lib/expo/build-collection.js，
 * 由 /api/expo-collect?steps=collection 夜间执行一次；接口本身只读一行。
 */
import { EXPO_KINDS, issueResponse } from '../_lib/expo/issue.js'

export const onRequestGet = context =>
  issueResponse(context.env ?? {}, { kind: EXPO_KINDS.collection, errorText: '今日系列还没定刊，等 04:00 采集完成后再来' })
