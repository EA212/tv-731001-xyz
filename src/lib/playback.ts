/**
 * 播放器进度采集与续播落点：纯 DOM 逻辑，不认识 React，也不认识业务状态。
 *
 * 两条互不干扰的节奏：
 * - 本地写（5 秒节流）：保证刷新、退出都不丢进度；
 * - 云端同步（连续 10 分钟）：由 policy 判定，跳转/拖拽不计入。
 *
 * 为什么不用 setInterval 轮询：timeupdate 本身就是播放器的时间轴事件，
 * 配合节流写入既准又省；暂停、切后台、关页面时强制落盘，保证不丢最后一秒。
 */

import { IDLE_CLOCK, feedWatch, type WatchClock } from './history/policy'

const MIN_RECORD_SECONDS = 3
const WRITE_INTERVAL_MS = 5_000
const MIN_RESUME_SECONDS = 5
const TAIL_GUARD_SECONDS = 10

export interface PlaybackHandlers {
  onProgress: (position: number, duration: number) => void
  onEnded: () => void
  /** 连续观看攒够阈值时回调一次，参数为当前位置（秒）。 */
  onWatch?: (position: number) => void
}

export function bindPlaybackTracking(video: HTMLVideoElement, handlers: PlaybackHandlers): () => void {
  let lastWriteAt = 0
  let clock: WatchClock = IDLE_CLOCK

  const write = (force: boolean) => {
    const { currentTime, duration } = video
    if (!Number.isFinite(currentTime) || currentTime < MIN_RECORD_SECONDS) return
    const now = Date.now()
    if (!force && now - lastWriteAt < WRITE_INTERVAL_MS) return
    lastWriteAt = now
    handlers.onProgress(currentTime, Number.isFinite(duration) && duration > 0 ? duration : 0)
  }

  const onTimeUpdate = () => {
    write(false)
    if (!handlers.onWatch) return
    const feed = feedWatch(clock, video.currentTime)
    clock = feed.clock
    if (feed.due) handlers.onWatch(video.currentTime)
  }
  const onPause = () => write(true)
  const onSeeked = () => {
    write(true)
    // 拖动是显式跳转：连续计数归零，不能靠"位置涨了"混过去。
    clock = IDLE_CLOCK
  }
  const onEnded = () => {
    write(true)
    handlers.onEnded()
  }
  const onPageHide = () => write(true)
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') write(true)
  }

  video.addEventListener('timeupdate', onTimeUpdate)
  video.addEventListener('pause', onPause)
  video.addEventListener('seeked', onSeeked)
  video.addEventListener('ended', onEnded)
  window.addEventListener('pagehide', onPageHide)
  document.addEventListener('visibilitychange', onVisibilityChange)

  return () => {
    write(true)
    video.removeEventListener('timeupdate', onTimeUpdate)
    video.removeEventListener('pause', onPause)
    video.removeEventListener('seeked', onSeeked)
    video.removeEventListener('ended', onEnded)
    window.removeEventListener('pagehide', onPageHide)
    document.removeEventListener('visibilitychange', onVisibilityChange)
  }
}

/**
 * 等元数据就绪后再跳转——DPlayer 初始化瞬间 duration 还是 NaN，
 * 直接赋值会被播放器内部重置。贴片尾的位置不跳，避免一进来就触发 ended。
 */
export function seekWhenReady(
  video: HTMLVideoElement,
  position: number,
  onSeek?: () => void
): () => void {
  if (!Number.isFinite(position) || position < MIN_RESUME_SECONDS) return () => {}

  let cancelled = false

  const apply = () => {
    video.removeEventListener('loadedmetadata', apply)
    if (cancelled) return
    const duration = Number.isFinite(video.duration) ? video.duration : 0
    if (duration > 0 && duration - position <= TAIL_GUARD_SECONDS) return
    const target = duration > 0 ? Math.min(position, duration - 1) : position
    try {
      video.currentTime = target
      onSeek?.()
    } catch {
      // 元数据尚未就绪：等 loadedmetadata 再来一次。
    }
  }

  if (video.readyState >= HTMLMediaElement.HAVE_METADATA) apply()
  else video.addEventListener('loadedmetadata', apply)

  return () => {
    cancelled = true
    video.removeEventListener('loadedmetadata', apply)
  }
}
