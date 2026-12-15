"""Invole leerners to learn — Telegram bot (aiogram 3).

The bot only greets, opens the Mini App and sends study reminders.
Everything else (level test, words, flashcards, exercises, AI tutor) lives in the Mini App.

Run:  python -m bot.main
"""
import asyncio
import hashlib
import json
import logging
from datetime import datetime
from zoneinfo import ZoneInfo

from aiogram import Bot, Dispatcher, F, Router
from aiogram.client.default import DefaultBotProperties
from aiogram.filters import Command, CommandStart
from aiogram.types import (
    BotCommand, FSInputFile, InlineKeyboardButton, InlineKeyboardMarkup, Message, ReplyKeyboardRemove, WebAppInfo,
)

from . import db, web
from .config import BOT_TOKEN, PUBLIC_URL, ROBOT_IMAGE, TELEGRAM_PROXY, TIMEZONE, USE_WEBHOOK, WEB_PORT, WEBAPP_URL
from .i18n import LANGS, guess_lang, norm, t

router = Router()
TZ = ZoneInfo(TIMEZONE)


async def user_lang(m: Message) -> str:
    u = await db.get_user(m.from_user.id)
    return norm((u or {}).get("lang") or guess_lang(m.from_user.language_code))


def app_kb(lang: str, text_key: str = "open_btn") -> InlineKeyboardMarkup | None:
    if not WEBAPP_URL:
        return None
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t(lang, text_key), web_app=WebAppInfo(url=WEBAPP_URL))]])


async def send_app_button(m: Message, lang: str, text: str):
    kb = app_kb(lang)
    await m.answer(text if kb else f"{text}\n\n{t(lang, 'no_url')}", reply_markup=kb)


@router.message(CommandStart())
async def start(m: Message):
    await db.upsert_user(m.from_user.id, m.from_user.first_name or "friend")
    lang = await user_lang(m)
    caption = t(lang, "greet", name=m.from_user.first_name or "friend")
    # ReplyKeyboardRemove clears the old menu keyboard of earlier bot versions
    if ROBOT_IMAGE.exists():
        await m.answer_photo(FSInputFile(ROBOT_IMAGE), caption=caption, reply_markup=ReplyKeyboardRemove())
    else:
        await m.answer(caption, reply_markup=ReplyKeyboardRemove())
    await send_app_button(m, lang, t(lang, "use_app"))


@router.message(Command("app"))
async def app_cmd(m: Message):
    lang = await user_lang(m)
    await send_app_button(m, lang, t(lang, "use_app"))


@router.message(Command("help"))
async def help_cmd(m: Message):
    lang = await user_lang(m)
    await send_app_button(m, lang, t(lang, "help"))


@router.message(F.web_app_data)
async def webapp_result(m: Message):
    """A statically hosted Mini App sends {"xp": n} after a game via Telegram.WebApp.sendData."""
    try:
        xp = int(json.loads(m.web_app_data.data).get("xp", 0))
    except Exception:
        xp = 0
    if 0 < xp <= 200:
        await db.add_xp(m.from_user.id, xp)
        await m.answer(t(await user_lang(m), "game_saved", xp=xp))


@router.message()
async def anything_else(m: Message):
    """Old menu buttons and any other message: point to the app."""
    lang = await user_lang(m)
    await send_app_button(m, lang, t(lang, "use_app"))


# ───────────────────────── reminders ─────────────────────────
async def reminder_loop(bot: Bot):
    last = None
    while True:
        now = datetime.now(TZ).strftime("%H:%M")
        if now != last:
            last = now
            for u in await db.users_with_time(now):
                lang = norm(u.get("lang"))
                try:
                    await bot.send_message(u["id"], t(lang, "reminder", name=u["name"]), reply_markup=app_kb(lang, "review_btn"))
                except Exception as e:  # user blocked the bot, etc.
                    logging.warning("reminder to %s failed: %s", u["id"], e)
        await asyncio.sleep(20)


async def setup_bot(bot: Bot):
    """Command list and the blue app button next to the message field (never block start-up)."""
    try:
        for lang in LANGS:
            cmds = [BotCommand(command=c, description=t(lang, f"cmd_{c}")) for c in ("start", "app", "help")]
            await bot.set_my_commands(cmds, language_code=None if lang == "en" else lang)
        if WEBAPP_URL:
            from aiogram.types import MenuButtonWebApp
            await bot.set_chat_menu_button(menu_button=MenuButtonWebApp(text="Invole", web_app=WebAppInfo(url=WEBAPP_URL)))
    except Exception as e:
        logging.warning("Bot setup skipped: %s", e)


async def main():
    logging.basicConfig(level=logging.INFO)
    if not BOT_TOKEN:
        raise SystemExit("BOT_TOKEN is missing: fill in the .env file (see .env.example).")
    if not WEBAPP_URL:
        logging.warning("PUBLIC_URL is not set: the bot cannot open the Mini App (see deploy/DEPLOY.md).")
    await db.init()
    session = None
    if TELEGRAM_PROXY:  # optional: reach Telegram through an HTTP(S) proxy
        from aiogram.client.session.aiohttp import AiohttpSession
        session = AiohttpSession(proxy=TELEGRAM_PROXY)
    bot = Bot(BOT_TOKEN, session=session, default=DefaultBotProperties(parse_mode="HTML"))
    dp = Dispatcher()
    dp.include_router(router)
    await setup_bot(bot)
    asyncio.create_task(reminder_loop(bot))
    if USE_WEBHOOK and PUBLIC_URL:
        # Telegram sends updates to https://<server>/tg/webhook, checked with a secret header
        from aiogram.webhook.aiohttp_server import SimpleRequestHandler
        secret = hashlib.sha256(BOT_TOKEN.encode()).hexdigest()[:32]
        hook = SimpleRequestHandler(dispatcher=dp, bot=bot, secret_token=secret)
        runner = await web.start(WEB_PORT, extra=lambda app: hook.register(app, path="/tg/webhook"))
        await bot.set_webhook(f"{PUBLIC_URL}/tg/webhook", secret_token=secret, allowed_updates=dp.resolve_used_update_types())
        logging.info("Webhook mode: %s/tg/webhook · Mini App: %s", PUBLIC_URL, WEBAPP_URL)
        try:
            await asyncio.Event().wait()
        finally:
            await runner.cleanup()
            await bot.session.close()
        return
    runner = await web.start(WEB_PORT)
    logging.info("Mini App server: http://0.0.0.0:%s/app/  (public: %s)", WEB_PORT, WEBAPP_URL or "not set")
    try:
        await bot.delete_webhook()  # polling does not work while a webhook (e.g. from Render) is set
        await dp.start_polling(bot)
    finally:
        await runner.cleanup()


if __name__ == "__main__":
    asyncio.run(main())
