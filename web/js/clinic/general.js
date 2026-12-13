// @ts-check
// A general consultation — any complaint, in any specialty, with no rule pack (docs/clinic.md): what the page computes on
// it — the universal screen (triage.js) and the medicines' review (medication.js), the same review as the knee pack's —
// and what stops its decision from being signed: the red-flag screen not complete, a rule not yet ruled out, an urgent
// rule met without a handoff, a proposed medicine the review blocks (or holds, without a handoff), no diagnosis and no
// plan item.  A medicine the tables do not hold is said to be unchecked, not passed.

import { reviewMeds } from "./medication.js";
import { decide, statesOf } from "./record.js";
import { PRODUCT } from "./knowledge.js";
import { UNIVERSAL_REVIEW_BY } from "./universal.js";
import { SPECIALTY_REVIEW_BY } from "./specialty.js";
import { WHY, gate } from "./gate.js";

/** @typedef {import("./record.js").Encounter} Encounter */
/** @typedef {import("./record.js").DecisionItem} DecisionItem */
/** @typedef {{ zh: string, args: string[] }} Reason */

/**
 * What the page shows of a general consultation: the screen, the medicines' review, and the medicines it cannot check.
 * @param {Encounter} rec @param {number} now
 */
export function generalSupport(rec, now) {
  // the same gate as every pathway's (gate.js): the universal screen and NEWS2, the specialty's own rules
  const g = gate(rec, statesOf(rec));
  const { tri, pack } = g;
  const st = tri.states; // with what the vital signs say
  const meds = reviewMeds(rec.meds, st);
  const unchecked = rec.meds.filter((m) => m.status !== "stopped" && !PRODUCT[m.product] && !m.product.startsWith("food:"));
  const today = new Date(now).toISOString().slice(0, 10);
  const expired = today > UNIVERSAL_REVIEW_BY || today > SPECIALTY_REVIEW_BY;
  return { st, tri, meds, unchecked, expired, pack, gate: { routine: g.routine, why: g.why } };
}

/**
 * What a closed gate asks before a decision is signed without a handoff: the emergency's handoff, the screen's findings
 * still unanswered, what a rule not yet ruled out waits on.
 * @param {{ met: unknown[], screened: boolean, unscreened: string[], pending: { waits: string[] }[] }} tri @returns {Reason[]}
 */
export function asks(tri) {
  /** @type {Reason[]} */
  const out = [];
  if (tri.met.length) out.push({ zh: "急症：须填写交接", args: [] });
  if (!tri.screened) out.push({ zh: "危险信号尚未筛查完：{0}", args: tri.unscreened.map((id) => `f:${id}`) });
  if (tri.pending.length) out.push({ zh: "尚未排除：{0}", args: tri.pending.flatMap((p) => p.waits).map((id) => `f:${id}`) });
  if (!out.length) out.push({ zh: "须填写交接：由谁、何时按适用的路径评估", args: [] });
  return out;
}

/** The kinds of a decision's item that are routine care: paused while the gate is closed (an investigation, a referral, a follow-up or a safety step is not). */
export const ROUTINE_KINDS = ["medicine", "formula", "nondrug"];

/**
 * What stops a general consultation's decision from being signed.
 * @param {Encounter} rec @param {{ handoff?: string, diagnosis?: string, items?: DecisionItem[] }} d @param {number} now @returns {Reason[]}
 */
export function generalProblems(rec, d, now) {
  const { tri, meds, gate: g } = generalSupport(rec, now);
  const handoff = Boolean(d.handoff?.trim());
  /** @type {Reason[]} */
  const out = [];
  // routine care closed (gate.js): a handoff, at once if need be, and what clarifies — never a routine item, which a
  // handoff does not approve (the medicines proposed are kept, paused, with the decision)
  if (!g.routine) {
    const routine = (d.items || []).filter((i) => ROUTINE_KINDS.includes(i.kind));
    if (routine.length) out.push({ zh: "最终计划不能包含：{0}。这些项目保留在记录中，风险排除后重新评估。", args: routine.map((i) => `t:${i.text}`) });
    if (!handoff) out.push(...asks(tri));
    if (out.length) out.unshift({ zh: WHY[g.why], args: [] });
    return out;
  }
  // a referral, a contraindication or a caution not yet ruled out: answered before the signature
  if (tri.pending.length) out.push({ zh: "尚未排除：{0}", args: tri.pending.flatMap((p) => p.waits).map((id) => `f:${id}`) });
  if (tri.soon.length && !handoff) out.push({ zh: "须转诊或尽快检查：在交接中写明由谁、何时完成", args: [] });
  if (tri.blocks.length) out.push({ zh: "禁用、不能在此采纳：{0}。若禁忌的依据有误，请先修改事实。", args: tri.blocks.map((b) => `r:${b.id}`) });
  const proposed = new Map(rec.meds.filter((m) => m.status === "proposed").map((m) => [m.id, m]));
  const named = (/** @type {string[]} */ ids) => ids.map((id) => /** @type {any} */ (proposed.get(id))).map((m) => (PRODUCT[m.product] ? `p:${m.product}` : `t:${m.name || m.product}`));
  const blocked = [...new Set(meds.problems.filter((p) => p.sev === "block").flatMap((p) => p.meds.filter((id) => proposed.has(id))))];
  if (blocked.length) out.push({ zh: "禁用、不能在此采纳：{0}。若禁忌的依据有误，请先修改事实。", args: named(blocked) });
  const held = meds.held.filter((id) => proposed.has(id) && !blocked.includes(id));
  if (held.length && !handoff) out.push({ zh: "最终计划中仍有暂缓的项目：{0}。请在交接中写明由谁解决。", args: named(held) });
  if (!d.diagnosis?.trim() && !(d.items || []).length) out.push({ zh: "请写下诊断，或至少一项计划", args: [] });
  return out;
}

/**
 * The decision of a general consultation signed, unless something stops it.
 * @param {Encounter} rec
 * @param {{ role: string, reviewOn: string, handoff?: string, note?: string, diagnosis?: string, items?: DecisionItem[] }} d @param {number} now
 */
export function signGeneral(rec, d, now) {
  const problems = generalProblems(rec, d, now);
  if (problems.length) throw new Error(`not signed: ${problems.map((p) => p.zh).join(" ")}`);
  // signed while routine care is closed: the medicines proposed stay, paused, beside the handoff
  const paused = generalSupport(rec, now).gate.routine ? [] : rec.meds.filter((m) => m.status === "proposed").map((m) => `m:${m.id}`);
  decide(rec, { ...d, final: [], verdicts: {}, paused }, now);
}
