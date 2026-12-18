# Invole leerners to learn — Telegram bot + Mini App

Ingliz tili o'rganish uchun Telegram Mini App. **Hamma o'qish Mini App ichida bo'ladi**, bot esa
faqat kutib oladi, ilovani ochadi va dars eslatmalarini yuboradi.

**Interfeys tillari:** 🇬🇧 English (asosiy), 🇷🇺 Русский, 🇰🇬 Кыргызча.

## Bot (chat)

- `/start` — Invole salom beradi va **«🚀 Invole'ni ochish»** tugmasini yuboradi
- `/app` — ilova tugmasi, `/help` — yordam
- Xabar maydoni yonidagi ko'k **Invole** tugmasi ham ilovani ochadi
- 🔔 Foydalanuvchi ilovada tanlagan vaqtda dars eslatmasi keladi («📚 Takrorlashni boshlash» tugmasi bilan)
- Boshqa har qanday xabarga (eski menyu tugmalari ham) ilova tugmasi bilan javob beradi
- Tili: foydalanuvchi ilovada tanlagan til, bo'lmasa Telegram tili

## Mini App

- **Tanishuv:** til → maqsad → daraja (bilmasa ILTL Level Test yoki EF SET bali) → nima xalaqit beradi → birinchi papka va daraja bo'yicha so'zlar
- **Asosiy:** animatsiyali do'st (robot, ayiqcha, sichqon, quyon, mushuk, panda, tulki, pingvin — tanlash mumkin), kunlik reja halqasi, «Takrorlashni boshlash», streak, statistika, vazifalar
- **Kartochkalar:** oraliqli takrorlash (Again / Hard / Good / Easy), jadval serverda saqlanadi
- **Qo'shish:** lug'atdan qidirish, matndan yoki ro'yxatdan so'z topish, daraja bo'yicha so'zlar
- **Mashq:** ILTL Level Test va 6 ta mashq (gap tuzish, test, bo'sh joy, juftlash, harf yig'ish, eshitib yozish)
- **Ombor:** papkalar, qidiruv, Xotira / Ro'yxat / Setka ko'rinishi, filtrlar, eslab qolish foizi
- **AI suhbat:** do'stni bossangiz ochiladi — bepul **Gemini** yoki **Claude** asosida
- Profil: maqsad, daraja, til, dars vaqti (eslatmalar uchun)

