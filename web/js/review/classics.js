// @ts-check
// 小道 · 科研综述 — the classics as a review reads them: the names a condition goes by there, in three tiers (expandTerms);
// the searches, era by era and weighed by the canon (canonPrior, searchClassics); each passage read whole before anyone
// judges it (hydrate); one passage in several witnesses, or quoted at second hand (nearDuplicates, quotationOf,
// tracePrimary); and what neither a passage nor a manuscript passes unremarked — a modern term in an "ancient" source
// (anachronisms), an overseas work the corpus dates by a Chinese dynasty (nationalityOf), a toxic drug (TOXIC: toxicIn,
// safetyNote), one condition written two ways (harmonize).
//
// Pure functions, but for the helpers that reach the corpus: those take the pipeline's call(name, args) — the runtime's
// tools as the pipeline counts and bounds them — and never reach the runtime another way.  Text is compared folded
// (fold: punctuation and spaces dropped, every character as the harness's own normaliser folds it, script-data.js); it
// is shown converted (toSimplified, harmonize), never folded.

import { fromPassage } from "./evidence.js";
import { FOLD, T2S, WORDS } from "./script-data.js";

/** @typedef {import("./evidence.js").Evidence} Evidence */
/**
 * @typedef {(name: string, args: any) => Promise<any>} Call   the runtime's tool call, as the pipeline counts and bounds it
 * @typedef {Record<string, string>} Labels                    a label in each of the manuscript's languages (LANGS)
 * @typedef {{ key: string, after?: number, before?: number, labels: Labels }} Era   after, before: its first and last years
 * @typedef {{ modern: string[], core: string[], anchors: string[], symptoms: string[], via: "bridge.reverse" | "model",
 *   error?: string }} Terms
 *   modern: the disease's modern names; core: its names in the classics (high specificity — searched alone); anchors: the
 *   names the passages the bridge found use; symptoms: findings, searched and counted only two together
 * @typedef {{ passage_id: string, text: string }} Neighbour
 */
/**
 * @typedef {object} Hit   a passage classics.search found, as searchClassics keeps it
 * @property {string} passage_id
 * @property {string | null} book_id
 * @property {string | null} title
 * @property {string[]} authors
 * @property {string | null} dynasty
 * @property {number | null} year
 * @property {string | null} period
 * @property {string | null} locator
 * @property {string} text            the search's 120-character excerpt; the whole passage once hydrate() has read it (full)
 * @property {number} score           its best fused score in the searches that found it
 * @property {number} norm            that score over the best of its search (0–1)
 * @property {number} prior           the canon's prior of its work (0–1, canonPrior)
 * @property {number} rerank          norm × (1 + 0.6 · prior)
 * @property {string | null} era      its ERAS key; null: undated, or after 1911
 * @property {string | null} foundational  its FOUNDATIONAL key
 * @property {string[]} routes
 * @property {string[]} matched
 * @property {string | null} note
 * @property {any[]} via              how the alias layer found it (classics.search's via, as it came)
 * @property {string[]} found_via     the same, a line each, for the screening
 * @property {string[]} flags         classics.search's flags (anachronism:…, homonym:…, demoted:…, other-referent:…)
 * @property {boolean} alias          found only under another name of a term: the screening judges it strictly
 * @property {boolean} strict         alias, an ambiguous name (any via) or a homonym, demoted or other-referent flag
 * @property {boolean} quarantine     an anachronism flag: a later edition or layer wrote a name in it
 * @property {{ term: string, era: string | null }[]} found   the searches that found it
 * @property {string} [excerpt]       hydrate(): the search's excerpt, kept
 * @property {boolean} [full]         hydrate(): text is the whole passage; false: only the excerpt — never to be screened
 * @property {boolean} [clipped]      hydrate(): longer than maxChars, text is the part around the term
 * @property {number} [chars]         hydrate(): the passage's length
 * @property {{ before: Neighbour | null, after: Neighbour | null }} [context]  hydrate(): a short passage's neighbours, as context
 * @property {string | null} [prev]
 * @property {string | null} [next]
 * @property {string | null} [edition]  the witness it is read in (classics.get_passage)
 * @property {string | null} [layer]    the passage's own period (classics.get_passage's temporal layer): a later commentary's in its book
 * @property {string} [hydrate_error]
 */
/**
 * @typedef {{ hits: Hit[], counts: Record<string, { found: number, kept: number }>, calls: number, complete: boolean,
 *   searches: { term: string, era: string | null, ok: boolean, n: number, error?: string }[], prior: Map<string, number> }} Search
 *   counts: by era (ERAS keys, and "other": undated or after 1911), the passages found and those kept, for the log
 * @typedef {Evidence & { full_text?: string, context?: string, via?: string[], alias?: boolean, strict?: boolean,
 *   flags?: string[], country?: string }} ClassicalRecord
 */

// ------------------------------------------------------------------ small helpers
/** The manuscript's languages (config.js LANGS): every label here has each. */
const LANGS = ["en", "zh", "zh-Hant", "ja", "ko", "fr", "de", "es", "ru"];
/** @param {Labels} labels @param {string} lang */
const inLang = (labels, lang) => labels[lang] || labels.en;
/** @param {unknown} v */
const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
/** @param {unknown} v @returns {string[]} */
const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim() !== "") : []);
/** @param {unknown} v */
const num = (v) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};
/** @param {number} x */
const round = (x) => Math.round(x * 1e4) / 1e4;
/** @param {unknown} e */
const message = (e) => (e instanceof Error ? e.message : String(e));
/** @param {string[]} a @param {string[]} b */
const union = (a, b) => [...new Set([...a, ...b])];
/** A field of a tool's result: the runtime gives the result itself, or a reply that holds it.  @param {any} out @param {string} key */
const field = (out, key) => (out && typeof out === "object" ? out[key] ?? out.result?.[key] : undefined);
/** A tool's list result (classics.list_books).  @param {any} out @returns {any[]} */
const rows = (out) => (Array.isArray(out) ? out : Array.isArray(out?.result) ? out.result : Array.isArray(out?.books) ? out.books : []);
/** A hit's year, or a record's.  @param {any} x @returns {number | null} */
const yearOf = (x) => {
  const y = x?.year ?? x?.publication_year;
  return typeof y === "number" && Number.isFinite(y) ? y : null;
};
/** A hit's or a record's text: the whole passage where it was read.  @param {any} x @returns {string} */
const textOf = (x) => {
  for (const v of [x?.full_text, x?.text, x?.abstract]) if (typeof v === "string" && v) return v;
  return "";
};
/** A record's authors as names (strings, or evidence.js's { family, given }).  @param {unknown} v @returns {string[]} */
const namesOf = (v) => (Array.isArray(v) ? v : typeof v === "string" ? [v] : [])
  .map((a) => (typeof a === "string" ? a : a && typeof a === "object" ? `${/** @type {any} */ (a).family ?? ""}${/** @type {any} */ (a).given ?? ""}` : ""))
  .filter((a) => a.trim());
/** Each in turn, at most `width` at a time; the results in their order.
 * @template T, R @param {T[]} items @param {number} width @param {(x: T) => Promise<R>} f @returns {Promise<R[]>} */
async function pool(items, width, f) {
  /** @type {R[]} */
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await f(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, worker));
  return out;
}

// ------------------------------------------------------------------ characters: display and matching
/** A run of pairs (script-data.js) as a map.  @param {string} s @returns {Map<string, string>} */
function pairsOf(s) {
  const c = Array.from(s.replace(/\s+/g, ""));
  /** @type {Map<string, string>} */
  const m = new Map();
  for (let i = 0; i + 1 < c.length; i += 2) m.set(c[i], c[i + 1]);
  return m;
}
/** Traditional → simplified, for display. */
const SHOW = pairsOf(T2S);
/** Every character as the harness's matching folds it (FOLD over T2S). */
const MATCH = new Map([...SHOW, ...pairsOf(FOLD)]);
/** The word variants, as matching applies them after the characters.  @type {[string, string][]} */
const WORD_VARIANTS = WORDS.split(/\s+/).filter(Boolean).map((w) => {
  const c = Array.from(w);
  return [c.slice(0, c.length / 2).join(""), c.slice(c.length / 2).join("")];
});
// 萎 is a word of its own — 萎黄 a sallow face, 萎缩 atrophy, 枯萎, 萎蕤 — so only the names of 痿 written with it become 痿
// (肺萎, 阴萎, 萎躄 …): matching (fold) and display (harmonize) alike
/** @type {[RegExp, string][]} */
const WEI = [
  [/([肺阴陰骨筋脉脈肉])萎(?![缩縮靡黄黃谢謝])/g, "$1痿"],
  [/萎([躄厥证證])/g, "痿$1"],
];
const STRIP = /[\p{P}\p{S}\p{Z}\p{Cc}\p{Cf}\s]+/gu;
const HAN = /\p{Script=Han}/u;

/** Characters as matching folds them, punctuation kept: NFKC, FOLD over T2S, the word variants, lower case.  @param {unknown} text */
function foldChars(text) {
  let out = "";
  for (const ch of String(text ?? "").normalize("NFKC")) out += MATCH.get(ch) ?? ch;
  for (const [a, b] of WORD_VARIANTS) if (out.includes(a)) out = out.split(a).join(b);
  return out.toLowerCase();
}

/** Each character folded as matching folds it, one for one (no NFKC): positions in it are the text's.  @param {string} text */
const foldEach = (text) => Array.from(text, (ch) => MATCH.get(ch) ?? ch);

/** The code-point index of each UTF-16 offset of chars.join("") (and of its end).  @param {string[]} chars */
function offsets(chars) {
  /** @type {number[]} */
  const at = [];
  chars.forEach((c, i) => { for (let k = 0; k < c.length; k++) at.push(i); });
  at.push(chars.length);
  return at;
}

/**
 * A text for comparison only: its punctuation, symbols and spaces dropped; traditional characters and variant forms folded
 * as the harness's normaliser folds them (欬→咳, 黃耆→黄芪 …), the names of 痿 written 萎 made 痿 (肺萎 — never 萎黄); Latin
 * letters in lower case.  Never shown.
 * @param {unknown} text @returns {string}
 */
export function fold(text) {
  let out = foldChars(text).replace(STRIP, "");
  for (const [re, to] of WEI) out = out.replace(re, to);
  return out;
}

// T2S's first candidate everywhere, but for three characters simplified Chinese keeps in some words: 乾 (乾隆, 乾坤 — 干
// elsewhere), 徵 (宫商角徵羽 — 征 elsewhere), 癥 (癥瘕, 癥积 — 症 elsewhere)
const AMBIGUOUS = new Set(["乾", "徵", "癥"]);
const KEPT = ["乾隆", "乾坤", "乾元", "乾卦", "乾乾", "乾道", "乾德", "乾封", "乾符", "乾宁", "乾兴", "乾亨", "乾祐", "乾统", "乾化", "乾贞",
  "乾和", "乾嘉", "乾象", "乾健", "宫商角徵羽", "角徵", "徵音", "徵调", "癥瘕", "癥积", "癥块", "癥坚"].map((w) => Array.from(w));
/** @param {string[]} chars @param {number} i */
function keptAt(chars, i) {
  for (const w of KEPT) {
    for (let k = 0; k < w.length; k++) {
      const start = i - k;
      if (w[k] === chars[i] && start >= 0 && start + w.length <= chars.length && w.every((c, j) => chars[start + j] === c)) return true;
    }
  }
  return false;
}

/** A text in simplified characters, for display: one character for one (T2S), 乾隆, 癥瘕 and 宫商角徵羽 as they are written.
 * @param {unknown} text @returns {string} */
export function toSimplified(text) {
  const out = Array.from(String(text ?? ""), (ch) => (AMBIGUOUS.has(ch) ? ch : SHOW.get(ch) ?? ch));
  for (let i = 0; i < out.length; i++) if (AMBIGUOUS.has(out[i]) && !keptAt(out, i)) out[i] = SHOW.get(out[i]) ?? out[i];
  return out.join("");
}

// ------------------------------------------------------------------ 3-grams
/** A folded text's character 3-grams (a text of one or two characters: itself).  @param {string} folded @returns {Set<string>} */
function gramsOf(folded) {
  const c = Array.from(folded);
  if (c.length < 3) return new Set(c.length ? [folded] : []);
  /** @type {Set<string>} */
  const out = new Set();
  for (let i = 0; i + 2 < c.length; i++) out.add(c[i] + c[i + 1] + c[i + 2]);
  return out;
}
/** @param {Set<string>} a @param {Set<string>} b */
function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const g of a.size <= b.size ? a : b) if ((a.size <= b.size ? b : a).has(g)) inter++;
  return inter / (a.size + b.size - inter);
}
/** Jaccard similarity of two texts over the character 3-grams of their folded forms (0–1).  @param {unknown} a @param {unknown} b */
export function similarity(a, b) {
  return round(jaccard(gramsOf(fold(a)), gramsOf(fold(b))));
}
/** The best Jaccard of a span against any stretch of a text as long as it (a quotation inside a longer passage).
 * @param {string} span @param {string} text */
function windowSimilarity(span, text) {
  const a = Array.from(fold(span));
  const b = Array.from(fold(text));
  if (!a.length || !b.length) return 0;
  if (b.length <= a.length || a.length < 3) return jaccard(gramsOf(a.join("")), gramsOf(b.length <= a.length ? b.join("") : a.length < 3 && b.join("").includes(a.join("")) ? a.join("") : b.join("")));
  const A = gramsOf(a.join(""));
  /** @type {Map<string, number>} */
  const counts = new Map();
  let distinct = 0, inter = 0;
  const gram = (/** @type {number} */ i) => b[i] + b[i + 1] + b[i + 2];
  const add = (/** @type {string} */ g) => {
    const c = counts.get(g) ?? 0;
    if (!c) { distinct++; if (A.has(g)) inter++; }
    counts.set(g, c + 1);
  };
  const drop = (/** @type {string} */ g) => {
    const c = counts.get(g) ?? 0;
    if (c <= 1) { counts.delete(g); distinct--; if (A.has(g)) inter--; } else counts.set(g, c - 1);
  };
  const L = a.length;
  for (let i = 0; i + 2 < L; i++) add(gram(i));
  let best = inter / (A.size + distinct - inter);
  for (let s = 1; s + L <= b.length; s++) {
    drop(gram(s - 1));
    add(gram(s + L - 3));
    best = Math.max(best, inter / (A.size + distinct - inter));
  }
  return best;
}

// ------------------------------------------------------------------ 1. eras
/** The four eras a classical search is stratified by: after and before are each era's first and last years (a year
 * belongs to the era whose span holds it; negative years are BCE).  @type {readonly Era[]} */
export const ERAS = Object.freeze([
  { key: "pre_han", before: 220, labels: { en: "Pre-Qin and Han", zh: "先秦两汉", "zh-Hant": "先秦兩漢", ja: "先秦・両漢", ko: "선진·양한",
    fr: "Pré-Qin et Han", de: "Vor-Qin- und Han-Zeit", es: "Pre-Qin y Han", ru: "Доциньский период и Хань" } },
  { key: "wei_tang", after: 221, before: 959, labels: { en: "Wei–Jin to Sui–Tang and the Five Dynasties", zh: "魏晋至隋唐五代",
    "zh-Hant": "魏晉至隋唐五代", ja: "魏晋〜隋唐・五代", ko: "위진~수당·오대", fr: "Des Wei-Jin aux Sui-Tang et aux Cinq Dynasties",
    de: "Wei-Jin bis Sui-Tang und Fünf Dynastien", es: "De los Wei-Jin a los Sui-Tang y las Cinco Dinastías", ru: "От Вэй-Цзинь до Суй-Тан и Пяти династий" } },
  { key: "song_yuan", after: 960, before: 1367, labels: { en: "Song, Jin and Yuan", zh: "宋金元", "zh-Hant": "宋金元", ja: "宋・金・元", ko: "송·금·원",
    fr: "Song, Jin et Yuan", de: "Song, Jin und Yuan", es: "Song, Jin y Yuan", ru: "Сун, Цзинь и Юань" } },
  { key: "ming_qing", after: 1368, before: 1911, labels: { en: "Ming and Qing", zh: "明清", "zh-Hant": "明清", ja: "明・清", ko: "명·청",
    fr: "Ming et Qing", de: "Ming und Qing", es: "Ming y Qing", ru: "Мин и Цин" } },
]);

