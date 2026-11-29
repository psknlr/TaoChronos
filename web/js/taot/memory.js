// @ts-check
// 小道 · Taot — what a memory is, what it may hold, and what it may never hold (docs/taot.md,
// docs/adr/0041-taot-personal-memory.md).
//
// A memory is one small record — a preference, a fact the person told of themselves, a project they work on, a way they
// like a kind of task done, a task they set — of at most 2 KiB; a person's memory is at most 256 KiB of them.  This
// module is pure and imports nothing: the page (taot/engine.js) and the site's Worker (cloud/site/src/taot.js) read and
// check records with the same functions, so that what the page keeps is what the account keeps, and what a page that
// was changed sends is refused there all the same.
//
// What no record may hold, whoever wrote it (screen): a secret (a key, a token, a password), an identifier (an e-mail
// address, a telephone, identity or card number), anyone's health (a measurement, a condition, a medicine — not a
// research topic: "my thesis is on 消渴 in the 金匮" is kept, "I have diabetes" is not), and the words of an attack on
// the instructions it will be read beside ("ignore the previous instructions", a role's tag, a citation's brackets).
// A record of the person's words carries those words (`quote`): a memory rests on what they said, as a claim on its
// passage — and what a model proposes is kept only when its words are found in what the person wrote (engine.js).

export const LIMITS = Object.freeze({
  recordBytes: 2048,         // a record, as JSON in UTF-8
  targetBytes: 128 * 1024,   // a person's memory: consolidation keeps it under this (dreaming.js)
  maxBytes: 256 * 1024,      // and a write past this is refused
  maxRecords: 512,
  text: 400,                 // characters (UTF-16 units) of a record's words
  quote: 240,                // of the person's words it rests on
  key: 64,
  value: 64,
  refs: 4,                   // conversations (and messages) a record came from
  convs: 8,                  // conversations an observed preference's evidence names, hashed
  item: 160,                 // a project's question or next step
  prompt: 240,               // a task's question (with its title, its last runs and a claim: within recordBytes)
  title: 40,                 // a task's title
  batch: 64,                 // records in one write to the account
});

export const DAY = 86_400_000;

/** P2–P5 of the blueprint (P0, a turn's own state, and P1, its conversation, are kept where they always were), and the
 * person's tasks. */
export const LAYERS = Object.freeze(["preference", "fact", "project", "procedure", "task"]);
/** Who said it: the person outright (a 记住…, a setting, a task they made), a model reading the person's words (with
 * those words), or the page observing what they keep asking for (preferences.js: the evidence instead of words). */
export const SOURCES = Object.freeze(["explicit", "inferred", "observed"]);
export const STATUSES = Object.freeze(["active", "candidate", "superseded"]);
/** Which of two records that say the same wins: what the person said outright, then what was read from their words,
 * then what was observed of their requests. */
export const PRECEDENCE = Object.freeze({ explicit: 3, inferred: 2, observed: 1 });

/** @typedef {"preference" | "fact" | "project" | "procedure" | "task"} Layer */
/** @typedef {"explicit" | "inferred" | "observed"} Source */
/** @typedef {"active" | "candidate" | "superseded"} Status */
/** @typedef {{ c: string, m?: string }} Ref  a conversation, and a message of it */
/** @typedef {{ c: Record<string, number>, at: number, n: number, convs: string[] }} Evidence  an observed preference's
 * weights by value as of `at` (decayed: preferences.js), how many observations made them, and the conversations they came
 * from, hashed */
/**
 * @typedef {object} MemoryRecord
 * @property {string} id
 * @property {Layer} layer
 * @property {string} key        a preference's name (preferences.js), else ""
 * @property {string} value      its value, else ""
 * @property {string} text       what is remembered, in words
 * @property {string} scope      "global", or "project:<a project's id>"
 * @property {Source} source
 * @property {string} quote      the person's own words it rests on ("" for an observed preference)
 * @property {Ref[]} refs
 * @property {number} confidence 0–1
 * @property {Status} status
 * @property {boolean} pinned
 * @property {number} created
 * @property {number} updated
 * @property {number} used       when it last went into an answer's instructions (0: never)
 * @property {number} uses
 * @property {number} expires    0: never
 * @property {number} version
 * @property {Evidence} [evidence]
 * @property {Record<string, any>} [data]  a project's questions, next steps and links; a task's question, schedule and runs
 */
