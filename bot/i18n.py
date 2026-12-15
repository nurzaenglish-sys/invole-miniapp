"""Bot texts (English, Russian, Kyrgyz). Learning itself happens in the Mini App."""
LANGS = {"en": "🇬🇧 English", "ru": "🇷🇺 Русский", "ky": "🇰🇬 Кыргызча"}
DEFAULT = "en"

GOALS = {
    "ielts": {"en": "🎓 IELTS / CEFR", "ru": "🎓 IELTS / CEFR", "ky": "🎓 IELTS / CEFR"},
    "uni": {"en": "🏛 University studies", "ru": "🏛 Учёба в вузе", "ky": "🏛 ЖОЖдо окуу"},
    "talk": {"en": "💬 Free conversation", "ru": "💬 Свободное общение", "ky": "💬 Эркин баарлашуу"},
    "career": {"en": "💼 Work & career", "ru": "💼 Работа и карьера", "ky": "💼 Жумуш жана карьера"},
    "travel": {"en": "✈️ Travel", "ru": "✈️ Путешествия", "ky": "✈️ Саякат"},
    "media": {"en": "📚 Books, films & internet", "ru": "📚 Книги, кино и интернет", "ky": "📚 Китептер, кино жана интернет"},
}

OBSTACLES = {
    "time": {"en": "⏳ Not enough time", "ru": "⏳ Не хватает времени", "ky": "⏳ Убакыт жетишпейт"},
    "forget": {"en": "🧠 I forget words quickly", "ru": "🧠 Быстро забываю слова", "ky": "🧠 Сөздөрдү тез унутам"},
    "fear": {"en": "😶 I'm afraid to speak", "ru": "😶 Боюсь говорить", "ky": "😶 Сүйлөөгө тартынам"},
    "grammar": {"en": "📐 Grammar is hard", "ru": "📐 Грамматика даётся тяжело", "ky": "📐 Грамматика кыйын"},
    "listen": {"en": "🎧 Hard to understand by ear", "ru": "🎧 Сложно понимать на слух", "ky": "🎧 Угуп түшүнүү кыйын"},
    "motivation": {"en": "🔋 Lack of motivation", "ru": "🔋 Не хватает мотивации", "ky": "🔋 Мотивация жетишпейт"},
}

T = {
    "greet": {
        "en": "👋 Hello, <b>{name}</b>!\n\nI'm <b>Invole</b>, your English learning friend.\nEverything happens in the app: your level test, words, flashcards, exercises and the AI tutor.\n\n👇 Tap the button to start.",
        "ru": "👋 Привет, <b>{name}</b>!\n\nЯ — <b>Invole</b>, твой друг для изучения английского.\nВсё происходит в приложении: тест уровня, слова, карточки, упражнения и AI-репетитор.\n\n👇 Нажми кнопку, чтобы начать.",
        "ky": "👋 Салам, <b>{name}</b>!\n\nМен — <b>Invole</b>, англис тилин үйрөнүүдөгү досуңмун.\nБаары колдонмодо: деңгээл тести, сөздөр, карточкалар, көнүгүүлөр жана AI мугалим.\n\n👇 Баштоо үчүн баскычты бас.",
    },
    "open_btn": {"en": "🚀 Open Invole", "ru": "🚀 Открыть Invole", "ky": "🚀 Invole ачуу"},
    "use_app": {"en": "Everything is in the app now 👇", "ru": "Теперь всё в приложении 👇", "ky": "Эми баары колдонмодо 👇"},
    "help": {
        "en": "ℹ️ <b>Invole</b> works in the Mini App.\n\n• /start — open the app\n• /app — the app button\n\nIn the app: level test, words, flashcards, exercises, AI tutor and study reminders.",
        "ru": "ℹ️ <b>Invole</b> работает в Mini App.\n\n• /start — открыть приложение\n• /app — кнопка приложения\n\nВ приложении: тест уровня, слова, карточки, упражнения, AI-репетитор и напоминания.",
        "ky": "ℹ️ <b>Invole</b> Mini App аркылуу иштейт.\n\n• /start — колдонмону ачуу\n• /app — колдонмо баскычы\n\nКолдонмодо: деңгээл тести, сөздөр, карточкалар, көнүгүүлөр, AI мугалим жана эскертмелер.",
    },
    "no_url": {"en": "⚙️ The app is not connected yet: the administrator needs to set PUBLIC_URL in the .env file.", "ru": "⚙️ Приложение ещё не подключено: администратору нужно указать PUBLIC_URL в файле .env.", "ky": "⚙️ Колдонмо азырынча туташкан эмес: администратор .env файлына PUBLIC_URL жазышы керек."},
    "game_saved": {"en": "🎮 Result saved: +{xp} XP", "ru": "🎮 Результат сохранён: +{xp} XP", "ky": "🎮 Жыйынтык сакталды: +{xp} XP"},
    "reminder": {"en": "⏰ {name}, it's study time! Take 10 minutes — let's review your words.", "ru": "⏰ {name}, время занятия! Удели 10 минут — повторим слова.", "ky": "⏰ {name}, сабак убактысы келди! 10 мүнөт бөл — сөздөрдү кайталайбыз."},
    "review_btn": {"en": "📚 Start review", "ru": "📚 Начать повторение", "ky": "📚 Кайталоону баштоо"},
    "cmd_start": {"en": "Open Invole", "ru": "Открыть Invole", "ky": "Invole ачуу"},
    "cmd_app": {"en": "App button", "ru": "Кнопка приложения", "ky": "Колдонмо баскычы"},
    "cmd_help": {"en": "Help", "ru": "Помощь", "ky": "Жардам"},
}


def norm(lang: str | None) -> str:
    return lang if lang in LANGS else DEFAULT


def t(lang: str | None, key: str, **kw) -> str:
    entry = T[key]
    text = entry.get(norm(lang)) or entry[DEFAULT]
    return text.format(**kw) if kw else text


def guess_lang(code: str | None) -> str | None:
    code = (code or "").lower()
    for k in LANGS:
        if code.startswith(k):
            return k
    return None
