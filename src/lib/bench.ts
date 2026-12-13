/**
 * 模型响应耗时：服务端逐个模型发一次真实请求，这里只负责发请求与格式化。
 * 策展接口是非流式的，所以量的是「发出 → 整段回完」，不是首包。
 * 测量口径见 cloud-functions/api/bench.js 顶部注释。
 */

export interface BenchResult {
  id: string
  /** 网关实际调用的「厂商/模型」，用于排查 id 与模型是否对应 */
  model: string
  ok: boolean
  /** 这一次「发出 → 完整回复」的毫秒数；ok 为 false 时为 null */
  latency: number | null
  /** 失败原因，成功时为空串 */
  error: string
}

export interface BenchReport {
  results: BenchResult[]
  at: number
}

export async function runBench(models: string[], signal?: AbortSignal): Promise<BenchReport> {
  const res = await fetch('/api/bench', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ models }),
    signal
  })
  const body = (await res.json().catch(() => null)) as (BenchReport & { error?: string }) | null
  if (!res.ok) throw new Error(body?.error || `HTTP ${res.status}`)
  if (!body || !Array.isArray(body.results)) throw new Error('测速结果格式不对')
  return body
}

/** 1000 以内给毫秒，超过给一位小数的秒——面板窄，不做无意义的精度。 */
export function formatLatency(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return '—'
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`
}
