"""Turn the Grammar Steps PDFs (pdftotext -layout output) into lesson JSON.

Usage: python3 tools/parse_books.py OUT.json BOOK.txt[:LEVEL] ...
The output holds the author's book content: keep it private (see lessons/README.md).
"""
import json, re, sys

FOOT = re.compile(r"^\s*(\d+\s+English with Nurzada · ILTL|Grammar Steps.*\s\d+\s*$|English with Nurzada · ILTL\s+\d+)\s*$")
SECTIONS = [
    ("vocab", r"^\s*(Vocabulary|Words) · "), ("sound", r"^\s*SOUND OF THE UNIT"), ("form", r"^\s*Form · "), ("remember", r"^\s*Remember\s+Запомни"),
    ("mistakes", r"^\s*Typical mistakes"), ("practice", r"^\s*Practice · Упражнения"),
    ("reading", r"^\s*Reading · Чтение"), ("tf", r"^\s*True or False\?"),
    ("speaking", r"^\s*((IELTS )?SPEAKING|QUESTION)\b"), ("ideas", r"^\s*(STEP 2 IDEAS|STEP 2 Ideas|Speaking Cards)"),
    ("model", r"^\s*(STEP 2–3 |STEP 3 )?Model answer"), ("after", r"^\s*(STEP 3 )?Your answer · "),
    ("part3", r"^\s*PART 3\b"), ("fun", r"^\s*Fun Time"), ("writing", r"^\s*Writing · "),
    ("skip", r"^\s*(Ask your partner|Word Search|I can…|IELTS criteria|More questions|Your turn|1-minute notes|STEP 1\b)"),
]
SEC = [(k, re.compile(p)) for k, p in SECTIONS]
SPLIT = re.compile(r"\s{3,}")


def cells(ln):
    out = []
    for m in re.finditer(r"\S+(?: \S+)*", ln):
        out.append((m.start(), m.group(0)))
    # merge chunks separated by < 3 spaces already handled by regex (single spaces); join 2-space gaps
    merged = []
    for st, tx in out:
        if merged and st - (merged[-1][0] + len(merged[-1][1])) < 3:
            merged[-1] = (merged[-1][0], merged[-1][1] + " " + tx)
        else:
            merged.append((st, tx))
    return merged


def grid(lines):
    rows, left = [], None
    for ln in lines:
        cs = cells(ln)
        if not cs: continue
        if left is None: left = cs[0][0]
        if rows and (cs[0][0] > left + 2):
            for st, tx in cs:
                k = min(range(len(rows[-1])), key=lambda i: abs(rows[-1][i][0] - st))
                rows[-1][k] = (rows[-1][k][0], rows[-1][k][1] + " " + tx)
        else:
            rows.append(cs)
    return [[clean(t) for _, t in r] for r in rows]


def clean(s):
    s = s.replace("\u2019", "’").replace("\f", "")
    return re.sub(r"\s+", " ", s).strip()


def numbered(lines):
    """'1 foo     2 bar' -> ['foo', 'bar'] keeping order; continuation lines join the previous item."""
    items = {}
    last = None
    for ln in lines:
        parts = [p for p in SPLIT.split(ln.strip()) if p]
        hit = False
        for p in parts:
            m = re.match(r"^(\d{1,2})\s+(.*)$", p)
            if m and (not items or int(m.group(1)) in (len(items) + 1, len(items) + 2)):
                last = int(m.group(1)); items[last] = clean(m.group(2)); hit = True
            elif last is not None and not hit:
                items[last] += " " + clean(p)
        if not parts:
            continue
    return [items[k] for k in sorted(items)]


