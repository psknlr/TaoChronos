// @ts-check
// Can the plan be used together? (docs/clinic.md)  One exposure history for prescriptions, self-selected and OTC
// medicines, herbs, supplements and the food-and-medicine substances of a patient's meals: each product expanded into
// its ingredients and their classes, then checked one by one and as a whole — every combination of the mutually
// exclusive alternatives (an `alt` group) apart.  Amounts are summed only where the ingredient, the unit (mg a day) and
// the route agree and every amount is known; an unknown amount flags a possible duplication and holds the addition until
// someone verifies it.  The review checks what a clinician has entered; it never proposes a medicine or a dose.  When it
// finds nothing it says what it checked, and it always says what it does not.

import { FOODS } from "../diet/medicinal-data.js";
import { CHECKED, INCOMPATIBLE, INGREDIENTS, INTERACTIONS, NOT_CHECKED, PRODUCT } from "./knowledge.js";
import { open } from "./facts.js";

/** @typedef {import("./record.js").Med} Med */
/** @typedef {import("./knowledge.js").State} State */
/** @typedef {import("./knowledge.js").Ref} Ref */
/** @typedef {"block" | "hold" | "caution" | "info"} Severity */
/**
 * A finding of the review: its rule, severity, message (Chinese, with {0}… for its arguments: "i:<ingredient>",
 * "f:<finding>", "n:<number>"), the entries it concerns and the alternatives under which it arises.
 * @typedef {{ id: string, sev: Severity, zh: string, args: string[], meds: string[], src: Ref[], when: string[] }} Problem
 */
/** @typedef {{ ingredient: string, route: string, total: number | null, meds: string[] }} Sum */
/**
 * @typedef {{ problems: Problem[], sums: Sum[], held: string[], nsaidInUse: boolean, checked: string[], notChecked: string, scenarios: number,
 *   together: number }} Review  `together`: the combinations there would have been, when there were too many to check apart (else 0)
 */

const ORDER = { block: 0, hold: 1, caution: 2, info: 3 };
const ACTIVE = new Set(["current", "proposed"]);

/** The classes and ingredients ("i:<id>") of one entry.  @param {Med} m */
export function classesOfMed(m) {
  const out = new Set();
  for (const d of m.items) {
    out.add(`i:${d.ingredient}`);
    for (const c of INGREDIENTS[d.ingredient]?.cls || []) out.add(c);
  }
  return out;
}

/** The classes of everything current or proposed.  @param {Med[]} meds */
export function classesOf(meds) {
  const out = new Set();
  for (const m of meds) if (ACTIVE.has(m.status)) for (const c of classesOfMed(m)) out.add(c);
  return out;
}

/** An entry made from a product template (or a food of the diet's list).  @param {string} product @param {string} id @param {number} now @returns {Med} */
export function medFrom(product, id, now) {
  if (product.startsWith("food:")) {
    const key = product.slice(5);
    const food = /** @type {Record<string, { zh: string }>} */ (FOODS)[key];
    const ing = Object.entries(INGREDIENTS).find(([, x]) => x.food === key)?.[0];
    return { id, product, name: food?.zh || key, items: ing ? [{ ingredient: ing, mg: null }] : [], route: "oral", status: "current", source: "food", alt: "", note: "", known: now };
  }
  const p = PRODUCT[product];
  return { id, product, name: p ? "" : product, items: (p?.items || []).map((i) => ({ ingredient: i, mg: null })), route: p?.route || "oral",
    status: "proposed", source: p?.formula ? "herbal" : "prescription", alt: "", note: "", known: now };
}

