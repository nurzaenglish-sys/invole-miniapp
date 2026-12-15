# Cloudflare Workers'ga o'rnatish (bepul, server uxlamaydi)

Bitta Worker hammasini qiladi: Telegram bot (webhook), Mini App, API, AI suhbat (Gemini) va har daqiqalik
eslatmalar. Ma'lumotlar bepul **D1** bazasida saqlanadi va o'chib ketmaydi. Manzil bepul:
`https://invole-bot.<sizning-nomingiz>.workers.dev`.

Bepul tarif chegaralari: kuniga 100 000 so'rov, D1 — 5 GB. Kichik va o'rta guruh uchun yetarli.

## 1-usul: tugma bilan (kompyutersiz ham bo'ladi)

1. Oching: https://deploy.workers.cloudflare.com/?url=https://github.com/nurzaenglish-sys/invole-miniapp
2. Cloudflare'ga kiring yoki bepul ro'yxatdan o'ting (karta so'ralmaydi), GitHub'ni ulang.
3. So'ralganda kiriting:
   - `BOT_TOKEN` — @BotFather'dan olingan token
   - `GEMINI_API_KEY` — https://aistudio.google.com/apikey (bepul, AI suhbat uchun)
4. **Deploy** ni bosing. 1–2 daqiqada Worker manzili chiqadi.
5. **Bir marta** brauzerda oching: `https://<worker-manzili>/setup`
   `{"webhook":true,"menu":true}` chiqsa — bot va Mini App tugmasi ulandi.
6. Telegram'da botga `/start` yozing.

## 2-usul: kompyuterdan (Node.js kerak)

```bash
npx wrangler login
```

```bash
npx wrangler secret put BOT_TOKEN
```

```bash
npx wrangler secret put GEMINI_API_KEY
```

```bash
npx wrangler deploy
```

So'ng `https://<worker-manzili>/setup` ni bir marta oching.

## Eslatmalar

- Bir bot tokeni bir vaqtda faqat bitta joyda ishlaydi. Worker'ga o'tgach, Python botni (VPS, Render) o'chiring.
- Eslatma vaqti `TIMEZONE` bo'yicha (`wrangler.jsonc`, standart: Asia/Tashkent).
- Loglarni ko'rish: Cloudflare dashboard → Workers → invole-bot → Logs.
