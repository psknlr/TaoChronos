// @ts-check
// The assistant's part, checked (docs/clinic.md, the assistant; ADR 0047): what a model is asked — to turn a case told
// in free text into the form's facts, or to explain what the decision support shows — and what is kept of its answers.
// The model never decides.  An intake becomes facts only as the clinician confirms each, and only facts the form knows
// (its finding ids, a measure within range, a goal, a product of the list); an explanation is given the support's own
// output and its sources — nothing of the patient's own words —, keeps only the citations it was given, and any item it
// names that the support did not show is named back as such.  This module sends nothing: ../clinic-model.js does, to an
// approved model only.

import { ACTION, BOOKS, DERIVED, DO_NOT, FINDING, FINDINGS, GOALS, HISTORICAL, INGREDIENTS, PEOPLE, PRODUCT, PRODUCTS, SOURCES, URGENT } from "./knowledge.js";
import { LANGUAGE, T } from "../i18n.js";
import { ruleOf } from "./labels.js";

/** @typedef {import("./record.js").Encounter} Encounter */
/** @typedef {import("./knowledge.js").State} State */

/** The findings an intake may set: every one the form asks, but those it derives from a measure. */
const INTAKE = FINDINGS.filter((f) => !DERIVED.includes(f.id));
const INTAKE_IDS = new Set(INTAKE.map((f) => f.id));
const GOAL_IDS = new Set(GOALS.map(([id]) => id));

/** The first JSON object in a model's answer (bare, or in a fenced block), or null.  @param {string} text @returns {any} */
export function jsonIn(text) {
  const s = String(text || "");
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  const body = fenced ? fenced[1] : s;
  const start = body.indexOf("{"), end = body.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(body.slice(start, end + 1)); } catch { return null; }
}

/** What the model is asked to make of a case told in free text: the form's facts, as JSON.  @param {string} text */
export function intakeMessages(text) {
  const system = [
    "You turn a physician's free-text account of a de-identified adult knee-pain encounter into the facts of a structured form.",
    "Record only what the text states. A finding is \"present\" when the text says the patient has it, and \"absent\" only when the text says the patient does not; leave out everything the text does not state. Never infer, guess, diagnose or suggest a treatment.",
    "Answer with one JSON object and nothing else: {\"findings\": {\"<finding id>\": \"present\" | \"absent\"}, \"age\": number | null, \"sex\": \"female\" | \"male\" | null, \"bmi\": number | null, \"goals\": [\"<goal id>\"], \"meds\": [{\"product\": \"<product id>\", \"status\": \"current\"}], \"unmatched\": [\"<a short phrase of the text that fits no id>\"]}",
    "List under meds only what the text says the patient takes now; never a proposal.",
    "Use only these ids.",
    "Findings:", ...INTAKE.map((f) => `${f.id}: ${f.zh}`),
    "Goals:", ...GOALS.map(([id, zh]) => `${id}: ${zh}`),
    "Products:", ...PRODUCTS.map((p) => `${p.id}: ${p.zh}`),
  ].join("\n");
  return { system, text: String(text || "").slice(0, 4000) };
}

/**
 * What is kept of an intake: known findings with a state, measures within range, known goals and products — nothing else.
 * @param {string} answer
 * @returns {{ findings: { id: string, state: "present" | "absent" }[], age: number | null, sex: "female" | "male" | null, bmi: number | null,
 *   goals: string[], meds: { product: string, status: "current" }[], unmatched: string[] } | null}
 */
