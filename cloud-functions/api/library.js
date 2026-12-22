/**
 * GET /api/library —— 机佬片库分页浏览。
 *
 * 能力分层：站点差异由 site-capabilities 能力表声明，筛选只向支持的站下发；
 * 未声明的站在筛选视图直接跳过，避免「忽略参数 + 结果侧兜底」造成的失真。
 * 匹配不到分类或请求失败的站直接跳过。站点增删只改 search-core，这里零维护。
 *
 * 分类 t 为运行时动态匹配：ac=list 的 class 表按别名命中，缓存 6 小时。
 * 合并策略：按片名归一化去重，同名合并多站线路，卡片自带 sources 可直接进播放链路。
 */

import { SITES, plain } from '../_lib/search-core.js'
import { LIB_TYPES } from '../_lib/library-map.js'
import { typeIdOf, supportsArea, supportsYear } from '../_lib/site-capability.js'

const SITE_TIMEOUT = 6_000
const MAX_PAGE = 200
const MAX_ITEMS = 60
const CLASS_TTL = 6 * 3600_000

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

/** 坏图或 http 图床统一修正：https 页面里加载 http 图会被浏览器拦掉。 */
const safePic = pic => {
  const url = String(pic ?? '').trim()
  if (!url || /mac_default|nopic|undefined/i.test(url)) return ''
  return url.replace(/^http:\/\//i, 'https://')
}

const normalize = value =>
  String(value ?? '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '')

// ---------------------------------------------------------------- 分类表

/** 模块级缓存：函数实例热期内复用，冷启动重查一次即可。 */
const classCache = new Map()

async function fetchClasses(site) {
  const hit = classCache.get(site.key)
  if (hit && Date.now() - hit.at < CLASS_TTL) return hit.classes
  try {
    const res = await fetch(`${site.api}?ac=list&out=json`, {
      signal: AbortSignal.timeout(SITE_TIMEOUT),
      headers: HEADERS
    })
    if (!res.ok) return null
    const body = await res.json()
    const classes = (body?.class ?? [])
      .map(c => ({ id: Number(c.type_id ?? c.id), name: String(c.type_1 ?? c.type_name ?? '') }))
      .filter(c => Number.isFinite(c.id) && c.name)
    if (classes.length) classCache.set(site.key, { at: Date.now(), classes })
    return classes.length ? classes : null
  } catch {
    return null
  }
}

/** 按别名顺序在该站分类表里找第一个命中的分类 ID；找不到返回 0（跳过该站）。 */
function resolveType(classes, aliases) {
  for (const alias of aliases) {
    const hit = classes.find(item => item.name.includes(alias))
    if (hit) return hit.id
  }
  return 0
}

// ---------------------------------------------------------------- 单站列表

async function fetchLibrarySite(site, t, { pg, year, area, signal }) {
  const params = new URLSearchParams({ ac: 'videolist', pg: String(pg), out: 'json' })
  if (t) params.set('t', String(t))
  if (year) params.set('year', year)
  if (area) params.set('area', area)

  const ctrl = new AbortController()
  const forward = () => ctrl.abort()
  signal?.addEventListener('abort', forward, { once: true })
  const timer = setTimeout(() => ctrl.abort(), SITE_TIMEOUT)
  try {
    const res = await fetch(`${site.api}?${params}`, { signal: ctrl.signal, headers: HEADERS })
    if (!res.ok) return null
    const body = await res.json()
    const list = body?.list ?? body?.data ?? []
    if (!Array.isArray(list)) return null
    return {
      pagecount: Number(body?.pagecount) || 0,
      total: Number(body?.total) || 0,
      items: list.map(item => ({
        name: plain(item.vod_name, 120),
        year: plain(item.vod_year, 8),
        area: plain(item.vod_area, 60),
        genre: plain(item.vod_class || item.type_name, 120),
        score: plain(item.vod_score, 8),
        remarks: plain(item.vod_remarks, 60),
        // 简介随列表透传（blurb 优先，其次 content）：先还原 &amp; 让 &amp;nbsp; 能被 plain 正确清理
        overview: plain(String(item.vod_blurb || item.vod_content || '').replace(/&amp;/gi, '&'), 300),
        pic: safePic(item.vod_pic),
        siteKey: site.key,
        siteName: site.name,
        vodId: String(item.vod_id ?? '')
      })).filter(item => item.name && item.vodId)
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', forward)
  }
}

// ---------------------------------------------------------------- 入口

export async function onRequestGet(context) {
  const params = new URL(context.request.url).searchParams
  const typeId = params.get('type') ?? 'latest'
  const year = /^\d{4}$/.test(params.get('year') ?? '') ? params.get('year') : ''
  const area = plain(params.get('area') ?? '', 20)
  const pg = Math.min(MAX_PAGE, Math.max(1, Number.parseInt(params.get('pg') ?? '1', 10) || 1))

  if (typeId !== 'latest' && !LIB_TYPES[typeId]) return json({ error: '未知分类' }, 400)
  const aliases = typeId === 'latest' ? null : LIB_TYPES[typeId].aliases

  // 筛选视图只保留声明支持该能力的站：不支持的站会忽略参数、返回最新列表，混进来只会让结果失真。
  const sites = SITES.filter(
    site => site.active && supportsArea(site.key, area) && supportsYear(site.key, year)
  )

  // 先并发拿分类表解析各站 t（latest 免查表），再并发拉列表。
  // 先取能力表里的分类 ID（零请求）；未收录的站回退到运行时 class 表别名匹配。
  const typeIds = await Promise.all(
    sites.map(async site => {
      if (!aliases) return { site, t: 0 }
      const known = typeIdOf(site.key, typeId)
      if (known) return { site, t: known }
      const classes = await fetchClasses(site)
      return { site, t: classes ? resolveType(classes, aliases) : 0 }
    })
  )

  const results = await Promise.all(
    typeIds.map(({ site, t }) => {
      if (aliases && !t) return Promise.resolve(null)
      return fetchLibrarySite(site, t, { pg, year, area })
    })
  )

  // 合并去重；year/area 结果侧兜底——忽略筛选参数的站在此被字段过滤掉。
  const merged = new Map()
  let pagecount = 0
  let total = 0
  let answered = 0

  for (const result of results) {
    if (!result) continue
    answered++
    pagecount = Math.max(pagecount, result.pagecount)
    total += result.total
    for (const item of result.items) {
      if (year && item.year && !item.year.includes(year)) continue
      if (area && item.area && !item.area.includes(area)) continue
      const group = merged.get(normalize(item.name))
      if (!group) {
        merged.set(normalize(item.name), {
          name: item.name,
          year: item.year,
          area: item.area,
          genre: item.genre,
          score: item.score,
          remarks: item.remarks,
          overview: item.overview,
          pic: item.pic,
          sources: [{ site_key: item.siteKey, site_name: item.siteName, vod_id: item.vodId, latency: 999 }]
        })
      } else {
        for (const field of ['pic', 'year', 'area', 'genre', 'score', 'remarks', 'overview']) {
          if (!group[field] && item[field]) group[field] = item[field]
        }
        if (!group.sources.some(source => source.site_key === item.siteKey)) {
          group.sources.push({ site_key: item.siteKey, site_name: item.siteName, vod_id: item.vodId, latency: 999 })
        }
      }
    }
  }

  return json({
    list: [...merged.values()].slice(0, MAX_ITEMS),
    page: pg,
    pagecount: pagecount || (answered ? pg : 0),
    total,
    sites: { active: sites.length, answered }
  })
}
