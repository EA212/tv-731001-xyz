/**
 * 机佬影展 · C3《冷门佳片抢救室》的母题与采集（热榜采集与 /api/expo-gems 共用的单一来源）。
 *
 * 采集时点：每日采集的热榜刷新（_lib/hot/refresh.js）调 collectExpoGems()，结果写进 hot_snapshot
 * （market='expo'，kind='expo_gems'），/api/expo-gems 只读库，不再实时打 TMDb。
 * 母题按北京时间当天在一年中的第几天取模轮换，同一天所有人看到同一期；按日期可从库里的快照复算母题。
 */
import { tmdbGet } from './tmdb.js'

const TMDB_IMG = 'https://daili.smdhb.com/t/p'
export const GEMS_LIMIT = 12
export const GEMS_NOTE = '票数 300–3500、评分 ≥ 7.2 · 每日轮换母题（TMDb Discover，每日采集入库）'

export const GEMS_THEMES = [
  { id: 'scifi', label: '冷门科幻', genreId: 878, blurb: '票数不多、但想象力比预算更值钱的科幻片。' },
  { id: 'mystery', label: '被低估的悬疑', genreId: 9648, blurb: '没有大场面，靠一个反转让你坐直。' },
  { id: 'crime', label: '黑色犯罪', genreId: 80, blurb: '评分很硬、看过的人却很少的犯罪片。' },
  { id: 'animation', label: '被错过的动画', genreId: 16, blurb: '不是给孩子看的动画，是被大人错过的动画。' },
  { id: 'horror', label: '高分恐怖', genreId: 27, blurb: '分数能打的恐怖片，说明它真的吓人。' },
  { id: 'romance', label: '小众爱情', genreId: 10749, blurb: '不靠狗血，靠一点点真心的高分爱情片。' },
  { id: 'adventure', label: '冷门冒险', genreId: 12, blurb: '没被宣传过的冒险片，反而最有劲。' },
  { id: 'fantasy', label: '宝藏奇幻', genreId: 14, blurb: '世界观很野、看过的人很少的奇幻片。' },
  { id: 'drama', label: '安静剧情', genreId: 18, blurb: '节奏慢、后劲大的高分剧情片。' },
  { id: 'comedy', label: '冷门喜剧', genreId: 35, blurb: '评分高但没什么人聊的喜剧，适合片荒时挖宝。' },
  { id: 'history', label: '历史遗珠', genreId: 36, blurb: '还原一段历史，却没走进大众视线的遗珠。' },
  { id: 'war', label: '反战佳片', genreId: 10752, blurb: '不歌颂战争，只拍战争里的人的佳片。' }
]

/** 北京时间（Asia/Shanghai）的 YYYY-MM-DD，不依赖运行环境时区。 */
function todayCN() {
  return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
}

/** 某一天的母题：一年中的第几天对母题数量取模，同一天所有人一致。 */
export function pickGemsTheme(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`)
  const start = Date.UTC(d.getUTCFullYear(), 0, 1)
  const day = Math.floor((d.getTime() - start) / 86_400_000) + 1
  return GEMS_THEMES[day % GEMS_THEMES.length]
}

function stripTags(raw, max) {
  return String(raw ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

/**
 * 抓取某天母题对应的冷门佳片（TMDb Discover）。
 * @param {string} [dateStr] 北京日期；缺省取今天
 * @returns {Promise<{date:string, theme:object, items:Array}|null>}
 */
export async function collectExpoGems(dateStr = todayCN()) {
  const theme = pickGemsTheme(dateStr)
  const data = await tmdbGet('/discover/movie', {
    language: 'zh-CN',
    sort_by: 'vote_average.desc',
    'vote_count.gte': 300,
    'vote_count.lte': 3500,
    'vote_average.gte': 7.2,
    with_genres: theme.genreId,
    include_adult: false,
    page: 1
  })
  if (!data) return null
  const items = (data.results ?? [])
    .map(m => ({
      id: m.id,
      title: String(m.title ?? '').trim(),
      year: String(m.release_date ?? '').slice(0, 4),
      poster: m.poster_path ? `${TMDB_IMG}/w342${m.poster_path}` : '',
      score: Math.round((Number(m.vote_average) || 0) * 10) / 10,
      votes: Number(m.vote_count) || 0,
      overview: stripTags(m.overview, 96)
    }))
    .filter(m => m.title)
    .slice(0, GEMS_LIMIT)
  return items.length ? { date: dateStr, theme, items } : null
}
