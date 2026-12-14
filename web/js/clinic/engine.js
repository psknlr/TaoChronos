// @ts-check
// TaoClin's controller (docs/clinic.md): one pass over an encounter, with no model call and nothing leaving the page —
// the urgent rules first and on their own; the assessment; the medication review; every action of the pathway in its
// tier (urgent suppresses routine; held while a fact it needs is unknown, a rule has lapsed or the medicines conflict;
// prohibited when contraindicated; required or optional otherwise), ranked by B; at most one reminder of an action the
// initial plan lacks; the next one or two questions, chosen by what their answers could change; the cases worth reading
// and the scholarly options they record.  Each candidate carries what the controller checks before it is shown: its id,
// the conditions it was found eligible on, where its evidence is, the findings against it, the facts it lacks, its risk,
// when to withdraw it and when to review it (validateCandidate).

import { ACTION, ACTIONS, DO_NOT, FINDING, FINDINGS, PRODUCT, QUESTIONS, REVIEW_BY, SPARSE_COUNTS, SYNTHETIC_COUNTS, VERSION, HISTORICAL } from "./knowledge.js";
import { packOf } from "./specialties.js";
import { open, reads, tri, waitsFor } from "./facts.js";
import { differentials, osteoarthritis, patterns, urgency } from "./assess.js";
import { classesOf, reviewMeds } from "./medication.js";
import { PROMPT_MIN, benefit, clip, distinctness, frequency, goalFit, goalGain, round3, total } from "./rank.js";
import { readCases } from "./cases.js";
import { decide, reactivated, statesOf } from "./record.js";
import { MANUAL, WHY, gate, lapsed } from "./gate.js";
import { asks, medicineReferences, pausedArg } from "./general.js";

/** @typedef {import("./knowledge.js").Action} Action */
/** @typedef {import("./knowledge.js").Ref} Ref */
/** @typedef {import("./knowledge.js").State} State */
/** @typedef {import("./facts.js").Tri} Tri */
/** @typedef {import("./record.js").Encounter} Encounter */
/** @typedef {import("./medication.js").Review} MedReview */
/** @typedef {"required" | "optional" | "pending" | "prohibited" | "suppressed" | "none"} Tier */
/** @typedef {{ zh: string, args: string[] }} Reason  a message (with {0}… for its arguments: "f:<finding>", "a:<action>", "t:<text>") */
/**
 * @typedef {{ id: string, tier: Tier, kind: string, inPlan: boolean, done: boolean, eligibility: Tri, trigger: Tri | null,
 *   eligibleOn: string[], triggeredBy: string[], evidence: Ref[], contrary: string[], missing: string[], risk: string, withdraw: string, review: string,
 *   why: string, reasons: Reason[], parts: { E: number, F: number, P: number, A: number, U: number } | null, B: number | null }} Candidate
 */
/** @typedef {{ id: string, B: number, G: number, D: number, R: number, T: number, freq: ReturnType<typeof frequency>, fails: string[] }} Considered */

const IDS = FINDINGS.map((f) => f.id);
/** The day the tables lapse, at its end in China (UTC+8). */
export const LAPSES = Date.parse(`${REVIEW_BY}T23:59:59+08:00`);

/**
 * The findings that make a rule hold: each present one that, absent, would not; where several each make it hold on their
 * own (none is needed), each of those; else the present ones it reads.  None when it holds on the medicines alone.
 * @param {(f: any) => boolean} rule @param {Record<string, State>} st @param {Set<string>} classes
 */
function because(rule, st, classes) {
  const present = IDS.filter((id) => st[id] === "present");
  const needed = present.filter((id) => tri(rule, { ...st, [id]: "absent" }, classes) !== "yes");
  if (needed.length) return needed;
  /** @type {Record<string, State>} */
  const none = Object.fromEntries(present.map((id) => [id, "absent"]));
  if (tri(rule, { ...st, ...none }, classes) === "yes") return [];
  const alone = present.filter((id) => tri(rule, { ...st, ...none, [id]: "present" }, classes) === "yes");
  if (alone.length) return alone;
  const read = new Set(reads(rule, st, classes));
  return present.filter((id) => read.has(id));
}

