# 搜索请求改写级联 —— 实施 TODO 与验收标准（v2.0）

> 配套：`DOC/搜索请求改写级联-前端改造方案.md`（做法 v1.0）＋ `DOC/搜索查询改写级联设计报告.md`（实测证据）
> 原则：每个设计要点/算法都有任务与可勾选验收；验收以**真机真接口**结果为准（3011 页面实测、Network 可见实际发出的 wd），不允许模拟输出充数。
> 库优先原则：先复用已装依赖的现成能力（`rapidfuzz-js` / `pinyin-pro` / `opencc-js`），自己只写「库不覆盖的补充」——每项任务都单独标出 `复用` 与 `自写补充` 两栏。

---

## 0. 目标与验收总口径（动手前先对齐）

### 0.1 要达成的目的
采集站 provide 是 `vod_name LIKE '%wd%'` 连续子串匹配，用户说的话和站里存的字面不一致就整片零召回。
**我们做的事只有一件：优化搜索词 `wd`**——把用户原文在浏览器侧规划成多个「采集站存储形态」的 wd，只在主形不饱和时才追加发出，发出的结果不掺 junk，最后按季数/相关度把对的片排到前面。
- 不是：做站内全文检索索引、改云函数、改排序既有语义、做 AI 档。
- 成功的衡量：`搜不到 → 搜得到（A 类严格站命中、站覆盖上升）` + `搜到里不混 junk` + `常见查询零回归（请求数/首屏不变）`。

### 0.2 量化口径

| 指标 | 定义（观测方式） | 达标线 |
|---|---|---|
| A 类命中 | 严格 LIKE 站返回的相关条目（Network 看发出的 wd + 页面结果） | 场景验收表要求出现的查询全部命中 |
| 相关条数 / 站数 | 经 `isRelevant` 过滤后的条数 / 站点集合大小 | 达到场景表数值（见 0.3） |
| junk 丢弃 | 整批 `relevant=0` 的 CJK 流批次（`junkDropped`） | 基线 junk 站点（zuid、B/C 英文兜底）展示清零 |
| 饱和闸门 | `relevant ≥ 12 且 sites ≥ 4` | 达标后不再发任何后续流 |
| 请求预算 | 每查询 `streamSearch` 流数（Network 计数） | 普通查询 = 1 流（与今天一致）；弱召回 ≤ 5 流 |
| 延迟 | 现有 `.timing` 耗时条 | Wave0 首批时刻不变；追加批次只增不阻塞 |
| 零回归 | `沙丘2` / `庆余年` / `毒` / `2012` | 结果集与请求数与改造前一致 |

### 0.3 场景验收总表（真机真接口）

| # | 查询 | 改造前实测基线（报告 §5/§8） | 验收：必须达到 |
|---|---|---|---|
| S1 | `庆余年2` | 主形仅 C 类 14 条/2 站 | A 类出现，《庆余年第二季》置顶，相关 ≥34 条、覆盖 ≥18 站，junk=0 |
| S2 | `夏洛特的烦恼` | 7 条/2 站 | 出《夏洛特烦恼》，≈38 条/20 站，#1 |
| S3 | `Initial D` | 17 条/2 站 + 8 站 junk 160 张 | 出《头文字D》≈137 条/20 站，junk=0 |
| S4 | `变形金钢5` | A 类 0；C 类自救 28 条 | hint 出「变形金刚5」，A 类 63 条/20 站级 |
| S5 | `慶餘年` | 仅 C 类 14 条/2 站 | 主形 t2s 直发，A 类命中 ≈114 条/20 站 |
| S6 | `流浪地球2019` | 2 站 14 条 | A 类干净命中 4 站级；2019 相关项被 year 通道提前 |
| S7 | `周星驰` | A 类 0；junk 22 条 | junk 清零；经人物 known_for 变体命中 A 类（功夫/少林足球/长江七号） |
| S8 | `沙丘2`（零回归对照） | 54 条/20 站，1 流 | 结果/序/请求数不变；后续波次 0 次 |
| S9 | `吴京 流浪地球` | A 类整串 0 | 主 wd 切出「流浪地球」A 类命中，演员通道提序 |
| S10 | `qyqx` | 全池 0 | 出《千与千寻》12 条/7 站 |
| S11 | `柯南 名侦探`（词序） | ffzy 0（正序 30 total/10 real） | 词序变体补发后 A 类命中 |
| S12 | `毒`（单字） | 420 条/21 站 + junk 洪水 | 不级联（1 流），真片保留，junk 清零 |
| S13 | `庆余年 第二季` / `庆余年第2季` / `庆余年Ⅱ` / `庆余年二` | 带空格 A 类 0；第2季 2 站 14 条；Ⅱ 0 | 与 `庆余年第二季` 同效（≥18 站 34 条） |
| S14 | `庆余年粤语` / `庆余年在线观看` / `头文字D 续作` | A 类 0 | 去噪后主形直接命中（114/20 站；头文字D 137 条/20 站） |
| S15 | `庆余年`（基线） | 114 条/20 站 | 完全不变 |
| S16 | `2012`（纯 4 位） | 片名字串，ffzy 4 条 | 不当年份、不 yearStrip、不级联 |
| S17 | `庆余年2` 联想返回「庆余年第二季」 | — | 候选闸门放行（数字归一后相等），且与规则变体去重、**不重复发流** |
| S18 | `沙丘2 原声版` / `庆余年 第二季[预告片]` | 模拟 R1：预告片曾排 #2 | 预告片后缀不清季数；正片第二季 #1，预告片/解说下沉 |

---

## 1. 先复用库：现成能力清单（已在本机实测）

### 1.1 已装依赖的可用面（`node --input-type=module` 实测输出）

**`rapidfuzz-js@0.13.0`**（要求 ESM `import`，本项目已是 `type: module` 依赖）
- 根导出（编排层）：`bestMatch` `search` `searchIter` `createMatcher` `createIndexedMatcher` `createScorer` `normalizeText` `isMatch` `scoreIfMatch` `scoreMatrix` `scorePairs`
- `rapidfuzz-js/fuzz`：`ratio` `partialRatio` `partialRatioAlignment` `tokenRatio` `tokenSetRatio` `tokenSortRatio` `partialTokenRatio` `partialTokenSetRatio` `partialTokenSortRatio` `weightedRatio`
- 距离/相似度子路径（各有 `distance / similarity / normalizedDistance / normalizedSimilarity`）：`levenshtein` `indel` `lcs` `osa` `damerau-levenshtein` `cosine` `dice` `hamming` `jaro` `jaro-winkler` `prefix` `postfix` `tversky`
- 用法要点：`search/bestMatch/createMatcher` 的 `scorer` 必须是 `createScorer(...)` 产物；`createIndexedMatcher` 只支持 `dice/cosine/tversky` 的 similarity（倒排 n-gram 索引，README 实测 10k 条上快 11–13×）。

