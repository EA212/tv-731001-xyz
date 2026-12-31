# 演员页数据包构建工具（v2）· 数据要求说明

本目录自包含，把任何符合下面格式的 JSONL 丢进来即可重新生成演员页数据包。

| 文件 | 作用 |
|---|---|
| `build_actors_v2.py` | 构建脚本：读 JSONL → 列式 + 熵编码 + brotli → 写 `public/actors/v1/` |
| `actors_country_map.py` | 出生地 → 国家归一化字典（维护/复查改这里） |
| `README.md` | 本说明 |

## 1. 怎么跑

```powershell
# 默认：读 data/tmdb/merged/person_master.jsonl → 写 public/actors/v1/
python tools\actors_build\build_actors_v2.py

# 换一份新数据 / 写到别的目录
python tools\actors_build\build_actors_v2.py --src D:\new_people.jsonl --out public\actors\v1
```

依赖：Python 3.11、`brotli`（`pip install brotli`）。跑完会打印每个文件大小，并自动从磁盘回读逐字段校验（`回读校验: PASS/FAIL`）。

## 2. 输入格式

**JSON Lines，UTF-8，一行一个人**。每行是一个 JSON 对象，字段如下（共 12 个，缺字段按空处理）：

| 字段 | 类型 | 必须 | 说明 / 约束 |
|---|---|---|---|
| `person_id` | 整数 | 是 | 正整数且 `< 16,777,216 (2^24)`；**入包行内不能重复**（重复会直接报错） |
| `name` | 字符串 | 是 | 非空；不能含换行符 `\n` `\r` |
| `birthday` | 字符串 / null | 否 | 标准 `YYYY-MM-DD`，年份 1300–2026；不符合格式的原文不会丢，记入 `meta.bdRawExceptions` |
| `deathday` | 字符串 / null | 否 | 同 `birthday`；不符合格式的原文记入 `meta.ddRawExceptions` |
| `gender` | 字符串 | 否 | `male` / `female` / `non_binary` / `not_specified` 或空 → 0未标注 1男 2女 3非二元 |
| `adult` | 布尔 | 否 | 缺失按 `false` |
| `popularity` | 数字 | 否 | 任意数值。**只保留 9 个档位**（`0`=无热度，`1..8` 按 `<0.25 / <0.5 / <1 / <2 / <5 / <10 / <20 / ≥20`），不存精确值 |
| `place_of_birth` | 字符串 | 否 | 自由文本，如 `Los Angeles, California, USA`；整串进字典，国家由 `actors_country_map.py` 归一后挂在词条上 |
| `biography` | 字符串 | 否 | 自由文本；构建时统一清洗并**截断到 800 字符**（`BIO_CAP`），超出部分丢弃并截在句末 |
| `also_known_as` | 字符串数组 | 否 | 每个元素非空、不能含换行；自动去重；没有就 `[]` 或省略 |
| `homepage` | 字符串 | 否 | URL 文本，不能含换行 |
| `known_for_department` | 字符串 | 否 | 如 `Acting` / `Directing`；缺失按 `-` 处理 |

## 3. 入包规则（哪些行会被要）

一行同时满足以下 3 条才进入数据包，否则被跳过并计入 `stats.json` 的 `skipped`：

1. `name` 非空；
2. `person_id` 合法（`0 < id < 2^24`）；
3. `birthday` / `place_of_birth` / `biography` / `homepage` 四个字段**至少一个非空**（只有名字和热度的“空壳”行不入包）。

## 4. 其它约定

- **行序随意**，构建器按 `person_id` 升序重排；**不要**自己造 `rank`、国家、年龄段等派生字段，构建器会生成。
- **不要放图片 / 二进制 / 路径类字段**（如 `profile_path`、`image`、`imdb_id`）：构建器不会用，只会白白占体积。
- 损坏行（非法 JSON、未转义控制字符等）不会中断构建：计入 `stats.json.badSourceLines` 后跳过。
- 输出固定为 7 个文件：`core.br` `names.br` `aliases.br` `detail.br` `bio.br` `manifest.json` `stats.json`（位级格式、字段含义、解码方法全部写在 `manifest.json` 里）。
- 部署：`.br` 文件必须带响应头 `Content-Encoding: br` 静态直出（`edgeone.json` 已配置 `/actors/v1/*.br` 规则），浏览器原生解码，不依赖 JS 解压库。

## 5. 想调参数时改脚本顶部常量

| 常量 | 含义 | 默认 |
|---|---|---|
| `BIO_CAP` | 简介截断字符数（越小整包越小） | `800` |
| `POP_EDGES` / `POP_LABELS` | 热度档位边界 / 显示名 | 7 个边界 → 9 档 |
| `OUT` | 默认输出目录 | `public/actors/v1` |

## 6. 前端要做的归一化（搜索索引不落盘，运行时派生）

`term = norm(name) ∪ norm(alias)`：`NFKD` 去组合符 → 转小写 → 非字母数字（含空白）一律替换成空格 → 压缩连续空白并去首尾。条目按 term 的 UTF-8 字节序排序，搜索按前缀/二分即可。
