/**
 * 搜索查询改写级联 —— 离线模拟验收（不访问任何真实接口）。
 *
 * 用一套「采集站模拟器」验证算法是否达标：
 *  - 6 个严格 LIKE 站（A 类）：只返回标题字面包含 wd 的条目；
 *  - 1 个模糊宽匹配站（C 类）：按 WRatio 近似匹配 / 演职员字段命中，空匹配时吐 junk 兜底；
 *  - 1 个 wd 忽略 junk 机（zuid）：永远返回 20 条无关热播。
 * 再配联想/TMDb 预言机的固定返回，覆盖 S1–S18 场景（含垃圾数据污染）。
 *
 * 运行：node node_modules/jiti/lib/jiti-cli.mjs scripts/search-cascade-sim.ts
 */
import { weightedRatio } from 'rapidfuzz-js/fuzz'
import { groupResults } from '../src/lib/data'
import { createRanker } from '../src/lib/search-rank/ranker'
import { ensurePinyin, ensureTradConverter, toSimplified } from '../src/lib/search-rank/enhance'
import { createCascade, type CascadeAiSuggestion, type CascadeDeps, type CascadeStats, type StreamHandlers } from '../src/lib/search-cascade/cascade'
import { filterAiCandidates } from '../src/lib/search-cascade/ai'
import { buildQueryPlan, normalizeQueryWd, parseSeason } from '../src/lib/search-cascade/plan'
import { judgeBatch } from '../src/lib/search-cascade/relevance'
import {
  buildDeepProbeQueries,
  createSuggestChain,
  extractPrefixCorrection,
  extractSuggestionTitles,
  pickDeepCorrections,
  pickSuggestCandidates,
  pickTitleCandidates,
  SUGGEST_LONG_TAIL
} from '../src/lib/search-cascade/suggest'
import { parseTmdbCandidates, type TmdbSearchPayload } from '../src/lib/search-cascade/tmdb-parse'
import { createJsonpLoader } from '../src/lib/search-cascade/jsonp'
import type { Group, SearchResult } from '../src/lib/types'

/* ------------------------------------------------------------------ 断言 */

let total = 0
const failures: string[] = []

function check(name: string, condition: boolean, detail?: unknown) {
  total += 1
  if (condition) return
  const text = detail === undefined ? '' : ` → ${JSON.stringify(detail)}`
  failures.push(`${name}${text}`)
  console.log(`  ✗ ${name}${text}`)
}

function eq(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  check(name, ok, ok ? undefined : { actual, expected })
}

function section(title: string) {
  console.log(`\n== ${title} ==`)
}

/* ------------------------------------------------------------------ 模拟语料 */

interface FakeTitle {
  title: string
  year?: string
  actor?: string
  director?: string
  klass?: string
  remarks?: string
}

const CATALOG: FakeTitle[] = [
  { title: '庆余年', year: '2019', actor: '张若昀 李沁', director: '孙皓', klass: '国产 古装' },
  { title: '庆余年第二季', year: '2024', actor: '张若昀 李沁', director: '孙皓', klass: '国产 古装', remarks: '全36集' },
  { title: '庆余年第二季[预告片]', year: '2024', remarks: '预告片' },
  { title: '夏洛特烦恼', year: '2015', actor: '沈腾 马丽', klass: '喜剧' },
  { title: '头文字D', year: '2005', actor: '周杰伦', klass: '动作' },
  { title: '流浪地球', year: '2019', actor: '吴京 屈楚萧', klass: '科幻' },
  { title: '流浪地球2', year: '2023', actor: '刘德华 李雪健', klass: '科幻' },
  { title: '变形金刚5', year: '2017', klass: '科幻 动作' },
  { title: '变形金刚', year: '2007', klass: '科幻 动作' },
  { title: '千与千寻', year: '2001', klass: '动画' },
  { title: '沙丘', year: '2021', klass: '科幻' },
  { title: '沙丘2', year: '2024', klass: '科幻' },
  { title: '沙丘2 原声版', year: '2024', klass: '科幻', remarks: '原声版' },
  { title: '名侦探柯南', year: '2024', klass: '动画' },
  { title: '功夫', year: '2004', actor: '周星驰', director: '周星驰', klass: '喜剧' },
  { title: '少林足球', year: '2001', actor: '周星驰', director: '周星驰', klass: '喜剧' },
  { title: '长江七号', year: '2008', actor: '周星驰', director: '周星驰', klass: '喜剧' },
  { title: '美人鱼', year: '2016', actor: '周星驰', director: '周星驰', klass: '喜剧' },
  { title: '毒液', year: '2018', klass: '科幻' },
  { title: '毒液2', year: '2021', klass: '科幻' },
  { title: '毒舌律师', year: '2023', klass: '剧情' },
  { title: '2012', year: '2009', klass: '灾难' },
  { title: '星际穿越', year: '2014', klass: '科幻' }
]

