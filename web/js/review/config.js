// @ts-check
// 小道 · 科研综述 — a review's configuration, its stages and its bounds, as the page and the site's Worker both read them
// (cloud/site/src/review.js imports this file: one rule for what a review may be asked to be).  docs/taot.md, ADR 0043.

/** The kinds of review offered now (the proposal's P0); the others wait for genuine records of their methods. */
export const TYPES = Object.freeze(["narrative", "critical", "traditional", "state_of_the_art"]);
/** Where the literature is looked for: the classics (the corpus) and the modern literature (the gateway), or one. */
export const SCOPES = Object.freeze(["classical_modern", "modern", "classical"]);
/** How references are written. */
export const STYLES = Object.freeze(["vancouver", "apa", "harvard", "gbt7714"]);
/** The manuscript's languages, by their own names. */
export const LANGS = Object.freeze(["en", "zh", "zh-Hant", "ja", "ko", "fr", "de", "es", "ru"]);
export const LANG_NAMES = Object.freeze({ en: "English", zh: "简体中文", "zh-Hant": "繁體中文", ja: "日本語", ko: "한국어", fr: "Français", de: "Deutsch",
  es: "Español", ru: "Русский" });
export const LENGTHS = Object.freeze([3000, 5000, 6000]);

/** The ten stages, in order (the proposal's §5). */
export const STAGES = Object.freeze(["understand", "protocol", "discovery", "screening", "extraction", "integration", "outline", "writing",
  "verification", "assembly"]);

/** What bounds a review unless the server says otherwise (tao_platform::review, Budget): what its searches may fetch, its
 * revision rounds, the articles it reads in detail, its length.  Its generation — what its model reads and writes — has
 * none (ADR 0054): its tokens are counted and shown, never a reason to stop. */
export const BUDGET = Object.freeze({ tool_calls: 100, candidates: 300, fulltexts: 30, revisions: 2, extracted: 60, words: 6_000 });

/**
 * @typedef {object} ReviewConfig
 * @property {string} topic
 * @property {string} type
 * @property {string} language
 * @property {string} journal
 * @property {number} words
 * @property {string} scope
 * @property {string} style
 * @property {boolean} memory        the person let the review read the memories that bear on its topic (小道)
 * @property {boolean} verification  always true: the verification cannot be turned off
 */

/** @param {unknown} s @param {number} most */
const oneLine = (s, most) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, most); // eslint-disable-line no-control-regex

/**
 * A review's configuration, checked: {ok, config} or {ok: false, why}.  The topic 8–600 characters, the journal at most
 * 120, the length 500–50,000 words (the budget's bound is the server's), and verification on.
 * @param {any} c @returns {{ ok: true, config: ReviewConfig } | { ok: false, why: string }}
 */
export function checkConfig(c) {
  if (!c || typeof c !== "object") return { ok: false, why: "config" };
  const topic = oneLine(c.topic, 601);
  if (topic.length < 8 || topic.length > 600) return { ok: false, why: "topic" };
  if (!TYPES.includes(c.type)) return { ok: false, why: "type" };
  if (!LANGS.includes(c.language)) return { ok: false, why: "language" };
  if (!SCOPES.includes(c.scope)) return { ok: false, why: "scope" };
  if (!STYLES.includes(c.style)) return { ok: false, why: "style" };
  const words = Math.trunc(Number(c.words));
  if (!(words >= 500 && words <= 50_000)) return { ok: false, why: "words" };
  if (c.verification !== true) return { ok: false, why: "verification" };
  const journal = oneLine(c.journal, 121);
  if (journal.length > 120) return { ok: false, why: "journal" };
  return { ok: true, config: { topic, type: c.type, language: c.language, journal, words, scope: c.scope, style: c.style, memory: c.memory === true,
    verification: true } };
}

/** The configuration as one string, the same for the same request (what the server digests).  @param {ReviewConfig} c */
export const canonical = (c) => JSON.stringify([c.topic, c.type, c.language, c.journal, c.words, c.scope, c.style, c.memory, c.verification]);

/** Whether the classics and the modern literature are looked in.  @param {string} scope */
export const looksIn = (scope) => ({ classical: scope !== "modern", modern: scope !== "classical" });
