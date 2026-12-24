#!/usr/bin/env node
/**
 * 影展每日采集的外部触发器（.github/workflows/expo-collect.yml 调用）。
 *
 * 平台没有「定时调 Agent」的能力（edgeone.json 的 schedules 只能打 Makers Functions、不能带自定义头，
 * 云函数也不能自调 Agent 路由），所以由 GitHub Actions 的 schedule 从平台外部发起：
 *
 *   POST https://<origin>/expo-collect-orchestrator
 *   Makers-Conversation-Id: expo-daily-collect
 *   x-collect-token: <由 scripts/collect-shares.json 份额还原>
 *   {"steps":"all"}
 *
 * 顺序打两个站点（线上 tv、测试 tvdev）：共享同一个 PG 库时第二个站点会直接 skipped；库独立时各跑各的。
 * 退出码：任一站点返回非预期状态（401/400/5xx/网络错误/超时）→ 1，让 Actions 标红；
 *         200（完成/已出刊跳过）与 429（自家 PG 冷却闸）都算正常，404（该站点还没部署这条路由）只提示不算失败。
 *
 * 还原算法与 cloud-functions/_lib/key-shares.js 完全一致（份额由 scripts/generate-key-shares.js collect 生成）。
 * 轮换：COLLECT_TOKEN=<32位hex> npm run key:rotate:collect（份额文件与 token 一起换，Agent 与触发器同步生效）。
 */
import { readFileSync } from 'node:fs'

const TARGETS = ['https://tv.731001.xyz', 'https://tvdev.731001.xyz']
const AGENT_PATH = '/expo-collect-orchestrator'
const CONVERSATION_ID = 'expo-daily-collect'
const REQUEST_TIMEOUT_MS = 30 * 60_000

function stream(seed, n) {
  let x = seed >>> 0
  const out = []
  for (let i = 0; i < n; i++) {
    x ^= x << 13
    x >>>= 0
    x ^= x >>> 17
    x >>>= 0
    x ^= x << 5
    x >>>= 0
    out.push(x & 0xff)
  }
  return out
}

/** 由份额还原 token（与 deriveKeyFromShares 同一算法：cipher = shareA ^ stream(seedB)；mask = shareB ^ stream(seedA)；key = cipher ^ mask）。 */
function deriveToken() {
  const { seedA, shareA, seedB, shareB } = JSON.parse(readFileSync(new URL('./collect-shares.json', import.meta.url), 'utf8'))
  const fromB = stream(seedB, shareA.length)
  const fromA = stream(seedA, shareB.length)
  let token = ''
  for (let i = 0; i < shareA.length; i++) {
    const cipher = shareA[i] ^ fromB[i]
    const mask = shareB[i] ^ fromA[i]
    token += String.fromCharCode(cipher ^ mask)
  }
  if (!/^[a-f0-9]{32}$/.test(token)) throw new Error('collect-shares.json 份额还原失败，请执行 npm run key:rotate:collect 重新生成')
  return token
}

const dry = process.argv.includes('--dry')
const steps = String(process.env.EXPO_STEPS || 'all')
const token = deriveToken()
let failed = false

for (const origin of TARGETS) {
  const url = `${origin}${AGENT_PATH}`
  if (dry) {
    console.log(`[dry] POST ${url} steps=${steps}`)
    continue
  }
  const t0 = Date.now()
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Makers-Conversation-Id': CONVERSATION_ID,
        'x-collect-token': token
      },
      body: JSON.stringify({ steps }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })
    const text = await res.text().catch(() => '')
    console.log(`${origin} → HTTP ${res.status} (${Date.now() - t0}ms) ${text.slice(0, 2000)}`)
    if (res.status === 200 || res.status === 429) continue
    if (res.status === 404) {
      console.log(`${origin}: 该站点还没部署 ${AGENT_PATH}（合并到 main 前属正常），本次跳过`)
      continue
    }
    failed = true
  } catch (error) {
    console.error(`${origin} → 请求失败 (${Date.now() - t0}ms): ${String(error?.message ?? error)}`)
    failed = true
  }
}

if (failed) {
  console.error('✗ 影展每日采集触发：有站点返回非预期结果，请查看上方日志')
  process.exitCode = 1
} else {
  console.log('✓ 影展每日采集触发完成')
}