/** The era a year falls in (its key), or null: undated, or after 1911.  @param {unknown} year @returns {string | null} */
export function eraOf(year) {
  if (typeof year !== "number" || !Number.isFinite(year)) return null;
  const e = ERAS.find((x) => (x.after === undefined || year >= x.after) && (x.before === undefined || year <= x.before));
  return e ? e.key : null;
}

/** An era's name in a manuscript language ("" for no era).  @param {string | null} key @param {string} [lang] */
export function eraLabel(key, lang = "en") {
  const e = ERAS.find((x) => x.key === key);
  return e ? inLang(e.labels, lang) : "";
}

/** An era as classics.search bounds a search: after inclusive, before exclusive.  @param {Era} e */
const windowOf = (e) => ({ ...(e.after !== undefined ? { after: e.after } : {}), ...(e.before !== undefined ? { before: e.before + 1 } : {}) });

// ------------------------------------------------------------------ 2. the terms, in three tiers
const MOST_TERMS = 12;
// findings, not names of a condition: a passage holding one of them alone is not about it — they are searched, and count,
// only two together (unless nothing else names the condition: then it is named for its finding, 咳嗽, 头痛 …)
const SYMPTOMS = new Set(["咳", "咳嗽", "咳逆", "咳血", "咯血", "唾血", "吐血", "呕血", "衄血", "鼻衄", "便血", "尿血", "下血", "痰", "咳痰",
  "痰多", "痰血", "痰中带血", "喘", "喘息", "喘促", "喘急", "气喘", "上气", "短气", "气短", "少气", "气急", "胸痛", "胸闷", "胸满", "胸胁痛",
  "胁痛", "胸背痛", "背痛", "发热", "身热", "潮热", "寒热", "恶寒", "恶风", "盗汗", "自汗", "汗出", "消瘦", "羸瘦", "肌肉消瘦", "乏力", "倦怠",
  "神疲", "食少", "纳呆", "纳差", "不欲食", "呕吐", "恶心", "干呕", "腹痛", "腹满", "腹胀", "泄泻", "下利", "便秘", "大便难", "小便不利",
  "头痛", "眩晕", "目眩", "心悸", "心烦", "失眠", "不寐", "不得眠", "口渴", "渴", "口干", "咽干", "咽痛", "声嘶", "声哑", "失音", "音哑",
  "水肿", "浮肿", "身肿", "疼痛", "痛", "肿", "麻木", "拘急", "抽搐", "昏迷", "神昏", "谵语", "烦躁"].map(fold));
/** @param {string} t */
const isSymptom = (t) => SYMPTOMS.has(fold(t));
/** @param {unknown} t */
const termOf = (t) => (typeof t === "string" ? t.normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, 80) : "");
/** Terms as a list: an array, or one string; a model's "肺积、息贲" split.  @param {unknown} v @returns {string[]} */
const termList = (v) => (Array.isArray(v) ? v : typeof v === "string" ? [v] : [])
  .flatMap((t) => (typeof t === "string" ? t.split(/[,，、;；/|]+/) : []))
  .map(termOf)
  .filter(Boolean);

/**
 * A condition's search terms in three tiers (and its modern names): core — its names in the classics, as the model gave
 * them (息贲, 肺积, 肺痿 … for lung cancer); anchors — the names the passages the bridge (bridge.reverse) found actually
 * use; symptoms — findings (咳血, 胸痛, 喘 …), kept apart, to be used only two together.  The bridge is asked once when a
 * modern disease is named; where it has no profile or fails, the model's terms stand alone (via "model", and error says
 * why).  Each term once across the tiers (compared folded), at most 12 a tier.
 * @param {{ disease?: string | null, modernTerms?: string[], classicalTerms?: string[] }} input @param {Call} call
 * @returns {Promise<Terms>}
 */
export async function expandTerms(input, call) {
  const { disease = null, modernTerms = [], classicalTerms = [] } = input || {};
  /** @type {Terms} */
  const out = { modern: [], core: [], anchors: [], symptoms: [], via: "model" };
  const seen = new Set();
  /** @param {string[]} tier @param {unknown} raw */
  const add = (tier, raw) => {
    const t = termOf(raw);
    const k = fold(t);
    if (!k || seen.has(k) || tier.length >= MOST_TERMS) return;
    seen.add(k);
    tier.push(t);
  };
  const named = termOf(disease);
  if (named) add(out.modern, named);
  for (const t of termList(modernTerms)) add(out.modern, t);
  /** @type {{ names: string[], forms: string[] } | null} */
  let bridge = null;
  if (named && typeof call === "function") {
    try {
      const res = await call("bridge.reverse", { disease: named, limit: 15, items: 15 });
      const names = field(res, "names");
      const forms = field(res, "forms");
      if (Array.isArray(names) || (forms && typeof forms === "object")) {
        bridge = {
          names: (Array.isArray(names) ? names : []).map((n) => termOf(n?.term)),
          forms: forms && typeof forms === "object" && !Array.isArray(forms) ? Object.values(forms).flatMap((s) => strings(s).map(termOf)) : [],
        };
        const d = field(res, "disease");
        for (const x of [d?.label, d?.en]) if (typeof x === "string") add(out.modern, x);
      } else out.error = "bridge.reverse: no names in its answer";
    } catch (e) {
      out.error = `bridge.reverse: ${message(e)}`;
    }
  }
  if (bridge) out.via = "bridge.reverse";
  const given = termList(classicalTerms).filter((t) => HAN.test(t));
  const found = (bridge?.names ?? []).filter((t) => HAN.test(t) && Array.from(fold(t)).length >= 2 && !isSymptom(t));
  for (const t of given) if (!isSymptom(t)) add(out.core, t);
  if (!out.core.length) for (const t of found) add(out.core, t); // the model named none: the bridge's names are the condition's
  for (const t of found) add(out.anchors, t);
  if (!out.core.length) for (const t of given) add(out.core, t); // nothing else names it: it is named for a finding
  for (const t of given) add(out.symptoms, t);
  for (const t of bridge?.forms ?? []) if (HAN.test(t) && Array.from(fold(t)).length >= 2) add(out.symptoms, t);
  return out;
}

/** The searches a tiered term list makes: each name alone (core, then anchors), and the findings only two together.
 * @param {Terms} terms @param {{ pairs?: number }} [o] pairs: at most so many pairs of findings @returns {string[]} */
export function queriesOf(terms, { pairs = 3 } = {}) {
  const s = terms.symptoms;
  /** @type {string[]} */
  const both = [];
  for (let i = 0; i < s.length && both.length < pairs; i++) for (let j = i + 1; j < s.length && both.length < pairs; j++) both.push(`${s[i]} ${s[j]}`);
  return [...terms.core, ...terms.anchors, ...both];
}

/** What puts a passage on the topic: a core name, an anchor, or two findings together (one alone puts it nowhere).
 * @param {unknown} text @param {Terms} terms @returns {{ tier: "core" | "anchors" | "symptoms" | null, terms: string[] }} */
export function tierOf(text, terms) {
  const f = fold(text);
  /** @param {string[]} list */
  const holds = (list) => {
    const hit = list.filter((t) => { const k = fold(t); return !!k && f.includes(k); });
    return hit.filter((t) => !hit.some((u) => u !== t && fold(u).includes(fold(t)))); // 咳 inside 咳嗽 is one finding
  };
  const core = holds(terms.core);
  if (core.length) return { tier: "core", terms: core };
  const anchors = holds(terms.anchors);
  if (anchors.length) return { tier: "anchors", terms: anchors };
  const symptoms = holds(terms.symptoms);
  return symptoms.length >= 2 ? { tier: "symptoms", terms: symptoms } : { tier: null, terms: symptoms };
}

// ------------------------------------------------------------------ 3. the canon's prior
// a title as catalogues vary it: its edition note in brackets, and a later printing's qualifiers, set aside
const EDITION = /[（(〔［[【][^）)〕］\]】]*[）)〕］\]】]/g;
const QUALIFIERS = /^(重广补注|新编|新刊|新刻|新镌|新锲|重订|重刊|重刻|增补|增订|订正|御纂|钦定|影宋本|宋本)/;
/** A work's title as a key: folded, its edition note and a later printing's qualifier (重广补注, 新编 …) dropped.  @param {unknown} title */
export function titleKey(title) {
  let k = fold(String(title ?? "").replace(EDITION, ""));
  for (let prev = ""; prev !== k;) { prev = k; k = k.replace(QUALIFIERS, ""); }
  return k;
}
// the foundational works' witnesses as the corpus titles them, against the canon's titles (corpus/catalog/canon.yaml)
const SAME_WORK = new Map(Object.entries({
  黄帝素问灵枢经: "黄帝内经灵枢", 灵枢经: "黄帝内经灵枢", 灵枢: "黄帝内经灵枢", 素问: "黄帝内经素问", 黄帝素问: "黄帝内经素问",
  八十一难经: "难经集注", 黄帝八十一难经: "难经集注", 王翰林集注黄帝八十一难经: "难经集注", 难经: "难经集注",
  金匮要略方: "金匮要略方论", 金匮方论: "金匮要略方论", 金匮要略: "金匮要略方论", 千金要方: "备急千金要方", 千金方: "备急千金要方",
  诸病源候总论: "诸病源候论", 巢氏病源: "诸病源候论",
}).map(([a, b]) => [titleKey(a), titleKey(b)]));

/**
 * The canon's prior of each work (classics.canon: the works ranked by how the tradition cites them): 1 for the first,
 * falling with the logarithm of the rank (1 − ln rank / ln (N + 1), N the canon's size), 0 for a work it does not rank.
 * Keyed by the folded title and its titleKey, and by the work's and its witnesses' ids where the canon gives them (work,
 * open_witness, witnesses, books).  One call; a failed one leaves the map empty.
 * @param {Call} call @param {number} [limit] @returns {Promise<Map<string, number>>}
 */
export async function canonPrior(call, limit = 200) {
  /** @type {Map<string, number>} */
  const map = new Map();
  let res;
  try {
    res = await call("classics.canon", { limit });
  } catch {
    return map;
  }
  const works = field(res, "works");
  if (!Array.isArray(works)) return map;
  const ranked = works.filter((w) => w && typeof w === "object" && num(w.rank) >= 1 && str(w.title));
  const n = ranked.reduce((m, w) => Math.max(m, num(w.rank)), Math.max(ranked.length, num(field(res, "listed"))));
  for (const w of ranked) {
    const p = round(Math.max(0, Math.min(1, 1 - Math.log(num(w.rank)) / Math.log(n + 1))));
    const keys = [fold(w.title), titleKey(w.title), w.work, w.open_witness, ...strings(w.witnesses), ...strings(w.books)];
    for (const k of keys) if (typeof k === "string" && k && (map.get(k) ?? -1) < p) map.set(k, p);
  }
  return map;
}

/** A hit's (or a record's) prior from the canon's map: by its book's id, its title, or the canon's title of its work.
 * @param {any} hit @param {Map<string, number> | null | undefined} map @returns {number} */
export function priorOf(hit, map) {
  if (!map || !map.size || !hit) return 0;
  const k = titleKey(hit.title);
  for (const key of [hit.book_id, hit.work, fold(hit.title), k, SAME_WORK.get(k)]) {
    if (typeof key === "string" && key && map.has(key)) return /** @type {number} */ (map.get(key));
  }
  return 0;
}

/** The foundational classics (内经, 难经, 伤寒, 金匮, 病源, 千金): a witness of one, dated before 1150 or undated, keeps a
 * place in a search's selection whatever the late compendia that quote it score.  title: its titleKey. */
export const FOUNDATIONAL = Object.freeze([
  { key: "neijing", name: "内经", title: /^(黄帝)?(内经)?素问$|^(黄帝)?(素问|内经)?灵枢经?$|^(黄帝)?内经(太素)?$|^太素$/ },
  { key: "nanjing", name: "难经", title: /^(王翰林集注)?(黄帝)?(八十一)?难经(集注)?$/ },
  { key: "shanghan", name: "伤寒", title: /^(注解)?伤寒(杂病)?论$|^金匮玉函经$/ },
  { key: "jingui", name: "金匮", title: /^金匮(要略)?(方论?)?$/ },
  { key: "bingyuan", name: "病源", title: /^诸病源候(总)?论$|^(巢氏)?病源(候论)?$/ },
  { key: "qianjin", name: "千金", title: /^(备急)?千金(要)?方$|^千金翼方$/ },
]);
const FOUNDATIONAL_BEFORE = 1150;
/** The foundational classic a hit is a witness of (its key), or null.  @param {any} hit @returns {string | null} */
export function foundationalOf(hit) {
  const y = yearOf(hit);
  if (y !== null && y > FOUNDATIONAL_BEFORE) return null;
  const k = titleKey(hit?.title);
  const f = k ? FOUNDATIONAL.find((x) => x.title.test(k)) : undefined;
  return f ? f.key : null;
}

// ------------------------------------------------------------------ 4. the searches
/** How the alias layer found a passage, in a line: the name it holds, the asked name it stands for, the referent.
 * @param {any} v */
const viaText = (v) => {
  const surface = str(v?.surface) ?? "?";
  const asked = strings(v?.for).filter((x) => x !== surface);
  const ref = str(v?.referent);
  const dir = str(v?.direction);
  return `${surface}${asked.length ? ` for ${asked.join("/")}` : ""}${ref && ref !== surface ? ` (= ${ref})` : ""}${dir && dir !== "asked" ? ` [${dir}]` : ""}`;
};
/** @param {Hit} a @param {Hit} b */
const byRank = (a, b) => b.rerank - a.rerank || (a.year ?? 1e9) - (b.year ?? 1e9) || (a.passage_id < b.passage_id ? -1 : a.passage_id > b.passage_id ? 1 : 0);

/**
 * The classics searched for each term once without year bounds and once in each era (ERAS, as classics.search's after
 * and before), breadth first; the hits merged by passage; each reranked by its normalised score (over the best of its
 * search) × (1 + 0.6 · the canon's prior of its work); then a selection of `limit` (3 · k by default) in which every era
 * with hits keeps at least `quotaPerEra`, and every foundational classic found keeps its best witness (FOUNDATIONAL) —
 * places that go first to hits found directly, unflagged.  A hit keeps its via and flags: alias marks one found only under
 * another name of a term, strict one the screening must judge strictly, quarantine one an anachronism flag marks.
 * Calls: the canon once (unless `prior` is given), then the searches, never more than maxCalls in all.
 * @param {{ terms: string[], quotaPerEra?: number, k?: number, books?: string[] | null, call: Call, maxCalls?: number,
 *   limit?: number, prior?: Map<string, number> | null }} o
 * @returns {Promise<Search>}
 */
