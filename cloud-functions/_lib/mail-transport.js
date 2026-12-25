/**
 * 发信通道（两条，按可用凭据自动选）：
 * 1. 阿里企业邮箱 SMTP（主通道，额度按天重置）：smtp.qiye.aliyun.com:465 + AUTH LOGIN，
 *    由 mail-smtp.js 用纯 node:net/node:tls 实现——依赖「Node 运行时可以开 socket」这一假设，
 *    部署后用 /api/probe?probe=smtp 验证；不通过再考虑沙箱中转。
 * 2. 阿里云邮件推送 DirectMail SingleSendMail（备胎，纯 HTTP fetch，无 socket 依赖）：
 *    免费额度是一次性 2000 封（每天≤200），适合 SMTP 不可用时兜底。
 *
 * 凭据来源（正路 = 仓库份额，环境变量仅本地兜底；控制台 env 不可用是既定约束）：
 * - 仓库份额：cloud-functions/_lib/mail-shares.js，用 `npm run key:rotate:mail` 在本地生成后随仓库部署，
 *   与 collect-shares / tmdb-shares 同一套方案，存明文密钥的风险由份额切分规避；
 * - SMTP 打包字段：MAIL_SMTP_USER / MAIL_SMTP_PASS（三方客户端安全密码，非网页密码）/ MAIL_FROM
 *   （host 默认 smtp.qiye.aliyun.com，port 默认 465）；
 * - DirectMail 打包字段：MAIL_ACCESS_KEY_ID / MAIL_ACCESS_KEY_SECRET / MAIL_FROM。
 *
 * 本地没有真实凭据时可用 MAIL_PROVIDER=mock：不发信，只把正文打到控制台，便于联调链路。
 * 未配置（或仍是占位值）时 sendMail 返回 { ok:false, reason:'unconfigured' }，绝不假装成功。
 */

import { createHmac, randomUUID } from 'node:crypto'
import { deriveKeyFromShares } from './key-shares.js'
import { sendViaSmtp } from './mail-smtp.js'
import { SEED_A, SHARE_A, SEED_B, SHARE_B } from './mail-shares.js'

const DEFAULT_ALIAS = '机佬TV'
// 既定事实（2026-12-25 tvdev 实测）：云函数 Node 运行时可开裸 TCP/TLS；
// smtp.qiye.aliyun.com:465 握手 19ms 返回 220 banner，587 被挡、25 不采用。
// host/port 写死，随凭据打包进份额（npm run key:rotate:mail）。
const DEFAULT_SMTP_HOST = 'smtp.qiye.aliyun.com'
const DEFAULT_SMTP_PORT = 465
const SHARE_PATTERN = /^[A-Za-z0-9_-]{16,}$/
const PLACEHOLDER = 'PLACEHOLDER'

function fromEnv(env, key) {
  return env?.[key] ?? globalThis.process?.env?.[key]
}

/** 读环境变量里的凭据（仅本地调试兜底；线上以仓库份额为准）。SMTP 优先——额度按天重置。 */
function configFromEnv(env) {
  const from = (fromEnv(env, 'MAIL_FROM') || '').trim()
  const smtpUser = (fromEnv(env, 'MAIL_SMTP_USER') || '').trim()
  const smtpPass = (fromEnv(env, 'MAIL_SMTP_PASS') || '').trim()
  if (smtpUser && smtpPass && from) {
    return {
      provider: 'smtp',
      host: (fromEnv(env, 'MAIL_SMTP_HOST') || DEFAULT_SMTP_HOST).trim(),
      port: Number(fromEnv(env, 'MAIL_SMTP_PORT')) || 465,
      user: smtpUser,
      pass: smtpPass,
      from
    }
  }
  const accessKeyId = (fromEnv(env, 'MAIL_ACCESS_KEY_ID') || '').trim()
  const accessKeySecret = (fromEnv(env, 'MAIL_ACCESS_KEY_SECRET') || '').trim()
  if (!accessKeyId || !accessKeySecret || !from) return null
  return { provider: 'aliyun-dm', accessKeyId, accessKeySecret, from }
}

/** 读仓库份额并还原出打包的凭据 JSON。份额缺失/占位值一律视为未配置。 */
function configFromShares() {
  try {
    const pack = deriveKeyFromShares({
      seedA: SEED_A,
      shareA: SHARE_A,
      seedB: SEED_B,
      shareB: SHARE_B,
      length: SHARE_A.length,
      label: 'Mail',
      pattern: SHARE_PATTERN
    })
    const decoded = JSON.parse(Buffer.from(pack, 'base64url').toString('utf8'))
    if (!decoded || typeof decoded !== 'object') return null
    if (decoded.provider === 'smtp') {
      if (!decoded.user || !decoded.pass || !decoded.from) return null
      if (decoded.user.startsWith(PLACEHOLDER)) return null
      return {
        provider: 'smtp',
        host: String(decoded.host || DEFAULT_SMTP_HOST),
        port: Number(decoded.port) || 465,
        user: String(decoded.user),
        pass: String(decoded.pass),
        from: String(decoded.from)
      }
    }
    if (!decoded.accessKeyId || !decoded.accessKeySecret || !decoded.from) return null
    if (decoded.accessKeyId.startsWith(PLACEHOLDER)) return null
    return {
      provider: 'aliyun-dm',
      accessKeyId: String(decoded.accessKeyId),
      accessKeySecret: String(decoded.accessKeySecret),
      from: String(decoded.from)
    }
  } catch {
    return null
  }
}