/**
 * What the review checks of one entry, apart from any prohibition it finds (the review's C02): `none` — the tables do not
 * hold it and no ingredient of it is known, so nothing of it is checked; `partial` — something of it is not, each gap
 * named; `full` — a product of the tables, each ingredient's daily total checked against its maximum by the route.  The
 * gaps: "product" (not in the tables), "ingredients" (entered by hand: whether they are all of it is not checked),
 * "label" (the product's ingredients vary: only those the tables list are checked), "herb" (no maximum for a Chinese
 * medicinal's amount), "max:<ingredient>" (no daily maximum by this route), "mg:<ingredient>" (its daily amount not
 * entered).
 * @param {Med} m @returns {{ level: "full" | "partial" | "none", gaps: string[] }}
 */
export function coverage(m) {
  const listed = !unlisted(m);
  if (!listed && !m.items.length) return { level: "none", gaps: ["product"] };
  /** @type {string[]} */
  const gaps = listed && m.items.length ? [] : ["ingredients"];
  if (PRODUCT[m.product]?.verify) gaps.push("label");
  for (const x of m.items) {
    const ing = INGREDIENTS[x.ingredient];
    if (!ing) { if (!gaps.includes("ingredients")) gaps.push("ingredients"); }
    else if (ing.herb) { if (!gaps.includes("herb")) gaps.push("herb"); }
    else if (!ing.max?.[m.route]) gaps.push(`max:${x.ingredient}`);
    else if (x.mg === null) gaps.push(`mg:${x.ingredient}`);
  }
  return { level: gaps.length ? "partial" : "full", gaps };
}

/**
 * An entry the tables do not hold — by its name, its ingredients added by hand or none —: checked only by someone who
 * reads its label, and so documented (general.js medicineReferences).  @param {Med} m
 */
export const unlisted = (m) => !PRODUCT[m.product] && !m.product.startsWith("food:");

/** The food-and-medicine substances of the diet's list a patient's meals may hold (药食同源, with the year listed). */
export function foodHerbs() {
  return Object.entries(/** @type {Record<string, { zh: string, homology: string, herb: boolean }>} */ (FOODS))
    .filter(([, f]) => f.herb).map(([key, f]) => ({ key, zh: f.zh, listed: f.homology }));
}

/** Beyond this many combinations of alternatives, they are checked all together instead (stricter, never laxer). */
export const MAX_SCENARIOS = 256;

/**
 * The combinations to check: the entries current or proposed, with one member of each alternative group at a time —
 * every combination, or, past MAX_SCENARIOS of them, every entry together (`together`: how many there would have been).
 * @param {Med[]} meds @returns {{ list: { meds: Med[], when: string[] }[], together: number }}
 */
function scenarios(meds) {
  const active = meds.filter((m) => ACTIVE.has(m.status));
  const fixed = active.filter((m) => !m.alt);
  /** @type {Map<string, Med[]>} */
  const groups = new Map();
  for (const m of active) if (m.alt) groups.set(m.alt, [...(groups.get(m.alt) || []), m]);
  const count = [...groups.values()].reduce((n, g) => n * g.length, 1);
  if (count > MAX_SCENARIOS) return { list: [{ meds: active, when: [] }], together: count };
  /** @type {{ meds: Med[], when: string[] }[]} */
  let out = [{ meds: fixed, when: [] }];
  for (const [, members] of [...groups.entries()].sort()) {
    /** @type {{ meds: Med[], when: string[] }[]} */
    const next = [];
    for (const s of out) for (const m of members) next.push({ meds: [...s.meds, m], when: [...s.when, m.id] });
    out = next;
  }
  return { list: out, together: 0 };
}

/**
 * The review of a plan's medicines against the patient's findings.
 * @param {Med[]} meds @param {Record<string, State>} st @returns {Review}
 */
