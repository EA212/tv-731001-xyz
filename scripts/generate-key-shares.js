#!/usr/bin/env node
/**
 * 生成密钥份额文件（运行时合成，源码与构建产物中不含明文密钥）。
 *
 * 用法：
 *   TMDB_API_KEY=<32位hex> node scripts/generate-key-shares.js          # TMDb（前端 + 云函数）
 *   OMDB_API_KEY=<8位hex>  node scripts/generate-key-shares.js omdb     # OMDb（仅云函数）
 *   node scripts/generate-key-shares.js omdb <8位hex>
 *   node scripts/generate-key-shares.js collect <32位hex>              # 影展采集 token（Agent 鉴权 + 外部触发器）
 *   node scripts/generate-key-shares.js <32位hex>                      # 旧写法，等价于 TMDb
 *   MAIL_ACCESS_KEY_ID=<id> MAIL_ACCESS_KEY_SECRET=<secret> MAIL_FROM=<发信地址> node scripts/generate-key-shares.js mail
 *   npm run key:rotate        /  npm run key:rotate:omdb  /  npm run key:rotate:collect  /  npm run key:rotate:mail
 *
 * 原理：
 *   cipher = key XOR mask
 *   shareA = cipher XOR stream(seedB)   -> 还原需要 B 模块的 seedB
 *   shareB = mask   XOR stream(seedA)   -> 还原需要 A 模块的 seedA
 *   两个模块各自只有一串看似随机的数字，单独看任何一个都推不出 key。
 *
 * 注意：这只是「反静态扫描」的加固，不能阻止他人从浏览器 Network 面板
 * 看到最终请求。轮换密钥是本方案最重要的止血手段，请定期执行本脚本。
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

/** 各密钥目标：长度、字符集、环境变量名、轮换脚本。 */
const TARGETS = {
  tmdb: { length: 32, label: 'TMDb', env: 'TMDB_API_KEY', rotateCmd: 'npm run key:rotate', charset: 'hex' },
  omdb: { length: 8, label: 'OMDb', env: 'OMDB_API_KEY', rotateCmd: 'npm run key:rotate:omdb', charset: 'hex' },
  trakt: { length: 43, label: 'Trakt', env: 'TRAKT_CLIENT_ID', rotateCmd: 'npm run key:rotate:trakt', charset: 'alnum' },
  collect: { length: 32, label: 'ExpoCollect', env: 'COLLECT_TOKEN', rotateCmd: 'npm run key:rotate:collect', charset: 'hex' },
  // 邮箱发信凭据（阿里云邮件推送 DirectMail）：不是单值，而是把 AK / 发信地址打包成 base64url(JSON) 后走同一套份额算法。
  mail: { length: 0, label: 'Mail', env: 'MAIL_ACCESS_KEY_SECRET', rotateCmd: 'npm run key:rotate:mail', charset: 'b64url' }
}

const argv = process.argv.slice(2)
const targetName = Object.prototype.hasOwnProperty.call(TARGETS, argv[0]) ? argv[0] : 'tmdb'
const spec = TARGETS[targetName]
const isMail = targetName === 'mail'

// 兼容旧写法：`node scripts/generate-key-shares.js <32位hex>` 仍按 TMDb 处理。
// Mail 的输入是成组环境变量（不进命令行历史），打包成 base64url(JSON) 后与其它目标共用同一套份额切分与自检。
// SMTP（阿里企业邮箱，额度按天重置）优先；DirectMail AK（一次性免费额度）作后备。
let rawKey = ''
if (isMail) {
  const from = (process.env.MAIL_FROM || '').trim()
  const smtpUser = (process.env.MAIL_SMTP_USER || '').trim()
  const smtpPass = (process.env.MAIL_SMTP_PASS || '').trim()
  const accessKeyId = (process.env.MAIL_ACCESS_KEY_ID || '').trim()
  const accessKeySecret = (process.env.MAIL_ACCESS_KEY_SECRET || '').trim()
  const pack = smtpUser && smtpPass && from
    ? {
        provider: 'smtp',
        host: (process.env.MAIL_SMTP_HOST || 'smtp.qiye.aliyun.com').trim(),
        port: Number(process.env.MAIL_SMTP_PORT) || 465,
        user: smtpUser,
        pass: smtpPass,
        from
      }
    : accessKeyId && accessKeySecret && from
      ? { provider: 'aliyun-dm', accessKeyId, accessKeySecret, from }
      : null
  if (pack) rawKey = Buffer.from(JSON.stringify(pack), 'utf8').toString('base64url')
} else {
  rawKey = process.env[spec.env] || (Object.prototype.hasOwnProperty.call(TARGETS, argv[0]) ? argv[1] : argv[0]) || ''
}
// 十六进制 key 统一小写；Trakt Client ID 与 base64url 打包串区分大小写，原样保留。
const key = spec.charset === 'hex' ? rawKey.trim().toLowerCase() : rawKey.trim()

