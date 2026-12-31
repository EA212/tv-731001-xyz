# -*- coding: utf-8 -*-
"""
演员页数据集构建（只负责数据，不涉及前端）。

  输入  data/tmdb/merged/person_master.jsonl      5,284,237 行 / 12 字段
  输出  data/actors_page/v1/
          core.bin.gz     列表 + 筛选 + 排序 + 姓名（全量，浏览器本地用）
          search.bin.gz   姓名+别名 前缀搜索索引
          detail/NNN.bin.gz  256 片：完整生日 / 忌日 / 原始出生地 / 主页 / 别名
          bio/NNN.bin.gz     256 片：简介（截 800 字，按句号收口）
          manifest.json      格式说明书（前端解码唯一依据）
          stats.json         体积与覆盖率验收

  入包口径：有生日 ∪ 无生日但热度>1   ≈ 105,812 人
  行序：热度降序，同分按 id 升序（rank 即下标，游标翻页就是数组切片）

  跑法：  python scripts/build_actors.py            # 全量构建
          python scripts/build_actors.py --probe    # 只抽样 2 万行试跑
"""
import argparse
import gzip
import hashlib
import json
import os
import re
import struct
import sys
import time
import unicodedata
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from actors_country_map import canon_country, GENDER_CODE   # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "tmdb", "merged", "person_master.jsonl")
OUT = os.path.join(ROOT, "data", "actors_page", "v1")

VERSION = 1
SHARDS = 256          # detail/bio 分片数，路由 = person_id % 256
BIO_CAP = 800         # 静态包内简介上限（字符）

YEAR_MIN, YEAR_MAX = 1850, 2026   # 生日合法区间（2026=构建当天年份）
GENDER_NAME = ["not_specified", "male", "female", "non_binary"]
FLAG_BITS = {"adult": 1, "has_death": 2, "has_bio": 4, "has_alias": 8, "has_pob": 16,
             "has_homepage": 32}


# ---------------------------------------------------------------- 清洗工具
def uvar(v):
    out = bytearray()
    while True:
        x = v & 0x7F
        v >>= 7
        if v:
            out.append(x | 0x80)
        else:
            out.append(x)
            return bytes(out)


def parse_birth(b):
    """'1957-04-04' -> (year-1800, month, day)；非法/越界 -> (0,0,0)"""
    if not b or not isinstance(b, str):
        return 0, 0, 0
    m = re.match(r"\s*(\d{3,4})\s*-\s*(\d{1,2})\s*-\s*(\d{1,2})", b)
    if not m:
        m2 = re.match(r"\s*(\d{3,4})\s*-\s*(\d{1,2})\s*$", b)
        if m2:
            y, mo, d = int(m2.group(1)), int(m2.group(2)), 0
            return (y - 1800 if YEAR_MIN <= y <= YEAR_MAX else 0), (mo if 1 <= mo <= 12 else 0), 0
        return 0, 0, 0
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if not (YEAR_MIN <= y <= YEAR_MAX):
        return 0, 0, 0
    return y - 1800, (mo if 1 <= mo <= 12 else 0), (d if 1 <= d <= 31 else 0)


WIKI_NOISE = [
    re.compile(r"^\s*From Wikipedia, the free encyclopedia\s*", re.I),
    re.compile(r"\s*Description above from the Wikipedia article.*$", re.I | re.S),
    re.compile(r"\s*Click\s*\[?show\]?\s*to view the full text\.?\s*$", re.I),
    re.compile(r"\s*收起\s*$"),
]


def clean_bio(text):
    """去维基版权尾巴 + 压掉多余空行"""
    if not text:
        return ""
    s = text.replace("\r\n", "\n").replace("\r", "\n")
    for rx in WIKI_NOISE[:1]:
        s = rx.sub("", s)
    s = re.sub(r"\n{3,}", "\n\n", s).strip()
    return s


def cut_bio(s, cap):
    """按句号/问号/换行收口截断，返回 (文本, 是否截断)"""
    if len(s) <= cap:
        return s, False
    head = s[:cap]
    cut = -1
    for ch in (". ", "! ", "? ", "。", "！", "？", "\n"):
        j = head.rfind(ch)
        if j > cap * 0.45 and j > cut:
            cut = j + len(ch)
    if cut < 0:
        sp = head.rfind(" ")
        cut = sp if sp > cap * 0.6 else cap
    return head[:cut].strip(), True


