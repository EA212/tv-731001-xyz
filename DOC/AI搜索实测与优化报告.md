# AI 搜索实测与优化报告（基于 179 条错字集 + 真实免费模型）

> 日期：2026-12-30　分支：`dev`（测试跳板提交 `ade36ff` / `d359f04`）
> 测试入口：`https://tvdev.731001.xyz/api/ai-lab`（dev 专用，非生产）
> 说明：本报告只使用代码白名单里的免费模型与 EdgeOne Makers 内置免费模型；所有数字来自真实调用，未使用模拟。

---

## 0. 结论先行

1. **模型差异远大于提示词差异**：同一套融合提示下，EdgeOne Makers 内置的 `@makers/deepseek-flash` 在 52 条基线未命中中救回 **45 条**，`@makers/deepseek-v4-flash`（旧白名单 `deepseek-v4-flash`）救回 **42 条**；而智谱 `glm-4-flash-250414` 只救回 **30 条**，`glm-4-flash` 新别名 30 条。**旧仓库里「平台内置 DeepSeek」确实更强**。
2. **优化前后（离线候选命中率口径，同一 179 集）**：
   - 优化前（当前 v2.1 + 条件二跳，候选预算 2）：**127/179 = 70.9%**；纠错类 **51/103 = 49.5%**
   - 单模型 `@makers/deepseek-flash` + 融合提示 + 相似度门：**172/179 = 96.1%**；纠错类 **96/103 = 93.2%**（+25.2pt / +43.7pt）
   - `@makers/deepseek-v4-flash`：**169/179 = 94.4%**；纠错类 **93/103 = 90.3%**
   - 双模型并集（flash + v4-flash）：173/179 = 96.6%，只多 1 条，**不值得双倍调用**
3. **延迟**：Makers DeepSeek Flash 单次服务端耗时 **p50 1.81s / p90 3.35s / max 8.45s**；DeepSeek V4 Flash **p50 1.87s / p90 2.87s / max 5.36s**。比原先假设的「约 3 秒」更乐观，但尾部仍需 3.5–4s 超时兜底。
4. **推荐落地模型**：默认 `@makers/deepseek-flash`（建议加入设置里的可切换清单）；保留 `deepseek-v4-flash`（旧白名单同名可切）；智谱 `glm-4-flash` 作为备用。`glm-4.5/4.6v/4.7-flash` 当前免费档限流严重（429/9–14 秒），不建议线上使用；`glm-4.1v-thinking` 慢且 47/52 返回空。
5. **关键防幻觉机制**：AI 候选必须过「相似度门」（Damerau 距离 ≤1 或无声调拼音完全相等或互为子串；拉丁查询用整串拼音覆盖）+ 原有采集站 `judgeBatch` 真实验证；上游「能搜到这部片」不等于「AI 猜对了」（如 鼓惑兄弟→好家伙、地求公民→第四公民 都是真实存在的电影）。加相似度门后 dsflash 错发 3 条（48 条发射中），GLM 错发 6–8 条且救回更少。
6. **拼音首字母仍是 AI 弱项**（dsflash 仅从 11/16 提到 14/16）；继续交给联想/规则或后续本地词典，不指望 LLM。
7. **测试跳板已上线 dev**：`/api/ai-lab` 已补齐并部署到 `tvdev.731001.xyz`，两通道密钥（makers / zhipu）均已识别；发现并修复了一个跳板 bug（多轮消息被截断到 8 条）。

---

## 1. 测试方法与口径

### 1.1 数据集重建（确定性）
- 片名池：`public/static-data/imdb-top.json`（194 条、去重 134 条）+ `public/static-data.json`（32 条）→ 合并去重 **165 条**，其中纯汉字 **115 条**（与 DOC §6.5 数字一致）。
- 按文档配比 + 固定种子 `20261230` 注入，生成 **179 条**：
  - 规则类 76：繁体 12 / 噪声后缀 16 / 空格标点 16 / 的之插入 16 / 年份连写 16
  - 纠错类 103：同音近音 28 / 相邻换位 19 / 漏一字 20 / 多一字 20 / 拼音首字母 16
