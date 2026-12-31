// Invole on Cloudflare Workers (free plan): Telegram bot (webhook) + Mini App API + AI tutor + reminders.
// Static Mini App files come from ../webapp (Workers static assets). Data lives in D1 (SQLite).
// Same behaviour as the Python server in ../bot (web.py, main.py, srs.py, ai.py).
import WORDS from "../data/words.json";
import TEXTS from "./texts.json";
import { CLASS_SCHEMA, classesApi, classesCron, onClassUpdate, onTeacherDM } from "./classes.js";

const WORD_SET = new Set(Object.values(WORDS).flat().map(w => w.w));
// any English word or short phrase can be studied; built-in ones come with data, others are looked up (/api/words)
const okWord = w => typeof w === "string" && (WORD_SET.has(w) || /^[a-z][a-z' -]{0,39}$/.test(w));
const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
const { T, LANGS, GOALS, OBSTACLES, SYSTEM } = TEXTS;
const LANG_NAMES = { en: "English", ru: "Russian", ky: "Kyrgyz" };
const DAY = 86400, MAX_AGE = 24 * 3600, AI_PER_HOUR = 30;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT, lang TEXT, goal TEXT, level TEXT, level_source TEXT,
    efset_score INTEGER, test_score INTEGER, obstacles TEXT DEFAULT '[]', per_day INTEGER DEFAULT 1, times TEXT DEFAULT '[]',
    xp INTEGER DEFAULT 0, onboarded INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS folders (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS folder_words (folder_id INTEGER NOT NULL, word TEXT NOT NULL, correct INTEGER DEFAULT 0,
    wrong INTEGER DEFAULT 0, ivl REAL DEFAULT 0, due INTEGER DEFAULT 0, added INTEGER DEFAULT 0, PRIMARY KEY (folder_id, word))`,
  `CREATE TABLE IF NOT EXISTS ai_usage (user_id INTEGER NOT NULL, ts INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS tts (t TEXT PRIMARY KEY, mp3 TEXT)`,
  `CREATE TABLE IF NOT EXISTS dict (w TEXT PRIMARY KEY, data TEXT)`,
  ...CLASS_SCHEMA,
];
let schemaReady = false;
async function db(env) {
  if (!schemaReady) { await env.DB.batch(SCHEMA.map(s => env.DB.prepare(s))); schemaReady = true; }
  return env.DB;
}
const now = () => Math.floor(Date.now() / 1000);
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

// ───────── texts ─────────
const norm = l => (LANGS.includes(l) ? l : "en");
const t = (lang, key, kw = {}) => (T[key][norm(lang)] || T[key].en).replace(/\{(\w+)\}/g, (_, k) => kw[k] ?? "");
const guessLang = code => LANGS.find(k => (code || "").toLowerCase().startsWith(k)) || null;

// ───────── crypto ─────────
const enc = new TextEncoder();
async function hmac(key, msg) {
  const k = await crypto.subtle.importKey("raw", typeof key === "string" ? enc.encode(key) : key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
const hex = b => [...b].map(x => x.toString(16).padStart(2, "0")).join("");
async function webhookSecret(env) { return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(env.BOT_TOKEN)))).slice(0, 32); }
function safeEqual(a, b) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }

async function verifyInitData(initData, token) {
  if (!initData) return null;
  const p = new URLSearchParams(initData), received = p.get("hash");
  if (!received) return null;
  p.delete("hash");
  const check = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("\n");
  const calc = hex(await hmac(await hmac("WebAppData", token), check));
  if (!safeEqual(calc, received)) return null;
  if (now() - parseInt(p.get("auth_date") || "0", 10) > MAX_AGE) return null;
  try { return JSON.parse(p.get("user")); } catch { return null; }
}

// ───────── spaced repetition (srs.py) ─────────
function schedule(ivl, grade) {
  ivl = Number(ivl) || 0;
  let n = grade <= 0 ? 0 : grade === 1 ? Math.max(1, ivl * 1.2) : grade === 2 ? (ivl < 1 ? 1 : ivl * 2.5) : (ivl < 1 ? 3 : ivl * 3.5);
  n = Math.min(Math.round(n * 100) / 100, 365);
  return [n, now() + (n ? Math.floor(n * DAY) : 600)];
}

// ───────── data ─────────
async function upsertUser(env, id, name) {
  await (await db(env)).prepare("INSERT INTO users (id, name) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name").bind(id, name).run();
}
async function getUser(env, id) { return (await db(env)).prepare("SELECT * FROM users WHERE id=?").bind(id).first(); }
const parseList = s => { try { const v = JSON.parse(s || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
async function folders(env, uid) { return (await (await db(env)).prepare("SELECT id, name FROM folders WHERE user_id=? ORDER BY id").bind(uid).all()).results; }
async function ownedFolder(env, uid, fid) { return (await db(env)).prepare("SELECT id FROM folders WHERE id=? AND user_id=?").bind(fid, uid).first(); }
async function addXp(env, uid, xp) { await (await db(env)).prepare("UPDATE users SET xp = xp + ? WHERE id=?").bind(xp, uid).run(); }

// ───────── API (web.py) ─────────
async function api(request, env, path) {
  const user = await verifyInitData(request.headers.get("X-Init-Data") || "", env.BOT_TOKEN);
  if (!user) return json({ error: "unauthorized" }, 401);
  const uid = Number(user.id), D = await db(env);
  await upsertUser(env, uid, user.first_name || "friend");
  const body = async () => { try { const d = await request.json(); return d && typeof d === "object" && !Array.isArray(d) ? d : {}; } catch { return {}; } };
  const m = request.method;
  let mt;

  if (path === "/state" && m === "GET") {
    const u = await getUser(env, uid), out = [];
    for (const f of await folders(env, uid)) {
      const ws = (await D.prepare("SELECT * FROM folder_words WHERE folder_id=? ORDER BY rowid").bind(f.id).all()).results;
      out.push({ id: f.id, name: f.name, words: ws.filter(w => okWord(w.word)).map(w => ({ w: w.word, ok: w.correct, bad: w.wrong, ivl: w.ivl || 0, due: w.due || 0, added: w.added || 0 })) });
    }
    const times = parseList(u.times);
    return json({
      name: u.name, lang: u.lang, goal: u.goal, level: u.level,
      testScore: u.level_source === "test" ? u.test_score : null, efsetScore: u.level_source === "efset" ? u.efset_score : null,
      obstacles: parseList(u.obstacles), perDay: u.per_day, times: times.length ? times : ["20:00"],
      xp: u.xp, onboarded: !!u.onboarded, folders: out, ai: !!env.GEMINI_API_KEY,
    });
  }
  if (path === "/profile" && m === "POST") {
    const d = await body(), f = {};
    if (LANGS.includes(d.lang)) f.lang = d.lang;
    if (GOALS.includes(d.goal)) f.goal = d.goal;
    if (LEVELS.includes(d.level)) {
      f.level = d.level;
      const s = d.testScore, e = d.efsetScore;
      if (Number.isInteger(s) && s >= 0 && s <= 24) Object.assign(f, { level_source: "test", test_score: s });
      else if (Number.isInteger(e) && e >= 0 && e <= 100) Object.assign(f, { level_source: "efset", efset_score: e });
      else f.level_source = "self";
    }
    if (Array.isArray(d.obstacles)) f.obstacles = JSON.stringify(d.obstacles.filter(o => OBSTACLES.includes(o)));
    if (d.perDay === 1 || d.perDay === 2) f.per_day = d.perDay;
    if (Array.isArray(d.times)) f.times = JSON.stringify([...new Set(d.times.filter(x => typeof x === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(x)))].sort().slice(0, 2));
    if (d.onboarded === true) f.onboarded = 1;
    const keys = Object.keys(f);
    if (keys.length) await D.prepare(`UPDATE users SET ${keys.map(k => k + "=?").join(", ")} WHERE id=?`).bind(...keys.map(k => f[k]), uid).run();
    return json({ ok: true });
  }
  if (path === "/folders" && m === "POST") {
    const name = String((await body()).name || "").trim().slice(0, 40);
    if (!name) return json({ error: "bad_request" }, 400);
    const r = await D.prepare("INSERT INTO folders (user_id, name) VALUES (?, ?)").bind(uid, name).run();
    return json({ id: r.meta.last_row_id, name, words: [] });
  }
  if ((mt = path.match(/^\/folders\/(\d+)$/))) {
    const fid = Number(mt[1]);
    if (!(await ownedFolder(env, uid, fid))) return json({ error: "not_found" }, 404);
    if (m === "PATCH") {
      const name = String((await body()).name || "").trim().slice(0, 40);
      if (!name) return json({ error: "bad_request" }, 400);
      await D.prepare("UPDATE folders SET name=? WHERE id=? AND user_id=?").bind(name, fid, uid).run();
      return json({ ok: true });
    }
    if (m === "DELETE") {
      await D.batch([D.prepare("DELETE FROM folder_words WHERE folder_id=?").bind(fid), D.prepare("DELETE FROM folders WHERE id=?").bind(fid)]);
      return json({ ok: true });
    }
  }
  if ((mt = path.match(/^\/folders\/(\d+)\/words(?:\/(.+))?$/))) {
    const fid = Number(mt[1]);
    if (!(await ownedFolder(env, uid, fid))) return json({ error: "not_found" }, 404);
    if (m === "POST" && !mt[2]) {
      const word = String((await body()).word || "");
      if (!okWord(word)) return json({ error: "bad_request" }, 400);
      await D.prepare("INSERT OR IGNORE INTO folder_words (folder_id, word, added) VALUES (?, ?, ?)").bind(fid, word, now()).run();
      await addXp(env, uid, 2);
      return json({ ok: true });
    }
    if (m === "DELETE" && mt[2]) {
      await D.prepare("DELETE FROM folder_words WHERE folder_id=? AND word=?").bind(fid, decodeURIComponent(mt[2])).run();
      return json({ ok: true });
    }
  }
  if (path === "/progress" && m === "POST") {
    const d = await body(), mine = new Set((await folders(env, uid)).map(f => f.id));
    for (const r of (Array.isArray(d.results) ? d.results : []).slice(0, 100)) {
      if (!r || !mine.has(r.fid) || !okWord(r.word)) continue;
      const row = await D.prepare("SELECT ivl FROM folder_words WHERE folder_id=? AND word=?").bind(r.fid, r.word).first();
      if (!row) continue;
      const col = r.ok ? "correct" : "wrong";
      let g = r.practice ? -1 : Number.isInteger(r.grade) && r.grade >= 0 && r.grade <= 3 ? r.grade : null;
      if (g === -1) { await D.prepare(`UPDATE folder_words SET ${col}=${col}+1 WHERE folder_id=? AND word=?`).bind(r.fid, r.word).run(); continue; }
      if (g === null) g = r.ok ? 2 : 0;
      const [ivl, due] = schedule(row.ivl, g);
      await D.prepare(`UPDATE folder_words SET ${col}=${col}+1, ivl=?, due=? WHERE folder_id=? AND word=?`).bind(ivl, due, r.fid, r.word).run();
    }
    if (Number.isInteger(d.xp) && d.xp > 0 && d.xp <= 200) await addXp(env, uid, d.xp);
    return json({ ok: true });
  }
  if (path === "/ai" && m === "POST") return json(await aiReply(env, uid, (await body()).messages));
  if (path === "/words" && m === "POST") return json({ entries: await lookupWords(env, (await body()).words) });
  const cr = await classesApi(env, tg, D, uid, path, m, m === "POST" ? await body() : {});
  if (cr) { const { status, ...rest } = cr; return json(rest, status || 200); }
  return json({ error: "not_found" }, 404);
}

// ───────── AI tutor (ai.py, Gemini) ─────────
function cleanHistory(raw) {
  const msgs = [];
  for (const x of (Array.isArray(raw) ? raw : []).slice(-20)) {
    if (!x || !["user", "assistant"].includes(x.role)) continue;
    const text = String(x.content ?? "").trim().slice(0, 2000);
    if (!text) continue;
    if (msgs.length && msgs[msgs.length - 1].role === x.role) msgs[msgs.length - 1].content += "\n" + text;
    else msgs.push({ role: x.role, content: text });
  }
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return null;
  msgs[msgs.length - 1].content = msgs[msgs.length - 1].content.slice(0, 1000);
  return msgs;
}
async function aiReply(env, uid, history) {
  if (!env.GEMINI_API_KEY) return { error: "not_configured" };
  const msgs = cleanHistory(history);
  if (!msgs) return { error: "empty" };
  const D = await db(env);
  await D.prepare("DELETE FROM ai_usage WHERE ts < ?").bind(now() - 3600).run();
  const used = (await D.prepare("SELECT COUNT(*) AS n FROM ai_usage WHERE user_id=?").bind(uid).first()).n;
  if (used >= AI_PER_HOUR) return { error: "rate_limit" };
  await D.prepare("INSERT INTO ai_usage (user_id, ts) VALUES (?, ?)").bind(uid, now()).run();
  const u = await getUser(env, uid);
  const words = (await D.prepare("SELECT fw.word FROM folder_words fw JOIN folders f ON f.id=fw.folder_id WHERE f.user_id=? LIMIT 60").bind(uid).all()).results.map(r => r.word);
  const system = SYSTEM.replace(/\{name\}/g, u.name || "learner").replace(/\{lang_name\}/g, LANG_NAMES[u.lang] || "English")
    .replace(/\{level\}/g, u.level || "unknown").replace(/\{goal\}/g, u.goal || "general English").replace(/\{words\}/g, words.join(", ") || "none yet");
  const model = env.GEMINI_MODEL || "gemini-flash-lite-latest";
  const base = env.GEMINI_URL || "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent";
  let r, data;
  try {
    r = await fetch(base.replace("{model}", model), {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, generationConfig: { maxOutputTokens: 2048, temperature: 0.7 },
        contents: msgs.map(x => ({ role: x.role === "assistant" ? "model" : "user", parts: [{ text: x.content }] })) }),
    });
    data = await r.json();
  } catch (e) { console.log("Gemini connection error", String(e)); return { error: "busy" }; }
  if (r.status !== 200) {
    const msg = data?.error?.message || "";
    console.log("Gemini HTTP", r.status, msg.slice(0, 200));
    return { error: [401, 403].includes(r.status) || (r.status === 400 && /API.?key/i.test(msg)) ? "not_configured" : "busy" };
  }
  if (data.promptFeedback?.blockReason) return { error: "refusal" };
  const c = data.candidates?.[0];
  if (!c) return { error: "busy" };
  if (["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"].includes(c.finishReason)) return { error: "refusal" };
  const text = (c.content?.parts || []).filter(p => p.text && !p.thought).map(p => p.text).join("\n").trim();
  return text ? { reply: text } : { error: "busy" };
}

// ───────── dictionary for words outside the built-in list ─────────
// sources: D1 cache → lesson vocabulary (IPA, Russian, level) → Verb Power (Russian, synonyms) → Gemini (the rest)
let VOCAB = null;
async function vocabIndex(D) {
  if (VOCAB) return VOCAB;
  const idx = {};
  try {
    for (const r of (await D.prepare("SELECT level, data FROM lessons").all()).results) {
      for (const v of JSON.parse(r.data).vocab || []) {
        const w = String(v.w || "").toLowerCase().trim();
        if (w && !idx[w]) idx[w] = { ipa: v.ipa || "", ru: v.ru || "", level: r.level === "A1S" ? "A1" : r.level };
      }
    }
    for (const r of (await D.prepare("SELECT level, data FROM verbs").all()).results) {
      const v = JSON.parse(r.data), w = String(v.verb || "").toLowerCase().trim();
      if (w) idx[w] = { ...(idx[w] || {}), ru: (idx[w] && idx[w].ru) || v.ru || "", level: (idx[w] && idx[w].level) || r.level, syn: v.syn ? String(v.syn).split(/,\s*/).slice(0, 3) : [] };
    }
  } catch (e) { console.log("vocab index", String(e)); }
  return (VOCAB = idx);
}
async function geminiWords(env, words) {
  if (!env.GEMINI_API_KEY || !words.length) return {};
  const model = env.GEMINI_MODEL || "gemini-flash-lite-latest";
  const base = env.GEMINI_URL || "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent";
  const prompt = `For each English word or phrase below, return a JSON array of objects with keys:
w (as given), ok (false if it is not a real English word or phrase), ipa (British IPA in slashes), pos (noun, verb, adjective, adverb, phrase...),
ru (short Russian translation), ky (short Kyrgyz translation), def (simple English definition, max 15 words), ex (one short example sentence),
syn (array of up to 3 synonyms), level (CEFR level A1-C2). Words: ${words.join(", ")}`;
  try {
    const r = await fetch(base.replace("{model}", model), {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({ generationConfig: { temperature: 0.2, maxOutputTokens: 4096, responseMimeType: "application/json" }, contents: [{ role: "user", parts: [{ text: prompt }] }] }),
    });
    const data = await r.json();
    if (r.status !== 200) { console.log("Gemini words HTTP", r.status, String(data?.error?.message || "").slice(0, 150)); return {}; }
    const text = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("");
    const arr = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
    return Object.fromEntries(arr.filter(x => x && x.w).map(x => [String(x.w).toLowerCase().trim(), x]));
  } catch (e) { console.log("Gemini words", String(e)); return {}; }
}
const clip = (v, n) => String(v ?? "").slice(0, n);
async function lookupWords(env, list) {
  const words = [...new Set((Array.isArray(list) ? list : []).map(w => String(w || "").toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim()))]
    .filter(w => /^[a-z][a-z' -]{0,39}$/.test(w) && !WORD_SET.has(w)).slice(0, 30);
  if (!words.length) return {};
  const D = await db(env), out = {};
  const cached = (await D.prepare(`SELECT w, data FROM dict WHERE w IN (${words.map(() => "?").join(",")})`).bind(...words).all()).results;
  for (const r of cached) out[r.w] = JSON.parse(r.data);
  const rest = words.filter(w => !(w in out));
  if (!rest.length) return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
  const idx = await vocabIndex(D), ai = await geminiWords(env, rest);
  for (const w of rest) {
    const a = ai[w] || {}, b = idx[w] || {};
    if (a.ok === false && !b.ru) { await D.prepare("INSERT OR REPLACE INTO dict (w, data) VALUES (?, ?)").bind(w, "null").run(); continue; }
    const e = { w, ipa: clip(b.ipa || a.ipa, 60), pos: clip(a.pos || "", 20), ru: clip(b.ru || a.ru, 120), ky: clip(a.ky || "", 120), def: clip(a.def || "", 200),
      ex: clip(a.ex || "", 200), syn: (Array.isArray(a.syn) && a.syn.length ? a.syn : b.syn || []).slice(0, 3).map(x => clip(x, 30)), level: /^[ABC][12]$/.test(b.level || a.level) ? (b.level || a.level) : "B1" };
    if (!e.ru && !e.ky) continue; // nothing known: try again later
    out[w] = e;
    if (a.w) await D.prepare("INSERT OR REPLACE INTO dict (w, data) VALUES (?, ?)").bind(w, JSON.stringify(e)).run();
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
}

// ───────── Telegram bot (main.py) ─────────
async function tg(env, method, payload) {
  const base = env.TELEGRAM_API || "https://api.telegram.org";
  try {
    const r = await fetch(`${base}/bot${env.BOT_TOKEN}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const d = await r.json();
    if (!d.ok) console.log("Telegram", method, d.description);
    return d;
  } catch (e) { console.log("Telegram", method, String(e)); return { ok: false }; }
}
const appUrl = origin => `${origin}/`;
const appKb = (lang, origin, key = "open_btn") => ({ inline_keyboard: [[{ text: t(lang, key), web_app: { url: appUrl(origin) } }]] });

const START_PAGES = { lesson: "lesson", hw: "lesson", join: "groups", ort: "ort", groups: "groups" };
async function onUpdate(env, update, origin) {
  const D = await db(env);
  if (update.chat_join_request || update.poll_answer || (update.message && update.message.chat?.type !== "private")) return onClassUpdate(env, tg, D, update, origin);
  const m = update.message;
  if (!m || !m.from || m.chat?.type !== "private") return;
  if (/^\/(teacher|channel|mainapp)\b/.test(m.text || "") || m.document) { await upsertUser(env, m.from.id, m.from.first_name || "friend"); if (await onTeacherDM(env, tg, D, m, origin)) return; }
  const uid = m.from.id, first = m.from.first_name || "friend";
  const u = await getUser(env, uid);
  const lang = norm(u?.lang || guessLang(m.from.language_code));
  const text = m.text || "";
  if (m.web_app_data) {
    let xp = 0; try { xp = parseInt(JSON.parse(m.web_app_data.data).xp, 10) || 0; } catch {}
    if (xp > 0 && xp <= 200 && u) { await addXp(env, uid, xp); await tg(env, "sendMessage", { chat_id: uid, text: t(lang, "game_saved", { xp }) }); }
    return;
  }
  const sp = text.match(/^\/start\s+(lesson|hw|join|ort|groups)(?:_([A-Z0-9]+-\d+))?$/);
  if (sp) {
    await upsertUser(env, uid, first);
    const page = START_PAGES[sp[1]], url = `${appUrl(origin)}?open=${page}${sp[2] ? "&id=" + sp[2] : ""}${sp[1] === "hw" ? "&hw=1" : ""}`;
    const label = { lesson: sp[1] === "hw" ? "✅ Открыть домашнее задание" : "📘 Открыть урок", groups: "🧭 Тест и мои группы", ort: "⏱ Начать пробный тест" }[page];
    const D2 = await db(env), prevKey = `btn_${uid}`;
    const prev = (await D2.prepare("SELECT v FROM meta WHERE k=?").bind(prevKey).first())?.v;
    if (m.message_id) await tg(env, "deleteMessage", { chat_id: uid, message_id: m.message_id });
    if (prev) await tg(env, "deleteMessage", { chat_id: uid, message_id: Number(prev) });
    const r = await tg(env, "sendMessage", { chat_id: uid, text: "👇", reply_markup: { inline_keyboard: [[{ text: label, web_app: { url } }]] } });
    if (r?.result?.message_id) await D2.prepare("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(prevKey, String(r.result.message_id)).run();
    return r;
  }
  if (/^\/start\b/.test(text)) {
    await upsertUser(env, uid, first);
    await tg(env, "sendPhoto", { chat_id: uid, photo: `${origin}/robot.png`, caption: t(lang, "greet", { name: first }), parse_mode: "HTML", reply_markup: { remove_keyboard: true } });
    return tg(env, "sendMessage", { chat_id: uid, text: t(lang, "use_app"), reply_markup: appKb(lang, origin) });
  }
  const key = /^\/help\b/.test(text) ? "help" : "use_app";
  return tg(env, "sendMessage", { chat_id: uid, text: t(lang, key), parse_mode: "HTML", reply_markup: appKb(lang, origin) });
}

async function setup(env, origin) {
  const secret = await webhookSecret(env), out = {};
  const wh = await tg(env, "setWebhook", { url: `${origin}/tg/webhook`, secret_token: secret, allowed_updates: ["message", "chat_join_request", "poll_answer"] });
  out.webhook = !!wh?.ok;
  if (!out.webhook) out.webhook_error = wh?.description || "no response";
  const me = await tg(env, "getMe", {});
  if (me?.result?.username) await (await db(env)).prepare("INSERT INTO meta (k, v) VALUES ('bot_username', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(me.result.username).run();
  out.menu = (await tg(env, "setChatMenuButton", { menu_button: { type: "web_app", text: "Invole", web_app: { url: appUrl(origin) } } })).ok;
  for (const lang of LANGS) {
    const commands = ["start", "app", "help"].map(c => ({ command: c, description: t(lang, `cmd_${c}`) }));
    await tg(env, "setMyCommands", lang === "en" ? { commands } : { commands, language_code: lang });
  }
  await (await db(env)).prepare("INSERT INTO meta (k, v) VALUES ('origin', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(origin).run();
  return out;
}

// ───────── reminders (every minute, Cron Trigger) ─────────
async function reminders(env) {
  const hhmm = new Intl.DateTimeFormat("en-GB", { timeZone: env.TIMEZONE || "Asia/Tashkent", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
  const D = await db(env);
  const origin = (await D.prepare("SELECT v FROM meta WHERE k='origin'").first())?.v;
  const rows = (await D.prepare("SELECT id, name, lang, times FROM users WHERE onboarded=1 AND times LIKE ?").bind(`%"${hhmm}"%`).all()).results;
  for (const u of rows) {
    const lang = norm(u.lang);
    await tg(env, "sendMessage", { chat_id: u.id, text: t(lang, "reminder", { name: u.name }), ...(origin ? { reply_markup: appKb(lang, origin, "review_btn") } : {}) });
  }
  return rows.length;
}

// ───────── pronunciation: any word or phrase, Workers AI text-to-speech, stored in D1 ─────────
const b64 = u8 => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const TTS_MODELS = [
  ["@cf/deepgram/aura-2-en", t => ({ text: t, speaker: "luna", encoding: "mp3" })],
  ["@cf/deepgram/aura-1", t => ({ text: t, speaker: "luna", encoding: "mp3" })],
  ["@cf/myshell-ai/melotts", t => ({ prompt: t, lang: "en" })],
];
// audio type from the first bytes; null = not audio
function audioType(u8) {
  if (!u8 || u8.length < 200) return null;
  const h = String.fromCharCode(...u8.subarray(0, 4));
  if (h.startsWith("ID3") || (u8[0] === 0xff && (u8[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  if (h === "RIFF") return "audio/wav";
  if (h === "OggS") return "audio/ogg";
  if (h === "fLaC") return "audio/flac";
  if (String.fromCharCode(...u8.subarray(4, 8)) === "ftyp") return "audio/mp4";
  return null;
}
const describe = r => r == null ? String(r) : r instanceof ReadableStream ? "ReadableStream" : r instanceof Response ? "Response" : ArrayBuffer.isView(r) ? "bytes" : typeof r === "object" ? "object{" + Object.keys(r).join(",") + "}" : typeof r;
async function audioOf(r) {
  if (!r) return null;
  if (r instanceof Response) return new Uint8Array(await r.arrayBuffer());
  if (r instanceof ReadableStream) return new Uint8Array(await new Response(r).arrayBuffer());
  if (r instanceof ArrayBuffer) return new Uint8Array(r);
  if (ArrayBuffer.isView(r)) return new Uint8Array(r.buffer, r.byteOffset, r.byteLength);
  if (typeof r === "string") return unb64(r);
  if (r.audio) return audioOf(r.audio);
  if (r.result) return audioOf(r.result);
  return null;
}
// single words: a real recording by a native speaker from Wiktionary / Wikimedia Commons (British first)
const WIKI_UA = { "User-Agent": "InvoleBot/1.0 (https://github.com/nurzaenglish-sys/invole-miniapp)" };
async function dictBytes(word, log) {
  try {
    const q = "https://en.wiktionary.org/w/api.php?action=query&format=json&prop=images&imlimit=100&redirects=1&titles=" + encodeURIComponent(word);
    const r = await fetch(q, { headers: WIKI_UA });
    if (!r.ok) { log.push(`wiktionary: HTTP ${r.status}`); return null; }
    const pages = Object.values((await r.json())?.query?.pages || {});
    const w = word.replace(/[-' ]/g, "").toLowerCase();
    const rank = f => /^File:En-(uk|gb)-/i.test(f) ? 0 : /^File:En-us-/i.test(f) ? 1 : /^File:En-(au|ca|nz)-/i.test(f) ? 2 : /^File:LL-Q1860/i.test(f) ? 3 : 9;
    const files = pages.flatMap(p => (p.images || []).map(i => i.title))
      .filter(f => /\.(ogg|oga|wav|mp3|flac|opus)$/i.test(f) && rank(f) < 9 && f.toLowerCase().replace(/[-' _]/g, "").includes(w))
      .sort((a, b) => rank(a) - rank(b));
    if (!files.length) { log.push("wiktionary: no recording"); return null; }
    for (const f of files.slice(0, 3)) {
      const ii = await fetch("https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url&titles=" + encodeURIComponent(f), { headers: WIKI_UA });
      const url = (Object.values((await ii.json())?.query?.pages || {})[0]?.imageinfo?.[0]?.url || "").split("?")[0];
      if (!url) { log.push(`commons: no url ${f}`); continue; }
      const name = url.split("/").pop();
      const tries = [url.replace("/wikipedia/commons/", "/wikipedia/commons/transcoded/") + "/" + name + ".mp3", url];
      for (const u of tries) {
        const a = await fetch(u, { headers: WIKI_UA });
        if (!a.ok) { log.push(`audio HTTP ${a.status} ${u}`); continue; }
        const bytes = new Uint8Array(await a.arrayBuffer()), type = audioType(bytes);
        if (type) { log.push(`wiktionary: OK ${type} ${u}`); return { bytes, type, model: "wiktionary" }; }
        log.push(`not audio ${u}`);
      }
    }
  } catch (e) { log.push(`wiktionary: ${String(e).slice(0, 150)}`); }
  return null;
}
// tries each model in turn; returns { bytes, type } or { errors }
async function ttsBytes(env, text, all = false) {
  const errors = [];
  for (const [model, input] of TTS_MODELS) {
    try {
      const raw = await env.AI.run(model, input(/[.!?]$/.test(text) ? text : text + ".")), kind = describe(raw);
      const bytes = await audioOf(raw), type = audioType(bytes);
      if (type && !all) return { bytes, type, model };
      const head = bytes ? [...bytes.subarray(0, 12)].map(x => x.toString(16).padStart(2, "0")).join(" ") : "-";
      errors.push(`${model}: ${type ? "OK " + type : "not audio"} · output ${kind} · ${bytes ? bytes.length : 0} bytes · ${head}`);
    } catch (e) { errors.push(`${model}: ${String(e).slice(0, 200)}`); }
  }
  return { errors };
}
async function say(env, raw, debug = false) {
  const t = String(raw || "").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
  if (!t || t.length > 80 || !/^[a-z0-9 ,.'?!-]+$/.test(t) || !/[a-z]/.test(t)) return new Response("bad text", { status: 400 });
  const D = await db(env);
  const single = /^[a-z][a-z'-]*$/.test(t), key = "v4|" + t;
  if (debug) { const log = []; if (single) await dictBytes(t, log); return new Response(log.concat(env.AI ? (await ttsBytes(env, t, true)).errors : ["no AI binding"]).join("\n")); }
  const hit = await D.prepare("SELECT mp3 FROM tts WHERE t=?").bind(key).first();
  let bytes = hit ? unb64(hit.mp3) : null, type = audioType(bytes);
  if (!type) {
    const dict = single ? await dictBytes(t, []) : null;
    if (!dict && !env.AI) return new Response("no tts", { status: 404 });
    const r = dict || await ttsBytes(env, t);
    if (!r.bytes) { console.log("tts failed", r.errors.join(" | ")); return new Response("tts failed\n" + r.errors.join("\n"), { status: 502 }); }
    bytes = r.bytes; type = r.type;
    await D.prepare("INSERT OR REPLACE INTO tts (t, mp3) VALUES (?, ?)").bind(key, b64(bytes)).run();
  }
  return new Response(bytes, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=86400" } });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), origin = url.origin, path = url.pathname;
    if (!env.BOT_TOKEN) return new Response("BOT_TOKEN secret is not set", { status: 500 });
    if (path.startsWith("/api/")) return api(request, env, path.slice(4));
    if (path === "/tg/webhook" && request.method === "POST") {
      const got = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
      if (!safeEqual(got, await webhookSecret(env))) return new Response("unauthorized", { status: 401 });
      let update; try { update = await request.json(); } catch { return new Response("bad request", { status: 400 }); }
      ctx.waitUntil(onUpdate(env, update, origin).catch(e => console.log("update failed", String(e))));
      return new Response("ok");
    }
    if (path === "/setup") return json({ origin, ...(await setup(env, origin)) });
    if (path === "/health") return new Response("ok");
    if (path === "/say") return say(env, url.searchParams.get("t"), url.searchParams.has("debug"));
    if (path === "/app" || path === "/app/") return Response.redirect(`${origin}/${url.search}${url.hash}`, 302);
    return env.ASSETS.fetch(request);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(reminders(env));
    ctx.waitUntil(db(env).then(D => classesCron(env, tg, D)).catch(e => console.log("classes cron failed", String(e))));
  },
};
