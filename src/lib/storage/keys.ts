/**
 * 本地存储的键与版本号。
 *
 * 单独成文件（不带 'use client'），是因为服务端组件（layout 的主题引导脚本）
 * 也要读同一份常量——字面量散落是本地存储最常见的一类 bug。
 */
export const STORAGE_KEYS = {
  preferences: 'jltv:preferences:v1',
  watchHistory: 'jltv:watch-history:v1',
  searchHistory: 'jltv:search-history:v1',
  favorites: 'jltv:favorites:v1',
  identity: 'jltv:identity:v1'
} as const

/** 写入信封的版本号：结构变更时递增，旧数据会被安全丢弃而不是带崩 UI。 */
export const STORAGE_VERSION = 1
