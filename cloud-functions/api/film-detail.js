/**
 * GET /api/film-detail?name=片名 —— 影片档案。
 *
 * 全站通用的影片详情数据源：详情页展开面板、相似推荐、策展等都可复用。
 * 搜索 + 详情两次请求合并为一次对外响应；密钥只在云函数内存还原，前端不接触。
 * 失败一律返回结构化 error，不把 502 甩给前端去猜。
 */

import { IMG_BASE, tmdbGet } from '../_lib/tmdb.js'

const MAX_NAME = 60

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

const clean = value => String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, MAX_NAME)

const crewNames = (crew, job, limit = 3) =>
  crew.filter(c => c.job === job).slice(0, limit).map(c => c.name).filter(Boolean)

/** 把 TMDB 详情映射成统一契约；缺字段一律给安全默认值，调用方无需判空。 */
export function mapFilm(name, detail) {
  const crew = detail?.credits?.crew ?? []
  const cast = detail?.credits?.cast ?? []
  return {
    query: name,
    id: detail.id,
    title: detail.title || name,
    originalTitle: detail.original_title || '',
    year: String(detail.release_date || '').slice(0, 4),
    genres: (detail.genres ?? []).map(g => g.name).filter(Boolean),
    countries: (detail.production_countries ?? []).map(c => c.name).filter(Boolean),
    runtime: detail.runtime || 0,
    collection: detail.belongs_to_collection?.name ?? null,
    companies: (detail.production_companies ?? []).slice(0, 8).map(c => c.name).filter(Boolean),
    director: crewNames(crew, 'Director'),
    cinematography: crewNames(crew, 'Director of Photography'),
    music: crewNames(crew, 'Original Music Composer'),
    cast: cast.slice(0, 6).map(c => c.name).filter(Boolean),
    keywords: (detail.keywords?.keywords ?? []).slice(0, 18).map(k => k.name).filter(Boolean),
    languages: (detail.spoken_languages ?? []).map(l => l.name).filter(Boolean),
    voteAverage: detail.vote_average || 0,
    voteCount: detail.vote_count || 0,
    poster: detail.poster_path ? `${IMG_BASE}${detail.poster_path}` : null,
    backdrop: detail.backdrop_path ? `${IMG_BASE}${detail.backdrop_path}` : null,
    tagline: detail.tagline || '',
    overview: detail.overview || '',
    imdbId: detail.imdb_id || ''
  }
}

export async function onRequestGet(context) {
  const params = new URL(context.request.url).searchParams
  if (String(params.get('name') ?? '').replace(/\s+/g, ' ').trim().length > MAX_NAME) {
    return json({ error: `片名最多 ${MAX_NAME} 个字` }, 413)
  }
  const name = clean(params.get('name'))
  if (!name) return json({ error: '缺少片名' }, 400)
  // 可选年份（离线榜单补图用）：同名片多时把搜索收窄到同年，搜不到再退回不带年份
  const year = /^\d{4}$/.test(String(params.get('year') ?? '')) ? String(params.get('year')) : ''

  try {
    let found = await tmdbGet('/search/movie', {
      query: name,
      language: 'zh-CN',
      ...(year ? { year } : {})
    })
    if (!found) return json({ error: 'TMDB 暂时不可用，请稍后再试' }, 502)
    if (year && !(found.results ?? []).length) {
      found = await tmdbGet('/search/movie', { query: name, language: 'zh-CN' })
      if (!found) return json({ error: 'TMDB 暂时不可用，请稍后再试' }, 502)
    }
    const hit = (found.results ?? [])[0]
    if (!hit) return json({ error: `没有找到「${name}」` }, 404)

    const detail = await tmdbGet(`/movie/${hit.id}`, {
      language: 'zh-CN',
      append_to_response: 'credits,keywords'
    })
    if (!detail) return json({ error: 'TMDB 暂时不可用，请稍后重试' }, 502)
    return json(mapFilm(name, detail))
  } catch {
    return json({ error: 'TMDB 暂时不可用，请稍后重试' }, 502)
  }
}