**Dizayn (UI UX Pro Max skill bo'yicha):** SVG ikonkalar, kontrast WCAG 4.5:1 dan yuqori, klaviatura fokusi, Esc bilan yopiladigan oynalar, harakatni kamaytirish sozlamasi hisobga olinadi. Skill: `.claude/skills/ui-ux-pro-max`.

## Tuzilishi

```
bot/main.py      — bot: /start, ilova tugmasi, eslatmalar; polling yoki webhook (aiogram 3)
bot/web.py       — Mini App serveri va API (initData tekshiruvi)
bot/db.py        — SQLite baza
bot/srs.py       — takrorlash jadvali (oraliqli takrorlash)
bot/ai.py        — AI suhbat (Gemini yoki Claude)
bot/i18n.py      — bot matnlari: English / Русский / Кыргызча
bot/content.py   — so'zlar bazasini yuklash
data/words.json  — so'zlar bazasi (A1–C2)
webapp/          — Telegram Mini App (index.html, words.js, level_test.js, iltl-logo.svg)
assets/robot.png — salomlashuv rasmi
deploy/          — Docker + Caddy bilan VPS'ga o'rnatish
render.yaml      — Render'ga bir tugma bilan o'rnatish
cloudflare/      — Cloudflare Workers versiyasi (worker.js) · wrangler.jsonc — uning sozlamasi
```

## Ishga tushirish

1. @BotFather'da `/newbot` buyrug'i bilan bot yarating va tokenni oling.
2. `.env.example` faylini `.env` nomi bilan nusxalang, `BOT_TOKEN` va `PUBLIC_URL` ni yozing.
   AI suhbat uchun bittasini yozing: bepul `GEMINI_API_KEY` (https://aistudio.google.com/apikey)
   yoki `ANTHROPIC_API_KEY` (https://platform.claude.com). Kalit bo'lmasa, AI suhbatdan boshqa hammasi ishlaydi.
   `.env` faylini hech kimga yubormang va GitHub'ga yuklamang (`.gitignore` da bor).
3. Kutubxonalarni o'rnating va botni ishga tushiring:

```bash
pip install -r requirements.txt
```

```bash
python -m bot.main
```

### Cloudflare Workers'ga o'rnatish (bepul, tavsiya etiladi)

Server uxlamaydi, baza (D1) o'chmaydi, manzil bepul (`*.workers.dev`). Batafsil: **`cloudflare/README.md`**.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/nurzaenglish-sys/invole-miniapp)

Deploy'dan keyin `https://<worker-manzili>/setup` ni bir marta oching — bot va Mini App tugmasi ulanadi.

### Render'ga o'rnatish

Bu tugma `render.yaml` bo'yicha hammasini o'zi sozlaydi:

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/nurzaenglish-sys/invole-miniapp)

1. Render'ga GitHub orqali kiring va tugmani bosing (yoki **New → Blueprint** → shu repozitoriy).
2. `BOT_TOKEN` (@BotFather'dan) va ixtiyoriy `GEMINI_API_KEY` ni kiriting → **Apply**.
3. 3–5 daqiqada server tayyor bo'ladi (`https://invole-bot.onrender.com` kabi manzil). Bot o'zi webhook'ni,
   Mini App tugmasini va `PUBLIC_URL` ni sozlaydi — qo'shimcha hech narsa kerak emas.

Bepul tarif haqida: 15 daqiqa so'rov bo'lmasa server uxlaydi (birinchi javob ~1 daqiqa kechikadi),
fayllar esa vaqtinchalik — uxlab qolganda yoki qayta deploy qilinganda baza (`*.db`) o'chadi.
Sinov uchun yetarli. Doimiy ishlatish uchun **Starter** tarif + disk oling (`render.yaml` ichidagi
izohga qarang). Bepul tarifda serverni uyg'oq ushlab turish uchun cron-job.org kabi xizmatda har
10 daqiqada `https://<manzil>/health` ni ochadigan vazifa qo'yish mumkin.

### O'z serveringizga (VPS) o'rnatish

Docker + Caddy (avtomatik HTTPS) bilan: **`deploy/DEPLOY.md`** dagi 6 qadamni bajaring.

### Mini App serveri

Bot ishga tushganda o'zi bilan birga kichik veb-server ham ochadi (`WEB_PORT`, odatda 8080).
Bu server Mini App'ni `/app/` manzilida beradi va barcha ma'lumotni (daraja, papkalar, so'zlar,
takrorlash jadvali, XP, dars vaqti) bazada saqlaydi. Bot shu bazadan dars eslatmalarini yuboradi.

Telegram Mini App faqat **HTTPS** manzil bilan ishlaydi. Ikki yo'l bor:

- **Server / VPS + domen:** nginx orqali `https://domeningiz` manzilini `localhost:8080` ga
  yo'naltiring va `.env` faylida `PUBLIC_URL=https://domeningiz` deb yozing.
- **Sinab ko'rish uchun tunnel:** `cloudflared tunnel --url http://localhost:8080` yoki
  `ngrok http 8080` bergan HTTPS manzilni `PUBLIC_URL` ga yozing.

Xavfsizlik: har bir so'rov Telegram imzolagan `initData` bilan tekshiriladi (bot tokeni orqali),
shuning uchun har kim faqat o'z ma'lumotlarini ko'radi va o'zgartiradi.

Agar Mini App'ni oddiy statik hostingga (GitHub Pages) joylasangiz, `WEBAPP_URL` ni o'sha manzilga
qo'ying. Bu holatda Mini App oflayn rejimda ishlaydi: ma'lumotlar faqat telefonda saqlanadi,
AI chat va eslatmalar ishlamaydi.

## So'z qo'shish

`data/words.json` faylidagi kerakli daraja ro'yxatiga yangi obyekt qo'shing (`w`, `ipa`, `pos`, `ru`,
`ky`, `def`, `ex`, `syn`). Shundan keyin `webapp/words.js` faylini qayta yarating:

```bash
python3 -c "import json;open('webapp/words.js','w').write('window.WORDS = '+json.dumps(json.load(open('data/words.json')),ensure_ascii=False)+';\n')"
```

## Группы, уроки по книгам и ОРТ

Cloudflare-версия умеет вести группы по уровням (A1–C2) и группу подготовки к ОРТ: темы по 4 навыкам, уроки по расписанию, опросы, домашние задания с автопроверкой в Mini App, приём в группу по уровню и отчёты учителю. Подробно — `cloudflare/README.md`; уроки из книг загружаются файлом (`lessons/README.md`).
