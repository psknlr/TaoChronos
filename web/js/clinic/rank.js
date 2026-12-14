// @ts-check
// When is an option worth showing, and is one missing from the plan worth a reminder? (docs/clinic.md)
//
// Every action of the pathway is placed in a tier before anything is ranked: urgent findings suppress the routine ones;
// an action is held while a fact it needs is unknown (never imputed), while a rule has lapsed or the medicines conflict;
// prohibited for this patient when a contraindication holds; otherwise required (an essential reminder when the plan
// lacks it) or optional.  Within a tier,
//     B = clip(0.35E + 0.30F + 0.20P + 0.15A − 0.25U, 0, 1)
// ranks the actions (no probability).  At most one optional action missing from the initial plan is offered as a
// reminder, and only with a patient-specific trigger, low risk and an unmet need:
//     T = 0.45B + 0.25G + 0.20D + 0.10R,   B ≥ 0.65, G ≥ 0.50, D ≥ 0.40, T ≥ 0.68
// where G is how much more of the patient's goals it serves than the plan does, D how unlike the planned actions it is
// (one minus the largest Jaccard similarity of their tags), and R how seldom it is documented: an action counts as
// infrequently documented only with n ≥ 50 eligible opportunities and a one-sided 95% Wilson upper bound H < 0.15
// (R = 1 − H/0.15); sparse or unreliable records cannot qualify, and the reminder then abstains.  The frequency term can
// be switched off (an ablation): T is then (0.45B + 0.25G + 0.20D)/0.90 and no frequency is required.

/** @typedef {import("./knowledge.js").Action} Action */
/** @typedef {import("./record.js").Encounter} Encounter */
/** @typedef {import("./record.js").Denominator} Denominator */

export const B_WEIGHTS = { E: 0.35, F: 0.3, P: 0.2, A: 0.15, U: 0.25 };
export const T_WEIGHTS = { B: 0.45, G: 0.25, D: 0.2, R: 0.1 };
export const PROMPT_MIN = { B: 0.65, G: 0.5, D: 0.4, T: 0.68 };
export const FREQUENCY = { n: 50, H: 0.15, z: 1.6448536269514722, days: 365, incomplete: 0.1 };