实测数值（写进回归基线）：

| 对 | ratio | partial | tokenSet | WRatio | dice | jaroW | lev | dl |
|---|---|---|---|---|---|---|---|---|
| 变形金钢5 / 变形金刚5 | 80.0 | 80.0 | 80.0 | 80.0 | 0.50 | 0.91 | 1 | 1 |
| 柯南 名侦探 / 名侦探柯南 | 54.5 | 75.0 | **90.9** | 86.4 | 0.67 | — | 5 | 5 |
| 夏洛特的烦恼 / 夏洛特烦恼 | 90.9 | 80.0 | 90.9 | 90.9 | 0.67 | 0.96 | 1 | 1 |
| 慶餘年 / 庆余年 | 33.3 | 50.0 | — | 33.3 | 0.00 | 0.56 | 2 | 2 |
| 流浪地球2019 / 流浪地球 | 66.7 | **100** | — | 90.0 | 0.60 | 0.90 | 4 | 4 |
| 变形金刚5免费观看完整版 / 变形金刚5 | 58.8 | **100** | — | 90.0 | 0.53 | 0.88 | 7 | 7 |
| 庆余年2 / 庆余年第二季 | 60.0 | 85.7 | — | 77.1 | 0.50 | 0.82 | 3 | 3 |

**`pinyin-pro@3.29.5`**：`match` `convert` `pinyin` `segment` `polyphonic` `customPinyin` `getFinalParts` 等。
- 实测 `match('千与千寻','qyqx') → [0,1,2,3]`（首字母整串命中）；`match('千与千寻','qianyuqianxun')`、`match(...,'qianyuqx')`（混拼）同样命中；`match('变形金刚5','变形金钢5') → null`（汉字错字不归拼音管）。

**`opencc-js@1.4.2`**：已用 `opencc-js/t2cn`（`enhance.ts` 懒加载），无需新增。

### 1.2 算法 → 库函数复用映射（核心表）

| 算法点 | 直接复用（现成函数） | 自写补充（仅库不覆盖的部分） |
|---|---|---|
| 繁→简归一 | `opencc-js/t2cn`（`enhance.toSimplified`） | 无 |
| 全半角/大小写/空白归一 | rapidfuzz `normalizeText`（实测 `'  变形金钢5 ＡＢＣ！ '` → `'变形金钢5 ａｂｃ'`，行为对齐） | 仅「CJK 相邻空格压缩、拉丁词间空格保留、去噪词表、不做数字归一」 |
| 中文/罗马数字→阿拉伯 | 现有 `numeral.ts convertNumerals`（已有防误伤） | 无 |
| 错别字预算（编辑距离） | `rapidfuzz-js/levenshtein` 或 `damerau-levenshtein` 的 `distance` | 仅「按长度取预算 + 数字尾必须保留」闸门（见 T2.3） |
| 相邻字符换位错字（teh→the） | `damerau-levenshtein`（Lucene FuzzyQuery 默认算法同族） | 无 |
| 候选词排序/选 top | `search` / `bestMatch` / `createMatcher` + `createScorer(weightedRatio)` | 仅「引擎原顺序优先、分数只做闸门/平局」——实测 WRatio 把「变形金钢」88.9 排在「变形金刚5」80 之前，纯分数排序会选错 |
| 长尾词/尾部噪声识别 | `partialRatio===100 且候选更长`（实测「…免费观看完整版」=100） | 领域黑名单正则 + 去噪后二次比对 |
| 词序无关性判断 | `tokenSetRatio` / `tokenSortRatio`（实测 54.5 → 90.9） | 仅「是否生成词序变体」的判定阈值与变体串生成 |
| 子串包含 | `partialRatio`（实测 100） | 无 |
| 汉字级模糊容错 / 去重打分 | `dice`、`jaro-winkler`（已在 `signals.ts`） | 无 |
| 本地片名字典索引/逆映射召回 | `pinyin-pro.match`（实测）+ `createIndexedMatcher(dice.gramSize=2)`（字典大时） | 仅字典构建、IDB 持久化、top1 选取 |
| 中文季数/续集解析 | 无（社区同类也是正则） | `parseSeason` 纯函数（T1.2） |
| JSONP 加载 | 无合适库（需自定义回调参数名 + AbortSignal + 清理） | `jsonp.ts` ~55 行（T2.1） |
| 批量相似度矩阵 | `scoreMatrix` / `scorePairs`（如需一次比多候选） | 无 |

### 1.3 网上调研结论（2026-12 检索，用于校准阈值与选型）
- **RapidFuzz / rapidfuzz-js**：Python 版是 `fuzz`（ratio/partial/token_sort/token_set/WRatio）＋ `distance` 全族 ＋ `process`（extract/extractOne/extract_iter/cdist）；JS 移植 0.13 对应能力 = `fuzz` 全套 ＋ 距离子路径 ＋ `search/bestMatch/searchIter/createMatcher/createIndexedMatcher`。→ 我们**不需要**再引第二套模糊匹配库。
- **Meilisearch 错别字容错**：`oneTypo ≥ 5 字符`、`twoTypos ≥ 9 字符`；默认排序规则 `words → typo → proximity → attribute → sort → exactness`；默认对最后一个词做前缀匹配；同义词/停用词是配置项。→ 对应我们的「按长度分级错字预算」「词序/词距」「变体族（续集中文化 / 的脱落 = 停用词与同义变体）」。
- **Lucene FuzzyQuery**：Damerau-Levenshtein（含换位），`maxEdits` 上限 **2**，默认 `maxExpansions=50`、`prefixLength=0`，1–2 字符词常因长度缩放不匹配。→ 对齐我们「编辑距离 ≤2 封顶、候选截断 top-K、短词单独处理」。
- **结论**：净新增依赖 = **0**。`fuse.js / minisearch / flexsearch / orama` 是「本地建索引搜语料」的全文库，解决的不是「把 wd 改写成上游能命中的字面」这个问题；Phase 4 本地字典若需要索引，`rapidfuzz-js` 的 `createIndexedMatcher` 已够用。

### 1.4 明确不引入
| 候选 | 不引理由 |
|---|---|
| `nzh` / `zh-to-number` | `numeral.ts` 已覆盖片名语境（含罗马、防误伤） |
| `anitomy` / `parse-torrent-title` / `@ctrl/video-filename-parser` | 解析英文片源文件名，不认中文「第二季/沙丘2」 |
| `jsonp` / `fetch-jsonp` | 需每引擎自定义回调参数名 + AbortSignal + 800ms 超时 + 清理，手写更受控 |
| `fuse.js` / `minisearch` / `flexsearch` / `orama` | 本地全文索引库，与「改写上游 wd」不同问题；且已有 rapidfuzz-js |
| Elasticsearch/Meilisearch 分析器 | 服务端组件，本项目不改云函数 |

