/**
 * 级联编排状态机（非 React，依赖注入，零网络 import）。
 *
 * 真实数据校准后的波次（2026-12 实测：百度联想直连 p50≈70ms；采集站饱和 0.8–1.7s）：
 *  - Wave0  t=0        main 立即发（与改造前完全同一条流，首批秒回不变）
 *  - 预取   t=0        联想并行预取（百度→必应→360）；返回「强矫正」立即发候选流（普通查询实测强矫正为空 → 零误发）
 *  - Wave1  闲时触发   无新进展 idleMs 且 ≥minWave1Ms → 发规则变体（≤2）
 *  - Wave2  闲时触发   无新进展 idleMs 且 ≥wave2MinMs（硬上限 wave2CapMs）→ TMDb 预言机 + 联想普通候选
 *                      （联想与 TMDb 解耦：谁先回谁先发，TMDb 慢/超时不会拖累或吞掉联想结果）
 *  - 饱和闸门：相关 ≥12 条且覆盖 ≥4 站 → 立即取消未触发波次
 *
 * 普通/慢站正常查询：进展不断把 idle 推后，饱和前不会误触发任何额外波次（实测）。
 */
import type { SearchResult } from '../types'
import { buildQueryPlan } from './plan'
import { judgeBatch } from './relevance'

export const SETTLE_MS = 1000
export const MIN_WAVE1_MS = SETTLE_MS
export const IDLE_MS = 600
export const WAVE2_MIN_MS = 1200
export const WAVE2_CAP_MS = 3000
export const WAVE2_WAIT_MS = 800
export const DEEP_WAIT_MS = 900
export const RELEVANT_MIN = 12
export const SITE_MIN = 4
export const VARIANT_BUDGET = 2
export const CANDIDATE_BUDGET = 2

export interface CascadeTimers {
  set: (fn: () => void, ms: number) => unknown
  clear: (handle: unknown) => void
}

export interface StreamHandlers {
  onBatch: (items: SearchResult[], site: string) => void
  onDone?: () => void
  signal?: AbortSignal
}

export interface CascadeSuggestion {
  /** 强矫正（高置信纠错词，立即发流） */
  strong?: string[]
  /** 普通候选（Wave2 兜底） */
  titles?: string[]
}

export interface CascadeDeps {
  /** 一条 wd 的第一批结果（真实实现 = streamSearch） */
  stream: (wd: string, handlers: StreamHandlers) => Promise<void> | void
  /** 联想引擎（真实实现 = 浏览器 JSONP 链；t=0 即预取，Wave2 复用同一结果） */
  suggest: (raw: string, signal?: AbortSignal) => Promise<CascadeSuggestion>
  /** TMDb 规范形/人物 known_for 候选 */
  oracle: (raw: string, signal?: AbortSignal) => Promise<string[]>
  /**
   * 二跳探测（可选）：只在「t=1000ms 首轮无强候选且主查询仍零相关」的门控命中后才调用。
   * 真实实现 = createSuggestChain().deepSuggest（全拼 + 在线观看 + 电影 并行探测 + 深抽）。
   */
  deepSuggest?: (raw: string, signal?: AbortSignal) => Promise<string[]>
  timers?: CascadeTimers
  /** 单调时钟（毫秒）：离线模拟注入虚拟时钟；默认 Date.now */
  now?: () => number
  minWave1Ms?: number
  idleMs?: number
  wave2MinMs?: number
  wave2CapMs?: number
  wave2WaitMs?: number
  deepWaitMs?: number
  relevantMin?: number
  siteMin?: number
}

export interface CascadeStats {
  query: string
  main: string
  /** 实际发出的全部 wd（按发出顺序） */
  fired: string[]
  /** 规划出的规则变体（未发出的也可能在这里，便于观测） */
  variants: string[]
  /** 通过相关判定的条目数（饱和闸门口径） */
  relevant: number
  /** 相关条目覆盖的站点数 */
  sites: number
  /** 被整批丢弃的 junk 条目数 */
  junkDropped: number
  /** 发出的 streamSearch 流数 */
  streams: number
  /** 联想给出的强矫正（已发/待发） */
  strong: string[]
  /** Wave2 阶段发出的候选（联想普通候选 + TMDb，≤2） */
  candidates: string[]
  saturated: boolean
}

export interface CascadeEvents {
  onBatch: (items: SearchResult[], meta: { wd: string }) => void
  onHint?: (hint: string | null) => void
  onDone: (stats: CascadeStats) => void
}

