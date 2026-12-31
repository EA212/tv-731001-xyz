# -*- coding: utf-8 -*-
"""
One-shot full pull from QLever Wikidata mirror: all entities with P4985 (TMDb person ID),
with en/zh labels, P19 place, P19's P17 country, P569 dob, P570 dod.
Saves bindings to wd_main.json. Honors 429 Retry-After (budget: 600s compute / 3600s window).
Resumable: skips if wd_main.json exists.
"""
import json, urllib.request, urllib.parse, urllib.error, io, sys, os, time
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
BASE = r'C:\Users\Administrator\Documents\Trae-CN\temp_20261221_02'
M = os.path.join(BASE, 'data', 'tmdb', 'merged')
MAIN = os.path.join(M, 'wd_main.json')
PREFIX = ('PREFIX wdt: <http://www.wikidata.org/prop/direct/> '
          'PREFIX wd: <http://www.wikidata.org/entity/> '
          'PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> ')
URL = 'https://qlever.dev/api/wikidata'

QUERY = '''SELECT ?tmdb ?s ?sLabelEn ?sLabelZh ?place ?country ?dob ?dod WHERE {
  ?s wdt:P4985 ?tmdb .
  OPTIONAL { ?s rdfs:label ?sLabelEn . FILTER(LANG(?sLabelEn) = "en") }
  OPTIONAL { ?s rdfs:label ?sLabelZh . FILTER(LANG(?sLabelZh) = "zh") }
  OPTIONAL { ?s wdt:P19 ?place . OPTIONAL { ?place wdt:P17 ?country . } }
  OPTIONAL { ?s wdt:P569 ?dob }
  OPTIONAL { ?s wdt:P570 ?dod }
}'''

def post(query, timeout=300):
    """returns (status, parsed_json_or_errdict, headers)"""
    body = urllib.parse.urlencode({'query': PREFIX + query}).encode()
    req = urllib.request.Request(URL, data=body, headers={
        'Accept': 'application/sparql-results+json',
        'User-Agent': 'jilaotv-backfill/1.0'})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode()), dict(r.headers)
    except urllib.error.HTTPError as e:
        try:
            err = json.loads(e.read().decode())
        except Exception:
            err = {}
        return e.code, err, dict(e.headers)
    except Exception as e:
        return -1, {'exception': str(e)}, {}

if os.path.exists(MAIN):
    print('wd_main.json already exists, skip. size MB:', os.path.getsize(MAIN) // 1024 // 1024)
    sys.exit(0)

print('cooldown 300s to let QLever budget window recover...', flush=True)
time.sleep(300)

for attempt in range(6):
    st, r, hdrs = post(QUERY)
    if st == 200:
        bs = r['results']['bindings']
        meta = r.get('meta', {})
        with open(MAIN, 'w', encoding='utf-8') as f:
            json.dump(bs, f, ensure_ascii=False)
        print(f'SUCCESS rows={len(bs)} query_time_ms={meta.get("query-time-ms")} '
              f'result_size={meta.get("result-size-total")} saved -> {MAIN}')
        print('file MB:', os.path.getsize(MAIN) // 1024 // 1024)
        sys.exit(0)
    ra = hdrs.get('Retry-After')
    print(f'attempt {attempt+1}: status={st} retry_after={ra} body={str(r)[:200]}', flush=True)
    wait = 60
    if ra:
        try:
            wait = int(float(ra)) + 15
        except Exception:
            pass
    print(f'  sleeping {wait}s ...', flush=True)
    time.sleep(wait)

print('FAILED all attempts, rerun later (resumable).')
sys.exit(1)
