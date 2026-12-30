/**
 * 归一化增强器：繁→简（opencc-js）与拼音（pinyin-pro）都是重资源，
 * 首次搜索时按需动态加载（不进首屏包），失败静默退回基础归一化；
 * 就绪后 bump 版本号，上层据此重算分组键与排序。
 */

type TextConverter = (text: string) => string

export interface PinyinPair {
  /** 全拼：去空格、去声调、只留字母数字 */
  full: string
  /** 每字/每词首字母（中文按音节首字母，英文按词首字母） */
  initials: string
}

let converter: TextConverter | null = null
let converterTask: Promise<void> | null = null
let pinyinBuilder: ((text: string) => PinyinPair) | null = null
let pinyinMatcher: ((text: string, latin: string) => boolean) | null = null
let pinyinTask: Promise<void> | null = null
let version = 0

export function normalizationVersion(): number {
  return version
}

/** 繁→简（台湾正体/通用繁体 → 大陆简体）。未加载时原样返回。 */
export function toSimplified(text: string): string {
  return converter ? converter(text) : text
}

export function ensureTradConverter(): Promise<void> {
  if (converter) return Promise.resolve()
  if (!converterTask) {
    converterTask = import('opencc-js/t2cn')
      .then(mod => {
        const convert = mod.Converter({ from: 'tw', to: 'cn' })
        converter = text => convert(text)
        version += 1
      })
      .catch(() => { /* 增强不可用：保持基础归一化 */ })
  }
  return converterTask
}

export function pinyinOf(text: string): PinyinPair | null {
  return pinyinBuilder ? pinyinBuilder(text) : null
}

/**
 * 拼音整串匹配闸门（pinyin-pro.match）：候选中文片名能否被拉丁查询（全拼/首字母/混拼）匹配。
 * 未加载时返回 null（调用方按白名单降级放行），加载后返回布尔。
 */
export function pinyinMatch(text: string, latin: string): boolean | null {
  return pinyinMatcher ? pinyinMatcher(text, latin) : null
}

export function ensurePinyin(): Promise<void> {
  if (pinyinBuilder) return Promise.resolve()
  if (!pinyinTask) {
    pinyinTask = import('pinyin-pro')
      .then(({ pinyin, match }) => {
        pinyinMatcher = (text, latin) => {
          const hit = match(text, latin)
          // 要求整串覆盖：match 本身是子串匹配（"千与千寻百度百科" 也能命中 qyqx），长度不等即视为挂了尾巴
          return Array.isArray(hit) && hit.length === Array.from(text).length
        }
        pinyinBuilder = text => {
          const raw = pinyin(text, { toneType: 'none', type: 'array', nonZh: 'consecutive' })
          const parts = Array.isArray(raw) ? raw : [String(raw)]
          const words = parts
            .flatMap(part => String(part).trim().toLowerCase().split(/\s+/))
            .filter(Boolean)
          const full = words.join('').replace(/[^a-z0-9]/g, '')
          const initials = words.map(word => word.replace(/[^a-z0-9]/g, '')[0] ?? '').join('')
          return { full, initials }
        }
        version += 1
      })
      .catch(() => { /* 拼音通道不可用：跳过 */ })
  }
  return pinyinTask
}

/** 查询进入时调用：繁简转换必加载；查询含拉丁字母（拼音/首字母输入）时再按需加载拼音库。 */
export async function ensureEnhancers(query: string): Promise<void> {
  const tasks: Promise<void>[] = [ensureTradConverter()]
  if (/[a-z]/i.test(query)) tasks.push(ensurePinyin())
  await Promise.all(tasks)
}