- 文件：`.work/ai-lab/typo-179.json`（不提交仓库）。

### 1.2 基线（优化前）
- 复现当前仓库 v2.1 + 条件二跳：规则变体 + 真实百度 `sugrec`（结果落盘缓存）纯函数闸门（`pickSuggestCandidates` / `buildDeepProbeQueries` / `pickDeepCorrections`）。
- 预算口径：主形 + 规则变体 + `strong/titles` 前 2 个（或 deep 前 2 个）。
- 结果：**127/179 = 70.9%**；纠错类 **51/103 = 49.5%**。
  - 注：DOC §6.5 的 66% 是「只发 strong[0] + 无二跳」的旧口径；当前仓库补齐二跳/第二候选后为 70.9%，本报告以 70.9% 为优化前基线。
  - 规则类 76 条：100%。

### 1.3 AI 评测口径
- 对 52 条「基线未命中」逐条真实调用模型，问题模板为融合提示（规则见 §3），随后：
  - 原始命中：AI 解析出的 titles 前 1 / 前 2 归一化后等于 gold；
  - 相似度门后命中：候选先过滤（不等于原词、长度 2–16、长尾词、Damerau ≤1 或无声调拼音相等或互为子串），再看命中/错发；
  - 延迟：服务端 `latencyMs`（跳板内部计时，含跳板→厂商模型往返，不含本机→tvdev 段）。
- 所有调用结果缓存于 `.work/ai-lab/cache/ai/`，可复现。

---

## 2. EdgeOne Makers 调研与测试跳板

### 2.1 腾讯云 EdgeOne Makers Models 支持情况（公开文档，2026-12 查）
- **内置免费模型**（model 需带 `@makers/` 前缀）：`@makers/hy4`、`@makers/hy4-flash`、`@makers/hy3`、`@makers/deepseek-flash`、`@makers/deepseek-v4-pro`、`@makers/minimax-m3`、`@makers/minimax-m2.7`、`@makers/kimi-k2.6`、`@makers/zhuque-text`、`@makers/jev`。
  - 旧白名单里的 `@makers/deepseek-v4-flash` 在网关实测也可用（官方文档快速开始也出现过它）；新文档内置列表同时有 `deepseek-flash` / `deepseek-v4-pro`。
  - 注意：`@makers/zhuque-text` 必须走 `/v1/providers/zhuque-text/classify`、`@makers/jev` 必须走 `/v1/systemone`，不是 chat/completions，聊天纠错不可用。
- **自费厂商模型**（控制台绑定厂商 Key 后可用）：OpenAI GPT、Anthropic Claude、Google Gemini、DeepSeek、MiniMax、腾讯混元、智谱 GLM、月之暗面 Kimi 等，统一 `https://ai-gateway.edgeone.link/v1`。
- **免费额度/限流**：内置模型是免费限量资源，官方明确「不保证输出质量、勿在生产使用、高频异常会限流」——用于技术验证没问题，正式上线前要准备配额与降级切换。

### 2.2 dev 分支测试跳板（已推送并部署）
- 提交：`ade36ff feat(ai-lab): dev 分支 AI 模型测试跳板`、`d359f04 fix(ai-lab): 放开多轮消息条数上限（24 条）`
- 文件：
  - `cloud-functions/api/ai-lab.js`（白名单模型、GET 环境诊断、POST 受控对话转发）
  - `src/lib/api-bridge/handlers.ts` / `dispatch.ts`（注册 `/api/ai-lab` GET/POST）
- 安全：密钥只读 `context.env`，不回传/不落日志；请求体 ≤8KB、`max_tokens` ≤1024、30s 超时；GET 仅返回各通道是否配置（布尔值）。
- 实测部署后 GET：
  - `providers: { makers: true, zhipu: true }`
  - 18 个白名单 id 全部 `configured: true`。