/**
 * An action placed in its tier for this patient and plan.  An item of the plan is always checked — done before, not
 * eligible or not triggered, it is still contraindicated, held or paused as any other —; one the plan lacks is offered
 * only when it is not done, may be eligible and, where it has one, is triggered (a check: once indicated).  A
 * contraindication outranks everything, an urgent finding too: the item is shown contraindicated, with why.
 * @param {Action} a @param {{ st: Record<string, State>, classes: Set<string>, plan: Set<string>, done: Set<string>, goals: string[],
 *   urgent: boolean, closed?: boolean, why?: string, expired: boolean, expiredBy?: string, meds: MedReview, full: boolean }} x @returns {Candidate}
 */
function candidate(a, x) {
  const { st, classes } = x;
  const inPlan = x.plan.has(a.id), done = x.done.has(a.id);
  /** @type {Reason[]} */
  const reasons = [];
  const missing = new Set();
  const eligibility = tri(a.eligible, st, classes);
  const trigger = a.trigger ? tri(a.trigger, st, classes) : null;
  const contra = a.contra ? tri(a.contra, st, classes) : "no";
  // a check not yet indicated: its facts are asked, not held
  const offered = inPlan || (!done && eligibility !== "no" && (!trigger || trigger === "yes") && (a.kind !== "check" || eligibility === "yes"));
  /** @type {Tier} */
  let tier = a.kind === "optional" ? "optional" : "required";
  if (a.contra && contra === "yes" && (offered || x.urgent)) {
    tier = "prohibited";
    const by = because(a.contra, st, classes);
    reasons.push(by.length ? { zh: "禁忌：{0}", args: by.map((id) => `f:${id}`) } : { zh: "禁用", args: [] });
    if (x.urgent) reasons.push({ zh: "急症优先：常规方案暂停", args: [] });
  }
  else if (x.urgent) { tier = "suppressed"; reasons.push({ zh: "急症优先：常规方案暂停", args: [] }); }
  // routine care closed for another reason (gate.js: an urgent rule not yet ruled out, the screen not complete, a patient
  // the pathway is not for): every routine item paused, saying why — in the form's tiers, the export and the assistant's
  // context alike
  else if (x.closed && offered) { tier = "suppressed"; reasons.push({ zh: WHY[/** @type {keyof typeof WHY} */ (x.why || "screen")], args: [] }); }
  else if (!offered) tier = "none";
  else {
    // in the plan, though the pathway's conditions for it are not met here: the physician's to weigh
    if (eligibility === "no") { tier = "optional"; reasons.push({ zh: "此患者不符合该项目的适用条件，由医师决定", args: [] }); }
    if (eligibility === "maybe") {
      tier = "pending";
      for (const id of x.full ? waitsFor(a.eligible, st, classes, IDS) : []) missing.add(id);
    }
    if (contra === "maybe" && a.contra) { tier = "pending"; for (const id of x.full ? waitsFor(a.contra, st, classes, IDS) : []) missing.add(id); }
    for (const id of a.needs || []) if (open(st, id)) { tier = "pending"; missing.add(id); }
    if (a.caution && tri(a.caution, st, classes) === "yes") {
      tier = "pending";
      const by = because(a.caution, st, classes);
      reasons.push(by.length ? { zh: "存在风险因素，由医师权衡：{0}", args: by.map((id) => `f:${id}`) } : { zh: "当前用药带来风险，由医师权衡", args: [] });
    }
    if (a.with && !x.plan.has(a.with)) { tier = "pending"; reasons.push({ zh: "仅能与{0}合用", args: [`a:${a.with}`] }); }
    if (a.tags.includes("nsaid") && x.meds.nsaidInUse && !inPlan) { tier = "pending"; reasons.push({ zh: "已在使用含 NSAID 的产品：避免重复", args: [] }); }
    if (a.drug && x.meds.problems.some((p) => p.sev === "block")) { tier = "pending"; reasons.push({ zh: "药物核查有须先解决的问题", args: [] }); }
    if (x.expired) { tier = "pending"; reasons.push({ zh: "规则已过复核期（{0}），须重新核对来源", args: [`t:${x.expiredBy || REVIEW_BY}`] }); }
    if (missing.size) reasons.unshift({ zh: "缺少事实：{0}", args: [...missing].map((id) => `f:${id}`) });
  }
  /** @type {Candidate["parts"]} */
  let parts = null, B = null;
  if (tier !== "none" && tier !== "suppressed") {
    const F = clip(a.F0 + (a.fit || []).reduce((s, [id, w]) => s + (st[id] === "present" ? w : 0), 0));
    const U = clip(a.U0 + 0.15 * (a.relevant || []).filter((id) => open(st, id)).length);
    parts = { E: a.E, F, P: goalFit(a, x.goals), A: a.A, U };
    B = benefit(parts);
  }
  const eligibleOn = eligibility === "yes" ? because(a.eligible, st, classes) : [];
  const triggeredBy = a.trigger && trigger === "yes" ? because(a.trigger, st, classes) : [];
  return { id: a.id, tier, kind: a.kind, inPlan, done, eligibility, trigger, eligibleOn, triggeredBy, evidence: a.src, contrary: (a.against || []).filter((id) => st[id] === "present"),
    missing: [...missing], risk: a.risk, withdraw: a.withdraw, review: a.review, why: a.why, reasons, parts, B };
}

