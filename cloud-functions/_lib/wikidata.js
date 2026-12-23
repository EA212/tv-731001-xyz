/**
 * Wikidata SPARQL 网关（ID 对齐 / 基础属性）。
 *
 * 文档：https://www.wikidata.org/wiki/Wikidata:SPARQL_query_service/API
 * 端点：官方 query.wikidata.org 与 query-next.wikidata.org 都被 Wikimedia 按本项目的
 *      线上出口 IP 拦了（403 Too Many Reqs / 429 suspect automated），所以默认走
 *      QLever 的 Wikidata 镜像（线上实测 200）。
 * 限额：QLever 匿名配额按 IP 算查询时间（600s/小时），超限 429；查询上限 60s。
 * 失败统一返回 null，不抛错。
 *
 * 常用属性：P345 = IMDb ID，P4947 = TMDB ID，P31 = 类型，P577 = 上映日期，
 *           P57 = 导演，P161 = 演员，P136 = 流派，P364 = 原语言。
 */
const ENDPOINT = 'https://qlever.cs.uni-freiburg.de/api/wikidata'
const TIMEOUT_MS = 15000
const PREFIX_WDT = 'PREFIX wdt: <http://www.wikidata.org/prop/direct/>\n'

/**
 * 跑一条 SPARQL，返回拍平后的行 [{ 变量: 值 }]；空结果返回 []，失败返回 null。
 * 查询里没写 PREFIX wdt: 时会自动补上。
 *
 * @param {string} query
 * @returns {Promise<Array<Record<string, string>> | null>}
 */
export async function wikidataQuery(query) {
  if (typeof query !== 'string' || !query.trim()) return null
  const sparql = /PREFIX\s+wdt:/i.test(query) ? query : PREFIX_WDT + query

  try {
    const res = await fetch(`${ENDPOINT}?query=${encodeURIComponent(sparql)}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        accept: 'application/sparql-results+json',
        'user-agent': 'JilaoTV/1.0 (https://tv.731001.xyz)'
      }
    })
    if (!res.ok) return null
    const data = await res.json()
    const bindings = data?.results?.bindings ?? data?.res?.bindings
    if (!Array.isArray(bindings)) return null
    return bindings.map(row => {
      const out = {}
      for (const [key, cell] of Object.entries(row)) out[key] = String(cell?.value ?? '')
      return out
    })
  } catch {
    return null
  }
}

/**
 * ID 对齐：给 TMDB id 或 IMDb id，返回同一作品在 Wikidata 上的另一方 id。
 * 例：wikidataAlign({ tmdbId: 550 }) → { tmdbId: '550', imdbId: 'tt0137523' }
 * 对不上 / 失败返回 null。
 *
 * @param {{ tmdbId?: string|number, imdbId?: string }} ids
 * @returns {Promise<{ tmdbId: string, imdbId: string } | null>}
 */
export async function wikidataAlign({ tmdbId, imdbId } = {}) {
  const safe = value => String(value).replace(/["\\\s]/g, '')
  let anchor = ''
  if (tmdbId) anchor = `?film wdt:P4947 "${safe(tmdbId)}" .`
  else if (imdbId) anchor = `?film wdt:P345 "${safe(imdbId)}" .`
  else return null

  const rows = await wikidataQuery(
    `SELECT ?imdb ?tmdb WHERE { ${anchor} ?film wdt:P345 ?imdb ; wdt:P4947 ?tmdb . } LIMIT 1`
  )
  const row = rows?.[0]
  return row ? { tmdbId: row.tmdb, imdbId: row.imdb } : null
}
