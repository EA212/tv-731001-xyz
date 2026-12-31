# -*- coding: utf-8 -*-
"""
Batch-query QLever Wikidata mirror for TMDb people (P4985 join).
Fetches per person: wd label(en), P19 place, P19 label, P19's P17 country, country label,
P569 dob, P570 dod. Resumable via wd_progress.json; appends to wd_raw.jsonl.
Usage: python wd_query.py [max_minutes]
"""
import json, urllib.request, urllib.parse, urllib.error, io, sys, os, time
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
BASE = r'C:\Users\Administrator\Documents\Trae-CN\temp_20261221_02'
M = os.path.join(BASE, 'data', 'tmdb', 'merged')
PREFIX = ('PREFIX wdt: <http://www.wikidata.org/prop/direct/> '
          'PREFIX wd: <http://www.wikidata.org/entity/> '
          'PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> ')
URL = 'https://qlever.dev/api/wikidata'
BATCH = 500
MAX_MIN = float(sys.argv[1]) if len(sys.argv) > 1 else 9.0

with open(os.path.join(M, 'wd_input.json'), encoding='utf-8') as f:
    people = json.load(f)
ids = [str(p['id']) for p in people]
total_batches = (len(ids) + BATCH - 1) // BATCH
print(f'people: {len(ids)}  batches({BATCH}/batch): {total_batches}', flush=True)

prog_path = os.path.join(M, 'wd_progress.json')
raw_path = os.path.join(M, 'wd_raw.jsonl')
next_batch = 0
if os.path.exists(prog_path):
    with open(prog_path) as f:
        next_batch = json.load(f).get('next_batch', 0)
print('resuming from batch:', next_batch, flush=True)

def post(query):
    body = urllib.parse.urlencode({'query': PREFIX + query}).encode()
    last = None
    for attempt in range(5):
        try:
            req = urllib.request.Request(URL, data=body, headers={
                'Accept': 'application/sparql-results+json',
                'User-Agent': 'jilaotv-backfill/1.0'})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.loads(r.read().decode())
        except urllib.error.HTTPError as e:
            last = e
            wait = min(60, 5 * (attempt + 1))
            print(f'  HTTP {e.code}, backoff {wait}s (attempt {attempt+1})', flush=True)
            time.sleep(wait)
        except Exception as e:
            last = e
            print('  err', e, flush=True)
            time.sleep(5)
    raise last

t0 = time.time()
done_rows = 0
with open(raw_path, 'a', encoding='utf-8') as raw:
    for bi in range(next_batch, total_batches):
        if (time.time() - t0) / 60 >= MAX_MIN:
            print('time budget reached, stopping (resumable)', flush=True)
            break
        chunk = ids[bi * BATCH:(bi + 1) * BATCH]
        vals = ' '.join(f'"{i}"' for i in chunk)
        query = f'''SELECT ?tmdb ?s ?sLabel ?place ?placeLabel ?country ?countryLabel ?dob ?dod WHERE {{
  VALUES ?tmdb {{ {vals} }}
  ?s wdt:P4985 ?tmdb .
  OPTIONAL {{ ?s rdfs:label ?sLabel . FILTER(LANG(?sLabel) = "en") }}
  OPTIONAL {{
    ?s wdt:P19 ?place .
    OPTIONAL {{ ?place rdfs:label ?placeLabel . FILTER(LANG(?placeLabel) = "en") }}
    OPTIONAL {{
      ?place wdt:P17 ?country .
      OPTIONAL {{ ?country rdfs:label ?countryLabel . FILTER(LANG(?countryLabel) = "en") }}
    }}
  }}
  OPTIONAL {{ ?s wdt:P569 ?dob }}
  OPTIONAL {{ ?s wdt:P570 ?dod }}
}}'''
        r = post(query)
        rows = r['results']['bindings']
        for b in rows:
            raw.write(json.dumps(b, ensure_ascii=False) + '\n')
        done_rows += len(rows)
        with open(prog_path, 'w') as f:
            json.dump({'next_batch': bi + 1, 'rows': done_rows}, f)
        if bi % 10 == 0 or bi == total_batches - 1:
            el = (time.time() - t0) / 60
            print(f'batch {bi+1}/{total_batches} rows_so_far={done_rows} elapsed={el:.1f}min', flush=True)
        time.sleep(1.2)

print(f'FINISH next_batch={next_batch} -> {json.load(open(prog_path))}', flush=True)