/** What the controller checks of a candidate before it is shown (empty: sound).  @param {Candidate} c */
export function validateCandidate(c) {
  const p = [];
  if (!ACTION[c.id]) p.push("id");
  if (!["yes", "maybe", "no"].includes(c.eligibility)) p.push("eligibility");
  if (!c.evidence.length || c.evidence.some((r) => !Array.isArray(r) || !r[0])) p.push("evidence");
  if (!Array.isArray(c.contrary)) p.push("contrary");
  if (!Array.isArray(c.missing)) p.push("missing");
  if (!["low", "moderate", "high"].includes(c.risk)) p.push("risk");
  if (!c.withdraw) p.push("withdraw");
  if (!c.review) p.push("review");
  return p;
}

/**
 * One evaluation of an encounter's facts (without the cases or the questions): what the questions compare.
 * @param {Encounter} rec @param {Record<string, State>} st
 * @param {{ now: number, freq: (id: string) => ReturnType<typeof frequency>, full: boolean, plan?: string[], prompt?: boolean }} o
 *   `plan`: read in place of the initial plan; `prompt: false`: no reminder chosen
 */
export function evaluate(rec, st, o) {
  const classes = classesOf(rec.meds);
  const meds = reviewMeds(rec.meds, st);
  // one triage for every pathway (gate.js): the universal screen and NEWS2, the specialty's own rules and the pathway's own
  // urgent rules, over the same facts; an emergency outranks the pathway, and routine care waits on the gate
  const g = gate(rec, st, (states) => urgency(states, classes));
  const urgent = { met: g.met, pending: g.pending };
  // any of the tables past its review date (gate.js lapsed): the knee pathway's, the screen's, the specialties'
  const lapses = lapsed(o.now);
  const expired = lapses.length > 0;
  const planIds = o.plan || rec.plan.actions;
  const plan = new Set(planIds);
  const ctx = { st, classes, plan, done: new Set([...rec.plan.done, ...rec.completed]), goals: rec.goals, urgent: urgent.met.length > 0, closed: !g.routine, why: g.why, expired,
    expiredBy: lapses[0]?.by || "", meds, full: o.full };
  const candidates = ACTIONS.map((a) => candidate(a, ctx));
  for (const c of candidates) { if (c.B !== null) c.B = round3(c.B); }
  const doNot = DO_NOT.map((d) => {
    const lifted = d.unless ? tri(d.unless, st, classes) === "yes" : false;
    return { id: d.id, inPlan: plan.has(d.id), lifted, src: d.src, except: d.except || "", differs: Boolean(d.differs) };
  });
  const prompt = o.prompt === false ? { pick: null, considered: [], why: "none" } : choosePrompt(rec, candidates, planIds, o, ctx);
  return { urgent, oa: osteoarthritis(st, classes), diffs: differentials(st), candidates, doNot, prompt, meds, expired, lapsed: lapses,
    gate: { routine: g.routine, why: g.why, population: g.population, tri: g.tri, pack: g.pack } };
}

