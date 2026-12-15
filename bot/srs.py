"""Spaced repetition (a light FSRS/SM-2 style schedule), shared by the bot and the Mini App.

grade: 0 = again, 1 = hard, 2 = good, 3 = easy.   ivl is in days.
Retention is estimated as R = 0.9 ** (elapsed / ivl): ~90% when a review falls due.
The Mini App (webapp/index.html, function `schedule`) uses the same numbers.
"""
import time

DAY = 86400
MASTERED_DAYS = 21  # interval from which a word counts as mastered


def schedule(ivl: float, grade: int, now: int | None = None) -> tuple[float, int]:
    """Return (new_interval_days, due_timestamp)."""
    now = int(now or time.time())
    ivl = float(ivl or 0)
    if grade <= 0:
        new = 0.0
    elif grade == 1:
        new = max(1.0, ivl * 1.2)
    elif grade == 2:
        new = 1.0 if ivl < 1 else ivl * 2.5
    else:
        new = 3.0 if ivl < 1 else ivl * 3.5
    new = min(round(new, 2), 365.0)
    due = now + (int(new * DAY) if new else 10 * 60)  # "again": back in 10 minutes
    return new, due


def mastered(row: dict) -> bool:
    return float(row.get("ivl") or 0) >= MASTERED_DAYS
