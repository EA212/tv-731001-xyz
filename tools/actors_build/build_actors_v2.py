# -*- coding: utf-8 -*-
"""演员页数据包 v2 构建脚本（列式 + rANS 熵编码 + 传输层 brotli）。

与 v1 的区别：
  * 行序统一为 person_id 升序；rank 不落盘，由 (pop_tier 降序, person_id 升序) 派生
  * 删掉 flags / country / rank 等冗余列（country 挂在出生地字典词条上）
  * 联合状态码 (gender, dept, adult) 57 种，rANS 编码
  * 热度只保留 9 个档位（不再存 float32）
  * 生日/忌日 year/month/day 各流 rANS（年份不再截断 1800）
  * 文本列各自独立 brotli 流，按访问时机拆文件：core/names（首屏）、aliases（搜索）、detail/bio（详情）
输出：public/actors/v1/{core.br,names.br,aliases.br,detail.br,bio.br,manifest.json,stats.json}
"""
import os
import sys
import json
import re
import time
import math
import struct
import hashlib
import argparse
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = HERE
while not os.path.exists(os.path.join(ROOT, "package.json")) and os.path.dirname(ROOT) != ROOT:
    ROOT = os.path.dirname(ROOT)
sys.path.insert(0, HERE)
import brotli  # noqa: E402
from actors_country_map import canon_country, GENDER_CODE  # noqa: E402

SRC = os.path.join(ROOT, "data", "tmdb", "merged", "person_master.jsonl")
OUT = os.path.join(ROOT, "public", "actors", "v1")
VERSION = 2
BIO_CAP = 800
MAGIC = b"ACV2"

# ---- rANS 参数（与原型一致，roundtrip 已验证）
RANS_L = 1 << 23
SCALE = 15
M = 1 << SCALE

# ---- 热度档位：0=无热度；1..8 对应区间
POP_EDGES = [0.25, 0.5, 1, 2, 5, 10, 20]
POP_LABELS = ["无", "极低", "低", "中低", "中", "高", "很高", "超高", "顶级"]

GENDER_NAME = ["not_specified", "male", "female", "non_binary"]

# ---------------------------------------------------------------- 文本清洗（内联，保证本目录自包含）
WIKI_NOISE = [
    re.compile(r"^\s*From Wikipedia, the free encyclopedia\s*", re.I),
]


def clean_bio(text):
    """去维基版权头 + 压掉多余空行"""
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


# ---------------------------------------------------------------- varint / rANS
def uvar(v):
    out = bytearray()
    while True:
        b = v & 0x7F
        v >>= 7
        if v:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def read_uvar(buf, pos):
    r = 0
    s = 0
    while True:
        b = buf[pos]
        pos += 1
        r |= (b & 0x7F) << s
        if b < 0x80:
            return r, pos
        s += 7


