// @ts-check
// A recommended treatment plan, drafted from what is already decided (docs/clinic.md, quick mode): the engine's tiers,
// the one reminder, the candidates (recommend.js) and the cases (cases.js) — retrieval and matching over the pathway's
// rules, the formulas of the supported pattern and the historical cases, with no model.  Its parts: the pathway's
// required items and the checks indicated; the reminder; the first-line medicine's first product that nothing holds
// (when pain is a goal or a finding); the formula of the supported pattern that nothing holds, with the amounts its source
// records as history; what must be verified before more can be offered; and the cases most alike.  While something
// urgent is met there is no routine plan, only the urgent step; while an urgent rule is not yet ruled out, none either,
// only its questions.  A draft for the physician to adopt, change and sign — never signed by itself, never a
// prescription, never a modern dose.

/** @typedef {import("./record.js").Encounter} Encounter */
/** @typedef {ReturnType<typeof import("./recommend.js").recommend>} Candidates */

/**
 * @param {Encounter} rec @param {any} s the support (engine.js) @param {Candidates} rx the candidates (recommend.js)
 * @returns {{ urgent: boolean, waiting: string[], actions: string[], prompt: string, products: { product: string, action: string }[],
 *   formula: Candidates["formulas"][number] | null, verify: { id: string, reasons: { zh: string, args: string[] }[], missing: string[] }[],
 *   ask: string[], cases: Candidates["cases"], why: string, outcomes: { n: number, recovered: number, other: number, unknown: number } }}
 *   `why`: why routine care is closed (gate.js), or ""; `outcomes`: how the similar cases ended — every one of them, the
 *   failures and the unknown beside the recoveries the references are drawn from (the review: the denominator, against a
 *   selection that favours recovery)
 */
export function draftPlan(rec, s, rx) {
  const none = { actions: [], prompt: "", products: [], formula: null, verify: [], ask: [], cases: [], why: "", outcomes: { n: 0, recovered: 0, other: 0, unknown: 0 } };
  if (s.urgent.met.length || rx.urgent) return { urgent: true, waiting: [], ...none, why: "urgent" };
  // routine care closed (gate.js): an urgent rule not yet ruled out, the red-flag screen not complete, or a patient the
  // pathway is not for — no routine plan, only what clarifies
  if (!s.gate.routine) {
    const urgentPending = s.urgent.pending.filter((/** @type {any} */ u) => !u.level || u.level === "emergency" || u.level === "urgent");
    return { urgent: false, waiting: urgentPending.map((/** @type {any} */ u) => u.id), ...none, why: s.gate.why,
      ask: [...new Set([...urgentPending.flatMap((/** @type {any} */ u) => u.waits), ...(s.gate.why === "screen" ? s.gate.tri.unscreened : [])])] };
  }
  const st = s.states;
  // the pathway: what is required here (a check only once indicated), and the one reminder
  const required = s.candidates.filter((/** @type {any} */ c) => c.tier === "required").map((/** @type {any} */ c) => c.id);
  const prompt = s.prompt.pick?.id || "";
  const actions = [...new Set([...rec.plan.actions.filter((id) => s.candidates.some((/** @type {any} */ c) => c.id === id && (c.tier === "required" || c.tier === "optional"))),
    ...required, ...(prompt ? [prompt] : [])])];
  // the first-line medicine, where pain is a goal or a finding: the first product nothing holds, of the first medicine
  // the pathway offers here (topical before oral); the second line and the injection are never drafted.  One NSAID at
  // most: the topical one already selected, if there is one; none while another NSAID is entered or selected
  /** @type {{ product: string, action: string }[]} */
  const products = [];
  const pain = rec.goals.includes("pain") || st.activity_pain === "present" || st.night_pain === "present";
  const first = rx.drugs.find((d) => d.id === "topical_nsaid");
  const oral = rx.drugs.find((d) => d.id === "oral_nsaid")?.products || [];
  if (pain && first && (first.tier === "optional" || first.tier === "required")
    && ![...first.products, ...oral].some((x) => x.entered) && !oral.some((x) => x.selected)) {
    const p = first.products.find((x) => x.selected && x.standing === "optional")
      || (first.products.some((x) => x.selected) ? undefined : first.products.find((x) => x.standing === "optional"));
    if (p) products.push({ product: p.id, action: first.id });
  }
  // the formula of the supported pattern that nothing holds, the closest fit first (recommend.js orders them so): the one
  // already selected, if there is one; none while a formula is the patient's or the clinician's own entry
  const fits = rx.formulas.filter((f) => f.standing === "optional");
  const formula = rx.formulas.some((f) => f.entered) ? null
    : fits.find((f) => f.selected) || (rx.formulas.some((f) => f.selected) ? null : fits[0] || null);
  // what waits on a fact or a check before it can be offered
  /** @type {{ id: string, reasons: { zh: string, args: string[] }[], missing: string[] }[]} */
  const verify = s.candidates.filter((/** @type {any} */ c) => c.tier === "pending" && (c.kind === "required" || c.id === "topical_nsaid"))
    .map((/** @type {any} */ c) => ({ id: c.id, reasons: c.reasons, missing: c.missing }));
  // the facts those wait on, to answer in place (a quick selection marks only what is present)
  const ask = [...new Set(verify.flatMap((v) => v.missing))];
  // reference cases: similar ones the source records as recovered, without harm, a toxic medicinal or a banned one (the
  // others stay in the cases panel, for what they teach)
  const cases = rx.cases.filter((x) => x.kind === "similar" && x.card.outcome === "recovered" && !x.card.flags.some((/** @type {string} */ f) => ["harm", "toxic", "banned"].includes(f)))
    .slice(0, 2);
  const similar = rx.cases.filter((x) => x.kind === "similar");
  const outcomes = { n: similar.length, recovered: similar.filter((x) => x.card.outcome === "recovered").length,
    other: similar.filter((x) => x.card.outcome !== "recovered" && x.card.outcome !== "unknown").length, unknown: similar.filter((x) => x.card.outcome === "unknown").length };
  return { urgent: false, waiting: [], actions, prompt, products, formula, verify, ask, cases, why: "", outcomes };
}
