/**
 * 观看记录的线格式（KV value）：一行一部片，字段用 | 分隔。
 *
 *   N8|3H|0|1|流浪地球2
 *   └┬┘ └┬┘ │ │  └────┬────┘
 *    │   │  │ │       └ 片名，固定最后（可能含 |，解析只切前 4 刀）
 *    │   │  │ └ 是否收藏，1 位：0 否 / 1 是
 *    │   │  └ 第几集，base36 一位，0 == 正片
 *    │   └ 第几分钟，base36（两位上限 1295 分钟 = 21.6 小时）
 *    └ 天序号对 1296 取模，base36 两位
 *
 * 收藏只占一个字符，跟着记录走：收藏一部片就是给它那一行把 0 改成 1，
 * 不再单独开一条 KV。旧的四字段行（没有收藏位）仍然可读，按未收藏处理。
 *
 * 为什么不用毫秒时间戳：1266 个字符值构成 1296 天循环，而过期阈值只有 30 天，
 * 余量 3.5 年——即使清理任务长期停跑，回算也不会错位。
 * 单条 24 B，200 条约 4.8 KB，一次读写即可取回全部。
 */

const BASE = 36
const CYCLE = BASE * BASE
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** 单用户记录上限：读取可行性边界，不是存储边界（KV 单值 25 MB）。 */
export const KV_LIMIT = 200
/** 超过该天数视为过期，读取时直接丢弃，不做定时清理。 */
export const EXPIRE_DAYS = 30
/** 片名最大长度：采集站偶有超长标题，截断避免单行失控。 */
const MAX_NAME_LENGTH = 60

export interface KvEntry {
  /** 绝对 UTC 天序号（1970-01-01 起）。 */
  day: number
  /** 第几分钟，已取整。 */
  minute: number
  /** 第几集，0 == 正片。 */
  episode: number
  /** 是否收藏：与观看进度共用同一条记录。 */
  fav: boolean
  name: string
}

export function utcDay(at: number = Date.now()): number {
  return Math.floor(at / 86_400_000)
}

function toBase36(value: number, pad = 0): string {
  let n = Math.max(0, Math.floor(value))
  let out = ''
  do {
    out = DIGITS[n % BASE] + out
    n = Math.floor(n / BASE)
  } while (n > 0)
  return out.padStart(pad, '0')
}

function fromBase36(text: string): number {
  if (!text) return -1
  let value = 0
  for (const char of text) {
    const digit = DIGITS.indexOf(char)
    if (digit < 0) return -1
    value = value * BASE + digit
  }
  return value
}

/** 片名里不允许出现分隔符与换行，否则会破坏行结构。 */
function sanitizeName(raw: string): string {
  return raw.replace(/[|\r\n]/g, ' ').trim().slice(0, MAX_NAME_LENGTH)
}

export function encodeHistory(entries: readonly KvEntry[], today: number = utcDay()): string {
  const lines: string[] = []
  for (const entry of entries) {
    const name = sanitizeName(entry.name)
    if (!name) continue
    const day = entry.day > 0 ? entry.day : today
    lines.push(
      [
        toBase36(day % CYCLE, 2),
        toBase36(entry.minute),
        toBase36(entry.episode),
        entry.fav ? '1' : '0',
        name
      ].join('|')
    )
    if (lines.length >= KV_LIMIT) break
  }
  return lines.join('\n')
}

/** 同名片只保留最新一条：一部片只有一个续播点，多设备写入因此天然收敛。 */
export function dedupeEntries(entries: readonly KvEntry[]): KvEntry[] {
  const byName = new Map<string, KvEntry>()
  for (const entry of entries) {
    const prev = byName.get(entry.name)
    if (!prev) {
      byName.set(entry.name, entry)
      continue
    }
    const latest =
      entry.day > prev.day || (entry.day === prev.day && entry.minute > prev.minute)
        ? entry
        : prev
    // 收藏是"或"：任一设备收藏过就算收藏，不因另一台设备进度更靠前而丢失。
    byName.set(entry.name, { ...latest, fav: latest.fav || prev.fav || entry.fav })
  }
  return [...byName.values()].sort((a, b) => b.day - a.day || b.minute - a.minute)
}

export function decodeHistory(text: string | null | undefined, today: number = utcDay()): KvEntry[] {
  if (!text) return []
  const out: KvEntry[] = []

  for (const line of text.split('\n')) {
    if (!line) continue
    const parts = line.split('|', 5)
    // 四字段是旧格式（无收藏位），五字段是当前格式；其余整行丢弃，不做猜测性修复。
    if (parts.length < 4) continue

    const [rawDay, rawMinute, rawEpisode] = parts
    const hasFav = parts.length === 5
    const rawFav = hasFav ? parts[3] : ''
    const rawName = hasFav ? parts[4] : parts[3]
    if (rawDay.length !== 2 || (hasFav && rawFav !== '0' && rawFav !== '1')) continue

    const dayMod = fromBase36(rawDay)
    const minute = fromBase36(rawMinute)
    const episode = fromBase36(rawEpisode)
    const name = sanitizeName(rawName)
    if (dayMod < 0 || minute < 0 || episode < 0 || !name) continue

    const gap = (today - dayMod + CYCLE) % CYCLE
    if (gap > EXPIRE_DAYS) continue
    out.push({ day: today - gap, minute, episode, fav: rawFav === '1', name })
  }

  return dedupeEntries(out).slice(0, KV_LIMIT)
}
