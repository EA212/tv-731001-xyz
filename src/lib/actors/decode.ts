/**
 * 机佬演员数据包解码（Layer 0 · 纯数据，不依赖 DOM / React）。
 * 位级格式见 public/actors/v1/manifest.json：ACV2 容器（brotli 外层由浏览器原生解码）+ 列式 rANS / varint。
 * 五个文件按加载时机分阶段取：core + names 首屏，aliases 首次搜索，detail + bio 打开档案。
 */

const MAGIC = 'ACV2'
const SCALE = 15
const M = 1 << SCALE
const L = 1 << 23

const decoder = new TextDecoder('utf-8')

/* ---------------------------------------------------------------- 基础：uvarint / 容器 / rANS */

/** 读一个无符号 LEB128 varint，返回 [值, 新游标]。 */
export function readUvar(buf: Uint8Array, pos: number): [number, number] {
  let r = 0
  let s = 0
  for (;;) {
    const b = buf[pos++]
    r += (b & 0x7f) * 2 ** s
    if (b < 0x80) return [r, pos]
    s += 7
  }
}

/** 拆 ACV2 容器：magic(4) + u32LE headerLen + headerJSON + payload；返回各 section 的只读视图。 */
export function parseContainer(buf: Uint8Array): Record<string, Uint8Array> {
  for (let i = 0; i < 4; i++) {
    if (buf[i] !== MAGIC.charCodeAt(i)) throw new Error('数据包格式不正确')
  }
  const hlen = (buf[4] | (buf[5] << 8) | (buf[6] << 16) | (buf[7] << 24)) >>> 0
  const header = JSON.parse(decoder.decode(buf.subarray(8, 8 + hlen))) as {
    sections: { name: string; offset: number; length: number }[]
  }
  const base = 8 + hlen
  const out: Record<string, Uint8Array> = {}
  for (const s of header.sections) out[s.name] = buf.subarray(base + s.offset, base + s.offset + s.length)
  return out
}

/**
 * 解一列 rANS：载荷 = uvarint k + k×(uvarint sym, uvarint freq) + 字节流。
 * 状态 x 恒小于 2^31，用 Number 算术即可精确表示。
 */
export function decodeRans(payload: Uint8Array, n: number): Uint32Array {
  const out = new Uint32Array(n)
  if (n === 0) return out
  let pos = 0
  const [k, afterK] = readUvar(payload, pos)
  pos = afterK
  const syms = new Uint32Array(k)
  const freqs = new Uint32Array(k)
  let maxSym = 0
  for (let i = 0; i < k; i++) {
    let s: number
    let f: number
    ;[s, pos] = readUvar(payload, pos)
    ;[f, pos] = readUvar(payload, pos)
    syms[i] = s
    freqs[i] = f
    if (s > maxSym) maxSym = s
  }
  const freq = new Uint32Array(maxSym + 1)
  const cum = new Uint32Array(maxSym + 1)
  const lookup = new Uint32Array(M)
  let c = 0
  for (let i = 0; i < k; i++) {
    const s = syms[i]
    const f = freqs[i]
    freq[s] = f
    cum[s] = c
    lookup.fill(s, c, c + f)
    c += f
  }
  if (c !== M) throw new Error('rANS 频次表损坏')
  let x = ((payload[pos] << 24) | (payload[pos + 1] << 16) | (payload[pos + 2] << 8) | payload[pos + 3]) >>> 0
  pos += 4
  for (let i = 0; i < n; i++) {
    const slot = x & (M - 1)
    const s = lookup[slot]
    out[i] = s
    x = freq[s] * Math.floor(x / M) + slot - cum[s]
    while (x < L) x = x * 256 + payload[pos++]
  }
  return out
}

/** 读 n 个累积差值 varint（hpOwners / bioOwners）。 */
function readDeltaVarints(buf: Uint8Array, n: number): Int32Array {
  const out = new Int32Array(n)
  let pos = 0
  let prev = 0
  for (let i = 0; i < n; i++) {
    let d: number
    ;[d, pos] = readUvar(buf, pos)
    prev += d
    out[i] = prev
  }
  return out
}

/** 纯文本池按行切分；空池返回空数组。 */
export function splitLines(bytes: Uint8Array): string[] {
  if (bytes.length === 0) return []
  return decoder.decode(bytes).split('\n')
}

/* ---------------------------------------------------------------- core.br */

export interface CoreState {
  /** meta.genderNames 的下标（0 未标注 / 1 男 / 2 女 / 3 非二元） */
  gender: number
  dept: string
  adult: number
}

export interface CoreMeta {
  v: number
  n: number
  firstId: number
  genderNames: string[]
  states: CoreState[]
  popTiers: { edges: number[]; labels: string[] }
  countries: string[]
  pobCount: number
  hpCount: number
}

/** core.br 解压后的列式数据（数组下标即行号，行序 = person_id 升序）。 */
export interface CoreColumns {
  meta: CoreMeta
  state: Uint8Array
  ids: Int32Array
  popTier: Uint8Array
  bdYear: Uint16Array
  bdMonth: Uint8Array
  bdDay: Uint8Array
  ddYear: Uint16Array
  ddMonth: Uint8Array
  ddDay: Uint8Array
  pobIndex: Uint32Array
  pobCountry: Uint8Array
  akaCount: Uint16Array
  aliasTotal: number
}