const pattern = isMail
  ? /^[A-Za-z0-9_-]{16,}$/
  : spec.charset === 'hex'
    ? new RegExp(`^[a-f0-9]{${spec.length}}$`)
    : new RegExp(`^[A-Za-z0-9]{${spec.length}}$`)
if (!pattern.test(key)) {
  if (isMail) {
    console.error('✗ 需要提供 MAIL_SMTP_USER / MAIL_SMTP_PASS / MAIL_FROM（SMTP 主通道）')
    console.error('  或 MAIL_ACCESS_KEY_ID / MAIL_ACCESS_KEY_SECRET / MAIL_FROM（DirectMail 后备）')
    console.error('  例：MAIL_SMTP_USER=noreply@your-domain MAIL_SMTP_PASS=<三方客户端安全密码> MAIL_FROM=noreply@your-domain npm run key:rotate:mail')
  } else {
    console.error(`✗ 需要提供 ${spec.length} 位${spec.charset === 'hex' ? '十六进制' : '字母数字'}的 ${spec.label} ${spec.charset === 'hex' ? 'API key' : 'Client ID'}`)
    console.error(`  ${spec.env}=xxxxxxxx node scripts/generate-key-shares.js${targetName === 'tmdb' ? '' : ' ' + targetName}`)
  }
  process.exit(1)
}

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

let seedA = crypto.randomBytes(4).readUInt32LE(0) >>> 0
let seedB = crypto.randomBytes(4).readUInt32LE(0) >>> 0
if (seedA === 0) seedA = 0x9e3779b9
if (seedB === 0) seedB = 0x85ebca6b

const keyBytes = Buffer.from(key, 'utf8')
const mask = crypto.randomBytes(keyBytes.length)
const sa = stream(seedA, keyBytes.length)
const sb = stream(seedB, keyBytes.length)
const shareA = []
const shareB = []

for (let i = 0; i < keyBytes.length; i++) {
  const cipher = keyBytes[i] ^ mask[i]
  shareA.push(cipher ^ sb[i])
  shareB.push(mask[i] ^ sa[i])
}

// 自检：用与运行时完全相同的算法还原一次，确保两份份额能拼回原 key
const checkSa = stream(seedA, shareB.length)
const checkSb = stream(seedB, shareA.length)
let restored = ''
for (let i = 0; i < shareA.length; i++) {
  const cipher = shareA[i] ^ checkSb[i]
  const maskByte = shareB[i] ^ checkSa[i]
  restored += String.fromCharCode(cipher ^ maskByte)
}
if (restored !== key) {
  console.error('✗ 份额自检失败，未写入任何文件')
  process.exit(1)
}

const root = path.resolve(__dirname, '..')

function writeShares(filePath, header) {
  fs.writeFileSync(
    filePath,
    header +
      `\nexport const SEED_A = ${seedA}\n\nexport const SHARE_A = [\n  ${shareA.join(', ')}\n]\n\n` +
      `export const SEED_B = ${seedB}\n\nexport const SHARE_B = [\n  ${shareB.join(', ')}\n]\n`,
    'utf8'
  )
}

