/**
 * 机佬影展公共工具（Layer 2）：各 /api/expo-* 端点与夜间采集共用。
 *
 * 只放跨端点复用的纯函数，不放业务栏目逻辑（栏目成稿在 _lib/expo/ 下）；
 * 约定与其它云函数一致：成功返回 JSON，失败返回结构化 { error }，不把 502 直接抛给前端。
 */
const TMDB_IMG = 'https://daili.smdhb.com/t/p'

export const json = (data, status = 200, { maxAge = 0 } = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // 读库接口返回的是全站同一份当日成稿，可公共缓存：命中边缘缓存的请求不计 Cloud Functions 次数。
      // maxAge=0（默认）仍是 no-store，写接口/个性化接口照旧不缓存。
      'Cache-Control': maxAge > 0
        ? `public, max-age=${Math.floor(maxAge / 1000)}, stale-while-revalidate=${Math.floor(maxAge / 1000)}`
        : 'no-store'
    }
  })

export const clampInt = (value, min, max, fallback) => {
  const n = Number.parseInt(value ?? '', 10)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

/** TMDb 图片地址：海报路径补全为指定尺寸；已有 http(s) 地址只升级 w92 小图到目标档位。 */
export function posterUrl(pathOrUrl, size = 'w342') {
  const raw = String(pathOrUrl ?? '').trim()
  if (!raw) return ''
  if (/^https?:\/\//i.test(raw)) return raw.replace('/t/p/w92/', `/t/p/${size}/`)
  return `${TMDB_IMG}/${size}${raw.startsWith('/') ? raw : `/${raw}`}`
}

/** 跨源同名合并用的片名归一（与采集站热度 RRF 的归一思路一致）。 */
export function normTitle(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[《》【】\[\]()（）·．.,，。、!！?？:：;；'"“”‘’\-—_/\\|~`^*]/g, '')
    .slice(0, 60)
}

/** 北京时间（Asia/Shanghai）的 YYYY-MM-DD；不依赖运行环境时区。 */
export function ymd(date = new Date()) {
  return new Date(date.getTime() + 8 * 3600_000).toISOString().slice(0, 10)
}

export function shiftDate(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** 一年中的第几天（UTC 零点起算，仅用于每日轮换母题）。 */
export function dayOfYear(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`)
  const start = Date.UTC(d.getUTCFullYear(), 0, 1)
  return Math.floor((d.getTime() - start) / 86_400_000) + 1
}

/** 去 HTML 标签并截断（TVmaze summary 是 HTML）。 */
export function stripHtml(raw, max = 140) {
  return String(raw ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}
