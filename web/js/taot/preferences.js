// @ts-check
// 小道 · how a preference is learned without retraining anything: by counting what the person keeps asking for
// (docs/adr/0041-taot-personal-memory.md).  Pure; the page observes (engine.js), consolidation re-reads (dreaming.js).
//
// A preference is one of a few named choices (PREFERENCES), each with its values.  What the person says outright — a
// 记住…, a 以后…, a setting — is an explicit record and stands as said: no count, no decay, never overruled by one
// (memory.js: PRECEDENCE).  What they show — a request for a shorter answer, for a table — is an observation: one per
// choice per message, its weight w, and every observation's weight fades by half each HALF_LIFE days, so that the count
// is of the present, not of the first week (ρ = 2^(−Δt/H) on the weights before the new one is added):
//
//   c_v(t) = ρ · c_v(t−1) + w · [v observed]
//
// The weights are read as a Dirichlet over the values seen so far and one more for the rest of them (a choice of K
// values has K − |seen| it has never seen, which no prior should split the probability over): with K' = min(K, |seen| + 1)
// and a prior of 1 each, p_v = (1 + c_v) / (K' + Σc).  For a choice of two values this is the Beta of the blueprint:
// p = (1 + α') / (2 + α' + β'), where α' and β' are the counts above its Beta(1, 1).  An observed preference becomes
// active — offered to the model — only when it is the person's habit rather than one request: p ≥ PROMOTE, a margin
// over the next, at least MIN_WEIGHT of evidence, from at least MIN_CONVERSATIONS conversations (three requests in one
// conversation are one occasion, not three).  It falls back to a candidate when the habit fades below DEMOTE.

/** @typedef {import("./memory.js").Evidence} Evidence */
/** @typedef {{ key: string, value: string, weight: number, cue: string }} Observation */
/** @typedef {{ label: string, values: string[], names: Record<string, string> }} Choice */

export const HALF_LIFE = 60;        // days
export const PROMOTE = 0.75;        // p of the leading value, to become active
export const MARGIN = 0.25;         // over the next value
export const DEMOTE = 0.6;          // below this an active observed preference is a candidate again
export const MIN_WEIGHT = 2.5;      // of evidence (decayed), to become active
export const MIN_CONVERSATIONS = 2;

/** The choices 小道 learns, by name: what each is called, its values and theirs (in the page's own language: the
 * instructions are written in it, and the settings show it). */
export const PREFERENCES = Object.freeze(/** @type {Record<string, Choice>} */ ({
  "answer.length": { label: "回答篇幅", values: ["brief", "detailed"], names: { brief: "简短，先给结论", detailed: "详细，展开论述" } },
  "answer.format": { label: "回答形式", values: ["prose", "bullets", "table"], names: { prose: "成段叙述", bullets: "分点列出", table: "尽量用表格" } },
  "answer.language": { label: "回答语言", values: ["zh", "zh-Hant", "en", "ja", "ko", "fr", "de", "es", "ru", "ms", "vi"],
    names: { zh: "简体中文", "zh-Hant": "繁体中文", en: "英文", ja: "日文", ko: "韩文", fr: "法文", de: "德文", es: "西班牙文", ru: "俄文", ms: "马来文", vi: "越南文" } },
  "answer.vernacular": { label: "引用古文时", values: ["yes", "no"], names: { yes: "附白话译文", no: "不必附译文" } },
  "collab.initiative": { label: "协作方式", values: ["ask", "act"], names: { ask: "先问清楚再做", act: "直接去做，不必先问" } },
}));

/** A preference's words as a record keeps them: "回答篇幅：简短，先给结论".  @param {string} key @param {string} value */
export function describe(key, value) {
  const c = PREFERENCES[key];
  return c ? `${c.label}：${c.names[value] || value}` : `${key}: ${value}`;
}

const DAY = 86_400_000;

