/**
 * 留存策略：前端唯一允许出现时长常量的地方。
 *
 * 资源只声明档位，不写毫秒——TTL 散落各文件时，没人能回答「改一次要动几处」，
 * 也没人能判断某个 30 分钟是深思熟虑还是随手抄的。
 *
 * 注意：读模型资源（影展 8 栏、片库）的 fresh / stale 由服务端响应头声明
 * （cloud-functions/_lib/http-cache.js 的 DAILY_READ 档位），经 provider.loadWithPolicy 写进条目；
 * 这里的档位只是它们「拿不到响应头」时的兜底。
 */
import type { Entry } from './store/types'

export type Retention = 'realtime' | 'hot' | 'warm' | 'cold'

export interface RetentionWindow {
  /** fresh 存活时长。 */
  readonly fresh: number
  /** 过期后仍可回退的时长，0 表示过期即作废。 */
  readonly stale: number
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** 档位 → 时长。调整 TTL 只改这张表。 */
export const RETENTION: Record<Retention, RetentionWindow> = {
  realtime: { fresh: 2 * MINUTE, stale: 0 },
  hot: { fresh: 30 * MINUTE, stale: 2 * HOUR },
  warm: { fresh: DAY, stale: 7 * DAY },
  cold: { fresh: 7 * DAY, stale: 30 * DAY }
}

/** 负缓存（「确无结果」）固定窗口：挡住无效扇出，又不把偶发缺失误判成长期结论。 */
export const NEGATIVE_WINDOW: RetentionWindow = { fresh: 5 * MINUTE, stale: 0 }

export type EntryState = 'fresh' | 'stale' | 'miss'

/**
 * 三态判定只此一处。
 *
 * 调用方禁止自行比较时间戳：一旦各自推断，「稍旧」与「已作废」的边界就会各说各话。
 */
export function entryState<T>(entry: Entry<T>, now: number = Date.now()): EntryState {
  const age = now - entry.at
  if (age < entry.ttl) return 'fresh'
  if (entry.staleTtl > 0 && age < entry.ttl + entry.staleTtl) return 'stale'
  return 'miss'
}
