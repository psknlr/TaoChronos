// @ts-check
// A general consultation — any complaint, in any specialty, with no rule pack (docs/clinic.md): what the page computes on
// it — the universal screen (triage.js) and the medicines' review (medication.js), the same review as the knee pack's —
// and what stops its decision from being signed: the red-flag screen not complete, a rule not yet ruled out, an urgent
// rule met without a handoff, a proposed medicine the review blocks (or holds, without a handoff), no diagnosis and no
// plan item.  A medicine the tables do not hold is said to be unchecked, not passed.

import { reviewMeds } from "./medication.js";
import { decide, statesOf } from "./record.js";
import { triage } from "./triage.js";
import { PRODUCT } from "./knowledge.js";
import { UNIVERSAL_REVIEW_BY } from "./universal.js";
import { SPECIALTY_REVIEW_BY, ageStates, packFor } from "./specialty.js";

/** @typedef {import("./record.js").Encounter} Encounter */
/** @typedef {import("./record.js").DecisionItem} DecisionItem */
/** @typedef {{ zh: string, args: string[] }} Reason */

/**
 * What the page shows of a general consultation: the screen, the medicines' review, and the medicines it cannot check.
 * @param {Encounter} rec @param {number} now
 */
export function generalSupport(rec, now) {
  const pack = packFor(rec.consult?.specialty || "");
  const tri = triage({ ...statesOf(rec), ...ageStates(rec.age) }, rec.consult?.vitals || null, { age: rec.age }, { flags: pack.flags.map((f) => f.id), rules: pack.rules });
  const st = tri.states; // with what the vital signs say
  const meds = reviewMeds(rec.meds, st);
  const unchecked = rec.meds.filter((m) => m.status !== "stopped" && !PRODUCT[m.product] && !m.product.startsWith("food:"));
  const today = new Date(now).toISOString().slice(0, 10);
  const expired = today > UNIVERSAL_REVIEW_BY || today > SPECIALTY_REVIEW_BY;
  return { st, tri, meds, unchecked, expired, pack };
}

/**
 * What stops a general consultation's decision from being signed.
 * @param {Encounter} rec @param {{ handoff?: string, diagnosis?: string, items?: DecisionItem[] }} d @param {number} now @returns {Reason[]}
 */
export function generalProblems(rec, d, now) {
  const { tri, meds } = generalSupport(rec, now);
  const handoff = Boolean(d.handoff?.trim());
  /** @type {Reason[]} */
  const out = [];
  if (!tri.screened) out.push({ zh: "危险信号尚未筛查完：{0}", args: tri.unscreened.map((id) => `f:${id}`) });
  if (tri.pending.length) out.push({ zh: "尚未排除：{0}", args: tri.pending.flatMap((p) => p.waits).map((id) => `f:${id}`) });
  if (tri.met.length && !handoff) out.push({ zh: "急症：须填写交接", args: [] });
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
  decide(rec, { ...d, final: [], verdicts: {} }, now);
}
