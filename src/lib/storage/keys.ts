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
  /** 点击行为记录：站内点击内参（点击率监控）的本地主存。 */
  clickLog: 'jltv:click-log:v1',
  identity: 'jltv:identity:v1',
  /** 设置面板模型测速结果与冷却时间（只存测速记录，不是业务缓存） */
  bench: 'jltv:bench:v1',
  /**
   * 统一记录同步的指纹游标：记录「上次与云端一致时」各类数据的哈希。
   * 它不是个人数据，删掉只会触发一次重传，不会丢内容。
   */
  recordsCursor: 'jltv:records-cursor:v1'
} as const

/** 写入信封的版本号：结构变更时递增，旧数据会被安全丢弃而不是带崩 UI。 */
export const STORAGE_VERSION = 1
