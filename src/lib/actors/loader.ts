/**
 * 机佬演员数据层（Layer 0 · 取数 + 解码 + 模块级缓存，不是 hook）：
 * 视图 hook 只负责把这里的 Promise 翻成状态，网络请求统一走全站唯一出口 cache/http。
 * 分阶段：core + names 首屏（1.34MB）→ aliases 首次搜索（1.04MB）→ detail + bio 打开档案（0.38 + 5.17MB）。
 * 生产环境走静态 .br（edgeone.json 已配 Content-Encoding: br，浏览器原生解压，兼容 iOS 15.5）；
 * 本地 next start 若未带该响应头，自动退回 /api/actors/[file] 由服务端解压后直出。
 */
import { request } from '../cache/http'
import { decodeCore, decodeDetail, splitLines, type CoreColumns, type DetailData } from './decode'
import { buildAliasIndex, buildRoster, type ActorRoster, type AliasIndex } from './roster'

const BASE = '/actors/v1'
const FALLBACK = '/api/actors'
const FILE_TIMEOUT = 60_000

/** 取一个数据包文件，返回解压后的字节（浏览器已自动解压，或由服务端兜底解压）。 */
async function fetchActorFile(file: string): Promise<ArrayBuffer> {
  try {
    const res = await request(`${BASE}/${file}`, { timeout: FILE_TIMEOUT })
    if ((res.headers.get('content-encoding') || '').toLowerCase() === 'br') {
      return await res.arrayBuffer()
    }
  } catch {
    /* 静态直出不可用（本地无 br 响应头 / 被压缩层改写）→ 走服务端兜底 */
  }
  try {
    const res = await request(`${FALLBACK}/${file}`, { timeout: FILE_TIMEOUT })
    return await res.arrayBuffer()
  } catch {
    throw new Error('数据文件暂时取不到')
  }
}

/* ---------------------------------------------------------------- 花名册（首屏） */

let rosterValue: ActorRoster | null = null
let rosterPromise: Promise<ActorRoster> | null = null
let generatedAtValue = ''

export function peekActorRoster(): ActorRoster | null {
  return rosterValue
}

export function actorRosterGeneratedAt(): string {
  return generatedAtValue
}

export function loadActorRoster(): Promise<ActorRoster> {
  if (rosterValue) return Promise.resolve(rosterValue)
  if (!rosterPromise) {
    rosterPromise = (async () => {
      const manifestP = request(`${BASE}/manifest.json`, { timeout: 10_000 })
        .then(res => res.json() as Promise<{ generatedAt?: string }>)
        .then(m => {
          if (m?.generatedAt) generatedAtValue = m.generatedAt
        })
        .catch(() => undefined)
      const [coreBuf, namesBuf] = await Promise.all([fetchActorFile('core.br'), fetchActorFile('names.br'), manifestP])
      const core: CoreColumns = decodeCore(new Uint8Array(coreBuf))
      const names = splitLines(new Uint8Array(namesBuf))
      if (names.length !== core.meta.n) throw new Error('名册数据不完整')
      const roster = buildRoster(core, names)
      rosterValue = roster
      return roster
    })().catch(err => {
      rosterPromise = null
      throw err
    })
  }
  return rosterPromise
}

/* ---------------------------------------------------------------- 别名索引（首次搜索） */

let aliasPromise: Promise<AliasIndex> | null = null
let aliasValue: AliasIndex | null = null

export function peekActorAliasIndex(): AliasIndex | null {
  return aliasValue
}

export function loadActorAliasIndex(roster: ActorRoster): Promise<AliasIndex> {
  if (aliasValue) return Promise.resolve(aliasValue)
  if (!aliasPromise) {
    aliasPromise = (async () => {
      const buf = await fetchActorFile('aliases.br')
      // 让出一帧，避免 1.04MB 解码 + 索引构建和输入事件挤在同一帧
      await new Promise<void>(resolve => setTimeout(resolve, 0))
      const index = buildAliasIndex(roster, splitLines(new Uint8Array(buf)))
      aliasValue = index
      return index
    })().catch(err => {
      aliasPromise = null
      throw err
    })
  }
  return aliasPromise
}

/* ---------------------------------------------------------------- 详情（打开档案） */

let detailPromise: Promise<DetailData> | null = null
let detailValue: DetailData | null = null
let bioPromise: Promise<Uint8Array> | null = null
let bioValue: Uint8Array | null = null

export function peekActorDetail(): DetailData | null {
  return detailValue
}

export function peekActorBio(): Uint8Array | null {
  return bioValue
}

export function loadActorDetail(rows: number): Promise<DetailData> {
  if (detailValue) return Promise.resolve(detailValue)
  if (!detailPromise) {
    detailPromise = (async () => {
      const buf = await fetchActorFile('detail.br')
      const detail = decodeDetail(new Uint8Array(buf), rows)
      detailValue = detail
      return detail
    })().catch(err => {
      detailPromise = null
      throw err
    })
  }
  return detailPromise
}

export function loadActorBio(): Promise<Uint8Array> {
  if (bioValue) return Promise.resolve(bioValue)
  if (!bioPromise) {
    bioPromise = (async () => {
      const buf = await fetchActorFile('bio.br')
      const bytes = new Uint8Array(buf)
      bioValue = bytes
      return bytes
    })().catch(err => {
      bioPromise = null
      throw err
    })
  }
  return bioPromise
}