def norm_term(s):
    """搜索键归一化：去重音、小写、只留字母数字和空格；CJK 原样保留"""
    if not s:
        return ""
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    out = [c.lower() if (c.isalnum() or c.isspace()) else " " for c in s]
    return " ".join("".join(out).split())


# ---------------------------------------------------------------- 读源
def load(probe):
    rows = []
    skipped = Counter()
    hot = []            # (popularity, id, 是否入包) —— 用于头部覆盖率体检
    n = 0
    with open(SRC, encoding="utf-8") as f:
        for line in f:
            n += 1
            if probe and n > probe:
                break
            o = json.loads(line)
            pop = o.get("popularity") or 0.0
            bd = o.get("birthday")
            nm = (o.get("name") or "").strip()
            if not nm:
                skipped["no_name"] += 1
                continue
            rich = bool(bd or o.get("place_of_birth") or o.get("biography")
                        or o.get("homepage"))
            if pop > 0.5:
                hot.append((pop, o.get("person_id"), rich))
            if not rich:
                skipped["thin"] += 1
                continue
            if not (0 < o.get("person_id", 0) < (1 << 24)):
                skipped["bad_id"] += 1
                continue
            aka = [a.strip() for a in (o.get("also_known_as") or []) if a and a.strip()]
            seen_a = set()
            aka = [a for a in aka if not (a in seen_a or seen_a.add(a))]
            rows.append({
                "id": o["person_id"], "name": nm,
                "gender": GENDER_CODE.get(o.get("gender"), 0),
                "adult": bool(o.get("adult")),
                "pop": float(pop), "bd_raw": bd or "", "dd_raw": o.get("deathday") or "",
                "pob": (o.get("place_of_birth") or "").strip(),
                "bio": clean_bio(o.get("biography") or ""),
                "aka": aka, "hp": (o.get("homepage") or "").strip(),
                "dept": (o.get("known_for_department") or "").strip(),
            })
    hot.sort(key=lambda x: -x[0])
    cover = {}
    for k in (500, 1000, 2000, 5000):
        top = hot[:k]
        cover[f"top{k}"] = sum(1 for x in top if x[2])
        cover[f"top{k}n"] = len(top)
    return rows, skipped, n, cover


# ---------------------------------------------------------------- 打包
# 头部：magic(4) + u16 ver + u16 header_size + u32 count
# 段表：每段 u32 offset(绝对) + u32 length + char name[256]  = 264 字节
HDR = 12
ENTRY = 264


class Blob:
    def __init__(self):
        self.buf = bytearray()
        self.secs = []

    def sec(self, name, data, desc=""):
        self.secs.append({"name": name, "offset": len(self.buf), "length": len(data),
                          "desc": desc})
        self.buf += data
        return self

    def build(self, magic, count):
        cnt = len(self.secs)
        hsize = HDR + cnt * ENTRY
        hdr = magic + struct.pack("<HHI", VERSION, hsize, count)
        for s in self.secs:
            hdr += struct.pack("<II", s["offset"] + hsize, s["length"])
            hdr += s["name"].encode()[:255].ljust(256, b"\0")
        assert hsize == len(hdr), (hsize, len(hdr))
        for s in self.secs:            # 偏移改成绝对位置，与 manifest 共用
            s["offset"] += hsize
        return hdr + bytes(self.buf)


