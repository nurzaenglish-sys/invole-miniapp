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

## Группы по уровням, уроки по книгам и ОРТ

Работает только в Cloudflare-версии (`cloudflare/classes.js`).

1. **Учитель.** Напишите боту в личку `/teacher` (первый написавший становится учителем; можно также задать
   переменную `ADMIN_IDS` — Telegram ID через запятую).
2. **Уроки.** Отправьте боту файл `lessons.json` (его нет в репозитории — см. `lessons/README.md`).
3. **Группы.** Создайте группы A1, A2, B1, B2, C1, C2 и «ОРТ и олимпиада». В каждой: настройки → включите «Темы»,
   добавьте бота администратором (права: управлять темами, приглашать, закреплять) и напишите `/setgroup A1`
   (или `B1`, `ORT` …). Бот сам создаст темы: 📢 Уроки, 🎧 Listening, 📖 Reading, ✍️ Writing, 🗣 Speaking,
   📝 Домашнее задание, 💬 Общий чат (в ОРТ-группе: ОРТ, Олимпиада, Пробные тесты, Разбор ошибок).
4. **Канал.** Добавьте бота в канал администратором и напишите ему в личку `/channel @ваш_канал` — бот опубликует
   и закрепит пост «Пройти тест и вступить в группу».

Ученик проходит тест уровня в приложении и вступает по ссылке своей группы: бот одобряет заявку, только если
уровень совпадает (в ОРТ-группу — всех). Каждый учебный день (по умолчанию пн–сб, 18:00, часовой пояс `TIMEZONE`)
бот публикует одну часть юнита: урок → ДЗ → чтение с опросами → слова с опросами → говорение → письмо.
Группам A1 добавляется Sounds & Speaking, B1/B2 — «глагол дня» из Verb Power. В ОРТ-группе — 3 вопроса ОРТ в день,
глагол дня, в теме «🏆 Олимпиада» — Verb Power Workbook: день — текст на словообразование (ответы под спойлером),
день — 10 опросов A–D по тому же юниту; по субботам пробный тест (20 вопросов, 30 минут).

Команды учителя в группе: `/next`, `/unit 5`, `/time 18:00`, `/days 1,3,5`, `/pause`, `/resume`, `/status`,
`/report` (отчёт по ДЗ и опросам приходит учителю в личку).

### Произношение слов
Отдельные слова озвучиваются записями носителей языка из Wiktionary / Wikimedia Commons (лицензии CC BY-SA и др., авторы указаны на страницах файлов Commons). Фразы и слова без записи озвучивает Workers AI (Deepgram Aura). Записи сохраняются в D1 (таблица `tts`). Проверка: `/say?t=word&debug=1`.
