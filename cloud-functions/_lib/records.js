/**
 * 个人数据统一信封 —— 服务端仓储与校验（PostgREST / user_records 表）。
 *
 * 与前端契约 src/lib/sync/record.ts 对齐：
 * - 信封外壳 camelCase，数据库列 snake_case，只在 recordRow / recordFromRow 映射一次；
 * - payload 原样入库（jsonb），不做业务投影，因此换后端不需要数据转换。
 *
 * 这里只做「防御性校验」，不做「业务规范化」：客户端 store 才是字段语义的主人，
 * 服务端负责的是不让脏数据 / 超大载荷 / 未知 kind 进库。
 */

import { pgInsert, pgSelect, pgDelete } from './pg.js'
import { MAX_CLICK_ENTRIES, sanitizeClickEntries } from './clicks.js'

export const RECORD_KINDS = ['history', 'settings', 'search', 'clicks', 'taste']
export const RECORD_SCHEMA_VERSION = 1
export const SELF = 'self'

/** 单次 PUT 的字节上限，与 /api/history 同档。 */
export const MAX_RECORDS_BYTES = 64 * 1024
/** 每个 kind 的条数与字段长度上限。 */
export const RECORD_LIMITS = { history: 200, search: 20, clicks: MAX_CLICK_ENTRIES, settings: 1, taste: 256 }
const MAX_TEXT = 200
const MAX_SETTINGS_BYTES = 12 * 1024

/**
 * 服务端自己的节流口径（客户端的参数不可信，这里才是最终裁决）。
 * 历史在播放中高频变更，与 /api/history 同档压到 10 分钟；
 * 点击采集与历史同档压到 10 分钟，防止刷榜；
 * 设置与搜索词是用户显式操作，60 秒足够，且要保住「换设备马上能拿到」。
 */
export const RECORD_MIN_INTERVAL_MS = {
  history: 10 * 60 * 1000,
  settings: 60 * 1000,
  search: 60 * 1000,
  clicks: 10 * 60 * 1000,
  taste: 10 * 60 * 1000
}

const num = value => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
const text = (value, max = MAX_TEXT) =>
  typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : ''
const flag = value => value === true

/** 历史条目：与前端 toEntry 同口径（片名必需，其余缺省可容）。 */
function sanitizeHistoryEntry(raw) {
  if (!raw || typeof raw !== 'object') return null
  const name = text(raw.name)
  if (!name) return null
  const siteKey = text(raw.siteKey, 40)
  const vodId = text(raw.vodId, 80)
  const duration = num(raw.duration) > 0 ? num(raw.duration) : 0
  const position = Math.max(0, num(raw.position))
  return {
    id: siteKey && vodId ? `${siteKey}:${vodId}` : `cloud:${name}`,
    name,
    pic: text(raw.pic, 500),
    siteKey,
    vodId,
    siteName: text(raw.siteName, 40) || siteKey,
    episodeIndex: Math.max(0, Math.floor(num(raw.episodeIndex))),
    episodeName: text(raw.episodeName, 60) || '正片',
    position: duration > 0 ? Math.min(position, duration) : position,
    duration,
    completed: flag(raw.completed),
    fav: flag(raw.fav),
    updatedAt: Math.max(0, Math.floor(num(raw.updatedAt)))
  }
}

function sanitizeSearchEntry(raw) {
  if (!raw || typeof raw !== 'object') return null
  const term = text(raw.term, 40)
  const at = Math.floor(num(raw.at))
  return term && at > 0 ? { term, at } : null
}

/**
 * 设置与口味：不重做业务校验（那是 prefs store 的职责），只做结构护栏——
 * 逐层限制键数量（每层 64 个）、字符串长度（500）、数组长度（64）与嵌套深度（4），
 * 超限的部分裁掉或置空，宁可丢一点显示细节也不让异常结构整份落库。
 */
function clampStructure(value, depth = 0) {
  if (depth > 4) return null
  if (typeof value === 'string') return value.slice(0, 500)
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean' || value === null) return value
  if (Array.isArray(value)) return value.slice(0, 64).map(item => clampStructure(item, depth + 1))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, raw] of Object.entries(value).slice(0, 64)) {
      const clean = clampStructure(raw, depth + 1)
      if (clean !== undefined) out[key.slice(0, 64)] = clean
    }
    return out
  }
  return null
}

