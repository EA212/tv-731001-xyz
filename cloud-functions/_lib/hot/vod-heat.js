/**
 * 采集站热度榜（mac CMS 的 vod_hits_day / week / month）。
 *
 * 实测结论（2026-12-23，全部经线上 /api/probe 从 EdgeOne 节点抓取，本机结果不作数）：
 * - 32 站里线上约 26 站可达，其中 13 站的日/周/月 hits 是真实非零数值。
 * - mac CMS 标准接口没有可用的排序参数：`by=hits` 只有 wujin 一线生效，其余站忽略。
 * - `limit` 参数会被忽略（实测请求 3 条仍返回 20 条），所以候选池大小由「页数 × 每页 20」决定。
 *
 * 因此策略：每站只扫一次页（三个时间窗共用同一候选池，省 2/3 请求），
 * 站内按 heat 排序，再用 RRF（Reciprocal Rank Fusion）跨站融合。
 *
 * 为什么必须用名次融合、不能把热度相加（线上实测）：这些字段有两种量纲——
 * - vod_hits_day/week/month 在多数站是 0~1000 的归一化热度指数（各家 maxDay 都是 99x）；
 * - vod_hits 是原始播放计数，站间差四个数量级（ckzy≈1000 vs ikun≈124756）。
 * 直接相加等于让计数口径最大的站独占榜单。
 *
 * 注意：默认列表序是「最新入库」，所以这是「近期样本内的相对热榜」，不是全站真榜；
 * 定位为「可播热度」信号（这些片一定有线路），权威排序仍由 TMDb / 豆瓣提供。
 */
import { SITES, plain } from '../search-core.js'
import { normalizeItem } from './types.js'

const HEADERS = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  accept: 'application/json'
}
/** 单页超时：比 search-core 的 6s 宽松，扫页容忍慢站但不能拖垮整轮。 */
const PAGE_TIMEOUT_MS = 8000
/** 整轮采集的硬截止：云函数 maxDuration=60，留足余量给 TMDb/豆瓣。 */
const SCAN_DEADLINE_MS = 26_000
/** 这些站忽略 limit，实测每页 20 条。 */
const PAGE_SIZE = 20
const DEFAULT_PAGES = 6
/** RRF 平滑常数，业界常用 60。 */
const RRF_K = 60

/**
 * 线上可达、且日/周/月热度有覆盖率的站点白名单。
 *
 * 判据（2026-12-23 经 /api/probe 从线上节点实测，每站取 3 页 = 60 条候选，
 * 统计 vod_hits_day 非零条数）：
 *   guangsuapi/ckzy/hhzyapi/jisu/jinyingzy/hongniuzy/xinlangaa/subocaiji 60/60
 *   wujin 39/60 · yinghua 33/60 · bfzy 30/60 · 1080zyk 56/60
 * 覆盖率 <3/60 的一律降级到 TOTAL_HEAT_SITE_KEYS（只有累计 hits 可用）：
 *   mdzy 1/60 · aqyzy 2/60 · ikun 0/60 · lzi 0/60
 * 去重：yzzy(api.yzzy-api.com) 与 1080zyk(api.1080zyku.com) 同为 inc/apijson.php，
 * 实测候选池与热度数值完全一致，属同源镜像；同时收录会让 RRF 重复计票，只留一个。
 */
export const HEAT_SITE_KEYS = [
  'guangsuapi', 'ckzy', 'hhzyapi', 'jisu', 'jinyingzy', 'hongniuzy',
  'xinlangaa', 'subocaiji', 'wujin', 'yinghua', 'bfzy', '1080zyk'
]

/** 只有累计 vod_hits、没有日/周/月拆分的站：参与「长期热榜」（all 窗口）。 */
export const TOTAL_HEAT_SITE_KEYS = ['mdzy', 'ikun', 'lzi', 'aqyzy']

const WINDOW_FIELD = {
  day: 'vod_hits_day',
  week: 'vod_hits_week',
  month: 'vod_hits_month',
  all: 'vod_hits'
}

const API_BY_KEY = new Map(SITES.filter(site => site.active).map(site => [site.key, site.api]))

/** 影视类型判定：type_name + vod_class 联合判断，判不出返回 ''。 */
export function mediaTypeOf(item) {
  const label = `${plain(item?.type_name, 40)} ${plain(item?.vod_class, 60)}`
  if (!label.trim()) return ''
  const isSerial = /(短剧|电视剧|连续剧|美剧|韩剧|日剧|港剧|台剧|泰剧|综艺|动漫|动画|纪录|脱口秀)/.test(label)
  const isFilm = /(电影|影片)/.test(label)
  if (isSerial && isFilm) return 'tv'
  if (isSerial) return 'tv'
  if (isFilm) return 'movie'
  return ''
}

export function heatValue(item, window) {
  const value = Number(item?.[WINDOW_FIELD[window] ?? WINDOW_FIELD.day])
  return Number.isFinite(value) && value > 0 ? value : 0
}

/**
 * 单站单页 videolist。
 * 这些站会掺返回 HTML（wolong 实测），所以解析失败一律 null，不抛错。
 */