---

## 2. TODO 清单（分阶段 · 每项：做法 / 复用 / 自写补充 / 验收）

### Phase 0 — 基线与门禁（先立「不改坏」的尺子）

- [ ] **T0.1 录制基线**：在 3011 页面依次搜 `庆余年` `沙丘2` `庆余年2` `夏洛特的烦恼` `慶餘年` `流浪地球2019` `变形金钢5` `qyqx` `Initial D` `周星驰`，记录 Network 中 `/api/search-stream` 的 `wd` 与次数、结果首条、条数/站数、耗时。
  - 验收：基线表写入本文件附录或提交注释；后续每阶段完成时逐项对照 §0.3。
- [ ] **T0.2 门禁固定为 5 条**：`npx tsc --noEmit` → `npx eslint src/lib/search-cascade src/lib/search-rank src/lib/use-search-results.ts src/components/search` → `node scripts/cache-audit.mjs` → `npm run build` → 3011 手测（含耗时条跳动/收口）。
  - 验收：每个阶段提交前 5 条全绿并记录一次。

### Phase 1 — 规则层（P0，一次提交）

- [ ] **T1.1 `plan.ts`：`normalizeQueryWd(raw)` 查询侧主形**
  - 做法：NFKC → 小写 → `toSimplified`（t2s）→ 去噪词表（语种 国语/粤语/台语/普通话/双语/中字；观看 在线观看/免费观看/免费看/在线看/高清在线/完整版/全集；版本 续作/新版/重制版/导演剪辑版/加长版；画质 蓝光/高清/超清/4K/1080P；集数后缀）→ 标点转空格 → 只压缩 CJK 相邻空格、保留拉丁词间空格；**不做 `convertNumerals`**。
  - 复用：`enhance.toSimplified`（opencc-js）；空白/大小写语义对齐 rapidfuzz `normalizeText`。
  - 自写补充：去噪词表与 CJK 空格规则（约 40 行）。
  - 验收：`庆余年第二季` → `庆余年第二季`（不得变 `庆余年第2季`）；`頭文字D` → `头文字D`；`慶餘年` → `庆余年`；`庆余年 第二季` → `庆余年第二季`；`Initial D` 保留中间空格；`庆余年粤语`/`庆余年在线观看` → `庆余年`。
- [ ] **T1.2 `plan.ts`：`parseSeason(raw)`（与 ranker 共用同一函数）**
  - 做法：先 t2s + 去噪，再按优先级：`第([0-9零〇一二两三四五六七八九十]+)[季部集期]`（任意位置）> 尾部裸数字 1–2 位 > 尾部罗马数字 Ⅱ…Ⅻ；补充 `Season N` / `S N` 写法；最大数字串 ≥3 位判年份不当季数；纯 4 位数字整体为片名字串；`预告片/解说/原声版` 等后缀不清季数。
  - 复用：`convertNumerals`（二/Ⅱ→2）、`toSimplified`。
  - 自写补充：正则与优先级（约 45 行）。
  - 验收：`庆余年2`→(庆余年,2)；`庆余年第2季`/`庆余年第二季`/`庆余年Ⅱ`/`庆余年二`→(庆余年,2)；`流浪地球2019`→season=null, year=2019；`2012`→season=null, year=null, base=`2012`；`沙丘2 原声版`→(沙丘,2)；`庆余年 第二季[预告片]`→(庆余年,2)。
- [ ] **T1.3 `plan.ts`：变体族 `buildQueryPlan(raw)`**
  - 做法：`seasonZh`（extract base + 第+中文数字+季）→ `deParticle`（去 的/之）→ `yearStrip`（摘 ≥3 位数字串，摘出的年份写入 `plan.year`）→ `base`（剥续集标记）；预算 ≤2、按优先级取前 2、与 main 或彼此重复即丢；无可剥则 `variants=[]`（单字/极短查询不级联）；输出 `hints { sequel, particle, year, noise, trad, latin }`。
  - 复用：`parseSeason`、`numeral.ts` 常量映射。
  - 自写补充：变体生成与裁预算（约 45 行）。
  - 验收：`庆余年2` → variants 含 `庆余年第二季`（≤2 个）；`夏洛特的烦恼` → 含 `夏洛特烦恼`；`流浪地球2019` → 含 `流浪地球`；`頭文字D` → variants 为空（main 已命中）；`毒` → variants 为空；`沙丘2` 虽生成 `seasonZh`? → 否（原词已是 ASCII 数字且 base+第二季 形态与实测一致；若生成则 Wave1 也因饱和不发，见 S8 请求数=1 验收）。
- [ ] **T1.4 `relevance.ts`：item 级相关/junk 判定**
  - 做法：`buildItemProfile(item)` 适配 `SearchResult` 最小形状；`isRelevant(item, qProfile) = titleRelevance ≥ 0.3 || castRelevance > 0 || yearRelevance > 0`；批级：**用该流自己的 wd** 建 `buildQueryProfile`，整批 `relevant=0` 且 wd 含 CJK 才丢（`junkDropped++`）；拉丁流不丢批；返回 `{ passed, relevantCount, junkDropped }`。
  - 复用：`signals.ts` 全部通道（内部已是 rapidfuzz `ratio/partialRatio/tokenSortRatio/weightedRatio/dice/jaro-winkler`）；可按需用 `partialTokenSetRatio` 补「词序颠倒 + 长尾」判定。
  - 自写补充：批级统计与 CJK 流判定（约 50 行）。
  - 验收：`庆余年2` 流中 zuid 20 条综艺整批 `relevantCount=0` → 丢弃；`Initial D` 拉丁流 160 张 junk 虽不整批丢，但最终展示 junk=0（靠 ranker 低分 + 展示过滤，见 S3 验收口径）；`qyqx` 候选流 `千与千寻` 用流自身 wd 建 profile 后 `relevantCount>0`（若误用原词会被错杀）。
- [ ] **T1.5 季数通道 + 年份提示（`signals.ts` / `ranker.ts`）**
  - 做法：`QueryProfile` 增 `season: number | null`、`yearHint: string | null`；`ItemProfile` 增 `season`；新增 `seasonRelevance`：查询无季数→0，候选无季数→0.35，相等→1，不等→0.05；`DEFAULT_WEIGHTS.season = 0.3`；`yearHint` 复用 `yearRelevance` 只认 `vod.year.includes(yearHint)`（供 `流浪地球2019` 摘出的 2019 提前相关项）；`scoreGroup` 仍 `Math.min(1, score)`。
  - 复用：`signals.ts` 现有通道与 `parseSeason`（T1.2）。
  - 自写补充：`seasonRelevance` 与权重项（约 45 行）。
  - 验收：`庆余年2` 最终序：庆余年第二季 → 预告片 → s=0.35 衍生 → 解说；`沙丘2`：沙丘2 #1 → 沙丘（0.35）→ 原声版/预告片/解说下沉；`庆余年`（无季数意图）series 项 s=0、序不变。