- 踩坑记录：首版 `readMessages` 只取前 8 条消息，few-shot 被截断成最后一句「夏洛特烦脑」，导致所有模型都答「夏洛特烦恼」；改成 24 条后恢复。

---

## 3. 提示词演进（实测选出的融合提示）

最终测试用提示（`fused2_flat` 单轮版，兼容旧端点）：
- **System**：中文影视片名纠错与候选重排器；规则 + 7 个 few-shot + 补充规则（候选含噪声时忽略、候选里与搜索词只差 1–2 字/近音/颠倒/增删的真实片名优先、最多 2 个、不确定返回空数组、不编造续集、不输出解释/长尾词）；只输出 JSON `{"titles":[],"intent":"...","confidence":0}`。
- **User**：`搜索词：<query>\n联想候选：<清洗后的 Baidu 候选池，≤12 个>`。
- 参数：`temperature 0.1`、`max_tokens 640`（推理模型需要给 reasoning 留空间；注意 GLM 曲线：512 会偶发退化循环，限制到 160 可消除）。

提示词对比（GLM-4-Flash 250414，52 条未命中，括号为前 2 命中/错发）：

| 提示 | Top1 | Top2 | 说明 |
|---|---:|---:|---|
| 单轮直给 `direct` | — | — | 早期试验，输出带代码块需清洗 |
| 无示例 `zero` | — | — | 同上 |
| 8 示例 `fewshot`（maxTokens 512） | 22 | 23 | 出现 14–18s 退化循环（模型开始编造「续集 2/3/4…」） |
| 8 示例 `fewshot`（maxTokens 160） | 24 | 26 | 延迟收敛，但错发仍多（gate 后 4–6） |
| 简洁规则 `strict`（160） | 24 | 24 | 错发高（gate 后 7–13） |
| 给原始联想候选 `candidates`（160） | 25 | 25 | 依赖候选，可弥补少数 few-shot 失败 |
| 清洗候选池 `pool`（160） | 22 | 23 | 比预想弱，单独不够 |
| **融合 `fused2_flat`（640/160）** | **24–30（取决于模型）** | **24–30** | 最终采用；模型好时 43–45 |

关键教训：
- **`max_tokens` 必须压住**：512 会让弱模型在不确定时退化成长列表（输出 20+ 个「XX2/XX3」），延迟 14–18s 且 JSON 截断；160 可完全消除，推理模型（DeepSeek V4）需 400–640 给 reasoning 留空间。最终建议按模型给 256–640，并设 4s 超时兜底。
- **不要用模型自报 confidence 做放行**（好坏置信度都 0.95+）；用相似度门 + 真实流验证。
- **few-shot 必须包含「不确定返回空」**，否则模型倾向硬编一个像片名的东西（如 `士子王→士子无双`、`爱博士→恋爱博士`）。

---

## 4. 模型横向实测（52 条未命中，同一融合提示）