export interface Cascade {
  start(query: string, events: CascadeEvents): void
  abort(): void
}

const defaultTimers: CascadeTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>)
}

function cleanList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const entry of value) {
    const wd = String(entry ?? '').trim()
    if (wd && !out.includes(wd)) out.push(wd)
  }
  return out
}

export function createCascade(deps: CascadeDeps): Cascade {
  const timers = deps.timers ?? defaultTimers
  const now = deps.now ?? (() => Date.now())
  const minWave1Ms = deps.minWave1Ms ?? MIN_WAVE1_MS
  const idleMs = deps.idleMs ?? IDLE_MS
  const wave2MinMs = deps.wave2MinMs ?? WAVE2_MIN_MS
  const wave2CapMs = deps.wave2CapMs ?? WAVE2_CAP_MS
  const wave2WaitMs = deps.wave2WaitMs ?? WAVE2_WAIT_MS
  const deepWaitMs = deps.deepWaitMs ?? DEEP_WAIT_MS
  const relevantMin = deps.relevantMin ?? RELEVANT_MIN
  const siteMin = deps.siteMin ?? SITE_MIN
  let abortActive: (() => void) | null = null

  return {
    start(query, events) {
      abortActive?.()
      abortActive = null

      const plan = buildQueryPlan(query)
      const stats: CascadeStats = {
        query,
        main: plan.main,
        fired: [],
        variants: plan.variants.map(variant => variant.wd),
        relevant: 0,
        sites: 0,
        junkDropped: 0,
        streams: 0,
        strong: [],
        candidates: [],
        saturated: false
      }
      if (!plan.main) {
        events.onDone(stats)
        return
      }

      const ctrl = new AbortController()
      const fired = new Set<string>()
      const seen = new Set<string>()
      const sites = new Set<string>()
      const hintWds: string[] = []
      const sources = new Set<string>()
      const suggestData: { strong: string[]; titles: string[] } = { strong: [], titles: [] }
      let activeStreams = 0
      let candidateFired = 0
      let suggestSettled = false
      let wave1TimerPending = true
      let wave2TimerPending = true
      let wave2RoundPending = false
      let wave2Started = false
      let wave1Evaluated = false
      let deepStarted = false
      let deepPending = false
      let deepRound = 0
      let deepDeadlineHandle: unknown = null
      let deepCtrl: AbortController | null = null
      let wave1Handle: unknown = null
      let wave2Handle: unknown = null
      let deadlineHandle: unknown = null
      let roundCtrl: AbortController | null = null
      let lastActivityAt = now()
      let finished = false

      const saturated = () => stats.relevant >= relevantMin && sites.size >= siteMin

      const clearHandle = (handle: unknown): null => {
        if (handle != null) timers.clear(handle)
        return null
      }

      const clearRound = () => {
        if (deadlineHandle != null) {
          timers.clear(deadlineHandle)
          deadlineHandle = null
        }
        sources.clear()
        roundCtrl?.abort()
        roundCtrl = null
        wave2RoundPending = false
      }

      const clearDeep = () => {
        deepRound += 1
        if (deepDeadlineHandle != null) {
          timers.clear(deepDeadlineHandle)
          deepDeadlineHandle = null
        }
        deepCtrl?.abort()
        deepCtrl = null
        deepPending = false
      }

      const clearTimers = () => {
        wave1Handle = clearHandle(wave1Handle)
        wave2Handle = clearHandle(wave2Handle)
        clearRound()
        clearDeep()
      }

      const maybeFinish = () => {
        if (finished) return
        if (activeStreams > 0 || wave1TimerPending || wave2TimerPending || wave2RoundPending || deepPending) return
        finished = true
        clearTimers()
        stats.saturated = saturated()
        abortActive = null
        events.onDone(stats)
      }

      const cancelPendingWaves = () => {
        wave1TimerPending = false
        wave2TimerPending = false
        deepStarted = true // 饱和后不再发起二跳
        clearTimers()
      }

      const scheduleWaves = () => {
        if (finished || ctrl.signal.aborted) return
        const current = now()
        if (wave1TimerPending) {
          wave1Handle = clearHandle(wave1Handle)
          const due = Math.max(minWave1Ms, lastActivityAt + idleMs)
          wave1Handle = timers.set(onWave1, Math.max(0, due - current))
        }
        if (wave2TimerPending) {
          wave2Handle = clearHandle(wave2Handle)
          const due = Math.min(wave2CapMs, Math.max(wave2MinMs, lastActivityAt + idleMs))
          wave2Handle = timers.set(onWave2, Math.max(0, due - current))
        }
      }

      const fire = (wd: string): boolean => {
        if (finished || ctrl.signal.aborted || fired.has(wd)) return false
        fired.add(wd)
        stats.fired.push(wd)
        stats.streams += 1
        activeStreams += 1
        let ended = false
        const end = () => {
          if (ended) return
          ended = true
          activeStreams -= 1
          maybeFinish()
        }
        try {
          const result = deps.stream(wd, {
            signal: ctrl.signal,
            onBatch: (items, site) => handleBatch(wd, items ?? [], site ?? ''),
            onDone: () => end()
          })
          if (result && typeof result.then === 'function') result.then(end, end)
          else end()
        } catch {
          end()
        }
        return true
      }

      const fireCandidate = (rawWd: string): boolean => {
        const wd = String(rawWd ?? '').trim()
        if (finished || ctrl.signal.aborted || !wd || wd === plan.main) return false
        if (fired.has(wd) || candidateFired >= CANDIDATE_BUDGET) return false
        candidateFired += 1
        if (fire(wd)) {
          hintWds.push(wd)
          events.onHint?.(`已同时搜索：${hintWds.join('、')}`)
          lastActivityAt = now()
          scheduleWaves()
          return true
        }
        candidateFired -= 1
        return false
      }

      const offerCandidates = (list: string[]) => {
        for (const rawWd of list) {
          if (candidateFired >= CANDIDATE_BUDGET) break
          fireCandidate(rawWd)
        }
      }

      const handleBatch = (wd: string, items: SearchResult[], site: string) => {
        if (finished || ctrl.signal.aborted || !items.length) return
        const verdict = judgeBatch(items, wd, site)
        if (verdict.drop) {
          stats.junkDropped += items.length
          return
        }
        const fresh: SearchResult[] = []
        let counted = 0
        for (let index = 0; index < items.length; index += 1) {
          const item = items[index]
          if (!item.vod_name) continue
          const key = `${item.site_key}\u0000${item.vod_id}`
          if (seen.has(key)) continue
          seen.add(key)
          fresh.push(item)
          if (verdict.flags[index]) counted += 1
        }
        if (!fresh.length) return
        stats.relevant += counted
        for (const siteKey of verdict.sites) sites.add(siteKey)
        stats.sites = sites.size
        if (counted > 0) {
          // 相关进展：把 Wave1/Wave2 的闲时截止往后推（慢站正常查询因此不会误触发）
          lastActivityAt = now()
          if (wave1TimerPending || wave2TimerPending) scheduleWaves()
        }
        events.onBatch(fresh, { wd })
        if (saturated()) {
          stats.saturated = true
          cancelPendingWaves()
        }
        maybeFinish()
      }

      /**
       * 条件二跳：必须同时满足
       *  - 首轮联想已返回且强候选为空（raw 单路没给出纠错）
       *  - Wave1 判决点已到（约 1000ms 闲时触发）且主查询仍零相关、未饱和
       *  - 非纯拉丁/单字查询，且本查询尚未发起过二跳
       * 正常有结果的查询在 1000ms 前已有相关进展，不会走这里；二跳结果仍走同一候选预算（≤2 流）。
       */
      const maybeDeep = () => {
        if (!deps.deepSuggest || deepStarted || finished || ctrl.signal.aborted) return
        if (!wave1Evaluated || !suggestSettled) return
        if (suggestData.strong.length > 0) return
        if (plan.latin || Array.from(plan.main).length < 2) return
        if (saturated()) return
        // 未达饱和但已有“多站进展”（≥2 站或相关已到饱和量）→ 只可能是慢站正常查询，不做二跳；
        // 仅单站模糊相关（1 个 C 类站吐了几条）或零相关才视为“主查询没救回来”
        if (sites.size > 1 || stats.relevant >= relevantMin) return
        deepStarted = true
        deepPending = true
        const round = ++deepRound
        deepCtrl = new AbortController()
        const signal = deepCtrl.signal
        const close = () => {
          if (deepRound !== round) return
          deepPending = false
          if (deepDeadlineHandle != null) {
            timers.clear(deepDeadlineHandle)
            deepDeadlineHandle = null
          }
          deepCtrl = null
          maybeFinish()
        }
        deepDeadlineHandle = timers.set(() => {
          if (deepRound !== round) return
          deepDeadlineHandle = null
          deepCtrl?.abort()
          close()
        }, deepWaitMs)
        Promise.resolve()
          .then(() => deps.deepSuggest!(plan.raw, signal))
          .then(
            list => {
              if (deepRound !== round || finished || ctrl.signal.aborted) return
              offerCandidates(cleanList(list))
              close()
            },
            () => close()
          )
      }

      const onWave1 = () => {
        wave1Handle = null
        wave1TimerPending = false
        if (finished || ctrl.signal.aborted) return
        if (!saturated() && plan.variants.length > 0) {
          let firedAny = false
          for (const variant of plan.variants.slice(0, VARIANT_BUDGET)) {
            if (fire(variant.wd)) firedAny = true
          }
          if (firedAny) {
            lastActivityAt = now()
            scheduleWaves()
          }
        }
        wave1Evaluated = true
        if (saturated()) cancelPendingWaves()
        maybeDeep()
        maybeFinish()
      }

      const closeRound = () => {
        if (!wave2RoundPending) return
        wave2RoundPending = false
        if (deadlineHandle != null) {
          timers.clear(deadlineHandle)
          deadlineHandle = null
        }
        sources.clear()
        roundCtrl = null
        maybeFinish()
      }

      const popSource = (name: string) => {
        if (!wave2RoundPending) return
        sources.delete(name)
        if (sources.size === 0) closeRound()
      }

      const onWave2 = () => {
        wave2Handle = null
        wave2TimerPending = false
        if (finished || ctrl.signal.aborted) return
        if (saturated()) {
          maybeFinish()
          return
        }
        wave2Started = true
        wave2RoundPending = true
        roundCtrl = new AbortController()
        const roundSignal = roundCtrl.signal
        const onRunAbort = () => roundCtrl?.abort()
        ctrl.signal.addEventListener('abort', onRunAbort, { once: true })
        deadlineHandle = timers.set(() => {
          // 到点关轮：取消在途 TMDb，晚到的结果不再采用
          deadlineHandle = null
          ctrl.signal.removeEventListener('abort', onRunAbort)
          roundCtrl?.abort()
          closeRound()
        }, wave2WaitMs)

        if (suggestSettled) {
          offerCandidates(suggestData.titles)
        } else {
          sources.add('suggest')
        }
        sources.add('oracle')
        Promise.resolve()
          .then(() => deps.oracle(plan.raw, roundSignal))
          .then(
            value => {
              if (finished || ctrl.signal.aborted) return
              if (wave2RoundPending) offerCandidates(cleanList(value))
              popSource('oracle')
            },
            () => popSource('oracle')
          )
      }

      const startSuggestPrefetch = () => {
        let task: Promise<CascadeSuggestion>
        try {
          task = Promise.resolve(deps.suggest(plan.raw, ctrl.signal))
        } catch {
          task = Promise.resolve({})
        }
        task.then(
          result => {
            if (finished || ctrl.signal.aborted) return
            suggestSettled = true
            suggestData.strong = cleanList(result?.strong)
            stats.strong = suggestData.strong
            // Wave2 可用的候选顺序：强矫正（剩余）在前，普通候选在后
            suggestData.titles = cleanList([...suggestData.strong, ...cleanList(result?.titles)])
            // 强矫正立即发流：t≈70~200ms 就与 main 并行，不等饱和判决/不等 Wave1/Wave2
            const top = suggestData.strong.find(wd => wd !== plan.main)
            if (top) fireCandidate(top)
            if (wave2Started && wave2RoundPending) {
              offerCandidates(suggestData.titles)
              popSource('suggest')
            }
            maybeDeep()
          },
          () => {
            if (finished || ctrl.signal.aborted) return
            suggestSettled = true
            if (wave2Started && wave2RoundPending) popSource('suggest')
            maybeDeep()
          }
        )
      }

      // 先挂波次定时器（饱和时可被 cancel 清掉），再预取联想、发主流
      scheduleWaves()
      startSuggestPrefetch()
      fire(plan.main)

      abortActive = () => {
        if (finished) return
        finished = true
        wave1TimerPending = false
        wave2TimerPending = false
        clearTimers()
        ctrl.abort()
      }
    },
    abort() {
      abortActive?.()
      abortActive = null
    }
  }
}
