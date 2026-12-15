"""Web server: serves the Mini App and a small JSON API shared with the bot.

Every API request must carry Telegram's signed `initData` in the X-Init-Data header;
the signature is checked with the bot token, so a user can only touch their own data.
"""
import hashlib
import hmac
import json
import time
from urllib.parse import parse_qsl

from aiohttp import web

from . import ai, db
from .config import BOT_TOKEN, ROOT
from .content import LEVELS, WORD_INDEX
from .i18n import GOALS, LANGS, OBSTACLES

WEBAPP_DIR = ROOT / "webapp"
MAX_AGE = 24 * 3600


def verify_init_data(init_data: str, token: str = BOT_TOKEN) -> dict | None:
    """Return the Telegram user dict if init_data is authentic, else None."""
    try:
        pairs = dict(parse_qsl(init_data, strict_parsing=True))
    except ValueError:
        return None
    received = pairs.pop("hash", None)
    if not received:
        return None
    check = "\n".join(f"{k}={v}" for k, v in sorted(pairs.items()))
    secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    calc = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(calc, received):
        return None
    if time.time() - int(pairs.get("auth_date", 0)) > MAX_AGE:
        return None
    try:
        return json.loads(pairs["user"])
    except (KeyError, ValueError):
        return None


@web.middleware
async def auth(request: web.Request, handler):
    if request.path.startswith("/api/"):
        user = verify_init_data(request.headers.get("X-Init-Data", ""))
        if not user:
            return web.json_response({"error": "unauthorized"}, status=401)
        request["uid"] = int(user["id"])
        await db.upsert_user(request["uid"], user.get("first_name") or "friend")
    return await handler(request)


async def body(request: web.Request) -> dict:
    try:
        data = await request.json()
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


async def owned_folder(request: web.Request) -> int:
    fid = int(request.match_info["fid"])
    if not await db.folder(request["uid"], fid):
        raise web.HTTPNotFound()
    return fid


# ---- handlers ----
async def get_state(request: web.Request):
    uid = request["uid"]
    u = await db.get_user(uid)
    folders = []
    for f in await db.folders(uid):
        ws = await db.folder_words(f["id"])
        folders.append({
            "id": f["id"], "name": f["name"],
            "words": [{"w": w["word"], "ok": w["correct"], "bad": w["wrong"], "ivl": w["ivl"] or 0, "due": w["due"] or 0, "added": w["added"] or 0}
                      for w in ws if w["word"] in WORD_INDEX],
        })
    return web.json_response({
        "name": u["name"], "lang": u["lang"], "goal": u["goal"], "level": u["level"],
        "testScore": u["test_score"] if u["level_source"] == "test" else None,
        "efsetScore": u["efset_score"] if u["level_source"] == "efset" else None,
        "obstacles": u["obstacles"], "perDay": u["per_day"], "times": u["times"] or ["20:00"],
        "xp": u["xp"], "onboarded": bool(u["onboarded"]), "folders": folders, "ai": ai.available(),
    })


async def save_profile(request: web.Request):
    d = await body(request)
    fields = {}
    if d.get("lang") in LANGS:
        fields["lang"] = d["lang"]
    if d.get("goal") in GOALS:
        fields["goal"] = d["goal"]
    if d.get("level") in LEVELS:
        fields["level"] = d["level"]
        score, efset = d.get("testScore"), d.get("efsetScore")
        if isinstance(score, int) and 0 <= score <= 24:
            fields.update(level_source="test", test_score=score)
        elif isinstance(efset, int) and 0 <= efset <= 100:
            fields.update(level_source="efset", efset_score=efset)
        else:
            fields["level_source"] = "self"
    if isinstance(d.get("obstacles"), list):
        fields["obstacles"] = [o for o in d["obstacles"] if o in OBSTACLES]
    if d.get("perDay") in (1, 2):
        fields["per_day"] = d["perDay"]
    if isinstance(d.get("times"), list):
        times = sorted({t for t in d["times"] if isinstance(t, str) and len(t) == 5 and t[2] == ":"})
        fields["times"] = times[:2]
    if d.get("onboarded") is True:
        fields["onboarded"] = 1
    if fields:
        await db.update_user(request["uid"], **fields)
    return web.json_response({"ok": True})