/** Evidence as of `now`: every weight faded by ρ = 2^(−Δt/H).  @param {Evidence} e @param {number} now @returns {Evidence} */
export function decayed(e, now, halfLife = HALF_LIFE) {
  const dt = Math.max(0, now - e.at) / DAY;
  const rho = 2 ** (-dt / halfLife);
  /** @type {Record<string, number>} */
  const c = {};
  for (const [v, w] of Object.entries(e.c)) {
    const x = w * rho;
    if (x >= 1e-3) c[v] = x;
  }
  return { c, at: Math.max(e.at, now), n: e.n, convs: [...e.convs] };
}

/** One observation more: the evidence faded to `now`, `value` weighed `weight`, the conversation it came from named (at
 * most LIMITS.convs of them, the latest kept).  A conversation is hashed: the evidence names no conversation in clear.
 * @param {Evidence | undefined} e @param {string} value @param {{ now: number, conv: string, weight?: number }} o @returns {Evidence} */
export function observe(e, value, { now, conv, weight = 1 }) {
  const base = e ? decayed(e, now) : { c: {}, at: now, n: 0, convs: [] };
  base.c[value] = (base.c[value] || 0) + weight;
  base.n += 1;
  const h = hash(conv);
  base.convs = [...base.convs.filter((x) => x !== h), h].slice(-8);
  return base;
}

/** What the evidence says as of `now`: the leading value and its probability, the margin over the next, the weight of
 * evidence, how many conversations it came from.  @param {Evidence} e @param {string} key @param {number} now */