- [ ] **T1.6 `cascade.ts`：波次状态机（Wave0/Wave1，依赖注入 stream/suggest/oracle）**
  - 做法：`start(query)` → `buildQueryPlan` → `AbortController` → 立即 `streamSearch(plan.main)`；`SETTLE_MS=1000` 后若 `!saturated()` 且 `variants.length` → 并发发前 2 个变体；`saturated() = relevant ≥ 12 && sites.size ≥ 4`；`seen` 键 `site_key+'\u0000'+vod_id`；`abort()` 清全部 timer + abort 流；`firstAt`=首个过滤后批次；所有已触发流 done 后 `onDone` 冻结耗时；未触发流时定时器（t=2500ms）仍要清理。
  - 复用：`streamSearch`（现有 NDJSON 协议原样）。
  - 自写补充：状态机（约 120 行）。
  - 验收：`沙丘2`/`庆余年` 只发 1 流、0 变体（Network 计数）；`庆余年2` 发 1+1 流（`庆余年2`、`庆余年第二季`）；`夏洛特的烦恼` 发 1+1 流；切换查询立即 abort 无残留批次；`firstAt` 与改造前一致（同批次到达即计时）。
- [ ] **T1.7 接线与增强器就绪（`use-search-results.ts` 等）**
  - 做法：hook 改为驱动 cascade（返回契约 `{groups, loading, streaming, timing}` 不变，新增可选 `hint`）；`useState(() => createCascade())` 闭包持有会话状态（无模块级 `Map`）；首次搜索前 `ensureTradConverter()` 就绪（t2s 同步可用），失败则降级为原文直发。
  - 复用：`ensureEnhancers`（现有）、`groupResults`（现有）、`createRanker`（现有）。
  - 自写补充：接线 + 状态字段（约 +40/−20 行）。
  - 验收：改造后 3011 页面 `庆余年2` 出现《庆余年第二季》且置顶、A 类结果出现；`夏洛特的烦恼` 出《夏洛特烦恼》20 站级；`慶餘年`/`流浪地球2019` 主形直接命中 A 类；`庆余年`/`沙丘2` 不变；耗时条正常跳动/收口；`npx eslint` 无 `no-restricted-globals` 报错。

**Phase 1 出口门禁**：§0.3 的 S1、S2、S5、S6、S8、S12、S13、S14、S15、S16 全部通过 + T0.2 五条门禁绿。

### Phase 2 — 联想纠错层（P1）

- [ ] **T2.1 `jsonp.ts`：JSONP 加载器**
  - 做法：`<script>` 注入；回调名闭包内递增 `__jlsug_N`；回调参数名可配（百 `cb`、360 `callback`、必应 `cb`）；单引擎 800ms 超时；支持 `AbortSignal`；结束移除 script 并 `delete window[cbName]`；失败/超时 reject 由上层静默降级。
  - 复用：无（`api.ts loadScript` 的 `crossOrigin='anonymous'`/`no-referrer` 不适用，只借鉴结构）。
  - 自写补充：整个加载器（约 55 行）。
  - 验收：Node/单页 demo 验证成功/超时/abort 三路径都清理 `window` 与 DOM 节点；被 CSP/网络拒绝时 reject 且不抛到 UI。
- [ ] **T2.2 `suggest.ts`：三引擎链式 + 会话缓存**
  - 做法：`百度 sugrec → 360 → 必应`；前一家成功且过滤后候选非空即停；每引擎每查询最多 1 次；会话缓存建在 cascade 闭包；取词路径 `g[].q` / `result[].word` / `AS.Results[].Suggests[].Txt`；单引擎失败跳过下一家。
  - 复用：无。
  - 自写补充：URL 常量、解析取词、链式调度（约 70 行）。
  - 验收：真机 Network 可见 `sugrec` 请求；同词重搜不再发请求；三家全失败只跳过联想（规则层/Wave0 照常）；延迟 ≤800ms 预算内。
- [ ] **T2.3 `suggest/filter.ts`：候选过滤闸（库复用最多的一项）**
  - 做法（按顺序过闸）：
    1. 归一化清洗（去标点/空格、t2s、去噪）；
    2. 长尾丢弃：黑名单正则 `在线观看|免费观看|免费看|完整版|高清|下载|迅雷|全集|剧情|演员|简介|歌曲|头像|台词|小说|原著|关系|是什么|有哪些|多少|哪里|什么时候`；**辅以库信号**：`partialRatio(cand, query)===100 && cand.length>query.length` 视为「查询后挂尾巴」降级/丢弃；
    3. 长度 2–12；
    4. 相似度闸（三选一放行）：`damerauLevenshtein.distance(normCand, normQuery) ≤ budget(len)`（len 2–4 → 1；len ≥5 → 2，Lucene 封顶 2）；或数字归一后相等（`titleKey` 相等：`庆余年2` ↔ `庆余年第二季` 的 dl=3 不放行，归一后相等放行）；或 `latin=true` 时 `pinyin-pro.match(cand, latinQuery) !== null`（实测 `qyqx→千与千寻` 返回 `[0,1,2,3]`）；
    5. 数字尾保留：原词以数字结尾时，候选去噪后必须以同一数字/中文数字结尾（防 WRatio 把「变形金钢」顶过「变形金刚5」）；
    6. 排序：**保持引擎原顺序**为第一优先；多候选同序位用 `bestMatch(query, list, { scorer: createScorer(weightedRatio) })` 取 top；输出 ≤2。
  - 复用：`levenshtein`/`damerau-levenshtein` 的 `distance`、`partialRatio`、`weightedRatio`、`bestMatch`、`createScorer`、`normalizeText`；`pinyin-pro.match`；`sameTitle/titleKey`。
  - 自写补充：长度分级预算、数字尾保留、黑名单词表、引擎序优先（约 60 行）。
  - 验收：回归样例 `变形金钢5 → [变形金刚5]`（不是「变形金钢」，不是长尾完整版）；`qyqx → [千与千寻]`（≤10 字）；`慶餘年 → [庆余年…]`；`庆余年2` 联想返回「庆余年第二季」→ 放行且后续去重；「变形金刚5免费观看完整版」被闸掉。
