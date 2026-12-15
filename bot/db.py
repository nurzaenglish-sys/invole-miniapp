"""SQLite storage (aiosqlite)."""
import json
import time

import aiosqlite

from . import srs

from .config import DB_PATH

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    name TEXT,
    lang TEXT,                  -- 'en' | 'ru' | 'ky'
    goal TEXT,
    level TEXT,
    level_source TEXT,          -- 'self', 'test' (ILTL test) or 'efset'
    efset_score INTEGER,
    test_score INTEGER,
    obstacles TEXT DEFAULT '[]',
    per_day INTEGER DEFAULT 1,
    times TEXT DEFAULT '[]',    -- ["09:00", "20:00"]
    xp INTEGER DEFAULT 0,
    onboarded INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS folders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS folder_words (
    folder_id INTEGER NOT NULL,
    word TEXT NOT NULL,
    correct INTEGER DEFAULT 0,
    wrong INTEGER DEFAULT 0,
    ivl REAL DEFAULT 0,         -- spaced-repetition interval, days
    due INTEGER DEFAULT 0,      -- unix time of the next review (0 = new word)
    added INTEGER DEFAULT 0,    -- unix time the word was added
    PRIMARY KEY (folder_id, word)
);
"""


async def init() -> None:
    async with aiosqlite.connect(DB_PATH) as db:
        await db.executescript(SCHEMA)
        cols = {r[1] for r in await (await db.execute("PRAGMA table_info(users)")).fetchall()}
        if "lang" not in cols:  # databases created by the first version
            await db.execute("ALTER TABLE users ADD COLUMN lang TEXT")
        if "efset_score" not in cols:
            await db.execute("ALTER TABLE users ADD COLUMN efset_score INTEGER")
        wcols = {r[1] for r in await (await db.execute("PRAGMA table_info(folder_words)")).fetchall()}
        for col, decl in (("ivl", "REAL DEFAULT 0"), ("due", "INTEGER DEFAULT 0"), ("added", "INTEGER DEFAULT 0")):
            if col not in wcols:
                await db.execute(f"ALTER TABLE folder_words ADD COLUMN {col} {decl}")
        await db.commit()


async def _fetch(sql: str, args=(), one=False):
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        cur = await db.execute(sql, args)
        rows = await cur.fetchall()
        rows = [dict(r) for r in rows]
        return (rows[0] if rows else None) if one else rows


async def _exec(sql: str, args=()) -> int:
    async with aiosqlite.connect(DB_PATH) as db:
        cur = await db.execute(sql, args)
        await db.commit()
        return cur.lastrowid


# ---- users ----
async def get_user(uid: int):
    u = await _fetch("SELECT * FROM users WHERE id=?", (uid,), one=True)
    if u:
        u["obstacles"] = json.loads(u["obstacles"] or "[]")
        u["times"] = json.loads(u["times"] or "[]")
    return u


async def upsert_user(uid: int, name: str) -> None:
    await _exec(
        "INSERT INTO users (id, name) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name",
        (uid, name),
    )


async def update_user(uid: int, **fields) -> None:
    for k, v in fields.items():
        if isinstance(v, (list, dict)):
            fields[k] = json.dumps(v)
    cols = ", ".join(f"{k}=?" for k in fields)
    await _exec(f"UPDATE users SET {cols} WHERE id=?", (*fields.values(), uid))


async def add_xp(uid: int, xp: int) -> None:
    await _exec("UPDATE users SET xp = xp + ? WHERE id=?", (xp, uid))


async def users_with_time(hhmm: str):
    rows = await _fetch("SELECT id, name, lang, times FROM users WHERE onboarded=1")
    return [r for r in rows if hhmm in json.loads(r["times"] or "[]")]


# ---- folders ----
async def folders(uid: int):
    return await _fetch(
        "SELECT f.id, f.name, COUNT(fw.word) AS n FROM folders f "
        "LEFT JOIN folder_words fw ON fw.folder_id=f.id WHERE f.user_id=? GROUP BY f.id ORDER BY f.id",
        (uid,),
    )


async def folder(uid: int, fid: int):
    return await _fetch("SELECT * FROM folders WHERE id=? AND user_id=?", (fid, uid), one=True)


async def create_folder(uid: int, name: str) -> int:
    return await _exec("INSERT INTO folders (user_id, name) VALUES (?, ?)", (uid, name))


async def rename_folder(uid: int, fid: int, name: str) -> None:
    await _exec("UPDATE folders SET name=? WHERE id=? AND user_id=?", (name, fid, uid))


async def delete_folder(uid: int, fid: int) -> None:
    if await folder(uid, fid):
        await _exec("DELETE FROM folder_words WHERE folder_id=?", (fid,))
        await _exec("DELETE FROM folders WHERE id=?", (fid,))


async def folder_words(fid: int):
    return await _fetch("SELECT * FROM folder_words WHERE folder_id=? ORDER BY rowid", (fid,))


async def add_word(fid: int, word: str) -> None:
    await _exec("INSERT OR IGNORE INTO folder_words (folder_id, word, added) VALUES (?, ?, ?)", (fid, word, int(time.time())))


async def remove_word(fid: int, word: str) -> None:
    await _exec("DELETE FROM folder_words WHERE folder_id=? AND word=?", (fid, word))


async def mark(fid: int, word: str, ok: bool, grade: int | None = None) -> None:
    """Record an answer and move the word along its review schedule (grade -1: practice only)."""
    row = await _fetch("SELECT ivl FROM folder_words WHERE folder_id=? AND word=?", (fid, word), one=True)
    if not row:
        return
    col = "correct" if ok else "wrong"
    if grade == -1:  # free practice: count the answer, keep the review schedule
        await _exec(f"UPDATE folder_words SET {col}={col}+1 WHERE folder_id=? AND word=?", (fid, word))
        return
    if grade is None:
        grade = 2 if ok else 0
    ivl, due = srs.schedule(row["ivl"], grade)
    await _exec(f"UPDATE folder_words SET {col}={col}+1, ivl=?, due=? WHERE folder_id=? AND word=?", (ivl, due, fid, word))