def parse_unit(lines):
    sec, buf = "head", {}
    for ln in lines:
        if FOOT.match(ln) or not ln.strip():
            continue
        for k, rx in SEC:
            if rx.match(ln):
                sec = k; buf.setdefault(k, []).append(ln); break
        else:
            buf.setdefault(sec, []).append(ln)
    u = {}
    # vocabulary: "word /ipa/ — ru" possibly two per line
    voc = []
    for row in grid(buf.get("vocab", [])[1:]):
        for p in row:
            m = re.match(r"^(.+?)\s+(/[^/]+/)\s+—\s+(.+)$", p.strip())
            if m:
                voc.append({"w": clean(m.group(1)), "ipa": m.group(2), "ru": clean(m.group(3))})
    u["vocab"] = voc
    u["form"] = grid(buf.get("form", [])[1:])
    snd = [clean(l) for l in buf.get("sound", [])[1:] if clean(l) and clean(l) != "Звук урока"]
    if snd: u["sound"] = snd
    u["remember"] = bullets(buf.get("remember", [])[1:])
    mis = " ".join(clean(x) for x in buf.get("mistakes", [])[1:])
    u["mistakes"] = [clean("✗ " + m) for m in re.split(r"✗", mis) if m.strip()]
    # practice: exercise blocks start with "A Title"
    ex, cur, plus, inplus = [], None, [], False
    for ln in buf.get("practice", [])[1:]:
        m = re.match(r"^\s?([A-H])\s+(\S.*)$", ln)
        pm = re.match(r"^\s*(A1|A2|B1|B2|C1|C2)\s+(PLUS|Plus)\b\s*(.*)$", ln)
        if pm:
            plus.append({"title": clean(pm.group(3)), "text": []}); inplus = True
        elif m and not re.match(r"^\s?[A-H]\s+\d", ln):
            cur = {"id": m.group(1), "title": clean(m.group(2)), "lines": []}; ex.append(cur); inplus = False
        elif inplus:
            plus[-1]["text"].append(ln)
        elif cur:
            cur["lines"].append(ln)
    u["plus"] = [{"title": p["title"], "points": bullets(p["text"])} for p in plus]
    u["exercises"] = [{"id": e["id"], "title": e["title"], "items": numbered(e["lines"])} for e in ex]
    rd = buf.get("reading", [])[1:]
    if rd:
        u["reading"] = {"title": clean(rd[0]), "text": paragraphs(rd[1:])}
    tf = []
    for ln in buf.get("tf", [])[1:]:
        m = re.match(r"^\s*(\d)\s+(.+?)\s+T\s+F\s*$", ln)
        if m: tf.append(clean(m.group(2)))
        elif tf and not re.search(r"\bT\s+F\s*$", ln) and len(tf) < 6 and re.match(r"^\s{1,3}\S", ln) is None:
            pass
    u["tf"] = tf
    sp = buf.get("speaking", [])
    if sp:
        head = clean(re.sub(r"^\s*((IELTS )?SPEAKING|QUESTION)", "", sp[0]))
        out = []
        for x in sp[1:]:
            c = clean(x)
            if not c or c.startswith("Tip"): continue
            if out and not re.match(r"^(\d+ |•|PART |CUE CARD|You should|and explain|[A-ZА-Я])", c): out[-1] += " " + c
            else: out.append(c)
        u["speaking"] = {"topic": head, "text": out}
    if buf.get("part3"):
        u["speaking_part3"] = numbered([SPLIT.split(l.strip())[0] for l in buf["part3"][1:]])
    if buf.get("model"):
        u["model"] = paragraphs([l for l in buf["model"][1:] if not re.match(r"^\s*(■|Подчёркнуто)", l)])
    if buf.get("ideas"):
        u["ideas"] = [clean(c) for l in buf["ideas"][1:] for c in SPLIT.split(l.strip()) if c.strip()]
    u["fun"] = numbered(buf.get("fun", [])[1:])
    if buf.get("writing"):
        u["writing"] = clean(" ".join(buf["writing"]).split("·", 1)[-1])
    if not u["exercises"] and not u["vocab"]:
        u["raw"] = [clean(l) for l in lines if clean(l) and not FOOT.match(l)][:80]
    return u


def bullets(lines):
    out = []
    for ln in lines:
        s = clean(ln)
        if s.startswith("•"): out.append(s[1:].strip())
        elif out: out[-1] += " " + s
        elif s: out.append(s)
    return out


def paragraphs(lines):
    paras, cur = [], []
    for ln in lines:
        if re.match(r"^\s{4,}\S", ln) and cur:
            paras.append(clean(" ".join(cur))); cur = []
        cur.append(ln)
    if cur: paras.append(clean(" ".join(cur)))
    return paras


def parse_keys(lines):
    keys, cur = {}, None
    text = []
    for ln in lines:
        if FOOT.match(ln) or not ln.strip(): continue
        m = re.match(r"^\s*(Unit|Part)\s+(\d+)\s+·", ln)
        if m:
            cur = (m.group(1), int(m.group(2))); keys[cur] = []; continue
        if cur is None: continue
        s = clean(ln)
        if s.startswith("•"): keys[cur].append(s[1:].strip())
        elif re.match(r"^(Speaking|Writing|My Dictionary|Irregular)", s): cur = None
        elif keys[cur] and re.match(r"^\s{0,4}\S", ln) and not re.match(r"^\s*[A-Z][a-z]+ ·", ln): keys[cur][-1] += " " + s
    out = {}
    for k, bl in keys.items():
        d = {}
        for b in bl:
            for seg in re.split(r"\s·\s(?=[A-H]:\s)", b):
                m = re.match(r"^(Reading|Fun Time|[A-H]|Part \d+(?: [A-H])?):\s*(.*)$", seg)
                if m: d[m.group(1)] = m.group(2)
        out[k] = d
    return out