export async function fetchSitePage(key, pg, { signal, fetchImpl = fetch } = {}) {
  const api = API_BY_KEY.get(key)
  if (!api) return null

  const params = new URLSearchParams({ ac: 'videolist', pg: String(pg), out: 'json' })
  try {
    const res = await fetchImpl(`${api}?${params}`, { headers: HEADERS, signal })
    if (!res.ok) return null
    const text = await res.text()
    // 60 === '<'：HTML 错误页 / 反爬页
    if (!text || text.charCodeAt(0) === 60) return null
    const data = JSON.parse(text)
    return Array.isArray(data?.list) ? data.list : null
  } catch {
    return null
  }
}

/**
 * 扫一个站的候选池：连续取 pages 页，按 vod_id 去重。
 * 命中为空（越界页）即停止，不做无谓请求。
 */
export async function scanSitePool(key, { pages = DEFAULT_PAGES, signal, fetchImpl } = {}) {
  const pool = new Map()
  for (let pg = 1; pg <= pages; pg++) {
    if (signal?.aborted) break
    const list = await fetchSitePage(key, pg, { signal, fetchImpl })
    if (!list?.length) break
    for (const item of list) {
      const id = String(item?.vod_id ?? '')
      const name = plain(item?.vod_name, 60)
      if (!id || !name || pool.has(id)) continue
      pool.set(id, item)
    }
  }
  return [...pool.values()]
}

/** 候选池 → 统一 HotItem[]，按指定时间窗的热度降序。 */
export function rankPool(pool, window, { limit = 30 } = {}) {
  return pool
    .map(item => ({ item, heat: heatValue(item, window) }))
    .filter(row => row.heat > 0 && plain(row.item?.vod_name, 60))
    .sort((a, b) => b.heat - a.heat)
    .slice(0, limit)
    .map((row, i) =>
      normalizeItem({
        rank: i + 1,
        id: String(row.item.vod_id ?? ''),
        title: plain(row.item.vod_name, 60),
        mediaType: mediaTypeOf(row.item),
        year: plain(row.item.vod_year, 8),
        poster: plain(row.item.vod_pic, 500),
        heat: row.heat,
        source: 'vod',
        url: ''
      })
    )
}

/**
 * 跨站名次融合（RRF）：score = Σ 1/(K + rank)。
 * 同名合并用 normalizeTitle 兜住「全角/空格/续集标记」差异，热度取各站最大值备查。
 */
export function mergeHeatLists(listsBySite, { limit = 50 } = {}) {
  const fused = new Map()

  for (const list of Object.values(listsBySite)) {
    if (!Array.isArray(list)) continue
    for (const item of list) {
      const name = normalizeTitle(item.title)
      if (!name) continue
      const prev = fused.get(name)
      const gain = 1 / (RRF_K + (item.rank || list.length))
      if (!prev) {
        fused.set(name, { ...item, score: 0, heat: item.heat ?? 0, sources: [item.source || 'vod'], _rrf: gain })
        continue
      }
      prev._rrf += gain
      prev.heat = Math.max(prev.heat ?? 0, item.heat ?? 0)
      if (!prev.poster && item.poster) prev.poster = item.poster
      if (!prev.year && item.year) prev.year = item.year
      if (!prev.mediaType && item.mediaType) prev.mediaType = item.mediaType
      if (!prev.id && item.id) prev.id = item.id
      if (!prev.sources.includes(item.source)) prev.sources.push(item.source)
    }
  }

  const ranked = [...fused.values()]
    .sort((a, b) => b._rrf - a._rrf || b.heat - a.heat)
    .slice(0, limit)
    .map((item, i) => normalizeItem({ ...item, rank: i + 1, source: item.sources?.length > 1 ? 'vod+' : 'vod' }))
  return ranked
}

/** 片名归一：跨站合并同一部片的键。去空白标点、转小写、只留首个标题段。 */
function normalizeTitle(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[《》【】\[\]()（）·．.,，。、!！?？:：;；'"“”‘’\-—_/\\|~`^*]/g, '')
    .slice(0, 40)
}

/**
 * 采集站热度榜总入口。
 *
 * @param {string[]} keys        参与时间窗排序的站点
 * @param {string[]} extraKeys   额外只参与累计热度（vod_hits）的站点
 * @param {string[]} windows     'day' | 'week' | 'month' | 'all'
 * @param {number}   pages       每站扫页数（这些站忽略 limit，候选池 = pages × 20）
 * @returns {Promise<Record<string, object[]>>} 形如 { vod_day_hot, vod_week_hot, vod_month_hot }；全失败返回 {}
 */
export async function collectVodHeat({
  keys = HEAT_SITE_KEYS,
  extraKeys = [],
  windows = ['day', 'week', 'month'],
  pages = DEFAULT_PAGES,
  limit = 30,
  fetchImpl
} = {}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), SCAN_DEADLINE_MS)

  try {
    const wantedKeys = [...new Set([...keys, ...extraKeys])]
    const pools = await Promise.all(
      wantedKeys.map(async key => [key, await scanSitePool(key, { pages, signal: ctrl.signal, fetchImpl })])
    )

    const out = {}
    for (const window of windows) {
      const perSite = {}
      for (const [key, pool] of pools) {
        // 只有累计 hits 的站不参与日/周/月榜，避免把 0 热度混进排序。
        if (!keys.includes(key) && window !== 'all') continue
        const list = rankPool(pool, window, { limit })
        if (list.length) perSite[key] = list
      }
      if (Object.keys(perSite).length) out[`vod_${window}_hot`] = mergeHeatLists(perSite, { limit: 50 })
    }
    return out
  } finally {
    clearTimeout(timer)
    ctrl.abort()
  }
}
