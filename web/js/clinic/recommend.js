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

import { ACTION, ACTION_PRODUCTS, FORMULAS, REVIEW_BY } from "./knowledge.js";
import { medFrom, reviewMeds } from "./medication.js";

/** @typedef {import("./record.js").Encounter} Encounter */
/** @typedef {import("./medication.js").Problem} Problem */
/** @typedef {import("./knowledge.js").State} State */
/** @typedef {"optional" | "pending" | "prohibited"} Standing  what the review says of a product proposed now: nothing that holds it, a hold, a block */
/**
 * A formula as a candidate: the pattern it is recorded for and the findings supporting it, the findings its passage
 * describes that this patient has (fit), its source, its cautions, whether it is already proposed, and the review's word.
 * @typedef {{ id: string, product: string, pattern: string, support: string[], fit: string[], book: string, pid: string, place: string,
 *   quote: string, composition: string[], dosage: [string, string][], cautions: string[], selected: boolean, entered: string, score: number,
 *   standing: Standing, problems: Problem[] }} FormulaCandidate  `dosage`: the amounts its source records — history, never a modern dose
 */

const TRIAL = "__trial";
const ORDER = { optional: 0, pending: 1, prohibited: 2 };

/** A selection's entry: its id marks it as clicked from the candidates (what a click may take back). */
export const SELECTED = "sel_";

/**
 * What the medication review would say of a product proposed now, beside everything current or proposed — in place of
 * any entry of the same product already there, so it is not counted twice; past the tables' review date, held.
 * @param {Encounter} rec @param {Record<string, State>} st @param {string} product @param {string} [lapsed] the date the tables lapsed, if they have
 * @returns {{ standing: Standing, problems: Problem[] }}
 */
export function trial(rec, st, product, lapsed = "") {
  const r = reviewMeds([...rec.meds.filter((m) => m.product !== product), medFrom(product, TRIAL, 0)], st);
  const problems = r.problems.filter((p) => p.meds.includes(TRIAL));
  if (lapsed) problems.push({ id: "lapsed", sev: "hold", zh: "规则已过复核期（{0}），须重新核对来源", args: [`t:${lapsed}`], meds: [TRIAL], src: [], when: [] });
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
  // routine care closed (gate.js): nothing to select — no medicine, no formula
  const closed = urgent || !s.gate.routine;
  const lapsedBy = s.knowledge?.expired ? s.knowledge.lapsed?.[0]?.by || REVIEW_BY : "";
  const lapsed = Boolean(lapsedBy);
  const live = rec.meds.filter((m) => m.status !== "stopped");
  // selected: clicked from the candidates; entered: the patient's own entry, or the clinician's (current or proposed)
  const selected = (/** @type {string} */ product) => live.some((m) => m.product === product && m.id.startsWith(SELECTED));
  const entered = (/** @type {string} */ product) => live.find((m) => m.product === product && !m.id.startsWith(SELECTED))?.status || "";
  const products = /** @type {Record<string, string[]>} */ (ACTION_PRODUCTS);

  // the pathway's medicines (and the injection), each as the engine placed it — none while something urgent is met
  const drugs = closed ? [] : s.candidates.filter((c) => c.tier !== "none" && (products[c.id] || ACTION[c.id].tags.includes("injection")))
    .map((c) => ({ id: c.id, tier: c.tier, reasons: c.reasons, B: c.B, inPlan: c.inPlan, src: ACTION[c.id].src,
      products: (products[c.id] || []).map((id) => ({ id, selected: selected(id), entered: entered(id), ...trial(rec, st, id, lapsedBy) })) }));

  // the formulas of the patterns the observations support, while nothing urgent is met and the reading is resolved
  /** @type {FormulaCandidate[]} */
  const formulas = [];
  if (!closed && !s.tcm.unresolved) {
    for (const p of s.tcm.list.filter((x) => x.status === "supported")) {
      for (const f of FORMULAS.filter((x) => x.patterns.includes(p.id))) {
        if (formulas.some((x) => x.id === f.id)) continue;
        const fit = f.fit.filter((id) => st[id] === "present");
        // a formula is offered on its own passage's features, not on its pattern alone: none present, none offered
        if (!fit.length) continue;
        formulas.push({ id: f.id, product: f.product, pattern: p.id, support: p.support, fit, book: f.book, pid: f.pid, place: f.place,
          quote: f.quote, composition: f.composition, dosage: f.dosage, cautions: f.cautions, selected: selected(f.product), entered: entered(f.product),
          score: p.support.length * 2 + fit.length, ...trial(rec, st, f.product, lapsedBy) });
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

  return { urgent, lapsed, drugs, formulas, cases, unresolved: urgent ? "urgent" : closed ? s.gate.why : s.tcm.unresolved ? s.tcm.why : "" };
}
