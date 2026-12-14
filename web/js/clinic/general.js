// @ts-check
// A general consultation — any complaint, in any specialty, with no rule pack (docs/clinic.md): what the page computes on
// it — the universal screen (triage.js) and the medicines' review (medication.js), the same review as the knee pack's —
// and what stops its decision from being signed: the red-flag screen not complete, a rule not yet ruled out, an urgent
// rule met without a handoff, a proposed medicine the review blocks (or holds, without a handoff), no diagnosis and no
// plan item.  A medicine the tables do not hold is said to be unchecked, not passed.

import { reviewMeds, unlisted } from "./medication.js";
import { conflicts, decide, reactivated, statesOf } from "./record.js";
import { PRODUCT } from "./knowledge.js";
import { MANUAL, WHY, gate, lapsed } from "./gate.js";
import { avoids, productsIn } from "./consult.js";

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
  const unchecked = rec.meds.filter((m) => m.status !== "stopped" && unlisted(m));
  // any of the tables past its review date (gate.js lapsed): the screen's, the specialties', the medicines'
  const lapses = lapsed(now);
  return { st, tri, meds, unchecked, expired: lapses.length > 0, lapsed: lapses, pack, gate: { routine: g.routine, why: g.why } };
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

/**
 * What the plan's items say of medicines, checked against the medicines the review read (the review's C01, V01, F02):
 * every medicine an item names is in the list, proposed or current — not deleted, not stopped —, so the allergy, the
 * pregnancy and the interactions were checked; an item typed a medicine or a formula that names none the tables hold
 * has an entry of its own; an entry the tables cannot check — proposed, or taken beside anything proposed — is checked by
 * someone, recorded on it or named in the handoff (the review's C02: never after reconciliation alone).
 * @param {Encounter} rec @param {DecisionItem[]} items @param {boolean} handoff @returns {Reason[]}
 */
export function medicineReferences(rec, items, handoff) {
  const live = rec.meds.filter((m) => m.status !== "stopped");
  /** @type {Reason[]} */
  const out = [];
  const missing = [...new Set(items.flatMap((i) => productsIn(i.text).proposed).filter((p) => !live.some((m) => m.product === p)))];
  // a drug named by its ingredient alone (no product of its own): an entry holding that ingredient
  const bare = [...new Set(items.flatMap((i) => productsIn(i.text).ingredients).filter((ing) => !live.some((m) => m.items.some((x) => x.ingredient === ing))))];
  if (missing.length || bare.length) {
    out.push({ zh: "计划项目中的药物不在用药列表中（已删除、已停用或未登记）：{0}。请在用药中登记，或修改该项目。", args: [...missing.map((p) => `p:${p}`), ...bare.map((i) => `i:${i}`)] });
  }
  const unentered = items.filter((i) => (i.kind === "medicine" || i.kind === "formula") && !avoids(i.text)
    && !productsIn(i.text).proposed.length && !productsIn(i.text).avoided.length && !productsIn(i.text).ingredients.length
    && !live.some((m) => m.product === "custom" && m.name === i.text.slice(0, 60)));
  if (unentered.length) out.push({ zh: "未登记的药物：{0}。请在用药中按名称登记（用药核查会注明未覆盖），或修改该项目。", args: unentered.map((i) => `t:${i.text}`) });
  const proposing = live.some((m) => m.status === "proposed");
  const unchecked = live.filter((m) => unlisted(m) && (m.status === "proposed" || proposing) && !m.review);
  if (unchecked.length && !handoff) out.push({ zh: "用药核查未覆盖：{0}。请记录核对（如药师），或在交接中写明由谁核对。", args: unchecked.map((m) => `t:${m.name || "—"}`) });
  return out;
}

/** The kinds of a decision's item that are routine care: paused while the gate is closed (an investigation, a referral, a follow-up or a safety step is not). */
export const ROUTINE_KINDS = ["medicine", "formula", "nondrug"];

/** Whether an item of a consultation's plan is routine care: by its kind, or by a medicine it names whatever its kind.  @param {DecisionItem} i */
export const routineItem = (i) => ROUTINE_KINDS.includes(i.kind) || productsIn(i.text).proposed.length > 0 || productsIn(i.text).ingredients.length > 0;

/**
 * The entries of the medication list the plan's items name — by product, by ingredient, or by their own words — whatever
 * their status.  @param {Encounter} rec @param {DecisionItem[]} items @returns {Set<string>}
 */
export function namedInPlan(rec, items) {
  const out = new Set();
  for (const i of items) {
    const { proposed, ingredients } = productsIn(i.text);
    for (const m of rec.meds) {
      if (m.status === "stopped") continue;
      if (proposed.includes(m.product) || m.items.some((x) => ingredients.includes(x.ingredient)) || (m.product === "custom" && m.name === i.text.slice(0, 60))) out.add(m.id);
    }
  }
  return out;
}

/** An entry of `decision.paused` as an argument of a message: the action, the medicine, or the item's words.  @param {Encounter} rec @param {string} x */
export function pausedArg(rec, x) {
  if (x.startsWith("a:")) return x;
  if (x.startsWith("m:")) { const m = rec.meds.find((y) => y.id === x.slice(2)); return m ? (PRODUCT[m.product] ? `p:${m.product}` : `t:${m.name || m.product}`) : `t:${x.slice(2)}`; }
  return `t:${x.replace(/^i:[a-z]+:/, "")}`;
}

/**
 * What stops a general consultation's decision from being signed.
 * @param {Encounter} rec @param {{ handoff?: string, diagnosis?: string, items?: DecisionItem[], manual?: string, resume?: boolean }} d @param {number} now @returns {Reason[]}
 */