/**
 * The one reminder, or none and why: optional, missing from the plan, not done, low risk, with a patient-specific
 * trigger; the thresholds met; infrequently documented unless the frequency term is off; and the combination rechecked
 * with it added.
 * @param {Encounter} rec @param {Candidate[]} candidates @param {string[]} planIds
 * @param {{ now: number, freq: (id: string) => ReturnType<typeof frequency>, full: boolean }} o @param {any} ctx
 * @returns {{ pick: Considered | null, considered: Considered[], why: string }}
 */
function choosePrompt(rec, candidates, planIds, o, ctx) {
  if (ctx.urgent) return { pick: null, considered: [], why: "urgent" };
  if (ctx.closed) return { pick: null, considered: [], why: "closed" }; // a reminder is routine care
  const planActions = planIds.map((id) => ACTION[id]).filter(Boolean);
  const pool = candidates.filter((c) => c.tier === "optional" && c.kind === "optional" && !c.inPlan && !c.done && c.risk === "low" && c.trigger === "yes");
  const rarityOn = rec.settings.rarity;
  /** @type {Considered[]} */
  const considered = pool.map((c) => {
    const a = ACTION[c.id];
    const B = c.B ?? 0, G = goalGain(a, rec.goals, planActions), D = distinctness(a, planActions);
    const freq = o.freq(c.id);
    const T = total({ B, G, D, R: freq.R }, rarityOn);
    const fails = [];
    if (B < PROMPT_MIN.B) fails.push("B");
    if (G < PROMPT_MIN.G) fails.push("G");
    if (D < PROMPT_MIN.D) fails.push("D");
    if (T < PROMPT_MIN.T) fails.push("T");
    if (rarityOn && !freq.qualifies) fails.push(!freq.reliable ? "unreliable" : freq.n < 50 ? "sparse" : "frequent");
    return { id: c.id, B: round3(B), G: round3(G), D: round3(D), R: round3(freq.R), T: round3(T), freq, fails };
  }).sort((a, b) => b.T - a.T);
  for (const x of considered) {
    if (x.fails.length) continue;
    // recheck the plan with it added: nothing else may become held or prohibited by the addition
    const before = new Map(candidates.map((c) => [c.id, c.tier]));
    const after = ACTIONS.map((a) => candidate(a, { ...ctx, plan: new Set([...planIds, x.id]), full: false }));
    if (after.some((c) => c.id !== x.id && (c.tier === "prohibited" || c.tier === "pending") && before.get(c.id) !== c.tier)) { x.fails.push("combination"); continue; }
    return { pick: x, considered, why: "" };
  }
  return { pick: null, considered, why: !pool.length ? "none" : considered[0].fails[0] || "none" };
}