/** zuid 式 junk：与任何片名查询都无关的热播/综艺 */
const JUNK_TITLES = [
  '奔跑吧兄弟', '极限挑战', '欢乐喜剧人', '王牌对王牌', '天天向上', '快乐大本营', '明星大侦探', '脱口秀大会',
  '中国好声音', '向往的生活', '中餐厅', '花儿与少年', '乘风破浪的姐姐', '披荆斩棘的哥哥', '这就是街舞',
  '非诚勿扰', '爱情保卫战', '爸爸去哪儿', '我是歌手', '心动的信号'
]

const STRICT_SITES = ['ffzy', 'dyttzy', 'zy360', 'mdzy', 'ikun', 'bdzy']
const FUZZY_SITE = 'bfzy'
const JUNK_SITE = 'zuid'

function makeItem(entry: FakeTitle, siteKey: string): SearchResult {
  return {
    vod_name: entry.title,
    vod_pic: '',
    vod_id: `${siteKey}:${entry.title}`,
    site_name: siteKey,
    site_key: siteKey,
    latency: 100,
    vod_year: entry.year,
    vod_actor: entry.actor,
    vod_director: entry.director,
    vod_class: entry.klass,
    vod_remarks: entry.remarks
  }
}

function junkItems(siteKey: string): SearchResult[] {
  return JUNK_TITLES.map(title => makeItem({ title }, siteKey))
}

/** C 类模糊站：演职员字段包含 wd 或标题 WRatio ≥ 75；都没命中则吐 junk 兜底 */
function fuzzyMatches(wd: string): FakeTitle[] {
  const q = wd.toLowerCase()
  const out: FakeTitle[] = []
  const push = (entry: FakeTitle) => {
    if (!out.includes(entry)) out.push(entry)
  }
  if (Array.from(q).length >= 2) {
    for (const entry of CATALOG) {
      if ((entry.actor ?? '').toLowerCase().includes(q) || (entry.director ?? '').toLowerCase().includes(q)) push(entry)
    }
  }
  for (const entry of CATALOG) {
    if (weightedRatio(q, entry.title.toLowerCase()) >= 75) push(entry)
  }
  return out
}

function simStream(requests: string[]): CascadeDeps['stream'] {
  return (wd: string, handlers: StreamHandlers) => {
    requests.push(wd)
    const lower = wd.toLowerCase()
    for (const siteKey of STRICT_SITES) {
      const items = CATALOG.filter(entry => entry.title.toLowerCase().includes(lower)).map(entry => makeItem(entry, siteKey))
      if (items.length) handlers.onBatch(items, '')
    }
    const fuzzy = fuzzyMatches(wd)
    handlers.onBatch(fuzzy.length ? fuzzy.map(entry => makeItem(entry, FUZZY_SITE)) : junkItems(FUZZY_SITE), '')
    handlers.onBatch(junkItems(JUNK_SITE), '')
    handlers.onDone?.()
  }
}

const SUGGEST_FIXTURES: Record<string, string[]> = {
  '变形金钢5': ['变形金刚5', '变形金刚5免费观看完整版', '变形金钢', '变形金刚5什么时候上映', '变形金刚5剧情介绍'],
  qyqx: ['千与千寻 百度百科', '千与千寻', '千与千寻免费观看完整版'],
  周星驰: ['周星驰电影全集', '周星驰'],
  夏洛特的烦恼: ['夏洛特烦恼']
}

const ORACLE_FIXTURES: Record<string, TmdbSearchPayload> = {
  'initial d': {
    results: [
      { media_type: 'tv', name: '头文字D Extra Stage 2 启程之绿' },
      { media_type: 'tv', name: '头文字D Final Stage' },
      { media_type: 'movie', title: '头文字D' }
    ]
  },
  周星驰: {
    results: [
      { media_type: 'person', name: '周星驰', known_for: [{ title: '功夫' }, { title: '少林足球' }, { title: '长江七号' }] },
      { media_type: 'movie', title: '美人鱼' }
    ]
  },
  '庆余年2': {
    results: [
      { media_type: 'tv', name: '庆余年 第二季' },
      { media_type: 'tv', name: '庆余年' }
    ]
  },
  '吴京 流浪地球': {
    results: [
      { media_type: 'movie', title: '流浪地球' },
      { media_type: 'person', name: '吴京', known_for: [{ title: '流浪地球' }, { title: '巨齿鲨2' }] }
    ]
  }
}
const DEEP_FIXTURES: Record<string, string[][]> = {
  形际穿越: [['星际穿越', '星际穿越在线观看']],
  心德勒的名单: [['辛德勒的名单', '辛德勒的名单红衣小女孩']]
}

/* ------------------------------------------------------------------ 虚拟时钟 */

const flush = async () => {
  for (let index = 0; index < 16; index += 1) await Promise.resolve()
}

