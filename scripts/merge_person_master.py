# -*- coding: utf-8 -*-
"""
Merge TMDb person data from 4 sources into one 12-field master table (JSONL).

Sources (data/tmdb/):
  A  person_ids_12_30_2026.json.gz        TMDb official daily export, non-adult (5,140,386)
  B  adult_person_ids_12_30_2026.json.gz  TMDb official daily export, adult     (141,941)
  D  shahid-mirror/tmdb.db                people 135,089 (+ credit/movie L2, not merged here)
  E  tmdb-people-image/data/*.parquet     116,403 (image column skipped)

Output: data/tmdb/merged/person_master.jsonl  (5,284,237 rows expected)

Rules (agreed with user):
  person_id    A/B backbone id; D/E aligned by id
  name         A/B official name; outside-directory people: D.name > E.name
  also_known_as union of ALL name variants (A/B name, D.name, E.name, parsed D.alias,
               parsed E.aka), trimmed, exact-deduped, primary name removed
  adult        A/B flag OR D.is_adult OR E.adult  (any adult -> true)
  popularity   A/B only; outside-directory people fall back to E.popularity (stale but accepted)
  birthday     E first, D fallback
  deathday     E only
  gender       E int mapped first, D text mapped fallback -> enum
  place_of_birth / biography  E first, D fallback
  homepage / known_for_department  E only
Excluded by user: image bytes, imdb_id, profile_path, L2 filmography.
"""
import gzip, json, sqlite3, os, sys, io, ast, glob, re
import pyarrow.parquet as pq

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

BASE = r'C:\Users\Administrator\Documents\Trae-CN\temp_20261221_02'
T = os.path.join(BASE, 'data', 'tmdb')
OUTDIR = os.path.join(T, 'merged')
os.makedirs(OUTDIR, exist_ok=True)
OUT = os.path.join(OUTDIR, 'person_master.jsonl')

GENDER_INT = {0: 'not_specified', 1: 'female', 2: 'male', 3: 'non_binary'}
GENDER_TEXT = {'not specified': 'not_specified', 'female': 'female',
               'male': 'male', 'non-binary': 'non_binary'}

def nz(v):
    if v is None:
        return None
    if isinstance(v, str):
        v = v.strip()
        return v if v else None
    return v

def parse_str_list(v):
    """Parse stringified python list like "['a', 'b']" / '[]' into clean list."""
    if not v:
        return []
    v = v.strip()
    if not v or v == '[]':
        return []
    try:
        obj = ast.literal_eval(v)
    except Exception:
        return [v]
    if isinstance(obj, (list, tuple)):
        return [x.strip() for x in obj if isinstance(x, str) and x.strip()]
    if isinstance(obj, str) and obj.strip():
        return [obj.strip()]
    return []

# ---------------- D ----------------
print('loading D ...', flush=True)
db = sqlite3.connect(os.path.join(T, 'shahid-mirror', 'tmdb.db'))
db.row_factory = sqlite3.Row
D = {}
for r in db.execute('SELECT id, is_adult, name, alias, biography, birthday, gender, place_of_birth FROM people'):
    D[r['id']] = {
        'name': nz(r['name']),
        'adult': int(r['is_adult'] or 0) == 1,
        'alias': parse_str_list(r['alias']),
        'biography': nz(r['biography']),
        'birthday': nz(r['birthday']),
        'gender': GENDER_TEXT.get((r['gender'] or '').strip().lower()),
        'pob': nz(r['place_of_birth']),
    }
print('D:', len(D), flush=True)

# ---------------- E (image column NOT read) ----------------
print('loading E ...', flush=True)
E = {}
cols = ['id', 'name', 'adult', 'popularity', 'birthday', 'deathday', 'gender',
        'place_of_birth', 'biography', 'homepage', 'known_for_department', 'also_known_as']
for p in sorted(glob.glob(os.path.join(T, 'tmdb-people-image', 'data', '*.parquet'))):
    d = pq.read_table(p, columns=cols).to_pydict()
    for i in range(len(d['id'])):
        E[d['id'][i]] = {
            'name': nz(d['name'][i]),
            'adult': bool(d['adult'][i]),
            'popularity': d['popularity'][i],
            'birthday': nz(d['birthday'][i]),
            'deathday': nz(d['deathday'][i]),
            'gender': GENDER_INT.get(d['gender'][i]) if d['gender'][i] is not None else None,
            'pob': nz(d['place_of_birth'][i]),
            'biography': nz(d['biography'][i]),
            'homepage': nz(d['homepage'][i]),
            'dept': nz(d['known_for_department'][i]),
            'aka': parse_str_list(d['also_known_as'][i]),
        }