export const clip = (/** @type {number} */ x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const round3 = (/** @type {number} */ x) => Math.round(x * 1000) / 1000;

/** B, from its parts.  @param {{ E: number, F: number, P: number, A: number, U: number }} p */
export const benefit = (p) => clip(B_WEIGHTS.E * p.E + B_WEIGHTS.F * p.F + B_WEIGHTS.P * p.P + B_WEIGHTS.A * p.A - B_WEIGHTS.U * p.U);

/** T, from B, G, D and R; without the frequency term when `rarity` is off.  @param {{ B: number, G: number, D: number, R: number }} p @param {boolean} [rarity] */
export function total(p, rarity = true) {
  const base = T_WEIGHTS.B * p.B + T_WEIGHTS.G * p.G + T_WEIGHTS.D * p.D;
  return rarity ? clip(base + T_WEIGHTS.R * p.R) : clip(base / (T_WEIGHTS.B + T_WEIGHTS.G + T_WEIGHTS.D));
}

/** The one-sided upper bound of the Wilson score interval for k of n.  @param {number} k @param {number} n @param {number} [z] */
export function wilsonUpper(k, n, z = FREQUENCY.z) {
  if (!n) return 1;
  const p = k / n, z2 = z * z;
  return clip((p + z2 / (2 * n) + z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n));
}

/**
 * How seldom an action is documented among n eligible opportunities, k of them documented: H, and R where it qualifies.
 * @param {number} k @param {number} n @param {boolean} [reliable] @returns {{ k: number, n: number, H: number, R: number, qualifies: boolean }}
 */
export function rarity(k, n, reliable = true) {
  const H = wilsonUpper(k, n);
  const qualifies = reliable && n >= FREQUENCY.n && H < FREQUENCY.H;
  return { k, n, H, R: qualifies ? 1 - H / FREQUENCY.H : 0, qualifies };
}

/** The Jaccard similarity of two tag sets.  @param {string[]} a @param {string[]} b */
export function jaccard(a, b) {
  const A = new Set(a), B = new Set(b);
  const inter = [...A].filter((x) => B.has(x)).length;
  const union = new Set([...A, ...B]).size;
  return union ? inter / union : 0;
}

/** P: how well an action serves the patient's goals (0 with none recorded).  @param {Action} a @param {string[]} goals */
export const goalFit = (a, goals) => Math.max(0, ...goals.map((g) => a.goals[g] || 0));

/**
 * G: the most an action adds to any of the patient's goals beyond what the plan already covers of it.
 * @param {Action} a @param {string[]} goals @param {Action[]} plan
 */
export function goalGain(a, goals, plan) {
  return Math.max(0, ...goals.map((g) => (a.goals[g] || 0) * (1 - Math.max(0, ...plan.map((p) => p.goals[g] || 0)))));
}

/** D: one minus the largest similarity to an action already planned.  @param {Action} a @param {Action[]} plan */
export const distinctness = (a, plan) => 1 - Math.max(0, ...plan.map((p) => jaccard(a.tags, p.tags)));

/**
 * The frequency with which an action is documented where it was eligible.  For a synthetic encounter the denominators
 * are synthetic (or a sparse record, or an incomplete log, to show abstention); otherwise they are this browser's own
 * de-identified encounters of the last 12 months with a recorded decision: the first eligible opportunity per patient,
 * excluding those where the action was already done, declined or not applicable; documented means considered in the
 * initial plan or the final one.  A log with more than a tenth of its eligible encounters undecided is unreliable.
 * @param {string} actionId @param {Encounter} rec @param {Encounter[]} records
 * @param {{ now: number, eligibleIn: (r: Encounter) => boolean, synthetic: Record<string, number[]>, sparse: Record<string, number[]> }} o
 */
export function frequency(actionId, rec, records, o) {
  /** @type {Denominator} */
  const source = rec.synthetic ? rec.settings.denominator : "local";
  if (source === "synthetic" || source === "incomplete") {
    const [k, n] = o.synthetic[actionId] || [0, 0];
    return { source, ...rarity(k, n, source === "synthetic"), reliable: source === "synthetic", undecided: source === "incomplete" ? Math.ceil(n * 0.2) : 0 };
  }
  if (source === "sparse") {
    const [k, n] = o.sparse[actionId] || [0, 8];
    return { source, ...rarity(k, n), reliable: true, undecided: 0 };
  }
  const since = o.now - FREQUENCY.days * 86400000;
  const pool = records.filter((r) => r.id !== rec.id && !r.synthetic && r.plan.frozen && r.plan.frozen >= since && r.plan.frozen <= o.now);
  /** @type {Map<string, Encounter>} */
  const firstByPatient = new Map();
  let undecided = 0;
  for (const r of [...pool].sort((a, b) => a.plan.frozen - b.plan.frozen)) {
    if (!o.eligibleIn(r)) continue;
    // the opportunity as it stood when it was decided (the review's E03): what was done before the visit leaves it, never
    // what a follow-up reported done later (that is implementation, measured apart); a decision signed after `now` is
    // not yet one
    if (r.plan.done.includes(actionId)) continue;
    const decided = r.decision && r.decision.at <= o.now ? r.decision : null;
    const v = decided?.verdicts[actionId];
    if (v && v.verdict === "reject" && (v.reason === "declined" || v.reason === "not_applicable" || v.reason === "done")) continue;
    if (!decided) { undecided++; continue; }
    if (!firstByPatient.has(r.patient)) firstByPatient.set(r.patient, r);
  }
  const chosen = [...firstByPatient.values()];
  const k = chosen.filter((r) => r.plan.actions.includes(actionId) || r.decision?.final.includes(actionId)).length;
  const reliable = undecided <= FREQUENCY.incomplete * (chosen.length + undecided);
  return { source, ...rarity(k, chosen.length, reliable), reliable, undecided };
}