export function decodeCore(buf: Uint8Array): CoreColumns {
  const sec = parseContainer(buf)
  const meta = JSON.parse(decoder.decode(sec.meta)) as CoreMeta
  const n = meta.n

  const state = Uint8Array.from(decodeRans(sec.state, n))
  const popTier = Uint8Array.from(decodeRans(sec.popTier, n))

  // idGaps → ids
  const ids = new Int32Array(n)
  if (n > 0) {
    ids[0] = meta.firstId
    let pos = 0
    for (let i = 1; i < n; i++) {
      let g: number
      ;[g, pos] = readUvar(sec.idGaps, pos)
      ids[i] = ids[i - 1] + g
    }
  }

  // 生日 / 忌日：Has 列 N 个，其余四列只对有值者
  const bdYear = new Uint16Array(n)
  const bdMonth = new Uint8Array(n)
  const bdDay = new Uint8Array(n)
  const bdHas = decodeRans(sec.bdHas, n)
  let nb = 0
  for (let i = 0; i < n; i++) nb += bdHas[i]
  const bdY = decodeRans(sec.bdYear, nb)
  const bdM = decodeRans(sec.bdMonth, nb)
  const bdD = decodeRans(sec.bdDay, nb)
  for (let i = 0, k = 0; i < n; i++) {
    if (!bdHas[i]) continue
    bdYear[i] = bdY[k]
    bdMonth[i] = bdM[k]
    bdDay[i] = bdD[k]
    k++
  }

  const ddYear = new Uint16Array(n)
  const ddMonth = new Uint8Array(n)
  const ddDay = new Uint8Array(n)
  const ddHas = decodeRans(sec.ddHas, n)
  let nd = 0
  for (let i = 0; i < n; i++) nd += ddHas[i]
  const ddY = decodeRans(sec.ddYear, nd)
  const ddM = decodeRans(sec.ddMonth, nd)
  const ddD = decodeRans(sec.ddDay, nd)
  for (let i = 0, k = 0; i < n; i++) {
    if (!ddHas[i]) continue
    ddYear[i] = ddY[k]
    ddMonth[i] = ddM[k]
    ddDay[i] = ddD[k]
    k++
  }

  const pobIndex = decodeRans(sec.pobIndex, n)
  const pobCountry = sec.pobCountry
  const akaRaw = decodeRans(sec.akaCount, n)
  let aliasTotal = 0
  for (let i = 0; i < n; i++) aliasTotal += akaRaw[i]
  const akaCount = Uint16Array.from(akaRaw)

  return {
    meta,
    state,
    ids,
    popTier,
    bdYear,
    bdMonth,
    bdDay,
    ddYear,
    ddMonth,
    ddDay,
    pobIndex,
    pobCountry,
    akaCount,
    aliasTotal
  }
}

/* ---------------------------------------------------------------- detail.br */

export interface DetailData {
  meta: { pobCount: number; hpCount: number; bioCount: number; bioCap: number }
  /** 出生地字典：第 i 行对应 pobIndex = i + 1 */
  pobLines: string[]
  /** 主页池与归属行 */
  hpLines: string[]
  hpByRow: Int32Array
  /** 简介归属：行号 → 第几段；-1 = 无简介 */
  bioIdxByRow: Int32Array
  /** 第 j 段简介在 bio.br 字节流中的起止（offsets[j]..offsets[j+1]） */
  bioOffsets: Float64Array
  bioCount: number
}

export function decodeDetail(buf: Uint8Array, rows: number): DetailData {
  const sec = parseContainer(buf)
  const meta = JSON.parse(decoder.decode(sec.meta)) as DetailData['meta']

  const pobLines = meta.pobCount > 0 ? splitLines(sec.pobDict) : []
  const hpLines = meta.hpCount > 0 ? splitLines(sec.hpPool) : []
  const hpOwners = readDeltaVarints(sec.hpOwners, meta.hpCount)
  const hpByRow = new Int32Array(rows).fill(-1)
  for (let j = 0; j < hpOwners.length; j++) hpByRow[hpOwners[j]] = j

  const bioOwners = readDeltaVarints(sec.bioOwners, meta.bioCount)
  const bioIdxByRow = new Int32Array(rows).fill(-1)
  for (let j = 0; j < bioOwners.length; j++) bioIdxByRow[bioOwners[j]] = j

  const bioOffsets = new Float64Array(meta.bioCount + 1)
  let pos = 0
  for (let j = 0; j < meta.bioCount; j++) {
    let len: number
    ;[len, pos] = readUvar(sec.bioLens, pos)
    bioOffsets[j + 1] = bioOffsets[j] + len
  }

  return {
    meta,
    pobLines,
    hpLines,
    hpByRow,
    bioIdxByRow,
    bioOffsets,
    bioCount: meta.bioCount
  }
}

/** 从 bio.br 的整段字节流里切出某一行人的简介文本。 */
export function sliceBio(detail: DetailData, bioBytes: Uint8Array, row: number): string {
  const j = detail.bioIdxByRow[row]
  if (j < 0) return ''
  const start = detail.bioOffsets[j]
  const end = detail.bioOffsets[j + 1]
  return decoder.decode(bioBytes.subarray(start, end))
}