| 通道 / 代码 id | 实际模型 | 可用性 | Top1 | Top2 命中 | 错发(原始) | 空 | 延迟 p50 / p90 / max | 结论 |
|---|---|---|---:|---:|---:|---:|---|---|
| makers `deepseek-flash`（建议新增） | @makers/deepseek-flash | 52/52 | 43 | **45** | 3 | 4 | **1807 / 3347 / 8447 ms** | **最佳：快且准** |
| makers `deepseek-v4-flash`（旧白名单） | @makers/deepseek-v4-flash | 52/52 | 42 | **42** | 7 | 3 | 1867 / 2869 / 5362 ms | 强，旧白名单可直接用 |
| makers `@makers/deepseek-v4-pro` | @makers/deepseek-v4-pro | 52/52 | 25 | 25 | 0 | 27 | 10770 / 12472 / 14536 ms | 太慢，过度保守（27 空） |
| makers `@makers/minimax-m3` | @makers/minimax-m3 | 51/52 | 28 | 28 | 15 | 9 | 4304 / 12372 / 24221 ms | 慢且错发多 |
| makers `@makers/hy4-flash` | @makers/hy4-flash | 52/52 | 15 | 15 | 0 | 37 | 6718 / 7979 / 11396 ms | 太慢、保守 |
| makers `@makers/kimi-k2.6` | @makers/kimi-k2.6 | 仅 ping 成功 | — | — | — | — | 约 7.3s（服务端） | 要求 temperature=1，慢，未进全量 |
| makers `@makers/hy4` / `hy3` | 混元 | 可调通 | — | — | — | — | 2.6–3.6s | 仅 ping 阶段，未进全量 |
| makers `@makers/zhuque-text` / `@makers/jev` | — | 400 | — | — | — | — | — | 专用非 chat 端点，排除 |
| zhipu `glm-4-flash`（旧白名单 id） | glm-4-flash-250414 | 52/52 | 24 | 24–30 | 8 | 20→ | 1025 / 1988 / 3034 ms | 一般，但稳定免费 |
| zhipu `glm-4-flash-latest`（测试别名） | glm-4-flash | 52/52 | 29 | 29–30 | 21 | 1 | 1074 / 1738 / 2967 ms（本地） | 比 250414 强一点，错发多 |
| zhipu `glm-4.1v` | glm-4.1v-thinking-flash | 52/52 | 5 | 5 | 0 | 47 | 3333 / 7033 / 8500 ms | 思考耗 token，空多、慢，淘汰 |
| zhipu `glm-4.5-flash` | glm-4.5-flash | 偶发成功 | — | — | — | — | 单次 9.3–13.9s | 免费档过慢，线上不可用 |
| zhipu `glm-4.6v-flash` / `glm-4.7-flash` | — | 持续 429 | — | — | — | — | 166–301ms 返回 429 | 当前时段不可用 |
| zhipu `deepseek-v4-flash`（旧 id） | 同 `@makers/deepseek-v4-flash` | — | — | — | — | — | — | 同上 |

> 换算到全量 179 集（基线 127 命中 + 救回）：
> - DeepSeek Flash：127 + 45 = **172/179 = 96.1%**（纠错类 96/103 = 93.2%）
> - DeepSeek V4 Flash：127 + 42 = **169/179 = 94.4%**（纠错类 93/103 = 90.3%）
> - GLM-4-Flash 250414：127 + 30 = 157/179 = 87.7%（纠错类 78.6%）
> - GLM-4-Flash latest：157/179 = 87.7%（纠错类 78.6%）

**结论：优先用 makers 内置 DeepSeek Flash；旧白名单的 DeepSeek V4 Flash 同样可用且已接入逻辑，建议设为默认；GLM 仅作降级备用。**

---

## 5. 相似度门（防「真实但错误」的片名）

原始错发样例（都是真实存在或像真片名的错误答案，上游验证拦不住）：
- `鼓惑兄弟 → 好家伙`、`地求公民 → 第四公民`、`疤面星煞 → 疤脸煞星`、`爱博士 → 恋爱博士`、`玩具总动员版 → 玩具总动员4`、`新疯狂外星人 → 疯狂的外星人`。
- 验证：采集站能搜出《好家伙》《第四公民》等，所以仅靠 `judgeBatch` 无法识别「意图漂移」。

加入相似度门（先归一化，候选 ≠ 原词、2–16 字、长尾词过滤、再满足以下之一）：
- Damerau 距离 ≤ 1；
- 无声调全拼完全相等（如 `鼓惑兄弟` vs `蛊惑兄弟`、`现代起示录` vs `现代启示录`）；
- 互为子串（如 `飞屋环游` ↔ `飞屋环游记`、`电勇敢的心` → `勇敢的心`）；
- 拉丁查询：整串拼音覆盖（需拒绝残词匹配）。

