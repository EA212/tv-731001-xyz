#!/usr/bin/env node
/**
 * 缓存层审计：绕过缓存层的写法一律让构建失败。
 *
 * 为什么需要它：ESLint 只能拦住「语法层面看得出来的写法」，
 * 真正危险的是「换个写法就绕过去」——重新手写一个 Map 缓存、把 TTL 写回业务文件、
 * 又用 sessionStorage 存一份数据。审计按规则扫源码，白名单外命中即 exit 1，
 * 并挂在 postbuild，漏跑也会失败。
 *
 * 用法：node scripts/cache-audit.mjs   （npm run cache:audit / npm run build）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const srcRoot = path.join(root, 'src')

/** 规则：pattern 命中且不在 allow 内即违规。allow 里写的是「为什么可以例外」。 */
const RULES = [
  {
    id: 'fetch',
    dirs: ['src'],
    pattern: /\bfetch\s*\(|XMLHttpRequest|axios\s*\./,
    allow: ['lib/cache/http.ts'],
    message: '网络请求必须走 src/lib/cache/http.ts（全站唯一出口）'
  },
  {
    id: 'legacy-cache',
    dirs: ['src'],
    pattern: /createCachedResource\s*\(/,
    allow: [],
    message: 'createCachedResource 已删除：资源必须在 src/lib/cache/registry.ts 登记'
  },
  {
    id: 'ttl-literal',
    dirs: ['src'],
    pattern: /\b\d[\d_]*\s*\*\s*(?:60_?000|1_?000|3_?600_?000|86_?400_?000)\b/,
    // search-history 的 7 天是「用户数据保留期」，不是缓存 TTL：它必须留在本地，不走缓存层。
    // click-log 的 10 分钟是「同一目标点击去重窗口」，与 /api/records 对 clicks 的节流同口径，也不是缓存 TTL。
    allow: ['lib/cache/policy.ts', 'lib/cache/http.ts', 'lib/cache/store/', 'lib/search-history.ts', 'lib/click-log.ts'],
    message: 'TTL 只能选档位；时长常量只允许出现在 policy.ts / http.ts / store/'
  },
  {
    id: 'module-map',
    dirs: ['src/lib'],
    pattern: /^(?:export\s+)?(?:const|let)\s+\w+\s*(?::[^=]+)?=\s*new Map\(/m,
    // api.ts 的 Map 只做「同一个脚本只插入一次」的去重；
    // poster.ts 的 Map 是服务端直出数据的查表（无 TTL、无上游），不是缓存。
    allow: ['lib/cache/', 'lib/api.ts', 'lib/poster.ts'],
    message: '模块级 Map 只能出现在缓存内核；业务侧自建缓存一律改走注册表'
  },
  {
    id: 'session-storage',
    dirs: ['src/lib', 'src/components', 'src/app'],
    pattern: /sessionStorage\s*\.\s*(?:getItem|setItem)/,
    allow: ['lib/reset.ts'],
    message: 'sessionStorage 不再承载数据缓存，统一走缓存层'
  },
  {
    id: 'local-storage',
    dirs: ['src/lib', 'src/components', 'src/features'],
    pattern: /localStorage\s*\.\s*(?:getItem|setItem)/,
    allow: ['lib/storage/local-store.ts', 'lib/cache/store/local.ts', 'lib/reset.ts'],
    message: 'localStorage 只允许状态容器与缓存兜底层使用'
  }
]

const TEXT_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs'])

function walk(dir, files = []) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return files
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, files)
    else if (TEXT_EXT.has(path.extname(entry.name))) files.push(full)
  }
  return files
}

/** 只留代码行：整行注释里的关键字不该触发审计。 */
function codeOnly(text) {
  return text
    .split('\n')
    .map(line => (/^\s*(?:\/\/|\*|\/\*)/.test(line) ? '' : line))
    .join('\n')
}

const isAllowed = (relative, allow) =>
  allow.some(entry => (entry.endsWith('/') ? relative.startsWith(entry) : relative === entry))

const violations = []
let scanned = 0

for (const rule of RULES) {
  for (const dir of rule.dirs) {
    for (const file of walk(path.join(root, dir))) {
      const relative = path.relative(srcRoot, file).split(path.sep).join('/')
      if (isAllowed(relative, rule.allow)) continue
      scanned += 1
      const lines = codeOnly(fs.readFileSync(file, 'utf8')).split('\n')
      lines.forEach((line, index) => {
        if (!rule.pattern.test(line)) return
        violations.push({ rule: rule.id, file: relative, line: index + 1, message: rule.message })
      })
    }
  }
}

if (violations.length > 0) {
  console.error(`✗ 缓存层审计未通过（${violations.length} 处）：`)
  for (const hit of violations) {
    console.error(`   [${hit.rule}] src/${hit.file}:${hit.line}  ${hit.message}`)
  }
  console.error('  修法见 cache-layer-spec.md §12 与附录 A；确需例外请在脚本 allow 里写明理由。')
  process.exit(1)
}

console.log(`✓ 缓存层审计通过（${scanned} 个文件）`)