def rans_encode(syms):
    if not syms:                      # 空列：仅写 k=0
        return b"", {}, {}
    cnt = Counter(syms)
    total = len(syms)
    ks = sorted(cnt)
    if len(ks) > M:
        raise ValueError("alphabet too large: %d" % len(ks))
    f = {k: max(1, (cnt[k] * M) // total) for k in ks}
    diff = M - sum(f.values())
    if diff > 0:
        f[ks[0]] += diff
    elif diff < 0:
        order = sorted(ks, key=lambda k: -f[k])
        i = 0
        while diff < 0:
            k = order[i % len(order)]
            d = min(-diff, f[k] - 1)
            if d > 0:
                f[k] -= d
                diff += d
            i += 1
    cum = {}
    c = 0
    for k in ks:
        cum[k] = c
        c += f[k]
    x = RANS_L
    out = bytearray()
    for s in reversed(syms):
        fs = f[s]
        x_max = ((RANS_L >> SCALE) << 8) * fs
        while x >= x_max:
            out.append(x & 0xFF)
            x >>= 8
        x = ((x // fs) << SCALE) + (x % fs) + cum[s]
    for _ in range(4):
        out.append(x & 0xFF)
        x >>= 8
    return bytes(reversed(out)), f, cum


def rans_decode(data, f, cum, n):
    lookup = [0] * M
    for s, c in cum.items():
        for i in range(c, c + f[s]):
            lookup[i] = s
    x = int.from_bytes(data[:4], "big")
    pos = 4
    out = [0] * n
    for i in range(n):
        slot = x & (M - 1)
        s = lookup[slot]
        out[i] = s
        x = f[s] * (x >> SCALE) + slot - cum[s]
        while x < RANS_L:
            x = (x << 8) | data[pos]
            pos += 1
    if pos != len(data):
        raise ValueError("rans trailing bytes %d != %d" % (pos, len(data)))
    return out


def rans_pack(syms):
    """section 载荷 = uvarint k, k×(uvarint sym, uvarint freq), 其后为 rANS 字节流；空列只写 uvarint 0"""
    data, f, cum = rans_encode(syms)
    if not syms:
        return uvar(0)
    h = bytearray(uvar(len(f)))
    for k in sorted(f):
        h += uvar(k) + uvar(f[k])
    return bytes(h) + data


def rans_unpack(payload, n):
    if n == 0:
        return []
    pos = 0
    k, pos = read_uvar(payload, pos)
    f = {}
    for _ in range(k):
        s, pos = read_uvar(payload, pos)
        fr, pos = read_uvar(payload, pos)
        f[s] = fr
    cum = {}
    c = 0
    for s in sorted(f):
        cum[s] = c
        c += f[s]
    if c != M:
        raise ValueError("freq sum %d != M" % c)
    return rans_decode(payload[pos:], f, cum, n)


# ---------------------------------------------------------------- 容器
def container(sections):
    """magic(4) + u32 headerLen + header JSON + payload；sections=[(name, bytes)]"""
    hdr = []
    payload = bytearray()
    for name, data in sections:
        hdr.append({"name": name, "offset": len(payload), "length": len(data)})
        payload += data
    h = json.dumps({"sections": hdr}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return MAGIC + struct.pack("<I", len(h)) + h + bytes(payload)


def parse_container(buf):
    if buf[:4] != MAGIC:
        raise ValueError("bad magic %r" % buf[:4])
    hlen = struct.unpack("<I", buf[4:8])[0]
    hdr = json.loads(buf[8:8 + hlen].decode("utf-8"))
    base = 8 + hlen
    out = {}
    for s in hdr["sections"]:
        out[s["name"]] = buf[base + s["offset"]: base + s["offset"] + s["length"]]
    return out


def br_compress(data):
    return brotli.compress(data, quality=11, lgwin=24)


def sha256(b):
    return hashlib.sha256(b).hexdigest()


# ---------------------------------------------------------------- 读源
def load_rows(probe=None):
    rows = []
    skipped = Counter()
    bad_lines = 0
    n = 0
    with open(SRC, encoding="utf-8-sig", errors="replace") as f:   # 容忍 Windows 记事本 BOM
        for line in f:
            n += 1
            if probe and n > probe:
                break
            try:
                o = json.loads(line)
            except Exception:
                bad_lines += 1
                continue
            pop = o.get("popularity") or 0.0
            bd = o.get("birthday")
            nm = (o.get("name") or "").strip()
            if not nm:
                skipped["no_name"] += 1
                continue
            if not (bd or o.get("place_of_birth") or o.get("biography") or o.get("homepage")):
                skipped["thin"] += 1
                continue
            pid = o.get("person_id", 0)
            if not (0 < pid < (1 << 24)):
                skipped["bad_id"] += 1
                continue
            aka = []
            seen = set()
            for a in (o.get("also_known_as") or []):
                a = (a or "").strip()
                if a and a not in seen:
                    seen.add(a)
                    aka.append(a)
            rows.append({
                "id": pid, "name": nm,
                "gender": GENDER_CODE.get(o.get("gender"), 0),
                "adult": bool(o.get("adult")),
                "pop": float(pop),
                "bd_raw": (bd or "").strip(),
                "dd_raw": (o.get("deathday") or "").strip(),
                "pob": (o.get("place_of_birth") or "").strip(),
                "bio": clean_bio(o.get("biography") or ""),
                "aka": aka,
                "hp": (o.get("homepage") or "").strip(),
                "dept": (o.get("known_for_department") or "").strip(),
            })
    rows.sort(key=lambda r: r["id"])
    return rows, skipped, n, bad_lines


DATE_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")


def pop_tier(p):
    if p <= 0:
        return 0
    for i, e in enumerate(POP_EDGES):
        if p < e:
            return i + 1
    return len(POP_EDGES) + 1


def sanitize(s):
    return s.replace("\r", " ").replace("\n", " ")


def delta_varints(idxs):
    out = bytearray()
    prev = 0
    for i in idxs:
        out += uvar(i - prev)
        prev = i
    return bytes(out)


def read_delta_varints(buf, n):
    out = []
    pos = 0
    prev = 0
    for _ in range(n):
        d, pos = read_uvar(buf, pos)
        prev += d
        out.append(prev)
    assert pos == len(buf)
    return out


# ---------------------------------------------------------------- 构建
def build(rows, scanned, bad_lines, skipped):
    N = len(rows)
    ids = [r["id"] for r in rows]
    assert len(set(ids)) == N, "duplicate person_id"

    # 1) 联合状态 state = (gender, dept, adult)
    state_keys = sorted(set((r["gender"], r["dept"] or "-", bool(r["adult"])) for r in rows),
                        key=lambda s: (-sum(1 for r in rows if (r["gender"], r["dept"] or "-", bool(r["adult"])) == s), s))
    sidx = {k: i for i, k in enumerate(state_keys)}
    state_syms = [sidx[(r["gender"], r["dept"] or "-", bool(r["adult"]))] for r in rows]

    # 2) id 差值
    gaps = [ids[i] - ids[i - 1] for i in range(1, N)]

    # 3) 热度档位
    tiers = [pop_tier(r["pop"]) for r in rows]

    # 4) 生日 / 忌日
    bd_has, bd_y, bd_m, bd_d = [], [], [], []
    dd_has, dd_y, dd_m, dd_d = [], [], [], []
    bd_bad, dd_bad = [], []          # 非法日期原文（极少数）原样存进 meta，不丢弃
    for ri, r in enumerate(rows):
        b = r["bd_raw"]
        m = DATE_RE.match(b) if b else None
        if m:
            bd_y.append(int(m.group(1)))
            bd_m.append(int(m.group(2)))
            bd_d.append(int(m.group(3)))
            bd_has.append(1)
        else:
            bd_has.append(0)
            if b:
                bd_bad.append([ri, b])
        d = r["dd_raw"]
        m = DATE_RE.match(d) if d else None
        if m:
            dd_y.append(int(m.group(1)))
            dd_m.append(int(m.group(2)))
            dd_d.append(int(m.group(3)))
            dd_has.append(1)
        else:
            dd_has.append(0)
            if d:
                dd_bad.append([ri, d])
    if bd_y:
        assert min(bd_y) >= 1300 and max(bd_y) <= 2026

    # 5) 出生地：整串字典（频次降序，0=空）+ 每词条国家
    pob_cnt = Counter(r["pob"] for r in rows if r["pob"])
    pob_words = [k for k, _ in pob_cnt.most_common()]
    pob_list = [""] + [sanitize(w) for w in pob_words]
    for w in pob_words:
        assert "\n" not in w
    pob_idx = {k: i for i, k in enumerate(pob_list)}
    pob_syms = [pob_idx[sanitize(r["pob"])] if r["pob"] else 0 for r in rows]
    pob_country_raw = [canon_country(w) or "" for w in pob_words]
    countries = sorted(set(pob_country_raw))
    if "" not in countries:
        countries = [""] + countries
    else:
        countries = [""] + [c for c in countries if c]
    cid = {c: i for i, c in enumerate(countries)}
    assert len(countries) <= 256
    pob_country = bytes(cid[c] for c in pob_country_raw)

    # 6) 主页
    hp_idx = [i for i, r in enumerate(rows) if r["hp"]]
    hp_pool = "\n".join(sanitize(r["hp"]) for r in rows if r["hp"]).encode("utf-8")

    # 7) 姓名
    for r in rows:
        assert "\n" not in r["name"] and "\r" not in r["name"]
    names_pool = "\n".join(r["name"] for r in rows).encode("utf-8")

    # 8) 别名
    aka_counts = [len(r["aka"]) for r in rows]
    aka_all = [a for r in rows for a in r["aka"]]
    for a in aka_all:
        assert "\n" not in a and "\r" not in a
    alias_pool = "\n".join(aka_all).encode("utf-8")

    # 9) bio
    bio_idx = [i for i, r in enumerate(rows) if r["bio"]]
    bio_meta = []
    bio_texts = []
    for i in bio_idx:
        t, tr = cut_bio(rows[i]["bio"], BIO_CAP)
        bio_meta.append(len(t.encode("utf-8")))
        bio_texts.append(t)
    bio_pool = "".join(bio_texts).encode("utf-8")
    assert sum(bio_meta) == len(bio_pool)

    # ---------------- core.br 容器
    core_meta = {
        "v": VERSION, "n": N, "rowOrder": "person_id asc", "firstId": ids[0],
        "genderNames": GENDER_NAME,
        "states": [{"gender": s[0], "dept": s[1], "adult": 1 if s[2] else 0} for s in state_keys],
        "popTiers": {"edges": POP_EDGES, "labels": POP_LABELS,
                     "rule": "pop<=0 -> 0; 否则 edges[i-1] <= pop < edges[i] -> i (i=1..8)"},
        "countries": countries,
        "pobCount": len(pob_words),
        "hpCount": len(hp_idx),
        "bdRawExceptions": bd_bad,
        "ddRawExceptions": dd_bad,
    }
    core_sections = [
        ("meta", json.dumps(core_meta, ensure_ascii=False, separators=(",", ":")).encode("utf-8")),
        ("state", rans_pack(state_syms)),
        ("idGaps", b"".join(uvar(g) for g in gaps)),
        ("popTier", rans_pack(tiers)),
        ("bdHas", rans_pack(bd_has)), ("bdYear", rans_pack(bd_y)),
        ("bdMonth", rans_pack(bd_m)), ("bdDay", rans_pack(bd_d)),
        ("ddHas", rans_pack(dd_has)), ("ddYear", rans_pack(dd_y)),
        ("ddMonth", rans_pack(dd_m)), ("ddDay", rans_pack(dd_d)),
        ("pobIndex", rans_pack(pob_syms)),
        ("pobCountry", pob_country),
        ("akaCount", rans_pack(aka_counts)),
    ]
    core_bin = container(core_sections)

    # ---------------- aliases / names：纯文本池
    names_bin = names_pool
    aliases_bin = alias_pool

    # ---------------- detail.br 容器
    detail_meta = {"pobCount": len(pob_words), "hpCount": len(hp_idx),
                   "bioCount": len(bio_idx), "bioCap": BIO_CAP,
                   "pobDict": "按行分隔，第 i 行对应 pobIndex=i+1；pobIndex=0 表示空"}
    detail_sections = [
        ("meta", json.dumps(detail_meta, ensure_ascii=False, separators=(",", ":")).encode("utf-8")),
        ("pobDict", "\n".join(pob_list[1:]).encode("utf-8")),
        ("hpPool", hp_pool),
        ("hpOwners", delta_varints(hp_idx)),
        ("bioOwners", delta_varints(bio_idx)),
        ("bioLens", b"".join(uvar(x) for x in bio_meta)),
    ]
    detail_bin = container(detail_sections)

    # ---------------- bio.br：纯文本拼接
    bio_bin = bio_pool

    blobs = {
        "core.br": br_compress(core_bin),
        "names.br": br_compress(names_bin),
        "aliases.br": br_compress(aliases_bin),
        "detail.br": br_compress(detail_bin),
        "bio.br": br_compress(bio_bin),
    }
    info = {"rows": N, "scanned": scanned, "badLines": bad_lines, "skipped": dict(skipped),
            "pobWords": len(pob_words), "hpCount": len(hp_idx), "bioCount": len(bio_idx),
            "aliasCount": len(aka_all), "countries": countries,
            "rawSizes": {"core": len(core_bin), "names": len(names_bin), "aliases": len(aliases_bin),
                         "detail": len(detail_bin), "bio": len(bio_bin)},
            "sections": {n: len(d) for n, d in core_sections},
            "detailSections": {n: len(d) for n, d in detail_sections},
            "tierHist": sorted(Counter(tiers).items()),
            "stateCount": len(state_keys)}
    return blobs, info


# ---------------------------------------------------------------- 从磁盘回读校验
def verify(rows, outdir):
    def rd(name):
        return brotli.decompress(open(os.path.join(outdir, name), "rb").read())
    N = len(rows)
    core = parse_container(rd("core.br"))
    meta = json.loads(core["meta"].decode("utf-8"))
    assert meta["n"] == N
    states = rans_unpack(core["state"], N)
    gaps_buf = core["idGaps"]
    pos = 0
    ids = [meta["firstId"]]
    for _ in range(N - 1):
        g, pos = read_uvar(gaps_buf, pos)
        ids.append(ids[-1] + g)
    assert pos == len(gaps_buf)
    assert ids == [r["id"] for r in rows]
    tiers = rans_unpack(core["popTier"], N)
    assert [pop_tier(r["pop"]) for r in rows] == tiers
    st = meta["states"]
    for i, r in enumerate(rows):
        s = st[states[i]]
        assert (s["gender"], s["dept"], bool(s["adult"])) == (r["gender"], r["dept"] or "-", r["adult"])
    bd_has = rans_unpack(core["bdHas"], N)
    nb = sum(bd_has)
    bd_y = rans_unpack(core["bdYear"], nb)
    bd_m = rans_unpack(core["bdMonth"], nb)
    bd_d = rans_unpack(core["bdDay"], nb)
    bd_bad = {i: s for i, s in meta.get("bdRawExceptions", [])}
    k = 0
    for i, r in enumerate(rows):
        if bd_has[i]:
            assert "%04d-%02d-%02d" % (bd_y[k], bd_m[k], bd_d[k]) == r["bd_raw"], (r["bd_raw"],)
            k += 1
        else:
            assert r["bd_raw"] == bd_bad.get(i, ""), r["bd_raw"]
    dd_has = rans_unpack(core["ddHas"], N)
    nd = sum(dd_has)
    dd_y = rans_unpack(core["ddYear"], nd)
    dd_m = rans_unpack(core["ddMonth"], nd)
    dd_d = rans_unpack(core["ddDay"], nd)
    dd_bad = {i: s for i, s in meta.get("ddRawExceptions", [])}
    k = 0
    for i, r in enumerate(rows):
        if dd_has[i]:
            assert "%04d-%02d-%02d" % (dd_y[k], dd_m[k], dd_d[k]) == r["dd_raw"]
            k += 1
        else:
            assert r["dd_raw"] == dd_bad.get(i, ""), r["dd_raw"]
    pob_syms = rans_unpack(core["pobIndex"], N)
    pob_country = core["pobCountry"]
    countries = meta["countries"]

    detail = parse_container(rd("detail.br"))
    pob_lines = detail["pobDict"].decode("utf-8").split("\n")
    assert len(pob_lines) == meta["pobCount"]
    for i, r in enumerate(rows):
        idx = pob_syms[i]
        got = "" if idx == 0 else pob_lines[idx - 1]
        assert got == sanitize(r["pob"]), (got, r["pob"])
        gotc = "" if idx == 0 else countries[pob_country[idx - 1]]
        assert gotc == (canon_country(r["pob"]) or "")
    hp_pool = detail["hpPool"].decode("utf-8").split("\n") if meta["hpCount"] else []
    hp_idx = read_delta_varints(detail["hpOwners"], meta["hpCount"])
    assert len(hp_idx) == len(hp_pool)
    for j, i in enumerate(hp_idx):
        assert hp_pool[j] == sanitize(rows[i]["hp"])

    names = rd("names.br").decode("utf-8").split("\n")
    assert len(names) == N and all(names[i] == rows[i]["name"] for i in range(N))

    aka_cnt = rans_unpack(core["akaCount"], N)
    alias_pool = rd("aliases.br").decode("utf-8").split("\n") if sum(aka_cnt) else []
    k = 0
    for i, r in enumerate(rows):
        got = alias_pool[k:k + aka_cnt[i]]
        assert got == r["aka"], (got, r["aka"])
        k += aka_cnt[i]
    assert k == len(alias_pool)

    bio_cnt = json.loads(detail["meta"].decode("utf-8"))["bioCount"]
    bio_idx = read_delta_varints(detail["bioOwners"], bio_cnt)
    lens_buf = detail["bioLens"]
    lens = []
    pos = 0
    for _ in range(bio_cnt):
        v, pos = read_uvar(lens_buf, pos)
        lens.append(v)
    assert pos == len(lens_buf)
    bpool_bytes = rd("bio.br")
    off = 0
    for j, i in enumerate(bio_idx):
        seg = bpool_bytes[off:off + lens[j]].decode("utf-8")
        exp, _ = cut_bio(rows[i]["bio"], BIO_CAP)
        assert seg == exp, (i, seg[:40], exp[:40])
        off += lens[j]
    assert off == len(bpool_bytes)
    assert bio_idx == [i for i, r in enumerate(rows) if r["bio"]]
    return True


def write_manifest(outdir, blobs, info, elapsed):
    N = info["rows"]

    def finfo(name, desc, lazy):
        b = blobs[name]
        return {"file": name, "bytes": len(b), "sha256": sha256(b), "enc": "br", "desc": desc, "when": lazy}

    manifest = {
        "kind": "actors-page-data", "version": VERSION,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "source": "data/tmdb/merged/person_master.jsonl",
        "rows": N,
        "scopeRule": "有 生日/出生地/简介/主页 任一字段即入包",
        "rowOrder": "person_id 升序（数组下标；无 rank 列）",
        "rankDerivation": "rank = 按 (popTier 降序, person_id 升序) 排序后的位置；前端一次排序即可还原热度榜",
        "transport": {
            "encoding": "br",
            "note": "五个 .br 文件必须带响应头 Content-Encoding: br 静态直出（edgeone.json headers，规则 /actors/v1/*.br）；浏览器原生解码，不依赖 DecompressionStream（iOS 15.5 / 旧安卓 WebView 兼容）；manifest.json / stats.json 不带该头",
        },
        "loadPlan": {
            "eager": ["core.br", "names.br"],
            "onSearch": ["aliases.br"],
            "onDetail": ["detail.br", "bio.br"],
        },
        "files": [
            finfo("core.br", "数值/分类列 + 字典（rANS 流 + varint），容器 ACV2，brotli 外层", "eager"),
            finfo("names.br", "姓名池：N 个姓名以 \\n 连接，行序=person_id 升序", "eager"),
            finfo("aliases.br", "别名池：所有别名以 \\n 连接，按行序展开；每行个数见 core 的 akaCount", "onSearch"),
            finfo("detail.br", "详情文本列容器：pobDict / hpPool / hpOwners / bioOwners / bioLens", "onDetail"),
            finfo("bio.br", "简介纯文本拼接（无分隔符），第 i 段长度见 detail.br 的 bioLens", "onDetail"),
        ],
        "container": {
            "layout": "magic(4B='ACV2') + u32LE headerLen + headerJSON(UTF-8) + payload",
            "headerJSON": "{sections:[{name,offset,length}]}，offset 相对 payload 起点",
        },
        "rans": {
            "scale": SCALE, "M": M, "L": RANS_L, "renorm": "byte",
            "sectionLayout": "uvarint k, 之后 k 组 (uvarint sym, uvarint freq)，再之后为 rANS 字节流",
            "decode": "x=be_uint32(data[0:4]); pos=4; for i in 0..n-1: slot=x&(M-1); s=lookup[slot]; out[i]=s; x=f[s]*(x>>15)+slot-cum[s]; while x<L: x=(x<<8)|data[pos++]; lookup=M 长数组（按 cum 升序展开 freq）",
            "note": "所有符号为非负整数；freq 之和恒为 M；rANS 字节流按编码逆序存放，解码从前往后",
        },
        "core": {
            "sections": {
                "meta": "JSON：n, firstId, genderNames, states[{gender,dept,adult}], popTiers{edges,labels}, countries[0]=未知, pobCount, hpCount",
                "state": "rANS N 符号：下标→states[]，即 (gender, dept, adult) 联合状态，共 %d 种" % info["stateCount"],
                "idGaps": "uvarint ×(N-1)：相邻 person_id 差值，id[0]=meta.firstId",
                "popTier": "rANS N 符号：0=无热度；1..8 见 meta.popTiers",
                "bdHas/bdYear/bdMonth/bdDay": "bdHas rANS N 符号；其余 rANS 仅对有生日者（年不截断，1300..2026）；无法解析的原始日期串见 meta.bdRawExceptions [[row,raw]]",
                "ddHas/ddYear/ddMonth/ddDay": "同上，仅对有忌日者；无法解析的原始串见 meta.ddRawExceptions [[row,raw]]",
                "pobIndex": "rANS N 符号：0=无出生地；i→detail.br 的 pobDict 第 i-1 行",
                "pobCountry": "uint8 ×pobCount：每个出生地词条的国家下标（meta.countries），每行 0 bit",
                "akaCount": "rANS N 符号：每行别名个数，决定在 aliases.br 池中的切片",
            }
        },
        "detail": {
            "sections": {
                "meta": "JSON：pobCount, hpCount, bioCount, bioCap",
                "pobDict": "UTF-8 文本，\\n 分行（按人数降序），第 i 行对应 pobIndex=i+1",
                "hpPool": "UTF-8 文本，\\n 分行，共 hpCount 条",
                "hpOwners": "uvarint 差值：hpPool 第 j 条所属行号（升序）",
                "bioOwners": "uvarint 差值：bio 第 j 段所属行号（升序）",
                "bioLens": "uvarint ×bioCount：每段 bio 的 UTF-8 字节长度（按 bio.br 字节切片）",
            }
        },
        "search": {
            "derived": True, "indexBytes": 0,
            "rule": "term = norm(name) ∪ norm(alias)（NFKD 去组合符 → 小写 → 非字母数字转空格 → 压缩空白，规则见 tools/actors_build/README.md）；条目按 term 的 UTF-8 字节序排序，value=(行下标, 是否别名)；可按首字符/前缀二分",
            "note": "不落盘索引：首次搜索时由 names.br + aliases.br 运行时构建；如需省 CPU 可后续增补预建索引文件",
        },
        "enums": {"gender": GENDER_NAME, "popTiers": {"edges": POP_EDGES, "labels": POP_LABELS},
                  "countries": info["countries"]},
        "buildSeconds": round(elapsed, 1),
    }
    json.dump(manifest, open(os.path.join(outdir, "manifest.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)


def main():
    global SRC
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=SRC, help="输入 JSONL 路径（默认 data/tmdb/merged/person_master.jsonl）")
    ap.add_argument("--probe", type=int, default=0)
    ap.add_argument("--out", default=OUT)
    ap.add_argument("--no-verify", action="store_true")
    args = ap.parse_args()
    SRC = os.path.abspath(args.src)
    t0 = time.time()
    rows, skipped, scanned, bad_lines = load_rows(args.probe or None)
    print("扫描 %d 行（损坏 %d），入包 %d 行，剔除 %s" % (scanned, bad_lines, len(rows), dict(skipped)), flush=True)
    blobs, info = build(rows, scanned, bad_lines, skipped)
    os.makedirs(args.out, exist_ok=True)
    for name, b in blobs.items():
        with open(os.path.join(args.out, name), "wb") as f:
            f.write(b)
        print("  %-12s %9.1f KB  (raw %9.1f KB)" % (name, len(b) / 1024, info["rawSizes"][name.rsplit(".", 1)[0]] / 1024), flush=True)
    total = sum(len(b) for b in blobs.values())
    print("  合计 %.2f MB" % (total / 1e6), flush=True)
    ok = True
    if not args.no_verify:
        t1 = time.time()
        ok = verify(rows, args.out)
        print("回读校验:", "PASS" if ok else "FAIL", "(%.0fs)" % (time.time() - t1), flush=True)
    elapsed = time.time() - t0
    write_manifest(args.out, blobs, info, elapsed)
    stats = {
        "version": VERSION, "rows": info["rows"], "scanned": info["scanned"],
        "badSourceLines": info["badLines"], "skipped": info["skipped"],
        "counts": {"pobWords": info["pobWords"], "homepage": info["hpCount"],
                   "bio": info["bioCount"], "aliases": info["aliasCount"],
                   "states": info["stateCount"], "countries": len(info["countries"]) - 1},
        "popTierHistogram": [list(x) for x in info["tierHist"]],
        "files": {k: {"bytes": len(v), "sha256": sha256(v)} for k, v in blobs.items()},
        "totalBytes": total, "totalMB": round(total / 1e6, 2),
        "eagerMB": round((len(blobs["core.br"]) + len(blobs["names.br"])) / 1e6, 2),
        "searchAddMB": round(len(blobs["aliases.br"]) / 1e6, 2),
        "detailAddMB": round((len(blobs["detail.br"]) + len(blobs["bio.br"])) / 1e6, 2),
        "coreRawSections": info["sections"], "detailRawSections": info["detailSections"],
        "verified": bool(ok), "buildSeconds": round(elapsed, 1),
    }
    json.dump(stats, open(os.path.join(args.out, "stats.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps({k: stats[k] for k in ("totalMB", "eagerMB", "searchAddMB", "detailAddMB", "verified")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