export function parseIntake(answer) {
  const j = jsonIn(answer);
  if (!j || typeof j !== "object" || Array.isArray(j)) return null;
  /** @type {{ id: string, state: "present" | "absent" }[]} */
  const findings = [];
  const f = j.findings && typeof j.findings === "object" && !Array.isArray(j.findings) ? j.findings : {};
  for (const [id, v] of Object.entries(f)) if (INTAKE_IDS.has(id) && (v === "present" || v === "absent")) findings.push({ id, state: /** @type {"present" | "absent"} */ (v) });
  // rounded first, then held to the form's own range (setMeasure would otherwise clear a value at its edge)
  const num = (/** @type {any} */ v, /** @type {number} */ lo, /** @type {number} */ hi) => {
    const r = typeof v === "number" && Number.isFinite(v) ? Math.round(v * 10) / 10 : NaN;
    return r > lo && r < hi ? r : null;
  };
  const goals = [...new Set((Array.isArray(j.goals) ? j.goals : []).filter((/** @type {any} */ g) => typeof g === "string" && GOAL_IDS.has(g)))];
  /** @type {{ product: string, status: "current" }[]} */
  const meds = [];
  // what the patient takes now, of the list: a proposal is the clinician's to make, never the intake's
  for (const m of Array.isArray(j.meds) ? j.meds : []) {
    if (m && typeof m.product === "string" && Object.hasOwn(PRODUCT, m.product) && m.status === "current" && !meds.some((x) => x.product === m.product)) {
      meds.push({ product: m.product, status: "current" });
    }
  }
  const unmatched = (Array.isArray(j.unmatched) ? j.unmatched : []).filter((/** @type {any} */ x) => typeof x === "string" && x.trim()).map((/** @type {string} */ x) => x.trim().slice(0, 80)).slice(0, 10);
  return { findings: findings.slice(0, INTAKE.length), age: num(j.age, 0, 120), sex: j.sex === "female" || j.sex === "male" ? j.sex : null,
    bmi: num(j.bmi, 10, 80), goals, meds: meds.slice(0, 20), unmatched };
}

/** A message of the tables in Chinese, its arguments by their Chinese names (what the model reads).  @param {string} zh @param {string[]} [args] */
function zhMessage(zh, args = []) {
  const name = (/** @type {string} */ a) => {
    const k = a.slice(0, 2), v = a.slice(2);
    if (k === "f:") return FINDING[v]?.zh || v;
    if (k === "a:") return ACTION[v]?.zh || v;
    if (k === "i:") return INGREDIENTS[v]?.zh || v;
    return v;
  };
  const values = args.map(name);
  const slots = new Set([...zh.matchAll(/\{(\d+)\}/g)].map((m) => m[1]));
  if (slots.size === 1 && slots.has("0") && values.length > 1) return zh.replace(/\{0\}/g, values.join("、"));
  return zh.replace(/\{(\d+)\}/g, (m, i) => values[Number(i)] ?? m);
}

/**
 * What the model is given to explain the support: the support's own output, the formulas and cases it showed, and the
 * sources they rest on — the patient as recorded facts only, none of their own words or the plan's note.
 * @param {Encounter} rec @param {any} s the support (engine.js) @param {ReturnType<typeof import("./recommend.js").recommend>} rx
 * @param {ReturnType<typeof import("./plan.js").draftPlan> | null} [draft] the recommended plan, when it is what is asked about
 */
