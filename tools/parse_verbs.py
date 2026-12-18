"""Verb Power 500 tables -> JSON: python3 tools/parse_verbs.py IN.pdf OUT.json"""
import pdfplumber, json, re, sys
out = []
with pdfplumber.open(sys.argv[1]) as pdf:
    for page in pdf.pages:
        for t in page.extract_tables():
            for r in t:
                if not r or not r[0] or not r[0].strip().isdigit() or len(r) < 7: continue
                verb, *lv = (r[1] or "").split("\n")
                def two(c):
                    c = (c or "").split("\n"); en = []; ru = []
                    for x in c: (ru if re.search("[А-Яа-яЁё]", x) else en).append(x)
                    return " ".join(en).strip(), " ".join(ru).strip()
                syn, synru = two(r[4]); ant, antru = two(r[5]); ex, exru = two(r[6])
                out.append({"n": int(r[0]), "verb": verb.strip(), "level": (lv[0].strip() if lv else ""), "ru": (r[2] or "").replace("\n", " "),
                    "pattern": (r[3] or "").replace("\n", " "), "syn": syn, "syn_ru": synru, "ant": "" if ant == "—" else ant, "ant_ru": antru, "ex": ex, "ex_ru": exru})
json.dump({"source": "Verb Power: 500 English Verbs (B1–B2)", "verbs": out}, open(sys.argv[2], "w"), ensure_ascii=False, indent=1)
print(len(out), out[0], out[-1], sep="\n")