export function reviewMeds(meds, st) {
  /** @type {Map<string, { p: Problem, at: Set<number> }>} */
  const found = new Map();
  /** @type {Map<string, Sum>} */
  const sums = new Map();
  const { list: all, together } = scenarios(meds);
  all.forEach((sc, i) => {
    /** @type {Map<string, Sum>} */
    const here = new Map();
    for (const p of check(sc.meds, st, here)) {
      const key = `${p.id}|${[...p.meds].sort().join(",")}|${p.args.join(",")}`;
      const had = found.get(key);
      if (had) had.at.add(i);
      else found.set(key, { p: { ...p, when: [] }, at: new Set([i]) });
    }
    // across the alternatives: an unknown amount stays unknown, else the largest total
    for (const [key, s] of here) {
      const had = sums.get(key);
      if (!had) sums.set(key, { ...s, meds: [...s.meds] });
      else {
        had.total = had.total === null || s.total === null ? null : Math.max(had.total, s.total);
        for (const id of s.meds) if (!had.meds.includes(id)) had.meds.push(id);
      }
    }
  });
  // a finding under some combinations only names them (each by the alternatives it takes)
  const problems = [...found.values()].map(({ p, at }) => ({ ...p, when: at.size === all.length ? [] : [...at].map((i) => all[i].when.join("+")) }));
  problems.sort((a, b) => ORDER[a.sev] - ORDER[b.sev] || a.id.localeCompare(b.id));
  const proposed = new Set(meds.filter((m) => m.status === "proposed").map((m) => m.id));
  const held = [...new Set(problems.filter((p) => p.sev === "block" || p.sev === "hold").flatMap((p) => p.meds.filter((id) => proposed.has(id))))];
  const nsaidInUse = meds.some((m) => m.status === "current" && classesOfMed(m).has("nsaid"));
  return { problems, sums: [...sums.values()], held, nsaidInUse, checked: CHECKED, notChecked: NOT_CHECKED, scenarios: all.length, together };
}

/**
 * Whether a pregnancy may be and is not ruled out: not known to be a man, not known to be 56 or older.  An age of 45 does
 * not rule it out (pregnancies after 44 occur; contraception is advised to 55).  @param {Record<string, State>} st
 */
const pregnancyPossible = (st) => st.female !== "absent" && st.age_56 !== "present" && open(st, "pregnancy");