export function explainContext(rec, s, rx, draft = null) {
  /** @type {Record<string, string>} */
  const sources = {};
  const cite = (/** @type {string} */ id, /** @type {string} */ where = "") => {
    const x = SOURCES[id];
    if (x) sources[id] = `${x.cite}${x.title ? ` — ${x.title}` : ""}`;
    return where ? `${id} ${where}` : id;
  };
  const passage = (/** @type {string} */ pid) => {
    const book = BOOKS[pid.split(".")[0]];
    if (book) sources[pid] = `《${book.zh}》 ${pid}`;
    return pid;
  };
  const facts = Object.fromEntries(Object.entries(/** @type {Record<string, State>} */ (s.states)).filter(([, v]) => v === "present" || v === "absent")
    .map(([id, v]) => [FINDING[id]?.zh || id, v]));
  return {
    patient: { age: rec.age, sex: rec.sex, bmi: rec.bmi, findings: facts, goals: rec.goals.map((g) => GOALS.find(([id]) => id === g)?.[1] || g) },
    initialPlan: rec.plan.actions.map((id) => ACTION[id]?.zh || DO_NOT.find((d) => d.id === id)?.zh || id),
    urgent: s.urgent.met.map((/** @type {any} */ u) => ruleOf(u.id).zh),
    items: s.candidates.filter((/** @type {any} */ c) => c.tier !== "none").map((/** @type {any} */ c) => ({ id: c.id, name: ACTION[c.id].zh, tier: c.tier,
      inPlan: c.inPlan, reasons: c.reasons.map((/** @type {any} */ r) => zhMessage(r.zh, r.args)), sources: ACTION[c.id].src.map(([id, where]) => cite(id, where)) })),
    reminder: s.prompt.pick ? { id: s.prompt.pick.id, name: ACTION[s.prompt.pick.id].zh, B: s.prompt.pick.B, G: s.prompt.pick.G, D: s.prompt.pick.D,
      R: s.prompt.pick.R, T: s.prompt.pick.T } : null,
    medicines: s.meds.problems.map((/** @type {any} */ p) => ({ severity: p.sev, text: zhMessage(p.zh, p.args), sources: p.src.map((/** @type {[string, string]} */ [id, where]) => cite(id, where)) })),
    patterns: s.tcm.list.map((/** @type {any} */ p) => ({ name: p.zh, status: p.status, support: p.support.map((/** @type {string} */ id) => FINDING[id]?.zh || id), quote: p.quote, source: passage(p.pid) })),
    formulas: rx.formulas.map((f) => ({ id: f.id, name: PRODUCT[f.product].zh, standing: f.standing, quote: f.quote, source: passage(f.pid),
      recordedAmounts: f.dosage.map(([, t]) => t.replace(/\s+/g, " ")).join(" "),
      note: "classical source; modern evidence for knee osteoarthritis is limited; the recorded amounts are history in old units, not a modern dose" })),
    cases: rx.cases.map((c) => ({ id: c.card.id, physician: PEOPLE[c.card.who]?.zh || c.card.who, book: BOOKS[c.card.book]?.zh || c.card.book,
      quote: c.card.quote, reading: c.card.reading, recordedTreatment: c.card.regimen, outcome: c.card.outcome, source: passage(c.card.pid), historical: true })),
    recommendedPlan: draft && !draft.urgent ? { items: draft.actions.map((id) => ACTION[id]?.zh || id), reminder: draft.prompt ? ACTION[draft.prompt]?.zh : null,
      medicines: draft.products.map((p) => PRODUCT[p.product]?.zh || p.product), formula: draft.formula ? PRODUCT[draft.formula.product]?.zh : null,
      toVerify: draft.verify.map((v) => ACTION[v.id]?.zh || v.id), drafted: "by the rules: the pathway, the formula of the supported pattern, the similar cases" } : null,
    sources,
  };
}

/** What the model is asked to explain, in the page's language.  @param {string} question @param {ReturnType<typeof explainContext>} ctx */
export function explainMessages(question, ctx) {
  const system = [
    "You explain to a physician what a rule-based clinical decision support has shown for a de-identified adult knee-pain encounter (the JSON in the message).",
    "You do not decide and you do not recommend: you explain why an item appears, what its sources say, and what remains uncertain. Mention only items, formulas and cases that are in the JSON.",
    "Historical cases and classical formulas are historical: say so, and never present them as modern evidence or as a prescription. Never give a dose, and never convert a recorded amount (in its old units) into a modern unit or dose.",
    `Cite sources by the ids in "sources". Answer briefly, in ${LANGUAGE?.english || "English"}.`,
    "Answer with one JSON object and nothing else: {\"answer\": \"…\", \"cites\": [\"<source id>\"]}",
  ].join("\n");
  return { system, text: `${String(question || "").slice(0, 1000)}\n\nThe decision support's output:\n${JSON.stringify(ctx)}` };
}

