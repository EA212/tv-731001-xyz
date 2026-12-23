/**
 * 个人数据统一信封 —— 服务端存储适配（PostgREST / user_records 表）。
 *
 * 与前端契约 src/lib/sync/record.ts 保持一致（字段命名：信封用 camelCase，
 * 数据库列用 snake_case，仅在 recordRow / recordSelect 做一次边界映射）。
 *
 * 本地与云端存同一 RecordEnvelope JSON：同步只搬字段、不转换。
 *
 * TODO(agent)：
 * 1. recordDelete —— PostgREST 的 DELETE 或建 SQL 函数走 pgRpc；
 * 2. migrateFromBlob —— 一次性把 _lib/history-store.js 的 h_<UID> 行文本迁入 user_records；
 * 3. 鉴权 —— 记录归属校验（uid 来自现有 jltv:identity Cookie，避免越权读写）。
 */

import { pgInsert, pgSelect } from './pg.js'

export const RECORD_KINDS = ['history', 'favorite', 'settings', 'taste', 'search']
export const RECORD_SCHEMA_VERSION = 1

/** 信封 → 数据库行。 */
export function recordRow(uid, rec) {
  return {
    uid,
    kind: rec.kind,
    id: rec.id,
    payload: rec.payload ?? {},
    schema_version: rec.schemaVersion ?? RECORD_SCHEMA_VERSION,
    updated_at: rec.updatedAt ?? new Date().toISOString()
  }
}

/** 数据库行 → 信封。 */
export function recordFromRow(row) {
  return {
    kind: row.kind,
    id: row.id,
    schemaVersion: row.schema_version,
    payload: row.payload,
    updatedAt: row.updated_at
  }
}

/** 上传/覆盖若干条记录（按 (uid,kind,id) upsert）。 */
export async function recordUpsert(env, uid, recs) {
  const rows = (Array.isArray(recs) ? recs : [recs]).map(r => recordRow(uid, r))
  return pgInsert('user_records', rows, { onConflict: 'uid,kind,id' }, env)
}

/** 拉取某用户记录（可按 kind 过滤，按 updated_at 倒序）。 */
export async function recordSelect(env, uid, { kind, limit = 500 } = {}) {
  const filters = { uid }
  if (kind) filters.kind = kind
  const rows = await pgSelect('user_records', {
    select: 'kind,id,payload,schema_version,updated_at',
    filters,
    limit,
    order: 'updated_at.desc'
  }, env)
  if (!rows) return null
  return rows.map(recordFromRow)
}

/**
 * 删除单条记录。
 * TODO(agent)：PostgREST DELETE（带 Prefer: return=minimal）或 pgRpc('delete_user_record', {uid,kind,id})。
 */
export async function recordDelete(env, uid, kind, id) {
  throw new Error(`recordDelete 未实现（uid=${uid}, kind=${kind}, id=${id}）`)
}

/**
 * 一次性迁移：把 Blob 里 h_<UID> 行文本转为 user_records。
 * TODO(agent)：读 _lib/history-store.js 现有数据，按历史记录 kind='history' 写入，幂等可重入。
 */
export async function migrateFromBlob(env, uid) {
  throw new Error(`migrateFromBlob 未实现（uid=${uid}）`)
}
