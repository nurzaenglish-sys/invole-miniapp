"""Word bank (shared with the Mini App server for validation)."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORDS: dict[str, list[dict]] = json.loads((ROOT / "data" / "words.json").read_text("utf-8"))
LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"]
WORD_INDEX = {w["w"]: {**w, "level": lvl} for lvl, ws in WORDS.items() for w in ws}