/** 校验并裁剪单个 payload。非法返回 null（调用方丢弃该条，不影响其余）。 */
export function sanitizePayload(kind, payload) {
  if (kind === 'history') {
    if (!Array.isArray(payload)) return null
    const seen = new Set()
    const entries = []
    for (const raw of payload.slice(0, RECORD_LIMITS.history)) {
      const entry = sanitizeHistoryEntry(raw)
      if (!entry || seen.has(entry.id)) continue
      seen.add(entry.id)
      entries.push(entry)
    }
    entries.sort((a, b) => b.updatedAt - a.updatedAt)
    return entries
  }

  if (kind === 'search') {
    if (!Array.isArray(payload)) return null
    const seen = new Set()
    const entries = []
    for (const raw of payload.slice(0, RECORD_LIMITS.search)) {
      const entry = sanitizeSearchEntry(raw)
      if (!entry) continue
      const key = entry.term.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      entries.push(entry)
    }
    entries.sort((a, b) => b.at - a.at)
    return entries
  }

  // 点击采集：每台设备存自己最近的一小段点击（上限 120 条），跨设备统计在聚合接口里按目标汇总。
  // kind 枚举、上限、去重窗口与字段护栏全部复用共享契约 _lib/clicks.js（与前端 click-log 同源）。
  if (kind === 'clicks') return sanitizeClickEntries(payload)

  if (kind === 'settings' || kind === 'taste') {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
    if (JSON.stringify(payload).length > MAX_SETTINGS_BYTES) return null
    return clampStructure(payload)
  }

  return null
}

/** 信封数组 → 服务端清洗后的行；整包超限或全部非法返回 null。 */
export function normalizeRecords(records) {
  if (!Array.isArray(records) || !records.length) return null
  if (JSON.stringify(records).length > MAX_RECORDS_BYTES) return null

  const rows = []
  const seen = new Set()
  for (const raw of records.slice(0, RECORD_KINDS.length)) {
    if (!raw || typeof raw !== 'object') continue
    const kind = text(raw.kind, 20)
    if (!RECORD_KINDS.includes(kind) || seen.has(kind)) continue
    const payload = sanitizePayload(kind, raw.payload)
    if (payload === null) continue
    seen.add(kind)
    rows.push({
      kind,
      id: SELF,
      schemaVersion: typeof raw.schemaVersion === 'number' ? raw.schemaVersion : RECORD_SCHEMA_VERSION,
      payload,
      updatedAt: Math.max(0, Math.floor(num(raw.updatedAt))) || Date.now()
    })
  }
  return rows.length ? rows : null
}

/** 信封 → 数据库行。updatedAt 是 epoch 毫秒，入库转 ISO（这是唯一一次格式转换，出库再转回来）。 */
export function recordRow(uid, rec) {
  return {
    uid,
    kind: rec.kind,
    id: rec.id,
    payload: rec.payload,
    schema_version: rec.schemaVersion,
    updated_at: new Date(rec.updatedAt).toISOString()
  }
}

/** 数据库行 → 信封。 */
export function recordFromRow(row) {
  const parsed = Date.parse(row.updated_at)
  return {
    kind: row.kind,
    id: row.id,
    schemaVersion: row.schema_version,
    payload: row.payload,
    updatedAt: Number.isFinite(parsed) ? parsed : 0
  }
}

/** 上传/覆盖若干条记录（按 (uid,kind,id) upsert）。 */
export async function recordUpsert(uid, records, env) {
  const rows = records.map(rec => recordRow(uid, rec))
  return pgInsert('user_records', rows, { onConflict: 'uid,kind,id' }, env)
}

/** 拉取某用户的全部记录。失败返回 null。 */
export async function recordSelect(uid, env, { limit = RECORD_KINDS.length } = {}) {
  const rows = await pgSelect(
    'user_records',
    { select: 'kind,id,payload,schema_version,updated_at', filters: { uid }, limit, order: 'kind.asc' },
    env
  )
  return rows ? rows.map(recordFromRow) : null
}

/** kind 合法性校验（服务端自己的判断，不依赖前端）。 */
export function isRecordKind(kind) {
  return typeof kind === 'string' && RECORD_KINDS.includes(kind)
}

/**
 * 删除记录。
 * - 传具体 kind：只删那一类；
 * - 传空串：删该用户全部记录（“删除我的云端数据”）；
 * - 无论哪种都强制带 uid 条件，绝不退化成全表删除。
 */
export async function recordDelete(uid, kind, env) {
  if (!uid) return false
  if (kind === '') return pgDelete('user_records', { uid }, env)
  if (!isRecordKind(kind)) return false
  return pgDelete('user_records', { uid, kind, id: SELF }, env)
}