效果（52 条未命中）：
- GLM-4-Flash latest：30 命中保持，错发由 21 降到 6；GLM-250414 fused2：30 命中，错发 6；
- DeepSeek Flash：45 命中保持，错发 **3**（3/48 发射）；
- DeepSeek V4 Flash：42 命中保持，错发 4–7。

⚠️ 长尾词表注意：不要把 `电影`/`小说` 等会误伤真片名的词放进无条件黑名单（曾把《天堂电影院》《低俗小说》误杀）；只保留明确的长尾后缀词（在线观看/免费观看/完整版/高清/下载/豆瓣/解说/预告片/国语版…）。

---

## 6. 分类别前后对比（同一 179 集）

| 类别 | 样本 | 优化前（当前 v2.1） | GLM-4-Flash 250414 | Makers DeepSeek V4 Flash | **Makers DeepSeek Flash** |
|---|---:|---:|---:|---:|---:|
| 繁体 | 12 | 100% | 100% | 100% | 100% |
| 噪声后缀 | 16 | 100% | 100% | 100% | 100% |
| 空格/标点 | 16 | 100% | 100% | 100% | 100% |
| 的/之插入 | 16 | 100% | 100% | 100% | 100% |
| 年份连写 | 16 | 100% | 100% | 100% | 100% |
| 同音/近音错字 | 28 | 20 (71.4%) | 24 (85.7%) | 26 (92.9%) | **27 (96.4%)** |
| 相邻换位 | 19 | 12 (63.2%) | 15 (78.9%) | 17 (89.5%) | **17 (89.5%)** |
| 漏一字 | 20 | 5 (25.0%) | 15 (75.0%) | 19 (95.0%) | **19 (95.0%)** |
| 多一字 | 20 | 3 (15.0%) | 14 (70.0%) | 18 (90.0%) | **19 (95.0%)** |
| 拼音首字母 | 16 | 11 (68.8%) | 13 (81.3%) | 13 (81.3%) | **14 (87.5%)** |
| **总体** | **179** | **127 (70.9%)** | **157 (87.7%)** | **169 (94.4%)** | **172 (96.1%)** |
| **纠错类** | **103** | **51 (49.5%)** | **81 (78.6%)** | **93 (90.3%)** | **96 (93.2%)** |

- 规则类 76 条本来就全对，AI 完全不介入（健康查询零调用、零回归）。
- 提升最大的是「漏一字」「多一字」「同音/近音」，正是百度联想最无力的部分；拼音首字母仍弱。
- 不靠「确定性候选池发射」：`pool_only` 只到 79.9% 且错发 25 条；把 pool 仅作为提示上下文即可（DeepSeek Flash 加池后仍 96.1%，没有额外收益）。

---

## 7. 端到端抽检（本地 `localhost:3011/api/search-stream` 真打采集站）

| 原词 main | main 命中站/条 | AI 候选 | 候选站/条 | 候选前排片名 |
|---|---|---|---|---|
| 搏击局乐部 | 1 站 / 20 条（junk） | 搏击俱乐部 | **10 站 / 36 条** | 搏击俱乐部、女子搏击俱乐部… |
| 梦盗空间 | 1 站 / 20 条（junk） | 盗梦空间 | **9 站 / 34 条** | 盗梦空间（原声版/国语版）… |
| 致命术 | 1 站 / 20 条（junk） | 致命魔术 | **10 站 / 38 条** | 致命魔术、致命魔术2025… |
| 飞屋环游 | 9 站 / 28 条 | 飞屋环游记 | 9 站 / 28 条 | 飞屋环游记… |
| 鼓惑兄弟（对照） | 1 站 / 20 条 | 不惑兄弟（错误） | 1 站 / 20 条 junk | 无相关（本地验证可过滤，但真实存在时需相似度门先拦） |
| 堂电影院（对照） | 7 站 / 28 条 | 华堂电影院（错误） | 1 站 / 20 条 junk | 无相关 |

