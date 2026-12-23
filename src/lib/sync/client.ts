'use client'

/**
 * 统一信封的同步客户端。
 *
 * 与 history/sync.ts 同一套纪律：单飞行 + 尾随合并、失败静默、下行按会话节流。
 * 区别只在载荷——这里传各 store 的原样对象，不再经过压缩行格式，
 * 所以「本地→云端→本地」全程无字段翻译。
 *
 * 上行触发方式是订阅 store，而不是在每个业务点手动加一句 push：
 * 业务点散落六处（播放、收藏、清空、改名、设置、搜索），漏接一处就会造成
 * 「这台设备改了、那台设备永远看不到」的静默不一致。订阅只接一次，覆盖全部路径。
 *
 * 与旧 /api/history 的两点不同（都是这次踩过的坑）：
 * 1. 失败必须回队——request() 对非 2xx 是抛 HttpError，不进 then；不回队就会把
 *    「本机改了、云端没收到」的变更悄悄丢掉，直到下次再改才重发。
 * 2. 服务端按 kind 限流（429 带 retryAfter），客户端必须尊重它并退避，
 *    否则播放中每几秒一次的上行会持续撞同一扇门。
 */
import { RESOURCES } from '../cache'
import { HttpError, request } from '../cache/http'
import { identityStore, readUid } from '../identity'
import { lastSyncedHash, markSynced, resetCursor } from './cursor'
import { SYNCED_KINDS, hashValue, kindIO } from './kinds'
import { wrapRecord, type RecordEnvelope, type RecordKind } from './record'

const ENDPOINT = '/api/records'
/** 每人每类一行，键固定；换 UID 时按这个键失效。 */
const PULL_KEY = 'self'
/** 变更后等一会儿再传：把连续操作（拖进度、连点收藏）合并成一次请求。 */
const PUSH_DELAY_MS = 4000
/** 网络抖动 / 5xx 且服务端没给 retryAfter 时的首次重试间隔，之后翻倍。 */
const RETRY_DELAY_MS = 30_000
/** 连续失败的重试上限：退避到这里不再拉长，但也不放弃（云端恢复后还能补上）。 */
const MAX_RETRY_DELAY_MS = 600_000

interface Pending {
  envelope: RecordEnvelope<unknown>
  /** 采集当时的内容指纹：成功后按它推进水位（不要事后重读——期间的改动还没发出去）。 */
  hash: string
}

let inflight: Promise<void> | null = null
/** kind → 待发记录。同类只留最后一份，不同类互不阻塞。 */
let queued: Partial<Record<RecordKind, Pending>> = {}
let timer: ReturnType<typeof setTimeout> | null = null
let started = false
/** kind → 最早可再次上行的时刻（毫秒），来自服务端 429 / 200 里的 retryAfter 或退避。 */
let nextAllowedAt: Partial<Record<RecordKind, number>> = {}
/** kind → 连续失败次数，用于指数退避；成功即清零。 */
let failures: Partial<Record<RecordKind, number>> = {}
/** 换身份时递增：在途请求回来后若代数已变，丢弃其结果（不能把旧身份的水位写给新身份）。 */
let generation = 0

function queueSize(): number {
  return Object.keys(queued).length
}

/** 收集与上次同步不一致的 kind；内容没变就一个字节都不发。 */
function collectChanges(kinds: readonly RecordKind[]): Pending[] {
  const out: Pending[] = []
  for (const kind of kinds) {
    const io = kindIO(kind)
    if (!io) continue
    const payload = io.read()
    if (io.skipWhenEmpty && Array.isArray(payload) && payload.length === 0) continue
    const hash = hashValue(payload)
    if (hash === lastSyncedHash(kind)) continue
    out.push({ envelope: wrapRecord(kind, payload, Date.now()), hash })
  }
  return out
}

/**
 * 触发上行。空数据同样要发——「清空历史」也是一次需要同步的变更。
 */
export function pushRecords(kinds?: readonly RecordKind[]): void {
  if (!readUid()) return
  for (const item of collectChanges(kinds ?? SYNCED_KINDS)) queued[item.envelope.kind] = item
  if (queueSize()) schedule(PUSH_DELAY_MS)
}

function schedule(delay: number): void {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    flush()
  }, Math.max(0, delay))
}

/** 还有待发记录时，按「最早解禁时刻」排下一次 flush；已解禁的立刻排。 */
function scheduleNext(): void {
  if (!queueSize()) return
  const now = Date.now()
  let earliest = Infinity
  for (const item of Object.values(queued) as Pending[]) {
    const until = nextAllowedAt[item.envelope.kind] ?? 0
    if (until <= now) {
      earliest = 0
      break
    }
    earliest = Math.min(earliest, until)
  }
  if (earliest !== Infinity) schedule(earliest - now)
}

function flush(): void {
  if (inflight) return // 上一发结束后会自己再排一次
  const now = Date.now()
  const ready: Pending[] = []
  let earliest = Infinity
  for (const item of Object.values(queued) as Pending[]) {
    const kind = item.envelope.kind
    // 入队后被别的路径同步过（例如回填先推进了水位）：丢掉这份旧的，不必再发。
    if (item.hash === lastSyncedHash(kind)) {
      delete queued[kind]
      continue
    }
    const until = nextAllowedAt[kind] ?? 0
    if (until <= now) ready.push(item)
    else earliest = Math.min(earliest, until)
  }
  if (!ready.length) {
    if (earliest !== Infinity) schedule(earliest - now)
    return
  }
  for (const item of ready) delete queued[item.envelope.kind]

  inflight = send(ready).finally(() => {
    inflight = null
    scheduleNext()
  })
}

