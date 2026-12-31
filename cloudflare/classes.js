// Level groups and the ORT / Olympiad group: lessons from the author's books, posted on a schedule into
// forum topics (one per skill), quiz polls, homework in the Mini App, join requests by level, teacher reports.
// Book content is NOT in this repository: the teacher sends lessons.json to the bot (see lessons/README.md).
import ORT from "./ort.json";

export const GROUP_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2", "ORT"];
const RANK = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6 };
const TOPICS = {
  level: [["lessons", "📢 Уроки", 0x6fb9f0], ["listening", "🎧 Listening", 0xffd67e], ["reading", "📖 Reading", 0xcb86db],
    ["writing", "✍️ Writing", 0x8eee98], ["speaking", "🗣 Speaking", 0xff93b2], ["homework", "📝 Домашнее задание", 0xfb6f5f], ["chat", "💬 Общий чат", 0x6fb9f0]],
  ORT: [["news", "📢 Объявления и расписание", 0x6fb9f0], ["ort", "🎯 ОРТ — английский", 0xffd67e], ["olymp", "🏆 Олимпиада", 0xcb86db],
    ["mock", "⏱ Пробные тесты", 0x8eee98], ["review", "🔍 Разбор ошибок", 0xff93b2], ["chat", "💬 Общий чат", 0x6fb9f0]],
};
// topics where only the teacher and the bot post (students still vote in polls)
const READONLY = { level: ["lessons", "homework", "reading", "listening"], ORT: ["news", "ort", "mock"] };
// one unit = 6 posts on 6 lesson days
const PARTS = ["lessons", "homework", "reading", "listening", "speaking", "writing"];