/** What an evaluation decides, for comparing two: urgent, held, prohibited, tiers, reminder, alternatives.  @param {ReturnType<typeof evaluate>} e */
function signature(e) {
  const tiers = (/** @type {Tier} */ t) => e.candidates.filter((c) => c.tier === t).map((c) => c.id).sort().join(",");
  return { urgent: e.urgent.met.map((u) => u.id).sort(), prohibited: tiers("prohibited"), pending: tiers("pending"),
    shown: `${tiers("required")}|${tiers("optional")}`, prompt: e.prompt.pick?.id || "", diffs: e.diffs.map((d) => d.id).sort().join(",") };
}
const WEIGHT = { urgent: 1, prohibited: 0.8, pending: 0.6, shown: 0.5, prompt: 0.3, diffs: 0.3 };
/** How much two evaluations differ, weighted by what it means for care.  @param {ReturnType<typeof signature>} a @param {ReturnType<typeof signature>} b */
function change(a, b) {
  let d = 0;
  if (a.urgent.join() !== b.urgent.join()) d += WEIGHT.urgent;
  if (a.prohibited !== b.prohibited) d += WEIGHT.prohibited;
  if (a.pending !== b.pending) d += WEIGHT.pending;
  if (a.shown !== b.shown) d += WEIGHT.shown;
  if (a.prompt !== b.prompt) d += WEIGHT.prompt;
  if (a.diffs !== b.diffs) d += WEIGHT.diffs;
  return d;
}

/**
 * The next questions: for each not yet answered, value ≈ expected change in management (its answer either way, by how
 * often it is present here) × clinical importance − burden; a question whose answer could make a finding urgent comes
 * first.  At most two.
 * @param {Encounter} rec @param {Record<string, State>} st @param {ReturnType<typeof evaluate>} base @param {{ now: number, freq: (id: string) => ReturnType<typeof frequency>, full: boolean }} o
 */
export function nextQuestions(rec, st, base, o) {
  const sig0 = signature(base);
  const out = [];
  for (const q of QUESTIONS) {
    const unknown = q.findings.filter((id) => open(st, id));
    if (!unknown.length) continue;
    const p = Math.max(...unknown.map((id) => FINDING[id].prior));
    const as = (/** @type {State} */ s) => signature(evaluate(rec, { ...st, ...Object.fromEntries(unknown.map((id) => [id, s])) }, { ...o, full: false }));
    const yes = as("present"), no = as("absent");
    const urgent = yes.urgent.some((u) => !sig0.urgent.includes(u));
    const value = p * change(sig0, yes) + (1 - p) * change(sig0, no) - q.burden;
    if (urgent || value > 0) out.push({ id: q.id, findings: unknown, value: round3(value), urgent, p });
  }
  out.sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.value - a.value);
  return out.slice(0, 2);
}

/**
 * Decision support for an encounter: the whole of it.
 * @param {Encounter} rec @param {{ records?: Encounter[], now: number }} o
 */
export function support(rec, { records: all = [], now }) {
  // the other encounters the reminder's frequencies and the cases read: the knee pack's only (a general consultation
  // decides no item of its pathway)
  const records = all.filter((r) => packOf(r) === "knee_pain");
  const st = statesOf(rec);
  /** @type {Map<string, ReturnType<typeof frequency>>} */
  const cache = new Map();
  const freq = (/** @type {string} */ id) => {
    if (!cache.has(id)) {
      const a = ACTION[id];
      cache.set(id, frequency(id, rec, records, { now, synthetic: SYNTHETIC_COUNTS, sparse: SPARSE_COUNTS,
        eligibleIn: (r) => {
          if (!r.plan.snapshot) return false; // no snapshot, no record of what was known: not counted
          const s = statesOf(r.plan.snapshot);
          const cls = classesOf(r.plan.snapshot.meds);
          return tri(a.eligible, s, cls) === "yes" && (!a.trigger || tri(a.trigger, s, cls) === "yes");
        } }));
    }
    return /** @type {ReturnType<typeof frequency>} */ (cache.get(id));
  };
  const o = { now, freq, full: true };
  const base = evaluate(rec, st, o);
  const urgent = base.urgent.met.length > 0;
  // the cases are routine reading: not while routine care is closed (gate.js), and only what was known at `now`
  const cases = urgent || !base.gate.routine ? null : readCases(st, rec, records, { prefer: rec.settings.prefer, preferOn: rec.settings.preferOn, now });
  const scholarly = cases ? [...new Map([...cases.similar, ...cases.compare.map((x) => x.card)].flatMap((c) => c.options.map((opt) => [opt, { id: opt, from: c.id, flags: HISTORICAL[opt]?.flags || [] }]))).values()] : [];
  const invalid = base.candidates.filter((c) => c.tier !== "none" && validateCandidate(c).length).map((c) => c.id);
  return { ...base, states: st, questions: nextQuestions(rec, st, base, o), cases, tcm: patterns(st), scholarly, invalid,
    knowledge: { version: VERSION, reviewBy: REVIEW_BY, expired: base.expired, lapsed: base.lapsed } };
}