export async function searchClassics({ terms, quotaPerEra = 2, k = 8, books = null, call, maxCalls = Infinity, limit, prior = null }) {
  /** @type {Record<string, { found: number, kept: number }>} */
  const counts = Object.fromEntries([...ERAS.map((e) => e.key), "other"].map((key) => [key, { found: 0, kept: 0 }]));
  /** @type {Search} */
  const result = { hits: [], counts, calls: 0, complete: true, searches: [], prior: prior ?? new Map() };
  /** @type {Map<string, string>} */
  const asked = new Map();
  for (const t of termList(terms)) if (fold(t) && !asked.has(fold(t))) asked.set(fold(t), t);
  if (!asked.size || typeof call !== "function") return result;
  const bound = Number.isFinite(maxCalls) ? Math.max(0, Math.floor(maxCalls)) : Infinity;
  if (!prior && bound >= 2) {
    result.calls++;
    result.prior = await canonPrior(call);
  }
  const list = [...asked.values()];
  /** @type {{ term: string, era: Era | null }[]} */
  const plan = [...list.map((term) => ({ term, era: null })), ...list.flatMap((term) => ERAS.map((era) => ({ term, era })))];
  const run = plan.slice(0, Math.max(0, bound - result.calls));
  result.complete = run.length === plan.length;
  const ids = strings(books);
  const answers = await pool(run, 3, async (p) => {
    try {
      return { ok: true, res: await call("classics.search", { query: p.term, k, ...(p.era ? windowOf(p.era) : {}), ...(ids.length ? { books: ids } : {}) }) };
    } catch (e) {
      return { ok: false, res: null, error: message(e) };
    }
  });
  result.calls += run.length;
  /** @type {Map<string, Hit>} */
  const byId = new Map();
  run.forEach((p, i) => {
    const a = answers[i];
    const got = a.ok ? field(a.res, "hits") : undefined;
    const hits = Array.isArray(got) ? got.filter((h) => str(h?.passage_id)) : [];
    const era = p.era ? p.era.key : null;
    result.searches.push({ term: p.term, era, ok: a.ok && Array.isArray(got), n: hits.length, ...(a.ok ? {} : { error: a.error }) });
    const top = hits.reduce((m, h) => Math.max(m, num(h.score)), 0);
    hits.forEach((h, j) => {
      const score = num(h.score);
      merge(byId, h, { term: p.term, era }, score, top > 0 ? score / top : 1 - j / hits.length);
    });
  });
  for (const h of byId.values()) {
    h.prior = priorOf(h, result.prior);
    h.rerank = round(h.norm * (1 + 0.6 * h.prior));
    h.era = eraOf(h.year);
    h.foundational = foundationalOf(h);
    h.quarantine = h.flags.some((f) => f.startsWith("anachronism:"));
    h.strict = h.alias || h.via.length > 0 || h.flags.some((f) => /^(homonym|demoted|other-referent):/.test(f));
  }
  const all = [...byId.values()].sort(byRank);
  const cap = typeof limit === "number" && limit > 0 ? limit : Math.max(3 * k, quotaPerEra * ERAS.length + FOUNDATIONAL.length);
  // the reserved places go first to hits found directly and unflagged
  const reserved = [...all].sort((a, b) => Number(a.strict || a.quarantine) - Number(b.strict || b.quarantine) || byRank(a, b));
  /** @type {Set<string>} */
  const chosen = new Set();
  for (const f of FOUNDATIONAL) {
    const h = reserved.find((x) => x.foundational === f.key);
    if (h) chosen.add(h.passage_id);
  }
  for (const e of ERAS) {
    let have = all.filter((x) => x.era === e.key && chosen.has(x.passage_id)).length;
    for (const h of reserved) {
      if (have >= quotaPerEra) break;
      if (h.era === e.key && !chosen.has(h.passage_id)) { chosen.add(h.passage_id); have++; }
    }
  }
  for (const h of all) {
    if (chosen.size >= cap) break;
    chosen.add(h.passage_id);
  }
  result.hits = all.filter((h) => chosen.has(h.passage_id));
  for (const h of all) counts[h.era ?? "other"].found++;
  for (const h of result.hits) counts[h.era ?? "other"].kept++;
  return result;
}

/** One search's hit into the merged set.  @param {Map<string, Hit>} byId @param {any} h
 * @param {{ term: string, era: string | null }} found @param {number} score @param {number} norm */
function merge(byId, h, found, score, norm) {
  const pid = String(h.passage_id).trim();
  const via = Array.isArray(h.via) ? h.via.filter((/** @type {any} */ v) => v && typeof v === "object") : [];
  const direct = !via.length || via.every((/** @type {any} */ v) => v.direction === "asked");
  const flags = strings(h.flags);
  const x = byId.get(pid);
  if (!x) {
    byId.set(pid, {
      passage_id: pid, book_id: str(h.book_id), title: str(h.title), authors: namesOf(h.authors), dynasty: str(h.dynasty), year: yearOf(h),
      period: str(h.period), locator: str(h.locator), text: typeof h.text === "string" ? h.text : "",
      score, norm, prior: 0, rerank: 0, era: null, foundational: null, routes: strings(h.routes), matched: strings(h.matched), note: str(h.note),
      via, found_via: [...new Set(via.map(viaText))], flags, alias: !direct, strict: false, quarantine: false, found: [found],
    });
    return;
  }
  x.score = Math.max(x.score, score);
  x.norm = Math.max(x.norm, norm);
  x.routes = union(x.routes, strings(h.routes));
  x.matched = union(x.matched, strings(h.matched));
  x.flags = union(x.flags, flags);
  for (const v of via) {
    const t = viaText(v);
    if (!x.found_via.includes(t)) { x.via.push(v); x.found_via.push(t); }
  }
  if (direct) x.alias = false;
  if (!x.found.some((f) => f.term === found.term && f.era === found.era)) x.found.push(found);
}

// ------------------------------------------------------------------ 5. each passage read whole
/** A card's text is the whole passage (classics.search gives a passage of at most 120 characters whole, a longer one cut,
 * with "…").  @param {unknown} t */
const isWhole = (t) => typeof t === "string" && !!t && !t.startsWith("…") && !t.endsWith("…") && Array.from(t).length <= 120;
/** @param {string} t its characters, punctuation aside */
const size = (t) => Array.from(fold(t)).length;
/** Where the first of the terms stands in a text (a code-point index; 0 when none does).  @param {string} text @param {string[]} terms */
function focusAt(text, terms) {
  const folded = foldEach(text);
  const joined = folded.join("");
  const at = offsets(folded);
  for (const t of terms) {
    const f = foldEach(t).join("");
    const u = f ? joined.indexOf(f) : -1;
    if (u >= 0) return at[u];
  }
  return 0;
}
/** A passage cut to `most` characters around the term, marked with "…" where cut.  @param {string} text @param {string[]} terms @param {number} most */
function clip(text, terms, most) {
  const c = Array.from(text);
  if (c.length <= most) return { text, clipped: false };
  const start = Math.max(0, Math.min(c.length - most, focusAt(text, terms) - Math.floor(most / 3)));
  return { text: `${start > 0 ? "…" : ""}${c.slice(start, start + most).join("")}${start + most < c.length ? "…" : ""}`, clipped: true };
}
/** @param {string} s @param {number} n */
const tail = (s, n) => { const c = Array.from(s); return (c.length > n ? "…" : "") + c.slice(-n).join(""); };
/** @param {string} s @param {number} n */
const head = (s, n) => { const c = Array.from(s); return c.slice(0, n).join("") + (c.length > n ? "…" : ""); };

/**
 * Each hit with its whole passage (classics.get_passage), before any screening: the search's 120-character excerpt
 * ("…則肺脹肺") is kept as excerpt and never stands for the passage.  A passage longer than maxChars is cut around its term
 * (clipped); one shorter than minChars has the passages before and after it joined as its context (context: marked as
 * such; screenText shows them).  A card already whole and long enough costs no call.  At most maxCalls calls: the hits'
 * own passages first, in their order, then the neighbours; a hit left unread, or whose read failed, keeps full: false.
 * @param {any[]} hits @param {Call} call @param {{ maxCalls?: number, minChars?: number, maxChars?: number }} [o]
 * @returns {Promise<{ hits: Hit[], calls: number, read: number, missing: number }>}
 */
export async function hydrate(hits, call, { maxCalls = Infinity, minChars = 60, maxChars = 4000 } = {}) {
  const bound = Number.isFinite(maxCalls) ? Math.max(0, Math.floor(maxCalls)) : Infinity;
  let calls = 0;
  /** @type {Hit[]} */
  const out = (Array.isArray(hits) ? hits : []).map((h) => /** @type {Hit} */ ({
    ...h, text: typeof h?.text === "string" ? h.text : "", excerpt: typeof h?.excerpt === "string" ? h.excerpt : typeof h?.text === "string" ? h.text : "",
  }));
  /** @param {string} pid */
  const read = async (pid) => {
    try {
      const res = await call("classics.get_passage", { passage_id: pid });
      const text = field(res, "text");
      return typeof text === "string" ? { ok: true, res, text, error: "" } : { ok: false, res, text: "", error: "no text in its answer" };
    } catch (e) {
      return { ok: false, res: null, text: "", error: message(e) };
    }
  };
  /** @type {number[]} */
  const need = [];
  out.forEach((h, i) => {
    if (h.full === true) return;
    if (!str(h.passage_id)) { h.full = false; h.hydrate_error = "no passage id"; return; }
    if (isWhole(h.excerpt) && size(/** @type {string} */ (h.excerpt)) >= minChars) { h.text = /** @type {string} */ (h.excerpt); h.full = true; h.chars = Array.from(h.text).length; return; }
    need.push(i);
  });
  const reading = need.slice(0, Math.max(0, bound));
  for (const i of need.slice(reading.length)) { out[i].full = false; out[i].hydrate_error = "not read: the call bound"; }
  calls += reading.length;
  const got = await pool(reading, 3, (i) => read(out[i].passage_id));
  reading.forEach((i, j) => {
    const h = out[i];
    const r = got[j];
    if (!r.ok) { h.full = false; h.hydrate_error = r.error; return; }
    const terms = [...strings(h.matched), ...(Array.isArray(h.found) ? h.found.map((f) => f.term) : [])];
    const c = clip(r.text, terms, maxChars);
    h.text = c.text;
    h.full = true;
    h.chars = Array.from(r.text).length;
    if (c.clipped) h.clipped = true;
    h.prev = str(field(r.res, "prev"));
    h.next = str(field(r.res, "next"));
    const edition = str(field(r.res, "edition"));
    if (edition) h.edition = edition;
    // the passage's own period (classics.get_passage's temporal layer): a later commentary's or addition's in its book
    const layer = str(/** @type {any} */ (field(r.res, "temporal"))?.dynasty);
    if (layer) h.layer = layer;
    for (const key of /** @type {const} */ (["title", "book_id", "dynasty", "locator"])) if (!h[key]) h[key] = str(field(r.res, key));
    if (yearOf(h) === null && yearOf(r.res) !== null) h.year = yearOf(r.res);
  });
  // a passage too short to judge alone: the passages around it, as context
  const around = Math.min(maxChars, Math.max(240, minChars * 4));
  for (const h of out) {
    if (h.full !== true || size(h.text) >= minChars || (!h.prev && !h.next)) continue;
    /** @type {{ before: Neighbour | null, after: Neighbour | null }} */
    const context = { before: null, after: null };
    for (const side of /** @type {const} */ (["before", "after"])) {
      const pid = side === "before" ? h.prev : h.next;
      if (!pid || calls >= bound) continue;
      calls++;
      const r = await read(pid);
      if (r.ok && r.text) context[side] = { passage_id: pid, text: side === "before" ? tail(r.text, around) : head(r.text, around) };
    }
    if (context.before || context.after) h.context = context;
  }
  const read_ = out.filter((h) => h.full === true).length;
  return { hits: out, calls, read: read_, missing: out.length - read_ };
}

/** What the screening may read of a hit: its whole passage, with its context marked as such — or null for a hit not read
 * whole (an excerpt is never screened).  @param {any} hit @returns {string | null} */
export function screenText(hit) {
  if (!hit || hit.full !== true || typeof hit.text !== "string" || !hit.text) return null;
  const before = hit.context?.before?.text;
  const after = hit.context?.after?.text;
  if (!before && !after) return hit.text;
  return [before ? `[context: the passage before] ${before}` : "", `[the passage] ${hit.text}`, after ? `[context: the passage after] ${after}` : ""]
    .filter(Boolean).join("\n");
}

/**
 * A hit as a piece of evidence (evidence.js: fromPassage), with what this module learnt of it: its whole text
 * (full_text, and full_text_access) where hydrate read it, its context, how it was found (via, alias, strict, flags), and
 * its country and dynasty where the corpus dates an overseas work by a Chinese one (nationalityOf).
 * @param {any} hit @param {string} at @param {string} query @returns {ClassicalRecord | null}
 */
export function recordOf(hit, at, query) {
  const r = fromPassage(hit, at, query);
  if (!r) return null;
  const nation = nationalityOf(hit);
  const full = hit?.full === true;
  // a passage of a later layer than its book (a commentary, an addition): its own period, which the text dates it by; an
  // overseas work's layers are the Chinese dynasties the corpus dates it by, which its country and era replace
  const own = nation ? null : str(hit?.layer);
  const later = own && !fold(str(hit?.dynasty) ?? "").includes(fold(own)) ? own : null;
  return {
    ...r,
    ...(nation ? { dynasty: nation.dynasty, country: nation.country } : {}),
    ...(later ? { passage_dynasty: later } : {}),
    full_text_access: full,
    ...(full ? { full_text: String(hit.text) } : {}),
    ...(full && hit.context ? { context: /** @type {string} */ (screenText(hit)) } : {}),
    ...(strings(hit?.found_via).length ? { via: strings(hit.found_via) } : {}),
    ...(hit?.alias ? { alias: true } : {}),
    ...(hit?.strict ? { strict: true } : {}),
    ...(strings(hit?.flags).length ? { flags: strings(hit.flags) } : {}),
  };
}

// ------------------------------------------------------------------ 7. the same passage twice, and passages at second hand
/** @param {any} r @param {number} i */
const idOf = (r, i) => str(r?.evidence_id) ?? str(r?.ref) ?? str(r?.identifiers?.passage_id) ?? str(r?.passage_id) ?? `#${i}`;

/** The share of the smaller set's 3-grams the larger holds (the overlap coefficient).  @param {Set<string>} a @param {Set<string>} b */
function overlap(a, b) {
  if (!a.size || !b.size) return 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let inter = 0;
  for (const g of small) if (large.has(g)) inter++;
  return inter / small.size;
}
// a passage shorter than this (in 3-grams) is held in another by chance as often as as a witness of it
const HELD_GRAMS = 8;
/** The book a passage is in: the hit's, else its id's first part (an id begins with its book's id).  @param {any} r */
const bookOf = (r) => str(r?.book_id) ?? str(r?.identifiers?.passage_id ?? r?.passage_id)?.split(".")[0] ?? null;
/** The work a witness is of: its title as a key, a foundational work's witnesses under the canon's title.  @param {any} r */
const workOf = (r) => { const k = titleKey(r?.title); return k ? SAME_WORK.get(k) ?? k : null; };

/**
 * The same passage in several witnesses (editions, transcriptions, a later book copying it whole): records whose folded
 * texts' character 3-grams have a Jaccard similarity of at least `threshold` are one cluster; and so are two witnesses of
 * one work and one date in two books of which one holds the other's 3-grams at `threshold` or more (the overlap
 * coefficient) — the editions divide the text otherwise, one passage a fragment of the other's.  A later book quoting a
 * passage is folded only by the Jaccard; a commentary, dated by its commentator, never into its base text; two passages of
 * one book never.  Of each cluster the primary is kept — the earliest dated witness, then the one the canon ranks higher
 * (its prior, or priorOf with `prior`), then the one read whole, then the fuller text, then the first.  kept: the records
 * kept, in their order; dropped: one line a record left out, its similarity to the one kept by the measure that joined
 * them (jaccard, or overlap); clusters: one line a cluster; why: those lines in one, for the log ("" when every record is a
 * passage of its own).
 * @template R
 * @param {R[]} records @param {number} [threshold] @param {Map<string, number> | null} [prior]
 * @returns {{ kept: R[], dropped: { id: string, kept: string, why: string, similarity: number, measure: "jaccard" | "overlap" }[],
 *   clusters: { kept: string, dropped: string[], why: string }[], why: string }}
 */
