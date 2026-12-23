// 离线构建 IMDb 影史榜（B3《IMDb 174 万条评分里的影史榜》的数据来源）。
//
// 为什么要离线：IMDb 公开数据集只有每日 TSV 快照（title.ratings ≈ 8.8MB、title.basics ≈ 232MB），
// 没有实时接口；EdgeOne 跳板拉大文件会 502，所以在本机下载 + 流式解析，产物写进
// public/static-data/imdb-top.json，前端走缓存层资源 imdbTop 读取静态 JSON。
//
// 口径（页面上会原样展示给读者）：
// - 贝叶斯加权：WR = (v / (v + m)) · R + (m / (v + m)) · C
//   R=条目均分，v=票数，m=25000（进入总榜的最低票数门槛同值），C=全库按票数加权的平均分；
// - 总榜：电影、票数 ≥ 25000，按 WR 降序取 100；
// - 年代之最：1950s–2020s，每十年票数 ≥ 5000 的电影按 WR 取前 8；
// - 冷门高分：票数 3000–24999、均分 ≥ 8.0、1960 年以后，按 WR 取前 30。
//
// 用法：node scripts/build-imdb-top.mjs（约需 3–6 分钟，依赖网络）

import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { createGunzip } from 'node:zlib'
import readline from 'node:readline'

const RATINGS_URL = 'https://datasets.imdbws.com/title.ratings.tsv.gz'
const BASICS_URL = 'https://datasets.imdbws.com/title.basics.tsv.gz'
const CACHE_DIR = path.join(process.cwd(), '.cache', 'imdb')
const OUT_FILE = path.join(process.cwd(), 'public', 'static-data', 'imdb-top.json')

const MIN_VOTES_KEEP = 3000
const MIN_RATING_KEEP = 6.8
const M = 25000
const MIN_YEAR = 1950

async function ensureDownloaded(url, file) {
  const full = path.join(CACHE_DIR, file)
  try {
    const info = await stat(full)
    // 当天已下载过的直接复用；换天自动重下
    if (info.size > 1000 && Date.now() - info.mtimeMs < 20 * 3600_000) {
      console.log(`缓存命中 ${file} (${(info.size / 1048576).toFixed(1)} MB)`)
      return full
    }
  } catch {}

  console.log(`下载 ${url} ...`)
  const started = Date.now()
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(`下载失败 ${res.status} ${url}`)
  const tmp = `${full}.part`
  await new Promise((resolve, reject) => {
    const out = createWriteStream(tmp)
    Readable.fromWeb(res.body).pipe(out)
    out.on('finish', resolve)
    out.on('error', reject)
    out.on('close', resolve)
  })
  await rename(tmp, full)
  const info = await stat(full)
  console.log(`  -> ${file} ${(info.size / 1048576).toFixed(1)} MB，用时 ${((Date.now() - started) / 1000).toFixed(1)}s`)
  return full
}

async function* readTsv(file) {
  const stream = createReadStream(file).pipe(createGunzip())
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity })
  let header = true
  for await (const line of rl) {
    if (header) {
      header = false
      continue
    }
    if (!line) continue
    yield line.split('\t')
  }
}

const round = (n, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits

async function main() {
  await mkdir(CACHE_DIR, { recursive: true })
  await mkdir(path.dirname(OUT_FILE), { recursive: true })

  const ratingsFile = await ensureDownloaded(RATINGS_URL, 'title.ratings.tsv.gz')
  const basicsFile = await ensureDownloaded(BASICS_URL, 'title.basics.tsv.gz')

  // ---- Pass 1：title.ratings（全库均分 C + 候选池）----
  console.log('解析 title.ratings ...')
  const ratings = new Map()
  let ratedTotal = 0
  let sumRatingVotes = 0
  let sumVotes = 0
  for await (const cols of readTsv(ratingsFile)) {
    const id = cols[0]
    const rating = Number.parseFloat(cols[1])
    const votes = Number.parseInt(cols[2], 10)
    if (!id || !Number.isFinite(rating) || !Number.isFinite(votes) || votes <= 0) continue
    ratedTotal += 1
    sumRatingVotes += rating * votes
    sumVotes += votes
    if (votes >= MIN_VOTES_KEEP && rating >= MIN_RATING_KEEP) ratings.set(id, { r: rating, v: votes })
  }
  // 全库按票数加权的平均分（IMDb 官方榜单口径近似值，通常是 6.9 左右）
  const C = sumVotes ? sumRatingVotes / sumVotes : 6.9
  console.log(`  rated=${ratedTotal.toLocaleString()} 候选=${ratings.size.toLocaleString()} C=${round(C, 2)}`)

  // ---- Pass 2：title.basics（只留电影 + 候选池命中）----
  console.log('解析 title.basics ...')
  const movies = []
  let matched = 0
  for await (const cols of readTsv(basicsFile)) {
    const [id, type, primaryTitle, , isAdult, startYear, , , genresRaw] = cols
    if (type !== 'movie' || isAdult === '1') continue
    const r = ratings.get(id)
    if (!r) continue
    const year = Number.parseInt(startYear, 10)
    if (!Number.isFinite(year) || year < MIN_YEAR) continue
    ratings.delete(id)
    matched += 1
    const wr = (r.v / (r.v + M)) * r.r + (M / (r.v + M)) * C
    movies.push({
      id,
      title: String(primaryTitle ?? '').trim(),
      year,
      rating: r.r,
      votes: r.v,
      wr,
      genres: genresRaw && genresRaw !== '\\N' ? genresRaw.split(',').slice(0, 3) : []
    })
  }
  console.log(`  命中候选电影=${matched}`)

  const slim = item => ({
    id: item.id,
    title: item.title,
    year: item.year,
    rating: round(item.rating, 1),
    votes: item.votes,
    genres: item.genres
  })

  movies.sort((a, b) => b.wr - a.wr)
  const top = movies.filter(m => m.votes >= M && m.title).slice(0, 100).map((m, i) => ({ rank: i + 1, ...slim(m) }))

  const decades = []
  for (let start = 1950; start <= 2020; start += 10) {
    const items = movies
      .filter(m => m.votes >= 5000 && m.year >= start && m.year < start + 10)
      .slice(0, 8)
      .map(slim)
    if (items.length) decades.push({ decade: `${start}s`, items })
  }

  const gems = movies
    .filter(m => m.votes >= 3000 && m.votes < 25000 && m.rating >= 8.0 && m.year >= 1960)
    .sort((a, b) => b.wr - a.wr)
    .slice(0, 30)
    .map(slim)

  const payload = {
    generatedAt: new Date().toISOString(),
    source: 'IMDb title.ratings + title.basics 公开 TSV 快照（datasets.imdbws.com）',
    totals: { ratedTitles: ratedTotal, matchedTitles: matched },
    method: { m: M, c: round(C, 2), formula: 'WR = (v/(v+m))·R + (m/(v+m))·C' },
    movies: top,
    decades,
    gems,
    note: '票数门槛 25000、m=25000，贝叶斯加权；数据仅供站内参考'
  }
  await mkdir(path.dirname(OUT_FILE), { recursive: true })
  await writeFile(OUT_FILE, JSON.stringify(payload), 'utf8')
  console.log(`写出 ${OUT_FILE}：top=${top.length} decades=${decades.length} gems=${gems.length}`)
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
