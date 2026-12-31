/**
 * TMDB 影人档案（Layer 0 · 纯数据）：静态数据包只有 person_id 与文字列，照片与最新资料按 person_id
 * 走全站统一的 TMDB 通道（src/lib/tmdb 的 buildTmdbUrl + cache/http）现取；这里只做响应解析与文案归一，
 * 不发起请求（请求与缓存登记在 cache/registry.ts 的 actorPerson 资源里）。
 */
import { TMDB_PROXY, type TmdbPosterSize } from '../tmdb'

/** GET /person/{id}?language=zh-CN 的响应（只列用到的字段）。 */
export interface TmdbPersonPayload {
  id?: number
  name?: string
  profile_path?: string | null
  known_for_department?: string | null
  birthday?: string | null
  deathday?: string | null
  place_of_birth?: string | null
  homepage?: string | null
  biography?: string | null
  also_known_as?: string[] | null
  gender?: number | null
  popularity?: number | null
}

/** 解析后的影人档案：字段口径与静态数据包对齐（dept / gender 同一套枚举，年份拆成数字）。 */
export interface ActorPerson {
  id: number
  /** TMDB 本地化姓名（zh-CN；无译名时是原语言名） */
  name: string
  /** 主头像路径（带前导 /，如 /xxx.jpg）；无头像为空串 */
  profile: string
  /** 职业部门（英文原名，与静态 core 的 dept 同一口径） */
  department: string
  birthday: string
  deathday: string
  birthYear: number
  deathYear: number
  placeOfBirth: string
  homepage: string
  biography: string
  aliases: string[]
  gender: string
  popularity: number
}

const GENDER_BY_CODE: Record<number, string> = {
  0: 'not_specified',
  1: 'female',
  2: 'male',
  3: 'non_binary'
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const inline = (value: unknown): string => text(value).replace(/\s+/g, ' ')

/** 'YYYY-MM-DD' → 年份；格式不对返回 0。 */
function yearOf(date: string): number {
  const match = /^(\d{4})/.exec(date)
  return match ? Number(match[1]) : 0
}

/** 'YYYY-MM-DD' → { y, m, d }；缺失或格式不对返回全 0（与静态 core 的「未收录」同口径）。 */
export function parseDateParts(date: string): { y: number; m: number; d: number } {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(date)
  if (!match) return { y: 0, m: 0, d: 0 }
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) }
}

export function parseActorPerson(raw: TmdbPersonPayload): ActorPerson {
  const birthday = inline(raw.birthday)
  const deathday = inline(raw.deathday)
  const aliases = Array.isArray(raw.also_known_as)
    ? Array.from(new Set(raw.also_known_as.map(inline).filter(Boolean)))
    : []
  return {
    id: typeof raw.id === 'number' ? raw.id : 0,
    name: inline(raw.name),
    profile: text(raw.profile_path),
    department: inline(raw.known_for_department),
    birthday,
    deathday,
    birthYear: yearOf(birthday),
    deathYear: yearOf(deathday),
    placeOfBirth: inline(raw.place_of_birth),
    homepage: text(raw.homepage),
    biography: text(raw.biography),
    aliases,
    gender: GENDER_BY_CODE[typeof raw.gender === 'number' ? raw.gender : 0] ?? 'not_specified',
    popularity: typeof raw.popularity === 'number' ? raw.popularity : 0
  }
}

/** 头像路径 → 代理图床 URL（size 档位与海报共用 TMDB_POSTER_SIZES）。 */
export function personPhotoUrl(path: string, size: TmdbPosterSize): string {
  return path ? `${TMDB_PROXY}/t/p/${size}${path}` : ''
}