说明：本地出口只覆盖部分采集站（线上跳板口径更全），但足以证明「原词弱召回→AI 纠错候选带来 9–10 站有效新结果」。

---

## 8. 最终推荐流水线（V3）

```
用户输入 raw
  ├─ 规则层（现有）：normalize/plan → main + 规则变体（t=0 / 闲时）
  ├─ 联想层（现有）：百度 sugrec 预取 → 强矫正/普通候选
  ├─ TMDb / 二跳（现有）
  ├─ AI 门控（仅弱查询）：
  │    条件：未饱和 && suggest 无强矫正 && (sites ≤ 2 || relevant < 8) && 主判定 ~1s / 兜底 ~2s
  │    调用：POST /api/ai-search { query, model: aiModel } → 服务端白名单解析通道（Makers / 智谱）
  │    提示：单轮 fused2_flat（system 内置规则+few-shot，user=搜索词+清洗候选池）
  │    参数：temperature 0.1，max_tokens 256–640（按模型），超时 3.5–4s，失败/无 key/429 静默跳过
  │    返回：{ titles: [...≤2], intent, provider, model }
  ├─ AI 候选相似度门：normalizeQueryWd + 长度 2–16 + 安全长尾词
  │    + [Damerau≤1 || 无声调全拼相等 || 互为子串 || 拉丁整串拼音覆盖]
  │    → 最多发 2 条候选流（候选类总预算 3，总流 ≤6）
  ├─ 候选流复用现有 streamSearch + judgeBatch 真实验证 + junk 丢弃 + 饱和闸门
  ├─ 饱和/切词 → abort AI 请求，晚到响应丢弃
  └─ 结果：原词结果永远保留；AI 候选发出时 hint「AI 同时搜索：X」；加载中「AI 纠错中…」
```

配套设置与模型清单：
- 设置里「AI 搜索」折叠分组：模型胶囊 + 测速（旧仓库 `bench` 机制，测速结果来自部署环境真实调用）。
- 模型清单建议（均免费通道）：
  - 推荐默认：`deepseek-flash` → `@makers/deepseek-flash`（`MAKERS_MODELS_KEY`）
  - 旧白名单：`deepseek-v4-flash` → `@makers/deepseek-v4-flash`
  - 备用：`glm-4-flash` → `glm-4-flash-250414`（`ZHIPU_API_KEY`）、`glm-4-flash-latest` → `glm-4-flash`
  - 保留但标注不推荐：`glm-4.5/4.6v/4.7-flash`、`glm-4.1v`（限流/慢）；可选备选 `@makers/deepseek-v4-pro`、`@makers/minimax-m3` 等（已实现可切换即可，不设默认）。
- 模型选择持久化在 `prefs.aiModel`，随设置同步；AI 缓存按 `model + query` 分桶；切换模型自然生效。

---

## 9. 仍未解决的边界

1. **拼音首字母**：`xc→小丑`、`dsxs→低俗小说`、`ghxd→蛊惑兄弟` 仍失败（模型容易给 小城良方/道士下山/红海行动 等）。交给联想/拼音规则；如要做，用本地片名/搜索历史字典做拼音逆映射（pinyin-pro.match），不要用 LLM 猜缩写。
2. **少量「真实但错」候选**：即使过相似度门，仍可能出现 `爱博士→恋爱博士` 这类（dsflash 3 条）；展示时 hint 标明 AI 同时搜索；如要更稳可加第二模型复核，但会加倍延迟（本数据集收益 +0.5pt，不划算）。
3. **免费额度/限流**：智谱 4.6v/4.7 持续 429，4.5 偶发 9–14s；Makers 内置也属免费限量，需在设置中可切换备用并在服务端失败时静默降级（不阻塞原结果）。
4. **离线口径 ≠ 展示全链路**：本报告 96.1% 是「最终候选集合包含正确归一化片名」；真实上线后仍需按 DOC §8.0 用线上 `probe` 口径复测一次展示达成率与流数/延迟。
5. **dev 跳板端点 `/api/ai-lab` 是公开测试口**：正式上线前应加 token 或移除（当前仅 dev 分支；生产 main 未包含）。