async def create_folder(request: web.Request):
    name = str((await body(request)).get("name", "")).strip()[:40]
    if not name:
        raise web.HTTPBadRequest()
    fid = await db.create_folder(request["uid"], name)
    return web.json_response({"id": fid, "name": name, "words": []})


async def rename_folder(request: web.Request):
    fid = await owned_folder(request)
    name = str((await body(request)).get("name", "")).strip()[:40]
    if not name:
        raise web.HTTPBadRequest()
    await db.rename_folder(request["uid"], fid, name)
    return web.json_response({"ok": True})


async def delete_folder(request: web.Request):
    fid = await owned_folder(request)
    await db.delete_folder(request["uid"], fid)
    return web.json_response({"ok": True})


async def add_word(request: web.Request):
    fid = await owned_folder(request)
    word = str((await body(request)).get("word", ""))
    if word not in WORD_INDEX:
        raise web.HTTPBadRequest()
    await db.add_word(fid, word)
    await db.add_xp(request["uid"], 2)
    return web.json_response({"ok": True})


async def remove_word(request: web.Request):
    fid = await owned_folder(request)
    await db.remove_word(fid, request.match_info["word"])
    return web.json_response({"ok": True})


async def progress(request: web.Request):
    """Game results: {"results": [{"fid": 1, "word": "habit", "ok": true, "grade": 2}], "xp": 25}
    grade (optional): 0 again, 1 hard, 2 good, 3 easy — drives the review schedule."""
    d = await body(request)
    uid = request["uid"]
    mine = {f["id"] for f in await db.folders(uid)}
    for r in (d.get("results") or [])[:100]:
        if isinstance(r, dict) and r.get("fid") in mine and r.get("word") in WORD_INDEX:
            g = r.get("grade")
            g = -1 if r.get("practice") else (g if isinstance(g, int) and 0 <= g <= 3 else None)
            await db.mark(r["fid"], r["word"], bool(r.get("ok")), g)
    xp = d.get("xp")
    if isinstance(xp, int) and 0 < xp <= 200:
        await db.add_xp(uid, xp)
    return web.json_response({"ok": True})


async def ai_chat(request: web.Request):
    """{"messages": [{"role": "user"|"assistant", "content": "..."}]} -> {"reply": "..."} or {"error": code}"""
    uid = request["uid"]
    u = await db.get_user(uid)
    words = [w["word"] for f in await db.folders(uid) for w in await db.folder_words(f["id"])]
    try:
        text = await ai.reply(uid, (await body(request)).get("messages"), {**u, "words": words})
    except ai.AIError as e:
        return web.json_response({"error": e.code})
    return web.json_response({"reply": text})


async def index(_):
    raise web.HTTPFound("/app/")


async def health(_):
    return web.Response(text="ok")


async def app_index(_):
    return web.FileResponse(WEBAPP_DIR / "index.html")


def make_app() -> web.Application:
    app = web.Application(middlewares=[auth])
    app.router.add_get("/", index)
    app.router.add_get("/health", health)
    app.router.add_get("/app/", app_index)
    app.router.add_static("/app/", WEBAPP_DIR)
    app.router.add_get("/api/state", get_state)
    app.router.add_post("/api/profile", save_profile)
    app.router.add_post("/api/folders", create_folder)
    app.router.add_patch("/api/folders/{fid:\\d+}", rename_folder)
    app.router.add_delete("/api/folders/{fid:\\d+}", delete_folder)
    app.router.add_post("/api/folders/{fid:\\d+}/words", add_word)
    app.router.add_delete("/api/folders/{fid:\\d+}/words/{word}", remove_word)
    app.router.add_post("/api/progress", progress)
    app.router.add_post("/api/ai", ai_chat)
    return app


async def start(port: int, extra=None) -> web.AppRunner:
    """Serve the Mini App and API; `extra(app)` can add routes (the Telegram webhook)."""
    app = make_app()
    if extra:
        extra(app)
    runner = web.AppRunner(app)
    await runner.setup()
    await web.TCPSite(runner, "0.0.0.0", port).start()
    return runner
