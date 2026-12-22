import { useCallback, useEffect, useRef } from 'react'
import type { Episode } from './types'

/** 下一集：最后一集、单集或空列表返回 null。 */
export function nextEpisodeOf(episodes: Episode[], index: number): Episode | null {
  if (!Number.isInteger(index) || index < 0) return null
  return episodes[index + 1] ?? null
}

interface AutoPlayNextOptions {
  enabled: boolean
  episodes: Episode[]
  activeIndex: number
  onPlay: (episode: Episode, index: number) => void
}

/**
 * 自动播放下一集：返回「播放结束」回调。
 * 回调引用恒定（通过 ref 读取最新开关 / 选集 / 回调），
 * 挂到播放器上不会因选集或开关变化触发播放器重建。
 */
export function useAutoPlayNext(options: AutoPlayNextOptions): () => void {
  const latest = useRef(options)
  useEffect(() => {
    latest.current = options
  })

  return useCallback(() => {
    const { enabled, episodes, activeIndex, onPlay } = latest.current
    if (!enabled) return
    const next = nextEpisodeOf(episodes, activeIndex)
    if (next) onPlay(next, activeIndex + 1)
  }, [])
}
