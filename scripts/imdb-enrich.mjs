// 给离线 IMDb 影史榜补「中文名 / 海报 / 简介」：逐条走本地 /api/film-detail（TMDb 中文档案），
// 结果写回 public/static-data/imdb-top.json 的每个条目（movies / decades / gems 共用同一份缓存）。
//
// 用法：先启动本地服务（npm start），再 node scripts/imdb-enrich.mjs
// 可重复执行：已带 poster 的条目跳过；未命中的缓存 24 小时（当天不重复打 TMDb）。

import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

const DATA_FILE = path.join(process.cwd(), 'public', 'static-data', 'imdb-top.json')
const CACHE_FILE = path.join(process.cwd(), '.cache', 'imdb', 'enrich-cache.json')
const BASE = process.env.LOCAL_BASE || 'http://localhost:3000'
const CONCURRENCY = 4
const MISS_TTL_MS = 24 * 3600_000

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function loadCache() {
  try {
    const raw = JSON.parse(await readFile(CACHE_FILE, 'utf8'))
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

async function fetchDetail(title, year) {
  // /api/film-detail 的片名上限 60 字符：超长英文片名截到冒号前 / 前 52 字符再查
  const queryName = title.length > 55 ? title.split(':')[0].slice(0, 52).trim() : title
  const params = new URLSearchParams({ name: queryName })
  if (year) params.set('year', String(year))
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${BASE}/api/film-detail?${params}`, { signal: AbortSignal.timeout(15000) })
      if (res.status === 404) return { miss: true }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      return { data }
    } catch (error) {
      if (attempt === 1) return { error: String(error?.message ?? error) }
      await sleep(500)
    }
  }
  return { error: 'unknown' }
}

const upgradePoster = url =>
  String(url ?? '').replace('/t/p/w92/', '/t/p/w342/')

async function main() {
  const json = JSON.parse(await readFile(DATA_FILE, 'utf8'))
  const cache = await loadCache()

  const items = [...json.movies, ...json.decades.flatMap(d => d.items), ...json.gems]
  const unique = new Map()
  for (const item of items) {
    if (!item?.id || !item.title) continue
    if (!unique.has(item.id)) unique.set(item.id, item)
  }

  const queue = [...unique.values()]
  let done = 0
  let enriched = 0
  let missed = 0
  let failed = 0

  const worker = async () => {
    while (queue.length) {
      const item = queue.shift()
      done += 1
      const cached = cache[item.id]
      if (cached && (cached.poster || cached.missAt && Date.now() - cached.missAt < MISS_TTL_MS)) {
        if (cached.poster) enriched += 1
        else missed += 1
        continue
      }
      const { data, miss, error } = await fetchDetail(item.title, item.year)
      if (error) {
        failed += 1
        console.warn(`  [fail] ${item.title} (${item.year}) -> ${error}`)
        continue
      }
      if (miss || !data) {
        cache[item.id] = { missAt: Date.now(), title: item.title }
        missed += 1
        continue
      }
      const poster = upgradePoster(data.poster)
      const zhTitle = String(data.title ?? '').trim()
      cache[item.id] = {
        title: item.title,
        zhTitle: zhTitle && zhTitle !== item.title ? zhTitle : '',
        poster,
        overview: String(data.overview ?? '').replace(/\s+/g, ' ').trim().slice(0, 150),
        tmdbId: data.tmdbId || data.id || null,
        at: Date.now()
      }
      if (poster) enriched += 1
      else missed += 1
      if (done % 20 === 0) console.log(`  ...${done}/${unique.size} enriched=${enriched} missed=${missed} failed=${failed}`)
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))

  // 回写到所有条目
  const apply = item => {
    const hit = cache[item.id]
    if (!hit) return item
    return {
      ...item,
      zhTitle: hit.zhTitle || undefined,
      poster: hit.poster || undefined,
      overview: hit.overview || undefined
    }
  }
  json.movies = json.movies.map(apply)
  json.decades = json.decades.map(d => ({ ...d, items: d.items.map(apply) }))
  json.gems = json.gems.map(apply)
  json.enrichedAt = new Date().toISOString()
  json.enrichSource = 'TMDb 中文档案（/api/film-detail，海报 w342），本地批量补全'

  await mkdir(path.dirname(CACHE_FILE), { recursive: true })
  await writeFile(CACHE_FILE, JSON.stringify(cache), 'utf8')
  await writeFile(DATA_FILE, JSON.stringify(json), 'utf8')
  const withPoster = [...unique.values()].filter(it => cache[it.id]?.poster).length
  console.log(`完成：unique=${unique.size} 有海报=${withPoster} enriched=${enriched} missed=${missed} failed=${failed}`)
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
