/**
 * 机佬影展数据契约（Layer 1）：与 cloud-functions/api/expo-*.js 的响应一一对应。
 *
 * 前端只通过 RESOURCES.expo* / RESOURCES.imdbTop（src/lib/cache/registry.ts）读取，
 * 组件不直接 fetch；字段命名与云函数返回值保持完全一致，改一处必须同步另一处。
 */

export interface ExpoBriefItem {
  rank: number
  title: string
  year: string
  poster: string
  score: number
  mediaType: string
  heat: number
}

export interface ExpoBriefList {
  id: string
  label: string
  source: string
  items: ExpoBriefItem[]
}

export interface ExpoBriefSpotEntry {
  listId: string
  listLabel: string
  source: string
  rank: number
  score: number
}

export interface ExpoBriefSpot {
  title: string
  year: string
  poster: string
  mediaType: string
  hits: number
  entries: ExpoBriefSpotEntry[]
}

export interface ExpoBrief {
  generatedAt: string
  /** 四个源榜单快照的采集时间（generatedAt 是成稿构建时间） */
  snapshotAt: string
  date: string
  degraded: boolean
  lists: ExpoBriefList[]
  spotlight: ExpoBriefSpot[]
}

export interface ExpoRadarItem {
  title: string
  year: string
  poster: string
  mediaType: string
  rank: number
  prevRank: number | null
  /** 正数 = 名次上升，负数 = 下降，null = 上期未上榜或没有上一期快照 */
  delta: number | null
  isNew: boolean
  streak: number
  spark: (number | null)[]
}

export interface ExpoRadarTrack {
  id: string
  label: string
  source: string
  snapshots: number
  items: ExpoRadarItem[]
}

export interface ExpoRadarMonthly {
  title: string
  year: string
  poster: string
  appearances: number
  avgRank: number
  bestRank: number
}

export interface ExpoRadar {
  generatedAt: string
  days: number
  dates: string[]
  latestDate: string
  prevDate: string
  tracks: ExpoRadarTrack[]
  monthly: ExpoRadarMonthly[]
}

export interface ExpoTonightEpisode {
  id: string
  show: string
  episode: string
  /** 今晚连播集数（同一部剧多集合并为一行时为合并条数） */
  count: number
  airdate: string
  airtime: string
  airstamp: string
  network: string
  genres: string[]
  rating: number
  poster: string
  summary: string
  web: boolean
}

export interface ExpoAnticipated {
  title: string
  year: string
  poster: string
  overview: string
  score: number
  listCount: number
}

export interface ExpoOnAir {
  id: number
  title: string
  year: string
  poster: string
  score: number
  overview: string
}

export interface ExpoTonight {
  generatedAt: string
  date: string
  degraded: boolean
  tonight: ExpoTonightEpisode[]
  anticipated: ExpoAnticipated[]
  onAir: ExpoOnAir[]
  attribution: string
}

export interface ExpoRatingScores {
  tmdb: number
  tmdbVotes: number
  douban: number | null
  imdb: number | null
  rt: number | null
  mc: number | null
}

export interface ExpoRatingItem {
  id: number
  title: string
  originalTitle: string
  year: string
  poster: string
  imdbId: string
  scores: ExpoRatingScores
  spread: number
  verdict: string
  genre: string
  director: string
  awards: string
  boxOffice: string
  overview: string
}

export interface ExpoRatings {
  generatedAt: string
  snapshotAt: string
  degraded: boolean
  items: ExpoRatingItem[]
  note: string
}

export interface ExpoRemark {
  state: 'complete' | 'updating' | 'quality' | 'other' | 'unknown'
  label: string
  episode: number
}

export interface ExpoOnDemandItem {
  name: string
  year: string
  area: string
  genre: string
  score: number
  remarks: string
  remark: ExpoRemark
  overview: string
  poster: string
  sources: number
  sites: string[]
}

export interface ExpoOnDemandHeat {
  rank: number
  title: string
  year: string
  poster: string
  heat: number
}

export interface ExpoOnDemand {
  generatedAt: string
  degraded: boolean
  fresh: ExpoOnDemandItem[]
  mostWired: ExpoOnDemandItem[]
  heatAll: ExpoOnDemandHeat[]
  stats: { total: number; multi: number; avgSources: number }
}

export interface ExpoWork {
  id: number
  title: string
  year: string
  poster: string
  score: number
  votes: number
  mediaType?: string
}

export interface ExpoProfile {
  generatedAt: string
  degraded: boolean
  person: {
    id: number
    name: string
    profile: string
    department: string
    role: string
    birthday: string
    placeOfBirth: string
    biography: string
  }
  source: { title: string; year: string; poster: string }
  best: ExpoWork[]
  underrated: ExpoWork[]
  hidden: ExpoWork | null
  stats: { works: number; avgScore: number }
}

export interface ExpoCollectionPart {
  id: number
  title: string
  year: string
  date: string
  poster: string
  score: number
  votes: number
  overview: string
}

export interface ExpoCollection {
  generatedAt: string
  degraded: boolean
  source: { title: string; year: string; poster: string } | null
  collection: {
    id: number
    name: string
    overview: string
    poster: string
    backdrop: string
    parts: ExpoCollectionPart[]
    stats: { count: number; span: string; avgScore: number; bestId: number | null; weakestId: number | null }
  }
}

export interface ExpoGemItem {
  id: number
  title: string
  year: string
  poster: string
  score: number
  votes: number
  overview: string
}

export interface ExpoGems {
  generatedAt: string
  degraded: boolean
  date: string
  theme: { id: string; label: string; blurb: string }
  items: ExpoGemItem[]
  note: string
}

export interface ImdbBoardItem {
  id?: string
  rank?: number
  /** IMDb 原始片名（多为英文） */
  title: string
  /** 离线补全的 TMDb 中文片名（缺省表示没有中文译名） */
  zhTitle?: string
  /** 离线补全的 TMDb 海报（w342） */
  poster?: string
  /** 离线补全的中文简介 */
  overview?: string
  year: number
  rating: number
  votes: number
  genres: string[]
}

export interface ImdbTop {
  generatedAt: string
  /** 海报 / 中文名 / 简介补全时间（scripts/imdb-enrich.mjs 写回） */
  enrichedAt?: string
  enrichSource?: string
  source: string
  totals: { ratedTitles: number; matchedTitles: number }
  method: { m: number; c: number; formula: string }
  movies: (ImdbBoardItem & { rank: number })[]
  decades: { decade: string; items: ImdbBoardItem[] }[]
  gems: ImdbBoardItem[]
  note: string
}

/** 各栏目的缓存键（都经过 normalizeName：小写去空白）。 */
export const EXPO_KEYS = {
  brief: 'daily',
  radar: 'days-14',
  tonight: 'today',
  ratings: 'weekly',
  onDemand: 'latest',
  profile: 'today',
  collection: 'weekly',
  gems: 'today',
  imdb: 'top'
} as const

/** 热度/票数展示：1 万以下带千分位，1 万以上用「万」。 */
export function formatCount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0'
  if (n >= 10_000) return `${(n / 10_000).toFixed(n >= 100_000 ? 0 : 1)} 万`
  return Math.round(n).toLocaleString('zh-CN')
}

/** 把 ISO 时间切成 HH:mm（本地时区），给页脚「数据截至」用。 */
export function formatClock(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (v: number) => String(v).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 「12.23」刊期标签（取自 YYYY-MM-DD）。 */
export function issueLabel(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  return m ? `${m[2]}.${m[3]}` : ''
}