export function nearDuplicates(records, threshold = 0.8, prior = null) {
  const rs = Array.isArray(records) ? records : [];
  const grams = rs.map((r) => gramsOf(fold(textOf(r))));
  const books = rs.map(bookOf);
  const works = rs.map(workOf);
  const years = rs.map((r) => yearOf(r));
  const parent = rs.map((_, i) => i);
  /** @param {number} i */
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  /** Two witnesses of one work and date, in two books, one passage held in the other.  @param {number} i @param {number} j */
  const divided = (i, j) => books[i] !== null && books[j] !== null && books[i] !== books[j] && works[i] !== null && works[i] === works[j]
    && years[i] === years[j] && Math.min(grams[i].size, grams[j].size) >= HELD_GRAMS && overlap(grams[i], grams[j]) >= threshold;
  /** @type {Set<number>} the records joined to another as a witness dividing the passage otherwise */
  const held = new Set();
  for (let i = 0; i < rs.length; i++) {
    for (let j = i + 1; j < rs.length; j++) {
      const a = grams[i], b = grams[j];
      if (!a.size || !b.size) continue;
      // the Jaccard is at most the ratio of the sizes: only where that reaches the threshold is it worth counting
      if (Math.min(a.size, b.size) / Math.max(a.size, b.size) >= threshold && jaccard(a, b) >= threshold) parent[find(i)] = find(j);
      else if (divided(i, j)) { parent[find(i)] = find(j); held.add(i); held.add(j); }
    }
  }
  /** @type {Map<number, number[]>} */
  const groups = new Map();
  rs.forEach((_, i) => { const g = find(i); groups.set(g, [...(groups.get(g) ?? []), i]); });
  const priorAt = (/** @type {number} */ i) => { const r = /** @type {any} */ (rs[i]); return typeof r?.prior === "number" ? r.prior : priorOf(r, prior); };
  const read = (/** @type {number} */ i) => { const r = /** @type {any} */ (rs[i]); return r?.full === true || r?.full_text_access === true ? 1 : 0; };
  const yr = (/** @type {number} */ i) => yearOf(rs[i]) ?? Infinity;
  /** @param {number} a @param {number} b */
  const primary = (a, b) => yr(a) - yr(b) || priorAt(b) - priorAt(a) || read(b) - read(a) || grams[b].size - grams[a].size || a - b;
  /** @param {number} i */
  const label = (i) => { const r = /** @type {any} */ (rs[i]); const y = yearOf(r); return `${str(r?.title) ?? idOf(r, i)}${y !== null ? ` (${y < 0 ? `${-y} BCE` : y})` : ""}`; };
  /** @type {Set<number>} */
  const out = new Set();
  const dropped = [];
  const clusters = [];
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const order = [...members].sort(primary);
    const [lead, next] = order;
    const reason = yr(lead) < yr(next) ? "the earliest dated witness"
      : priorAt(lead) > priorAt(next) ? "of the same date, the one the canon ranks higher"
      : read(lead) > read(next) ? "of the same date and standing, the one read whole"
      : grams[lead].size > grams[next].size ? "of the same date and standing, the fuller text" : "of the same date and standing, the first";
    const divides = members.some((i) => held.has(i));
    const rule = divides
      ? `Jaccard ≥ ${threshold} over the character 3-grams of their folded texts, or, in witnesses of one work and date, one held in the other at ≥ ${threshold}`
      : `Jaccard ≥ ${threshold} over the character 3-grams of their folded texts`;
    const why = `the same passage in ${members.length} witnesses (${rule}): ${label(lead)} kept, ${reason}`;
    const keep = idOf(rs[lead], lead);
    for (const i of order.slice(1)) {
      out.add(i);
      const j = jaccard(grams[i], grams[lead]);
      // to the one kept: its Jaccard, unless the cluster is of witnesses dividing the passage otherwise and that falls short
      const [similarity, measure] = j >= threshold || !divides ? [j, /** @type {const} */ ("jaccard")] : [overlap(grams[i], grams[lead]), /** @type {const} */ ("overlap")];
      dropped.push({ id: idOf(rs[i], i), kept: keep, why, similarity: round(similarity), measure });
    }
    clusters.push({ kept: keep, dropped: order.slice(1).map((i) => idOf(rs[i], i)), why });
  }
  return { kept: rs.filter((_, i) => !out.has(i)), dropped, clusters, why: clusters.map((c) => c.why).join("; ") };
}

// the short titles a passage cites a work by, and the works they name (folded on use)
const ABBREVIATIONS = Object.entries({
  内经: ["黄帝内经素问", "黄帝内经灵枢"], 黄帝内经: ["黄帝内经素问", "黄帝内经灵枢"], 素问: ["黄帝内经素问"], 灵枢: ["黄帝内经灵枢"], 灵枢经: ["黄帝内经灵枢"],
  太素: ["黄帝内经太素"], 难经: ["难经"], 八十一难经: ["难经"], 伤寒论: ["伤寒论"], 金匮: ["金匮要略方论"], 金匮要略: ["金匮要略方论"],
  千金: ["备急千金要方", "千金翼方"], 千金方: ["备急千金要方"], 千金要方: ["备急千金要方"], 千金翼: ["千金翼方"], 外台: ["外台秘要"],
  病源: ["诸病源候论"], 巢氏病源: ["诸病源候论"], 肘后: ["肘后备急方"], 肘后方: ["肘后备急方"], 甲乙: ["针灸甲乙经"], 甲乙经: ["针灸甲乙经"],
  本经: ["神农本草经"], 神农本经: ["神农本草经"], 别录: ["名医别录"], 圣惠: ["太平圣惠方"], 圣惠方: ["太平圣惠方"], 局方: ["太平惠民和剂局方"],
  和剂局方: ["太平惠民和剂局方"], 圣济: ["圣济总录"], 三因方: ["三因极一病证方论"], 本事方: ["普济本事方"], 纲目: ["本草纲目"], 证类: ["证类本草"],
  本草经疏: ["神农本草经疏"], 经疏: ["神农本草经疏"],
});
const ABBREV = new Map(ABBREVIATIONS.map(([k, v]) => [titleKey(k), v]));
// the ones a passage may cite without brackets (千金云 …): not 伤寒, 本经, 纲目 — words of their own too
const BARE = ["内经", "黄帝内经", "素问", "灵枢", "灵枢经", "难经", "伤寒论", "金匮", "金匮要略", "千金", "千金方", "千金要方", "千金翼方", "外台",
  "外台秘要", "诸病源候论", "巢氏病源", "肘后方", "甲乙经", "脉经", "神农本草经", "名医别录", "圣惠方", "局方", "和剂局方", "三因方", "本事方",
  "本草纲目", "证类本草", "本草经疏"];
const CITED = /《([^《》\n]{1,40})》([^《》。，；：！？\n]{0,8}?)([曰云谓言载称])/gu;
/** @param {string} s */
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A cited title resolved: the known title it names, else its full title, else itself.  @param {string} cited @param {string[]} known */
function resolve(cited, known) {
  const book = cited.split(/[·・‧•:：]/)[0].trim();
  const key = titleKey(book);
  const full = ABBREV.get(key) ?? [];
  const keys = new Set([key, SAME_WORK.get(key) ?? "", ...full.map(titleKey), ...full.map((t) => SAME_WORK.get(titleKey(t)) ?? "")].filter(Boolean));
  const named = known.find((t) => { const k = titleKey(t); return keys.has(k) || keys.has(SAME_WORK.get(k) ?? ""); });
  return { quotes: named ?? full[0] ?? toSimplified(book), book, keys };
}

/** The words a citation quotes: from after its verb to the closing quotation mark, else to the end of the sentence.
 * @param {string[]} chars @param {number} from */
function spanAfter(chars, from) {
  let i = from;
  while (i < chars.length && /[：:，,\s]/.test(chars[i])) i++;
  /** @type {Record<string, string>} */
  const pair = { "「": "」", "“": "”", "『": "』", "\"": "\"", "‘": "’" };
  const close = pair[chars[i]];
  if (close) {
    const end = chars.indexOf(close, i + 1);
    return chars.slice(i + 1, end < 0 ? Math.min(chars.length, i + 201) : end).join("").trim();
  }
  let j = i;
  while (j < chars.length && j - i < 200 && !/[。！？\n」”』]/.test(chars[j])) j++;
  return chars.slice(i, j).join("").trim();
}

/**
 * Whether a passage quotes another work — "《本草經疏》曰/云/謂……", or a known title without brackets ("千金云……"): a
 * secondary quotation.  quotes: the work quoted (as knownTitles writes it where one of them is it, else its full title,
 * else as cited); cited: as the passage writes it; span: the words quoted; at: where the citation stands (a code-point
 * index, -1 for none).  The first citation of the passage.
 * @param {unknown} text @param {string[]} [knownTitles]
 * @returns {{ quotes: string | null, cited: string | null, span: string | null, at: number }}
 */
export function quotationOf(text, knownTitles = []) {
  const chars = Array.from(String(text ?? ""));
  const folded = foldEach(chars.join(""));
  const joined = folded.join("");
  const at = offsets(folded);
  const known = strings(knownTitles);
  /** @type {{ start: number, end: number, cited: string } | null} */
  let first = null;
  for (const m of joined.matchAll(CITED)) {
    const start = at[/** @type {number} */ (m.index)];
    const open = start + 1;
    const cited = chars.slice(open, open + Array.from(m[1]).length).join("");
    first = { start, end: at[/** @type {number} */ (m.index) + m[0].length], cited };
    break;
  }
  const bare = [...new Set([...BARE, ...known.filter((t) => Array.from(titleKey(t)).length >= 3)].map((t) => foldEach(String(t).replace(EDITION, "").trim()).join("")))]
    .filter((t) => t.length >= 2).sort((a, b) => b.length - a.length);
  if (bare.length) {
    const re = new RegExp(`(${bare.map(escape).join("|")})([曰云谓言])`, "gu");
    for (const m of joined.matchAll(re)) {
      const start = at[/** @type {number} */ (m.index)];
      if (first && start >= first.start) break;
      if (start > 0 && chars[start - 1] === "《") continue;
      first = { start, end: at[/** @type {number} */ (m.index) + m[0].length], cited: chars.slice(start, start + Array.from(m[1]).length).join("") };
      break;
    }
  }
  if (!first) return { quotes: null, cited: null, span: null, at: -1 };
  const span = spanAfter(chars, first.end);
  return { quotes: resolve(first.cited, known).quotes, cited: first.cited, span: span || null, at: first.start };
}

/**
 * The primary passage a secondary quotation quotes, where the corpus holds it: the quoted work's witnesses found by title
 * (classics.list_books, the record's own book aside), the quoted words searched in them (classics.search with books),
 * and the best candidates read whole (classics.get_passage) until one holds the quotation — a stretch of it whose
 * character 3-grams have a Jaccard similarity of at least `threshold` (0.6) with the quoted words.  Else null.
 * At most maxCalls calls (4).
 * @param {any} record @param {Call} call @param {{ maxCalls?: number, knownTitles?: string[], threshold?: number }} [o]
 */
export async function tracePrimary(record, call, { maxCalls = 4, knownTitles = [], threshold = 0.6 } = {}) {
  const q = quotationOf(textOf(record), knownTitles);
  if (!q.quotes || !q.cited || !q.span || Array.from(fold(q.span)).length < 4 || typeof call !== "function") return null;
  let calls = 0;
  /** @param {string} name @param {any} args */
  const ask = async (name, args) => {
    if (calls >= maxCalls) return null;
    calls++;
    try { return await call(name, args); } catch { return null; }
  };
  const { book, keys } = resolve(q.cited, strings(knownTitles));
  keys.add(titleKey(q.quotes));
  const listed = rows(await ask("classics.list_books", { query: toSimplified(book).replace(STRIP, "") }))
    .filter((b) => str(b?.book_id) && b.book_id !== record?.book_id && titleKey(b.title) !== titleKey(record?.title));
  const exact = listed.filter((b) => { const k = titleKey(b.title); return keys.has(k) || keys.has(SAME_WORK.get(k) ?? ""); });
  const cite = titleKey(book);
  const books = (exact.length ? exact : listed.filter((b) => cite.length >= 2 && titleKey(b.title).includes(cite)))
    .sort((a, b) => num(String(a.composition ?? "").match(/-?\d+/)?.[0] ?? "9999") - num(String(b.composition ?? "").match(/-?\d+/)?.[0] ?? "9999"))
    .slice(0, 8);
  if (!books.length) return null;
  const query = Array.from(fold(q.span)).slice(0, 24).join("");
  const found = field(await ask("classics.search", { query, books: books.map((b) => String(b.book_id)), k: 5 }), "hits");
  if (!Array.isArray(found)) return null;
  const candidates = found.filter((h) => str(h?.passage_id))
    .map((h) => ({ h, sim: windowSimilarity(q.span ?? "", String(h.text ?? "")) }))
    .sort((a, b) => b.sim - a.sim);
  for (const { h, sim } of candidates) {
    const res = calls < maxCalls ? await ask("classics.get_passage", { passage_id: h.passage_id }) : null;
    const whole = field(res, "text");
    const s = typeof whole === "string" ? windowSimilarity(q.span ?? "", whole) : sim;
    if (s >= threshold) {
      return {
        passage_id: String(h.passage_id), book_id: str(h.book_id), title: str(h.title), authors: namesOf(h.authors), dynasty: str(h.dynasty),
        year: yearOf(h), locator: str(h.locator), text: typeof whole === "string" ? whole : String(h.text ?? ""), full: typeof whole === "string",
        similarity: round(s), quotes: q.quotes, span: q.span,
      };
    }
    if (typeof whole !== "string") break; // the rest score lower on their excerpts, and no call is left to read them
  }
  return null;
}

// ------------------------------------------------------------------ 8. modern terms in a pre-modern passage
/**
 * The modern terms a passage presented as ancient must not hold — each with the year from which a text may hold it, and
 * where a classical word shares it, the contexts that make it modern (only) or classical (unless).  Matched folded
 * (both scripts).
 * @type {readonly { term: string, forms: string[], since: number, only?: RegExp, unless?: RegExp, latin?: boolean }[]}
 */
