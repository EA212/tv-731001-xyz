/**
 * 模型响应耗时：逐个模型发一次真实请求，量「发出 → 整段回完」。
 * 策展接口是非流式的，所以不量首包。测量口径见 cloud-functions/api/bench.js。
 *
 * 状态放在模块作用域而不是组件里：关掉设置浮层时组件会卸载，
 * 但请求还在跑，重新打开时要能接着看到「测速中 3/6」和已经出来的结果。
 * 卸载不中断，只有整轮跑完才结束。
 *
 * 结果与完成时间写进 localStorage：下次打开面板仍能看到上次的毫秒数，
 * 并据此执行 10 分钟冷却，避免反复点测速撞上厂商限流。
 */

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

/** 同一家厂商连打会撞账户级速率限制，两次请求之间留足间隔。 */
const MODEL_GAP_MS = 2_000
/** 限流是暂时的，等一会儿重试一次，别把「排队」当成「不可用」。 */
const RETRY_GAP_MS = 3_000
/** 单个模型的请求兜底：服务端 25 秒，再给网络留余量。 */
const REQUEST_TIMEOUT_MS = 35_000

/** 一轮测速的成本不低，十分钟内不再允许重测。 */
export const COOLDOWN_MS = 10 * 60 * 1000
const STORAGE_KEY = 'jilaotv:bench:v1'

let state: BenchState = INITIAL
let hydrated = false
const listeners = new Set<() => void>()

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

interface StoredRecord {
  results: Record<string, BenchResult>
  total: number
  finishedAt: number
}

function loadRecord(): StoredRecord | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredRecord> | null
    if (!parsed || typeof parsed !== 'object') return null
    if (!parsed.results || typeof parsed.results !== 'object') return null
    if (typeof parsed.finishedAt !== 'number') return null
    return {
      results: parsed.results as Record<string, BenchResult>,
      total: typeof parsed.total === 'number' ? parsed.total : Object.keys(parsed.results).length,
      finishedAt: parsed.finishedAt
    }
  } catch {
    return null
  }
}

function saveRecord(results: Record<string, BenchResult>, total: number, finishedAt: number) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ results, total, finishedAt }))
  } catch {
    // 隐私模式或配额满：只影响下次打开时的历史显示，不影响本次测速
  }
}

/** 组件挂载后调用：把上次的结果读回内存。仅执行一次。 */
export function hydrateBench() {
  if (hydrated || typeof window === 'undefined') return
  hydrated = true
  const record = loadRecord()
  if (!record) return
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
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const res = await fetch('/api/bench', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ models: [id] }),
      signal: controller.signal
    })
    const body = (await res.json().catch(() => null)) as
      | { results?: BenchResult[]; error?: string }
      | null
    if (!res.ok) throw new Error(body?.error || `HTTP ${res.status}`)
    return body?.results?.[0] ?? { id, model: id, ok: false, latency: null, error: '没有返回结果' }
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError'
    return { id, model: id, ok: false, latency: null, error: aborted ? '请求超时' : '请求失败' }
  } finally {
    clearTimeout(timer)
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