print('E:', len(E), flush=True)

# ---------------- enrichment layer (E first for contested fields) ----------------
print('building enrichment ...', flush=True)
ENR = {}
for pid in set(D) | set(E):
    d = D.get(pid)
    e = E.get(pid)
    pool = []
    seen = set()
    def add(s):
        if s and s not in seen:
            seen.add(s)
            pool.append(s)
    if d:
        add(d['name'])
        for x in d['alias']:
            add(x)
    if e:
        add(e['name'])
        for x in e['aka']:
            add(x)
    ENR[pid] = {
        'name_d': d['name'] if d else None,
        'name_e': e['name'] if e else None,
        'birthday': (e['birthday'] if e else None) or (d['birthday'] if d else None),
        'deathday': e['deathday'] if e else None,
        'gender': (e['gender'] if e else None) or (d['gender'] if d else None),
        'pob': (e['pob'] if e else None) or (d['pob'] if d else None),
        'biography': (e['biography'] if e else None) or (d['biography'] if d else None),
        'homepage': e['homepage'] if e else None,
        'dept': e['dept'] if e else None,
        'adult_d': bool(d and d['adult']),
        'adult_e': bool(e and e['adult']),
        'pop_e': e['popularity'] if e else None,
        'pool': pool,
        'done': False,
        'both': bool(d and e),
    }
print('ENR:', len(ENR), flush=True)

# ---------------- B ----------------
print('loading B ...', flush=True)
B = {}
with gzip.open(os.path.join(T, 'adult_person_ids_12_30_2026.json.gz'), 'rt', encoding='utf-8') as fh:
    for line in fh:
        line = line.strip()
        if not line:
            continue
        o = json.loads(line)
        B[o['id']] = (o['name'], o['popularity'])
print('B:', len(B), flush=True)

# ---------------- stream A + B, write ----------------
print('merging ...', flush=True)
stats = {'a': 0, 'b_new': 0, 'out': 0, 'enriched_ab': 0, 'adult_true': 0,
         'pop_filled': 0, 'pop_from_e': 0, 'aka': 0,
         'birthday': 0, 'deathday': 0, 'gender': 0, 'pob': 0, 'bio': 0,
         'homepage': 0, 'dept': 0, 'gender_dist': {}, 'dept_dist': {}}
samples = {}
SPOT_IDS = {6614, 1373737, 3194176}
cjk_re = re.compile(r'[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]')
b_seen_in_a = set()

def make_row(pid, name, adult, popularity, rec):
    pool = rec['pool'] if rec else []
    aka = [x for x in pool if x != name] if name else list(pool)
    return {
        'person_id': pid,
        'name': name,
        'also_known_as': aka,
        'adult': adult,
        'popularity': popularity,
        'birthday': rec['birthday'] if rec else None,
        'deathday': rec['deathday'] if rec else None,
        'gender': rec['gender'] if rec else None,
        'place_of_birth': rec['pob'] if rec else None,
        'biography': rec['biography'] if rec else None,
        'homepage': rec['homepage'] if rec else None,
        'known_for_department': rec['dept'] if rec else None,
    }

