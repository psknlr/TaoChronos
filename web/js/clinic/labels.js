// @ts-check
// TaoClin's words on the page (docs/clinic.md).  The decision tables are written in Chinese and shown through the
// dictionaries (every string the page shows of them is a key of the English one, tests/clinic); herbs, formulas,
// physicians and books are proper nouns, shown in Chinese with their romanisation on a page in another language; a
// food of the diet's list by the name the diet gives it.  A message's arguments — "f:<finding>", "a:<action>",
// "i:<ingredient>", "n:<number>", "t:<text>" — are filled in after the message is translated, several of them for one
// placeholder as a list in the page's language.

import { LANG, LOCALE, T } from "../i18n.js";
import { FOODS } from "../diet/medicinal-data.js";
import { ACTION, APPROACHES, BOOKS, DONOT, FINDING, GOALS, HISTORICAL, INGREDIENTS, PEOPLE, PRODUCT, SOURCES, URGENT } from "./knowledge.js";
import { RED_FLAGS, UNIVERSAL, UNIVERSAL_SOURCES } from "./universal.js";
import { NEWS2_RULES } from "./triage.js";
import { SPECIALTIES } from "./specialties.js";
import { SPECIALTY_SOURCES, specialtyFlag, specialtyRule } from "./specialty.js";
import { coverage } from "./medication.js";

const FLAG = Object.fromEntries(RED_FLAGS.filter((f) => f.zh).map((f) => [f.id, f.zh]));

/** @typedef {import("./knowledge.js").Ref} Ref */
/** @typedef {import("./record.js").Med} Med */

/** Whether the page reads Chinese characters as its own (its proper nouns need no romanisation). */
export const HAN = LANG === "zh" || LANG === "zh-Hant";

/** A Chinese name in the page's own characters: its Traditional form on a Traditional Chinese page.  @param {string} zh */
const hanzi = (zh) => (LANG === "zh-Hant" ? T(zh) : zh);

/**
 * A proper noun: Chinese, with its romanisation on a page in another language.
 * @param {string} zh @param {string} latin @param {(s: string) => string} [wrap] how it is written, e.g. a title in 《》
 */
export const proper = (zh, latin, wrap = (s) => s) => (HAN ? wrap(hanzi(zh)) : latin ? `${wrap(zh)} (${latin})` : wrap(zh));

/** Items joined as the page's language joins them.  @param {string[]} items @param {"conjunction" | "disjunction"} [type] */
export function joined(items, type = "conjunction") {
  if (items.length < 2) return items.join("");
  try { return new Intl.ListFormat(LOCALE, { style: "short", type }).format(items); } catch { return items.join(HAN ? "、" : ", "); }
}

/** A number as the page writes it.  @param {number} n @param {number} [digits] */
export const num = (n, digits = 0) => Number(n).toLocaleString(LOCALE, { maximumFractionDigits: digits, minimumFractionDigits: digits });

// an age threshold a rule reads (specialty.js ageStates): known from the recorded age, never answered on its own
const AGE_ID = /^age_(\d+)$/;
/** @param {string} id */
export const findingName = (id) => (FINDING[id] ? T(FINDING[id].zh) : FLAG[id] ? T(FLAG[id]) : specialtyFlag(id) ? T(specialtyFlag(id))
  : AGE_ID.test(id) ? fill(T("年龄 ≥ {0} 岁"), /** @type {RegExpExecArray} */ (AGE_ID.exec(id))[1]) : id);
/** @type {Record<string, { zh: string, act: string, src: [string, string][], quote?: string }>} */
const RULES = Object.fromEntries([...URGENT.map((u) => [u.id, u]), ...UNIVERSAL.map((u) => [u.id, u]),
  ...Object.entries(NEWS2_RULES).map(([id, x]) => [id, { id, ...x }])]);
/**
 * An urgent rule, whatever table holds it — the knee pathway's, the universal screen's, NEWS2's or a specialty's (gate.js
 * reports them together): its name, what to do, its sources and, where kept, the source's words.
 * @param {string} id @returns {{ zh: string, act: string, src: [string, string][], quote?: string }}
 */
export const ruleOf = (id) => RULES[id] || specialtyRule(id) || { zh: id, act: "", src: [] };

/** A specialty by its id.  @param {string} id */
export const specialtyName = (id) => { const x = SPECIALTIES.find((y) => y.id === id); return x ? T(x.zh) : id; };
/** An action of the pathway, or one it does not offer.  @param {string} id */
export const actionName = (id) => { const a = ACTION[id] || DONOT[id]; return a ? T(a.zh) : id; };
/** @param {string} id */
export const goalName = (id) => { const g = GOALS.find(([k]) => k === id); return g ? T(g[1]) : id; };
/** @param {string} id */
export function ingredientName(id) {
  const x = INGREDIENTS[id];
  if (!x) return id;
  return x.herb ? proper(x.zh, x.herb) : T(x.zh);
}
/**
 * What the review checked of an entry, in words: its level, and each gap (medication.js coverage).
 * @param {Med} m @returns {{ level: "full" | "partial" | "none", label: string, gaps: string[] }}
 */