/**
 * What stops a decision being signed (docs/clinic.md, the decision): an item of the final plan contraindicated here; one
 * on hold, or an urgent finding, without a handoff.  The final plan is checked as a plan: what it holds sets the tiers.
 * @param {Encounter} rec @param {{ final: string[], handoff?: string, manual?: string, resume?: boolean }} d @param {number} now @returns {Reason[]}
 */
export function signProblems(rec, d, now) {
  const final = [...new Set(d.final)];
  const e = evaluate(rec, statesOf(rec), { now, freq: () => { throw new Error("no reminder here"); }, full: false, plan: final, prompt: false });
  const tier = (/** @type {string} */ id) => e.candidates.find((c) => c.id === id)?.tier;
  const handoff = Boolean(d.handoff?.trim());
  /** @type {Reason[]} */
  const out = [];
  // routine care closed (gate.js): only a handoff and the clinician's own assessment are signed — never a pathway item or
  // a proposed medicine, which stay in the record, paused, to be reviewed once the risk is settled (a handoff does not
  // approve them)
  if (!e.gate.routine) {
    if (final.length) out.push({ zh: "最终计划不能包含：{0}。这些项目保留在记录中，风险排除后重新评估。", args: final.map((id) => `a:${id}`) });
    if (!handoff) {
      const t = e.gate.tri;
      // the pathway's own urgent rules beside the screen's: what each waits on
      out.push(...asks({ ...t, met: e.urgent.met, pending: e.urgent.pending }));
    }
    if (out.length) out.unshift({ zh: WHY[e.gate.why], args: [] });
    return out;
  }
  // a referral, a contraindication or a caution of the specialty not yet ruled out: answered before the signature
  const asked = e.gate.tri.pending.filter((p) => !["emergency", "urgent"].includes(p.level));
  if (asked.length) out.push({ zh: "尚未排除：{0}", args: asked.flatMap((p) => p.waits).map((id) => `f:${id}`) });
  // a referral the specialty's rules call for: who does it, and when
  if (e.gate.tri.soon.length && !handoff) out.push({ zh: "须转诊或尽快检查：在交接中写明由谁、何时完成", args: [] });
  if (e.gate.tri.blocks.length) out.push({ zh: "禁用、不能在此采纳：{0}。若禁忌的依据有误，请先修改事实。", args: e.gate.tri.blocks.map((b) => `r:${b.id}`) });
  const prohibited = final.filter((id) => tier(id) === "prohibited");
  if (prohibited.length) out.push({ zh: "禁用、不能在此采纳：{0}。若禁忌的依据有误，请先修改事实。", args: prohibited.map((id) => `a:${id}`) });
  const pending = final.filter((id) => tier(id) === "pending");
  if (pending.length && !handoff) out.push({ zh: "最终计划中仍有暂缓的项目：{0}。请在交接中写明由谁解决。", args: pending.map((id) => `a:${id}`) });
  // the medicines proposed: one the review blocks is not signed; one it holds needs the handoff
  const proposed = new Map(rec.meds.filter((m) => m.status === "proposed").map((m) => [m.id, m]));
  const named = (/** @type {string[]} */ ids) => ids.map((id) => /** @type {any} */ (proposed.get(id))).map((m) => (PRODUCT[m.product] ? `p:${m.product}` : `t:${m.name || m.product}`));
  const blocked = [...new Set(e.meds.problems.filter((p) => p.sev === "block").flatMap((p) => p.meds.filter((id) => proposed.has(id))))];
  if (blocked.length) out.push({ zh: "禁用、不能在此采纳：{0}。若禁忌的依据有误，请先修改事实。", args: named(blocked) });
  const held = e.meds.held.filter((id) => proposed.has(id) && !blocked.includes(id));
  if (held.length && !handoff) out.push({ zh: "最终计划中仍有暂缓的项目：{0}。请在交接中写明由谁解决。", args: named(held) });
  // a medicine taken now that the review contraindicates (a status changed does not lift a block): who resolves it
  const live = new Map(rec.meds.filter((m) => m.status !== "stopped").map((m) => [m.id, m]));
  const inUse = [...new Set(e.meds.problems.filter((p) => p.sev === "block").flatMap((p) => p.meds))].filter((id) => !blocked.includes(id) && live.get(id)?.status === "current");
  if (inUse.length && !handoff) {
    out.push({ zh: "正在使用的药物有禁忌：{0}。请在交接中写明由谁、何时处理（如停用）。", args: inUse.map((id) => { const m = /** @type {any} */ (live.get(id)); return PRODUCT[m.product] ? `p:${m.product}` : `t:${m.name || m.product}`; }) });
  }
  // what the decision before this one paused, signed again: only once reviewed (the review's A03)
  const back = reactivated(rec, { final });
  if (back.length && !d.resume) out.push({ zh: "此前因风险暂停的项目：{0}。确认风险已排除并重新评估后，勾选确认再恢复。", args: back.map((x) => pausedArg(rec, x)) });
  if (e.urgent.met.length && !handoff) out.push({ zh: "急症：须填写交接", args: [] });
  // a proposed medicine the tables cannot check: verified by someone the handoff names (the review's C02)
  out.push(...medicineReferences(rec, [], handoff));
  // the tables past their review date (the review's F01): the decision is the clinician's own, reviewed by hand against
  // current sources — and recorded so
  if (e.lapsed.length && !d.manual?.trim()) out.push({ zh: MANUAL, args: [`t:${e.lapsed[0].by}`] });
  return out;
}

