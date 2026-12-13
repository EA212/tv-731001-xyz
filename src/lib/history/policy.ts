/**
 * 连续观看计时：把播放位置序列收敛成"是否值得写一次云端"。
 *
 * 判据是连续播放的秒数，不是进度位置——把进度条拖到第 30 分钟，
 * 并不等于真的看了 30 分钟。拖拽、倒退、卡顿都会让计数归零，
 * 只有持续前进才累加。暂停时 timeupdate 不触发，计数自然冻结。
 *
 * 纯函数，不碰 DOM 也不碰存储：播放器负责喂位置，这里只回答"该不该同步"。
 */

/** 连续观看达到该秒数才允许落一次 KV。 */
export const SYNC_THRESHOLD_SECONDS = 10 * 60

/**
 * 单次位置增量的上限。超过它必然是一次跳转（seek / 换集 / 倍速异常），
 * 而不是正常播放。取 10 秒：即使播放器 timeupdate 间隔被节流到 5 秒，也留足一倍余量。
 */
const MAX_STEP_SECONDS = 10

export interface WatchClock {
  /** 本轮已连续观看的秒数。 */
  watched: number
  /** 上一次观察到的时间点；-1 表示尚未开始。 */
  last: number
}

export const IDLE_CLOCK: WatchClock = { watched: 0, last: -1 }

export interface WatchFeed {
  clock: WatchClock
  /** 本轮已攒够阈值，调用方应同步一次并从头累计。 */
  due: boolean
}

export function feedWatch(
  clock: WatchClock,
  position: number,
  threshold: number = SYNC_THRESHOLD_SECONDS
): WatchFeed {
  if (!Number.isFinite(position) || position < 0) return { clock, due: false }

  const delta = clock.last < 0 ? 0 : position - clock.last
  // delta === 0 是暂停或同一帧重复上报：冻结计数，不清零。
  const continuous = delta >= 0 && delta <= MAX_STEP_SECONDS
  const watched = continuous ? clock.watched + delta : 0

  if (watched >= threshold) return { clock: { watched: 0, last: position }, due: true }
  return { clock: { watched, last: position }, due: false }
}