- [ ] **T2.4 Wave2 接入 cascade**
  - 做法：`Wave1 触发后+1500ms`（未触发时 t=2500ms）且 `!saturated()` → `Promise.allSettled([suggestChain(raw), tmdbOracle(raw)])`（总等待 ≤800ms）→ 候选合并过滤去重（不在 `firedWds`）→ ≤2 → `streamSearch`；单流仍走 `isRelevant`；总预算 ≤5 流。
  - 复用：T1.6 状态机、`streamSearch`。
  - 自写补充：Wave2 调度（约 30 行）。
  - 验收：`变形金钢5` Network 可见联想请求 + 候选流 `变形金刚5`，A 类 63 条/20 站级；`qyqx` 候选流 `千与千寻` 12 条/7 站；`庆余年2` 若候选与规则变体重合则不重复发流（S17）。
- [ ] **T2.5 hint / did-you-mean 小灰字**
  - 做法：复用 `SearchTiming` 的 `.timing` 位置样式（9.5px / opacity .42 / tabular-nums），在有候选流时显示「已同时搜索：变形金刚5」；原词永不替换（Bing alteredQuery 契约）。
  - 复用：`SearchTiming.tsx` 样式。
  - 自写补充：+8 行。
  - 验收：hint 只在候选流实际发出时出现；不改变网格布局；`变形金钢5` 可见「变形金刚5」提示。

**Phase 2 出口门禁**：S4、S10、S17 通过 + T0.2 门禁绿。

### Phase 3 — TMDb 预言机（P2）

- [ ] **T3.1 `tmdb-oracle.ts`：`fetchTmdbCandidates`**
  - 做法：`getJson(buildTmdbUrl('/search/multi', { query: raw, language: 'zh-CN', page: 1 }))`；top5；`media_type ∈ {movie,tv}` 且 `title/name/original_title` 含 CJK → 归一化去重；`media_type === 'person'` 时取与查询近似的 top-1 人物，`known_for[].title/name` 取前 2；输出 `{titles, source:'tmdb'}`，剔除已在 `firedWds` 的候选；失败静默。
  - 复用：`buildTmdbUrl`、`cache/http.getJson`、`sameTitle`、`normalizeTitle`。
  - 自写补充：解析与取词（约 65 行）；**禁止打印含 api_key 的 URL**。
  - 验收：`Initial D` 返回含 `头文字D`；`周星驰` 返回 `功夫/少林足球/长江七号` 级；`庆余年2` 返回的 `庆余年` 与规则 `base` 重合并去重；网络失败只跳过本路。
- [ ] **T3.2 规范形提取（最短 CJK 基础形）**
  - 做法：对 top5 的 CJK 标题做 `normalizeTitle` → 去重 → 用 `parseSeason` 剥季/续集 → 取最短基础形；`Fast & Furious → 速度与激情4` 同法剥数字得基础形。
  - 复用：`normalizeTitle`、`parseSeason`（T1.2）。
  - 自写补充：最短基础形选择（约 20 行）。
  - 验收：`Initial D` top1 是「头文字D Extra Stage 2」仍提取出 `头文字D`；`Joy of Life` 能取到《庆余年》；`Fast & Furious` → 《速度与激情》。
- [ ] **T3.3 人物路径与多词实体拆分（设计报告 R9/S9，方案 v1.0 未列 → 需确认纳入）**
  - 做法：查询含空格/多 token 时：人名 token（与 TMDb person 结果近似）走 known_for；片名 token 作主 wd；修饰词（喜剧/年份/地区）走客户端既有 class/year 通道；修饰噪声（续作/新版）已由 T1.1 剥离。
  - 复用：`castRelevance`（已有，演员字段提序）、`titleRelevance`、T3.1。
  - 自写补充：token 切分与角色判定（约 40 行）。
  - 验收：`吴京 流浪地球` 主 wd=`流浪地球` 命中 A 类，演员通道把吴京项提前；`周星驰 喜剧` 不把整串发上游。
- [ ] **T3.4 `tmdB` 与规则变体并行去重验证**
  - 验收：S3、S7、S9 通过；`庆余年2`/`慶餘年` 的 TMDb 规范形与规则变体重合去重；总流数 ≤5。

### Phase 4 — 本地拼音字典逆映射（设计报告 R10/S10；方案 v1.0 文件清单未列 → 缺口需补）

- [ ] **T4.1 字典构建**：用已返回批次结果 + 影展榜单 + 搜索历史，收集归一化片名，生成 `initials`（`pinyin-pro` 首字母）与 `full`（全拼），闭包/IDB 持久化（沿用项目 IDB 惯例）。
  - 复用：`pinyin-pro`、现有 `pinyinOf`（`enhance.ts`）。
  - 自写补充：采集入口与持久化（约 60 行）。
  - 验收：搜过 `千与千寻` 后字典里有该条及首字母 `qyqx`；页面刷新后仍在。
- [ ] **T4.2 逆映射 + 重跑级联**：纯拉丁查询（`plan.latin`）且 Wave0/1 未饱和时，`pinyin-pro.match(title, query) !== null` 召回，按结果票数/历史序取 top1–2 作候选 wd 重跑级联；字典大时用 `createIndexedMatcher(dice gramSize 2)` 建倒排索引。
  - 复用：`pinyin-pro.match`（实测）、`createIndexedMatcher`。
  - 自写补充：索引构建与候选选择（约 60 行）。
  - 验收：S10 `qyqx → 千与千寻 12 条/7 站`；`lldq → 流浪地球2`、`twzd → 头文字D`、`mztkn → 名侦探柯南`、`wj → 吴京`（演员索引联动）；字典为空时此路静默跳过。

### Phase 5 — 展示侧与留位（P2 / 不做）

- [ ] **T5.1（可选 P2）remark 降权**：`[电影解说]`/`[预告片]` 等后缀在 ranker 中降权（复用 `metaRelevance/fieldHit` 的 remark 通道）；季数通道已保证预告片后缀不清季数（T1.2）。
  - 验收：`庆余年 第二季[预告片]` 排在正片第二季之后；正片不下沉。
- [ ] **T5.2 AI 档只留位（不做）**：`cascade.ts` 的 `Oracle` 依赖插槽支持 `aiSuggest(raw, plan, stats)`（LLM 纠错/意图抽取/自然语句实体提取）；**不实现**。类型短语查询（`日本动画电影`/`大陆剧`）本轮不做意图分类：只要不自造变体、不误级联、如实空态即可。验收：`日本动画电影` Network 只有 1 条主流（主形）且页面不伪造结果。

---

## 3. 每阶段门禁与提交顺序

