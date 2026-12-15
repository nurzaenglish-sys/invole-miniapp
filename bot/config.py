import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

BOT_TOKEN = os.getenv("BOT_TOKEN", "")
# HTTPS address of this server, e.g. https://invole.example.uz (on Render it is filled in automatically)
PUBLIC_URL = (os.getenv("PUBLIC_URL") or os.getenv("RENDER_EXTERNAL_URL") or "").rstrip("/")
WEB_PORT = int(os.getenv("PORT") or os.getenv("WEB_PORT") or "8080")  # Render passes PORT
# Webhook mode (Telegram calls the server) instead of polling; on by default on Render
USE_WEBHOOK = os.getenv("USE_WEBHOOK", "1" if os.getenv("RENDER") else "0") == "1"
# Mini App address: served by this bot at /app/ (synced with the bot), or any static hosting (offline mode)
WEBAPP_URL = os.getenv("WEBAPP_URL", "") or (f"{PUBLIC_URL}/app/" if PUBLIC_URL else "")
TELEGRAM_PROXY = os.getenv("TELEGRAM_PROXY", "")  # optional, e.g. http://127.0.0.1:3128
TIMEZONE = os.getenv("TIMEZONE", "Asia/Tashkent")
DB_PATH = os.getenv("DB_PATH", str(ROOT / "itc_bot.db"))
ROBOT_IMAGE = ROOT / "assets" / "robot.png"
BOT_NAME = "Invole leerners to learn"