def build(rows):
    rows.sort(key=lambda r: (-r["pop"], r["id"]))
    N = len(rows)
    for i, r in enumerate(rows):
        r["rank"] = i

    country_counts = Counter()
    dept_counts = Counter()
    for r in rows:
        c = canon_country(r["pob"])
        r["country"] = c
        if c:
            country_counts[c] += 1
        dept_counts[r["dept"] or "-"] += 1
    # 0 号永远是未知，其余按人数降序 -> u16 / u8 索引
    countries = [None] + [k for k, _ in country_counts.most_common()]
    cidx = {k: i for i, k in enumerate(countries)}
    depts = [""] + [k for k, _ in dept_counts.most_common() if k]
    didx = {k: i for i, k in enumerate(depts)}

    b = Blob()
    b.sec("ids", b"".join(bytes((r["id"] & 255, (r["id"] >> 8) & 255, (r["id"] >> 16) & 255)) for r in rows),
          "uint24 LE xN, TMDb person_id")
    b.sec("pop", b"".join(struct.pack("<f", r["pop"]) for r in rows), "float32 LE xN, 热度")
    gbits = bytearray((N + 1) // 2)
    for i, r in enumerate(rows):        # 4bit/人：偶数在下半字节，奇数在上半字节
        if r["gender"]:
            gbits[i >> 1] |= (r["gender"] & 15) << ((i & 1) * 4)
    b.sec("gender", bytes(gbits), "4bit xN: 偶数行低4位/奇数行高4位; 0未标注 1男 2女 3非二元")
    b.sec("flags", bytes((FLAG_BITS["adult"] if r["adult"] else 0)
                         | (FLAG_BITS["has_death"] if r["dd_raw"] else 0)
                         | (FLAG_BITS["has_bio"] if r["bio"] else 0)
                         | (FLAG_BITS["has_alias"] if r["aka"] else 0)
                         | (FLAG_BITS["has_pob"] if r["pob"] else 0)
                         | (FLAG_BITS["has_homepage"] if r["hp"] else 0) for r in rows), "uint8 xN 位标记")
    ymd = bytearray()
    for r in rows:
        y, m, d = parse_birth(r["bd_raw"])
        r["yoff"], r["mo"], r["dy"] = y, m, d
        ymd += bytes((y, m, d))
    b.sec("birth", bytes(ymd), "3B xN: 年-1800(0=未知), 月, 日")
    b.sec("country", b"".join(struct.pack("<H", cidx[r["country"]]) for r in rows), "uint16 LE xN, 国家表下标")
    b.sec("dept", bytes(didx.get(r["dept"], 0) for r in rows), "uint8 xN, 部门表下标")
    lens = bytearray()
    pool = []
    for r in rows:
        lens += uvar(len(r["name"]))
        pool.append(r["name"])
    b.sec("nameLens", bytes(lens), "uvarint xN, UTF-16 码元长度，累加得名字下标")
    b.sec("names", "\n".join(pool).encode("utf-8"), "名字池，按码元下标 slice")
    b.sec("countryDict", "\n".join(c or "" for c in countries).encode("utf-8"), "国家表 index0=未知")
    b.sec("deptDict", "\n".join(depts).encode("utf-8"), "部门表 index0=未知")
    core = b.build(b"ACT1", N)

    # ---- search.bin: 归一化 term -> rank
    terms = {}
    for r in rows:
        nk = norm_term(r["name"])
        if nk and nk.strip():
            terms.setdefault((nk, r["rank"]), 0)
        for a in r["aka"]:
            tk = norm_term(a)
            if tk and tk.strip() and (tk, r["rank"]) not in terms:
                terms[(tk, r["rank"])] = 1
    terms = {k: v for k, v in terms.items() if k[0]}
    items = sorted(terms.items(), key=lambda kv: (kv[0][0].encode("utf-8"), kv[0][1]))
    rec = bytearray()
    prev = b""
    first = {}
    for i, ((key, rank), is_alias) in enumerate(items):
        cp = ord(key[0])
        if cp not in first:
            first[cp] = i
        cur = key.encode("utf-8")
        j = 0
        while j < len(prev) and j < len(cur) and prev[j] == cur[j]:
            j += 1
        rec += uvar(j) + uvar(len(cur) - j) + cur[j:] + uvar((rank << 1) | is_alias)
        nxt = ord(items[i + 1][0][0][0]) if i + 1 < len(items) else -1
        if nxt != cp:
            rec += b"\xff"          # 首字符组结束标记
        prev = cur
    idx = bytearray()
    for cp in sorted(first):
        idx += uvar(cp) + uvar(first[cp])
    sb = Blob()
    sb.sec("terms", bytes(rec), "front-code: common uvarint, suffixLen uvarint, 后缀utf8, uvarint((rank<<1)|isAlias); 组末追加 0xFF")
    sb.sec("termDir", bytes(idx), "uvarint 码点 + uvarint 起始下标")
    sb.sec("termCnt", struct.pack("<I", len(items)), "term 总数")
    search = sb.build(b"ACT2", len(items))

    # ---- 分片
    det = [[] for _ in range(SHARDS)]
    bio = [[] for _ in range(SHARDS)]
    for r in rows:
        k = r["id"] % SHARDS
        det[k].append([r["rank"], r["id"], r["bd_raw"] or None, r["dd_raw"] or None,
                       r["pob"] or None, r["hp"] or None, r["aka"] or None])
        if r["bio"]:
            txt, tr = cut_bio(r["bio"], BIO_CAP)
            bio[k].append([r["rank"], r["id"], txt, 1 if tr else 0])

    os.makedirs(OUT, exist_ok=True)
    os.makedirs(os.path.join(OUT, "detail"), exist_ok=True)
    os.makedirs(os.path.join(OUT, "bio"), exist_ok=True)

    def gz(path, data, level=9):
        with open(path, "wb") as f:
            f.write(gzip.compress(data, level))
        return len(data)

    raw_core = gz(os.path.join(OUT, "core.bin.gz"), core)
    raw_search = gz(os.path.join(OUT, "search.bin.gz"), search)
    det_raw = bio_raw = 0
    det_sz = bio_sz = []
    for k in range(SHARDS):
        d = json.dumps(sorted(det[k]), ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        g = gzip.compress(d, 9)
        open(os.path.join(OUT, "detail", f"{k:03d}.bin.gz"), "wb").write(g)
        det_raw += len(d)
        det_sz.append(len(g))
        d = json.dumps(sorted(bio[k], key=lambda x: x[1]), ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        g = gzip.compress(d, 9)
        open(os.path.join(OUT, "bio", f"{k:03d}.bin.gz"), "wb").write(g)
        bio_raw += len(d)
        bio_sz.append(len(g))
    return dict(N=N, core=core, search=search, raw_core=raw_core, raw_search=raw_search,
                det_sz=det_sz, bio_sz=bio_sz, det_raw=det_raw, bio_raw=bio_raw,
                countries=countries, depts=depts, sections=b.secs, ssections=sb.secs,
                terms=len(items), det_n=sum(len(x) for x in det), bio_n=sum(len(x) for x in bio),
                country_counts=country_counts)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for ch in iter(lambda: f.read(1 << 20), b""):
            h.update(ch)
    return h.hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--probe", type=int, default=0, help="只读前 N 行（试跑）")
    args = ap.parse_args()
    t0 = time.time()
    rows, skipped, scanned, cover = load(args.probe or None)
    print(f"扫描 {scanned} 行，入包 {len(rows)} 行，剔除 {dict(skipped)}，耗时 {time.time()-t0:.0f}s")
    R = build(rows)
    sizes = {}

    def fsize(rel):
        p = os.path.join(OUT, rel)
        return os.path.getsize(p) if os.path.exists(p) else 0

    sizes["core.bin.gz"] = fsize("core.bin.gz")
    sizes["search.bin.gz"] = fsize("search.bin.gz")
    import brotli
    br_core = len(brotli.compress(R["core"], quality=11))
    br_search = len(brotli.compress(R["search"], quality=11))
    total = sizes["core.bin.gz"] + sizes["search.bin.gz"] + sum(R["det_sz"]) + sum(R["bio_sz"])
    manifest = {
        "kind": "actors-page-data", "version": VERSION,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "source": os.path.relpath(SRC, ROOT), "rows": R["N"], "scannedRows": scanned,
        "scopeRule": "有 生日/出生地/简介/主页 任一字段（全空壳不入包）",
        "rowOrder": "popularity 降序，同分 person_id 升序；rank == 数组下标",
        "sharding": {"count": SHARDS, "route": "person_id % 256", "pad": 3,
                     "detail": "detail/{i:03d}.bin.gz", "bio": "bio/{i:03d}.bin.gz"},
        "compression": {"ext": ".gz", "decode": "DecompressionStream('gzip') 或服务端 Content-Encoding"},
        "enums": {"gender": GENDER_NAME,
                  "flags": {k: v for k, v in FLAG_BITS.items()},
                  "countries": R["countries"][1:], "depts": R["depts"][1:],
                  "countryNote": "下标 0 = 未知；国家表按人数降序"},
        "core": {"bytes": len(R["core"]), "magic": "ACT1",
                 "sections": R["sections"],
                 "fields": [
                     {"name": "ids", "type": "uint24le", "len": "N", "desc": "TMDb person_id"},
                     {"name": "pop", "type": "float32le", "len": "N", "desc": "热度"},
                     {"name": "gender", "type": "bits3", "len": "N", "desc": "0未标注 1男 2女 3非二元"},
                     {"name": "flags", "type": "uint8", "len": "N", "desc": "位标记，见 enums.flags"},
                     {"name": "birth", "type": "uint8x3", "len": "N", "desc": "年-1800 / 月 / 日，0=未知"},
                     {"name": "country", "type": "uint16le", "len": "N", "desc": "国家表下标"},
                     {"name": "dept", "type": "uint8", "len": "N", "desc": "部门表下标"},
                     {"name": "nameLens", "type": "uvarint", "len": "N", "desc": "名字 UTF-16 长度"},
                     {"name": "names", "type": "utf8", "len": "-", "desc": "名字池"},
                     {"name": "countryDict", "type": "utf8-lines", "len": "-", "desc": "下标0=未知"},
                     {"name": "deptDict", "type": "utf8-lines", "len": "-", "desc": "下标0=未知"}]},
        "search": {"bytes": len(R["search"]), "magic": "ACT2", "terms": R["terms"],
                   "sections": R["ssections"],
                   "record": "uvarint common + uvarint suffixLen + suffix utf8 + uvarint((rank<<1)|isAlias)",
                   "groupEnd": "每个首字符组的最后一条记录后插 0xFF"},
        "detailRecord": "[rank, id, birthday, deathday, placeOfBirth, homepage, aliases]",
        "bioRecord": "[rank, id, text, truncated]",
        "bioCap": BIO_CAP, "yearClamp": [YEAR_MIN, YEAR_MAX],
        "files": sizes,
        "deploy": {"immutable": "/*.bin.gz -> Cache-Control: public, max-age=31536000, immutable",
                   "manifest": "manifest.json -> no-cache",
                   "brotli": f"若主机能给 .bin 打 Content-Encoding: br，core 原始 {len(R['core'])/1e6:.2f}MB -> {br_core/1e6:.2f}MB"},
    }
    json.dump(manifest, open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
    top = R["country_counts"].most_common(80)
    pob_total = sum(R["country_counts"].values())
    stats = {
        "rows": R["N"], "scanned": scanned, "skipped": dict(skipped),
        "topPopularityCoverage": cover,
        "gender": dict(Counter(r["gender"] for r in rows)),
        "adult": sum(1 for r in rows if r["adult"]),
        "deptTop": Counter(r["dept"] or "未知" for r in rows).most_common(25),
        "country": {"mapped": pob_total, "withPob": sum(1 for r in rows if r["pob"]),
                    "coverage": round(pob_total / max(1, sum(1 for r in rows if r["pob"])), 4),
                    "distinct": len(R["country_counts"]),
                    "top": top,
                    "top60Share": round(sum(v for _, v in top[:60]) / max(1, pob_total), 4)},
        "birth": {"valid": sum(1 for r in rows if r["yoff"]), "raw": sum(1 for r in rows if r["bd_raw"]),
                  "clamped": sum(1 for r in rows if r["bd_raw"]) - sum(1 for r in rows if r["yoff"])},
        "bio": {"count": R["bio_n"], "raw": R["bio_raw"], "gz": sum(R["bio_sz"]),
                "avgShard": round(sum(R["bio_sz"]) / SHARDS / 1024, 1),
                "maxShard": max(R["bio_sz"])},
        "detail": {"count": R["det_n"], "raw": R["det_raw"], "gz": sum(R["det_sz"]),
                   "avgShard": round(sum(R["det_sz"]) / SHARDS / 1024, 1),
                   "maxShard": max(R["det_sz"])},
        "search": {"terms": R["terms"], "raw": len(R["search"]),
                   "gz": sizes["search.bin.gz"], "brotli": br_search},
        "core": {"raw": len(R["core"]), "gz": sizes["core.bin.gz"], "brotli": br_core},
        "totals": {"staticGz": total, "staticGzMB": round(total / 1e6, 2),
                   "eagerGzMB": round((sizes["core.bin.gz"] + sizes["search.bin.gz"]) / 1e6, 2)},
        "sha256": {f: sha256(os.path.join(OUT, f)) for f in
                   ["core.bin.gz", "search.bin.gz", "detail/000.bin.gz", "bio/000.bin.gz"]},
    }
    json.dump(stats, open(os.path.join(OUT, "stats.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
    print(json.dumps(stats["totals"], ensure_ascii=False))
    print("core", stats["core"], "\nsearch", stats["search"], "\ndetail", stats["detail"],
          "\nbio", stats["bio"], "\ncountry", {k: v for k, v in stats["country"].items() if k != "top"})
    print("总计耗时 %.0fs" % (time.time() - t0))


if __name__ == "__main__":
    main()
