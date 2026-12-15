"""Invole AI tutor. Opened by tapping the mascot on the Mini App's home screen.

Two providers:
- Google Gemini (free tier): set GEMINI_API_KEY (key from https://aistudio.google.com/apikey)
- Claude API: set ANTHROPIC_API_KEY
If both are set, Claude is used unless AI_PROVIDER=gemini.
"""
import logging
import os
import time
from collections import defaultdict, deque

import aiohttp
import anthropic

MODEL = os.getenv("AI_MODEL", "claude-opus-5-5")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-flash-lite-latest")
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
MAX_TURNS = 20            # messages of history sent to the model
MAX_CHARS = 1000          # per user message
PER_HOUR = int(os.getenv("AI_MESSAGES_PER_HOUR", "30"))

LANG_NAMES = {"en": "English", "ru": "Russian", "ky": "Kyrgyz"}

SYSTEM = """You are Invole, the friendly mascot and English tutor inside the "Invole leerners to learn" app.

The learner:
- name: {name}
- interface language: {lang_name}
- English level (CEFR): {level}
- goal: {goal}
- words in their folders: {words}

How to help:
- Help only with learning English: vocabulary, grammar, pronunciation, writing, speaking practice, IELTS/CEFR preparation, study tips. If asked about something else, say briefly that you are an English tutor and steer back.
- Write explanations in {lang_name}. Write English examples, corrections and practice dialogues in English. If the learner writes to you in English, answer mostly in English at their level.
- Match the {level} level: short simple sentences for A1–A2, richer language for B2–C1.
- When the learner makes a mistake in English, show the corrected sentence and explain the rule in one line.
- Use the words from their folders in examples and mini-quizzes when it fits.
- This is a chat on a phone: keep answers short (usually under 120 words), use plain text with a few line breaks, no tables, no markdown headings.
"""

_client: anthropic.AsyncAnthropic | None = None
_usage: dict[int, deque] = defaultdict(deque)


class AIError(Exception):
    """Error whose message can be shown to the learner (code is a short machine key)."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def provider() -> str:
    """'claude', 'gemini' or '' (AI off)."""
    claude = bool(os.getenv("ANTHROPIC_API_KEY") or os.getenv("ANTHROPIC_AUTH_TOKEN"))
    gemini = bool(os.getenv("GEMINI_API_KEY"))
    want = os.getenv("AI_PROVIDER", "").lower()
    if want == "gemini" and gemini:
        return "gemini"
    if want == "claude" and claude:
        return "claude"
    return "claude" if claude else "gemini" if gemini else ""


def available() -> bool:
    return bool(provider())


def _client_once() -> anthropic.AsyncAnthropic:
    global _client
    if _client is None:
        _client = anthropic.AsyncAnthropic(timeout=60.0)
    return _client


def _rate_limited(uid: int) -> bool:
    q, now = _usage[uid], time.time()
    while q and now - q[0] > 3600:
        q.popleft()
    if len(q) >= PER_HOUR:
        return True
    q.append(now)
    return False


def clean_history(raw) -> list[dict]:
    """Keep only well-formed user/assistant text turns, starting with a user turn."""
    msgs = []
    for m in (raw or [])[-MAX_TURNS:]:
        if not isinstance(m, dict) or m.get("role") not in ("user", "assistant"):
            continue
        text = str(m.get("content", "")).strip()[:MAX_CHARS * 2]
        if not text:
            continue
        if msgs and msgs[-1]["role"] == m["role"]:      # merge accidental repeats
            msgs[-1]["content"] += "\n" + text
        else:
            msgs.append({"role": m["role"], "content": text})
    while msgs and msgs[0]["role"] != "user":
        msgs.pop(0)
    if not msgs or msgs[-1]["role"] != "user":
        raise AIError("empty")
    msgs[-1]["content"] = msgs[-1]["content"][:MAX_CHARS]
    return msgs


async def reply(uid: int, history, profile: dict) -> str:
    if not available():
        raise AIError("not_configured")
    messages = clean_history(history)
    if _rate_limited(uid):
        raise AIError("rate_limit")
    system = SYSTEM.format(
        name=profile.get("name") or "learner",
        lang_name=LANG_NAMES.get(profile.get("lang") or "en", "English"),
        level=profile.get("level") or "unknown",
        goal=profile.get("goal") or "general English",
        words=", ".join(profile.get("words", [])[:60]) or "none yet",
    )
    if provider() == "gemini":
        return await _gemini(system, messages)
    try:
        response = await _client_once().beta.messages.create(
            model=MODEL,
            max_tokens=4000,
            system=system,
            messages=messages,
            output_config={"effort": "low"},          # short tutoring chat: low effort keeps replies fast
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",                      # on a policy decline the API retries on a fallback model
        )
    except anthropic.AuthenticationError:
        logging.error("AI: invalid ANTHROPIC_API_KEY")
        raise AIError("not_configured")
    except anthropic.RateLimitError:
        raise AIError("busy")
    except anthropic.APIStatusError as e:
        logging.error("AI: API error %s: %s", e.status_code, e.message)
        raise AIError("busy")
    except anthropic.APIConnectionError:
        raise AIError("busy")
    if response.stop_reason == "refusal":
        raise AIError("refusal")
    text = "\n".join(b.text for b in response.content if b.type == "text").strip()
    if not text:
        raise AIError("busy")
    return text


async def _gemini(system: str, messages: list[dict]) -> str:
    body = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "model" if m["role"] == "assistant" else "user", "parts": [{"text": m["content"]}]}
                     for m in messages],
        "generationConfig": {"maxOutputTokens": 2048, "temperature": 0.7},
    }
    headers = {"x-goog-api-key": os.getenv("GEMINI_API_KEY", ""), "Content-Type": "application/json"}
    try:
        async with aiohttp.ClientSession(trust_env=True, timeout=aiohttp.ClientTimeout(total=60)) as s:
            async with s.post(GEMINI_URL.format(model=GEMINI_MODEL), json=body, headers=headers) as r:
                data = await r.json(content_type=None)
                status = r.status
    except (aiohttp.ClientError, TimeoutError) as e:
        logging.error("AI (Gemini): connection error %s", e)
        raise AIError("busy")
    if status != 200:
        msg = (data or {}).get("error", {}).get("message", "") if isinstance(data, dict) else ""
        logging.error("AI (Gemini): HTTP %s %s", status, msg[:200])
        if status in (400, 401, 403) and ("API key" in msg or "API_KEY" in msg or status != 400):
            raise AIError("not_configured")
        raise AIError("busy")
    if (data.get("promptFeedback") or {}).get("blockReason"):
        raise AIError("refusal")
    cands = data.get("candidates") or []
    if not cands:
        raise AIError("busy")
    if cands[0].get("finishReason") in ("SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"):
        raise AIError("refusal")
    parts = (cands[0].get("content") or {}).get("parts") or []
    text = "\n".join(p.get("text", "") for p in parts if p.get("text") and not p.get("thought")).strip()
    if not text:
        raise AIError("busy")
    return text
