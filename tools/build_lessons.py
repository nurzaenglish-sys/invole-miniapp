"""Combine parsed units, ORT questions and verbs into lessons.json for the bot: build_lessons.py units.json ort.json verbs.json OUT [workbook.json]"""
import json, sys
u, o, v, out = sys.argv[1:5]
wb = sys.argv[5] if len(sys.argv) > 5 else None
b = {"version": 2, "units": json.load(open(u))["units"], "ort": json.load(open(o))["questions"], "verbs": json.load(open(v))["verbs"]}
if len(sys.argv) > 5: b["workbook"] = json.load(open(sys.argv[5]))
json.dump(b, open(out, "w"), ensure_ascii=False, separators=(",", ":"))
print(len(b["units"]), "units,", len(b["ort"]), "ORT questions,", len(b["verbs"]), "verbs,", len(b.get("workbook", [])), "workbook units")