export function posterior(e, key, now) {
  const d = decayed(e, now);
  const values = PREFERENCES[key]?.values || Object.keys(d.c);
  const seen = Object.entries(d.c).filter(([v, w]) => values.includes(v) && w > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const total = seen.reduce((a, [, w]) => a + w, 0);
  const k = Math.max(2, Math.min(values.length, seen.length + 1));
  const p = (/** @type {number} */ w) => (1 + w) / (k + total);
  const [top, w1] = seen[0] || ["", 0];
  const w2 = seen[1] ? seen[1][1] : 0;
  return { value: top, p: top ? p(w1) : 1 / k, margin: top ? p(w1) - p(w2) : 0, weight: total, conversations: d.convs.length };
}

/** Is an observed preference the person's habit as of `now` (see the module's comment)?  `active`: whether it is active
 * now — it then stays so above DEMOTE, rather than flickering at PROMOTE.
 * @param {Evidence} e @param {string} key @param {number} now @param {boolean} [active] */
export function habit(e, key, now, active = false) {
  const post = posterior(e, key, now);
  const enough = post.weight >= MIN_WEIGHT && post.conversations >= MIN_CONVERSATIONS;
  const ok = Boolean(post.value) && enough && (active ? post.p >= DEMOTE : post.p >= PROMOTE && post.margin >= MARGIN);
  return { ...post, active: ok };
}

/** The hash memory.js names conversations by (FNV-1a 32 in base 36).  @param {string} s */
function hash(s) {
  let h = 0x811c9dc5;
  for (const ch of String(s)) {
    h ^= /** @type {number} */ (ch.codePointAt(0));
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

// ------------------------------------------------------------------ what a message shows of a preference
// Cues, in the languages the page's visitors write in most.  A cue must be a request about the answer — never a word of
// the domain: 短 alone is 短气 and 气短, 表 is 表证 and 解表, 详 a 详略 of the texts.  At most one observation per choice per
// message, the strongest cue's.
/** @type {Array<{ key: string, value: string, weight: number, re: RegExp }>} */
const CUES = [
  { key: "answer.length", value: "brief", weight: 1,
    re: /简短|簡短|简洁|簡潔|简要|簡要|简单(?:点|些|地)?(?:说|說|讲|講|回答|概括)|简明|簡明|短(?:一)?(?:点|點|些)|精简|精簡|长话短说|長話短說|一句话(?:说|概括|回答)|太长了?|太長了?|别(?:说|写|寫)(?:那么|这么|這麼)?多|不用(?:那么|这么)?(?:详细|詳細)|\bbrief(?:ly)?\b|\bshort(?:er)? (?:answer|reply|version)|\bkeep it short\b|\bconcise(?:ly)?\b|\btl;?dr\b|\btoo long\b|\bin (?:one|a few) (?:sentence|line)s?\b/i },
  { key: "answer.length", value: "detailed", weight: 1,
    re: /详细|詳細|展开(?:说|說|讲|講|谈|談|论述|論述)|展開(?:說|講|談|論述)|具体(?:说|讲|一点|些)|具體(?:說|講|一點|些)|多(?:说|說|讲|講)(?:一点|一點|一些|些)|细节|細節|深入(?:分析|讲|講|谈|談|一点|一點)|更多(?:的)?细节|更多(?:的)?細節|太简略|太簡略|\bin (?:more )?detail\b|\bmore detail(?:s|ed)?\b|\bdetailed (?:answers?|repl(?:y|ies)|explanations?|analys[ie]s|account)\b|\belaborate\b|\bexpand on\b|\bin depth\b|\bthorough(?:ly)?\b|\bgo deeper\b/i },
  { key: "answer.format", value: "table", weight: 1,
    re: /表格|列(?:个|個|一个|一個|成|出)?表(?!证|證|里|裏|寒|热|熱|虚|虛|实|實|邪|气|氣)|做成表|用表(?:格)?|\btable\b|\btabular\b|\bin a grid\b/i },
  { key: "answer.format", value: "bullets", weight: 1,
    re: /分点|分點|列点|列點|分条|分條|逐条|逐條|要点|要點|条目|條目|列出要点|\bbullet(?:ed|s)?\b|\bbullet points?\b|\bas a list\b|\bin points\b|\bnumbered list\b/i },
  { key: "answer.vernacular", value: "yes", weight: 1,
    re: /白话|白話|今译|今譯|语译|語譯|现代汉语|現代漢語|译成现代|譯成現代|翻译(?:一下|成)?(?:原文|古文)|翻譯(?:一下|成)?(?:原文|古文)|\bmodern (?:chinese|translation)\b|\btranslate the (?:quote|quotation|passage|text)s?\b/i },
  { key: "collab.initiative", value: "ask", weight: 1,
    re: /先问(?:我|一下)|先問(?:我|一下)|先(?:跟|和)我确认|先(?:跟|和)我確認|不要擅自|别自作主张|別自作主張|\bask (?:me )?(?:first|before)\b|\bcheck with me\b|\bconfirm with me\b/i },
  { key: "collab.initiative", value: "act", weight: 1,
    re: /不用问我|不用問我|不必问我|不必問我|直接(?:做|去做|开始|開始|给我|給我)|\bjust do it\b|\bdon'?t ask\b|\bno need to ask\b|\bgo ahead without asking\b/i },
];
/** @type {Array<[RegExp, string]>} an answer asked for in a language, as the person writes it */
const LANGUAGE = [
  [/用(?:英文|英语|英語)|(?:英文|英语|英語)(?:回答|回复|回覆|作答)|\b(?:answer|reply|respond|write)(?: me)? in english\b|\bin english,? please\b/i, "en"],
  [/用(?:简体|簡體)(?:中文)?|(?:简体|簡體)(?:中文)?(?:回答|回复)/, "zh"],
  [/用(?:繁体|繁體)(?:中文|字)?|(?:繁体|繁體)(?:中文|字)?(?:回答|回复|回覆)|\b(?:answer|reply) in traditional chinese\b/i, "zh-Hant"],
  [/用(?:中文|汉语|漢語|华语|華語)(?:回答|回复|作答)?|(?:中文|汉语)(?:回答|回复)|\b(?:answer|reply|respond)(?: me)? in (?:simplified )?chinese\b/i, "zh"],
  [/用日(?:文|语|語)|\b(?:answer|reply) in japanese\b|日本語で/i, "ja"],
  [/用韩(?:文|语)|用韓(?:文|語)|\b(?:answer|reply) in korean\b|한국어로/i, "ko"],
  [/\b(?:answer|reply) in french\b|\ben français\b/i, "fr"],
  [/\b(?:answer|reply) in german\b|\bauf deutsch\b/i, "de"],
  [/\b(?:answer|reply) in spanish\b|\ben español\b/i, "es"],
  [/\b(?:answer|reply) in russian\b|по-русски/i, "ru"],
  [/\b(?:answer|reply) in malay\b|dalam bahasa melayu/i, "ms"],
  [/\b(?:answer|reply) in vietnamese\b|bằng tiếng việt/i, "vi"],
];

// a negation of a form ("不要分点", "no tables"): what it refuses is not asked for — it is taken out of the message before
// the forms are looked for.  Refusing points (or asking for paragraphs) stands for prose when no other form is asked for
// beside it ("不要分点，用表格": a table); refusing a table says nothing of which form is wanted instead
const NOT_LISTED = /(?:不要|别|別|不用|不必)(?:再)?(?:用|使用|列|写成|寫成)?(?:分点|分點|列点|列點|列表|条目|條目)|用段落|成段(?:叙述|敘述|写|寫)|\bin prose\b|\b(?:no|never use|don'?t use|without) (?:bullets?|bullet points|lists?)\b|\bas (?:a )?paragraphs?\b|\bfull sentences\b/i;
const NOT_TABLE = /(?:不要|别|別|不用|不必)(?:再)?(?:用|使用|列|做成|弄成)?(?:表格|成表)|\b(?:no|never use|don'?t use|without) (?:tables?|a grid)\b/i;

// a cue said under a negation is not asked for ("不用那么详细": not detail; "no need to ask me first": not asking) — a
// negation shortly before it in the same clause (a cue that holds its own negation, 不用问我 or 不要擅自, is read whole)
const NEGATION = /不要|不用|不必|无须|無須|别|別|不想|不喜欢|不喜歡|\bnever\b|\bno\b|\bnot\b|\bdon'?t\b|\bwithout\b|\brather not\b/i;
const CLAUSE = /[，,。；;！!？?、\n]/;

/** Is the match at `at` said under a negation (the dozen characters before it, back to the clause's start)?
 * @param {string} t @param {number} at */
function negated(t, at) {
  let before = t.slice(Math.max(0, at - 12), at);
  const parts = before.split(CLAUSE);
  before = parts[parts.length - 1];
  return NEGATION.test(before);
}

/** The first match of `re` in `t` not said under a negation.  @param {RegExp} re @param {string} t */
function asked(re, t) {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
  for (const m of t.matchAll(g)) if (!negated(t, /** @type {number} */ (m.index))) return m;
  return null;
}

/** What a message shows of the person's preferences: one observation per choice — the first cue's, in CUES's order,
 * that is not said under a negation (a request for a shorter answer and one for a table are two; two requests for
 * brevity are one).  @param {string} text @returns {Observation[]} */
export function cues(text) {
  let t = String(text || "").slice(0, 4000);
  /** @type {Map<string, Observation>} */
  const out = new Map();
  const blank = (/** @type {RegExpExecArray | null} */ m) => {
    if (m) t = t.slice(0, m.index) + " ".repeat(m[0].length) + t.slice(m.index + m[0].length);
    return m;
  };
  blank(NOT_TABLE.exec(t));
  const not = blank(NOT_LISTED.exec(t));
  for (const c of CUES) {
    if (out.has(c.key)) continue;
    const m = asked(c.re, t);
    if (m) out.set(c.key, { key: c.key, value: c.value, weight: c.weight, cue: m[0] });
  }
  if (not && !out.has("answer.format")) out.set("answer.format", { key: "answer.format", value: "prose", weight: 1, cue: not[0] });
  for (const [re, lang] of LANGUAGE) {
    const m = asked(re, t);
    if (m) {
      out.set("answer.language", { key: "answer.language", value: lang, weight: 1, cue: m[0] });
      break;
    }
  }
  return [...out.values()];
}