---

## 10. 落地下一步（待确认后实施）

1. 正式接入（不复制测试跳板）：
   - 新增 `cloud-functions/_lib/models.js`（把 `deepseek-flash`、`deepseek-v4-flash` 等加入白名单）、`upstream.js`、`api/bench.js`、`api/ai-search.js`（与 ai-lab 同安全约束 + 单轮 fused 提示）；
   - `src/lib/search-cascade/ai.ts`（请求 + 相似度门）、`cascade.ts`（弱门控 + 3.5–4s 超时 + abort + 候选预算 + stats）、`runtime.ts`（读 `prefs.aiModel` 会话缓存）；
   - `SettingsPanel.tsx` 加折叠「AI 搜索」+ 模型选择/测速（旧 `bench.ts` 适配 `cache/http.request`）；`prefs.aiModel`。
2. 验收：
   - 模拟测试（扩展 `scripts/search-cascade-sim.ts`）覆盖门控/超时/取消/去重/预算；
   - 真机 3011：健康查询（庆余年、沙丘2）零 AI 调用、流数 1；弱查询（形际穿越、低俗说、飞屋环游）出现 AI 候选并展示正确卡片；
   - 用本次同一 179 集与 tvdev 跳板复测，给出前后对比表；
   - 线上（部署后）用 `probe` 口径复核。
3. 默认模型暂按需求设为 `glm-4-flash`（智谱直连）；`deepseek-flash` 在设置里可一键切换（实测纠错更强，建议有 `MAKERS_MODELS_KEY` 的部署优先选它）。

---

## 11. 落地记录（2026-12-30 已推送 dev）

### 11.1 提交
- `3bc1d9f feat(ai): 双模型白名单 + ai-search/bench 服务端接入；ai-lab 默认禁用（AI_LAB_ENABLED=1 开启）`
- `6ef8689 feat(search): 联想多源候选池 + 弱路径 AI 侧车 + 设置里双模型切换/测速`

### 11.2 改动清单
- 服务端：
  - 新增 `cloud-functions/_lib/models.js`（仅 `glm-4-flash`→智谱直连、`deepseek-flash`→`@makers/deepseek-flash`，默认 `glm-4-flash`）
  - 新增 `cloud-functions/_lib/upstream.js`（统一上游调用、超时 4s、缺 key/429/超时收敛降级、不泄密）
  - 新增 `cloud-functions/api/ai-search.js`（单轮融合提示 + 清洗候选池；≤4KB、query≤80、candidates≤12、≤2 标题、安全长尾过滤）
  - 新增 `cloud-functions/api/bench.js`（只测白名单两模型，服务端计时，缺 key 显示「未配置 XXX」）
  - `cloud-functions/api/ai-lab.js` 默认返回 404，仅部署环境设置 `AI_LAB_ENABLED=1` 时开放
  - `src/lib/api-bridge/handlers.ts` / `dispatch.ts` 注册 `ai-search`、`bench` POST 路由
- 联想与 AI 客户端：
  - `suggest.ts`：修复 `SUGGEST_LONG_TAIL`（不再误杀《低俗小说》《天堂电影院》）；新增 `pool()` 并行合并 百度/必应/360；`deepSuggest` 输入加入多源池（不调 AI 也能吃到必应正解，如 爱博士→奇爱博士）；新增 `extractSuggestionTitles()` 供 AI 提示清洗候选池
  - `ai.ts`：`requestAiTitles` 走 `cache/http.request`；`filterAiCandidates` 相似度门（Damerau≤1 / 无声调全拼相等 / 长度差≤1互为子串 / 拉丁整串拼音覆盖；alias/自然语言有限放宽）+ 安全长尾过滤 + 最多 2 个
  - `runtime.ts`：从 `prefs.aiModel` 读模型；AI 会话缓存按 `模型 + main` 分桶，仅缓存模型明确回答；未缓存失败/超时/限流；多源池与 `ensurePinyin` 并行预热