/** The decision signed (record.js), unless something stops it (signProblems).  @param {Encounter} rec @param {Parameters<typeof decide>[1] & { resume?: boolean }} d @param {number} now */
export function sign(rec, d, now) {
  const problems = signProblems(rec, d, now);
  if (problems.length) throw new Error(`not signed: ${problems.map((p) => p.zh).join(" ")}`);
  const paused = pausedBy(rec);
  const back = paused.length ? [] : reactivated(rec, d);
  decide(rec, { ...d, paused, ...(back.length ? { resumed: back } : {}) }, now);
}

/**
 * What a closed gate keeps out of a decision: the initial plan's items and the medicines proposed, paused — in the
 * record, never approved by the handoff, reviewed again once the risk is settled.  None while routine care is open.
 * @param {Encounter} rec @returns {string[]}
 */
export function pausedBy(rec) {
  const g = gate(rec, statesOf(rec), (st) => urgency(st, classesOf(rec.meds)));
  if (g.routine) return [];
  return [...rec.plan.actions.map((a) => `a:${a}`), ...rec.meds.filter((m) => m.status === "proposed").map((m) => `m:${m.id}`)];
}

/** The items a support view shows, as recorded with the decision.  @param {ReturnType<typeof support>} s */
export function shownItems(s) {
  const out = s.urgent.met.map((u) => `urgent:${u.id}`);
  for (const c of s.candidates) if (c.tier !== "none") out.push(`${c.tier}:${c.id}`);
  if (s.prompt.pick) out.push(`prompt:${s.prompt.pick.id}`);
  return out;
}