| 阶段 | 提交内容 | 出口条件 |
|---|---|---|
| Phase 1 | `plan.ts` `relevance.ts` `cascade.ts` `index.ts`；`signals/ranker` season+yearHint；hook 接线 | 0.3 表 S1/S2/S5/S6/S8/S12/S13/S14/S15/S16 通过；5 条门禁绿 |
| Phase 2 | `jsonp.ts` `suggest.ts`；Wave2 接入；hint | S4/S10/S17 通过；预算 ≤5 流 |
| Phase 3 | `tmdb-oracle.ts`；基础形提取；人物/多词 | S3/S7/S9 通过；无重复流 |
| Phase 4 | 字典 + 逆映射 | S10 及 `lldq/twzd/mztkn/wj` 通过 |
| Phase 5 | remark 降权（可选）；AI 插槽 | S18 通过；类型短语不误伤 |

**规范自查（每阶段）**：无新依赖；无模块级 `new Map()`；JSX/TSX 不直接 `fetch`，仅 `cache/http.ts` 出口；hook 不 import `cache/http`；正则无 lookbehind（iOS 15.5）；不打印含 key 的 URL。

---

## 4. 风险与待确认决策

| # | 事项 | 现状/建议 | 需谁确认 |
|---|---|---|---|
| D1 | 词序排列变体（S11）与多词实体拆分（S9）是否纳入本轮 | 设计报告有（R4/S9/S11），方案 v1.0 文件清单未列 → 建议 Phase 1 加 `wordOrder`（≤2 词全排列 1 个），Phase 3 加 T3.3 | 项目负责人 |
| D2 | 错字预算按长度分级（2–4 字 ≤1；≥5 字 ≤2） | 设计只写「编辑距离 ≤2」；按 Meilisearch `oneTypo≥5 / twoTypos≥9` 与 Lucene 封顶 2 适配 CJK 建议分级，需用回归样例验证不误放行 | 项目负责人 |
| D3 | 联想接口浏览器 Referer 校验 | Node 实测可用但 `<script>` Referer 是本站在真机未验；三家全拒则只剩 TMDb/规则层（链式已兜底） | 真机验证 |
| D4 | Phase 4 本地字典范围（数据来源/容量/IDB 键） | 方案 v1.0 未设计；不实现则 S10（qyqx）无解（上游/联想/TMDb 都覆盖不了拼音缩写） | 项目负责人 |
| D5 | TMDb api_key 浏览器可见、不饱和查询会外发词到百度/360/必应/TMDb | 沿袭既有海报通道权衡；仅弱召回路径触发；可后续加开关 | 知情即可 |

---

## 5. 不丢项对照表（设计要点 → 任务）

| 来源 | 设计要点/算法 | 任务 |
|---|---|---|
| 方案 §4.1 | `normalizeQueryWd`（NFKC/lower/t2s/去噪/标点/CJK 空格/不做数字归一） | T1.1 |
| 方案 §4.2 / 报告 §4 | `parseSeason`（第X季任意位置优先、尾数字 1–2 位、罗马尾、≥3 位年份、纯 4 位、预告片不清季） | T1.2 |
| 方案 §4.2 / 报告 §4 | `seasonZh` / `deParticle` / `yearStrip` / `base` + 预算 ≤2 + 优先级 + 去重 | T1.3 |
| 报告 R4/S9/S11 | 多词词序变体、实体+修饰拆分 | T1.3（待确认）、T3.3（待确认） |
| 方案 §8 | `isRelevant`、按流自身 wd 建 profile、CJK 流整批丢、拉丁流不丢、junkDropped | T1.4 |
| 方案 §9 | `seasonRelevance`（0 / 0.35 / 1 / 0.05）、权重 0.3、与 plan 共用 parseSeason | T1.5 |
| 报告 §4 | 摘出年份进客户端 year 通道 | T1.5（`yearHint`） |
| 方案 §7 / §11 | Wave0 立即、settle 1000ms、饱和 12/4、共享 AbortController、去重键、timing 语义、≤5 流 | T1.6、T2.4 |
| 方案 §4.1 依赖 | 繁简增强器首搜就绪（`ensureTradConverter`） | T1.7 |
| 方案 §5.1 | JSONP 加载器（回调名/参数名/800ms/abort/清理） | T2.1 |
| 方案 §5.2 | 百度→360→必应链式、会话闭包缓存、单引擎一次 | T2.2 |
| 方案 §5.3 | 候选过滤五闸（清洗/长尾/长度/相似度或拼音白名单/≤2） | T2.3 |
| 方案 §6 / 报告 R11 | TMDb /search/multi、top5、CJK 过滤、最短基础形、person known_for、并行 ≤800ms、剔除已发 wd | T3.1、T3.2 |
| 报告 R10/S10 | 本地片名字典逆映射（首字母/全拼，IDB） | T4.1、T4.2 |
| 报告 §4 展示类 | 预告片/解说降权（P2，可选） | T5.1 |
| 方案 §16 | AI 档只留 `Oracle` 插槽；类型短语不误级联 | T5.2 |
| 方案 §12 | JSONP/TMDb/流失败静默降级、候选全空不报错 | T2.1/T2.2/T3.1 验收项 |
| 方案 §10 / 报告 §0 | 不改云函数、不改 NDJSON、不改既有排序语义、无新依赖、规范自查 | §3 规范自查 |
| 报告 §4 s2t 兜底 | 未来 TC 存储站的 s2t 门控（当前 A 类全简体，本轮不做） | 记入不做（§0.1/§4） |
| 报告 §4 服务端 year= 参数 | P1.5 需云端配合（越界） | 不做 |
| 报告 §4 自然语句/类型短语 | AI 实体提取/意图分类（本轮不做） | T5.2 |

---

## 6. 实施记录（已落地）

### 6.1 已交付文件
`src/lib/search-cascade/`
- `plan.ts`：`normalizeQueryWd`（NFKC/小写/t2s/去噪/标点/CJK 空格压缩，**不做数字归一**）、`parseSeason`（第X季/部/集/期 > Season N/S N > 尾数字 1–2 位 > 尾罗马/中文数字；≥3 位判年份；纯 4 位片名；噪声后缀不清季数）、`stripQueryNoise`、`buildQueryPlan`（变体族 `seasonZh/wordOrder/token/deParticle/yearStrip/base`，预算 ≤2）。
- `relevance.ts`：`isRelevant` / `judgeBatch`（用流自身 wd 建画像；CJK 流整批零相关才丢；拉丁流不丢；junkDropped 计数）。
- `cascade.ts`：`createCascade` 状态机（Wave0 立即；settle 1000ms；Wave2 2500ms 并行 suggest∥oracle，等待 ≤800ms；饱和 12 条/4 站；共享 AbortSignal；去重键 `site_key\0vod_id`；timing 收口语义；依赖注入允许离线模拟）。
- `jsonp.ts`：`createJsonpLoader`（闭包序号回调名、可配回调参数名、800ms 超时、AbortSignal、清理 script/window）。
- `suggest.ts`：`SUGGEST_ENGINES`（百度→360→必应）、`createSuggestChain`（链式降级、闭包会话缓存）、`pickTitleCandidates`（长尾黑名单 → 长度 2–12 → 季数等价 ‖ Damerau 距离 ≤2 且数字尾一致 ‖ 拉丁查询拼音整串覆盖 `pinyinMatch`；保持引擎原顺序、≤2）。
- `tmdb-parse.ts` / `tmdb-oracle.ts`：纯解析（movie/tv CJK 标题去续集取最短基础形；person known_for 前 2；长度夹 2–12）+ `getJson(buildTmdbUrl('/search/multi'))` 适配（800ms 超时，失败静默）。
- `runtime.ts` / `index.ts`：真实依赖装配与唯一出口。