/** @param {Med[]} meds @param {Record<string, State>} st @param {Map<string, Sum>} sums @returns {Omit<Problem, "when">[]} */
function check(meds, st, sums) {
  /** @type {Omit<Problem, "when">[]} */
  const out = [];
  const anyProposed = (/** @type {Med[]} */ ms) => ms.some((m) => m.status === "proposed");
  const sev = (/** @type {Med[]} */ ms, /** @type {Severity} */ ifProposed, /** @type {Severity} */ otherwise) => (anyProposed(ms) ? ifProposed : otherwise);
  const systemic = meds.filter((m) => m.route === "oral");

  // the same ingredient in more than one entry: summed only where the route agrees and every amount is known
  /** @type {Map<string, Med[]>} */
  const byIngredient = new Map();
  for (const m of meds) for (const d of m.items) {
    const had = byIngredient.get(d.ingredient) || [];
    if (!had.includes(m)) byIngredient.set(d.ingredient, [...had, m]);
  }
  for (const [ing, ms] of byIngredient) {
    /** @type {Map<string, Med[]>} */
    const routes = new Map();
    for (const m of ms) routes.set(m.route, [...(routes.get(m.route) || []), m]);
    for (const [route, rm] of routes) {
      // an entry's amount of it: every item of it in the entry together, unknown if any is
      const amounts = rm.map((m) => m.items.filter((d) => d.ingredient === ing).reduce((/** @type {number | null} */ s, d) => (s === null || d.mg === null ? null : s + d.mg), 0));
      const known = amounts.every((a) => a !== null);
      const total = known ? amounts.reduce((s, a) => s + /** @type {number} */ (a), 0) : null;
      sums.set(`${ing}|${route}`, { ingredient: ing, route, total, meds: rm.map((m) => m.id) });
      const max = INGREDIENTS[ing]?.max?.[route];
      if (total !== null && max && total > max) {
        out.push({ id: "over_max", sev: "block", zh: "{0}每日总量 {1} mg，超过成人上限 {2} mg", args: [`i:${ing}`, `n:${total}`, `n:${max}`], meds: rm.map((m) => m.id), src: [["label", ""]] });
      }
      if (rm.length < 2) continue;
      if (!known) out.push({ id: "possible_duplicate", sev: sev(rm, "hold", "caution"), zh: "可能重复：{0}见于多个产品，含量不明；核实前暂缓新增", args: [`i:${ing}`], meds: rm.map((m) => m.id), src: [["label", ""]] });
      else out.push({ id: "duplicate", sev: sev(rm, "caution", "info"), zh: "{0}见于多个产品：合计每日 {1} mg", args: [`i:${ing}`, `n:${total}`], meds: rm.map((m) => m.id), src: [["label", ""]] });
    }
    if (routes.size > 1) out.push({ id: "two_routes", sev: "info", zh: "{0}同时外用与口服：分别计量，不相加", args: [`i:${ing}`], meds: ms.map((m) => m.id), src: [["label", ""]] });
  }

  // two systemic NSAIDs of different ingredients
  const nsaids = systemic.filter((m) => classesOfMed(m).has("nsaid"));
  const nsaidIngredients = new Set(nsaids.flatMap((m) => m.items.filter((d) => INGREDIENTS[d.ingredient]?.cls.includes("nsaid")).map((d) => d.ingredient)));
  if (nsaids.length > 1 && nsaidIngredients.size > 1) {
    out.push({ id: "two_nsaids", sev: sev(nsaids, "hold", "caution"), zh: "同时使用两种全身用 NSAID：不良反应增加而疗效不增加", args: [], meds: nsaids.map((m) => m.id), src: [["nsaid_label", ""]] });
  }

  // interactions between classes, and between a class and a finding
  for (const rule of INTERACTIONS) {
    // NSAID interactions: systemic exposure — but an allergy, or a pregnancy (the labels of topical NSAIDs warn in it too), by every route
    const pool = rule.a === "nsaid" && rule.id !== "nsaid_allergy" && rule.id !== "nsaid_pregnancy" ? systemic : meds;
    const withA = pool.filter((m) => classesOfMed(m).has(rule.a));
    if (!withA.length) continue;
    if (rule.finding) {
      if (st[rule.finding] === "present") out.push({ id: rule.id, sev: rule.sev, zh: rule.zh, args: [], meds: withA.map((m) => m.id), src: rule.src });
      continue;
    }
    if (!rule.b) {
      out.push({ id: rule.id, sev: rule.sev, zh: rule.zh, args: [], meds: withA.map((m) => m.id), src: rule.src });
      continue;
    }
    const b = /** @type {string} */ (rule.b);
    const withB = meds.filter((m) => classesOfMed(m).has(b));
    const pairs = withA.flatMap((x) => withB.filter((y) => y.id !== x.id).map((y) => [x, y]));
    if (pairs.length) {
      const ms = [...new Set(pairs.flat())];
      out.push({ id: rule.id, sev: rule.sev === "hold" ? sev(ms, "hold", "caution") : rule.sev, zh: rule.zh, args: [], meds: ms.map((m) => m.id), src: rule.src });
    }
  }

  // 十八反
  const holding = (/** @type {string} */ ing) => meds.filter((m) => m.items.some((d) => d.ingredient === ing));
  for (const [x, ys] of INCOMPATIBLE) {
    const mx = holding(/** @type {string} */ (x));
    if (!mx.length) continue;
    for (const y of /** @type {string[]} */ (ys)) {
      const my = holding(y);
      if (my.length) out.push({ id: "incompatible", sev: "hold", zh: "{0}与{1}不宜同用（十八反）", args: [`i:${x}`, `i:${y}`], meds: [...new Set([...mx, ...my])].map((m) => m.id), src: [["cn_pharm", ""]] });
    }
  }

  // a substance of the meals that is also in a formula or a product: the meal falls back to ordinary food
  for (const f of meds.filter((m) => m.source === "food")) {
    for (const d of f.items) {
      const also = meds.filter((m) => m.source !== "food" && m.items.some((e) => e.ingredient === d.ingredient));
      if (also.length) out.push({ id: "food_overlap", sev: "caution", zh: "药膳中的{0}也在方药中：用量不清时只用普通饮食", args: [`i:${d.ingredient}`], meds: [f.id, ...also.map((m) => m.id)], src: [["cn_food", ""]] });
    }
  }

  // a proposed medicine: what must be known first — for an NSAID taken by mouth, the kidneys, the stomach, an allergy and
  // a pregnancy that may be; for one on the skin, the allergy
  const proposedNsaids = systemic.filter((m) => m.status === "proposed" && classesOfMed(m).has("nsaid"));
  if (proposedNsaids.length) {
    const missing = ["ckd", "gi_bleed_history", "allergy_nsaid"].filter((id) => open(st, id));
    if (pregnancyPossible(st)) missing.push("pregnancy");
    if (missing.length) out.push({ id: "prerequisites", sev: "hold", zh: "拟用 NSAID 前须知道：{0}", args: missing.map((id) => `f:${id}`), meds: proposedNsaids.map((m) => m.id), src: [["ng226", "1.4.4"]] });
  }
  // on the skin: the allergy, and a pregnancy that may be — its label warns in pregnancy too (the review's C03)
  const proposedTopical = meds.filter((m) => m.route !== "oral" && m.status === "proposed" && classesOfMed(m).has("nsaid"));
  const topicalMissing = [...(open(st, "allergy_nsaid") ? ["allergy_nsaid"] : []), ...(pregnancyPossible(st) ? ["pregnancy"] : [])];
  if (proposedTopical.length && topicalMissing.length) {
    out.push({ id: "prerequisites", sev: "hold", zh: "拟用 NSAID 前须知道：{0}", args: topicalMissing.map((id) => `f:${id}`), meds: proposedTopical.map((m) => m.id), src: [["ng226", "1.4.4"], ["nsaid_label", ""]] });
  }
  // a formula or Chinese medicinal proposed in pregnancy, or while a pregnancy may be: held for the pharmacopoeia's
  // cautions and a specialist's view, as an NSAID is — known by what it is (a formula, or a medicinal in it), whatever
  // source the form says
  const herbal = meds.filter((m) => m.status === "proposed" && (PRODUCT[m.product]?.formula || m.items.some((d) => INGREDIENTS[d.ingredient]?.herb)));
  if (herbal.length && st.pregnancy === "present") {
    out.push({ id: "herbal_pregnancy", sev: "hold", zh: "妊娠或可能妊娠：中药方剂须按药典【注意】与专科意见核对", args: [], meds: herbal.map((m) => m.id), src: [["cn_pharm", ""]] });
  } else if (herbal.length && pregnancyPossible(st)) {
    out.push({ id: "prerequisites", sev: "hold", zh: "拟用中药方剂前须知道：{0}", args: ["f:pregnancy"], meds: herbal.map((m) => m.id), src: [["cn_pharm", ""]] });
  }
  const proposed = meds.filter((m) => m.status === "proposed");
  if (proposed.length && st.meds_reconciled !== "present") {
    out.push({ id: "unreconciled", sev: "hold", zh: "自行用药尚未核对，清单可能不完整：暂缓拟用药物", args: [], meds: proposed.map((m) => m.id), src: [["ng226", "1.4.4"]] });
  }
  for (const m of meds) if (PRODUCT[m.product]?.verify) out.push({ id: "verify_label", sev: "info", zh: "成分与含量以说明书为准：请核对实物包装", args: [], meds: [m.id], src: [["label", ""]] });
  return out;
}
