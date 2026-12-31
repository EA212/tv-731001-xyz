// scripts/filter-tmdb-actors.mjs
// 从 TMDb 每日人物 ID 导出里，按「看名字判地区」筛出要保留的演员，产出精简 NDJSON.gz。
// 规则（用户 2026-12-31 定）：
//   1) 中文名 → 归大陆/港/台（region: cn）——只有汉字、无假名
//   2) 日文名 → 归日本（region: jp）——含平假名或片假名
//   3) adult:true 的条目全部保留（region: adult），因为数据量小
//   4) 其余（纯拉丁/其它文字，多为冷门欧美）全部丢弃
// 原始大文件不入库，只留筛选产物。
import { createReadStream, createWriteStream, readdirSync, statSync, mkdirSync } from 'node:fs'
import { Readable } from 'node:stream'
import { createGunzip, createGzip } from 'node:zlib'
import { pipeline } from 'node:stream/promises'
import readline from 'node:readline'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'tmdb')
const OUT_DIR = path.join(DATA, 'filtered')
mkdirSync(OUT_DIR, { recursive: true })
const OUT = path.join(OUT_DIR, 'actors-filtered.ndjson.gz')

// 假名 = 日文；纯汉字 = 中文（日文汉字只要带假名就先归日文）
const KANA = /\p{Script=Hiragana}|\p{Script=Katakana}/u
const HAN = /\p{Script=Han}/u
function regionOf(name, adult) {
  if (KANA.test(name)) return 'jp'
  if (HAN.test(name)) return 'cn'
  return adult ? 'adult' : null
}

const gzFiles = readdirSync(DATA).filter(f => f.endsWith('.json.gz'))
if (!gzFiles.length) { console.error('data/tmdb 下没有 *.json.gz'); process.exit(1) }
console.log('输入文件:', gzFiles.join(', '))

let scanned = 0, kept = 0
const byRegion = { cn: 0, jp: 0, adult: 0 }
let writeHead
const ws = createWriteStream(OUT)
const gz = createGzip()
gz.pipe(ws)

for (const f of gzFiles) {
  const rl = readline.createInterface({ input: createReadStream(path.join(DATA, f)).pipe(createGunzip()), crlfDelay: Infinity })
  for await (const line of rl) {
    if (!line) continue
    scanned++
    let o
    try { o = JSON.parse(line) } catch { continue }
    const adult = o.adult === true
    const region = regionOf(String(o.name || ''), adult)
    if (!region) continue
    kept++
    byRegion[region]++
    gz.write(JSON.stringify({ id: o.id, name: o.name, popularity: o.popularity ?? 0, adult, region }) + '\n')
  }
}

await new Promise(res => gz.end(res))
await new Promise(res => ws.on('close', res))

const st = statSync(OUT)
console.log('扫描人物 ID 总数:', scanned)
console.log('保留总数:', kept)
console.log('  中文名(cn) :', byRegion.cn)
console.log('  日文名(jp) :', byRegion.jp)
console.log('  成人(adult):', byRegion.adult)
console.log('产物:', OUT)
console.log('  体积:', (st.size / 1024 / 1024).toFixed(2), 'MB (', st.size, 'bytes )')
