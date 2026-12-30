'use client'

/**
 * AI 搜索模型测速：逐个模型发一次真实请求，量「发出 → 整段回完」。
 * 非流式，所以不量首包；测量口径见 cloud-functions/api/bench.js。
 *
 * 设计要点：
 * - 状态放模块作用域：关掉设置浮层组件会卸载，但请求还在跑，重新打开要能接着看到
 *   「测速中 1/2」和已出的结果；
 * - 测速记录走统一存储容器 createStoredState（不直接碰 localStorage），
 *   下次打开仍能看到上次毫秒数，并据此做 10 分钟冷却，避免反复测速撞限流；
 * - 网络请求只走 src/lib/cache/http.ts 唯一出口，不直接 fetch。
 */
import { HttpError, request } from './cache/http'
import { createStoredState } from './storage/local-store'
import { STORAGE_KEYS, STORAGE_VERSION } from './storage/keys'

export interface BenchResult {
  id: string
  /** 实际调用的「厂商/模型」，用于排查 id 与模型是否对应 */
  model: string
  ok: boolean
  /** 这一次「发出 → 完整回复」的毫秒数；ok 为 false 时为 null */
  latency: number | null
  /** 失败原因，成功时为空串 */
  error: string
}

export type BenchStatus = 'idle' | 'running' | 'done'

export interface BenchState {
  status: BenchStatus
  results: Record<string, BenchResult>
  /** 已测完的个数，用于显示进度 */
  done: number
  total: number
  /** 本轮跑完的时间戳；0 表示还没测过。冷却以它为准。 */
  finishedAt: number
}

const INITIAL: BenchState = { status: 'idle', results: {}, done: 0, total: 0, finishedAt: 0 }

/** 两个模型之间留间隔，避免瞬时并发撞限流。 */
const MODEL_GAP_MS = 1_500
/** 限流是暂时的，等一会儿重试一次，别把「排队」当成「不可用」。 */
const RETRY_GAP_MS = 3_000
/** 单个模型的请求兜底：服务端 12 秒，再给网络留余量。 */
const REQUEST_TIMEOUT_MS = 20_000
/** 测速有成本，十分钟内不再允许重测。 */
export const COOLDOWN_MS = 600_000

let state: BenchState = INITIAL
let hydrated = false
const listeners = new Set<() => void>()

interface BenchRecord {
  results: Record<string, BenchResult>
  total: number
  finishedAt: number
}

const EMPTY_RECORD: BenchRecord = { results: {}, total: 0, finishedAt: 0 }

function sanitizeResult(value: unknown): BenchResult | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (typeof raw.id !== 'string') return null
  return {
    id: raw.id,
    model: typeof raw.model === 'string' ? raw.model : raw.id,
    ok: raw.ok === true,
    latency: typeof raw.latency === 'number' && Number.isFinite(raw.latency) ? raw.latency : null,
    error: typeof raw.error === 'string' ? raw.error : ''
  }
}

function sanitizeRecord(value: unknown): BenchRecord | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const results: Record<string, BenchResult> = {}
  if (raw.results && typeof raw.results === 'object') {
    for (const [id, item] of Object.entries(raw.results as Record<string, unknown>)) {
      const safe = sanitizeResult(item)
      if (safe && safe.id === id) results[id] = safe
    }
  }
  const finishedAt = typeof raw.finishedAt === 'number' && Number.isFinite(raw.finishedAt) ? raw.finishedAt : 0
  const total = typeof raw.total === 'number' && Number.isFinite(raw.total) ? raw.total : Object.keys(results).length
  return { results, total, finishedAt }
}

const benchRecordStore = createStoredState<BenchRecord>({
  key: STORAGE_KEYS.bench,
  version: STORAGE_VERSION,
  fallback: EMPTY_RECORD,
  sanitize: sanitizeRecord
})

function publish(next: BenchState) {
  state = next
  for (const listener of listeners) listener()
}

export function subscribeBench(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getBenchState() {
  return state
}

function saveRecord(results: Record<string, BenchResult>, total: number, finishedAt: number) {
  benchRecordStore.set({ results, total, finishedAt })
}

/** 组件挂载后调用：把上次的结果读回内存。仅执行一次。 */
export function hydrateBench() {
  if (hydrated || typeof window === 'undefined') return
  hydrated = true
  const record = benchRecordStore.get()
  if (!record.finishedAt || Object.keys(record.results).length === 0) return
  publish({
    status: 'done',
    results: record.results,
    done: Object.keys(record.results).length,
    total: record.total,
    finishedAt: record.finishedAt
  })
}

/** 距离可以再次测速还剩多少毫秒；0 表示现在就能测。 */
export function cooldownLeft(s: BenchState = state) {
  if (s.status === 'running' || !s.finishedAt) return 0
  return Math.max(0, s.finishedAt + COOLDOWN_MS - Date.now())
}

export function canBench(s: BenchState = state) {
  return s.status !== 'running' && cooldownLeft(s) === 0
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

async function measure(id: string): Promise<BenchResult> {
  try {
    const res = await request('/api/bench', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ models: [id] }),
      timeout: REQUEST_TIMEOUT_MS
    })
    const body = (await res.json().catch(() => null)) as
      | { results?: BenchResult[]; error?: string }
      | null
    return body?.results?.[0] ?? { id, model: id, ok: false, latency: null, error: '没有返回结果' }
  } catch (error) {
    if (error instanceof HttpError) {
      return { id, model: id, ok: false, latency: null, error: error.message || '请求失败' }
    }
    const timedOut =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    return { id, model: id, ok: false, latency: null, error: timedOut ? '请求超时' : '请求失败' }
  }
}

/** 逐个模型测：一次只打一个，前端控制节奏，失败也只是一格失败。 */
export async function runBench(ids: string[]) {
  if (!canBench() || ids.length === 0) return

  publish({ status: 'running', results: {}, done: 0, total: ids.length, finishedAt: 0 })

  for (const [index, id] of ids.entries()) {
    let result = await measure(id)

    // 429 是「稍后再试」，不是「这个模型不行」：等三秒再打一次。
    if (!result.ok && /429|1302|限流|访问量过大/.test(result.error)) {
      await sleep(RETRY_GAP_MS)
      if (state.status !== 'running') return
      result = await measure(id)
    }

    if (state.status !== 'running') return
    publish({
      ...state,
      results: { ...state.results, [id]: result },
      done: state.done + 1
    })

    if (index < ids.length - 1) await sleep(MODEL_GAP_MS)
  }

  if (state.status !== 'running') return
  const finishedAt = Date.now()
  publish({ ...state, status: 'done', finishedAt })
  saveRecord(state.results, state.total, finishedAt)
}

/** 1000 以内给毫秒，超过给一位小数的秒——面板窄，不做无意义的精度。 */
export function formatLatency(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return '—'
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`
}

/** 冷却倒计时：面板窄，只给分:秒。 */
export function formatCooldown(ms: number): string {
  const total = Math.ceil(ms / 1000)
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}