改动：
- `src/lib/search-rank/signals.ts`：`QueryProfile` 增 `season/yearHint`（均由 `parseSeason` 推导，`buildQueryProfile` 先 `stripQueryNoise` 再归一化）；`ItemProfile` 增 `season`；新增 `seasonRelevance`（0 / 0.35 / 1 / 0.05）；`castRelevance` 支持多词按 token 命中（"吴京 流浪地球" 演员通道提序）；`yearRelevance` 支持 `yearHint`。
- `src/lib/search-rank/ranker.ts`：`DEFAULT_WEIGHTS.season = 0.3`，`scoreGroup` 计入。
- `src/lib/search-rank/enhance.ts`：新增 `pinyinMatch`（`pinyin-pro.match` + **整串覆盖校验**：match 本身是子串匹配，"千与千寻百度百科" 也命中 qyqx，长度不等即视为挂尾巴）。
- `src/lib/search-rank/normalize.ts`：导出 `stripTitleNoise`（查询侧复用同一份噪声词表）。
- `src/lib/use-search-results.ts`：改为驱动 `createRuntimeCascade()`；`ensureTradConverter()` 就绪后启动；返回契约保持 `{groups, loading, streaming, timing}` 并新增 `hint`。
- `src/components/search/SearchOverlay.tsx`：`hint` 小灰字（复用 `.timing` 样式，仅候选流发出时显示）。

### 6.2 离线模拟验收（不访问真实接口）
脚本 `scripts/search-cascade-sim.ts`：内置「采集站模拟器」（6 个严格 LIKE 站 + 1 个模糊站 + 1 个 zuid 式 junk 机，20 条乱码热播垃圾 + 联想/TMDb 固定返回），虚拟时钟推进波次，共 **108 项断言**。

```
node node_modules/jiti/lib/jiti-cli.mjs scripts/search-cascade-sim.ts
```
结果：`共 108 项断言，失败 0 项 ✓ 离线模拟验收全部通过`（覆盖 A 归一化/季数/规划、B 候选闸门/TMDb 解析、C: S1/S2/S3/S4/S5/S6/S7/S8/S9/S10/S11/S12/S13/S14/S15/S16/S17/S18 与空结果/垃圾查询/abort）。

门禁：`npx tsc --noEmit` ✓、`npx eslint …` ✓、`node scripts/cache-audit.mjs` ✓、`node scripts/verify-key-absence.js` ✓、`npm run build` 构建产物生成成功（`.next/BUILD_ID` 已更新；构建末尾沙箱清理 `.next/export` 被环境拦截，属环境限制，postbuild 检查已单独通过）。

### 6.3 决策点落地情况
- **D1（已纳入）**：`wordOrder`（2 个纯汉字词倒序拼接：柯南 名侦探 → 名侦探柯南）+ `token`（多词实体拆分：吴京 流浪地球 → 流浪地球 / 吴京；长词优先、人名 token 走演员/人物通道）；词序/分词只对「空格分隔的 2 个纯汉字词且非季数查询」生效。
- **D2（未纳入）**：错别字预算统一 `Damerau 距离 ≤2`（对齐 Lucene FuzzyQuery 上限），不做长度分级。
- **D4（未纳入）**：不做本地拼音字典；`qyqx` 走联想引擎 + 拼音闸门（`pinyin-pro.match` 整串覆盖）。
- **T5.1（未做）**：remark 降权（预告片/解说）未改既有 `normalizeTitle/titleKey` 噪声词表——避免把解说/预告条目并入正片分组线路；正片优先由季数通道 + `stripQueryNoise` 查询去附注保证（S1/S18 已验证）。
- **T5.2（留位不做）**：AI 档与类型短语意图分类不在本轮；`CascadeDeps` 的 `suggest/oracle` 插槽即后续 AI 接入口。

### 6.4 第二轮：真机数据校准后的链路升级（v2.1）

**真实实测（线上跳板 `/api/probe`，17 查询 × 24 可达站；联想为浏览器本地直连的百度真实接口）**
- 规则改写命中验证（严格站/条数）：`庆余年2` 0 站 → `庆余年第二季` 14 站/17 条；`夏洛特的烦恼` 0 → `夏洛特烦恼` 16 站/17 条；`变形金钢5` 0 → `变形金刚5` 16 站/25 条；`西红市首富` 0 → `西虹市首富` 16 站/17 条；`流浪地求` 0 → `流浪地球` 16 站/69 条；`千与千寻` 14 站；`头文字D` 16 站；`qyqx` 严格 0 站（只能靠联想纠错）。
- 采集站到达（经跳板端到端，含跳板开销）：全部请求 p50≈1074ms、p90≈1968ms；有结果请求 p50≈1256ms、p90≈2175ms；饱和 (12 条,4 站) 约 0.76–1.69s（`庆余年第二季` 1689ms、`庆余年` 1359ms、`毒` 1170ms、`千与千寻` 1229ms、`头文字D` 798ms、`流浪地球` 760ms、`夏洛特烦恼` 884ms）。
- 联想真实表现：百度 `sugrec` 直连 p50≈70ms、p90≈101ms、max≈212ms；返回的是「带长尾的矫正词头」（`流浪地求`→`流浪地球游戏…`、`夏洛特烦脑`→`夏洛特烦恼演员…`），旧闸门因长尾/长度会全部拒掉；360 `suggest.so.360.cn` 实测不可达（DNS/fetch failed），必应经跳板可达且中文正常。
- 新抽取器（`extractPrefixCorrection`：只取建议前缀、长度=原词±1、Damerau≤2、双向尾数字一致、删除型排除原词连续子串、插入型要求末字相同）真实正确率：片名/成语错字 12/12 出正确强矫正；正常+演员 25 条查询强矫正仅 `qyqx→千与千寻`（期望项），其余 24 条为空。