def emit(pid, name, adult, popularity, rec, role=None):
    row = make_row(pid, name, adult, popularity, rec)
    with open(OUT, 'a', encoding='utf-8') as out:
        out.write(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n')
    if row['adult']:
        stats['adult_true'] += 1
    if row['popularity'] is not None:
        stats['pop_filled'] += 1
    if row['also_known_as']:
        stats['aka'] += 1
    for k, sk in [('birthday', 'birthday'), ('deathday', 'deathday'), ('gender', 'gender'),
                  ('place_of_birth', 'pob'), ('biography', 'bio'),
                  ('homepage', 'homepage'), ('known_for_department', 'dept')]:
        if row[k] is not None:
            stats[sk] += 1
    if row['gender']:
        stats['gender_dist'][row['gender']] = stats['gender_dist'].get(row['gender'], 0) + 1
    if row['known_for_department']:
        stats['dept_dist'][row['known_for_department']] = stats['dept_dist'].get(row['known_for_department'], 0) + 1
    if pid in SPOT_IDS:
        samples['spot_' + str(pid)] = row
    if role:
        samples[role] = row
    return row

# open once, stream writes via a persistent handle
fout = open(OUT, 'w', encoding='utf-8', buffering=1024 * 1024)

def emit2(pid, name, adult, popularity, rec, role=None):
    row = make_row(pid, name, adult, popularity, rec)
    fout.write(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n')
    if row['adult']:
        stats['adult_true'] += 1
    if row['popularity'] is not None:
        stats['pop_filled'] += 1
    if row['also_known_as']:
        stats['aka'] += 1
    for k, sk in [('birthday', 'birthday'), ('deathday', 'deathday'), ('gender', 'gender'),
                  ('place_of_birth', 'pob'), ('biography', 'bio'),
                  ('homepage', 'homepage'), ('known_for_department', 'dept')]:
        if row[k] is not None:
            stats[sk] += 1
    if row['gender']:
        stats['gender_dist'][row['gender']] = stats['gender_dist'].get(row['gender'], 0) + 1
    if row['known_for_department']:
        stats['dept_dist'][row['known_for_department']] = stats['dept_dist'].get(row['known_for_department'], 0) + 1
    if pid in SPOT_IDS:
        samples['spot_' + str(pid)] = row
    if role:
        samples[role] = row
    return row

with gzip.open(os.path.join(T, 'person_ids_12_30_2026.json.gz'), 'rt', encoding='utf-8') as fh:
    for line in fh:
        line = line.strip()
        if not line:
            continue
        o = json.loads(line)
        pid = o['id']
        stats['a'] += 1
        if pid in B:
            b_seen_in_a.add(pid)
        rec = ENR.get(pid)
        adult = (pid in B) or bool(rec and (rec['adult_d'] or rec['adult_e']))
        if rec:
            rec['done'] = True
            stats['enriched_ab'] += 1
            if samples.get('sample_d_e') is None and rec['both']:
                emit2(pid, o['name'], adult, o['popularity'], rec, role=None)
                samples['sample_d_e'] = make_row(pid, o['name'], adult, o['popularity'], rec)
                continue
        row = emit2(pid, o['name'], adult, o['popularity'], rec)
        if samples.get('sample_cjk') is None and rec and cjk_re.search(o['name'] or ''):
            samples['sample_cjk'] = row
print('A streamed:', stats['a'], flush=True)

with gzip.open(os.path.join(T, 'adult_person_ids_12_30_2026.json.gz'), 'rt', encoding='utf-8') as fh:
    for line in fh:
        line = line.strip()
        if not line:
            continue
        o = json.loads(line)
        pid = o['id']
        if pid in b_seen_in_a:
            continue
        stats['b_new'] += 1
        rec = ENR.get(pid)
        if rec:
            rec['done'] = True
            stats['enriched_ab'] += 1
        emit2(pid, o['name'], True, o['popularity'], rec)
print('B streamed (new):', stats['b_new'], flush=True)

for pid, rec in ENR.items():
    if rec['done']:
        continue
    stats['out'] += 1
    name = rec['name_d'] or rec['name_e']
    adult = rec['adult_d'] or rec['adult_e']
    pop = rec['pop_e']
    if pop is not None:
        stats['pop_from_e'] += 1
    row = emit2(pid, name, adult, pop, rec)
    if samples.get('sample_outside') is None:
        samples['sample_outside'] = row
print('outside-directory written:', stats['out'], flush=True)

fout.close()

total = stats['a'] + stats['b_new'] + stats['out']
print('\n===== MERGE SUMMARY =====')
print('total rows written:', total, '(expect 5,284,237)')
print('from A:', stats['a'], '| from B(new):', stats['b_new'], '| outside-directory:', stats['out'])
print('A∩B overlap handled in A stream (adult=true):', len(b_seen_in_a))
print('enriched rows (in A∪B):', stats['enriched_ab'], '| total enriched:', stats['enriched_ab'] + stats['out'], '(expect 223,323)')
print('adult=true:', stats['adult_true'])
print('popularity filled:', stats['pop_filled'], '| of which from E (outside-directory):', stats['pop_from_e'])
print('also_known_as non-empty:', stats['aka'])
for k in ['birthday', 'deathday', 'gender', 'pob', 'bio', 'homepage', 'dept']:
    print(f'{k} filled:', stats[k])
print('gender dist:', json.dumps(stats['gender_dist'], ensure_ascii=False))
print('dept dist (top):', json.dumps(sorted(stats['dept_dist'].items(), key=lambda x: -x[1])[:6], ensure_ascii=False))

# verification: line count + keyset + file size
n = 0
keyset = None
with open(OUT, 'r', encoding='utf-8') as f:
    for line in f:
        n += 1
        if keyset is None:
            keyset = list(json.loads(line).keys())
print('\nverify line count:', n)
print('field order:', keyset)
print('file size MB:', os.path.getsize(OUT) // 1024 // 1024)
print('\n===== SAMPLES =====')
for k, v in samples.items():
    print(f'--- {k} ---')
    print(json.dumps(v, ensure_ascii=False)[:600])
print('\nDONE ->', OUT)
