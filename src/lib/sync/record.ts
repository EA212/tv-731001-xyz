'use client'

/**
 * 个人数据统一信封（Layer 1 契约）。
 *
 * 要解决的真实问题：本地存 WatchEntry[]（秒级全量），云端 /api/history 存压缩行格式
 * （day + minute + episode + fav + 片名），中间靠 codec 双向翻译。格式不一致导致
 * 换后端 / 导出导入 / 排障都要先转换一次，而且云端那份是有损的（没有封面、线路、进度秒数）。
 *
 * 统一做法：
 * - 本地各 store 仍是唯一事实来源，不再抄第三份（避免双写与漂移）；
 * - 信封的 payload 就等于该 store 的 data 对象，上传就是「原样装箱」，落地就是「原样解箱」；
 * - 本地与云端持有同一份 JSON，迁移 = 导出这份 JSON 再导入，零转换；
 * - 换存储后端（PG / KV / Blob）只换服务端仓储实现，信封与视图层都不动。
 *
 * 各 kind 的 payload 类型（不在类型层重复声明，取值以各 store 的 sanitize 为准）：
 * - history  → WatchEntry[]        （含 fav 标志位，收藏视图由它过滤得出）
 * - settings → Preferences
 * - search   → SearchEntry[]
 * - clicks   → ClickEntry[]          （点击行为记录，仅作站内点击率内参）
 * - taste    → Record<string, number>（预留：口味画像算法未落地）
 */

/**
 * 记录类别。每个 kind 在云端只有一行（id 固定 'self'），整份数据一次搬运。
 *
 * 没有 'favorite'：watch-history 里收藏与观看本就是同一条记录的 fav 标志位
 * （源码注释："收藏与历史共用同一条数据，不再另存一份收藏"）。再开一个 kind 就是
 * 第二个事实来源，换设备回填时两边会互相打架。收藏视图由 fav 过滤得出。
 *
 * 'taste' 是给口味画像预留的槽位：等画像算法落地再接进来，不提前建表也不提前写假数据。
 */
export type RecordKind = 'history' | 'settings' | 'search' | 'clicks' | 'taste'

export const RECORD_KINDS: readonly RecordKind[] = ['history', 'settings', 'search', 'clicks', 'taste']

/** 每个 kind 一行，id 固定。 */
const SELF = 'self'

/** 信封 schema 版本：结构变更时 +1，旧版本按迁移函数升级，不强行转换。 */
const RECORD_SCHEMA_VERSION = 1

/** 统一记录信封。payload 由各 kind 定义自己的字段，但信封外壳完全一致。 */
export interface RecordEnvelope<P = unknown> {
  kind: RecordKind
  id: string
  schemaVersion: number
  payload: P
  /** epoch 毫秒：与 WatchEntry.updatedAt / SearchEntry.at 同一口径，避免 ISO 往返与时区歧义 */
  updatedAt: number
}

/**
 * 装箱：payload 原样放入，不做转换。
 * payload 取 unknown——同步层是按 kind 查表读出来的，类型收窄发生在各 store 的 sanitize 里，
 * 这里再套一层泛型只会逼调用方写无意义的断言。
 * updatedAt 由调用方给出：取本次检测到内容变化的时刻（不是空转刷新的 now）。
 */
export function wrapRecord(kind: RecordKind, payload: unknown, updatedAt: number): RecordEnvelope<unknown> {
  return { kind, id: SELF, schemaVersion: RECORD_SCHEMA_VERSION, payload, updatedAt }
}

function isRecordKind(value: unknown): value is RecordKind {
  return typeof value === 'string' && (RECORD_KINDS as readonly string[]).includes(value)
}

/** 宽松解析：只保证信封外壳合法，payload 由各 store 自己的 sanitize 兜底。 */
export function parseRecord(value: unknown): RecordEnvelope<unknown> | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (!isRecordKind(raw.kind)) return null
  if (raw.id !== SELF) return null
  if (typeof raw.updatedAt !== 'number' || !Number.isFinite(raw.updatedAt)) return null
  if (raw.payload === undefined || raw.payload === null) return null
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0
  if (version > RECORD_SCHEMA_VERSION) return null
  return {
    kind: raw.kind,
    id: SELF,
    schemaVersion: version,
    payload: raw.payload,
    updatedAt: raw.updatedAt
  }
}