export const CLASS_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS lessons (id TEXT PRIMARY KEY, level TEXT, n INTEGER, book TEXT, title TEXT, data TEXT)`,
  `CREATE TABLE IF NOT EXISTS groups (chat_id INTEGER PRIMARY KEY, level TEXT, title TEXT, topics TEXT DEFAULT '{}', invite TEXT,
    teacher_id INTEGER, unit INTEGER DEFAULT 1, part INTEGER DEFAULT 0, days TEXT DEFAULT '1,2,3,4,5,6', time TEXT DEFAULT '18:00',
    paused INTEGER DEFAULT 0, last_day TEXT, ort_pos INTEGER DEFAULT 0, verb_pos INTEGER DEFAULT 0, wb_pos INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS hw (user_id INTEGER, unit_id TEXT, score INTEGER, total INTEGER, answers TEXT, ts INTEGER, PRIMARY KEY (user_id, unit_id))`,
  `CREATE TABLE IF NOT EXISTS polls (poll_id TEXT PRIMARY KEY, chat_id INTEGER, unit_id TEXT, correct INTEGER)`,
  `CREATE TABLE IF NOT EXISTS poll_votes (poll_id TEXT, user_id INTEGER, ok INTEGER, PRIMARY KEY (poll_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS members (user_id INTEGER, chat_id INTEGER, ok INTEGER, ts INTEGER, PRIMARY KEY (user_id, chat_id))`,
  `CREATE TABLE IF NOT EXISTS ort_results (user_id INTEGER, score INTEGER, total INTEGER, ts INTEGER)`,
  `CREATE TABLE IF NOT EXISTS ort_q (i INTEGER PRIMARY KEY, data TEXT)`,
  `CREATE TABLE IF NOT EXISTS verbs (n INTEGER PRIMARY KEY, level TEXT, data TEXT)`,
  `CREATE TABLE IF NOT EXISTS subs (user_id INTEGER, chat_id INTEGER, unit_id TEXT, kind TEXT, name TEXT, ts INTEGER, PRIMARY KEY (user_id, chat_id, unit_id, kind))`,
  `CREATE TABLE IF NOT EXISTS workbook (n INTEGER PRIMARY KEY, data TEXT)`,
];

const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const nowS = () => Math.floor(Date.now() / 1000);
const shuffle = (a, seed = Math.random()) => { a = a.slice(); let x = Math.floor(seed * 2 ** 31) || 7; for (let i = a.length - 1; i > 0; i--) { x = (x * 1103515245 + 12345) % 2 ** 31; const j = x % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export const normAns = s => String(s ?? "").toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”]/g, '"').replace(/[.!?,;:"]+/g, "").replace(/\s+/g, " ").trim();
const accepted = a => String(a).split(/\s+\/\s+|\s+or\s+/).map(normAns).concat(normAns(a));

// ───────── helpers ─────────
export function localNow(env) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: env.TIMEZONE || "Asia/Tashkent", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(new Date()).map(p => [p.type, p.value]));
  const wd = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[parts.weekday];
  return { hhmm: `${parts.hour === "24" ? "00" : parts.hour}:${parts.minute}`, day: `${parts.year}-${parts.month}-${parts.day}`, wd };
}
async function meta(D, k, v) {
  if (v === undefined) return (await D.prepare("SELECT v FROM meta WHERE k=?").bind(k).first())?.v ?? null;
  await D.prepare("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(k, String(v)).run();
}
export async function isAdmin(env, D, uid) {
  const ids = String(env.ADMIN_IDS || "").split(/[,\s]+/).filter(Boolean).map(Number);
  if (ids.includes(Number(uid))) return true;
  return Number(await meta(D, "owner")) === Number(uid);
}
async function canManage(env, D, tg, chatId, uid) {
  if (await isAdmin(env, D, uid)) return true;
  const g = await D.prepare("SELECT teacher_id FROM groups WHERE chat_id=?").bind(chatId).first();
  return !!g && Number(g.teacher_id) === Number(uid);
}
async function botLink(env, D, tg, payload) {
  let name = await meta(D, "bot_username");
  if (!name) { const me = await tg(env, "getMe", {}); name = me?.result?.username; if (name) await meta(D, "bot_username", name); }
  if (!name) return null;
  return (await meta(D, "main_app")) === "1" ? `https://t.me/${name}?startapp=${payload}` : `https://t.me/${name}?start=${payload}`;
}
function chunks(text, max = 3900) {
  const out = []; let cur = "";
  for (const para of text.split("\n")) {
    if ((cur + "\n" + para).length > max && cur) { out.push(cur); cur = para; } else cur = cur ? cur + "\n" + para : para;
  }
  if (cur) out.push(cur);
  return out;
}
async function send(env, tg, g, topic, text, extra = {}) {
  const topics = JSON.parse(g.topics || "{}"), thread = topics[topic];
  const parts = chunks(text); let r;
  for (let i = 0; i < parts.length; i++) {
    r = await tg(env, "sendMessage", { chat_id: g.chat_id, ...(thread ? { message_thread_id: thread } : {}), text: parts[i], parse_mode: "HTML",
      link_preview_options: { is_disabled: true }, ...(i === parts.length - 1 ? extra : {}) });
  }
  return r;
}
async function poll(env, tg, D, g, topic, unitId, question, options, correct, explanation) {
  const topics = JSON.parse(g.topics || "{}"), thread = topics[topic];
  const r = await tg(env, "sendPoll", { chat_id: g.chat_id, ...(thread ? { message_thread_id: thread } : {}), question: question.slice(0, 300),
    options: options.map(o => ({ text: String(o).slice(0, 100) })), type: "quiz", correct_option_id: correct, is_anonymous: false,
    ...(explanation ? { explanation: explanation.slice(0, 200) } : {}) });
  const pid = r?.result?.poll?.id;
  if (pid) await D.prepare("INSERT OR REPLACE INTO polls (poll_id, chat_id, unit_id, correct) VALUES (?, ?, ?, ?)").bind(pid, g.chat_id, unitId, correct).run();
  return r;
}

// ───────── lessons ─────────
export async function importLessons(D, data) {
  const units = Array.isArray(data?.units) ? data.units : [];
  const ok = units.filter(u => u && typeof u.id === "string" && /^[A-Z0-9]+-\d+$/.test(u.id) && u.title);
  for (let i = 0; i < ok.length; i += 40) {
    await D.batch(ok.slice(i, i + 40).map(u => D.prepare("INSERT OR REPLACE INTO lessons (id, level, n, book, title, data) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(u.id, u.level, u.n, u.book || "", u.title, JSON.stringify(u))));
  }
  const ort = Array.isArray(data?.ort) ? data.ort.filter(q => q && q.q && Array.isArray(q.options) && q.options.length === 4 && Number.isInteger(q.a)) : [];
  if (ort.length) {
    await D.prepare("DELETE FROM ort_q").run();
    for (let i = 0; i < ort.length; i += 50) await D.batch(ort.slice(i, i + 50).map((q, k) => D.prepare("INSERT INTO ort_q (i, data) VALUES (?, ?)").bind(i + k, JSON.stringify(q))));
  }
  const verbs = Array.isArray(data?.verbs) ? data.verbs.filter(v => v && v.verb && Number.isInteger(v.n)) : [];
  for (let i = 0; i < verbs.length; i += 50) await D.batch(verbs.slice(i, i + 50).map(v => D.prepare("INSERT OR REPLACE INTO verbs (n, level, data) VALUES (?, ?, ?)").bind(v.n, v.level || "", JSON.stringify(v))));
  const wb = Array.isArray(data?.workbook) ? data.workbook.filter(w => w && Number.isInteger(w.n) && (w.wf || w.mc)) : [];
  if (wb.length) await D.batch(wb.map(w => D.prepare("INSERT OR REPLACE INTO workbook (n, data) VALUES (?, ?)").bind(w.n, JSON.stringify(w))));
  return { units: ok.length, ort: ort.length, verbs: verbs.length, workbook: wb.length };
}
// ORT bank: the book's tests once imported, otherwise the small built-in set in ort.json
async function ortCount(D) { return (await D.prepare("SELECT COUNT(*) n FROM ort_q").first()).n; }
async function ortGet(D, i) {
  if (await ortCount(D)) { const r = await D.prepare("SELECT data FROM ort_q WHERE i=?").bind(i).first(); return r ? JSON.parse(r.data) : null; }
  return ORT.questions[i] || null;
}
async function ortSize(D) { return (await ortCount(D)) || ORT.questions.length; }
async function unit(D, id) { const r = await D.prepare("SELECT data FROM lessons WHERE id=?").bind(id).first(); return r ? JSON.parse(r.data) : null; }
async function levelUnits(D, level) { return (await D.prepare("SELECT id, n, title FROM lessons WHERE level=? ORDER BY n").bind(level).all()).results; }

function vocabText(u) { return (u.vocab || []).map(v => `• <b>${esc(v.w)}</b> ${esc(v.ipa)} — ${esc(v.ru)}`).join("\n"); }
function ruleText(u) {
  const out = [];
  if (u.form?.length) out.push("<b>Form · Как строится</b>\n" + u.form.map(r => "▫️ " + r.map(esc).join("  |  ")).join("\n"));
  if (u.remember?.length) out.push("<b>Запомни</b>\n" + u.remember.map(x => "• " + esc(x)).join("\n"));
  if (u.mistakes?.length) out.push("<b>Частые ошибки</b>\n" + u.mistakes.map(esc).join("\n"));
  for (const p of u.plus || []) out.push(`<b>➕ ${esc(p.title)}</b>\n` + p.points.map(x => "• " + esc(x)).join("\n"));
  return out.join("\n\n");
}
const head = (u, label) => `<b>${label} · ${esc(u.level)} · Unit ${u.n}</b>\n<b>${esc(u.title)}</b>${u.sub ? "\n<i>" + esc(u.sub) + "</i>" : ""}`;

async function postPart(env, tg, D, g, u, part, link) {
  const btn = (text, payload) => link ? { reply_markup: { inline_keyboard: [[{ text, url: link(payload) }]] } } : {};
  if (part === "lessons") {
    let txt = head(u, "📢 Новый урок");
    if (u.vocab?.length) txt += "\n\n<b>Слова урока</b>\n" + vocabText(u);
    const rule = ruleText(u); if (rule) txt += "\n\n" + rule;
    if (u.raw?.length) txt += "\n\n" + u.raw.map(esc).join("\n");
    return send(env, tg, g, "lessons", txt, btn("📘 Открыть урок", `lesson_${u.id}`));
  }
  if (part === "homework") {
    const ex = (u.exercises || []).map(e => `<b>${esc(e.id)}. ${esc(e.title)}</b>\n` + e.items.map((it, i) => `${i + 1}) ${esc(it.q)}`).join("\n")).join("\n\n");
    const txt = head(u, "📝 Домашнее задание") + "\n\n" + (ex || "Повторите слова и правило урока.") + "\n\n✅ Выполните задания в приложении — проверка автоматическая, учитель увидит результат.";
    return send(env, tg, g, "homework", txt, btn("✅ Сдать ДЗ", `hw_${u.id}`));
  }
  if (part === "reading") {
    if (!u.reading) return send(env, tg, g, "reading", head(u, "📖 Reading") + "\n\nПовторите текст урока в приложении.", btn("📘 Открыть урок", `lesson_${u.id}`));
    await send(env, tg, g, "reading", head(u, "📖 Reading") + `\n\n<b>${esc(u.reading.title)}</b>\n\n` + u.reading.text.map(esc).join("\n\n") + "\n\n👇 True or False? Ответьте в опросах.");
    for (const q of (u.tf || []).slice(0, 6)) await poll(env, tg, D, g, "reading", u.id, q.q, ["True ✅", "False ❌"], q.a ? 0 : 1);
    return;
  }
  if (part === "listening") {
    let txt = head(u, "🎧 Listening & Vocabulary") + "\n\nСлушайте и повторяйте слова урока в приложении (кнопка ниже), затем ответьте на опросы.";
    if (u.vocab?.length) txt += "\n\n" + vocabText(u);
    await send(env, tg, g, "listening", txt, btn("🎧 Слушать слова", `lesson_${u.id}`));
    const vs = (u.vocab || []).filter(v => v.ru);
    for (const v of shuffle(vs, (u.n * 7 + 3) / 97).slice(0, 3)) {
      const wrong = shuffle(vs.filter(x => x !== v && x.ru !== v.ru), v.w.length / 13).slice(0, 3).map(x => x.ru);
      if (wrong.length < 2) continue;
      const opts = shuffle([v.ru, ...wrong], v.ipa.length / 17);
      await poll(env, tg, D, g, "listening", u.id, `«${v.w}» ${v.ipa} — как перевести?`, opts, opts.indexOf(v.ru));
    }
    return;
  }
  if (part === "speaking") {
    const sp = u.speaking || {};
    let txt = head(u, "🗣 Speaking") + "\n\n";
    if (sp.topic) txt += `<b>${esc(sp.topic)}</b>\n`;
    if (sp.text?.length) txt += sp.text.map(esc).join("\n") + "\n";
    if (u.speaking_part3?.length) txt += "\n<b>Part 3 · Discussion</b>\n" + u.speaking_part3.map((q, i) => `${i + 1}) ${esc(q)}`).join("\n") + "\n";
    if (u.ideas?.length) txt += "\n<b>Полезные фразы</b>\n" + u.ideas.slice(0, 12).map(esc).join(" · ") + "\n";
    if (u.model?.length) txt += "\n<b>Пример ответа</b> (нажмите, чтобы открыть):\n<tg-spoiler>" + u.model.map(esc).join("\n") + "</tg-spoiler>\n";
    txt += "\n📌 <b>Задание</b>: ответьте на вопросы <b>голосовым сообщением</b> (1–2 минуты) прямо в этой теме до следующего урока.\n1) Сначала запишите ответ сам(а). 2) Откройте пример, запишите ответ ещё раз — лучше.\n✅ Бот отметит ваш ответ 👍 и покажет его учителю в отчёте.";
    return send(env, tg, g, "speaking", txt);
  }
  if (part === "writing") {
    let txt = head(u, "✍️ Writing") + "\n\n" + (u.writing ? esc(u.writing) : "Напишите 5–7 предложений по теме урока, используя его грамматику.");
    if (u.fun?.length) txt += "\n\n<b>Fun Time · Собери предложение</b>\n" + u.fun.map((f, i) => `${i + 1}) ${esc(f.q)}${f.a ? `  → <tg-spoiler>${esc(f.a)}</tg-spoiler>` : ""}`).join("\n");
    txt += "\n\n📌 <b>Задание</b>: напишите текст (A1–A2: 5–7 предложений, B1+: 80–150 слов) и отправьте его <b>сообщением в эту тему</b> до следующего урока. Используйте грамматику урока.\n✅ Бот отметит ваш текст 👍, учитель проверит и ответит.";
    return send(env, tg, g, "writing", txt);
  }
}
// A1 groups also get the Sounds & Speaking book: phonetics in Listening, speaking topics in Speaking
async function a1Extra(env, tg, D, g, u, part) {
  if (g.level !== "A1") return;
  const k = part === "listening" ? u.n : part === "speaking" ? u.n + 6 : 0;
  const s = k ? await unit(D, `A1S-${k}`) : null;
  if (!s) return;
  let txt = `<b>🔤 Sounds & Speaking · Unit ${s.n}: ${esc(s.title)}</b>${s.sub ? "\n<i>" + esc(s.sub) + "</i>" : ""}\n\n`;
  if (s.sound?.length) txt += "<b>Звук урока</b>\n" + s.sound.map(esc).join("\n") + "\n\n";
  if (s.vocab?.length) txt += vocabText(s) + "\n\n";
  if (part === "speaking" && s.speaking?.topic) txt += `<b>QUESTION:</b> ${esc(s.speaking.topic)}\n`;
  if (part === "speaking" && s.model?.length) txt += "<b>Пример ответа</b>\n<tg-spoiler>" + s.model.map(esc).join("\n") + "</tg-spoiler>\n";
  if (s.raw?.length && part === "listening") txt += s.raw.slice(0, 40).map(esc).join("\n");
  return send(env, tg, g, part, txt.trim());
}

export async function postNextInner(env, tg, D, g) {
  const name = await meta(D, "bot_username") || (await botLink(env, D, tg, "x"), await meta(D, "bot_username"));
  const direct = (await meta(D, "main_app")) === "1";
  const link = name ? p => `https://t.me/${name}?${direct ? "startapp" : "start"}=${p}` : null;
  if (g.level === "ORT") return postOrt(env, tg, D, g, link);
  const units = await levelUnits(D, g.level);
  if (!units.length) return { ok: false, reason: "no_lessons" };
  const cur = units.find(x => x.n >= g.unit) || null;
  if (!cur) return { ok: false, reason: "finished" };
  const u = await unit(D, cur.id), part = PARTS[g.part % PARTS.length];
  await postPart(env, tg, D, g, u, part, link);
  await a1Extra(env, tg, D, g, u, part);
  // a new unit has started: send the teacher the results of the finished one
  if (part === "lessons" && cur.n > 1 && g.teacher_id) {
    const prevG = { ...g, unit: cur.n, part: 0 };
    await tg(env, "sendMessage", { chat_id: g.teacher_id, parse_mode: "HTML", text: "🗓 <b>Неделя закончилась — итоги учеников</b>\n\n" + await report(D, prevG) });
  }
  if (["B1", "B2"].includes(g.level) && ["listening", "writing"].includes(part)) await verbOfDay(env, tg, D, g, "listening");
  const nextPart = (g.part + 1) % PARTS.length, nextUnit = nextPart === 0 ? cur.n + 1 : cur.n;
  await D.prepare("UPDATE groups SET unit=?, part=? WHERE chat_id=?").bind(nextUnit, nextPart, g.chat_id).run();
  return { ok: true, unit: u.id, part };
}

// ───────── ORT / Olympiad ─────────
async function postOrt(env, tg, D, g, link) {
  const size = await ortSize(D), pos = (g.ort_pos || 0) % size;
  await send(env, tg, g, "ort", `<b>🎯 ОРТ · ежедневная тренировка</b>\nТри вопроса в формате предметного теста по английскому. Ответьте в опросах 👇`);
  let k = 0, used = 0;
  while (used < 3 && k < 12) {
    const idx = (pos + k++) % size, q = await ortGet(D, idx);
    if (!q || q.options.some(o => o.length > 100) || q.q.length > 300) continue;
    await poll(env, tg, D, g, "ort", `ORT-${idx}`, q.q, q.options, q.a, q.why); used++;
  }
  await verbOfDay(env, tg, D, g, "olymp");
  // olympiad: Verb Power Workbook word formation (if imported), else an advanced item from the books
  if (!(await workbookTask(env, tg, D, g))) {
  const rows = (await D.prepare("SELECT data FROM lessons WHERE level IN ('B2','C1','C2') ORDER BY level, n").all()).results;
  const items = [];
  for (const r of rows) { const u = JSON.parse(r.data); for (const e of u.exercises || []) for (const it of e.items) if (it.a) items.push({ u, e, it }); }
  if (items.length) {
    const c = items[(pos * 7) % items.length];
    await send(env, tg, g, "olymp", `<b>🏆 Олимпиадная задача дня</b> (${esc(c.u.level)})\n<i>${esc(c.e.title)}</i>\n\n${esc(c.it.q)}\n\nОтвет: <tg-spoiler>${esc(c.it.a)}</tg-spoiler>`);
  }
  }
  const { wd } = localNow(env);
  if (wd === 6) await send(env, tg, g, "mock", "<b>⏱ Пробный тест недели</b>\n20 вопросов, 30 минут. Результат и разбор ошибок — сразу после теста.",
    link ? { reply_markup: { inline_keyboard: [[{ text: "⏱ Начать пробный тест", url: link("ort") }]] } } : {});
  await D.prepare("UPDATE groups SET ort_pos=? WHERE chat_id=?").bind((pos + k) % size, g.chat_id).run();
  return { ok: true, ort: pos };
}
export async function ortQuestions(D, n = 20) {
  if (await ortCount(D)) {
    const rows = (await D.prepare("SELECT i, data FROM ort_q ORDER BY RANDOM() LIMIT ?").bind(n).all()).results;
    return rows.map(r => { const q = JSON.parse(r.data); return { i: r.i, q: q.q, options: q.options, topic: q.topic || "" }; });
  }
  return shuffle(ORT.questions.map((q, i) => ({ i, q: q.q, options: q.options }))).slice(0, n);
}
export async function gradeOrt(D, answers) {
  const res = [];
  for (const [k, v] of Object.entries(answers || {}).slice(0, 60)) {
    const q = await ortGet(D, Number(k));
    if (!q) continue;
    res.push({ i: Number(k), ok: Number(v) === q.a, a: q.a, why: q.why || "" });
  }
  return res;
}

// ───────── Verb Power Workbook: olympiad word formation ─────────
// step s: unit = s/2; even step = word-formation text (answers under spoilers), odd step = A–D quiz polls on the same unit
export async function workbookTask(env, tg, D, g) {
  const list = (await D.prepare("SELECT n FROM workbook ORDER BY n").all()).results;
  if (!list.length) return false;
  const s = g.wb_pos || 0, n = list[Math.floor(s / 2) % list.length].n;
  const w = JSON.parse((await D.prepare("SELECT data FROM workbook WHERE n=?").bind(n).first()).data);
  const head = `<b>🏆 Олимпиада · Word Formation</b>\nVerb Power Workbook · Unit ${w.n} (${esc(w.title)})`;
  if (s % 2 === 0 && w.wf) {
    const key = (w.wf.key || []).map((k, i) => `${i + 1}) <tg-spoiler><b>${esc(k.a)}</b> — ${esc(k.why)}</tg-spoiler>`).join("\n");
    await send(env, tg, g, "olymp", `${head}\n\n<i>${esc(w.wf.instr)}</i>\n\n<b>${esc(w.wf.title)}</b>\n${esc(w.wf.text)}\n\nНапишите ответы в чат, потом проверьте себя 👇\n${key}`);
  } else if (w.mc) {
    await send(env, tg, g, "olymp", `${head}\n\n<i>Choose the correct form A, B, C or D — ответьте в опросах 👇</i>\n\n<b>${esc(w.mc.title)}</b>\n${esc(w.mc.text)}`);
    for (const [i, q] of w.mc.qs.entries()) if (q && q.options.every(o => o.length <= 100))
      await poll(env, tg, D, g, "olymp", `WB-${w.n}-${i + 1}`, `${w.mc.title} · gap ${i + 1}`, q.options, q.a, q.why);
  }
  await D.prepare("UPDATE groups SET wb_pos=? WHERE chat_id=?").bind(s + 1, g.chat_id).run();
  return true;
}

// ───────── Verb Power: verb of the day ─────────
async function verbOfDay(env, tg, D, g, topic) {
  const lv = g.level === "B1" ? "B1" : g.level === "B2" ? "B2" : null;
  const total = (await D.prepare("SELECT COUNT(*) n FROM verbs").first()).n;
  if (!total) return;
  const list = lv ? (await D.prepare("SELECT n FROM verbs ORDER BY (level<>?), n").bind(lv).all()).results : (await D.prepare("SELECT n FROM verbs ORDER BY n").all()).results;
  const pos = (g.verb_pos || 0) % list.length;
  const v = JSON.parse((await D.prepare("SELECT data FROM verbs WHERE n=?").bind(list[pos].n).first()).data);
  await send(env, tg, g, topic, `<b>💪 Verb Power · глагол дня</b>\n\n<b>${esc(v.verb)}</b> (${esc(v.level)}) — ${esc(v.ru)}\n📐 ${esc(v.pattern)}\n` +
    (v.syn ? `≈ ${esc(v.syn)}${v.syn_ru ? " <i>(" + esc(v.syn_ru) + ")</i>" : ""}\n` : "") + (v.ant ? `↔ ${esc(v.ant)}${v.ant_ru ? " <i>(" + esc(v.ant_ru) + ")</i>" : ""}\n` : "") +
    (v.ex ? `\n💬 ${esc(v.ex)}\n<tg-spoiler>${esc(v.ex_ru)}</tg-spoiler>` : "") + "\n\n✍️ Напишите своё предложение с этим глаголом!");
  const others = (await D.prepare("SELECT data FROM verbs WHERE n<>? ORDER BY RANDOM() LIMIT 3").bind(v.n).all()).results.map(r => JSON.parse(r.data).ru);
  if (others.length === 3) { const opts = shuffle([v.ru, ...others]).map(o => o.slice(0, 100)); await poll(env, tg, D, g, topic, `VERB-${v.n}`, `«${v.verb}» — как перевести?`, opts, opts.indexOf(v.ru.slice(0, 100))); }
  await D.prepare("UPDATE groups SET verb_pos=? WHERE chat_id=?").bind(pos + 1, g.chat_id).run();
}

// ───────── membership & join requests ─────────
export async function memberLevels(env, tg, D, uid) {
  const groups = (await D.prepare("SELECT chat_id, level FROM groups").all()).results, out = new Set();
  for (const g of groups) {
    let m = await D.prepare("SELECT ok, ts FROM members WHERE user_id=? AND chat_id=?").bind(uid, g.chat_id).first();
    if (!m || nowS() - m.ts > 6 * 3600) {
      const r = await tg(env, "getChatMember", { chat_id: g.chat_id, user_id: uid });
      const ok = ["creator", "administrator", "member", "restricted"].includes(r?.result?.status) ? 1 : 0;
      await D.prepare("INSERT OR REPLACE INTO members (user_id, chat_id, ok, ts) VALUES (?, ?, ?, ?)").bind(uid, g.chat_id, ok, nowS()).run();
      m = { ok };
    }
    if (m.ok) out.add(g.level);
  }
  return out;
}
export async function canSeeLevel(env, tg, D, uid, level) {
  if (await isAdmin(env, D, uid)) return true;
  const lv = level === "A1S" ? "A1" : level;
  return (await memberLevels(env, tg, D, uid)).has(lv);
}
export async function groupsFor(D, userLevel) {
  const gs = (await D.prepare("SELECT level, title, invite FROM groups WHERE invite IS NOT NULL ORDER BY level").all()).results;
  return gs.map(g => ({ level: g.level, title: g.title, invite: g.invite, mine: g.level === userLevel, open: allowed(g.level, userLevel) }));
}
function allowed(groupLevel, userLevel) {
  if (groupLevel === "ORT") return true;
  return !!userLevel && groupLevel === userLevel;
}

async function onJoinRequest(env, tg, D, req) {
  const g = await D.prepare("SELECT * FROM groups WHERE chat_id=?").bind(req.chat.id).first();
  if (!g) return;
  const u = await D.prepare("SELECT level FROM users WHERE id=?").bind(req.from.id).first();
  if (allowed(g.level, u?.level) || (await isAdmin(env, D, req.from.id))) {
    await tg(env, "approveChatJoinRequest", { chat_id: g.chat_id, user_id: req.from.id });
    await D.prepare("INSERT OR REPLACE INTO members (user_id, chat_id, ok, ts) VALUES (?, ?, 1, ?)").bind(req.from.id, g.chat_id, nowS()).run();
    return;
  }
  await tg(env, "declineChatJoinRequest", { chat_id: g.chat_id, user_id: req.from.id });
  const link = await botLink(env, D, tg, "join");
  await tg(env, "sendMessage", { chat_id: req.user_chat_id || req.from.id,
    text: u?.level ? `Группа «${g.title}» — для уровня ${g.level}, а ваш уровень ${u.level}. Откройте приложение, чтобы вступить в группу своего уровня.`
      : `Чтобы вступить в группу «${g.title}», сначала пройдите тест уровня в приложении.`,
    ...(link ? { reply_markup: { inline_keyboard: [[{ text: "🧭 Тест и мои группы", url: link }]] } } : {}) });
}

// ───────── teacher commands in groups ─────────
const HELP = `<b>Команды учителя</b> (в группе)
/setgroup A1 — назначить группу уровня (A1…C2) или /setgroup ORT
/next — опубликовать следующую часть урока сейчас
/unit 5 — перейти к юниту 5
/time 18:00 — время публикаций
/days 1,3,5 — дни недели (1 = пн … 7 = вс)
/pause и /resume — пауза и продолжение
/status — что дальше по расписанию
/report — отчёт по ДЗ и опросам (придёт вам в личку)`;

// the unit whose parts are being published now (the last posted part belongs to it)
async function currentUnitId(D, g) {
  const units = await levelUnits(D, g.level);
  const n = g.part === 0 ? g.unit - 1 : g.unit;
  return (units.filter(u => u.n <= n).pop() || {}).id || null;
}
async function recordSubmission(env, tg, D, m) {
  if (!m.from || m.from.is_bot || !m.message_thread_id) return false;
  const g = await D.prepare("SELECT * FROM groups WHERE chat_id=?").bind(m.chat.id).first();
  if (!g || g.level === "ORT") return false;
  const topics = JSON.parse(g.topics || "{}");
  const words = (m.text || m.caption || "").trim().split(/\s+/).filter(Boolean).length;
  let kind = null;
  if (m.message_thread_id === topics.speaking && (m.voice || m.video_note || m.audio || m.video)) kind = "speaking";
  else if (m.message_thread_id === topics.writing && words >= 15) kind = "writing";
  if (!kind) return false;
  const unitId = await currentUnitId(D, g);
  if (!unitId) return false;
  const name = [m.from.first_name, m.from.last_name].filter(Boolean).join(" ") || "student";
  await D.prepare("INSERT OR REPLACE INTO subs (user_id, chat_id, unit_id, kind, name, ts) VALUES (?, ?, ?, ?, ?, ?)").bind(m.from.id, m.chat.id, unitId, kind, name, nowS()).run();
  await tg(env, "setMessageReaction", { chat_id: m.chat.id, message_id: m.message_id, reaction: [{ type: "emoji", emoji: "👍" }] });
  return true;
}
export async function onGroupMessage(env, tg, D, m, origin) {
  const text = (m.text || "").trim(), chatId = m.chat.id, uid = m.from?.id;
  const cmd = text.match(/^\/(\w+)(?:@\w+)?\s*(.*)$/);
  if (!cmd) { await recordSubmission(env, tg, D, m); return; }
  const [, c, arg] = cmd;
  const reply = (t, extra = {}) => tg(env, "sendMessage", { chat_id: chatId, ...(m.message_thread_id && m.is_topic_message ? { message_thread_id: m.message_thread_id } : {}), text: t, parse_mode: "HTML", ...extra });
  if (c === "help" || c === "start") return reply(HELP);
  if (!["setgroup", "next", "unit", "time", "days", "pause", "resume", "status", "report"].includes(c)) return;
  if (!(await canManage(env, D, tg, chatId, uid))) {
    // first manager of a new group: a Telegram admin of this chat who is also the bot owner/admin
    return reply("Эту команду может выполнить только учитель. Учитель: напишите боту в личку /teacher.");
  }
  if (c === "setgroup") {
    const level = arg.trim().toUpperCase();
    if (!GROUP_LEVELS.includes(level)) return reply("Укажите уровень: /setgroup A1 (A1, A2, B1, B2, C1, C2) или /setgroup ORT");
    const me = await tg(env, "getMe", {}), bot = await tg(env, "getChatMember", { chat_id: chatId, user_id: me?.result?.id });
    if (bot?.result?.status !== "administrator") return reply("Сделайте бота администратором группы (права: темы, приглашения, закрепление) и повторите команду.");
    const chat = await tg(env, "getChat", { chat_id: chatId }), topics = {};
    if (chat?.result?.is_forum) {
      const old = await D.prepare("SELECT topics FROM groups WHERE chat_id=?").bind(chatId).first();
      Object.assign(topics, JSON.parse(old?.topics || "{}"));
      for (const [k, name, color] of TOPICS[level === "ORT" ? "ORT" : "level"]) {
        if (topics[k]) continue;
        const r = await tg(env, "createForumTopic", { chat_id: chatId, name, icon_color: color });
        if (r?.result?.message_thread_id) topics[k] = r.result.message_thread_id;
      }
      for (const k of READONLY[level === "ORT" ? "ORT" : "level"]) if (topics[k]) await tg(env, "closeForumTopic", { chat_id: chatId, message_thread_id: topics[k] });
    }
    const inv = await tg(env, "createChatInviteLink", { chat_id: chatId, name: `Invole ${level}`, creates_join_request: true });
    await D.prepare(`INSERT INTO groups (chat_id, level, title, topics, invite, teacher_id) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(chat_id) DO UPDATE SET level=excluded.level, title=excluded.title, topics=excluded.topics, invite=COALESCE(excluded.invite, groups.invite), teacher_id=excluded.teacher_id`)
      .bind(chatId, level, m.chat.title || level, JSON.stringify(topics), inv?.result?.invite_link || null, uid).run();
    const n = level === "ORT" ? await ortSize(D) : (await levelUnits(D, level)).length;
    return reply(`✅ Группа назначена: <b>${level}</b>\n${chat?.result?.is_forum ? `Темы созданы: ${Object.keys(topics).length}. Темы с материалами закрыты для учеников: пишут только учитель и бот.` : "⚠️ Темы выключены — включите «Темы» в настройках группы и повторите /setgroup, чтобы разделить навыки."}\n` +
      (level === "ORT" ? `Вопросов ОРТ: ${n}. Каждый день — 3 вопроса, задача олимпиады; по субботам — пробный тест.` : n ? `Уроков в базе: ${n}. Публикации: пн–сб в 18:00 (одна часть урока в день).` : "⚠️ Уроков для этого уровня пока нет — отправьте боту файл lessons.json.") +
      `\nСсылка для вступления (с проверкой уровня): ${inv?.result?.invite_link || "—"}\n\n/help — все команды`);
  }
  const g = await D.prepare("SELECT * FROM groups WHERE chat_id=?").bind(chatId).first();
  if (!g) return reply("Сначала назначьте группу: /setgroup A1");
  if (c === "next") { const r = await postNextInner(env, tg, D, g); if (!r?.ok) return reply(r?.reason === "finished" ? "Все уроки этого уровня пройдены 🎉 /unit 1 — начать заново." : "Уроков для этого уровня нет. Отправьте боту lessons.json."); return reply(r.unit ? `✅ Опубликовано: ${esc(r.unit)} · часть «${esc(r.part)}». Смотрите во вкладках.` : "✅ Опубликовано. Смотрите во вкладках."); }
  if (c === "unit") { const n = parseInt(arg, 10); if (!(n > 0)) return reply("Например: /unit 5"); await D.prepare("UPDATE groups SET unit=?, part=0 WHERE chat_id=?").bind(n, chatId).run(); return reply(`Следующий урок: Unit ${n}.`); }
  if (c === "time") { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(arg.trim())) return reply("Например: /time 18:00"); await D.prepare("UPDATE groups SET time=? WHERE chat_id=?").bind(arg.trim(), chatId).run(); return reply(`Время публикаций: ${arg.trim()}.`); }
  if (c === "days") { const d = [...new Set(arg.split(/[,\s]+/).map(Number).filter(x => x >= 1 && x <= 7))].sort(); if (!d.length) return reply("Например: /days 1,3,5"); await D.prepare("UPDATE groups SET days=? WHERE chat_id=?").bind(d.join(","), chatId).run(); return reply(`Дни публикаций: ${d.join(", ")}.`); }
  if (c === "pause" || c === "resume") { await D.prepare("UPDATE groups SET paused=? WHERE chat_id=?").bind(c === "pause" ? 1 : 0, chatId).run(); return reply(c === "pause" ? "⏸ Публикации на паузе." : "▶️ Публикации продолжаются."); }
  if (c === "status") return reply(`<b>${esc(g.title)}</b> · ${g.level}\n${g.level === "ORT" ? `Следующий вопрос ОРТ: №${g.ort_pos + 1}` : `Дальше: Unit ${g.unit}, часть «${PARTS[g.part]}»`}\nДни: ${g.days} · время: ${g.time}${g.paused ? " · ⏸ пауза" : ""}`);
  if (c === "report") {
    const rep = await report(D, g);
    const r = await tg(env, "sendMessage", { chat_id: uid, text: rep, parse_mode: "HTML" });
    return r?.ok ? reply("📊 Отчёт отправлен вам в личные сообщения.") : reply("Напишите боту в личку /start, чтобы получать отчёты.");
  }
}

async function report(D, g) {
  if (g.level === "ORT") {
    const rows = (await D.prepare(`SELECT u.name, COUNT(*) n, SUM(v.ok) ok FROM poll_votes v JOIN polls p ON p.poll_id=v.poll_id JOIN users u ON u.id=v.user_id
      WHERE p.chat_id=? GROUP BY v.user_id ORDER BY ok DESC LIMIT 40`).bind(g.chat_id).all()).results;
    const mock = (await D.prepare("SELECT u.name, MAX(r.score) s, r.total t FROM ort_results r JOIN users u ON u.id=r.user_id GROUP BY r.user_id ORDER BY s DESC LIMIT 20").all()).results;
    return `<b>📊 ${esc(g.title)} · ОРТ</b>\n\n<b>Опросы</b> (верно / всего)\n` + (rows.map((r, i) => `${i + 1}. ${esc(r.name)} — ${r.ok}/${r.n}`).join("\n") || "пока нет ответов") +
      `\n\n<b>Пробные тесты</b> (лучший результат)\n` + (mock.map((r, i) => `${i + 1}. ${esc(r.name)} — ${r.s}/${r.t}`).join("\n") || "пока нет");
  }
  const units = (await levelUnits(D, g.level)).filter(u => u.n < g.unit || (u.n === g.unit && g.part > 1)).slice(-3);
  let out = `<b>📊 ${esc(g.title)} · ${g.level}</b>`;
  for (const u of units.reverse()) {
    const hw = (await D.prepare("SELECT us.name, h.score, h.total FROM hw h JOIN users us ON us.id=h.user_id WHERE h.unit_id=? ORDER BY h.score DESC").bind(u.id).all()).results;
    const pv = (await D.prepare(`SELECT us.name, COUNT(*) n, SUM(v.ok) ok FROM poll_votes v JOIN polls p ON p.poll_id=v.poll_id JOIN users us ON us.id=v.user_id
      WHERE p.unit_id=? AND p.chat_id=? GROUP BY v.user_id`).bind(u.id, g.chat_id).all()).results;
    const sb = (await D.prepare("SELECT kind, name FROM subs WHERE unit_id=? AND chat_id=? ORDER BY ts").bind(u.id, g.chat_id).all()).results;
    const sk = sb.filter(x => x.kind === "speaking").map(x => esc(x.name)), wr = sb.filter(x => x.kind === "writing").map(x => esc(x.name));
    out += `\n\n<b>Unit ${u.n}: ${esc(u.title)}</b>\nДЗ сдали: ${hw.length}\n` + hw.map(h => `• ${esc(h.name)} — ${h.score}/${h.total}`).join("\n") +
      (pv.length ? `\nОпросы:\n` + pv.map(p => `• ${esc(p.name)} — ${p.ok}/${p.n}`).join("\n") : "") +
      `\n🗣 Speaking (голосовые): ${sk.length}${sk.length ? " — " + sk.join(", ") : ""}` +
      `\n✍️ Writing (тексты): ${wr.length}${wr.length ? " — " + wr.join(", ") : ""}`;
  }
  return units.length ? out : out + "\n\nУроки ещё не публиковались.";
}

export async function onPollAnswer(D, pa) {
  const p = await D.prepare("SELECT correct FROM polls WHERE poll_id=?").bind(pa.poll_id).first();
  if (!p || !pa.user) return;
  if (!pa.option_ids?.length) return D.prepare("DELETE FROM poll_votes WHERE poll_id=? AND user_id=?").bind(pa.poll_id, pa.user.id).run();
  await D.prepare("INSERT INTO users (id, name) VALUES (?, ?) ON CONFLICT(id) DO NOTHING").bind(pa.user.id, pa.user.first_name || "student").run();
  await D.prepare("INSERT OR REPLACE INTO poll_votes (poll_id, user_id, ok) VALUES (?, ?, ?)").bind(pa.poll_id, pa.user.id, pa.option_ids[0] === p.correct ? 1 : 0).run();
}

export async function onClassUpdate(env, tg, D, update, origin) {
  if (update.chat_join_request) return onJoinRequest(env, tg, D, update.chat_join_request);
  if (update.poll_answer) return onPollAnswer(D, update.poll_answer);
  const m = update.message;
  if (m && ["group", "supergroup"].includes(m.chat?.type) && m.from) return onGroupMessage(env, tg, D, m, origin);
}

// ───────── teacher DM: /teacher, lessons.json import, channel post ─────────
export async function onTeacherDM(env, tg, D, m, origin) {
  const uid = m.from.id, text = (m.text || "").trim();
  const ma = text.match(/^\/mainapp(?:\s+(on|off))?\s*$/i);
  if (ma && (await isAdmin(env, D, uid))) {
    if (ma[1]) await meta(D, "main_app", ma[1].toLowerCase() === "on" ? "1" : "0");
    const on = (await meta(D, "main_app")) === "1";
    return tg(env, "sendMessage", { chat_id: uid, parse_mode: "HTML", text: on
      ? "✅ Кнопки «Открыть урок» в группах теперь открывают Mini App сразу, без сообщений в чате с ботом. (Новые публикации.)\n/mainapp off — вернуть как было."
      : "Кнопки в группах открывают чат с ботом.\nЧтобы открывать Mini App сразу: @BotFather → /mybots → бот → Bot Settings → Configure Mini App → Enable Mini App → отправьте адрес приложения. Затем отправьте сюда <b>/mainapp on</b>." });
  }
  if (/^\/teacher\b/.test(text)) {
    const owner = await meta(D, "owner");
    if (!owner && !String(env.ADMIN_IDS || "").trim()) { await meta(D, "owner", uid); }
    if (!(await isAdmin(env, D, uid))) return tg(env, "sendMessage", { chat_id: uid, text: "Учитель уже назначен. Попросите его добавить ваш Telegram ID в ADMIN_IDS." });
    const n = (await D.prepare("SELECT COUNT(*) n FROM lessons").first()).n;
    return tg(env, "sendMessage", { chat_id: uid, parse_mode: "HTML", text: `👩‍🏫 Вы учитель.\nУроков в базе: ${n}.\n\n1) Отправьте сюда файл <b>lessons.json</b>, чтобы загрузить уроки из книг.\n2) В каждой группе: сделайте бота админом, включите «Темы» и напишите /setgroup A1 (или B1, ORT…).\n3) /channel @ваш_канал — опубликовать в канале пост «Пройти тест и вступить в группу».\n\n${HELP}` });
  }
  if (m.document && (await isAdmin(env, D, uid))) {
    if (!/\.json$/i.test(m.document.file_name || "")) return tg(env, "sendMessage", { chat_id: uid, text: "Нужен файл lessons.json." });
    const f = await tg(env, "getFile", { file_id: m.document.file_id });
    if (!f?.result?.file_path) return tg(env, "sendMessage", { chat_id: uid, text: "Не удалось скачать файл." });
    const base = env.TELEGRAM_API || "https://api.telegram.org";
    let data; try { data = await (await fetch(`${base}/file/bot${env.BOT_TOKEN}/${f.result.file_path}`)).json(); } catch { data = null; }
    const n = data ? await importLessons(D, data) : { units: 0 };
    const by = (await D.prepare("SELECT level, COUNT(*) n FROM lessons GROUP BY level ORDER BY level").all()).results.map(r => `${r.level}: ${r.n}`).join(", ");
    return tg(env, "sendMessage", { chat_id: uid, text: n.units || n.ort || n.verbs || n.workbook ? `✅ Загружено: уроков ${n.units}, вопросов ОРТ ${n.ort}, глаголов ${n.verbs}, юнитов Workbook ${n.workbook || 0}.\nУроки в базе: ${by}` : "Файл не похож на lessons.json." });
  }
  const ch = text.match(/^\/channel\s+(@\w+|-?\d+)/);
  if (ch && (await isAdmin(env, D, uid))) {
    const link = await botLink(env, D, tg, "join");
    const r = await tg(env, "sendMessage", { chat_id: ch[1], parse_mode: "HTML",
      text: "🎓 <b>Учим английский по уровням</b>\n\nГруппы A1–C2: уроки по книгам Grammar Steps и Sounds & Speaking, задания по 4 навыкам (Listening, Reading, Writing, Speaking), домашние задания с автопроверкой.\n\n🎯 Отдельная группа — подготовка к ОРТ и олимпиадам.\n\n👇 Пройдите тест уровня — бот сам добавит вас в вашу группу.",
      reply_markup: { inline_keyboard: [[{ text: "🧭 Пройти тест и вступить", url: link }]] } });
    if (r?.ok) await tg(env, "pinChatMessage", { chat_id: ch[1], message_id: r.result.message_id, disable_notification: true });
    return tg(env, "sendMessage", { chat_id: uid, text: r?.ok ? "✅ Пост опубликован и закреплён в канале." : "Не получилось: добавьте бота в канал администратором с правом публикации." });
  }
  return null;
}

export async function classesCron(env, tg, D) {
  const { hhmm, day, wd } = localNow(env);
  const gs = (await D.prepare("SELECT * FROM groups WHERE paused=0 AND time=? AND (last_day IS NULL OR last_day<>?)").bind(hhmm, day).all()).results;
  let n = 0;
  for (const g of gs) {
    if (!g.days.split(",").map(Number).includes(wd)) continue;
    await D.prepare("UPDATE groups SET last_day=? WHERE chat_id=?").bind(day, g.chat_id).run();
    try { await postNextInner(env, tg, D, g); n++; } catch (e) { console.log("class post failed", g.chat_id, String(e)); }
  }
  return n;
}

// ───────── Mini App API ─────────
export async function classesApi(env, tg, D, uid, path, method, body) {
  if (path === "/groups" && method === "GET") {
    const u = await D.prepare("SELECT level FROM users WHERE id=?").bind(uid).first();
    const lv = await memberLevels(env, tg, D, uid);
    return { level: u?.level || null, groups: await groupsFor(D, u?.level), member: [...lv], teacher: await isAdmin(env, D, uid) };
  }
  let m;
  if ((m = path.match(/^\/lessons\/([A-Z0-9]+)$/)) && method === "GET") {
    if (!(await canSeeLevel(env, tg, D, uid, m[1]))) return { error: "forbidden", status: 403 };
    const list = await levelUnits(D, m[1]);
    const done = Object.fromEntries((await D.prepare("SELECT unit_id, score, total FROM hw WHERE user_id=?").bind(uid).all()).results.map(r => [r.unit_id, [r.score, r.total]]));
    return { units: list.map(x => ({ ...x, hw: done[x.id] || null })) };
  }
  if ((m = path.match(/^\/lesson\/([A-Z0-9]+-\d+)$/)) && method === "GET") {
    const u = await unit(D, m[1]);
    if (!u) return { error: "not_found", status: 404 };
    if (!(await canSeeLevel(env, tg, D, uid, u.level))) return { error: "forbidden", status: 403 };
    const prev = await D.prepare("SELECT score, total, answers FROM hw WHERE user_id=? AND unit_id=?").bind(uid, u.id).first();
    const pub = { ...u, exercises: (u.exercises || []).map(e => ({ ...e, items: e.items.map(it => ({ q: it.q, open: it.a == null })) })),
      tf: (u.tf || []).map(x => ({ q: x.q })), fun: (u.fun || []).map(x => ({ q: x.q })) };
    return { unit: pub, hw: prev ? { score: prev.score, total: prev.total, answers: JSON.parse(prev.answers || "{}") } : null };
  }
  if ((m = path.match(/^\/hw\/([A-Z0-9]+-\d+)$/)) && method === "POST") {
    const u = await unit(D, m[1]);
    if (!u) return { error: "not_found", status: 404 };
    if (!(await canSeeLevel(env, tg, D, uid, u.level))) return { error: "forbidden", status: 403 };
    const ans = body.answers && typeof body.answers === "object" ? body.answers : {};
    const result = {}; let score = 0, total = 0;
    (u.exercises || []).forEach(e => e.items.forEach((it, i) => {
      const k = `${e.id}${i}`, given = String(ans[k] ?? "").slice(0, 300);
      if (it.a == null) { result[k] = { open: true }; return; }
      total++;
      const ok = !!given && accepted(it.a).includes(normAns(given));
      if (ok) score++;
      result[k] = { ok, a: it.a };
    }));
    (u.tf || []).forEach((x, i) => { const k = `tf${i}`, g = ans[k]; total++; const ok = g === (x.a ? "T" : "F"); if (ok) score++; result[k] = { ok, a: x.a ? "T" : "F" }; });
    (u.fun || []).forEach((x, i) => { if (!x.a) return; const k = `fun${i}`; total++; const ok = normAns(ans[k]) === normAns(x.a); if (ok) score++; result[k] = { ok, a: x.a }; });
    const writing = String(body.writing || "").slice(0, 3000);
    const stored = Object.fromEntries(Object.entries(ans).slice(0, 200).map(([k, v]) => [k, String(v).slice(0, 300)]));
    if (writing) stored.writing = writing;
    await D.prepare("INSERT OR REPLACE INTO hw (user_id, unit_id, score, total, answers, ts) VALUES (?, ?, ?, ?, ?, ?)").bind(uid, u.id, score, total, JSON.stringify(stored), nowS()).run();
    await D.prepare("UPDATE users SET xp = xp + ? WHERE id=?").bind(Math.min(50, 5 + score), uid).run();
    return { score, total, result };
  }
  if (path === "/ort" && method === "GET") return { questions: await ortQuestions(D, 20), minutes: 30 };
  if (path === "/ort" && method === "POST") {
    const res = await gradeOrt(D, body.answers), score = res.filter(r => r.ok).length;
    await D.prepare("INSERT INTO ort_results (user_id, score, total, ts) VALUES (?, ?, ?, ?)").bind(uid, score, res.length, nowS()).run();
    await D.prepare("UPDATE users SET xp = xp + ? WHERE id=?").bind(Math.min(40, score * 2), uid).run();
    return { score, total: res.length, result: res };
  }
  return null;
}
