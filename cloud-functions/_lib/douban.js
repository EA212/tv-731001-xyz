/**
 * 豆瓣榜单数据源。
 *
 * 两条通路，按可用性排序：
 * 1. doubanHot —— 豆瓣自有 JSON 接口（movie.douban.com/j/search_subjects），
 *    无需第三方实例，带封面/评分/豆瓣 id，当前环境可达，作为主用。
 * 2. doubanRanking —— 经 RSSHub 的榜单（实时热门/口碑榜），需要可达的 RSSHub 实例；
 *    实例基址用环境变量 RSSHUB_BASE 指定（默认官方公共实例，生产建议自建）。
 *
 * 豆瓣无官方公开 API，这里只做「榜单排序 + 片名 + 封面/评分」的内部聚合展示，
 * 不二次分发原始内容。
 */

const DOUBAN_SUBJECTS = 'https://movie.douban.com/j/search_subjects'

/** 统一 HotItem 的 source 常量，避免各处拼写不一致。 */
export const DOUBAN_SOURCE = 'douban'

/**
 * 豆瓣自有接口：按 tag 取热门电影/电视剧。
 * @param {'movie'|'tv'} type
 * @returns {Promise<Array|null>} HotItem[]，失败返回 null
 */
export async function doubanHot(type, { tag = '热门', limit = 20 } = {}) {
  try {
    const url = new URL(DOUBAN_SUBJECTS)
    url.searchParams.set('type', type)
    url.searchParams.set('tag', tag)
    url.searchParams.set('sort', 'recommend')
    url.searchParams.set('page_limit', String(limit))
    url.searchParams.set('page_start', '0')

    const res = await fetch(url, {
      signal: AbortSignal.timeout(12_000),
      headers: { accept: 'application/json', referer: 'https://movie.douban.com/' }
    })
    if (!res.ok) return null
    const data = await res.json()
    const subjects = Array.isArray(data?.subjects) ? data.subjects : []
    if (!subjects.length) return null
    return subjects.map((it, i) => ({
      rank: i + 1,
      id: String(it?.id ?? ''),
      title: String(it?.title ?? '').trim(),
      mediaType: type === 'tv' ? 'tv' : 'movie',
      year: '',
      poster: it?.cover ?? '',
      score: Number.parseFloat(it?.rate) || 0,
      source: DOUBAN_SOURCE,
      url: it?.url ?? ''
    })).filter(it => it.title)
  } catch {
    return null
  }
}

/**
 * 经 RSSHub 的豆瓣榜单（可选增强）。
 * 需要可达的 RSSHub 实例；官方公共实例在部分网络不可达。
 */
/**
 * RSSHub 实例回退列表：显式配置 > 国内/香港可达实例 > 官方公共实例。
 * 前两个已由用户实测可访问。
 */
const RSSHUB_BASES = [
  'https://rsshub.liumingye.cn',
  'https://rsshub.umzzz.com',
  'https://rsshub.app'
]

export async function doubanRanking(route, { limit = 30, mediaType = 'movie' } = {}, env = {}) {
  const explicit = (env ?? globalThis.process?.env ?? {}).RSSHUB_BASE
  const bases = explicit ? [explicit, ...RSSHUB_BASES] : RSSHUB_BASES

  for (const base of bases) {
    try {
      const res = await fetch(`${base}${route}.json`, {
        signal: AbortSignal.timeout(12_000),
        headers: { accept: 'application/json' }
      })
      if (!res.ok) continue
      const data = await res.json()
      const items = Array.isArray(data?.items) ? data.items : []
      if (!items.length) continue
      return items.slice(0, limit).map((it, i) => ({
        rank: i + 1,
        id: '',
        title: String(it?.title ?? '').replace(/\s+/g, ' ').trim(),
        mediaType,
        year: '',
        poster: '',
        score: 0,
        source: DOUBAN_SOURCE,
        url: it?.url ?? ''
      })).filter(it => it.title)
    } catch {
      // 换下一个实例
    }
  }
  return null
}