- 级联编排 `cascade.ts`：
  - 新增可选 `aiSuggest` 依赖、`AI_WAIT_MS=3500`、`AI_CANDIDATE_BUDGET=2`
  - 仅在 `wave1Evaluated && !saturated && sites.size≤1 && relevant<12`（与二跳同一弱信号门）启动，与二跳并行；健康/强矫正/规则可解查询 `aiCalled=false`
  - 独立候选预算（不占原 `CANDIDATE_BUDGET=2`）；候选仍走 `fire()` + 既有采集站流 + `judgeBatch` 验证
  - 饱和/切词/用户 abort 立即 `clearAI()`（abort 请求、晚到响应按轮次丢弃）；3.5s 硬超时；`maybeFinish()` 纳入 `aiPending`
  - hint：等待时「AI 纠错中…」，命中后「AI 同时搜索：X」；无 AI 时文案与原来完全一致
  - stats 新增 `aiCalled / aiTitles / aiFired` 可观测字段
- 设置：
  - `src/lib/models.ts`（仅两模型，默认 `glm-4-flash`，含旧 id 迁移）
  - `src/lib/bench.ts`（测速：模块级状态关面板不中断、`createStoredState` 持久化测速记录与 10 分钟冷却、网络走 `cache/http.request`）
  - `prefs.aiModel`（默认 `glm-4-flash`，随设置云同步）
  - `AiSearchSettings.tsx` + `SettingsPanel.tsx` 折叠「AI 搜索」分组（模型胶囊 + 测速 + sr-only 播报）
  - `globals.css` 补 `.panel-hint`

### 11.3 验证结果
- `tsc --noEmit`：通过
- ESLint（全部改动文件）：通过
- `scripts/search-cascade-sim.ts`：**163 项断言全通过**（新增 AI 编排：健康查询零调用、强矫正零调用、弱查询救回、饱和 abort、3.5s 超时收口、独立预算、切词 abort、去重；新增联想多源池「百度噪声+必应正解」单元测试；新增相似度门/长尾词修复测试）
- `npm run build`：通过（含 `verify-key-absence` 与 `cache-audit`）
- 本地 3011（注入 ZHIPU key）：
  - `GET /api/ai-lab` → 404（默认禁用生效）
  - `POST /api/bench` → `glm-4-flash ok 783ms`；`deepseek-flash` 返回「未配置 MAKERS_MODELS_KEY」（本地无 makers key，符合预期）
  - `POST /api/ai-search`：`飞屋环游→["飞屋环游记"] 879ms`；`搏击局乐部→["搏击俱乐部"]`；`致命术→["致命魔术"]`
  - 端到端 API 抽检：`搏击局乐部` 原词本地 1 站 20 条 junk → `搏击俱乐部` 10 站 36 条（含片名）；`致命术` 1 站 → `致命魔术` 10 站 38 条
- tvdev 部署后复验：
  - `GET /api/ai-lab` → **404**（跳板默认禁用生效）
  - `POST /api/bench` → `glm-4-flash ok 642ms`、`deepseek-flash ok 1399ms`
  - `POST /api/ai-search`：`model=deepseek-flash` → `["飞屋环游记"]`（3.1s）；`model=glm-4-flash` → `["飞屋环游记"]`（990ms）
- 备注：`runtime.ts` 的弱路径 AI 行为已由模拟编排（163 断言）与接口级真机抽检验证；真实浏览器全流程由于本地浏览器 MCP 与用户标签页冲突未做点击级自动化，上线后用 `/api/probe` 口径与真机人工点检复核展示达成率。
