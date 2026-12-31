# -*- coding: utf-8 -*-
import json, os, sys, io, collections
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

BASE = r'C:\Users\Administrator\Documents\Trae-CN\temp_20261221_02'
SRC = os.path.join(BASE, 'data', 'tmdb', 'merged', 'person_master.jsonl')
WORK = os.path.join(BASE, '.work')
os.makedirs(WORK, exist_ok=True)
OUT = os.path.join(WORK, 'enriched.jsonl')

n = 0
gender_c = collections.Counter()
dept_c = collections.Counter()
adult_c = 0
bday_n = dday_n = pob_n = home_n = bio_n = aka_n = 0
name_bytes = aka_bytes = pob_bytes = home_bytes = bio_bytes = 0
max_id = 0
pop_min = 1e18; pop_max = -1
countries = collections.Counter()
no_comma_pob = 0
bad_birth = 0

def parse_country(pob):
    if not pob: return None
    p = pob.strip()
    # try last comma segment
    if ',' in p:
        return p.rsplit(',', 1)[1].strip()
    return p

with open(SRC, 'r', encoding='utf-8') as f, open(OUT, 'w', encoding='utf-8') as o:
    for line in f:
        r = json.loads(line)
        if r['gender'] is None:
            continue
        o.write(line)
        n += 1
        gender_c[r['gender']] += 1
        if r['adult']: adult_c += 1
        if r['known_for_department']: dept_c[r['known_for_department']] += 1
        if r['birthday']:
            bday_n += 1
            if len(r['birthday']) < 10: bad_birth += 1
        if r['deathday']: dday_n += 1
        if r['place_of_birth']:
            pob_n += 1
            s = r['place_of_birth']
            pob_bytes += len(s.encode('utf-8'))
            if ',' not in s: no_comma_pob += 1
            countries[parse_country(s)] += 1
        if r['homepage']:
            home_n += 1
            home_bytes += len(r['homepage'].encode('utf-8'))
        if r['biography']:
            bio_n += 1
            bio_bytes += len(r['biography'].encode('utf-8'))
        if r['also_known_as']:
            aka_n += 1
            for a in r['also_known_as']:
                aka_bytes += len(a.encode('utf-8'))
        name_bytes += len(r['name'].encode('utf-8'))
        if r['person_id'] > max_id: max_id = r['person_id']
        if r['popularity'] is not None:
            pop_min = min(pop_min, r['popularity']); pop_max = max(pop_max, r['popularity'])

print('enriched rows:', n)
print('name bytes:', name_bytes, '| aka people:', aka_n, 'aka bytes:', aka_bytes)
print('pob:', pob_n, 'pob bytes:', pob_bytes, '| no comma:', no_comma_pob, '| distinct country strings:', len(countries))
print('countries top 15:', countries.most_common(15))
print('birthday:', bday_n, 'bad(<10char):', bad_birth, '| deathday:', dday_n)
print('homepage:', home_n, home_bytes, '| bio:', bio_n, bio_bytes)
print('gender:', dict(gender_c))
print('adult true:', adult_c)
print('dept:', dict(dept_c.most_common(20)), 'distinct:', len(dept_c))
print('max_id:', max_id, 'pop range:', pop_min, pop_max)
print('out:', OUT, os.path.getsize(OUT)//1024//1024, 'MB')
