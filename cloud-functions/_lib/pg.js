/**
 * EdgeOne Makers PostgreSQL 极简适配层（PostgREST / Data API）。
 *
 * 只做 DML：读（select）、写（insert/upsert）、调用 SQL 函数（rpc）。
 * 建表等 DDL 走 db/migrations/*.sql（控制台 SQL 编辑器或后续 SDK），不在这里做。
 *
 * 密钥约定：
 * - MY_PG_URL / MY_PG_PUBLISHABLE_KEY / MY_PG_SECRET_KEY 由平台绑定项目后注入；
 * - 服务端统一用 SECRET_KEY（service role，可绕过 RLS），私钥绝不出现在前端；
 * - 本地开发把这三项写进 .env.local（已被 .gitignore 排除）。
 *
 * 兜底原则：任何写入失败都返回 null，由调用方降级（见 api/rankings.js），
 * 数据库不可用不影响现有页面。
 */

/** 从运行环境读取连接信息；EdgeOne 函数注入在 context.env，本地在 process.env。 */
export function pgEnv(env = {}) {
  const e = env ?? globalThis.process?.env ?? {}
  const url = e.MY_PG_URL ?? globalThis.process?.env?.MY_PG_URL ?? ''
  const publishableKey = e.MY_PG_PUBLISHABLE_KEY ?? globalThis.process?.env?.MY_PG_PUBLISHABLE_KEY ?? ''
  const secretKey = e.MY_PG_SECRET_KEY ?? globalThis.process?.env?.MY_PG_SECRET_KEY ?? ''
  return {
    ready: Boolean(url && secretKey),
    url,
    publishableKey,
    secretKey
  }
}

/** 服务端用 secret key（service role）。 */
function headers(cfg) {
  return {
    apikey: cfg.secretKey,
    Authorization: `Bearer ${cfg.secretKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json'
  }
}

/**
 * 过滤条件 → PostgREST 查询参数。
 * 值可以是标量（eq）、数组（in）或 { op, value }（gte / lt / like 等）。
 */
function setFilters(searchParams, filters = {}) {
  for (const [column, raw] of Object.entries(filters)) {
    if (raw === undefined || raw === null) continue
    if (Array.isArray(raw)) {
      searchParams.set(column, `in.(${raw.map(v => String(v).replace(/[(),]/g, '')).join(',')})`)
    } else if (typeof raw === 'object') {
      searchParams.set(column, `${raw.op ?? 'eq'}.${raw.value}`)
    } else {
      searchParams.set(column, `eq.${raw}`)
    }
  }
}

/**
 * 查询若干行。filters 形如 { key: value }，转成 ?key=eq.value。
 * @returns {Promise<Array|null>} 失败返回 null
 */
export async function pgSelect(table, { select = '*', filters = {}, limit = 100, order, timeoutMs = 10_000 } = {}, env) {
  const cfg = pgEnv(env)
  if (!cfg.ready) return null
  const url = new URL(`${cfg.url}/${table}`)
  url.searchParams.set('select', select)
  setFilters(url.searchParams, filters)
  if (limit) url.searchParams.set('limit', String(limit))
  if (order) url.searchParams.set('order', order)
  try {
    const res = await fetch(url, { headers: headers(cfg), signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) return null
    // 必须 await：`return res.json()` 不 await 时，读 body 阶段的超时/断流会逃出 try/catch 直接抛给调用方。
    return await res.json()
  } catch {
    return null
  }
}

/**
 * 写入若干行；传 onConflict 时按主键 upsert（merge-duplicates）。
 * @returns {Promise<boolean>} 是否写入成功
 */
export async function pgInsert(table, rows, { onConflict } = {}, env) {
  const cfg = pgEnv(env)
  if (!cfg.ready || !Array.isArray(rows) || rows.length === 0) return false
  try {
    const url = new URL(`${cfg.url}/${table}`)
    const h = headers(cfg)
    if (onConflict) {
      h.Prefer = 'resolution=merge-duplicates'
      url.searchParams.set('on_conflict', onConflict)
    } else {
      h.Prefer = 'return=minimal'
    }
    const res = await fetch(url, {
      method: 'POST',
      headers: h,
      body: JSON.stringify(rows),
      signal: AbortSignal.timeout(10_000)
    })
    return res.ok
  } catch {
    return false
  }
}

/**
 * 删除若干行。必须给出至少一个过滤条件，空条件一律拒绝（防误删全表）。
 * @returns {Promise<boolean>} 是否删除成功
 */
export async function pgDelete(table, filters = {}, env) {
  const cfg = pgEnv(env)
  if (!cfg.ready || Object.keys(filters).length === 0) return false
  try {
    const url = new URL(`${cfg.url}/${table}`)
    setFilters(url.searchParams, filters)
    const res = await fetch(url, {
      method: 'DELETE',
      headers: { ...headers(cfg), Prefer: 'return=minimal' },
      signal: AbortSignal.timeout(10_000)
    })
    return res.ok
  } catch {
    return false
  }
}

/**
 * 调用已建好的 SQL 函数（PostgREST 的 /rpc/{fn}）。
 * @returns {Promise<any|null>} 失败返回 null
 */
export async function pgRpc(fn, params = {}, env) {
  const cfg = pgEnv(env)
  if (!cfg.ready) return null
  try {
    const res = await fetch(`${cfg.url}/rpc/${fn}`, {
      method: 'POST',
      headers: headers(cfg),
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(10_000)
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}