export function generalProblems(rec, d, now) {
  const { tri, meds, gate: g, lapsed: lapses } = generalSupport(rec, now);
  const handoff = Boolean(d.handoff?.trim());
  /** @type {Reason[]} */
  const out = [];
  // what the assistant read that the record says otherwise: resolved by the clinician first (the review's V02) — but
  // never in the way of a handoff while routine care is closed
  const cx = conflicts(rec);
  const conflict = cx.length ? { zh: "与记录不一致，须先核对：{0}", args: cx.map((x) => (x.flag ? `f:${x.flag}` : `t:${x.text}`)) } : null;
  // routine care closed (gate.js): a handoff, at once if need be, and what clarifies — never a routine item, which a
  // handoff does not approve (the medicines proposed are kept, paused, with the decision)
  if (!g.routine) {
    // the routine items are not signed: they are kept with the decision, paused (signGeneral), to be reviewed once the
    // risk is settled — the handoff alone is the decision
    if (!handoff) out.push(...asks(tri), ...(conflict ? [conflict] : []));
    if (out.length) out.unshift({ zh: WHY[g.why], args: [] });
    return out;
  }
  if (conflict) out.push(conflict);
  // a referral, a contraindication or a caution not yet ruled out: answered before the signature
  if (tri.pending.length) out.push({ zh: "尚未排除：{0}", args: tri.pending.flatMap((p) => p.waits).map((id) => `f:${id}`) });
  if (tri.soon.length && !handoff) out.push({ zh: "须转诊或尽快检查：在交接中写明由谁、何时完成", args: [] });
  if (tri.blocks.length) out.push({ zh: "禁用、不能在此采纳：{0}。若禁忌的依据有误，请先修改事实。", args: tri.blocks.map((b) => `r:${b.id}`) });
  const proposed = new Map(rec.meds.filter((m) => m.status === "proposed").map((m) => [m.id, m]));
  const live = new Map(rec.meds.filter((m) => m.status !== "stopped").map((m) => [m.id, m]));
  const named = (/** @type {string[]} */ ids) => ids.map((id) => /** @type {any} */ (live.get(id))).map((m) => (PRODUCT[m.product] ? `p:${m.product}` : `t:${m.name || m.product}`));
  // a medicine the review contraindicates: not signed while proposed, nor while a plan item names it whatever its status
  // says (the review: one click on 正在用 lifted the block); one taken now and not in the plan needs who resolves it
  const contraindicated = new Set(meds.problems.filter((p) => p.sev === "block").flatMap((p) => p.meds));
  const inPlan = namedInPlan(rec, d.items || []);
  const blocked = [...contraindicated].filter((id) => proposed.has(id) || (live.has(id) && inPlan.has(id)));
  if (blocked.length) out.push({ zh: "禁用、不能在此采纳：{0}。若禁忌的依据有误，请先修改事实。", args: named(blocked) });
  const inUse = [...contraindicated].filter((id) => !blocked.includes(id) && live.get(id)?.status === "current");
  if (inUse.length && !handoff) out.push({ zh: "正在使用的药物有禁忌：{0}。请在交接中写明由谁、何时处理（如停用）。", args: named(inUse) });
  // an item paused while routine care was closed, signed again: only once reviewed (the review's A03)
  const back = reactivated(rec, { final: [], items: d.items || [] });
  if (back.length && !d.resume) out.push({ zh: "此前因风险暂停的项目：{0}。确认风险已排除并重新评估后，勾选确认再恢复。", args: back.map((x) => pausedArg(rec, x)) });
  const held = meds.held.filter((id) => proposed.has(id) && !blocked.includes(id));
  if (held.length && !handoff) out.push({ zh: "最终计划中仍有暂缓的项目：{0}。请在交接中写明由谁解决。", args: named(held) });
  out.push(...medicineReferences(rec, d.items || [], handoff));
  if (!d.diagnosis?.trim() && !(d.items || []).length) out.push({ zh: "请写下诊断，或至少一项计划", args: [] });
  // the tables past their review date (the review's F01): a manual review recorded
  if (lapses.length && !d.manual?.trim()) out.push({ zh: MANUAL, args: [`t:${lapses[0].by}`] });
  return out;
}

/**
 * The decision of a general consultation signed, unless something stops it.
 * @param {Encounter} rec
 * @param {{ role: string, reviewOn: string, handoff?: string, note?: string, diagnosis?: string, items?: DecisionItem[], manual?: string, resume?: boolean }} d @param {number} now
 */
export function signGeneral(rec, d, now) {
  const problems = generalProblems(rec, d, now);
  if (problems.length) throw new Error(`not signed: ${problems.map((p) => p.zh).join(" ")}`);
  const items = d.items || [];
  if (!generalSupport(rec, now).gate.routine) {
    // signed while routine care is closed: the handoff and what clarifies; the routine items and the medicines proposed
    // kept with the decision, paused (the review's A03) — never signed by the handoff
    const paused = [...items.filter(routineItem).map((i) => `i:${i.kind}:${i.text}`), ...rec.meds.filter((m) => m.status === "proposed").map((m) => `m:${m.id}`)];
    decide(rec, { ...d, items: items.filter((i) => !routineItem(i)), final: [], verdicts: {}, paused }, now);
    return;
  }
  const back = reactivated(rec, { final: [], items });
  decide(rec, { ...d, final: [], verdicts: {}, ...(back.length ? { resumed: back } : {}) }, now);
}