if (targetName === 'tmdb') {
  const header = '// 由 scripts/generate-key-shares.js 自动生成，请勿手工编辑\n' +
    '// 轮换密钥：TMDB_API_KEY=<新key> npm run key:rotate\n' +
    '// 本文件只含随机份额，不含密钥明文；单独看本文件无法推导出密钥。\n'
  fs.writeFileSync(
    path.join(root, 'src/lib/tmdb/share-a.ts'),
    header + `\nexport const SEED_A: number = ${seedA}\n\nexport const SHARE_A: number[] = [\n  ` +
      shareA.join(', ') + '\n]\n',
    'utf8'
  )
  fs.writeFileSync(
    path.join(root, 'src/lib/tmdb/share-b.ts'),
    header + `\nexport const SEED_B: number = ${seedB}\n\nexport const SHARE_B: number[] = [\n  ` +
      shareB.join(', ') + '\n]\n',
    'utf8'
  )
  // 云函数独占一份同源份额：服务端还原密钥，前端不接触。两份必须同时轮换。
  const serverHeader = '// 由 scripts/generate-key-shares.js 自动生成，请勿手工编辑\n' +
    '// 与 src/lib/tmdb/share-a.ts、share-b.ts 同源：同一把密钥的两份份额。\n'
  writeShares(path.join(root, 'cloud-functions/_lib/tmdb-shares.js'), serverHeader)
  console.log('✓ 份额已生成：src/lib/tmdb/share-a.ts、share-b.ts、cloud-functions/_lib/tmdb-shares.js')
} else if (targetName === 'omdb') {
  const serverHeader = '// 由 scripts/generate-key-shares.js 自动生成，请勿手工编辑\n' +
    '// 轮换密钥：OMDB_API_KEY=<新key> npm run key:rotate:omdb\n' +
    '// 仅云函数使用（评分补充），前端不接触；本文件只含随机份额，不含密钥明文。\n'
  writeShares(path.join(root, 'cloud-functions/_lib/omdb-shares.js'), serverHeader)
  console.log('✓ 份额已生成：cloud-functions/_lib/omdb-shares.js')
} else if (targetName === 'trakt') {
  const serverHeader = '// 由 scripts/generate-key-shares.js 自动生成，请勿手工编辑\n' +
    '// 轮换：TRAKT_CLIENT_ID=<新id> npm run key:rotate:trakt\n' +
    '// 仅云函数使用（Trakt 公开榜单）；本文件只含随机份额，不含密钥明文；Client ID 区分大小写。\n'
  writeShares(path.join(root, 'cloud-functions/_lib/trakt-shares.js'), serverHeader)
  console.log('✓ 份额已生成：cloud-functions/_lib/trakt-shares.js')
} else if (targetName === 'mail') {
  const serverHeader = '// 由 scripts/generate-key-shares.js 自动生成，请勿手工编辑\n' +
    '// 轮换：MAIL_ACCESS_KEY_ID / MAIL_ACCESS_KEY_SECRET / MAIL_FROM 三个环境变量齐全后执行 npm run key:rotate:mail\n' +
    '// 仅云函数使用（阿里云邮件推送 DirectMail SingleSendMail 发信）；本文件只含随机份额，不含密钥明文。\n'
  writeShares(path.join(root, 'cloud-functions/_lib/mail-shares.js'), serverHeader)
  console.log('✓ 份额已生成：cloud-functions/_lib/mail-shares.js')
} else {
  // collect（影展采集 token）：Agent 侧是 ESM 份额文件，GitHub Actions 触发器是自包含的 .mjs，读同值的 JSON 份额
  const serverHeader = '// 由 scripts/generate-key-shares.js 自动生成，请勿手工编辑\n' +
    '// 轮换：COLLECT_TOKEN=<32位hex> npm run key:rotate:collect\n' +
    '// 仅 Agent 运行时使用（/expo-collect-orchestrator 的 x-collect-token 鉴权）；本文件只含随机份额，不含密钥明文。\n'
  writeShares(path.join(root, 'cloud-functions/_lib/collect-shares.js'), serverHeader)
  fs.writeFileSync(
    path.join(root, 'scripts/collect-shares.json'),
    JSON.stringify({ seedA, shareA, seedB, shareB }, null, 2) + '\n',
    'utf8'
  )
  console.log('✓ 份额已生成：cloud-functions/_lib/collect-shares.js、scripts/collect-shares.json')
}

// 只保存指纹（sha256），不保存密钥本身，供构建后校验使用
const metaPath = path.join(root, 'scripts/key.meta.json')
const NOTE = '仅用于校验源码与构建产物中是否残留明文密钥，不含密钥本身'
let meta = { note: NOTE }
try {
  const old = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
  if (old && old.tmdb) meta = old
  else if (old && old.fingerprint) {
    // 旧格式（只有 TMDb 一层）→ 迁移成按目标分组
    meta = { note: NOTE, tmdb: { fingerprint: old.fingerprint, length: old.length, generatedAt: old.generatedAt } }
  }
} catch {
  // 首次生成
}
meta.note = NOTE
meta[targetName] = {
  fingerprint: crypto.createHash('sha256').update(key).digest('hex'),
  length: keyBytes.length,
  charset: spec.charset,
  generatedAt: new Date().toISOString()
}
fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n', 'utf8')
console.log('✓ 指纹已保存：scripts/key.meta.json（不含明文）')
console.log('✓ 自检通过：两份份额可在运行时还原出正确的 key')
console.log(`  记得重新构建发布（${spec.rotateCmd} 轮换旧 key）。`)
