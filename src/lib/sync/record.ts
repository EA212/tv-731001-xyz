/**
 * 个人数据统一信封（Layer 1 契约，前端与云端共享同一结构）。
 *
 * 设计原则（大厂规范）：
 * - 本地 localStorage 与云端 PG 存「同一份 JSON 结构」，本地是副本、云端是权威源；
 * - 同步 = 原样搬运 + 按 updatedAt 合并，任何一端都不做字段转换；
 * - 迁移 = 导出/导入同一格式，换存储后端（Blob / PG / KV）只换适配器，视图层无感。
 *
 * 记录四要素：kind（类别）+ id（类内唯一键）+ payload（业务数据）+ 元信息。
 */

/** 记录类别。新增类别时扩展此联合类型与 RECORD_KINDS。 */
export type RecordKind = 'history' | 'favorite' | 'settings' | 'taste' | 'search'

export const RECORD_KINDS: readonly RecordKind[] = ['history', 'favorite', 'settings', 'taste', 'search']

/** 信封 schema 版本：结构变更时 +1，旧版本按迁移函数升级，不强行转换。 */
export const RECORD_SCHEMA_VERSION = 1

/** 统一记录信封。payload 由各 kind 定义自己的字段，但信封外壳完全一致。 */
export interface RecordEnvelope<P = unknown> {
  kind: RecordKind
  id: string
  schemaVersion: number
  payload: P
  updatedAt: string // ISO 8601
}

/** 本地存储 key：rec:<kind>:<id>，与云端 (uid, kind, id) 一一对应。 */
export function recordKey(kind: RecordKind, id: string): string {
  return `rec:${kind}:${id}`
}

/** 创建一条记录。 */
export function createRecord<P>(kind: RecordKind, id: string, payload: P, updatedAt = new Date().toISOString()): RecordEnvelope<P> {
  return { kind, id, schemaVersion: RECORD_SCHEMA_VERSION, payload, updatedAt }
}

/** 序列化为字符串（本地存储 / 上传 body）。 */
export function serializeRecord(rec: RecordEnvelope<unknown>): string {
  return JSON.stringify(rec)
}

/** 反序列化；结构不符或版本过旧时返回 null（由迁移逻辑接管）。 */
export function parseRecord(text: string): RecordEnvelope<unknown> | null {
  try {
    const v = JSON.parse(text)
    if (!v || typeof v !== 'object') return null
    if (!RECORD_KINDS.includes(v.kind) || typeof v.id !== 'string') return null
    return v as RecordEnvelope<unknown>
  } catch {
    return null
  }
}

/**
 * 本地 / 云端存储适配器接口（Layer 2）。两端各自实现同一接口，迁移只换实现。
 * TODO(agent)：实现 LocalRecordAdapter（localStorage，key=recordKey）与 RemoteRecordAdapter
 *（走 /api/records，POST 上传 / GET 拉取，按 updatedAt 合并）。
 */
export interface RecordStore {
  get: (kind: RecordKind, id: string) => RecordEnvelope<unknown> | null | Promise<RecordEnvelope<unknown> | null>
  put: (rec: RecordEnvelope<unknown>) => void | Promise<void>
  delete: (kind: RecordKind, id: string) => void | Promise<void>
  list: (kind?: RecordKind) => RecordEnvelope<unknown>[] | Promise<RecordEnvelope<unknown>[]>
}

/**
 * 合并规则：同 (kind, id) 取 updatedAt 较新者。
 * TODO(agent)：实现 mergeRecords(remote[], local[]) → 合并后的全量记录数组。
 */
export function newerRecord(a: RecordEnvelope<unknown>, b: RecordEnvelope<unknown>): RecordEnvelope<unknown> {
  return new Date(a.updatedAt) >= new Date(b.updatedAt) ? a : b
}
