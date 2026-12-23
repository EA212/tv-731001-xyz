/**
 * GET /api/expo-gems —— C3《冷门佳片抢救室》：每日轮换一个母题，只推票少分高的片。
 *
 * 选片口径（写在 note 里对读者公开）：TMDb discover，指定类型 +
 * 票数 300–3500（够冷门又不至于没人打分）+ 评分 ≥ 7.2，按评分倒序取 12 部。
 * 母题按北京时间一年中的第几天取模轮换，同一天所有人看到同一期。
 */
import { tmdbGet } from '../_lib/tmdb.js'
import { dayOfYear, json, posterUrl, stripHtml, ymd } from '../_lib/expo.js'

const THEMES = [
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

const LIMIT = 12
const MAX_LIMIT = 24

export async function onRequestGet(context) {
  const params = new URL(context.request.url).searchParams
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(params.get('limit') ?? '', 10) || LIMIT))
  const today = ymd()
  const theme = THEMES[dayOfYear(today) % THEMES.length]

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
  if (!data) return json({ error: '片单暂时拿不到，稍后再试' }, 502)

  const items = (data.results ?? [])
    .map(m => ({
      id: m.id,
      title: String(m.title ?? '').trim(),
      year: String(m.release_date ?? '').slice(0, 4),
      poster: posterUrl(m.poster_path, 'w342'),
      score: Math.round((Number(m.vote_average) || 0) * 10) / 10,
      votes: Number(m.vote_count) || 0,
      overview: stripHtml(m.overview, 96)
    }))
    .filter(m => m.title)
    .slice(0, limit)

  if (!items.length) return json({ error: '今天的母题暂时没筛到片，稍后再试' }, 404)

  return json({
    generatedAt: new Date().toISOString(),
    degraded: false,
    date: today,
    theme: { id: theme.id, label: theme.label, blurb: theme.blurb },
    items,
    note: '票数 300–3500、评分 ≥ 7.2 · 每日轮换母题（TMDb Discover）'
  })
}
