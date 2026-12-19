"""Verb Power Workbook -> word-formation tasks (Ex.5) and A-D quizzes (Ex.6) with keys.
python3 tools/parse_workbook.py LAYOUT.txt COLS.txt OUT.json
LAYOUT = pdftotext -layout output, COLS = tools/pdf_columns.py output."""
import sys, re, json
lay, cols, out = sys.argv[1:4]
L = open(lay, encoding='utf-8').read().split('\n')
JUNK = re.compile(r'^\s*(\d+|Verb Power\. English with \w+)\s*$')
CYR = re.compile(r'[А-Яа-яЁё]')

units, cur = [], None
i = 0
while i < len(L):
    s = L[i]
    m = re.match(r'^\s*UNIT\s+(\d+)\s{2,}(.+?)\s*$', s)
    if m and not s.strip().startswith('Answer'):
        cur = {'n': int(m.group(1)), 'title': m.group(2).strip()}
        units.append(cur)
    if cur and re.match(r'^Exercise 5\.', s):
        j = i + 1; body = []
        while not re.match(r'^Exercise 6\.', L[j]):
            body.append(L[j]); j += 1
        body = [b for b in body if b.strip() and not JUNK.match(b)]
        # instruction may wrap; title = first centered short line containing no gap
        k = 0
        while k < len(body) and '__' not in body[k] and not (len(body[k]) - len(body[k].lstrip()) > 15): k += 1
        title = body[k].strip() if k < len(body) and '__' not in body[k] else ''
        text = ' '.join(b.strip() for b in body[k + (1 if title else 0):])
        cur['wf'] = {'instr': L[i].split('.', 1)[1].strip(), 'title': title, 'text': re.sub(r'\s+', ' ', text)}
        i = j; continue
    if cur and re.match(r'^Exercise 6\.', s):
        j = i + 1; body = []
        while not L[j].strip().startswith('№'):
            body.append(L[j]); j += 1
        body = [b for b in body if b.strip() and not JUNK.match(b)]
        title = body[0].strip() if body and '__' not in body[0] else ''
        text = re.sub(r'\s+', ' ', ' '.join(b.strip() for b in body[1 if title else 0:]))
        rows = []; j += 1
        while j < len(L) and not re.match(r'^[A-F]\. ', L[j]):
            r = L[j]
            mm = re.match(r'^\s*(\d+)\s+(.*\S)', r)
            if mm:
                opts = re.split(r'\s{2,}', mm.group(2).strip())
                rows.append(opts)
            elif r.strip() and not JUNK.match(r) and rows:
                rows[-1].append('?WRAP?' + r.strip())
            j += 1
        cur['mc'] = {'title': title, 'text': text, 'rows': rows}
        i = j; continue
    i += 1

# ---- keys from column text
C = open(cols, encoding='utf-8').read().split('\n')
start = max(k for k, c in enumerate(C) if c.endswith('|Answer Keys (ответы)'))
keys, u, ex, item = {}, None, None, None
for c in C[start + 1:]:
    if c.startswith('=====PAGE'): continue
    x, _, t = c.partition('|'); t = t.strip()
    if not t or JUNK.match(t): continue
    m = re.match(r'^Unit (\d+)$', t)
    if m: u = int(m.group(1)); keys[u] = {}; ex = None; continue
    m = re.match(r'^Ex\. (\d+)', t)
    if m: ex = int(m.group(1)); keys[u][ex] = []; continue
    if u is None or ex not in (5, 6): continue
    m = re.match(r'^(\d{1,2})(?:\s*¦\s*|\s+)(.*)$', t)
    if m and (not keys[u][ex] or int(m.group(1)) == len(keys[u][ex]) + 1):
        segs = [p.strip() for p in m.group(2).split('¦')]
        a, e = segs[0], ' '.join(segs[1:])
        cm = CYR.search(a)
        if cm and not e:  # answer and explanation glued
            w = a.rfind(' ', 0, cm.start()); a, e = a[:max(w, 0)].strip() or a, a[max(w, 0):].strip()
        item = {'a': a, 'why': e}; keys[u][ex].append(item); continue
    if item is None: continue
    segs = [p.strip() for p in t.split('¦')]
    if len(segs) > 1 and not CYR.search(segs[0]) and len(segs[0]) < 25:
        item['a'] += (' ' if not item['a'].endswith('-') else '') + segs[0]; item['why'] += ' ' + ' '.join(segs[1:])
    else:
        item['why'] += ' ' + t.replace('¦', ' ')
for k in keys.values():
    for e in k.values():
        for it in e: it['why'] = re.sub(r'\s+', ' ', it['why']).strip(); it['a'] = it['a'].replace('- ', '-')

res, problems = [], []
for un in units:
    k = keys.get(un['n'], {})
    wf, mc = un.get('wf'), un.get('mc')
    gaps = len(re.findall(r'\(\d+\)\s*_+', wf['text'])) if wf else 0
    if wf and len(k.get(5, [])) == gaps: wf['key'] = k[5]
    else: problems.append((un['n'], 'ex5', gaps, len(k.get(5, [])))); wf = None
    if mc:
        qs = []
        for r, kk in zip(mc['rows'], k.get(6, [])):
            lm = re.match(r'^([A-D])\)', kk['a'])
            if len(r) == 4 and lm and not any('?WRAP?' in o for o in r):
                qs.append({'options': r, 'a': 'ABCD'.index(lm.group(1)), 'why': kk['why']})
            else: qs.append(None); problems.append((un['n'], 'ex6row', r, kk['a']))
        mc = {'title': mc['title'], 'text': mc['text'], 'qs': qs} if len(qs) == len(mc['rows']) else None
    res.append({'n': un['n'], 'title': un['title'], 'wf': wf, 'mc': mc})
json.dump(res, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('units', len(res), 'wf', sum(1 for r in res if r['wf']), 'mc', sum(1 for r in res if r['mc']), 'mc ok qs', sum(1 for r in res if r['mc'] for q in r['mc']['qs'] if q))
for p in problems: print('PROBLEM', p)