/** Every item of the tables a model might name, by the names the page and the tables give it. */
export function namesOf() {
  /** @type {[string, string[]][]} */
  const out = [];
  const short = (/** @type {string} */ zh) => zh.split(/[（(]/)[0].trim();
  for (const p of PRODUCTS) out.push([`p:${p.id}`, [short(p.zh), short(String(T(p.zh))), ...(p.formula ? [p.formula] : [])]]);
  // a medicinal by its pinyin; a drug by its international name too (its id), whatever the page's language
  for (const [id, x] of Object.entries(INGREDIENTS)) out.push([`i:${id}`, [short(x.zh), short(String(T(x.zh))), ...(x.herb ? [x.herb] : [id.split("_")[0]])]]);
  for (const d of DO_NOT) out.push([`d:${d.id}`, [short(d.zh), short(String(T(d.zh)))]]);
  return out.map(([id, names]) => /** @type {[string, string[]]} */ ([id, [...new Set(names.filter((n) => n.length >= 2))]]));
}

/**
 * What is kept of an explanation: its text, the citations among those it was given, and the products, medicinals or
 * not-offered items it names that the support did not show (to be named back to the physician).
 * @param {string} answer @param {ReturnType<typeof explainContext>} ctx @param {Encounter} rec @param {ReturnType<typeof import("./recommend.js").recommend>} rx
 */
export function parseExplain(answer, ctx, rec, rx) {
  const j = jsonIn(answer);
  const text = typeof j?.answer === "string" ? j.answer.trim().slice(0, 4000) : !j ? String(answer || "").trim().slice(0, 4000) : "";
  const cites = [...new Set((Array.isArray(j?.cites) ? j.cites : []).filter((/** @type {any} */ c) => typeof c === "string" && Object.hasOwn(ctx.sources, c)))];
  // what the support showed: its medicines and formulas, their ingredients, the patient's own medicines, the plan's items
  const shown = new Set();
  const add = (/** @type {string} */ product) => {
    shown.add(`p:${product}`);
    for (const i of PRODUCT[product]?.items || []) shown.add(`i:${i}`);
  };
  for (const d of rx.drugs) for (const p of d.products) add(p.id);
  for (const f of rx.formulas) add(f.product);
  for (const m of rec.meds) { if (PRODUCT[m.product]) add(m.product); for (const i of m.items) shown.add(`i:${i.ingredient}`); }
  for (const id of rec.plan.actions) shown.add(`d:${id}`);
  // and what the cases it showed record (a formula a historical case used is the case's, not a new item)
  const recorded = rx.cases.flatMap((x) => (x.card.options || []).map((/** @type {string} */ o) => HISTORICAL[o]?.zh || "")).join("|");
  // the longest names first, each masked once matched (大防风汤 is not also 防风汤), letters in any case
  let rest = text.toLowerCase();
  const named = [];
  const pairs = namesOf().flatMap(([id, names]) => names.map((n) => /** @type {[string, string]} */ ([id, n.toLowerCase()]))).sort((a, b) => b[1].length - a[1].length);
  for (const [id, n] of pairs) {
    if (!rest.includes(n)) continue;
    if (!shown.has(id) && !recorded.toLowerCase().includes(n)) named.push(id);
    rest = rest.split(n).join("\u0000");
  }
  return { text, cites, offList: [...new Set(named)], doses: [...doses(text, ctx), ...regimen(text, ctx)] };
}

/**
 * An amount of a medicine as an answer may write it, in any of the page's languages: digits (Western, full-width,
 * Arabic-Indic, Devanagari, Thai) and a unit of mass, volume or count — not a rate or a concentration such as mL/min or
 * mg/dL (a laboratory value), nor 分 (a score is in 分 too).  A safety net under the instruction never to give one, not a
 * proof: an amount written wholly in words of another language may pass, and the page says doses are the physician's.
 */
const DIGIT = "[0-9０-９٠-٩۰-۹०-९๐-๙]";
const NUM = `${DIGIT}+(?:[.,．]${DIGIT}+)?`;
const LATIN_UNITS = ["micrograms?", "milligrams?", "millilit(?:re|er)s?", "grams?", "mcg", "µg", "μg", "ug", "mg", "ml", "iu", "units?", "tablets?", "tabs?",
  "capsules?", "caps?", "pills?", "drops?", "puffs?", "sachets?", "comprimés?", "gélules?", "comprimidos?", "tabletas?", "cápsulas?", "tabletten?", "kapseln?",
  "viên", "biji", "kapsul", "gam", "g"];
// a unit of a script that joins letters into words ends where its word does (3 ملاحظات is not 3 مل; 2 еды is not 2 ед)
const word = (/** @type {string[]} */ units, /** @type {string} */ letters) => units.map((u) => `${u}(?![${letters}])`);
const OTHER_UNITS = [...word(["мкг", "мг", "мл", "ед", "г"], "а-яё"), "единиц[а-яё]*", "таблет[а-яё]*", "капсул[а-яё]*",
  "マイクログラム", "ミリグラム", "グラム", "ミリリットル", "錠", "カプセル",
  "마이크로그램", "밀리그램", "그램", "밀리리터", "정(?!도)", "캡슐", "알",
  ...word(["ميليغرام", "ملليغرام", "ملغم", "ملغ", "مغ", "غرام", "مل", "حبات", "حبة", "أقراص", "قرص", "كبسولة"], "\\u0600-\\u06FF"),
  ...word(["מיליגרם", "מ[\"״]ג", "גרם", "מ[\"״]ל", "כדורים", "כדור", "טבליות", "טבליה"], "\\u0590-\\u05FF"),
  "มิลลิกรัม", "มก\\.?", "กรัม", "มล\\.?", "เม็ด", "แคปซูล",
  "मिलीग्राम", "ग्राम", "मिलीलीटर", "गोलियाँ", "गोली", "कैप्सूल",
  "毫克", "微克", "克", "毫升", "钱", "錢", "两", "兩", "片", "粒", "丸", "贴", "貼"];
// a Latin unit ends where its word does; a rate per minute or per 1.73 m², a concentration per dL or L, is not a dose
const DOSE = new RegExp(`${NUM}\\s*(?:${LATIN_UNITS.join("|")})(?![a-zà-öø-ÿ]|\\/\\s*(?:min|1[.,]73|dl|l\\b))`, "giu");
const DOSE_OTHER = new RegExp(`${NUM}\\s*(?:${OTHER_UNITS.join("|")})`, "gu");
/** In English words: "two tablets", "half a tablet". */
const DOSE_WORDS = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|half(?: a)?|a half)\s+(?:tablets?|capsules?|pills?|drops?|puffs?|sachets?|grams?|milligrams?)\b/gi;
/**
 * The same in Chinese numerals (五克, 一錢半, 每次两片): not 两 as "one or two" (一两个月, 两三天), 克 in 克服 or 克制, nor 千克
 * (a body weight); not 升, the classical measure of water.
 */