export const MODERN = Object.freeze([
  { term: "水针", forms: ["水针", "水針"], since: 1950 },
  { term: "穴位注射", forms: ["穴位注射"], since: 1950 },
  { term: "电针", forms: ["电针", "電針"], since: 1930 },
  { term: "抗生素", forms: ["抗生素"], since: 1940 },
  { term: "青霉素", forms: ["青霉素", "青黴素", "盘尼西林", "盤尼西林"], since: 1940 },
  { term: "磺胺", forms: ["磺胺"], since: 1935 },
  { term: "阿司匹林", forms: ["阿司匹林", "阿斯匹林", "阿斯匹靈"], since: 1899 },
  { term: "细胞", forms: ["细胞", "細胞"], since: 1850 },
  { term: "细菌", forms: ["细菌", "細菌"], since: 1880 },
  // 温病毒, 时行病毒, 病毒气: the classics' 病 + 毒
  { term: "病毒", forms: ["病毒"], since: 1900, unless: /(热|温|疫|时行|天行|伤寒|疮|痈|肿|蛇|虫|蛊|恶|风|湿|寒|诸|众)病毒|病毒(气|之气|者|也|所)/gu },
  { term: "西医", forms: ["西医", "西醫"], since: 1840 },
  { term: "西药", forms: ["西药", "西藥"], since: 1840 },
  { term: "化疗", forms: ["化疗", "化療"], since: 1950 },
  { term: "放疗", forms: ["放疗", "放療"], since: 1950 },
  { term: "维生素", forms: ["维生素", "維生素", "维他命", "維他命"], since: 1910 },
  { term: "激素", forms: ["激素", "荷尔蒙", "荷爾蒙"], since: 1920 },
  { term: "胰岛素", forms: ["胰岛素", "胰島素"], since: 1922 },
  { term: "X线", forms: ["x线", "x線", "x光", "x射线", "x射線"], since: 1896 },
  { term: "CT", forms: ["ct"], since: 1971, latin: true },
  // 普济消毒饮, 消毒散, 清热消毒: the classics' 消毒 disperses a toxin; it sterilises only in these contexts
  { term: "消毒", forms: ["消毒"], since: 1880,
    only: /(常规|严格|局部|皮肤|酒精|碘酒|碘伏|煮沸|高压|器械|无菌|彻底)消毒|消毒(后|液|剂|棉|纱|水|柜|锅|灯)/gu },
  { term: "手术刀", forms: ["手术刀", "手術刀"], since: 1900 },
  { term: "手术", forms: ["手术", "手術"], since: 1900, only: /(外科|施行|实施|进行|接受)手术|手术(治疗|后|前|室|切除|台)/gu },
  { term: "注射", forms: ["注射"], since: 1880, only: /(静脉|肌肉|肌内|皮下|穴位)注射|注射(液|器|剂|针|用|后)/gu },
  { term: "输液", forms: ["输液", "輸液"], since: 1930 },
  { term: "血压", forms: ["血压", "血壓"], since: 1900 },
  { term: "体温计", forms: ["体温计", "體溫計", "温度计", "溫度計"], since: 1860 },
  { term: "听诊器", forms: ["听诊器", "聽診器"], since: 1850 },
  { term: "显微镜", forms: ["显微镜", "顯微鏡"], since: 1850 },
  { term: "肺结核", forms: ["肺结核", "肺結核", "结核杆菌", "結核桿菌", "结核菌", "結核菌"], since: 1882 },
  { term: "肺炎", forms: ["肺炎"], since: 1890, unless: /肺炎(上|热|燥|盛|于)/gu },
  { term: "炎症", forms: ["炎症", "发炎", "發炎"], since: 1900 },
  { term: "癌症", forms: ["癌症"], since: 1900 },
  { term: "白血病", forms: ["白血病"], since: 1900 },
  { term: "糖尿病", forms: ["糖尿病"], since: 1880 },
  { term: "蛋白质", forms: ["蛋白质", "蛋白質"], since: 1900 },
  { term: "葡萄糖", forms: ["葡萄糖"], since: 1900 },
  { term: "抗体", forms: ["抗体", "抗體"], since: 1900 },
  { term: "疫苗", forms: ["疫苗"], since: 1880 },
  { term: "基因", forms: ["基因"], since: 1920 },
  { term: "内分泌", forms: ["内分泌", "內分泌"], since: 1910 },
  { term: "新陈代谢", forms: ["新陈代谢", "新陳代謝"], since: 1900 },
  { term: "化学", forms: ["化学", "化學"], since: 1850 },
  { term: "实验室", forms: ["实验室", "實驗室"], since: 1880 },
  { term: "毫克", forms: ["毫克"], since: 1900 },
  { term: "毫升", forms: ["毫升"], since: 1900 },
]);
const MODERN_FORMS = MODERN.map((m) => ({ ...m, folded: [...new Set(m.forms.map(foldChars))] }));
const FLAG = /^anachronism:(.+)<(-?\d+):(edition|layer)$/;

/** The spans a global pattern matches in a text.  @param {string} text @param {RegExp} re @returns {[number, number][]} */
const spansOf = (text, re) => [...text.matchAll(re)].map((m) => [/** @type {number} */ (m.index), /** @type {number} */ (m.index) + m[0].length]);
/** @param {[number, number][]} spans @param {number} at @param {number} end */
const within = (spans, at, end) => spans.some(([a, b]) => a <= at && end <= b);

/**
 * The modern terms a passage holds (水针, 抗生素, 细胞, 西医, X线, CT, 消毒 where it sterilises …; MODERN), in either script:
 * a classical passage holding one is no ancient source as it stands, and goes to a human.  Given a record or a hit, its
 * text, its year (a text dated from the year a term came into use may hold it) and its flags (anachronism:山药<1063:layer
 * — a later edition or layer wrote the name — as "山药<1063") are read too; opts give them for a text.
 * @param {unknown} source a text, or a record or hit @param {{ year?: number | null, flags?: string[] }} [o] @returns {string[]}
 */
export function anachronisms(source, o = {}) {
  const obj = source && typeof source === "object" ? /** @type {any} */ (source) : null;
  const text = foldChars(obj ? textOf(obj) : source);
  const year = typeof o.year === "number" ? o.year : obj ? yearOf(obj) : null;
  /** @type {{ term: string, spans: [number, number][] }[]} */
  const found = [];
  for (const m of MODERN_FORMS) {
    if (year !== null && year >= m.since) continue;
    const only = m.only ? spansOf(text, m.only) : null;
    const unless = m.unless ? spansOf(text, m.unless) : [];
    /** @type {[number, number][]} */
    const spans = [];
    for (const f of m.folded) {
      for (let at = text.indexOf(f); at >= 0; at = text.indexOf(f, at + 1)) {
        const end = at + f.length;
        if (m.latin && (/[a-z0-9]/.test(text[at - 1] ?? "") || /[a-z0-9]/.test(text[end] ?? ""))) continue;
        if (only && !within(only, at, end)) continue;
        if (within(unless, at, end)) continue;
        spans.push([at, end]);
      }
    }
    if (spans.length) found.push({ term: m.term, spans });
  }
  // a term found only inside a longer one is that one (注射 in 穴位注射): each modern word once, where it first stands
  const all = found.flatMap((f) => f.spans.map(([a, b]) => ({ term: f.term, a, b })));
  const out = found
    .map((f) => ({ term: f.term, at: Math.min(...f.spans.filter(([a, b]) => !all.some((o) => o.term !== f.term && o.a <= a && b <= o.b && o.b - o.a > b - a)).map(([a]) => a)) }))
    .filter((x) => Number.isFinite(x.at))
    .sort((a, b) => a.at - b.at)
    .map((x) => x.term);
  for (const f of [...strings(o.flags), ...strings(obj?.flags)]) {
    const m = FLAG.exec(f);
    if (m && !out.includes(`${m[1]}<${m[2]}`)) out.push(`${m[1]}<${m[2]}`);
  }
  return out;
}

// ------------------------------------------------------------------ 9. overseas works the corpus dates by a Chinese dynasty
/** Where an overseas work was written: its country and, where known, its period — the label of `dynasty` (Chinese, with a
 * middle dot, as the corpus writes 三国·魏) and in each manuscript language. */
const NATIONS = /** @type {Record<string, { dynasty: string, country: string, labels: Labels }>} */ ({
  jp: { dynasty: "日本", country: "JP", labels: { en: "Japan", zh: "日本", "zh-Hant": "日本", ja: "日本", ko: "일본", fr: "Japon", de: "Japan", es: "Japón", ru: "Япония" } },
  jp_nara: { dynasty: "日本·奈良", country: "JP", labels: { en: "Japan, Nara period", zh: "日本·奈良", "zh-Hant": "日本·奈良", ja: "日本・奈良時代",
    ko: "일본·나라 시대", fr: "Japon, époque de Nara", de: "Japan, Nara-Zeit", es: "Japón, período Nara", ru: "Япония, период Нара" } },
  jp_heian: { dynasty: "日本·平安", country: "JP", labels: { en: "Japan, Heian period", zh: "日本·平安", "zh-Hant": "日本·平安", ja: "日本・平安時代",
    ko: "일본·헤이안 시대", fr: "Japon, époque de Heian", de: "Japan, Heian-Zeit", es: "Japón, período Heian", ru: "Япония, период Хэйан" } },
  jp_kamakura: { dynasty: "日本·镰仓", country: "JP", labels: { en: "Japan, Kamakura period", zh: "日本·镰仓", "zh-Hant": "日本·鎌倉", ja: "日本・鎌倉時代",
    ko: "일본·가마쿠라 시대", fr: "Japon, époque de Kamakura", de: "Japan, Kamakura-Zeit", es: "Japón, período Kamakura", ru: "Япония, период Камакура" } },
  jp_muromachi: { dynasty: "日本·室町", country: "JP", labels: { en: "Japan, Muromachi period", zh: "日本·室町", "zh-Hant": "日本·室町", ja: "日本・室町時代",
    ko: "일본·무로마치 시대", fr: "Japon, époque de Muromachi", de: "Japan, Muromachi-Zeit", es: "Japón, período Muromachi", ru: "Япония, период Муромати" } },
  jp_azuchi: { dynasty: "日本·安土桃山", country: "JP", labels: { en: "Japan, Azuchi–Momoyama period", zh: "日本·安土桃山", "zh-Hant": "日本·安土桃山",
    ja: "日本・安土桃山時代", ko: "일본·아즈치모모야마 시대", fr: "Japon, époque Azuchi-Momoyama", de: "Japan, Azuchi-Momoyama-Zeit",
    es: "Japón, período Azuchi-Momoyama", ru: "Япония, период Адзути-Момояма" } },
  jp_edo: { dynasty: "日本·江户", country: "JP", labels: { en: "Japan, Edo period", zh: "日本·江户", "zh-Hant": "日本·江戶", ja: "日本・江戸時代",
    ko: "일본·에도 시대", fr: "Japon, époque d'Edo", de: "Japan, Edo-Zeit", es: "Japón, período Edo", ru: "Япония, период Эдо" } },
  jp_meiji: { dynasty: "日本·明治", country: "JP", labels: { en: "Japan, Meiji period", zh: "日本·明治", "zh-Hant": "日本·明治", ja: "日本・明治時代",
    ko: "일본·메이지 시대", fr: "Japon, ère Meiji", de: "Japan, Meiji-Zeit", es: "Japón, era Meiji", ru: "Япония, период Мэйдзи" } },
  jp_taisho: { dynasty: "日本·大正", country: "JP", labels: { en: "Japan, Taishō period", zh: "日本·大正", "zh-Hant": "日本·大正", ja: "日本・大正時代",
    ko: "일본·다이쇼 시대", fr: "Japon, ère Taishō", de: "Japan, Taishō-Zeit", es: "Japón, era Taishō", ru: "Япония, период Тайсё" } },
  jp_showa: { dynasty: "日本·昭和", country: "JP", labels: { en: "Japan, Shōwa period", zh: "日本·昭和", "zh-Hant": "日本·昭和", ja: "日本・昭和時代",
    ko: "일본·쇼와 시대", fr: "Japon, ère Shōwa", de: "Japan, Shōwa-Zeit", es: "Japón, era Shōwa", ru: "Япония, период Сёва" } },
  kr: { dynasty: "朝鲜", country: "KR", labels: { en: "Korea", zh: "朝鲜", "zh-Hant": "朝鮮", ja: "朝鮮", ko: "한국", fr: "Corée", de: "Korea", es: "Corea", ru: "Корея" } },
  kr_goryeo: { dynasty: "朝鲜·高丽", country: "KR", labels: { en: "Korea, Goryeo dynasty", zh: "朝鲜·高丽", "zh-Hant": "朝鮮·高麗", ja: "朝鮮・高麗",
    ko: "고려", fr: "Corée, dynastie Goryeo", de: "Korea, Goryeo-Dynastie", es: "Corea, dinastía Goryeo", ru: "Корея, династия Корё" } },
  kr_joseon: { dynasty: "朝鲜·李朝", country: "KR", labels: { en: "Korea, Joseon dynasty", zh: "朝鲜·李朝", "zh-Hant": "朝鮮·李朝", ja: "朝鮮・李氏朝鮮",
    ko: "조선 왕조", fr: "Corée, dynastie Joseon", de: "Korea, Joseon-Dynastie", es: "Corea, dinastía Joseon", ru: "Корея, династия Чосон" } },
  vn: { dynasty: "越南", country: "VN", labels: { en: "Vietnam", zh: "越南", "zh-Hant": "越南", ja: "ベトナム", ko: "베트남", fr: "Viêt Nam", de: "Vietnam", es: "Vietnam", ru: "Вьетнам" } },
  vn_tran: { dynasty: "越南·陈朝", country: "VN", labels: { en: "Vietnam, Trần dynasty", zh: "越南·陈朝", "zh-Hant": "越南·陳朝", ja: "ベトナム・陳朝",
    ko: "베트남·쩐 왕조", fr: "Viêt Nam, dynastie Trần", de: "Vietnam, Trần-Dynastie", es: "Vietnam, dinastía Trần", ru: "Вьетнам, династия Чан" } },
  vn_le: { dynasty: "越南·后黎", country: "VN", labels: { en: "Vietnam, Later Lê dynasty", zh: "越南·后黎", "zh-Hant": "越南·後黎", ja: "ベトナム・後黎朝",
    ko: "베트남·후레 왕조", fr: "Viêt Nam, dynastie des Lê postérieurs", de: "Vietnam, Spätere Lê-Dynastie", es: "Vietnam, dinastía Lê posterior",
    ru: "Вьетнам, династия Поздняя Ле" } },
});
// a country's periods by the year they began, for a work whose year places it
const PERIODS = { JP: [[710, "jp_nara"], [794, "jp_heian"], [1185, "jp_kamakura"], [1336, "jp_muromachi"], [1573, "jp_azuchi"], [1603, "jp_edo"],
  [1868, "jp_meiji"], [1912, "jp_taisho"], [1926, "jp_showa"], [1989, ""]], KR: [[918, "kr_goryeo"], [1392, "kr_joseon"], [1911, ""]] };
/** The period of a country a year falls in, or "".  @param {string} country @param {number | null} year */
function periodOf(country, year) {
  const list = /** @type {Record<string, [number, string][]>} */ (/** @type {unknown} */ (PERIODS))[country];
  if (!list || year === null) return "";
  let key = "";
  for (const [from, k] of list) if (year >= from) key = k;
  return key;
}
// overseas works, by title (either script; matched folded): the period each was written in, where the catalogue knows it
const OVERSEAS_WORKS = new Map([
  ["医心方", "jp_heian"], ["本草和名", "jp_heian"], ["大同类聚方", "jp_heian"], ["医略抄", "jp_heian"], ["顿医抄", "jp_kamakura"], ["万安方", "jp_kamakura"],
  ["福田方", "jp_muromachi"], ["启迪集", "jp_azuchi"],
  ["素问识", "jp_edo"], ["灵枢识", "jp_edo"], ["伤寒论辑义", "jp_edo"], ["伤寒论述义", "jp_edo"], ["金匮玉函要略辑义", "jp_edo"], ["金匮玉函要略述义", "jp_edo"],
  ["杂病广要", "jp_edo"], ["中国医籍考", "jp_edo"], ["医籍考", "jp_edo"], ["药治通义", "jp_edo"], ["难经疏证", "jp_edo"], ["医賸", "jp_edo"], ["救急选方", "jp_edo"],
  ["观聚方要补", "jp_edo"], ["药征", "jp_edo"], ["类聚方", "jp_edo"], ["类聚方广义", "jp_edo"], ["方极", "jp_edo"], ["医断", "jp_edo"], ["气血水药征", "jp_edo"],
  ["伤寒论疏义", "jp_edo"], ["本草经考注", "jp_edo"], ["素问考注", "jp_edo"], ["伤寒论考注", "jp_edo"], ["藏志", "jp_edo"], ["一本堂行余医言", "jp_edo"],
  ["腹证奇览", "jp_edo"], ["腹证奇览翼", "jp_edo"], ["经籍访古志", "jp_edo"], ["伤寒论辨正", "jp_edo"], ["内科秘录", "jp_edo"], ["古方药议", "jp_edo"],
  ["伤寒论集成", "jp_edo"], ["医经解惑论", "jp_edo"], ["妇人寿草", "jp_edo"],
  ["药征续编", "jp"], ["难经古义", "jp"],
  ["先哲医话", "jp_meiji"], ["勿误药室方函口诀", "jp_meiji"], ["勿误药室方函", "jp_meiji"], ["医界之铁椎", "jp_meiji"],
  ["皇汉医学", "jp_showa"], ["中国医药论文集", "jp_showa"],
  ["东医宝鉴", "kr_joseon"], ["医方类聚", "kr_joseon"], ["乡药集成方", "kr_joseon"], ["东医寿世保元", "kr_joseon"], ["针灸经验方", "kr_joseon"],
  ["济众新编", "kr_joseon"], ["方药合编", "kr_joseon"], ["麻科会通", "kr_joseon"], ["医林撮要", "kr_joseon"], ["乡药救急方", "kr_goryeo"],
  ["海上医宗心领", "vn_le"], ["南药神效", "vn_tran"],
].map(([t, n]) => [titleKey(t), n]));
// Chinese works a copy credits to an overseas editor: 中寒论辩证广注 is 汪琥's (清), whichever copy names 丹波元胤
const NOT_OVERSEAS = new Set(["中寒论辩证广注"].map(titleKey));
/**
 * Overseas authors (matched folded, either script): names — full names, found within an author line; short — a given name
 * alone, only as the whole line (元简); family — a family name the line begins with (丹波, 多纪, 吉益).  nation: the period
 * they wrote in, or the country where it is unknown; life: their years, within which a work's own year places it.
 * @typedef {{ names?: string[], short?: string[], family?: string[], nation: string, life?: [number, number] }} Overseas
 */
