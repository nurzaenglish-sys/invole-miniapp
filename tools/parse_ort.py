"""Grammar Steps 4 · ORT Tests B2 (column text with x offsets, see tools/pdf_columns.py) -> ORT question bank.

Usage: python3 tools/parse_ort.py ort_x.txt OUT.json ort_layout.txt
Keeps multiple-choice questions with four options, the key and the explanation; skips "underlined part" items,
whose options are positions in the sentence and can't be shown in a Telegram poll.
"""
import json, re, sys

src, dst, layout = sys.argv[1], sys.argv[2], sys.argv[3]
# quick keys are full-width lines: read them from the pdftotext -layout output
LK = []
lay = open(layout, encoding="utf-8").read().split("\n")
for i, l in enumerate(lay):
    if "Quick key:" in l:
        toks = re.findall(r"\b(\d{1,2})-([A-D])\b", l); j = i + 1
        while len(toks) < 50 and j < len(lay) and re.match(r"^\s*(\d{1,2}-[A-D]\s*)+$", lay[j]):
            toks += re.findall(r"\b(\d{1,2})-([A-D])\b", lay[j]); j += 1
        LK.append({int(a): b for a, b in toks})
lines = []
for raw in open(src, encoding="utf-8").read().split("\n"):
    if raw.startswith("=====PAGE"): continue
    m = re.match(r"^(\d+)\|(.*)$", raw)
    x, t = (int(m.group(1)), m.group(2)) if m else (0, raw)
    t = t.strip()
    if not t or re.match(r"^\d{1,3}$", t) or t.startswith("Grammar Steps 4. ORT Te"): continue
    lines.append((x, t))

def clean(s): return re.sub(r"\s+", " ", s.replace("¦", " ")).strip()

# ── questions ──
tests, cur, block = [], None, None
for x, t in lines:
    if t.startswith("Test A. 50 questions (ORT format)"):
        cur = []; tests.append(cur); block = "q"; continue
    if t.startswith("Answer sheet") or t.startswith("Test B."):
        block = None; continue
    if block == "q": cur.append((x, t))

def parse_questions(rows):
    qs, q = [], None
    for x, t in rows:
        m = re.match(r"^(\d{1,2})\.\s+(.*)$", t)
        if m and int(m.group(1)) == len(qs) + 1:
            q = {"n": int(m.group(1)), "stem": [m.group(2)], "opts": {}, "rows": []}; qs.append(q); continue
        if q is None: continue
        if re.search(r"\([A-D]\)", t):
            parts = re.split(r"\s*¦?\s*\(([A-D])\)\s*", " " + t)
            got = [(parts[i], parts[i + 1].replace("¦", " ").strip()) for i in range(1, len(parts) - 1, 2)]
            for k, v in got: q["opts"][k] = v
            q["rows"].append((x, [k for k, _ in got]))
        elif q["opts"]:
            # continuation of an option: decide left/right option of the last row by x offset
            lx, keys = q["rows"][-1]
            k = keys[-1] if (len(keys) > 1 and x > lx + 60) else keys[0]
            q["opts"][k] = (q["opts"][k] + " " + clean(t)).strip()
        else:
            q["stem"].append(t)
    return qs

# ── keys ──
keys, titles, whys = [], [], []
i = 0
while i < len(lines):
    x, t = lines[i]
    if t.startswith("Quick key:"):
        title = next((lines[j][1] for j in range(i - 1, max(0, i - 6), -1) if re.match(r"^(Test \d+\.|System \d)", lines[j][1])), "")
        toks = re.findall(r"\b(\d{1,2})-([A-D])\b", t); j = i + 1
        while len(toks) < 50 and j < len(lines) and re.fullmatch(r"(\s*\d{1,2}-[A-D])+\s*", lines[j][1]):
            toks += re.findall(r"\b(\d{1,2})-([A-D])\b", lines[j][1]); j += 1
        keys.append({int(a): b for a, b in toks}); titles.append(title)
        # explanations until next Quick key
        exp, k = {}, None
        while j < len(lines) and not lines[j][1].startswith("Quick key:"):
            m = re.match(r"^(\d{1,2})\.\s+([A-D])\s+—\s+(.*)$", lines[j][1])
            if m: k = int(m.group(1)); exp[k] = m.group(3)
            elif re.match(r"^\d{1,2}\.\s", lines[j][1]) or re.match(r"^(Test \d+\.|System \d|Test B)", lines[j][1]): k = None
            elif k: exp[k] += " " + lines[j][1]
            j += 1
        whys.append(exp); i = j; continue
    i += 1

bank, skipped = [], 0
assert len(tests) == len(keys) == len(LK), (len(tests), len(keys), len(LK))
keys = LK
for ti, (rows, key, exp, title) in enumerate(zip(tests, keys, whys, titles)):
    for q in parse_questions(rows):
        opts = [clean(q["opts"].get(k, "")) for k in "ABCD"]
        stem = clean(" ".join(q["stem"]))
        if "underlined part" in stem or not all(opts) or q["n"] not in key:
            skipped += 1; continue
        why = clean(exp.get(q["n"], ""))
        bank.append({"q": stem, "options": opts, "a": "ABCD".index(key[q["n"]]), "why": why, "test": ti + 1, "topic": re.sub(r"^Test \d+\.\s*", "", title)})
json.dump({"source": "Grammar Steps 4 · ORT Tests B2", "questions": bank}, open(dst, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("tests", len(tests), "questions", len(bank), "skipped", skipped)
