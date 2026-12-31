'use client'

/**
 * 机佬演员分阶段取数的视图 hook（只做状态包装，取数 / 解码在 loader.ts）：
 * 进入栏目 → core + names；首次搜索 → aliases 派生索引；打开档案 → detail + bio。
 * 每个文件只取一次（loader 模块级缓存），失败自动复位可重试。
 */
import { useCallback, useEffect, useState } from 'react'
import { RESOURCES, type CacheResult } from '../cache'
import { useResource } from '../use-resource'
import type { DetailData } from './decode'
import type { ActorPerson } from './person'
import {
  actorRosterGeneratedAt,
  loadActorAliasIndex,
  loadActorBio,
  loadActorDetail,
  loadActorRoster,
  peekActorAliasIndex,
  peekActorBio,
  peekActorDetail,
  peekActorRoster
} from './loader'
import type { ActorRoster, AliasIndex } from './roster'

export interface RosterState {
  roster: ActorRoster | null
  status: 'loading' | 'ready' | 'error'
  error: string
  generatedAt: string
  retry: () => void
}

export function useActorRoster(): RosterState {
  const [state, setState] = useState<{ roster: ActorRoster | null; status: RosterState['status']; error: string }>(() => {
    const cached = peekActorRoster()
    return cached ? { roster: cached, status: 'ready', error: '' } : { roster: null, status: 'loading', error: '' }
  })
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    if (peekActorRoster()) return
    let alive = true
    setState({ roster: null, status: 'loading', error: '' })
    loadActorRoster().then(
      roster => {
        if (alive) setState({ roster, status: 'ready', error: '' })
      },
      err => {
        if (!alive) return
        setState({
          roster: null,
          status: 'error',
          error: err instanceof Error ? err.message : '名册加载失败'
        })
      }
    )
    return () => {
      alive = false
    }
  }, [nonce])

  const retry = useCallback(() => setNonce(n => n + 1), [])
  return { ...state, generatedAt: actorRosterGeneratedAt(), retry }
}

export interface AliasState {
  index: AliasIndex | null
  loading: boolean
  error: string
  ensure: () => void
}

export function useAliasIndex(roster: ActorRoster | null, want: boolean): AliasState {
  const [state, setState] = useState<{ index: AliasIndex | null; loading: boolean; error: string }>(() => {
    const cached = peekActorAliasIndex()
    return cached ? { index: cached, loading: false, error: '' } : { index: null, loading: false, error: '' }
  })
  const ensure = useCallback(() => {
    if (!roster || peekActorAliasIndex()) return
    setState(prev => (prev.loading ? prev : { ...prev, loading: true, error: '' }))
    loadActorAliasIndex(roster).then(
      index => setState({ index, loading: false, error: '' }),
      err => setState({ index: null, loading: false, error: err instanceof Error ? err.message : '别名索引加载失败' })
    )
  }, [roster])

  useEffect(() => {
    if (want) ensure()
  }, [want, ensure])

  return { ...state, ensure }
}

/**
 * 按 person_id 取 TMDB 影人档案（头像 / 姓名 / 生卒 / 出生地 / 简介…）。
 * enabled=false 时不发请求（卡片进入视口才置 true）；命中缓存同步返回，失败时 data 为 null，界面回退静态备份。
 */
export function useActorPerson(id: number, enabled: boolean): CacheResult<ActorPerson> {
  return useResource(RESOURCES.actorPerson, String(id), enabled && id > 0)
}

export interface ActorDetailState {
  detail: DetailData | null
  bio: Uint8Array | null
  loadingDetail: boolean
  loadingBio: boolean
  error: string
  retry: () => void
}

export function useActorDetail(roster: ActorRoster | null, want: boolean): ActorDetailState {
  const [nonce, setNonce] = useState(0)
  const [state, setState] = useState(() => ({
    detail: peekActorDetail(),
    bio: peekActorBio(),
    loadingDetail: false,
    loadingBio: false,
    error: ''
  }))

  useEffect(() => {
    if (!roster || !want) return
    let alive = true
    if (!peekActorDetail()) {
      setState(prev => ({ ...prev, loadingDetail: true, error: '' }))
      loadActorDetail(roster.n).then(
        detail => {
          if (alive) setState(prev => ({ ...prev, detail, loadingDetail: false }))
        },
        err => {
          if (alive) {
            setState(prev => ({
              ...prev,
              loadingDetail: false,
              error: err instanceof Error ? err.message : '档案加载失败'
            }))
          }
        }
      )
    }
    if (!peekActorBio()) {
      setState(prev => ({ ...prev, loadingBio: true }))
      loadActorBio().then(
        bio => {
          if (alive) setState(prev => ({ ...prev, bio, loadingBio: false }))
        },
        () => {
          if (alive) setState(prev => ({ ...prev, loadingBio: false }))
        }
      )
    }
    return () => {
      alive = false
    }
  }, [roster, want, nonce])

  const retry = useCallback(() => setNonce(n => n + 1), [])
  return {
    ...state,
    detail: state.detail ?? peekActorDetail(),
    bio: state.bio ?? peekActorBio(),
    retry
  }
}