const OVERSEAS_AUTHORS = /** @type {Overseas[]} */ ([
  { names: ["丹波康赖", "丹波康頼"], nation: "jp_heian", life: [912, 995] },
  { names: ["丹波雅忠"], nation: "jp_heian", life: [1021, 1088] },
  { names: ["丹波元简", "多纪元简", "多纪桂山"], short: ["元简"], nation: "jp_edo", life: [1755, 1810] },
  { names: ["丹波元胤", "多纪元胤"], short: ["元胤"], nation: "jp_edo", life: [1789, 1827] },
  { names: ["丹波元坚", "多纪元坚", "多纪茝庭"], short: ["元坚"], nation: "jp_edo", life: [1795, 1857] },
  { names: ["丹波元孝", "多纪元孝"], nation: "jp_edo", life: [1695, 1766] },
  { names: ["丹波元德", "多纪元德", "多纪元悳"], nation: "jp_edo", life: [1731, 1801] },
  { names: ["吉益东洞", "吉益为则"], nation: "jp_edo", life: [1702, 1773] },
  { names: ["吉益南涯", "吉益猷"], nation: "jp_edo", life: [1750, 1813] },
  { names: ["浅田宗伯", "浅田惟常", "浅田栗园"], nation: "jp_edo", life: [1815, 1894] },
  { names: ["汤本求真"], nation: "jp_showa", life: [1876, 1941] },
  { names: ["富士川游"], nation: "jp", life: [1865, 1940] },
  { names: ["香月牛山"], nation: "jp_edo", life: [1656, 1740] },
  { names: ["滕万卿"], nation: "jp" },
  { names: ["喜多村直宽"], nation: "jp_edo", life: [1804, 1876] },
  { names: ["森立之"], nation: "jp_edo", life: [1807, 1885] },
  { names: ["山田业广"], nation: "jp_edo", life: [1808, 1881] },
  { names: ["山田正珍"], nation: "jp_edo", life: [1749, 1787] },
  { names: ["中西深斋"], nation: "jp_edo", life: [1724, 1803] },
  { names: ["香川修庵", "香川修德"], nation: "jp_edo", life: [1683, 1755] },
  { names: ["后藤艮山"], nation: "jp_edo", life: [1659, 1733] },
  { names: ["名古屋玄医"], nation: "jp_edo", life: [1628, 1696] },
  { names: ["山胁东洋"], nation: "jp_edo", life: [1706, 1762] },
  { names: ["永富独啸庵"], nation: "jp_edo", life: [1732, 1766] },
  { names: ["尾台榕堂"], nation: "jp_edo", life: [1799, 1870] },
  { names: ["内藤希哲"], nation: "jp_edo", life: [1701, 1735] },
  { names: ["原南阳"], nation: "jp_edo", life: [1752, 1820] },
  { names: ["本间枣轩"], nation: "jp_edo", life: [1804, 1872] },
  { names: ["华冈青洲"], nation: "jp_edo", life: [1760, 1835] },
  { names: ["小岛宝素", "小岛尚质"], nation: "jp_edo", life: [1797, 1848] },
  { names: ["涩江抽斋"], nation: "jp_edo", life: [1805, 1858] },
  { names: ["冈本一抱"], nation: "jp_edo", life: [1654, 1716] },
  { names: ["目黑道琢"], nation: "jp_edo", life: [1739, 1798] },
  { names: ["片仓鹤陵"], nation: "jp_edo", life: [1751, 1822] },
  { names: ["和久田叔虎", "稻叶克文礼"], nation: "jp_edo" },
  { names: ["宇津木昆台"], nation: "jp_edo", life: [1779, 1848] },
  { names: ["有持桂里"], nation: "jp_edo", life: [1758, 1835] },
  { names: ["曲直濑道三", "曲直瀬道三"], nation: "jp_azuchi", life: [1507, 1594] },
  { names: ["曲直濑玄朔", "曲直瀬玄朔"], nation: "jp_edo", life: [1549, 1632] },
  { names: ["田代三喜"], nation: "jp_muromachi", life: [1465, 1544] },
  { names: ["梶原性全"], nation: "jp_kamakura", life: [1266, 1337] },
  { names: ["和田启十郎"], nation: "jp_meiji", life: [1872, 1916] },
  { names: ["大塚敬节"], nation: "jp_showa", life: [1900, 1980] },
  { names: ["矢数道明"], nation: "jp_showa", life: [1905, 2002] },
  { family: ["丹波", "多纪"], nation: "jp" }, // the family of court physicians, Heian to Edo: the period by the year
  { family: ["吉益"], nation: "jp_edo" },
  { names: ["许浚"], nation: "kr_joseon", life: [1539, 1615] },
  { names: ["金礼蒙", "柳诚源", "闵普和"], nation: "kr_joseon" },
  { names: ["李济马"], nation: "kr_joseon", life: [1837, 1900] },
  { names: ["俞孝通", "卢重礼", "许任", "康命吉", "黄度渊", "丁若镛"], nation: "kr_joseon" },
  { names: ["黎有晫", "黎有卓", "海上懒翁"], nation: "vn_le" },
  { names: ["慧靖"], nation: "vn_tran" },
]).map((a) => ({ ...a, names: a.names?.map(fold), short: a.short?.map(fold), family: a.family?.map(fold) }));
// a line that says so itself: [日] 丹波元简, （朝鲜）许浚 …
const MARKED = /^[[［〔（(【]\s*(日本|日|朝鲜|朝鮮|朝|韩|韓|高丽|高麗|越南|越)\s*[\]］〕）)】]/;
/** An author line as a name: a mark of country, of role (撰, 著, 辑 …) and spaces aside, folded.  @param {string} a */
const authorKey = (a) => fold(a.normalize("NFKC").replace(MARKED, "").replace(/(原著|撰集|编撰|编著|撰|著|辑|輯|编|編|纂|校注|校|注|订|訂|述|等)+$/u, ""));

/**
 * Where an overseas work was written, for a work the corpus labels with a Chinese dynasty (杂病广要, 伤寒论辑义 … by the
 * 丹波 / 多纪 family → 日本·江户; 医心方 → 日本·平安; 东医宝鉴, 医方类聚 → 朝鲜·李朝): by its title, else by an author
 * (an unambiguous name alone suffices), else by a mark of country in an author line or its dynasty.  The period is the
 * catalogue's for a known work; an author's, placed by the work's year where that falls within their life; else the
 * country alone ("日本").  null for a work not written overseas (中寒论辩证广注 is 汪琥's, whatever a copy says).
 * @param {{ title?: unknown, authors?: unknown, dynasty?: unknown, year?: unknown, publication_year?: unknown } | null | undefined} work
 * @returns {{ dynasty: string, country: string, key: string, labels: Labels, why: string } | null}
 */
export function nationalityOf(work) {
  if (!work || typeof work !== "object") return null;
  const key = titleKey(work.title);
  if (key && NOT_OVERSEAS.has(key)) return null;
  const year = yearOf(work);
  /** @param {string} nation @param {string} why */
  const as = (nation, why) => ({ ...NATIONS[nation], key: nation, labels: { ...NATIONS[nation].labels }, why });
  const known = key ? OVERSEAS_WORKS.get(key) : undefined;
  if (known) return as(known, `the work ${String(work.title).trim()}`);
  for (const line of namesOf(work.authors)) {
    const a = authorKey(line);
    if (!a) continue;
    const who = OVERSEAS_AUTHORS.find((x) => x.names?.some((n) => a.includes(n)) || x.short?.includes(a) || x.family?.some((f) => a.startsWith(f) && a.length > f.length));
    if (who) {
      const country = NATIONS[who.nation].country;
      const placed = year !== null && (who.life ? year >= who.life[0] && year <= who.life[1] + 5 : who.nation === "jp") ? periodOf(country, year) : "";
      return as(placed || who.nation, `the author ${line.trim()}`);
    }
    const mark = MARKED.exec(line.normalize("NFKC").trim());
    if (mark) {
      const country = /^(日|日本)$/.test(mark[1]) ? "JP" : /^(越|越南)$/.test(mark[1]) ? "VN" : "KR";
      return as(periodOf(country, year) || country.toLowerCase(), `the author ${line.trim()}`);
    }
  }
  const d = fold(work.dynasty);
  if (/日本|江户|平安|镰仓|室町|明治|大正|昭和/.test(d)) return as(periodOf("JP", year) || "jp", `the dynasty ${String(work.dynasty)}`);
  if (/朝鲜|高丽|李朝/.test(d)) return as(periodOf("KR", year) || "kr", `the dynasty ${String(work.dynasty)}`);
  if (/越南/.test(d)) return as("vn", `the dynasty ${String(work.dynasty)}`);
  return null;
}