def split_key(s, n):
    if s is None: return [None] * n
    if re.search(r"свои ответы|ответы свои", s) and " · " not in s: return [None] * n
    parts = [p.strip() for p in s.split(" · ")]
    parts = [re.sub(r"^\d+\s+", "", p) for p in parts]
    return parts if len(parts) == n else None


def scramble(sentence):
    import random
    ws = re.sub(r"[.!?…]+$", "", sentence.strip()).split()
    rnd = random.Random(sentence)
    for _ in range(10):
        sh = ws[:]; rnd.shuffle(sh)
        if sh != ws: break
    first = ws[0]
    low = first if (first == "I" or first.startswith("I’")) else first[0].lower() + first[1:]
    return " / ".join(low if w is first else w for w in sh)


def parse_book(path, level, book):
    raw = open(path, encoding="utf-8").read().replace("\f", "\n").split("\n")
    starts = [i for i, l in enumerate(raw) if re.match(r"^\s*UNIT(\s{2,}\S.*)?\s*$", l)]
    kstart = max(i for i, l in enumerate(raw) if re.match(r"^\s*Answer Key · Ключи", l))
    keys = parse_keys(raw[kstart:])
    units, problems = [], []
    for si, s in enumerate(starts):
        end = starts[si + 1] if si + 1 < len(starts) else kstart
        seg = raw[s:end]
        head_rest = clean(re.sub(r"^\s*UNIT", "", seg[0]))
        idx = [i for i, l in enumerate(seg) if l.strip()][1:]
        title_parts, n, sub, j = [head_rest] if head_rest else [], None, "", 0
        for j in idx:
            m = re.match(r"^\s*(\d+)(?:\s{2,}(.*))?$", seg[j])
            if m:
                n = int(m.group(1)); rest = clean(m.group(2) or "")
                if head_rest: title_parts.append(rest); sub = clean(seg[next(i for i in idx if i > j)])
                else: sub = rest
                break
            title_parts.append(clean(seg[j]))
        if n is None: problems.append(f"{book}: no unit number after {title_parts}"); continue
        title = " ".join(t for t in title_parts if t)
        body_from = next(i for i in idx if i > j) + (1 if head_rest else 0)
        seg = seg[body_from:]
        cut = next((i for i, l in enumerate(seg) if re.match(r"^\s*(Irregular Verbs|PART \d+ ·|Part \d+ · )", l) and i > 30), len(seg))
        u = {"id": f"{level}-{n}", "level": level, "book": book, "n": n, "title": title, "sub": sub}
        u.update(parse_unit(seg[:cut]))
        k = keys.get(("Unit", n), {})
        for e in u["exercises"]:
            ans = split_key(k.get(e["id"]), len(e["items"]))
            if ans is None:
                problems.append(f"{book} U{n} {e['id']}: {len(e['items'])} items vs key {k.get(e['id'])!r:.120}")
                ans = [None] * len(e["items"])
            e["items"] = [{"q": q, "a": a} for q, a in zip(e["items"], ans)]
        tfk = re.findall(r"\d\s+([TF])", k.get("Reading", ""))
        if len(tfk) != len(u["tf"]): problems.append(f"{book} U{n} TF {len(u['tf'])} vs {tfk}")
        u["tf"] = [{"q": q, "a": a == "T"} for q, a in zip(u["tf"], tfk)]
        if not u["fun"] and k.get("Fun Time"):
            u["fun"] = [scramble(a) for a in k["Fun Time"].split(" · ")]
        fk = split_key(k.get("Fun Time"), len(u["fun"]))
        if fk is None: problems.append(f"{book} U{n} fun {len(u['fun'])} vs {k.get('Fun Time')!r:.80}"); fk = [None] * len(u["fun"])
        u["fun"] = [{"q": q, "a": a} for q, a in zip(u["fun"], fk)]
        units.append(u)
    return units, problems


if __name__ == "__main__":
    out, allp = [], []
    for arg in sys.argv[2:]:
        path, _, level = arg.partition(":")
        book = re.sub(r"^.*/|\.txt$", "", path)
        u, p = parse_book(path, level, book)
        out += u; allp += p
        print(book, level, "units", len(u), "problems", len(p))
    json.dump({"version": 1, "units": out}, open(sys.argv[1], "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("\n".join(allp))
