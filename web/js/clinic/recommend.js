// @ts-check
// What the symptoms suggest a physician might select (docs/clinic.md, click to select) — shown once their own plan is
// frozen, never a prescription and never with an amount (互联网诊疗监管细则（试行）第二十一条):
//   * the pathway's medicines, each in its tier (engine.js), with the products a physician may enter for it;
//   * the formulas recorded for the traditional patterns the observations support (knowledge.js FORMULAS), ranked by how
//     well the patient's findings fit the pattern and the passage the formula rests on — none while something urgent is
//     met or the reading is unresolved (too few observations, or cold and heat both supported);
//   * the cases worth reading (cases.js), with what they share with this patient.
// Each product and formula is checked by the medication review (medication.js) as though it were proposed now, so what
// would be held or contraindicated says so before anyone selects it.  Nothing is added until the physician clicks; what
// is added is a proposal, which the review checks again and the decision signs.

import { ACTION, ACTION_PRODUCTS, FORMULAS } from "./knowledge.js";
import { medFrom, reviewMeds } from "./medication.js";

/** @typedef {import("./record.js").Encounter} Encounter */
/** @typedef {import("./medication.js").Problem} Problem */
/** @typedef {import("./knowledge.js").State} State */
/** @typedef {"optional" | "pending" | "prohibited"} Standing  what the review says of a product proposed now: nothing that holds it, a hold, a block */
/**
 * A formula as a candidate: the pattern it is recorded for and the findings supporting it, the findings its passage
 * describes that this patient has (fit), its source, its cautions, whether it is already proposed, and the review's word.
 * @typedef {{ id: string, product: string, pattern: string, support: string[], fit: string[], book: string, pid: string, place: string,
 *   quote: string, cautions: string[], selected: boolean, score: number, standing: Standing, problems: Problem[] }} FormulaCandidate
 */

const TRIAL = "__trial";
const ORDER = { optional: 0, pending: 1, prohibited: 2 };

/**
 * What the medication review would say of a product proposed now, beside everything current or proposed.
 * @param {Encounter} rec @param {Record<string, State>} st @param {string} product
 * @returns {{ standing: Standing, problems: Problem[] }}
 */
export function trial(rec, st, product) {
  const r = reviewMeds([...rec.meds, medFrom(product, TRIAL, 0)], st);
  const problems = r.problems.filter((p) => p.meds.includes(TRIAL));
  /** @type {Standing} */
  const standing = problems.some((p) => p.sev === "block") ? "prohibited" : problems.some((p) => p.sev === "hold") ? "pending" : "optional";
  return { standing, problems };
}

/**
 * The candidates for an encounter, from its support (engine.js).
 * @param {Encounter} rec @param {ReturnType<typeof import("./engine.js").support>} s
 */
export function recommend(rec, s) {
  const st = s.states;
  const urgent = s.urgent.met.length > 0;
  const selected = (/** @type {string} */ product) => rec.meds.some((m) => m.product === product && m.status !== "stopped");
  const products = /** @type {Record<string, string[]>} */ (ACTION_PRODUCTS);

  // the pathway's medicines (and the injection), each as the engine placed it
  const drugs = s.candidates.filter((c) => c.tier !== "none" && (products[c.id] || ACTION[c.id].tags.includes("injection")))
    .map((c) => ({ id: c.id, tier: c.tier, reasons: c.reasons, B: c.B, inPlan: c.inPlan, src: ACTION[c.id].src,
      products: (products[c.id] || []).map((id) => ({ id, selected: selected(id), ...trial(rec, st, id) })) }));

  // the formulas of the patterns the observations support, while nothing urgent is met and the reading is resolved
  /** @type {FormulaCandidate[]} */
  const formulas = [];
  if (!urgent && !s.tcm.unresolved) {
    for (const p of s.tcm.list.filter((x) => x.status === "supported")) {
      for (const f of FORMULAS.filter((x) => x.patterns.includes(p.id))) {
        if (formulas.some((x) => x.id === f.id)) continue;
        const fit = f.fit.filter((id) => st[id] === "present");
        formulas.push({ id: f.id, product: f.product, pattern: p.id, support: p.support, fit, book: f.book, pid: f.pid, place: f.place,
          quote: f.quote, cautions: f.cautions, selected: selected(f.product), score: p.support.length * 2 + fit.length, ...trial(rec, st, f.product) });
      }
    }
    // what the review would not hold first, then the closer fit, then the fewer cautions
    formulas.sort((a, b) => ORDER[a.standing] - ORDER[b.standing] || b.score - a.score || a.problems.length - b.problems.length || a.id.localeCompare(b.id));
  }

  // the cases: the similar ones, and one that contradicts this patient at the same site (with what to ask)
  /** @type {{ card: any, kind: "similar" | "compare", ask: string }[]} */
  const cases = [];
  if (s.cases) {
    for (const c of s.cases.similar.slice(0, 3)) cases.push({ card: c, kind: "similar", ask: "" });
    const contra = s.cases.compare.find((x) => x.kind === "contradiction");
    if (contra) cases.push({ card: contra.card, kind: "compare", ask: contra.ask });
  }

  return { urgent, drugs, formulas, cases, unresolved: urgent ? "urgent" : s.tcm.unresolved ? s.tcm.why : "" };
}