// ------------------------------------------------------------------ 10. toxic drugs
// what each kind of toxicity is, in each manuscript language: only what is well established, and no dose
const HARM = /** @type {Record<string, Labels>} */ ({
  aristolochic: {
    en: "contains aristolochic acids, which cause kidney failure (aristolochic acid nephropathy) and urothelial cancer; the IARC classifies aristolochic acid and plants containing it as carcinogenic to humans (Group 1), and many countries ban or restrict their medicinal use.",
    zh: "含马兜铃酸，可致肾衰竭（马兜铃酸肾病）和尿路上皮癌；国际癌症研究机构（IARC）将马兜铃酸及含马兜铃酸的植物列为1类致癌物，许多国家禁止或限制其药用。",
    "zh-Hant": "含馬兜鈴酸，可致腎衰竭（馬兜鈴酸腎病）和尿路上皮癌；國際癌症研究機構（IARC）將馬兜鈴酸及含馬兜鈴酸的植物列為第1類致癌物，許多國家禁止或限制其藥用。",
    ja: "アリストロキア酸を含み、腎不全（アリストロキア酸腎症）および尿路上皮がんを引き起こす。国際がん研究機関（IARC）はアリストロキア酸およびこれを含む植物をグループ1（ヒトに対する発がん性がある）に分類しており、多くの国で薬用が禁止または制限されている。",
    ko: "아리스톨로크산을 함유하며 신부전(아리스톨로크산 신증)과 요로상피암을 일으킨다. 국제암연구소(IARC)는 아리스톨로크산과 이를 함유한 식물을 1군 발암물질로 분류하며, 많은 국가에서 약용을 금지하거나 제한한다.",
    fr: "contient des acides aristolochiques, qui provoquent une insuffisance rénale (néphropathie aux acides aristolochiques) et des cancers urothéliaux ; le CIRC classe l'acide aristolochique et les plantes qui en contiennent comme cancérogènes pour l'homme (groupe 1), et de nombreux pays en interdisent ou en restreignent l'usage médicinal.",
    de: "enthält Aristolochiasäuren, die Nierenversagen (Aristolochiasäure-Nephropathie) und Urothelkarzinome verursachen; die IARC stuft Aristolochiasäure und Pflanzen, die sie enthalten, als krebserregend für den Menschen ein (Gruppe 1), und viele Länder verbieten oder beschränken ihre arzneiliche Verwendung.",
    es: "contiene ácidos aristolóquicos, que causan insuficiencia renal (nefropatía por ácido aristolóquico) y cáncer urotelial; la IARC clasifica el ácido aristolóquico y las plantas que lo contienen como cancerígenos para los seres humanos (grupo 1), y muchos países prohíben o restringen su uso medicinal.",
    ru: "содержит аристолоховые кислоты, вызывающие почечную недостаточность (аристолоховую нефропатию) и уротелиальный рак; МАИР относит аристолоховую кислоту и содержащие её растения к канцерогенам для человека (группа 1), и во многих странах их медицинское применение запрещено или ограничено.",
  },
  aconite: {
    en: "contains aconitine-type alkaloids, which are cardiotoxic and neurotoxic; poisoning, usually from raw or insufficiently processed root, can cause fatal arrhythmias. Processing reduces the toxicity but does not remove it.",
    zh: "含乌头碱类生物碱，具有心脏毒性和神经毒性；中毒（多因生用或炮制不当）可致致命性心律失常。炮制可降低而不能消除其毒性。",
    "zh-Hant": "含烏頭鹼類生物鹼，具有心臟毒性和神經毒性；中毒（多因生用或炮製不當）可致致命性心律失常。炮製可降低而不能消除其毒性。",
    ja: "アコニチン類アルカロイドを含み、心毒性および神経毒性を有する。中毒（多くは生の、または修治が不十分な根による）は致死的な不整脈を起こしうる。修治は毒性を減らすが、なくすことはない。",
    ko: "아코니틴 계열 알칼로이드를 함유하여 심장독성과 신경독성이 있다. 중독(대개 생것이나 수치가 불충분한 뿌리로 인한)은 치명적인 부정맥을 일으킬 수 있다. 수치는 독성을 줄이지만 없애지는 못한다.",
    fr: "contient des alcaloïdes de type aconitine, cardiotoxiques et neurotoxiques ; l'intoxication, le plus souvent par une racine crue ou insuffisamment préparée, peut provoquer des arythmies mortelles. La préparation réduit la toxicité sans la supprimer.",
    de: "enthält Alkaloide vom Aconitin-Typ, die kardio- und neurotoxisch sind; eine Vergiftung, meist durch rohe oder unzureichend verarbeitete Wurzel, kann tödliche Herzrhythmusstörungen verursachen. Die Verarbeitung verringert die Toxizität, beseitigt sie aber nicht.",
    es: "contiene alcaloides de tipo aconitina, cardiotóxicos y neurotóxicos; la intoxicación, por lo general con raíz cruda o procesada de forma insuficiente, puede causar arritmias mortales. El procesamiento reduce la toxicidad, pero no la elimina.",
    ru: "содержит алкалоиды аконитинового типа, обладающие кардио- и нейротоксичностью; отравление, обычно сырым или недостаточно обработанным корнем, может вызвать смертельные аритмии. Обработка снижает токсичность, но не устраняет её.",
  },
  strychnine: {
    en: "contains strychnine and brucine; strychnine poisoning causes muscle spasms and convulsions and can be fatal.",
    zh: "含士的宁（番木鳖碱）和马钱子碱；士的宁中毒可致肌肉强直性痉挛、惊厥，甚至死亡。",
    "zh-Hant": "含士的寧（番木鱉鹼）和馬錢子鹼；士的寧中毒可致肌肉強直性痙攣、驚厥，甚至死亡。",
    ja: "ストリキニーネおよびブルシンを含む。ストリキニーネ中毒は筋の痙攣とけいれん発作を起こし、死に至ることがある。",
    ko: "스트리크닌과 브루신을 함유한다. 스트리크닌 중독은 근육 경련과 발작을 일으키며 치명적일 수 있다.",
    fr: "contient de la strychnine et de la brucine ; l'intoxication à la strychnine provoque des spasmes musculaires et des convulsions et peut être mortelle.",
    de: "enthält Strychnin und Brucin; eine Strychninvergiftung verursacht Muskelkrämpfe und Krampfanfälle und kann tödlich sein.",
    es: "contiene estricnina y brucina; la intoxicación por estricnina provoca espasmos musculares y convulsiones y puede ser mortal.",
    ru: "содержит стрихнин и бруцин; отравление стрихнином вызывает мышечные спазмы и судороги и может быть смертельным.",
  },
  mercury: {
    en: "contains mercury, which accumulates in the body and is toxic to the kidneys and the nervous system.",
    zh: "含汞，汞可在体内蓄积，具有肾毒性和神经毒性。",
    "zh-Hant": "含汞，汞可在體內蓄積，具有腎毒性和神經毒性。",
    ja: "水銀を含む。水銀は体内に蓄積し、腎臓と神経系に毒性を示す。",
    ko: "수은을 함유한다. 수은은 체내에 축적되며 신장과 신경계에 독성을 나타낸다.",
    fr: "contient du mercure, qui s'accumule dans l'organisme et est toxique pour les reins et le système nerveux.",
    de: "enthält Quecksilber, das sich im Körper anreichert und für Nieren und Nervensystem toxisch ist.",
    es: "contiene mercurio, que se acumula en el organismo y es tóxico para los riñones y el sistema nervioso.",
    ru: "содержит ртуть, которая накапливается в организме и токсична для почек и нервной системы.",
  },
  arsenic: {
    en: "contains arsenic; arsenic compounds are acutely toxic, and the IARC classifies arsenic and inorganic arsenic compounds as carcinogenic to humans (Group 1).",
    zh: "含砷；砷化合物具有急性毒性，国际癌症研究机构（IARC）将砷及无机砷化合物列为1类致癌物。",
    "zh-Hant": "含砷；砷化合物具有急性毒性，國際癌症研究機構（IARC）將砷及無機砷化合物列為第1類致癌物。",
    ja: "ヒ素を含む。ヒ素化合物は急性毒性を有し、国際がん研究機関（IARC）はヒ素および無機ヒ素化合物をグループ1（ヒトに対する発がん性がある）に分類している。",
    ko: "비소를 함유한다. 비소 화합물은 급성 독성이 있으며, 국제암연구소(IARC)는 비소와 무기 비소 화합물을 1군 발암물질로 분류한다.",
    fr: "contient de l'arsenic ; les composés de l'arsenic ont une toxicité aiguë, et le CIRC classe l'arsenic et ses composés inorganiques comme cancérogènes pour l'homme (groupe 1).",
    de: "enthält Arsen; Arsenverbindungen sind akut toxisch, und die IARC stuft Arsen und anorganische Arsenverbindungen als krebserregend für den Menschen ein (Gruppe 1).",
    es: "contiene arsénico; los compuestos de arsénico tienen toxicidad aguda, y la IARC clasifica el arsénico y sus compuestos inorgánicos como cancerígenos para los seres humanos (grupo 1).",
    ru: "содержит мышьяк; соединения мышьяка обладают острой токсичностью, и МАИР относит мышьяк и его неорганические соединения к канцерогенам для человека (группа 1).",
  },
  cantharidin: {
    en: "contains cantharidin, a blistering agent toxic to the kidneys and the gastrointestinal tract; its ingestion can be fatal.",
    zh: "含斑蝥素（一种发疱剂），对肾脏和胃肠道有毒性，口服中毒可致死亡。",
    "zh-Hant": "含斑蝥素（一種發皰劑），對腎臟和胃腸道有毒性，口服中毒可致死亡。",
    ja: "カンタリジン（発疱剤）を含み、腎臓と消化管に毒性を示す。経口摂取による中毒は死に至ることがある。",
    ko: "칸타리딘(발포제)을 함유하며 신장과 위장관에 독성을 나타낸다. 경구 섭취로 인한 중독은 치명적일 수 있다.",
    fr: "contient de la cantharidine, un agent vésicant toxique pour les reins et le tube digestif ; son ingestion peut être mortelle.",
    de: "enthält Cantharidin, eine blasenziehende Substanz, die für Nieren und Magen-Darm-Trakt toxisch ist; die Einnahme kann tödlich sein.",
    es: "contiene cantaridina, un agente vesicante tóxico para los riñones y el tubo digestivo; su ingestión puede ser mortal.",
    ru: "содержит кантаридин — нарывное вещество, токсичное для почек и желудочно-кишечного тракта; приём внутрь может быть смертельным.",
  },
  bufadienolide: {
    en: "contains bufadienolides, cardioactive steroids with a digoxin-like action; poisoning can cause fatal arrhythmias.",
    zh: "含蟾毒配基（蟾蜍二烯内酯类）等强心甾体，作用类似地高辛，中毒可致致命性心律失常。",
    "zh-Hant": "含蟾毒配基（蟾蜍二烯內酯類）等強心甾體，作用類似地高辛，中毒可致致命性心律失常。",
    ja: "ブファジエノリド（ジゴキシン様の作用をもつ強心ステロイド）を含み、中毒は致死的な不整脈を起こしうる。",
    ko: "부파디에놀라이드(디곡신과 유사한 작용을 하는 강심 스테로이드)를 함유하며, 중독은 치명적인 부정맥을 일으킬 수 있다.",
    fr: "contient des bufadiénolides, stéroïdes cardioactifs à l'action proche de celle de la digoxine ; l'intoxication peut provoquer des arythmies mortelles.",
    de: "enthält Bufadienolide, herzwirksame Steroide mit digoxinähnlicher Wirkung; eine Vergiftung kann tödliche Herzrhythmusstörungen verursachen.",
    es: "contiene bufadienólidos, esteroides cardioactivos de acción similar a la digoxina; la intoxicación puede causar arritmias mortales.",
    ru: "содержит буфадиенолиды — кардиоактивные стероиды с дигоксиноподобным действием; отравление может вызвать смертельные аритмии.",
  },
  tripterygium: {
    en: "contains triptolide and related compounds; its adverse effects include liver and kidney injury and reproductive and haematological toxicity.",
    zh: "含雷公藤甲素（雷公藤内酯醇）等成分，不良反应包括肝、肾损伤以及生殖毒性和血液毒性。",
    "zh-Hant": "含雷公藤甲素（雷公藤內酯醇）等成分，不良反應包括肝、腎損傷以及生殖毒性和血液毒性。",
    ja: "トリプトリドなどを含み、副作用として肝障害・腎障害、生殖毒性および血液毒性がある。",
    ko: "트립톨라이드 등을 함유하며, 이상반응으로 간·신장 손상과 생식독성 및 혈액독성이 있다.",
    fr: "contient du triptolide et des composés apparentés ; ses effets indésirables comprennent des atteintes hépatiques et rénales ainsi qu'une toxicité reproductive et hématologique.",
    de: "enthält Triptolid und verwandte Verbindungen; zu den Nebenwirkungen gehören Leber- und Nierenschäden sowie Reproduktions- und Hämatotoxizität.",
    es: "contiene triptólido y compuestos relacionados; sus efectos adversos incluyen daño hepático y renal y toxicidad reproductiva y hematológica.",
    ru: "содержит триптолид и родственные соединения; к его нежелательным эффектам относятся поражение печени и почек, репродуктивная и гематологическая токсичность.",
  },
  tropane: {
    en: "contains tropane alkaloids (scopolamine, hyoscyamine), which cause anticholinergic poisoning.",
    zh: "含东莨菪碱、莨菪碱等托烷类生物碱，可致抗胆碱能中毒。",
    "zh-Hant": "含東莨菪鹼、莨菪鹼等托烷類生物鹼，可致抗膽鹼能中毒。",
    ja: "スコポラミン、ヒヨスチアミンなどのトロパンアルカロイドを含み、抗コリン性の中毒を起こす。",
    ko: "스코폴라민, 히오시아민 등 트로판 알칼로이드를 함유하여 항콜린성 중독을 일으킨다.",
    fr: "contient des alcaloïdes tropaniques (scopolamine, hyoscyamine), responsables d'intoxications anticholinergiques.",
    de: "enthält Tropanalkaloide (Scopolamin, Hyoscyamin), die anticholinerge Vergiftungen verursachen.",
    es: "contiene alcaloides tropánicos (escopolamina, hiosciamina), que causan intoxicación anticolinérgica.",
    ru: "содержит тропановые алкалоиды (скополамин, гиосциамин), вызывающие антихолинергическое отравление.",
  },
  croton: {
    en: "its seed oil (croton oil) is a strong irritant and a drastic purgative, and the seeds are toxic.",
    zh: "种子所含巴豆油为强烈的刺激性泻下剂，种子有毒。",
    "zh-Hant": "種子所含巴豆油為強烈的刺激性瀉下劑，種子有毒。",
    ja: "種子の油（巴豆油）は強い刺激性をもつ峻下剤であり、種子は有毒である。",
    ko: "씨앗 기름(파두유)은 자극성이 강한 준하제이며, 씨앗은 독성이 있다.",
    fr: "l'huile de ses graines (huile de croton) est un irritant puissant et un purgatif drastique, et les graines sont toxiques.",
    de: "das Samenöl (Krotonöl) ist ein starkes Reizmittel und ein drastisches Abführmittel, und die Samen sind giftig.",
    es: "el aceite de sus semillas (aceite de crotón) es un irritante potente y un purgante drástico, y las semillas son tóxicas.",
    ru: "масло семян (кротоновое масло) — сильное раздражающее вещество и драстическое слабительное; семена ядовиты.",
  },
  veratrum: {
    en: "contains steroidal (veratrum) alkaloids, which cause vomiting, bradycardia and hypotension; poisoning can be fatal.",
    zh: "含藜芦碱等甾体类生物碱，可致呕吐、心动过缓和低血压，中毒可致死亡。",
    "zh-Hant": "含藜蘆鹼等甾體類生物鹼，可致嘔吐、心動過緩和低血壓，中毒可致死亡。",
    ja: "ベラトルムアルカロイド（ステロイドアルカロイド）を含み、嘔吐、徐脈および低血圧を起こす。中毒は死に至ることがある。",
    ko: "베라트룸 알칼로이드(스테로이드 알칼로이드)를 함유하여 구토, 서맥, 저혈압을 일으키며, 중독은 치명적일 수 있다.",
    fr: "contient des alcaloïdes stéroïdiens (alcaloïdes du vératre), qui provoquent vomissements, bradycardie et hypotension ; l'intoxication peut être mortelle.",
    de: "enthält steroidale Alkaloide (Veratrum-Alkaloide), die Erbrechen, Bradykardie und Hypotonie verursachen; eine Vergiftung kann tödlich sein.",
    es: "contiene alcaloides esteroideos (alcaloides de Veratrum), que causan vómitos, bradicardia e hipotensión; la intoxicación puede ser mortal.",
    ru: "содержит стероидные алкалоиды чемерицы, вызывающие рвоту, брадикардию и гипотензию; отравление может быть смертельным.",
  },
  grayanotoxin: {
    en: "contains grayanotoxins, which cause bradycardia, hypotension and neurological symptoms.",
    zh: "含木藜芦毒素类成分，可致心动过缓、低血压及神经系统症状。",
    "zh-Hant": "含木藜蘆毒素類成分，可致心動過緩、低血壓及神經系統症狀。",
    ja: "グラヤノトキシンを含み、徐脈、低血圧および神経症状を起こす。",
    ko: "그레이아노톡신을 함유하여 서맥, 저혈압 및 신경학적 증상을 일으킨다.",
    fr: "contient des grayanotoxines, qui provoquent bradycardie, hypotension et troubles neurologiques.",
    de: "enthält Grayanotoxine, die Bradykardie, Hypotonie und neurologische Symptome verursachen.",
    es: "contiene grayanotoxinas, que causan bradicardia, hipotensión y síntomas neurológicos.",
    ru: "содержит грейанотоксины, вызывающие брадикардию, гипотензию и неврологические симптомы.",
  },
  hepatotoxic: {
    en: "can cause liver injury (hepatotoxicity); severe and fatal cases have been reported.",
    zh: "可致肝损伤（肝毒性），已有重症及死亡病例报告。",
    "zh-Hant": "可致肝損傷（肝毒性），已有重症及死亡病例報告。",
    ja: "肝障害（肝毒性）を起こすことがあり、重症例や死亡例が報告されている。",
    ko: "간 손상(간독성)을 일으킬 수 있으며, 중증 및 사망 사례가 보고되었다.",
    fr: "peut provoquer des atteintes hépatiques (hépatotoxicité) ; des cas graves et mortels ont été rapportés.",
    de: "kann Leberschäden verursachen (Hepatotoxizität); schwere und tödliche Fälle sind beschrieben.",
    es: "puede causar daño hepático (hepatotoxicidad); se han descrito casos graves y mortales.",
    ru: "может вызывать поражение печени (гепатотоксичность); описаны тяжёлые и смертельные случаи.",
  },
});
// 青木香 is the root of an Aristolochia in modern usage; in older texts it is often 木香
const OLDER_QINGMUXIANG = /** @type {Labels} */ ({
  en: "In older texts the name often denotes muxiang (木香), which contains no aristolochic acids.",
  zh: "古籍中的“青木香”多指木香，不含马兜铃酸。",
  "zh-Hant": "古籍中的「青木香」多指木香，不含馬兜鈴酸。",
  ja: "古典籍の「青木香」は多くの場合木香を指し、アリストロキア酸を含まない。",
  ko: "고전 문헌의 청목향(青木香)은 흔히 목향(木香)을 가리키며, 이는 아리스톨로크산을 함유하지 않는다.",
  fr: "Dans les textes anciens, ce nom désigne souvent muxiang (木香), qui ne contient pas d'acides aristolochiques.",
  de: "In älteren Texten bezeichnet der Name oft muxiang (木香), das keine Aristolochiasäuren enthält.",
  es: "En los textos antiguos, el nombre designa a menudo muxiang (木香), que no contiene ácidos aristolóquicos.",
  ru: "В старых текстах это название часто обозначает мусян (木香), не содержащий аристолоховых кислот.",
});
/** A mineral's name in each language (a plant's or an animal's is its Latin name, the same in all). */
const MINERAL = /** @type {Record<string, Labels>} */ ({
  cinnabar: { en: "cinnabar, mercuric sulfide", fr: "cinabre, sulfure de mercure", de: "Zinnober, Quecksilbersulfid", es: "cinabrio, sulfuro de mercurio", ru: "киноварь, сульфид ртути" },
  calomel: { en: "calomel, mercurous chloride", fr: "calomel, chlorure mercureux", de: "Kalomel, Quecksilber(I)-chlorid", es: "calomelano, cloruro mercurioso", ru: "каломель, хлорид ртути(I)" },
  mercury: { en: "mercury", fr: "mercure", de: "Quecksilber", es: "mercurio", ru: "ртуть" },
  realgar: { en: "realgar, arsenic sulfide", fr: "réalgar, sulfure d'arsenic", de: "Realgar, Arsensulfid", es: "rejalgar, sulfuro de arsénico", ru: "реальгар, сульфид мышьяка" },
  orpiment: { en: "orpiment, arsenic trisulfide", fr: "orpiment, trisulfure d'arsenic", de: "Auripigment, Arsentrisulfid", es: "oropimente, trisulfuro de arsénico", ru: "аурипигмент, трисульфид мышьяка" },
  arsenolite: { en: "arsenic trioxide", fr: "trioxyde d'arsenic", de: "Arsentrioxid", es: "trióxido de arsénico", ru: "триоксид мышьяка" },
});