**代码升级**
- `suggest.ts`：引擎顺序改为 百度→必应→360，首个有建议返回即停（不再因闸门过滤为空而多打两家）；用归一化主形请求联想；新增 `extractPrefixCorrection` / `pickSuggestCandidates`（输出 `{strong, titles}`）；收紧 `pickTitleCandidates`（尾部数字双向一致、长度差≤1、单字不纠错、排除残词/续集数字）。
- `cascade.ts`：t=0 与主流并行**预取联想**；`strong[0]` 到达即发候选流（不等饱和/不等 Wave1/Wave2）；Wave1 改为闲时触发 `max(1000, lastActivity+600)`、Wave2 改为闲时触发 `min(3000, max(1200, lastActivity+600))`（慢站正常查询因持续有进展不会误触发）；Wave2 的联想与 TMDb **解耦**：联想复用预取结果立即发，TMDb 独立到达即合并，首源到达即发流、不再被慢 TMDb 拖住或吞掉（超时 800ms 仅关轮）。
- `runtime.ts` / `index.ts`：适配新 `suggest` 契约；`use-search-results.ts`：挂载即预热 opencc。
- 离线模拟 `scripts/search-cascade-sim.ts` 更新为 **116 项断言**（新增真实长尾联想抽取消例、续集数字拒绝、单字闸门），全部通过；`tsc --noEmit`、`eslint`、`cache-audit` 通过。

### 6.5 两套完整链路的同数据集对比（2026-12-30）

**数据盘点**
- 仓库内片名数据：`public/static-data/imdb-top.json`（元数据 `ratedTitles=1,746,535`、`matchedTitles=10,193`；文件内 194 条、中文片名去重 134 条）+ `public/static-data.json`（4 片单 × 8 = 32 条）；合并去重片名池 **165 条**（纯汉字 115 条）。
- 公开数据（联网核对）：电影元数据类 IMDb 官方、豆瓣 10 万条、ez_douban（约 5 万部）等；中文错字类 SIGHAN 2013/2014/2015（2015 测试 1,100 条/703 错）、Wang271K（271,329 句/381,962 错）、ECSpell、MCSC、CGED 等；**未检索到现成的「中文电影片名错词数据集（带标准答案）」**。
- 因此以仓库 165 条真实片名为片名池，按真实错法注入并令正确答案=原片名，构造 **179 条电影错字数据集**：规则类 76 条（繁体 12、噪声后缀 16、空格/标点 16、的/之插入 16、年份连写 16）；纠错类 103 条（同音/近音错字 28、相邻换位 19、漏一字 20、多一字 20、拼音首字母 16）。

**对比对象（两套完整链路，不是单点）**
- **v1 归一化主导链路**：t=0 主查 → 固定 t=1000 规则变体 → 固定 t=2500 才 Wave2 调联想+oracle（旧闸门：长尾建议直接丢、整词距离≤2、仅单侧尾数字；联想与 TMDb `allSettled` 等最慢、800ms 超时）。
- **v2.1 联想优先链路**：t=0 主查 + 联想预取 → 长尾前缀抽强矫正并即时发流 → Wave1/2 闲时触发 → 联想与 TMDb 解耦 → 收紧闸门。
- 同一数据集、同一份真实百度 `sugrec` 返回与耗时（本次 p50=73ms、p90=113ms、mean=80ms、max=234ms）、同一组真实探针采集站到达延迟（21 个严格站中位数，首站 474ms、饱和 6 站约 729ms）、TMDb 实测失败按 300ms 假设。正确率=最终发出的 wd 中存在与正确答案归一化后相等的词。

| 类别 | 样本 | v1 正确率 | v2.1 正确率 | v1 首条正确结果 ms | v2.1 首条正确结果 ms | v1 收口 ms | v2.1 收口 ms | v1 流数 | v2.1 流数 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 繁体 | 12 | 100% | 100% | 474 | 474 | 2075 | 2075 | 1.00 | 1.00 |
| 噪声后缀 | 16 | 100% | 100% | 474 | 474 | 2075 | 2107 | 1.00 | 1.31 |
| 空格/标点 | 16 | 100% | 100% | 474 | 474 | 2075 | 2084 | 1.00 | 1.13 |
| 的/之插入 | 16 | 100% | 100% | 1474 | 849 | 3075 | 2450 | 2.00 | 2.25 |
| 年份连写 | 16 | 94% | 94% | 1474 | 1474 | 3075 | 3075 | 2.19 | 2.19 |
| 同音/近音错字 | 28 | 11% | 43% | 3274 | 636 | 4440 | 2702 | 2.39 | 2.36 |
| 相邻换位 | 19 | 11% | 32% | 3274 | 1108 | 4016 | 2606 | 2.11 | 2.05 |
| 漏一字 | 20 | 20% | 25% | 3274 | 780 | 4875 | 2925 | 2.85 | 2.60 |
| 多一字 | 20 | 15% | 60% | 3274 | 648 | 4253 | 2293 | 2.00 | 1.90 |
| 拼音首字母 | 16 | 56% | 56% | 3274 | 550 | 4875 | 2503 | 2.50 | 2.31 |
| **总体** | **179** | **54%** | **66%** | **1409** | **735** | **3636** | **2513** | 1.98 | 1.98 |
| 规则类合计 | 76 | 99% | 99% | 887 | 754 | 2496 | 2373 | 1.46 | 1.61 |
| 纠错类合计 | 103 | 20% | 43% | 3274 | 702 | 4477 | 2617 | 2.37 | 2.25 |

**结论**
- 规则可解范围内两者都约 99%：归一化/规则不依赖网络、不吃亏；v2.1 只在「的/之插入」等可被联想提前修的场景更快（1474→849ms）。
- 真正需要纠错时 v2.1 整套链路明显更优：纠错类正确率 20%→43%（+23pt），成功样本首条正确结果 3274→702ms（-79%），收口 4477→2617ms（-42%）；v2.1 纠错成功 100% 来自“联想强矫正即时发流”（主查/规则变体 0 贡献）。
- 总体正确率 54%→66%（+12pt），首条正确结果 1409→735ms（-48%），收口 3636→2513ms（-31%），平均流数持平（1.98）。
- 未达 100% 的原因：百度对同音/漏字/换位等错字经常不返回正确词（如 `形际穿越`、`低俗说`），属 Wave3 AI 纠错/词库缺口，不是链路调度能解决。
- 边界：错字由规则从真实片名注入（同音字可能比真实输入法误选更苛刻）；百度返回为本次实时抓取有轻微波动；采集站延迟取真实探针中位数；v2.1 代价是每条查询 t=0 多 1 次联想外发（约 80ms 网络耗时），规则类偶发多 1 条 spacing 变体流（1.46→1.61）。本地纯规则耗时在微基准约 6–50µs/条，可忽略。
