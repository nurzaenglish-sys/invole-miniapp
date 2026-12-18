"""Split two-column PDF pages into left-then-right text with x offsets: python3 tools/pdf_columns.py IN.pdf OUT.txt [GUTTER_X]"""
import sys, pdfplumber, collections
src, out = sys.argv[1], sys.argv[2]
G = float(sys.argv[3]) if len(sys.argv) > 3 else 300
res = []
with pdfplumber.open(src) as pdf:
    for pi, page in enumerate(pdf.pages):
        words = page.extract_words(keep_blank_chars=False, use_text_flow=False)
        lines = collections.defaultdict(list)
        for w in words: lines[round(w["top"] / 3)].append(w)
        keys = sorted(lines)
        # merge near keys
        rows = []
        for k in keys:
            ws = sorted(lines[k], key=lambda w: w["x0"])
            if rows and abs(rows[-1][0] - ws[0]["top"]) < 2.5: rows[-1][1].extend(ws); rows[-1][1].sort(key=lambda w: w["x0"])
            else: rows.append([ws[0]["top"], ws])
        out_lines, block = [], []
        def flush():
            if not block: return
            def fmt(ws, base):
                if not ws: return ""
                out = f"{int(ws[0]['x0'] - base)}|" + ws[0]["text"]
                for a, b in zip(ws, ws[1:]):
                    out += (" ¦ " if b["x0"] - a["x1"] > 12 else " ") + b["text"]
                return out
            L = [fmt([w for w in r if w["x1"] <= G], 0) for r in block]
            R = [fmt([w for w in r if w["x0"] >= G], G) for r in block]
            out_lines.extend([l for l in L if l]); out_lines.extend([r for r in R if r]); block.clear()
        for top, ws in rows:
            span = any(w["x0"] < G - 2 and w["x1"] > G + 2 for w in ws)
            if span: flush(); out_lines.append("0|" + " ".join(w["text"] for w in ws))
            else: block.append(ws)
        flush()
        res.append(f"=====PAGE {pi+1}\n" + "\n".join(out_lines))
open(out, "w").write("\n".join(res))