function createClock() {
  let now = 0
  let seq = 0
  const tasks = new Map<number, { at: number; fn: () => void }>()
  const timers = {
    set(fn: () => void, ms: number) {
      seq += 1
      tasks.set(seq, { at: now + ms, fn })
      return seq
    },
    clear(handle: unknown) {
      tasks.delete(handle as number)
    }
  }
  const advance = async (ms: number) => {
    const target = now + ms
    for (;;) {
      let nextId = 0
      let nextAt = Number.POSITIVE_INFINITY
      for (const [id, task] of tasks) {
        if (task.at <= target && task.at < nextAt) {
          nextAt = task.at
          nextId = id
        }
      }
      if (!nextId) break
      const task = tasks.get(nextId)!
      tasks.delete(nextId)
      now = task.at
      task.fn()
      await flush()
    }
    now = target
    await flush()
  }
  return { timers, advance, now: () => now }
}

interface ScenarioResult {
  stats: CascadeStats | null
  hints: (string | null)[]
  requests: string[]
  groups: Group[]
  rawList: SearchResult[]
  suggestCalls: string[]
  oracleCalls: string[]
  deepCalls: string[]
  aiCalls: string[]
  doneCount: number
}

async function runScenario(
  query: string,
  options: {
    abort?: boolean
    abortAfterMs?: number
    aiSuggest?: CascadeDeps['aiSuggest']
    deepSuggest?: CascadeDeps['deepSuggest']
  } = {}
): Promise<ScenarioResult> {
  const clock = createClock()
  const requests: string[] = []
  const suggestCalls: string[] = []
  const oracleCalls: string[] = []
  const deepCalls: string[] = []
  const aiCalls: string[] = []
  const rawList: SearchResult[] = []
  const hints: (string | null)[] = []
  let stats: CascadeStats | null = null
  let doneCount = 0

  const cascade = createCascade({
    timers: clock.timers,
    now: () => clock.now(),
    stream: simStream(requests),
    suggest: async raw => {
      suggestCalls.push(raw)
      return pickSuggestCandidates(raw, SUGGEST_FIXTURES[raw] ?? [])
    },
    oracle: async raw => {
      oracleCalls.push(raw)
      return parseTmdbCandidates(raw, ORACLE_FIXTURES[raw] ?? ORACLE_FIXTURES[raw.toLowerCase()] ?? null)
    },
    deepSuggest: async (raw, signal) => {
      deepCalls.push(raw)
      if (options.deepSuggest) return options.deepSuggest(raw, signal)
      return pickDeepCorrections(raw, DEEP_FIXTURES[raw] ?? [])
    },
    aiSuggest: options.aiSuggest
      ? async (raw, plan, signal) => {
          aiCalls.push(raw)
          return options.aiSuggest!(raw, plan, signal)
        }
      : undefined
  })

  cascade.start(query, {
    onBatch: items => rawList.push(...items),
    onHint: hint => hints.push(hint),
    onDone: value => {
      stats = value
      doneCount += 1
    }
  })
  await flush()

  if (options.abort) {
    cascade.abort()
    await clock.advance(8000)
  } else if (options.abortAfterMs != null) {
    await clock.advance(options.abortAfterMs)
    await flush()
    cascade.abort()
    await clock.advance(8000)
  } else {
    await clock.advance(1000)
    await clock.advance(1500)
    await clock.advance(1500)
    await clock.advance(3000)
  }

  const groups = createRanker().rank(groupResults(rawList), query)
  return { stats, hints, requests, groups, rawList, suggestCalls, oracleCalls, deepCalls, aiCalls, doneCount }
}

function names(groups: Group[], count = 5): string[] {
  return groups.slice(0, count).map(group => group.name)
}

function hasName(groups: Group[], name: string): boolean {
  return groups.some(group => group.name === name)
}

function strictSiteCount(rawList: SearchResult[]): number {
  return new Set(rawList.filter(item => STRICT_SITES.includes(item.site_key)).map(item => item.site_key)).size
}

/* ------------------------------------------------------------------ 主流程 */