/**
 * The toxic drugs a manuscript must not name without a note: aristolochic-acid herbs, aconite, nux vomica, mercury and
 * arsenic minerals, cantharides, toad venom, Tripterygium and a few more.  zh, hant, ja, ko: the name as each script
 * writes it; pinyin and what (a Latin name, or a mineral's key) for the other languages; forms: what a text writes
 * (matched folded, longest first, so 朱砂莲 is never 朱砂); not: the longer words a form stands inside without naming it.
 * @type {readonly { key: string, zh: string, hant: string, ja: string, ko: string, pinyin: string, what: string, harm: string,
 *   forms: string[], not?: string[] }[]}
 */
export const TOXIC = Object.freeze([
  { key: "madouling", zh: "马兜铃", hant: "馬兜鈴", ja: "馬兜鈴", ko: "마두령(馬兜鈴)", pinyin: "Madouling", what: "Aristolochia contorta, A. debilis", harm: "aristolochic", forms: ["马兜铃"] },
  { key: "qingmuxiang", zh: "青木香", hant: "青木香", ja: "青木香", ko: "청목향(青木香)", pinyin: "Qingmuxiang", what: "Aristolochia debilis", harm: "aristolochic", forms: ["青木香"] },
  { key: "guanmutong", zh: "关木通", hant: "關木通", ja: "関木通", ko: "관목통(關木通)", pinyin: "Guanmutong", what: "Aristolochia manshuriensis", harm: "aristolochic", forms: ["关木通"] },
  { key: "guangfangji", zh: "广防己", hant: "廣防己", ja: "広防己", ko: "광방기(廣防己)", pinyin: "Guangfangji", what: "Aristolochia fangchi", harm: "aristolochic", forms: ["广防己"] },
  { key: "tianxianteng", zh: "天仙藤", hant: "天仙藤", ja: "天仙藤", ko: "천선등(天仙藤)", pinyin: "Tianxianteng", what: "Aristolochia debilis, A. contorta", harm: "aristolochic", forms: ["天仙藤"] },
  { key: "xungufeng", zh: "寻骨风", hant: "尋骨風", ja: "尋骨風", ko: "심골풍(尋骨風)", pinyin: "Xungufeng", what: "Aristolochia mollissima", harm: "aristolochic", forms: ["寻骨风"] },
  { key: "zhushalian", zh: "朱砂莲", hant: "朱砂蓮", ja: "朱砂蓮", ko: "주사련(朱砂蓮)", pinyin: "Zhushalian", what: "Aristolochia tuberosa", harm: "aristolochic", forms: ["朱砂莲"] },
  { key: "fuzi", zh: "附子", hant: "附子", ja: "附子", ko: "부자(附子)", pinyin: "Fuzi", what: "Aconitum carmichaelii", harm: "aconite", forms: ["附子"], not: ["香附子", "白附子"] },
  { key: "chuanwu", zh: "川乌", hant: "川烏", ja: "川烏", ko: "천오(川烏)", pinyin: "Chuanwu", what: "Aconitum carmichaelii", harm: "aconite", forms: ["川乌", "川乌头"] },
  { key: "caowu", zh: "草乌", hant: "草烏", ja: "草烏", ko: "초오(草烏)", pinyin: "Caowu", what: "Aconitum kusnezoffii", harm: "aconite", forms: ["草乌", "草乌头"] },
  { key: "wutou", zh: "乌头", hant: "烏頭", ja: "烏頭", ko: "오두(烏頭)", pinyin: "Wutou", what: "Aconitum", harm: "aconite", forms: ["乌头"] },
  { key: "tianxiong", zh: "天雄", hant: "天雄", ja: "天雄", ko: "천웅(天雄)", pinyin: "Tianxiong", what: "Aconitum carmichaelii", harm: "aconite", forms: ["天雄"], not: ["天雄军"] },
  { key: "maqianzi", zh: "马钱子", hant: "馬錢子", ja: "馬銭子", ko: "마전자(馬錢子)", pinyin: "Maqianzi", what: "Strychnos nux-vomica", harm: "strychnine", forms: ["马钱子", "番木鳖"] },
  { key: "zhusha", zh: "朱砂", hant: "朱砂", ja: "朱砂", ko: "주사(朱砂)", pinyin: "Zhusha", what: "cinnabar", harm: "mercury", forms: ["朱砂", "辰砂", "丹砂"], not: ["朱砂根"] },
  { key: "qingfen", zh: "轻粉", hant: "輕粉", ja: "軽粉", ko: "경분(輕粉)", pinyin: "Qingfen", what: "calomel", harm: "mercury", forms: ["轻粉", "汞粉", "水银粉"] },
  { key: "shuiyin", zh: "水银", hant: "水銀", ja: "水銀", ko: "수은(水銀)", pinyin: "Shuiyin", what: "mercury", harm: "mercury", forms: ["水银"] },
  { key: "xionghuang", zh: "雄黄", hant: "雄黃", ja: "雄黄", ko: "웅황(雄黃)", pinyin: "Xionghuang", what: "realgar", harm: "arsenic", forms: ["雄黄"] },
  { key: "cihuang", zh: "雌黄", hant: "雌黃", ja: "雌黄", ko: "자황(雌黃)", pinyin: "Cihuang", what: "orpiment", harm: "arsenic", forms: ["雌黄"], not: ["信口雌黄"] },
  { key: "pishi", zh: "砒石", hant: "砒石", ja: "砒石", ko: "비석(砒石)", pinyin: "Pishi", what: "arsenolite", harm: "arsenic", forms: ["砒石", "砒霜", "信石", "红砒", "白砒"] },
  { key: "banmao", zh: "斑蝥", hant: "斑蝥", ja: "斑蝥", ko: "반묘(斑蝥)", pinyin: "Banmao", what: "Mylabris", harm: "cantharidin", forms: ["斑蝥", "斑猫"] },
  { key: "chansu", zh: "蟾酥", hant: "蟾酥", ja: "蟾酥", ko: "섬수(蟾酥)", pinyin: "Chansu", what: "Bufo gargarizans", harm: "bufadienolide", forms: ["蟾酥"] },
  { key: "leigongteng", zh: "雷公藤", hant: "雷公藤", ja: "雷公藤", ko: "뇌공등(雷公藤)", pinyin: "Leigongteng", what: "Tripterygium wilfordii", harm: "tripterygium", forms: ["雷公藤"] },
  { key: "yangjinhua", zh: "洋金花", hant: "洋金花", ja: "洋金花", ko: "양금화(洋金花)", pinyin: "Yangjinhua", what: "Datura metel", harm: "tropane", forms: ["洋金花", "曼陀罗花", "曼陀罗"], not: ["曼陀罗华"] },
  { key: "badou", zh: "巴豆", hant: "巴豆", ja: "巴豆", ko: "파두(巴豆)", pinyin: "Badou", what: "Croton tiglium", harm: "croton", forms: ["巴豆"] },
  { key: "lilu", zh: "藜芦", hant: "藜蘆", ja: "藜蘆", ko: "여로(藜蘆)", pinyin: "Lilu", what: "Veratrum nigrum", harm: "veratrum", forms: ["藜芦"] },
  { key: "naoyanghua", zh: "闹羊花", hant: "鬧羊花", ja: "鬧羊花", ko: "요양화(鬧羊花)", pinyin: "Naoyanghua", what: "Rhododendron molle", harm: "grayanotoxin", forms: ["闹羊花", "羊踯躅"] },
  { key: "huangyaozi", zh: "黄药子", hant: "黃藥子", ja: "黄薬子", ko: "황약자(黃藥子)", pinyin: "Huangyaozi", what: "Dioscorea bulbifera", harm: "hepatotoxic", forms: ["黄药子", "黄薬子"] },
]);
// every form, folded, longest first; and the words each stands inside without naming it
const TOXIC_FORMS = TOXIC.flatMap((t) => [...t.forms, t.zh, t.hant, t.ja].map((f) => ({ form: foldChars(f), key: t.key })))
  .filter((x, i, all) => all.findIndex((y) => y.form === x.form) === i)
  .sort((a, b) => b.form.length - a.form.length);
const TOXIC_RE = new RegExp(TOXIC_FORMS.map((x) => escape(x.form)).join("|"), "gu");
const TOXIC_KEY = new Map(TOXIC_FORMS.map((x) => [x.form, x.key]));
const TOXIC_NOT = new Map(TOXIC.map((t) => [t.key, (t.not ?? []).map(foldChars)]));

/** The toxic drugs a text names (their TOXIC keys, in the order it first names them), in either script: 附子 but not 香附子,
 * 朱砂莲 as itself and never as 朱砂.  @param {unknown} text @returns {string[]} */
export function toxicIn(text) {
  const t = foldChars(text);
  /** @type {string[]} */
  const out = [];
  for (const m of t.matchAll(TOXIC_RE)) {
    const key = /** @type {string} */ (TOXIC_KEY.get(m[0]));
    if (out.includes(key)) continue;
    const at = /** @type {number} */ (m.index);
    const inside = (TOXIC_NOT.get(key) ?? []).some((w) => {
      for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) if (i <= at && at + m[0].length <= i + w.length) return true;
      return false;
    });
    if (!inside) out.push(key);
  }
  return out;
}

/** A short, factual safety note on a toxic drug (a TOXIC key) in a manuscript language — what it contains and what that
 * does, as is well established; never a dose.  "" for a key not in TOXIC.  @param {string} key @param {string} [lang] */
export function safetyNote(key, lang = "en") {
  const t = TOXIC.find((x) => x.key === key);
  if (!t) return "";
  const l = LANGS.includes(lang) ? lang : "en";
  const harm = inLang(HARM[t.harm], l);
  const extra = t.key === "qingmuxiang" ? inLang(OLDER_QINGMUXIANG, l) : "";
  const what = MINERAL[t.what] ? inLang(MINERAL[t.what], l) : t.what;
  const name = l === "zh" ? t.zh : l === "zh-Hant" ? t.hant : l === "ja" ? t.ja : l === "ko" ? t.ko : l === "ru" ? `${t.zh} (${what})` : `${t.pinyin} (${t.zh}, ${what})`;
  const sep = l === "zh" || l === "zh-Hant" || l === "ja" ? "：" : ": ";
  const join = l === "zh" || l === "zh-Hant" || l === "ja" ? "" : " ";
  return `${name}${sep}${harm}${extra ? join + extra : ""}`;
}

// ------------------------------------------------------------------ 11. one condition, written one way
/** @typedef {{ re: RegExp, to: string | ((match: string, ...groups: string[]) => string), zh: boolean }} TermRule */
// the variant writings of a condition's name, made one in a manuscript's own prose (a quotation keeps its words): word by
// word, never a character everywhere — 萎黄, 萎缩, 枯萎 and 謦欬 stay.  zh: in a Simplified manuscript only (痺, 鞕 are the
// standard forms elsewhere — 痺 in Japanese and in Taiwan)
/** @type {TermRule[]} */
const TERM_RULES = [
  ...WEI.map(([re, to]) => ({ re, to, zh: false })),
  { re: /(謦)?欬/g, to: (m, p) => (p ? m : "咳"), zh: false },
  { re: /(黄|黃)(瘅|癉)/g, to: "$1疸", zh: false },
  { re: /痟(渴|中|瘅|癉)/g, to: "消$1", zh: false },
  { re: /噎(鬲|隔)/g, to: "噎膈", zh: false },
  { re: /痺/g, to: "痹", zh: true },
  { re: /鞕/g, to: "硬", zh: true },
  { re: /衇/g, to: "脉", zh: true },
  { re: /癎/g, to: "痫", zh: true },
  { re: /瘖/g, to: "喑", zh: true },
];
/** @param {string} s @param {boolean} zh */
function unify(s, zh) {
  let out = s;
  for (const r of TERM_RULES) if (zh || !r.zh) out = out.replace(r.re, /** @type {any} */ (r.to));
  return out;
}
/** Chinese punctuation where a Chinese text has the ASCII marks.  @param {string} s */
const punctuate = (s) => s
  .replace(/(\p{Script=Han})\s*,\s*/gu, "$1，").replace(/(\p{Script=Han})\s*;\s*/gu, "$1；").replace(/(\p{Script=Han})\s*:\s*/gu, "$1：")
  .replace(/(\p{Script=Han})\s*\?/gu, "$1？").replace(/(\p{Script=Han})\s*!/gu, "$1！").replace(/\(([^()]*\p{Script=Han}[^()]*)\)/gu, "（$1）");
/** @type {Record<string, string>} */
const QUOTES = { "“": "”", "「": "」", "『": "』", "‘": "’", "\"": "\"" };
/** The quotation marks of a Simplified text: “ ” outside, ‘ ’ within.  @param {string} s */
function quoteMarks(s) {
  let out = "";
  /** @type {string[]} */
  const stack = [];
  for (const ch of s) {
    if (stack.length && ch === stack[stack.length - 1]) { stack.pop(); out += stack.length ? "’" : "”"; } else if (ch in QUOTES && (ch !== "‘" || stack.length)) { out += stack.length ? "‘" : "“"; stack.push(QUOTES[ch]); } else out += ch;
  }
  return out;
}
const ANCHOR = /\[[^[\]\n]*\bev_\d+[^[\]\n]*\]/y;
/** A text in its parts: prose, quotations (from an opening mark to its closing one, or a blank line) and citation anchors
 * ([ev_000017], [ev_000017; ev_000018]), which pass untouched.  @param {string} text */
function partsOf(text) {
  /** @type {{ kind: "prose" | "quote" | "anchor", text: string }[]} */
  const out = [];
  let buf = "";
  /** @type {string[]} */
  const stack = [];
  const flush = (/** @type {"prose" | "quote"} */ kind) => { if (buf) out.push({ kind, text: buf }); buf = ""; };
  for (let i = 0; i < text.length;) {
    ANCHOR.lastIndex = i;
    const m = ANCHOR.exec(text);
    if (m) { flush(stack.length ? "quote" : "prose"); out.push({ kind: "anchor", text: m[0] }); i += m[0].length; continue; }
    const ch = String.fromCodePoint(/** @type {number} */ (text.codePointAt(i)));
    i += ch.length;
    if (stack.length && ch === stack[stack.length - 1]) {
      buf += ch;
      stack.pop();
      if (!stack.length) flush("quote");
    } else if (ch in QUOTES && (ch !== "‘" || stack.length)) {
      if (!stack.length) flush("prose");
      stack.push(QUOTES[ch]);
      buf += ch;
    } else if (ch === "\n" && text[i] === "\n" && stack.length) {
      flush("quote"); // a quotation never runs on past its paragraph
      stack.length = 0;
      buf += ch;
    } else buf += ch;
  }
  flush(stack.length ? "quote" : "prose");
  return out;
}

/**
 * A manuscript's text made consistent, deterministically.  zh: its prose in Simplified characters with one name for each
 * condition (肺萎 → 肺痿, 欬嗽 → 咳嗽, 黄瘅 → 黄疸, 胸痺 → 胸痹 … — word by word: 萎黄 stays), its quotations in Simplified
 * characters too but in their own words, with modern marks (“ ” and ‘ ’ for 「」『』, Chinese punctuation for ASCII);
 * any other language: only the names of conditions written in Chinese characters in its prose made one, the script kept.
 * Citation anchors pass untouched.
 * @param {unknown} text @param {string} [lang] @returns {string}
 */
export function harmonize(text, lang = "en") {
  const s = String(text ?? "");
  if (!s) return s;
  const zh = lang === "zh";
  return partsOf(s).map((p) => {
    if (p.kind === "anchor") return p.text;
    if (p.kind === "quote") return zh ? punctuate(quoteMarks(toSimplified(p.text))) : p.text;
    return zh ? punctuate(unify(toSimplified(p.text), true)) : unify(p.text, false);
  }).join("");
}