export function coverageText(m) {
  const c = coverage(m);
  const label = { full: T("核查：完整"), partial: T("核查：部分"), none: T("核查：未覆盖") }[c.level];
  const gaps = c.gaps.map((g) => {
    if (g === "product") return T("本表未收此药：成分、相互作用与每日总量均未核对");
    if (g === "ingredients") return T("成分为手填：是否齐全未核对");
    if (g === "label") return T("成分以说明书为准：只核对了表中列出的成分");
    if (g === "herb") return T("中药的用量：本表没有上限，未核对");
    const [k, ing] = g.split(":");
    return fill(k === "max" ? T("{0}：本表没有此途径的每日上限，未核对每日总量") : T("{0}：每日量未填，未核对每日总量"), ingredientName(ing));
  });
  return { level: c.level, label, gaps };
}

/** An entry of the medication list: its product, a food of the diet's list, or the name a clinician typed.  @param {{ product: string, name: string }} m */
export function medName(m) {
  if (m.product.startsWith("food:")) {
    const f = /** @type {Record<string, { zh: string, en: string }>} */ (FOODS)[m.product.slice(5)];
    return f ? (HAN ? hanzi(f.zh) : f.en) : m.name;
  }
  const p = PRODUCT[m.product];
  if (!p) return m.name || "—";
  return p.formula ? proper(p.zh, p.formula) : T(p.zh);
}
/** @param {string} id */
export const personName = (id) => (PEOPLE[id] ? proper(PEOPLE[id].zh, PEOPLE[id].latin) : id);
/** @param {string} id */
export const eraName = (id) => (PEOPLE[id] ? T(PEOPLE[id].era) : "");
/** @param {string} id */
export const bookName = (id) => (BOOKS[id] ? proper(BOOKS[id].zh, BOOKS[id].latin, (s) => `《${s}》`) : id);
/** @param {string} id */
export const historicalName = (id) => (HISTORICAL[id] ? T(HISTORICAL[id].zh) : id);
/** @param {string} id */
export const approachName = (id) => (APPROACHES[id] ? T(APPROACHES[id]) : "");

/** A source and the place in it, as a clinician would look it up.  @param {Ref} r */
export function refText([id, where]) {
  const s = /** @type {{ cite: string, en?: string } | undefined} */ (SOURCES[id] || UNIVERSAL_SOURCES[id] || SPECIALTY_SOURCES[id]);
  if (!s) return id;
  const name = HAN || !s.en ? s.cite : s.en;
  return where ? `${name} ${where}` : name;
}
/** Several sources.  @param {Ref[]} refs */
export const refsText = (refs) => refs.map(refText).join("; ");
/** A source's link, if it has one.  @param {Ref} r */
export const refUrl = ([id]) => SOURCES[id]?.url || UNIVERSAL_SOURCES[id]?.url || SPECIALTY_SOURCES[id]?.url || "";

/** An argument of a message.  @param {string} arg */
export function argText(arg) {
  const k = arg.slice(0, 2), v = arg.slice(2);
  if (k === "f:") return findingName(v);
  if (k === "a:") return actionName(v);
  if (k === "i:") return ingredientName(v);
  if (k === "p:") return medName({ product: v, name: v });
  if (k === "n:") return num(Number(v));
  if (k === "t:") return v;
  if (k === "r:") { const r = ruleOf(v); return r.zh !== v ? T(r.zh) : v; }
  return arg;
}

/**
 * A message in the page's language with its arguments: each in its own placeholder, or — a message with one placeholder
 * and several arguments — all of them in it, as a list.
 * @param {string} zh @param {string[]} [args]
 */
export function message(zh, args = []) {
  const text = /** @type {string} */ (T(zh));
  const values = args.map(argText);
  const slots = new Set([...text.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1])));
  if (slots.size === 1 && slots.has(0) && values.length > 1) return text.replace(/\{0\}/g, joined(values));
  return text.replace(/\{(\d+)\}/g, (m, i) => (Number(i) < values.length ? values[Number(i)] : m));
}

/** Fill a translated template's {0}… (T leaves them on the Chinese page).  @param {string} text @param {...(string | number)} values */
export const fill = (text, ...values) => text.replace(/\{(\d+)\}/g, (/** @type {string} */ m, /** @type {string} */ i) => (Number(i) < values.length ? String(values[Number(i)]) : m));

/** A time as the page writes it.  @param {number} t */
export const when = (t) => (t ? new Date(t).toLocaleString(LOCALE, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
/** A day as the page writes it.  @param {number} t */
export const day = (t) => (t ? new Date(t).toLocaleDateString(LOCALE, { year: "numeric", month: "short", day: "numeric" }) : "");