/**
 * 发送一批记录并处理服务端的部分受理与失败重试。
 *
 * 成功响应：{ kinds: 已受理[], waiting: [{ kind, retryAfter }] } ——
 * 已受理的推进水位；被限流的回队并按 retryAfter 退避。
 * 失败：400/401/413 重试无意义（载荷问题 / 没有合法身份），丢掉等下次变更；
 * 429 按服务端给的 retryAfter 退避；网络错误与 5xx 按指数退避重试。
 */
async function send(ready: Pending[]): Promise<void> {
  const gen = generation
  try {
    const res = await request(ENDPOINT, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ records: ready.map(item => item.envelope) }),
      credentials: 'same-origin',
      // 页面正在关闭时也能发出：载荷上限 64 KB，实际约 20 KB。
      keepalive: true
    })
    const data = (await res.json().catch(() => null)) as
      | { kinds?: unknown; waiting?: unknown }
      | null
    if (gen !== generation) return

    const accepted = new Set<string>(
      Array.isArray(data?.kinds)
        ? data.kinds.filter((kind): kind is string => typeof kind === 'string')
        : ready.map(item => item.envelope.kind)
    )
    const waiting: Partial<Record<RecordKind, number>> = {}
    for (const raw of Array.isArray(data?.waiting) ? data.waiting : []) {
      if (!raw || typeof raw !== 'object') continue
      const item = raw as { kind?: unknown; retryAfter?: unknown }
      if (typeof item.kind !== 'string') continue
      const seconds = Number(item.retryAfter)
      if (Number.isFinite(seconds) && seconds > 0) waiting[item.kind as RecordKind] = seconds
    }

    for (const item of ready) {
      const kind = item.envelope.kind
      if (accepted.has(kind)) {
        failures[kind] = 0
        markSynced(kind, item.hash)
      } else {
        requeue(item, waiting[kind])
      }
    }
  } catch (error) {
    if (gen !== generation) return
    const status = error instanceof HttpError ? error.status : 0
    // 载荷非法 / 没有合法身份 / 过大：重试同样的内容没有意义，等下次变更自然重来。
    if (status === 400 || status === 401 || status === 413) return

    const retryAfter = error instanceof HttpError ? error.retryAfterSeconds : undefined
    // 必须回队：不能因为一次失败就丢掉「本机改了、云端没收到」的变更。
    for (const item of ready) requeue(item, retryAfter)
  }
}

function requeue(item: Pending, waitSeconds: number | undefined): void {
  const kind = item.envelope.kind
  if (waitSeconds && waitSeconds > 0) {
    // 服务端点名了等待秒数（429 限流）：照它说的等。
    nextAllowedAt[kind] = Date.now() + waitSeconds * 1000
  } else {
    const count = (failures[kind] ?? 0) + 1
    failures[kind] = count
    const backoff = Math.min(RETRY_DELAY_MS * 2 ** (count - 1), MAX_RETRY_DELAY_MS)
    nextAllowedAt[kind] = Date.now() + backoff
  }
  // 同类已有更新的内容时不回填旧快照。
  if (!queued[kind]) queued[kind] = item
}

/**
 * 下行并回填。
 *
 * 设置类是「整体一份」的语义，本地有未上传的改动时不能被远端盖掉，
 * 否则会丢这台设备刚做的调整；历史与搜索词是并集合并，不受此限制。
 */
export function pullRecords(): Promise<RecordEnvelope<unknown>[]> {
  if (!readUid()) return Promise.resolve([])
  return RESOURCES.recordsPull
    .load(PULL_KEY)
    .then(list => {
      const records = list ?? []
      for (const rec of records) {
        const io = kindIO(rec.kind)
        if (!io) continue
        const localHash = hashValue(io.read())
        const synced = lastSyncedHash(rec.kind)
        // 设置是整份覆盖语义：本机有尚未上传的改动时保留本机，随后 push 覆盖云端。
        if (rec.kind === 'settings' && synced && localHash !== synced) continue

        // 先记「云端那份已达」，再 apply：apply 会同步触发 store 订阅，
        // 届时本地与云端一致就不会入队；本地有并集外的内容则自然入队补传。
        markSynced(rec.kind, hashValue(rec.payload))
        io.apply(rec.payload)
      }
      // 远端没有的类别也要补传：首次启用统一同步时，存量本地数据不该被漏掉。
      pushRecords(SYNCED_KINDS)
      return records
    })
    .catch(() => [])
}

/**
 * 启动同步：拉一次远端，然后订阅各 store 的变更。
 * 幂等——热重载或多处调用都只会生效一次。
 */
export function startRecordSync(): void {
  if (started || typeof window === 'undefined') return
  started = true

  void pullRecords()

  for (const kind of SYNCED_KINDS) {
    kindIO(kind)?.subscribe(() => pushRecords([kind]))
  }

  // 换身份后旧水位与旧缓存都不再属于自己。
  // 只认 UID 真的变了的情况：ensureUid 首次落盘也会触发订阅，那一次不该再拉。
  let lastUid = readUid()
  identityStore.subscribe(() => {
    const next = readUid()
    if (next === lastUid) return
    lastUid = next
    resetRecordSync()
    void pullRecords()
  })
}

/** 换 UID / 清空数据：作废水位、缓存与在途请求，避免把上一个身份的数据当成自己的。 */
export function resetRecordSync(): void {
  generation += 1
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  queued = {}
  nextAllowedAt = {}
  failures = {}
  resetCursor()
  RESOURCES.recordsPull.invalidate(PULL_KEY)
}