const DOSE_ZH = /[零〇一二两兩三四五六七八九十百千半]+\s*(?:毫克|微克|克(?![服制])|毫升|[钱錢片粒丸贴貼]|[两兩](?![个個周週天日次年月种種项項位名样樣边邊回遍]))/g;
const amounts = (/** @type {string} */ t) => [...t.matchAll(DOSE), ...t.matchAll(DOSE_OTHER), ...t.matchAll(DOSE_WORDS),
  ...[...t.matchAll(DOSE_ZH)].filter((m) => !m[0].endsWith("千克"))].map((m) => m[0].replace(/\s+/g, "").toLowerCase());

/**
 * How often and how long a medicine is taken, as advice writes it (the review's F03): 每日三次, 3次/日, 每8小时, 每日一剂,
 * 分两次服, 饭后服, 连用7天, 疗程两周, 7剂; bid, tid, three times a day, every 8 hours, for 7 days.  Read only in the
 * assistant's advice about a medicine — never in a fact (腹泻每日三次 is a symptom).
 */
const ZH_N = "[0-9０-９零〇一二两兩三四五六七八九十半]+";
const REGIMEN = [
  new RegExp(`(?:每|一)?\\s*(?:日|天|晚|早|晨)\\s*(?:服用?|用|口服|外用|涂抹?|贴)?\\s*${ZH_N}\\s*(?:次|回|剂|劑|帖|付|服)`, "g"),
  /(?:早晚|早中晚)\s*(?:各|服|用)/g,
  new RegExp(`(?:服|用|吃)\\s*${ZH_N}\\s*(?:天|日|周|週|星期|个月|個月|月)`, "g"),
  new RegExp(`(?:疗程|療程)\\s*(?:为|為|是)?\\s*${ZH_N}\\s*(?:天|日|周|週|星期|个月|個月|月)`, "g"),
  new RegExp(`${ZH_N}\\s*(?:次|回)\\s*[\\/／每]\\s*(?:日|天)`, "g"),
  new RegExp(`每\\s*${ZH_N}\\s*(?:个|個)?\\s*(?:小时|小時)`, "g"),
  new RegExp(`分\\s*${ZH_N}\\s*次\\s*(?:温|溫)?\\s*服`, "g"),
  /(?:顿服|頓服|(?:饭|飯|餐)(?:前|后|後)\s*(?:温|溫)?\s*(?:服|口服)|睡前\s*(?:服|口服))/g,
  new RegExp(`(?:连用|連用|连服|連服|服用|服药|服藥|用药|用藥|疗程|療程|共服|共用)\\s*${ZH_N}\\s*(?:天|日|周|週|星期|个月|個月|月|剂|劑|帖|付)`, "g"),
  new RegExp(`${ZH_N}\\s*(?:天|日|周|週)\\s*(?:为|為)\\s*(?:一|1)?\\s*(?:个|個)?\\s*(?:疗程|療程)`, "g"),
  new RegExp(`${ZH_N}\\s*(?:剂|劑|帖)`, "g"),
  /\b(?:once|twice|thrice|(?:one|two|three|four|five|six|\d+)\s*(?:times?|x))\s*(?:(?:a|per|each|every|\/)\s*)?(?:day|daily|night|nightly|week|weekly)\b/gi,
  /\b(?:once|twice|thrice)\s+(?:daily|nightly|weekly)\b/gi,
  /\b(?:b\.?i\.?d|t\.?i\.?d|q\.?i\.?d|q\.?d|qds|tds|qhs|bd|od|nocte|mane|q\s*\d+\s*h)\b\.?/gi,
  /\bevery\s+\d+(?:\s*(?:-|–|to)\s*\d+)?\s*(?:hours?|hrs?|h)\b/gi,
  /\bfor\s+(?:up\s+to\s+|at\s+least\s+|about\s+|no\s+(?:more|longer)\s+than\s+)?(?:\d+(?:\s*(?:-|–|to)\s*\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|fourteen|a)\s*(?:days?|weeks?|months?)\b/gi,
  /(?:\bx|×)\s*\d+\s*(?:days?|d)\b/gi,
];
const regimens = (/** @type {string} */ t) => REGIMEN.flatMap((re) => [...t.matchAll(re)].map((m) => m[0].replace(/\s+/g, "").toLowerCase()));

/**
 * The regimens advice gives that the support did not (a passage it was given may record one: the corpus's own words).
 * @param {string} text @param {object} ctx what the model was given
 */
export function regimen(text, ctx) {
  const given = new Set(regimens(JSON.stringify(ctx)));
  return [...new Set(regimens(String(text)))].filter((d) => !given.has(d));
}

/**
 * The doses an answer gives that the support did not (a review's own message may quote a label's maximum): the page
 * shows no answer that gives a dose.
 * @param {string} text @param {object} ctx what the model was given (its own amounts are not doses)
 */
export function doses(text, ctx) {
  const given = new Set(amounts(JSON.stringify(ctx)));
  return [...new Set(amounts(String(text)))].filter((d) => !given.has(d));
}

/** An item named back, by its name on the page.  @param {string} id "p:…", "i:…" or "d:…" */
export function offListName(id) {
  const k = id.slice(0, 2), v = id.slice(2);
  if (k === "p:") return PRODUCT[v] ? (PRODUCT[v].formula ? PRODUCT[v].zh : String(T(PRODUCT[v].zh))) : v;
  if (k === "i:") return INGREDIENTS[v] ? String(T(INGREDIENTS[v].zh)) : v;
  if (k === "d:") return String(T(DO_NOT.find((d) => d.id === v)?.zh || v));
  return v;
}