/** 解析当前可用的发信配置；未配置返回 null。份额是正路，env 为本地兜底；MAIL_PROVIDER=mock 强制本地干跑。 */
export function resolveMailConfig(env) {
  if (fromEnv(env, 'MAIL_PROVIDER') === 'mock') return { provider: 'mock' }
  const forced = (fromEnv(env, 'MAIL_PROVIDER') || '').trim()
  if (forced) {
    const fromCfg = configFromEnv(env)
    return fromCfg && fromCfg.provider === forced ? fromCfg : null
  }
  return configFromShares() || configFromEnv(env)
}

/** RFC 3986 编码：encodeURIComponent 之外还要处理 ! ' ( ) *，空格已是 %20。 */
function percentEncode(value) {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase()
  )
}

/**
 * 阿里云 RPC 风格签名（DirectMail 2015-11-23）：
 * 参数按字典序拼成规范化查询串 → `GET&%2F&encode(查询串)` → HMAC-SHA1(secret + '&') → base64。
 */
export function signRpcQuery(params, accessKeySecret) {
  const canonical = Object.keys(params)
    .filter(key => params[key] !== undefined && params[key] !== null)
    .sort()
    .map(key => `${percentEncode(key)}=${percentEncode(String(params[key]))}`)
    .join('&')
  const stringToSign = `GET&${percentEncode('/')}&${percentEncode(canonical)}`
  const signature = createHmac('sha1', `${accessKeySecret}&`)
    .update(stringToSign)
    .digest('base64')
  return { canonical, signature }
}

/** 发信给 DirectMail；返回 { ok, reason? }，不抛错。 */
async function sendViaAliyunDm(cfg, message) {
  const { canonical, signature } = signRpcQuery(
    {
      Action: 'SingleSendMail',
      Version: '2015-11-23',
      Format: 'JSON',
      AccessKeyId: cfg.accessKeyId,
      SignatureMethod: 'HMAC-SHA1',
      SignatureVersion: '1.0',
      SignatureNonce: randomUUID(),
      Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      RegionId: 'cn-hangzhou',
      AccountName: cfg.from,
      AddressType: '1',
      ReplyToAddress: 'false',
      ToAddress: message.to,
      Subject: message.subject,
      FromAlias: message.fromAlias || DEFAULT_ALIAS,
      HtmlBody: message.html,
      TextBody: message.text || ''
    },
    cfg.accessKeySecret
  )
  const url = `https://dm.aliyuncs.com/?${canonical}&Signature=${percentEncode(signature)}`

  let res
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(10_000)
    })
  } catch (error) {
    console.error('[mail] aliyun-dm 请求失败:', error?.message || error)
    return { ok: false, reason: 'network' }
  }

  let data = null
  try {
    data = await res.json()
  } catch {
    // 非 JSON 响应按失败处理，下面只看状态码
  }
  // DirectMail 成功返回 EnvId + RequestId；带 Code 的响应一律视为被拒。
  if (!res.ok || data?.Code) {
    console.error(
      '[mail] aliyun-dm 拒绝:',
      res.status,
      data?.Code || '-',
      String(data?.Message || '').slice(0, 120)
    )
    return { ok: false, reason: 'rejected' }
  }
  return { ok: true, provider: 'aliyun-dm', id: data?.EnvId || data?.RequestId || '' }
}

/**
 * 发送一封邮件。
 * @param {object} env 运行时环境（context.env 或 process.env）
 * @param {{ to: string, subject: string, html: string, text: string }} message
 * @returns {Promise<{ ok: boolean, reason?: string, provider?: string }>}
 */
export async function sendMail(env, message) {
  const cfg = resolveMailConfig(env)
  if (!cfg) return { ok: false, reason: 'unconfigured' }

  if (cfg.provider === 'mock') {
    // 本地联调：把正文打到控制台，绝不外发。
    console.log(
      '[mail:mock]',
      JSON.stringify({ to: message.to, subject: message.subject, text: message.text })
    )
    return { ok: true, provider: 'mock' }
  }
  if (cfg.provider === 'smtp') return sendViaSmtp(cfg, message)
  if (cfg.provider === 'aliyun-dm') return sendViaAliyunDm(cfg, message)

  console.error('[mail] 未知发信通道:', cfg.provider)
  return { ok: false, reason: 'unknown-provider' }
}