async function main() {
  await ensureTradConverter()
  await ensurePinyin()

  section('A. 查询归一化 / 季数解析 / 规划（纯函数）')
  eq('A1 主形不做数字归一（第二季保留）', normalizeQueryWd('庆余年第二季'), '庆余年第二季')
  eq('A2 繁体转简体', toSimplified('頭文字D'), '头文字D')
  eq('A3 主形繁体归一', normalizeQueryWd('頭文字D'), '头文字d')
  eq('A4 去语种噪声', normalizeQueryWd('庆余年粤语'), '庆余年')
  eq('A5 去观看噪声', normalizeQueryWd('庆余年在线观看'), '庆余年')
  eq('A6 去续作噪声', normalizeQueryWd('头文字D 续作'), '头文字d')
  eq('A7 CJK 邻接空格压缩', normalizeQueryWd('庆余年 第二季'), '庆余年第二季')
  eq('A8 拉丁词间空格保留', normalizeQueryWd('Initial D'), 'initial d')
  eq('A9 标点转空格', normalizeQueryWd('庆余年·第二季'), '庆余年第二季')

  eq('A10 季数 尾数字', parseSeason('庆余年2'), { season: 2, base: '庆余年', year: null })
  eq('A11 季数 第2季', parseSeason('庆余年第2季'), { season: 2, base: '庆余年', year: null })
  eq('A12 季数 第二季', parseSeason('庆余年第二季'), { season: 2, base: '庆余年', year: null })
  eq('A13 季数 罗马 Ⅱ', parseSeason('庆余年Ⅱ'), { season: 2, base: '庆余年', year: null })
  eq('A14 季数 中文 二', parseSeason('庆余年二'), { season: 2, base: '庆余年', year: null })
  eq('A15 年份连写不当季数', parseSeason('流浪地球2019'), { season: null, base: '', year: '2019' })
  eq('A16 纯 4 位是片名不是年份', parseSeason('2012'), { season: null, base: '', year: null })
  eq('A17 原声版后缀不清季数', parseSeason('沙丘2 原声版'), { season: 2, base: '沙丘', year: null })
  eq('A18 预告片后缀不清季数', parseSeason('庆余年 第二季[预告片]'), { season: 2, base: '庆余年', year: null })
  eq('A19 Season N 写法', parseSeason('庆余年 Season 2'), { season: 2, base: '庆余年', year: null })

  const p1 = buildQueryPlan('庆余年2')
  eq('A20 庆余年2 变体', p1.variants, [
    { wd: '庆余年第二季', kind: 'seasonZh' },
    { wd: '庆余年', kind: 'base' }
  ])
  eq('A21 夏洛特的烦恼 变体', buildQueryPlan('夏洛特的烦恼').variants, [{ wd: '夏洛特烦恼', kind: 'deParticle' }])
  eq('A22 流浪地球2019 变体', buildQueryPlan('流浪地球2019').variants, [{ wd: '流浪地球', kind: 'yearStrip' }])
  eq('A23 柯南 名侦探 词序+分词', buildQueryPlan('柯南 名侦探').variants, [
    { wd: '名侦探柯南', kind: 'wordOrder' },
    { wd: '名侦探', kind: 'token' }
  ])
  eq('A24 吴京 流浪地球 实体拆分', buildQueryPlan('吴京 流浪地球').variants, [
    { wd: '流浪地球吴京', kind: 'wordOrder' },
    { wd: '流浪地球', kind: 'token' }
  ])
  eq('A25 繁体 頭文字D 无变体', buildQueryPlan('頭文字D').variants, [])
  eq('A26 单字 无变体', buildQueryPlan('毒').variants, [])
  eq('A27 2012 无变体且非年份', [buildQueryPlan('2012').variants, buildQueryPlan('2012').year], [[], null])
  eq('A28 庆余年 第二季 只有兜底 base', buildQueryPlan('庆余年 第二季').variants, [{ wd: '庆余年', kind: 'base' }])
  eq('A29 qyqx 拉丁标记', [buildQueryPlan('qyqx').latin, buildQueryPlan('qyqx').variants], [true, []])
  eq('A30 噪声标记', buildQueryPlan('庆余年粤语').hints.noise, true)

  section('B. 联想候选闸门 / TMDb 解析（复用 rapidfuzz + pinyin-pro）')
  eq('B1 变形金钢5 → 变形金刚5', pickTitleCandidates('变形金钢5', SUGGEST_FIXTURES['变形金钢5']), ['变形金刚5'])
  eq('B2 qyqx → 千与千寻', pickTitleCandidates('qyqx', SUGGEST_FIXTURES.qyqx), ['千与千寻'])
  eq('B3 庆余年2 放行同季候选', pickTitleCandidates('庆余年2', ['庆余年第二季']), ['庆余年第二季'])
  eq('B4 庆余年2 拒绝缺数字候选', pickTitleCandidates('庆余年2', ['庆余年']), [])
  eq('B5 长尾词直接拒绝', pickTitleCandidates('庆余年', ['庆余年免费观看', '庆余年剧情介绍', '庆余年在线观看']), [])
  eq('B6 无关候选拒绝', pickTitleCandidates('周星驰', SUGGEST_FIXTURES.周星驰), [])
  eq('B7 长度/单字闸门', pickTitleCandidates('三', ['三体']), [])
  eq('B7b 长度闸门', pickTitleCandidates('三体', ['三', '三休', '三体'.repeat(6)]), ['三休'])
  eq('B7c 拒绝追加续集数字', pickTitleCandidates('庆余年', ['庆余年2', '庆余年1']), [])
  eq('B7d 拒绝中文续集数字', pickTitleCandidates('流浪地球', ['流浪地球二', '流浪地球3']), [])
  {
    const longTail = pickSuggestCandidates('变形金钢5', ['变形金刚5', '变形金刚5:最后的骑士', '变形金刚5免费观看完整版'])
    eq('B7e 真实长尾联想抽强矫正', longTail.strong, ['变形金刚5'])
    eq('B7f 正常查询长尾无强矫正', pickSuggestCandidates('庆余年', ['庆余年第一季在线观看', '庆余年 原著小说', '庆余年演员表']).strong, [])
    eq('B7g 带“的”原词不被长尾误矫正', pickSuggestCandidates('夏洛特的烦恼', ['夏洛特的烦恼电影完整版', '夏洛特的烦恼演员表']).strong, [])
    eq('B7h 拼音缩写强矫正', pickSuggestCandidates('qyqx', ['千与千寻', '千与千寻电影完整版']).strong, ['千与千寻'])
    check('B7i 前缀跨度拒绝残词', extractPrefixCorrection('庆余年', '庆余年第一季在线观看') === null)
  }
  {
    const probes = buildDeepProbeQueries('心德勒的名单')
    check('B8 二跳探测词含全拼/在线观看/电影', probes.includes('xindeledemingdan') && probes.includes('心德勒的名单 在线观看') && probes.includes('心德勒的名单 电影'), probes)
    eq('B8b 二跳深抽（拼音探测救回）', pickDeepCorrections('心德勒的名单', [['辛德勒的名单', '辛德勒的名单红衣小女孩']]), ['辛德勒的名单'])
    check('B8c 分段深抽覆盖中段正确词', pickDeepCorrections('低俗说', [['低俗说唱歌词', '低俗喜剧的电影', '低俗小说电影讲解视频']]).includes('低俗小说'))
    eq('B8d 纯拉丁/单字不二跳', [buildDeepProbeQueries('qyqx'), buildDeepProbeQueries('毒')], [[], []])
  }

  const tmdbInitD = parseTmdbCandidates('Initial D', ORACLE_FIXTURES['initial d'])
  eq('B8 Initial D → 最短基础形 头文字d', tmdbInitD[0], '头文字d')
  const tmdbChow = parseTmdbCandidates('周星驰', ORACLE_FIXTURES['周星驰'])
  check('B9 周星驰人物 known_for 命中', tmdbChow.includes('功夫'), tmdbChow)
  const tmdbFf = parseTmdbCandidates('Fast & Furious', {
    results: [
      { media_type: 'movie', title: '速度与激情4' },
      { media_type: 'movie', title: '速度与激情' }
    ]
  })
  eq('B10 Fast & Furious 去续集数字取基础形', tmdbFf[0], '速度与激情')
  eq('B11 TMDb 不纠错（空结果）', parseTmdbCandidates('变形金钢5', { results: [] }), [])

  const junkBatch = junkItems(JUNK_SITE)
  check('B12 CJK 流整批 junk 丢弃', judgeBatch(junkBatch, '庆余年').drop === true)
  check('B13 拉丁流不丢批', judgeBatch(junkBatch, 'qyqx').drop === false)

  const jsonpGuard = await createJsonpLoader()
    .load('https://example.invalid/suggest?q=x', { callbackParam: 'cb' })
    .then(() => false, error => /unavailable/.test(String(error)))
  check('B14 JSONP 无 DOM 环境安全拒绝', jsonpGuard)

  section('B2. 联想多源池 / 长尾词修复 / AI 候选相似度门')
  check('B15 长尾黑名单不误杀「低俗小说」', SUGGEST_LONG_TAIL.test('低俗小说') === false)
  eq('B15b 低俗说 → 低俗小说 候选放行', pickTitleCandidates('低俗说', ['低俗小说']), ['低俗小说'])
  {
    const pool = extractSuggestionTitles(['飞屋环游记电影免费观看', '克什米尔档案豆瓣', '低俗小说', '天堂电影院'])
    check('B15c 联想池清洗保留片名并剥长尾',
      pool.includes('飞屋环游记') && pool.includes('克什米尔档案') && pool.includes('低俗小说') && pool.includes('天堂电影院'), pool)
    check('B15d 必应候选可被二跳深抽（爱博士→奇爱博士）',
      pickDeepCorrections('爱博士', [['爱博士官网', '奇爱博士', '畸爱博士']]).includes('奇爱博士'))
  }
  {
    // 多源联想链：百度只给噪声，必应给正解；快路径不改，二跳/候选池能吃到并集
    const fakeLoader = {
      load: async <T,>(url: string): Promise<T> => {
        if (url.includes('bing.com')) {
          return { AS: { Results: [{ Suggests: [{ Txt: '奇爱博士' }] }] } } as T
        }
        if (url.includes('360.cn')) return { result: [] } as T
        return { g: [{ q: '爱博士官网' }] } as T
      }
    }
    const chain = createSuggestChain({ loader: fakeLoader, timeoutMs: 200 })
    const pool = await chain.pool('爱博士')
    check('B15e 多源候选池合并百度+必应', pool.includes('爱博士官网') && pool.includes('奇爱博士'), pool)
    const deep = await chain.deepSuggest('爱博士')
    check('B15f 不调用 AI 也能从多源池深抽正解', deep.includes('奇爱博士'), deep)
    chain.clear()
  }
  {
    const plan = (q: string) => buildQueryPlan(q)
    eq('B16 AI 远距错名被相似度门拒绝', filterAiCandidates('鼓惑兄弟', plan('鼓惑兄弟'), ['好家伙']), [])
    eq('B16b AI 同音近音候选放行', filterAiCandidates('鼓惑兄弟', plan('鼓惑兄弟'), ['蛊惑兄弟']), ['蛊惑兄弟'])
    eq('B16c AI 漏字候选放行', filterAiCandidates('飞屋环游', plan('飞屋环游'), ['飞屋环游记']), ['飞屋环游记'])
    eq('B16d AI 真实但错名（第四公民）被拒', filterAiCandidates('地求公民', plan('地求公民'), ['第四公民']), [])
    eq('B16e AI 与原词相同被丢弃', filterAiCandidates('低俗小说', plan('低俗小说'), ['低俗小说']), [])
    eq('B16f AI 长尾词候选被拒', filterAiCandidates('变形金钢5', plan('变形金钢5'), ['变形金刚5在线观看']), [])
    eq('B16g 自然语言查询允许实体候选', filterAiCandidates('我想看周星驰演的喜剧电影', plan('我想看周星驰演的喜剧电影'), ['周星驰'], 'natural'), ['周星驰'])
    eq('B16h AI 最多返回 2 个候选', filterAiCandidates('鼓惑兄弟', plan('鼓惑兄弟'), ['蛊惑兄弟', '鼓惑兄', '鼓惑'], 'title'), ['蛊惑兄弟', '鼓惑兄'])
    eq('B16i 截断残词（长度差>1）被拒', filterAiCandidates('鼓惑兄弟', plan('鼓惑兄弟'), ['鼓惑'], 'title'), [])
  }

  section('C. 端到端级联模拟（采集站模拟器 + 垃圾数据）')

  {
    const r = await runScenario('庆余年2')
    eq('S1 规划变体', r.stats?.variants, ['庆余年第二季', '庆余年'])
    check('S1 发出续集中文化变体', r.requests.includes('庆余年第二季'), r.requests)
    check('S1 A 类严格站命中 ≥4 站', strictSiteCount(r.rawList) >= 4, strictSiteCount(r.rawList))
    eq('S1 置顶《庆余年第二季》', r.groups[0]?.name, '庆余年第二季')
    check('S1 正片在预告片之前', names(r.groups, 3).indexOf('庆余年第二季') < names(r.groups, 3).indexOf('庆余年第二季[预告片]'), names(r.groups, 4))
    check('S1 junk 不进结果', !r.groups.some(g => JUNK_TITLES.includes(g.name)))
    eq('S1 收口一次', r.doneCount, 1)
    check('S1 流数 ≤3', (r.stats?.streams ?? 99) <= 3, r.stats?.streams)
  }
  {
    const r = await runScenario('沙丘2')
    eq('S8 只发主流（零回归）', r.requests, ['沙丘2'])
    eq('S8 零额外流', r.stats?.streams, 1)
    check('S8 饱和', r.stats?.saturated === true)
    eq('S8 只预取联想、不调 TMDb', [r.suggestCalls.length, r.oracleCalls.length], [1, 0])
    eq('S8 置顶《沙丘2》', r.groups[0]?.name, '沙丘2')
  }
  {
    const r = await runScenario('庆余年')
    eq('S15 基线只发主流', r.requests, ['庆余年'])
    eq('S15 置顶《庆余年》', r.groups[0]?.name, '庆余年')
  }
  {
    const r = await runScenario('夏洛特的烦恼')
    check('S2 发出的脱落变体', r.requests.includes('夏洛特烦恼'), r.requests)
    eq('S2 置顶《夏洛特烦恼》', r.groups[0]?.name, '夏洛特烦恼')
    check('S2 候选被已发流去重（不再发同一 wd）', r.requests.filter(wd => wd === '夏洛特烦恼').length === 1, r.requests)
    check('S2 无多余候选流', r.requests.length === 2, r.requests)
  }
  {
    const r = await runScenario('慶餘年')
    eq('S5 繁体主形 t2s 直发', r.requests, ['庆余年'])
    eq('S5 置顶《庆余年》', r.groups[0]?.name, '庆余年')
  }
  {
    const r = await runScenario('庆余年 第二季')
    eq('S13 带空格紧凑直发', r.requests, ['庆余年第二季'])
    eq('S13 置顶《庆余年第二季》', r.groups[0]?.name, '庆余年第二季')
  }
  {
    const r = await runScenario('庆余年粤语')
    eq('S14 去噪后直发', r.requests, ['庆余年'])
  }
  {
    const r = await runScenario('头文字D 续作')
    eq('S14 去“续作”直发', r.requests, ['头文字d'])
    eq('S14 置顶《头文字D》', r.groups[0]?.name, '头文字D')
  }
  {
    const r = await runScenario('流浪地球2019')
    check('S6 去年份变体发出', r.requests.includes('流浪地球'), r.requests)
    eq('S6 置顶《流浪地球》(2019)', r.groups[0]?.name, '流浪地球')
  }
  {
    const r = await runScenario('Initial D')
    eq('S3 TMDb 规范形发出', r.requests, ['initial d', '头文字d'])
    eq('S3 置顶《头文字D》', r.groups[0]?.name, '头文字D')
    check('S3 hint 提示', (r.hints[r.hints.length - 1] ?? '').includes('头文字d'), r.hints)
  }
  {
    const r = await runScenario('变形金钢5')
    check('S4 候选流发出变形金刚5', r.requests.includes('变形金刚5'), r.requests)
    eq('S4 置顶《变形金刚5》', r.groups[0]?.name, '变形金刚5')
    check('S4 hint 提示变形金刚5', r.hints.some(h => (h ?? '').includes('变形金刚5')), r.hints)
    check('S4 junk 整批丢弃计数 > 0', (r.stats?.junkDropped ?? 0) > 0, r.stats?.junkDropped)
    check('S4 junk 不进结果', !r.groups.some(g => JUNK_TITLES.includes(g.name)))
    check('S4 流数 ≤5', (r.stats?.streams ?? 99) <= 5, r.stats?.streams)
  }
  {
    const r = await runScenario('qyqx')
    eq('S10 拼音候选流', r.requests, ['qyqx', '千与千寻'])
    eq('S10 置顶《千与千寻》', r.groups[0]?.name, '千与千寻')
    check('S10 hint 提示', r.hints.some(h => (h ?? '').includes('千与千寻')), r.hints)
  }
  {
    const r = await runScenario('周星驰')
    check('S7 人物 known_for 候选发出', r.requests.includes('功夫'), r.requests)
    check('S7 结果含 功夫/少林足球/美人鱼', ['功夫', '少林足球', '美人鱼'].every(name => hasName(r.groups, name)), names(r.groups, 8))
    check('S7 junk 整批丢弃', (r.stats?.junkDropped ?? 0) >= 20, r.stats?.junkDropped)
    check('S7 junk 不进结果', !r.groups.some(g => JUNK_TITLES.includes(g.name)))
  }
  {
    const r = await runScenario('吴京 流浪地球')
    check('S9 分词流发出 流浪地球', r.requests.includes('流浪地球'), r.requests)
    eq('S9 置顶《流浪地球》（演员通道提序）', r.groups[0]?.name, '流浪地球')
    check('S9 饱和后不触发 TMDb（联想仅 t=0 预取 1 次）', r.oracleCalls.length === 0 && r.suggestCalls.length === 1, [r.suggestCalls.length, r.oracleCalls.length])
  }
  {
    const r = await runScenario('柯南 名侦探')
    check('S11 词序变体发出', r.requests.includes('名侦探柯南'), r.requests)
    eq('S11 置顶《名侦探柯南》', r.groups[0]?.name, '名侦探柯南')
  }
  {
    const r = await runScenario('2012')
    eq('S16 纯 4 位只发主流', r.requests, ['2012'])
    eq('S16 不当年份', r.stats?.fired, ['2012'])
    eq('S16 置顶《2012》', r.groups[0]?.name, '2012')
  }
  {
    const r = await runScenario('毒')
    eq('S12 单字不级联', r.requests, ['毒'])
    check('S12 junk 清零', !r.groups.some(g => JUNK_TITLES.includes(g.name)), names(r.groups, 6))
    check('S12 真片保留', hasName(r.groups, '毒液') && hasName(r.groups, '毒舌律师'), names(r.groups, 6))
  }
  {
    const r = await runScenario('沙丘2 原声版')
    eq('S18 去噪后只发主流', r.requests, ['沙丘2'])
    eq('S18 置顶《沙丘2》', r.groups[0]?.name, '沙丘2')
  }
  {
    const r = await runScenario('不存在的电影名')
    eq('G1 无结果查询收口一次', r.doneCount, 1)
    eq('G1 junk 全丢后无结果', r.groups.length, 0)
    check('G1 junk 丢弃计数覆盖多流', (r.stats?.junkDropped ?? 0) >= 40, r.stats?.junkDropped)
  }
  {
    const r = await runScenario('zzzzzz')
    eq('G2 纯垃圾拉丁查询收口一次', r.doneCount, 1)
    check('G2 不崩溃且有 hint 记录位', Array.isArray(r.hints))
  }
  {
    const r = await runScenario('形际穿越')
    check('D1 门控后发起二跳并发出候选', r.requests.includes('星际穿越'), r.requests)
    eq('D1 置顶《星际穿越》', r.groups[0]?.name, '星际穿越')
    eq('D1 二跳只发起一次', r.deepCalls.length, 1)
    check('D1 hint 含二跳候选', r.hints.some(h => (h ?? '').includes('星际穿越')), r.hints)
  }
  {
    const r = await runScenario('变形金钢5')
    eq('D2 首轮已有强候选不发起二跳', r.deepCalls.length, 0)
  }
  {
    const r = await runScenario('沙丘2')
    eq('D3 主流饱和不发起二跳', r.deepCalls.length, 0)
  }
  {
    const r = await runScenario('庆余年2', { abort: true })
    eq('G3 abort 后不再追加任何流', r.requests, ['庆余年2'])
    eq('G3 abort 后不回调 onDone', r.doneCount, 0)
  }

  section('D. AI 弱路径侧车编排（虚拟时钟，不访问网络）')
  {
    let calls = 0
    const r = await runScenario('沙丘2', {
      aiSuggest: async () => {
        calls += 1
        return { titles: ['星际穿越'] }
      }
    })
    eq('AI1 健康查询零 AI 调用零回归', [calls, r.aiCalls.length, r.stats?.aiCalled, r.requests, r.stats?.streams], [0, 0, false, ['沙丘2'], 1])
  }
  {
    let calls = 0
    const r = await runScenario('变形金钢5', {
      aiSuggest: async () => {
        calls += 1
        return { titles: ['星际穿越'] }
      }
    })
    eq('AI2 强矫正快路径不调用 AI', [calls, r.stats?.aiCalled], [0, false])
    check('AI2 变形金刚5 仍由强矫正命中', r.requests.includes('变形金刚5'), r.requests)
  }
  {
    const r = await runScenario('星际穿月', {
      aiSuggest: async () => ({ titles: ['星际穿越'] })
    })
    check('AI3 弱查询在 Wave1 门控后调用 AI', r.stats?.aiCalled === true && r.aiCalls.length === 1, [r.stats?.aiCalled, r.aiCalls])
    check('AI3 AI 候选发出流', r.requests.includes('星际穿越'), r.requests)
    eq('AI3 AI 候选与预算统计', [r.stats?.aiTitles, r.stats?.aiFired], [['星际穿越'], ['星际穿越']])
    check('AI3 hint 显示 AI 同时搜索', r.hints.some(h => (h ?? '').includes('AI 同时搜索：星际穿越')), r.hints)
    check('AI3 结果包含星际穿越', r.groups.some(g => g.name === '星际穿越'), names(r.groups, 6))
    eq('AI3 收口一次', r.doneCount, 1)
  }
  {
    let captured: AbortSignal | undefined
    const r = await runScenario('形际穿越', {
      aiSuggest: (_raw, _plan, signal) => {
        captured = signal
        return new Promise<CascadeAiSuggestion>(() => {})
      }
    })
    check('AI4 二跳救回饱和后 AI 请求被中止', captured?.aborted === true)
    eq('AI4 AI 候选未发出且收口一次', [r.stats?.aiFired, r.doneCount], [[], 1])
    check('AI4 二跳候选仍命中', r.requests.includes('星际穿越') && r.groups.some(g => g.name === '星际穿越'), r.requests)
    check('AI4 结束后 hint 不含 AI 纠错中', !(r.hints[r.hints.length - 1] ?? '').includes('AI 纠错中'), r.hints)
  }
  {
    let captured: AbortSignal | undefined
    const r = await runScenario('星际穿月', {
      aiSuggest: (_raw, _plan, signal) => {
        captured = signal
        return new Promise<CascadeAiSuggestion>(() => {})
      }
    })
    check('AI5 AI 硬超时被中止', captured?.aborted === true)
    eq('AI5 超时后正常收口', [r.doneCount, r.stats?.aiCalled, r.stats?.aiFired], [1, true, []])
    check('AI5 超时后 hint 清掉 AI 纠错中', !(r.hints[r.hints.length - 1] ?? '').includes('AI 纠错中'), r.hints)
  }
  {
    const r = await runScenario('星际穿月', {
      deepSuggest: async () => ['错误候选甲', '错误候选乙'],
      aiSuggest: async () => ({ titles: ['星际穿越'] })
    })
    check('AI6 二跳用满原候选预算后 AI 仍可发流', r.requests.includes('星际穿越'), r.requests)
    check('AI6 二跳候选也正常发出', r.requests.includes('错误候选甲') && r.requests.includes('错误候选乙'), r.requests)
    eq('AI6 AI 独立预算统计', r.stats?.aiFired, ['星际穿越'])
  }
  {
    let captured: AbortSignal | undefined
    const r = await runScenario('星际穿月', {
      abortAfterMs: 1200,
      aiSuggest: (_raw, _plan, signal) => {
        captured = signal
        return new Promise<CascadeAiSuggestion>(() => {})
      }
    })
    check('AI7 切词/abort 中止 AI 请求', captured?.aborted === true)
    eq('AI7 abort 后不回调 onDone', r.doneCount, 0)
  }
  {
    const r = await runScenario('星际穿月', {
      aiSuggest: async () => ({ titles: ['星际穿越', '星际穿越'] })
    })
    eq('AI8 AI 候选去重后只发一条', r.stats?.aiFired, ['星际穿越'])
  }

  console.log(`\n共 ${total} 项断言，失败 ${failures.length} 项`)
  if (failures.length) {
    console.log('失败清单：')
    for (const failure of failures) console.log(`  - ${failure}`)
    process.exit(1)
  }
  console.log('✓ 离线模拟验收全部通过')
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
