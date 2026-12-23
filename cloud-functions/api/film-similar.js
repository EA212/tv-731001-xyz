/**
 * GET /api/film-similar?name=片名 —— 基于 TMDB 的相似影片推荐。
 *
 * 与 /api/film-detail 同源：片名 → search/movie 拿 id → movie/{id}/recommendations。
 * 用 recommendations 而非 similar：后者在代理上常返回冷门错配片，前者质量稳定。
 * 只回精简卡片字段，密钥与 TMDB 细节都在服务端，前端不接触。
 * 失败一律返回结构化 error，不把 502 甩给前端去猜。
 */

import { IMG_BASE, tmdbGet } from '../_lib/tmdb.js'

const MAX_NAME = 60
const MAX_ITEMS = 12

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

const clean = value => String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, MAX_NAME)

/** 把 TMDB 条目映射成统一卡片契约；缺字段给安全默认值。 */
export function mapSimilar(movie) {
  return {
    id: movie.id,
    title: movie.title || '',
    year: String(movie.release_date || '').slice(0, 4),
    voteAverage: movie.vote_average || 0,
    poster: movie.poster_path ? `${IMG_BASE}${movie.poster_path}` : null,
    overview: String(movie.overview || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 120)
  }
}

export async function onRequestGet(context) {
  const params = new URL(context.request.url).searchParams
  const name = clean(params.get('name'))
  if (!name) return json({ error: '请输入片名' }, 400)

  try {
    const found = await tmdbGet('/search/movie', { query: name, language: 'zh-CN' })
    if (!found) return json({ error: 'TMDB 暂时不可用，请稍后重试' }, 502)
    const hit = (found.results ?? [])[0]
    if (!hit) return json({ error: `没有找到「${name}」` }, 404)

    const recs = await tmdbGet(`/movie/${hit.id}/recommendations`, {
      language: 'zh-CN',
      page: 1
    })
    if (!recs) return json({ error: 'TMDB 暂时不可用，请稍后重试' }, 502)
    const films = (recs.results ?? []).slice(0, MAX_ITEMS).map(mapSimilar)
    return json({ query: name, sourceTitle: hit.title, films })
  } catch {
    return json({ error: 'TMDB 暂时不可用，请稍后重试' }, 502)
  }
}
