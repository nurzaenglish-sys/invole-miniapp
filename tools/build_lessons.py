"""Combine parsed units, ORT questions and verbs into lessons.json for the bot: build_lessons.py units.json ort.json verbs.json OUT"""
import json, sys
u, o, v, out = sys.argv[1:5]
b = {"version": 2, "units": json.load(open(u))["units"], "ort": json.load(open(o))["questions"], "verbs": json.load(open(v))["verbs"]}
json.dump(b, open(out, "w"), ensure_ascii=False, separators=(",", ":"))
print(len(b["units"]), "units,", len(b["ort"]), "ORT questions,", len(b["verbs"]), "verbs")
