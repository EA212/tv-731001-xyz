# -*- coding: utf-8 -*-
"""Extract enriched people (id, name, aka) from person_master.jsonl for Wikidata backfill."""
import json, os, sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
BASE = r'C:\Users\Administrator\Documents\Trae-CN\temp_20261221_02'
OUT = os.path.join(BASE, 'data', 'tmdb', 'merged', 'person_master.jsonl')
DST = os.path.join(BASE, 'data', 'tmdb', 'merged', 'wd_input.json')

recs = []
n = 0
with open(OUT, encoding='utf-8') as f:
    for line in f:
        o = json.loads(line)
        if o['gender'] is None:  # enriched marker (D/E both 100% gender)
            continue
        recs.append({'id': o['person_id'], 'name': o['name'], 'aka': o['also_known_as']})
        n += 1
with open(DST, 'w', encoding='utf-8') as f:
    json.dump(recs, f, ensure_ascii=False)
print('enriched people extracted:', n, '->', DST)
print('size MB:', os.path.getsize(DST) // 1024 // 1024)
