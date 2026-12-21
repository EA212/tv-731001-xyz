/**
 * GET /api/vod-lookup?name=片名 —— 按片名取「最早可用」的采集站记录。
 *
 * 为什么单独开一个端点：
 * 1. 海报和影片档案都只需要一部片的一条记录，却各自把全部站点扫一遍；
 * 2. 32 个站点里先返回的往往就够用，没必要等最慢的那个。
 * 所以这里做「抢答」：任一站点给出可用记录就立即中止其余请求。
 *
 * 结果（含未命中）在实例内存里缓存 10 分钟，同一片名不会被反复扫站。
 * 与 search-core 共用站点表与抓取实现，UA / 超时 / ac 回退口径完全一致。
 */
import { SITES, fetchSite } from '../_lib/search-core.js'

const MAX_NAME = 60
const DEADLINE_MS = 6_000
const CACHE_TTL_MS = 10 * 60_000
const CACHE_MAX = 500

const BAD_PIC = /mac_default|nopic|undefined/i
const goodPic = pic => Boolean(pic) && !BAD_PIC.test(pic)

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME)

/** 同一站点优先挑「有图且带简介」的一条，其次有图，再次有简介。 */
const pickItem = items =>
  items.find(item => goodPic(item.vod_pic) && (item.vod_actor || item.vod_content)) ??
  items.find(item => goodPic(item.vod_pic)) ??
  items.find(item => item.vod_actor || item.vod_content) ??
  items[0]

const toFields = item => ({
  year: item.vod_year || '',
  score: item.vod_score || '',
  class: item.vod_class || '',
  actor: item.vod_actor || '',
  director: item.vod_director || '',
  area: item.vod_area || '',
  lang: item.vod_lang || '',
  content: item.vod_content || '',
  remarks: item.vod_remarks || ''
})

const cache = new Map()

function readCache(name) {
  const hit = cache.get(name)
  if (!hit) return undefined
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(name)
    return undefined
  }
  return hit.value
}

function writeCache(name, value) {
  if (!cache.has(name) && cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value)
  cache.set(name, { at: Date.now(), value })
}

/** 抢答：谁先给出可用记录谁赢，其余立即中止；全部失败或超时返回 null。 */
function raceLookup(name) {
  const sites = SITES.filter(site => site.active)
  if (sites.length === 0) return Promise.resolve(null)

  const ctrl = new AbortController()
  return new Promise(resolve => {
    let settled = false
    let remaining = sites.length

    const finish = value => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      ctrl.abort()
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), DEADLINE_MS)

    for (const site of sites) {
      fetchSite(site, name, { signal: ctrl.signal })
        .then(items => {
          if (settled || items.length === 0) return
          const item = pickItem(items)
          if (!goodPic(item.vod_pic) && !item.vod_actor && !item.vod_content) return
          finish({
            pic: goodPic(item.vod_pic) ? item.vod_pic : null,
            fields: toFields(item)
          })
        })
        .catch(() => { /* 站点失败不影响其他站点 */ })
        .finally(() => {
          remaining -= 1
          if (remaining === 0) finish(null)
        })
    }
  })
}

export async function onRequestGet(context) {
  const name = clean(new URL(context.request.url).searchParams.get('name'))
  if (!name) return json({ pic: null, fields: null })

  const cached = readCache(name)
  if (cached !== undefined) return json(cached)

  const value = (await raceLookup(name)) ?? { pic: null, fields: null }
  writeCache(name, value)
  return json(value)
}