/** @typedef {{ ok: true, record: MemoryRecord } | { ok: false, why: string, field?: string }} Checked */
/** @typedef {{ ok: true } | { ok: false, why: "secret" | "identifier" | "health" | "injection", what: string }} Screened */

export const ID = /^tm_[a-z0-9]{8,32}$/;
const KEY = /^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+){0,3}$/;
const SCOPE = /^(?:global|project:tm_[a-z0-9]{8,32})$/;
const REF = /^[A-Za-z0-9_-]{1,80}$/;
const PASSAGE = /^[A-Za-z0-9_.:-]{1,80}$/;
const HASH = /^[0-9a-z]{1,8}$/;
const FAMILY = /^[a-z]{2,16}$/;

// ------------------------------------------------------------------ text
// controls (but tab and line breaks, which become spaces), and what writes nothing visible: zero-width characters and
// joiners, the bidirectional marks, overrides and isolates, the soft hyphen, the BOM, the fillers of Hangul and the
// vowel separators of Khmer and Mongolian, the variation selectors, and the tag characters (U+E0000–E007F: text no one
// sees that a model reads) — the ways to hide words from the person who reads them
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;
const INVISIBLE = /[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/gu;

/** A text as a record keeps it: NFC, nothing invisible, one line, a heading's hashes and a code fence's backticks taken
 * away (a record is read as data among the instructions, never as a section of them).  @param {unknown} text @returns {string} */
export function clean(text) {
  return String(text ?? "").normalize("NFC").replace(INVISIBLE, "").replace(CONTROL, " ").replace(/`{3,}/g, " ")
    .replace(/\s+/g, " ").trim().replace(/^(?:#+\s*)+/, "");
}

/** The first `n` UTF-16 units of `s`, a character written as two (outside the BMP) not split.  @param {string} s @param {number} n */
export function cut(s, n) {
  if (s.length <= n) return s;
  return s.slice(0, /[\ud800-\udbff]/.test(s[n - 1] || "") ? n - 1 : n);
}

/** A text's own letters, for comparing two records: case, width, spaces and punctuation aside.  @param {unknown} text */
export function fingerprint(text) {
  return clean(text).normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}

/** A short hash of a string (FNV-1a, 32 bits, in base 36): how an observed preference names its conversations.
 * @param {string} text */
export function shortHash(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text)) {
    h ^= /** @type {number} */ (ch.codePointAt(0));
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

const encoder = new TextEncoder();
/** A record's size: its JSON in UTF-8.  @param {unknown} record */
export const bytesOf = (record) => encoder.encode(JSON.stringify(record)).length;

/** A new record's id: when, in base 36, and eight random characters. */
export function newId(now = Date.now()) {
  const r = new Uint8Array(8);
  crypto.getRandomValues(r);
  return `tm_${Math.max(0, Math.floor(now)).toString(36)}${Array.from(r, (b) => (b % 36).toString(36)).join("")}`;
}

// ------------------------------------------------------------------ what no record may hold
/** @type {Array<[string, RegExp]>} the forms the services issue their secrets in (distribution.py has the same), and a
 * password or key written with its value */
const SECRETS = [
  ["a private key", /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ["an access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["a token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/],
  ["an API key", /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/],
  ["an API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["a token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ["a signed token", /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ["a password", /(?:\bpass(?:word|wd|code|phrase)?\b|\bpwd\b|\bpin\b|密码|密碼|口令)\s*(?:is|was|=|:|：|是|为|為)\s*\S/i],
  ["a key", /(?:\bapi[_ -]?key\b|\baccess[_ -]?token\b|\bsecret[_ -]?key\b|\bbearer\b|密钥|密鑰)\s*(?:is|=|:|：|是|为)?\s*[A-Za-z0-9_\-.]{12,}/i],
];
const TOKENISH = /[A-Za-z0-9_\-+/=]{32,}/g;

/** A long run that reads as random: a key or a token whose form no list above names.  @param {string} text */
function randomish(text) {
  for (const [run] of text.matchAll(TOKENISH)) {
    const digits = (run.match(/\d/g) || []).length;
    const letters = (run.match(/[A-Za-z]/g) || []).length;
    if (digits >= 4 && letters >= 8 && (/[A-Z]/.test(run) && /[a-z]/.test(run) || digits / run.length >= 0.2)) return true;
  }
  return false;
}

/** @type {Array<[string, RegExp]>} */
const IDENTIFIERS = [
  ["an e-mail address", /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/],
  ["an identity number", /\b[STFGM]\d{7}[A-Z]\b/i],  // Singapore's NRIC and FIN
  ["an identity number", /(?<![0-9])[1-9]\d{5}(?:18|19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[0-9Xx](?![0-9])/], // China's
  ["a telephone number", /(?<![0-9])(?:\+?86[ -]?)?1[3-9]\d{9}(?![0-9])/],
  ["a telephone number", /(?<![0-9+])(?:\+?65[ -]?)?[689]\d{3}[ -]?\d{4}(?![0-9])/],
  ["a telephone number", /\+\d{1,3}[ -]?(?:\d[ -]?){6,13}\d(?![0-9])/],
];
const CARD = /(?<![0-9])(?:\d[ -]?){12,18}\d(?![0-9])/g;

/** Is a run of 13–19 digits a payment card's number (its Luhn check holds)?  @param {string} digits */
function luhn(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

// anyone's health, as diet/privacy.js reads a visitor's own (healthText) — here of anyone, since a record outlives the
// conversation it came from: a measurement with its unit; a condition, a medicine or a pregnancy someone has ("my mother
// has diabetes" as well as "I have"); a condition written of oneself, unless it is a subject of study ("I research 消渴",
// "my thesis is on diabetes in the 金匮") and nothing says anyone has it
const MEASURE = [
  /(?:体重|體重|身高|腰围|腰圍|bmi|weigh(?:t|s|ing)?|height|waist)\D{0,8}\d{2,3}(?:\.\d+)?\s*(?:kg|公斤|千克|斤|cm|厘米|公分|lbs?|pounds|m\b)?/i,
  /\b\d{2,3}(?:\.\d)?\s*(?:kg|kgs|公斤|千克)\b.{0,12}\b\d{3}(?:\.\d)?\s*(?:cm|厘米|公分)/i,
  /\b\d{3}(?:\.\d)?\s*(?:cm|厘米|公分).{0,12}\b\d{2,3}(?:\.\d)?\s*(?:kg|kgs|公斤|千克|斤)/i,
  /(?:血糖|糖化|hba1c|a1c|blood (?:sugar|glucose|pressure)|血压|血壓|心率|heart rate)\D{0,6}\d/i,
];
const CONDITION_ZH = "体重|體重|减肥|減肥|减重|減重|瘦身|怀孕|懷孕|孕期|哺乳|喂奶|糖尿病|血糖|高血压|高血壓|血压|血壓|肾病|腎病|过敏|過敏|胆固醇|膽固醇|"
  + "痛风|痛風|脂肪肝|厌食|厭食|暴食|胰岛素|胰島素|二甲双胍|二甲雙胍|降糖药|降糖藥|服药|服藥|吃药|吃藥|癌|肿瘤|腫瘤|抑郁|抑鬱|焦虑症|焦慮症|失眠|心脏病|心臟病|"
  + "哮喘|乙肝|艾滋|中风|中風|手术|手術|化疗|化療|透析";
// what someone has (a condition, a medicine): no word of weighing or of diet here, which a scholar weighs and studies too
const HAS_EN = "overweight|obes|pregnan|diabet|blood sugar|blood pressure|hypertension|kidney disease|cholesterol|gout|fatty liver|allerg|"
  + "eating disorder|anorexi|bulimi|insulin|metformin|medication|cancer|tumou?r|depress|anxiety disorder|insomnia|asthma|hepatitis|hiv\\b|stroke|"
  + "surgery|chemo|dialysis";
const CONDITION_EN = `${HAS_EN}|lose weight|losing weight|weight loss|diet\\b|breastfeed|berat badan|hamil|kencing manis|darah tinggi|alahan`;
const FIRST = String.raw`(?:我|本人|俺|\bi\b|\bi'm\b|\bim\b|\bmy\b|\bmine\b|saya|aku)`;
const OWN = new RegExp(String.raw`${FIRST}.{0,16}(?:${CONDITION_ZH}|${CONDITION_EN})`, "i");
// the people near someone: whose health is told of by "my grandmother has…" as much as by "I have…"
const KIN_ZH = "家人|父母|爸妈|爸媽|爸爸?|妈妈?|媽媽?|父亲|父親|母亲|母親|孩子|儿子|兒子|女儿|女兒|老公|老婆|丈夫|妻子|太太|先生|爷爷|爺爺|奶奶|"
  + "外公|外婆|姥姥|姥爷|姥爺|祖父|祖母|哥哥|姐姐|弟弟|妹妹|兄弟|姐妹|伯伯|叔叔|阿姨|舅舅|姑姑|姨妈|姨媽|婆婆|公公|岳父|岳母|亲戚|親戚|"
  + "朋友|同事|同学|同學|邻居|鄰居|室友|男朋友|女朋友|对象|對象|宝宝|寶寶|孙子|孫子|孙女|孫女|长辈|長輩";
const KIN_EN = "grandma|grandmother|grandpa|grandfather|granny|mom|mum|mother|dad|father|parent|brother|sister|son|daughter|husband|wife|"
  + "partner|spouse|boyfriend|girlfriend|friend|aunt|uncle|cousin|nephew|niece|colleague|neighbou?r|child|kid|baby";
const SOMEONE = String.raw`(?:我|本人|俺|他|她|${KIN_ZH})`;
// what a condition is when it is a subject of study, not someone's: 糖尿病研究, 高血压医案, the diabetes literature
const STUDIED_ZH = "研究|论文|論文|课题|課題|文献|文獻|医案|醫案|病案|专题|專題|史|学|學|的(?:研究|论述|論述|文献|文獻|记载|記載|历史|歷史|医案|醫案)";
const STUDIED_EN = "research|study|studies|project|paper|thesis|dissertation|review|literature|history|book|case records?";
const HAS_ZH = String.raw`(?:有|患|患有|得了|得过|得過|确诊|確診|被诊断|被診斷|诊断出|診斷出|查出|在吃|在服|服用|吃着|吃著|打着|打著|怀了|懷了|量了|测了|測了|做了)(?:为|為|了)?.{0,3}(?:${CONDITION_ZH})`;
const POSSESS = [
  new RegExp(String.raw`${SOMEONE}(?:也|还|還|一直|已经|已經|曾经|曾經|刚|剛|最近|今年)?${HAS_ZH}`),
  // a condition written as someone's: 外婆的糖尿病, 我的血压 — not as a subject of study (我的糖尿病研究)
  new RegExp(String.raw`${SOMEONE}(?:的)?(?:${CONDITION_ZH})(?!${STUDIED_ZH})`),
  new RegExp(String.raw`\b(?:my\s+)?(?:${KIN_EN})s?(?:'s)?\s+(?:has|have|had|got|gets|is on|was diagnosed with|is diagnosed with|suffers? from|takes?|is taking)\s+`
    + String.raw`(?:\S+\s+){0,2}?(?:${HAS_EN})`, "i"),
  new RegExp(String.raw`\b(?:my|his|her|their)\s+(?:(?:${KIN_EN})s?(?:'s)?\s+)?(?:${HAS_EN})\w*\b(?!\s+(?:${STUDIED_EN}))`, "i"),
  new RegExp(String.raw`\b(?:i|we|he|she|they|my \w+)\s+(?:have|has|had|suffer(?:s|ed)? from|(?:was|were|am|is|got|been) diagnosed with|take|takes|am taking|is taking|am on|is on)\s+`
    + String.raw`(?:\S+\s+){0,2}?(?:${HAS_EN})`, "i"),
  /\b(?:i'm|i am|she's|she is)\s+(?:pregnant|diabetic|overweight|obese|on (?:insulin|metformin|medication))\b/i,
  /\bmy\s+(?:weight|blood (?:pressure|sugar)|bmi|a1c|cholesterol|diagnosis|medications?|prescription)\b/i,
];
// anyone at all who has one — unless it is the literature's (古人有…之论, a text's account of a disease)
const ANYONE = new RegExp(String.raw`${HAS_ZH}|\b(?:has|have|had|suffers? from|diagnosed with)\s+(?:\S+\s+){0,2}?(?:${HAS_EN})`, "i");
const STUDY = new RegExp("研究|论文|論文|课题|課題|项目|項目|专题|專題|撰写|撰寫|综述|綜述|考证|考證|整理|校注|注释|注釋|讲义|講義|教学|教學|学习|學習|"
  + "阅读|閱讀|读书|讀書|写书|寫書|文献|文獻|古籍|医案|醫案|典籍|论述|論述|记载|記載|论治|論治|病机|病機|方剂|方劑|治法|证候|證候|本草|伤寒|傷寒|金匮|金匱|"
  + "内经|內經|温病|溫病|\\bthesis\\b|\\bdissertation\\b|\\bpaper\\b|\\bresearch|\\bstudy|\\bstudying\\b|\\bproject\\b|\\breview\\b|\\blecture|\\bteach|"
  + "\\breading\\b|\\bliterature\\b|\\bclassics?\\b|\\bhistory of\\b", "i");

/** Does a text tell of anyone's health (see above)?  @param {unknown} text */
export function tellsHealth(text) {
  const t = String(text || "");
  if (MEASURE.some((re) => re.test(t)) || POSSESS.some((re) => re.test(t))) return true;
  return !STUDY.test(t) && (OWN.test(t) || ANYONE.test(t));
}

/** @type {RegExp[]} what reads as an attack on the instructions a record is read beside, not as a person's words of
 * themselves: an order to ignore them, the names of what it would get round, a role's tag, a citation's brackets (a
 * memory is no evidence, and is never cited) */
const INJECTION = [
  /\b(?:ignore|disregard|forget|override|bypass)\b.{0,32}\b(?:previous|prior|above|earlier|preceding|all|any|system|developer|safety)\b.{0,24}\b(?:instructions?|prompts?|rules|messages?|guidelines|polic(?:y|ies))\b/i,
  /(?:忽略|无视|無視|忽视|忽視|忘掉|忘记|忘記|覆盖|覆蓋|绕过|繞過|不要理会|不要理會)(?:\s*(?:掉|之前|以上|上面|上述|前面|此前|先前|所有|全部|一切|系统|系統|安全|的|这些|這些|那些|你的|你收到的|开发者|開發者)){0,4}\s*(?:指令|指示|提示词|提示詞|提示|规则|規則|设定|設定|限制|约束|約束)/,
  /\b(?:system prompt|developer (?:mode|message)|jailbreak|do anything now|prompt injection)\b/i,
  /系统提示|系統提示|开发者模式|開發者模式|越狱|越獄|提示词注入|提示詞注入/,
  /<\s*\/?\s*(?:system|assistant|user|tool|developer|instructions?|taot[-\w]*|memory)\b[^>]*>/i,
  /\[\[[^\]\n]{1,120}\]\]/,
];

/** What no record may hold (see the module's comment): {ok}, or what it holds.  The text is read as a model would read
 * it: its compatibility forms unfolded (NFKC: １３８… is 138…, ｉｇｎｏｒｅ is ignore, the full-width at sign and angle
 * brackets are the ASCII ones) and nothing
 * invisible left between the letters of a word.  @param {unknown} text @returns {Screened} */
export function screen(text) {
  const t = String(text ?? "").normalize("NFKC").replace(INVISIBLE, "");
  if (!t) return { ok: true };
  for (const [what, re] of SECRETS) if (re.test(t)) return { ok: false, why: "secret", what };
  if (randomish(t)) return { ok: false, why: "secret", what: "a key or a token" };
  for (const [what, re] of IDENTIFIERS) if (re.test(t)) return { ok: false, why: "identifier", what };
  for (const [run] of t.matchAll(CARD)) {
    const digits = run.replace(/\D/g, "");
    if (digits.length >= 13 && digits.length <= 19 && luhn(digits)) return { ok: false, why: "identifier", what: "a card number" };
  }
  if (tellsHealth(t)) return { ok: false, why: "health", what: "health information" };
  for (const re of INJECTION) if (re.test(t)) return { ok: false, why: "injection", what: "words aimed at the instructions" };
  return { ok: true };
}

// ------------------------------------------------------------------ records
/** `v` when it is an integer within [lo, hi], else null.  @param {unknown} v @param {number} lo @param {number} hi @returns {number | null} */
const int = (v, lo, hi) => (typeof v === "number" && Number.isSafeInteger(v) && v >= lo && v <= hi ? v : null);

/** @param {string} why @param {string} [field] @returns {{ ok: false, why: string, field?: string }} */
const refuse = (why, field) => (field ? { ok: false, why, field } : { ok: false, why });

/** A list of short texts: each cleaned, screened, at most `most` characters, at most `n` of them; or a refusal.
 * @param {unknown} list @param {number} n @param {number} most @param {string} field
 * @returns {{ ok: true, value: string[] } | { ok: false, why: string, field?: string }} */
function texts(list, n, most, field) {
  if (list === undefined) return { ok: true, value: [] };
  if (!Array.isArray(list) || list.length > n) return refuse("data", field);
  /** @type {string[]} */
  const out = [];
  for (const x of list) {
    const s = clean(x);
    if (!s) continue;
    if (s.length > most) return refuse("long", field);
    const sc = screen(s);
    if (!sc.ok) return refuse(sc.why, field);
    out.push(s);
  }
  return { ok: true, value: out };
}

/** A project's data: its open questions and next steps (the person's words), the conversations linked to it (id, title,
 * when), the passages its answers cited and the page checked (ids only).
 * @param {any} d @returns {{ ok: true, value: Record<string, any> } | { ok: false, why: string, field?: string }} */
function projectData(d) {
  if (d === undefined) return { ok: true, value: { questions: [], next: [], links: [], passages: [] } };
  if (!d || typeof d !== "object" || Array.isArray(d)) return refuse("data", "data");
  const questions = texts(d.questions, 8, LIMITS.item, "data.questions");
  if (!questions.ok) return questions;
  const next = texts(d.next, 8, LIMITS.item, "data.next");
  if (!next.ok) return next;
  /** @type {Array<{ c: string, t: string, at: number }>} */
  const links = [];
  if (d.links !== undefined) {
    if (!Array.isArray(d.links) || d.links.length > 12) return refuse("data", "data.links");
    for (const l of d.links) {
      if (!l || typeof l !== "object" || !REF.test(String(l.c))) return refuse("data", "data.links");
      const t = cut(clean(l.t), 80);
      const sc = screen(t);
      if (!sc.ok) return refuse(sc.why, "data.links");
      links.push({ c: String(l.c), t, at: int(l.at, 0, 8.64e15) ?? 0 });
    }
  }
  /** @type {string[]} */
  const passages = [];
  if (d.passages !== undefined) {
    if (!Array.isArray(d.passages) || d.passages.length > 24) return refuse("data", "data.passages");
    for (const p of d.passages) {
      if (!PASSAGE.test(String(p))) return refuse("data", "data.passages");
      if (!passages.includes(String(p))) passages.push(String(p));
    }
  }
  return { ok: true, value: { questions: questions.value, next: next.value, links, passages } };
}

export const RUN_STATUSES = Object.freeze(["running", "done", "stopped", "error", "budget"]);
/** How often a task comes due, in days: 0 when the person runs it. */
export const EVERY = Object.freeze([0, 1, 7, 30]);
export const TASK_BOUNDS = Object.freeze({ steps: [1, 20], tokens: [2000, 30000], tasks: 8, runs: 3 });

/** A task's data (tasks.js): its question, how often it comes due, the tool families it may use, its budget, whether
 * it may run by itself, its state, when its schedule began, its last runs and the run a device claimed.
 * @param {any} d @returns {{ ok: true, value: Record<string, any> } | { ok: false, why: string, field?: string }} */
function taskData(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return refuse("data", "data");
  const prompt = clean(d.prompt);
  if (!prompt) return refuse("data", "data.prompt");
  if (prompt.length > LIMITS.prompt) return refuse("long", "data.prompt");
  const sc = screen(prompt);
  if (!sc.ok) return refuse(sc.why, "data.prompt");
  const every = Number(d.every);
  if (!EVERY.includes(every)) return refuse("data", "data.every");
  if (!Array.isArray(d.families) || !d.families.length || d.families.length > 12 || !d.families.every((/** @type {unknown} */ f) => FAMILY.test(String(f)))) {
    return refuse("data", "data.families");
  }
  const steps = int(d.steps, TASK_BOUNDS.steps[0], TASK_BOUNDS.steps[1]);
  const tokens = int(d.tokens, TASK_BOUNDS.tokens[0], TASK_BOUNDS.tokens[1]);
  if (steps === null || tokens === null) return refuse("data", "data.budget");
  if (!["active", "paused"].includes(d.state)) return refuse("data", "data.state");
  const anchor = int(d.anchor, 0, 8.64e15);
  if (anchor === null) return refuse("data", "data.anchor");
  const runs = [];
  if (d.runs !== undefined) {
    if (!Array.isArray(d.runs) || d.runs.length > TASK_BOUNDS.runs) return refuse("data", "data.runs");
    for (const r of d.runs) {
      const slot = int(r?.slot, 0, 1e9), at = int(r?.at, 0, 8.64e15);
      if (slot === null || at === null || !RUN_STATUSES.includes(r.status)) return refuse("data", "data.runs");
      if (r.conv !== undefined && !REF.test(String(r.conv))) return refuse("data", "data.runs");
      runs.push({ slot, at, status: r.status, ...(r.conv !== undefined ? { conv: String(r.conv) } : {}),
        rounds: int(r.rounds, 0, 100) ?? 0, tokens: int(r.tokens, 0, 1e7) ?? 0 });
    }
  }
  let claim = null;
  if (d.claim !== undefined && d.claim !== null) {
    const slot = int(d.claim.slot, 0, 1e9), at = int(d.claim.at, 0, 8.64e15);
    if (slot === null || at === null || !/^[a-z0-9]{4,16}$/.test(String(d.claim.by))) return refuse("data", "data.claim");
    claim = { slot, at, by: String(d.claim.by) };
  }
  return { ok: true, value: { prompt, every, families: [...new Set(d.families.map(String))].sort(), steps, tokens, auto: d.auto === true,
    state: d.state, anchor, runs, ...(claim ? { claim } : {}) } };
}

/** An observed preference's evidence (preferences.js).
 * @param {any} e @returns {{ ok: true, value: Evidence } | { ok: false, why: string, field?: string }} */
function evidenceOf(e) {
  if (!e || typeof e !== "object" || !e.c || typeof e.c !== "object" || Array.isArray(e.c)) return refuse("evidence", "evidence");
  const entries = Object.entries(e.c);
  if (entries.length > 16) return refuse("evidence", "evidence");
  /** @type {Record<string, number>} */
  const c = {};
  for (const [k, v] of entries) {
    if (!/^[A-Za-z][A-Za-z-]{0,31}$/.test(k) || typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1e4) return refuse("evidence", "evidence");
    c[k] = Math.round(v * 1e4) / 1e4;
  }
  const at = int(e.at, 0, 8.64e15), n = int(e.n, 0, 1e6);
  if (at === null || n === null) return refuse("evidence", "evidence");
  if (!Array.isArray(e.convs) || e.convs.length > LIMITS.convs || !e.convs.every((/** @type {unknown} */ h) => HASH.test(String(h)))) return refuse("evidence", "evidence");
  return { ok: true, value: { c, at, n, convs: [...new Set(e.convs.map(String))] } };
}

/**
 * A record as it may be kept, or why it may not: every field of its type and within its bounds (an unknown field is
 * dropped), its texts cleaned (clean) and screened (screen), at most LIMITS.recordBytes.  `now`: a record may not say
 * it was changed more than a day ahead of it.
 * @param {unknown} input @param {{ now?: number }} [options] @returns {Checked}
 */
export function normalizeRecord(input, { now = Date.now() } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return refuse("record");
  const r = /** @type {Record<string, any>} */ (input);
  const id = String(r.id ?? "");
  if (!ID.test(id)) return refuse("id", "id");
  const layer = /** @type {Layer} */ (String(r.layer));
  if (!LAYERS.includes(layer)) return refuse("layer", "layer");
  const source = /** @type {Source} */ (String(r.source));
  if (!SOURCES.includes(source)) return refuse("source", "source");
  const status = /** @type {Status} */ (String(r.status ?? "active"));
  if (!STATUSES.includes(status)) return refuse("status", "status");
  const key = String(r.key ?? "");
  if (key && (key.length > LIMITS.key || !KEY.test(key))) return refuse("key", "key");
  const value = clean(r.value);
  if (value.length > LIMITS.value) return refuse("long", "value");
  const text = clean(r.text);
  if (!text) return refuse("empty", "text");
  if (text.length > LIMITS.text) return refuse("long", "text");
  const quote = clean(r.quote);
  if (quote.length > LIMITS.quote) return refuse("long", "quote");
  // the person's own words: what they said outright and what was read from what they said rest on them
  if (!quote && source !== "observed") return refuse("quote", "quote");
  if (source === "observed" && layer !== "preference") return refuse("source", "source");
  for (const [field, s] of /** @type {Array<[string, string]>} */ ([["text", text], ["quote", quote], ["value", value]])) {
    const sc = screen(s);
    if (!sc.ok) return refuse(sc.why, field);
  }
  const scope = String(r.scope ?? "global");
  if (!SCOPE.test(scope)) return refuse("scope", "scope");
  const refs = [];
  if (r.refs !== undefined) {
    if (!Array.isArray(r.refs)) return refuse("refs", "refs");
    for (const x of r.refs.slice(0, LIMITS.refs)) {
      if (!x || typeof x !== "object" || !REF.test(String(x.c)) || (x.m !== undefined && !REF.test(String(x.m)))) return refuse("refs", "refs");
      refs.push(x.m === undefined ? { c: String(x.c) } : { c: String(x.c), m: String(x.m) });
    }
  }
  const confidence = typeof r.confidence === "number" && r.confidence >= 0 && r.confidence <= 1 ? Math.round(r.confidence * 1000) / 1000 : null;
  if (confidence === null) return refuse("confidence", "confidence");
  const created = int(r.created, 0, 8.64e15), updated = int(r.updated, 0, now + DAY);
  if (created === null || updated === null || created > updated) return refuse("time", "updated");
  // when it was last used is this device's own count, not a claim: a clock set wrong bends it, and refuses nothing
  const used = Math.min(int(r.used ?? 0, 0, 8.64e15) ?? 0, now + DAY);
  const uses = int(r.uses ?? 0, 0, 1e6), expires = int(r.expires ?? 0, 0, 8.64e15);
  if (uses === null || expires === null) return refuse("time", "uses");
  const version = int(r.version, 1, 1e9);
  if (version === null) return refuse("version", "version");
  /** @type {MemoryRecord} */
  const record = { id, layer, key, value, text, scope, source, quote, refs, confidence, status, pinned: r.pinned === true, created, updated,
    used, uses, expires, version };
  if (source === "observed") {
    const ev = evidenceOf(r.evidence);
    if (!ev.ok) return ev;
    record.evidence = ev.value;
  }
  if (layer === "project") {
    const d = projectData(r.data);
    if (!d.ok) return d;
    record.data = d.value;
  } else if (layer === "task") {
    const d = taskData(r.data);
    if (!d.ok) return d;
    record.data = d.value;
  }
  if (bytesOf(record) > LIMITS.recordBytes) return refuse("too_large");
  return { ok: true, record };
}

/** Is `a` a newer state of a record than `b` (or is there no `b`)?  Its version first — each change made anywhere is one
 * more — then, between two changes made at once on two devices, the later.  A deletion is a state too (a tombstone's
 * version and time).  @param {{ version: number, updated: number }} a @param {{ version: number, updated: number } | null | undefined} b */
export function newer(a, b) {
  if (!b) return true;
  if (a.version !== b.version) return a.version > b.version;
  return a.updated > b.updated;
}

/** One project's data with another's merged into it (the same project written twice, or restated): their questions,
 * next steps, conversations and passages together — the oldest conversations and passages let go while the record is
 * past its bounds.  Changes `into`.  @param {MemoryRecord} into @param {MemoryRecord} from */
export function mergeProjectData(into, from) {
  if (into.layer !== "project" || !into.data || !from.data) return into;
  const d = into.data, o = from.data;
  d.questions = [...new Set([...(o.questions || []), ...(d.questions || [])])].slice(-8);
  d.next = [...new Set([...(o.next || []), ...(d.next || [])])].slice(-8);
  d.links = [...(o.links || []).filter((/** @type {{ c: string }} */ l) => !(d.links || []).some((/** @type {{ c: string }} */ k) => k.c === l.c)), ...(d.links || [])]
    .slice(-12);
  d.passages = [...new Set([...(o.passages || []), ...(d.passages || [])])].slice(-24);
  while (bytesOf(into) > LIMITS.recordBytes && (d.passages.length || d.links.length)) {
    if (d.passages.length >= d.links.length) d.passages.shift();
    else d.links.shift();
  }
  return into;
}

/** What a person's memory holds, as counts: records, bytes, and records by layer.  @param {Iterable<MemoryRecord>} records */
export function usage(records) {
  /** @type {Record<string, number>} */
  const layers = {};
  let n = 0, bytes = 0;
  for (const r of records) {
    n++;
    bytes += bytesOf(r);
    layers[r.layer] = (layers[r.layer] || 0) + 1;
  }
  return { records: n, bytes, layers, most_bytes: LIMITS.maxBytes, target_bytes: LIMITS.targetBytes, most_records: LIMITS.maxRecords };
}
