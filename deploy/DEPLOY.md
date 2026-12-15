# Serverga o'rnatish — Mini App Telegram ichida ochilishi uchun

Telegram Mini App'ni faqat **HTTPS** manzildan ochadi. Bu to'plam bot, Mini App serveri va
**Caddy**'ni birga ishga tushiradi. Caddy HTTPS sertifikatini avtomatik oladi va yangilab turadi.

## 1. Server

Istalgan VPS (Ubuntu 22.04/24.04, 1 GB RAM yetadi). Masalan: Hetzner, DigitalOcean, AWS Lightsail yoki mahalliy provayder.
80 va 443 portlari ochiq bo'lishi kerak.

## 2. Domen (sotib olish shart emas)

Domeningiz bo'lmasa, bepul **sslip.io** dan foydalaning: server IP'si `203.0.113.10` bo'lsa,
domen `203-0-113-10.sslip.io` bo'ladi (nuqtalar o'rniga chiziqcha).
O'z domeningiz bo'lsa (masalan `app.itc.uz`), uning A-yozuvini server IP'siga yo'naltiring.

## 3. Docker o'rnatish

```bash
curl -fsSL https://get.docker.com | sh
```

## 4. Loyihani yuklash

Kompyuteringizdan (zip ichidagi papkani):

```bash
scp -r itc-english-bot root@203.0.113.10:/opt/
```

## 5. `.env` ni to'ldirish

```bash
cd /opt/itc-english-bot && nano .env
```

Quyidagilar bo'lsin (o'z IP yoki domeningizni yozing):

```
BOT_TOKEN=...            # @BotFather bergan token
DOMAIN=203-0-113-10.sslip.io
PUBLIC_URL=https://203-0-113-10.sslip.io
TIMEZONE=Asia/Tashkent
GEMINI_API_KEY=...       # AI chat uchun, bepul (ixtiyoriy) — https://aistudio.google.com/apikey
# yoki ANTHROPIC_API_KEY=...  (Claude, pullik)
```

`TELEGRAM_PROXY` serverda kerak emas — uni yozmang.

## 6. Ishga tushirish

```bash
docker compose up -d --build
```

Tekshirish:

```bash
docker compose logs -f bot
```

Brauzerda `https://203-0-113-10.sslip.io/app/` ochilsa — tayyor. Endi botda:
- `/start` dan keyin **«🚀 Invole'ni ochish»** tugmasi Mini App'ni ochadi;
- xabar yozish maydoni yonidagi ko'k **«Invole»** tugmasi ham Mini App'ni ochadi.

## Yangilash

```bash
docker compose up -d --build
```

Ma'lumotlar (`bot_data` volume) yangilashda saqlanib qoladi.

## Muhim

- Bitta token bilan bot faqat **bitta joyda** ishlashi mumkin. Serverda ishga tushirgach,
  boshqa joyda (kompyuter, Claude sessiyasi) ishlayotgan nusxasini to'xtating —
  aks holda Telegram `Conflict: terminated by other getUpdates request` xatosini beradi.
- `.env` faylini hech kimga bermang.
