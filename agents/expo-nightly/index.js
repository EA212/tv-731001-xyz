/**
 * agents/expo-nightly —— 影展夜间采集（沙箱 / Agent 运行时）
 *
 * 为什么放这里：一轮影展采集要串起 7 个栏目的外部取数（TMDb / OMDb / Trakt / TVmaze，
 * 加上一次片库聚合），Cloud Functions 单次上限 120 秒装不下；
 * Agent 单请求可达 30 分钟（免费版），沙箱可存活 60 分钟，而定时任务本来就不在乎冷启动 ——
 * 这块额度闲置也是闲置，正好用来扛长等待。
 *
 * 边界（重要）：本入口只负责"按顺序把每一步交给云函数跑"。
 * 外部密钥、写库、限频都在 /api/expo-collect 里，沙箱中途挂掉也不会留下半成品数据；
 * 步骤清单与 cloud-functions/_lib/expo/nightly.js 的 STEP_NAMES 保持同序，
 * 这里刻意写成常量而不是 import，避免 agents 产物目录跨包引用的构建不确定性。
 */
const STEPS = ['tonight', 'ratings', 'profile', 'collection', 'ondemand', 'brief', 'radar']
const STEP_TIMEOUT_MS = 150_000
const GAP_MS = 2_000

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * @param {any} context Agent 运行时注入：request / env / store / tools
 */
export async function onRequest(context) {
  const origin = new URL(context.request.url).origin
  let wanted = STEPS
  try {
    const body = await context.request.json()
    const raw = String(body?.steps ?? 'all')
    if (raw !== 'all') {
      const picked = raw.split(',').map(s => s.trim()).filter(s => STEPS.includes(s))
      if (picked.length) wanted = picked
    }
  } catch {
    // 没有 JSON 体就按全量跑
  }

  const summary = {}
  for (const step of wanted) {
    const t0 = Date.now()
    try {
      const res = await fetch(`${origin}/api/expo-collect?steps=${step}&force=1`, {
        signal: AbortSignal.timeout(STEP_TIMEOUT_MS)
      })
      const data = await res.json().catch(() => null)
      summary[step] = { status: res.status, ms: Date.now() - t0, ok: Boolean(data?.steps?.[step]?.ok) }
    } catch (error) {
      summary[step] = { status: 0, ms: Date.now() - t0, ok: false, error: String(error?.message ?? error) }
    }
    await sleep(GAP_MS)
  }

  const done = Object.values(summary).filter(r => r.ok).length
  return new Response(JSON.stringify({ ok: done > 0, at: new Date().toISOString(), done, total: wanted.length, summary }), {
    status: done > 0 ? 200 : 502,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })
}
