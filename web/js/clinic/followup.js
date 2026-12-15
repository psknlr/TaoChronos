// @ts-check
// The follow-up visit (docs/clinic.md, TaoClin 2.0; ADR 0052): what the patient actually did, in their own words, and a
// four-line note the clinician confirms — the goal and how it changed; the actual use and the patient's own changes;
// tolerability and new risks; the next review and who does it.  Three rules hold throughout:
//   * a follow-up not done is missing, never "no benefit" (followState);
//   * an improvement is observed, never credited to the previous formula — least of all when the patient changed what
//     they took or bought something of their own (fourLines);
//   * a product the patient bought that the tables cannot name keeps the patient's own words, flagged to verify, and no
//     combination with it is called safe until someone reads its label (addBought).

import { GOALS, PRODUCT, URGENT } from "./knowledge.js";
import { medFrom } from "./medication.js";
import { frozen, isFinding, log } from "./record.js";
import { productsIn } from "./consult.js";
import { FLAG_IDS } from "./universal.js";
import { packFor, ruleReads } from "./specialty.js";
import { packOf } from "./specialties.js";

/** @typedef {import("./record.js").Encounter} Encounter */
/** @typedef {import("./record.js").FollowUp} FollowUp */
/** @typedef {import("./record.js").Med} Med */
/** @typedef {import("./record.js").Use} Use */
/** @typedef {{ zh: string, args: (string | number)[] }} Part  a phrase of the note: its key (translated where shown) and what fills it */

export const USE_ZH = /** @type {Record<Use, string>} */ ({ as_planned: "按计划使用", changed: "自行调整用法或剂量", stopped: "已停用", not_started: "未开始使用", unknown: "不详" });
const OUTCOME_ZH = { better: "好转", same: "无变化", worse: "加重", adverse: "不良反应" };

/** A clause that says something was bought or taken: the verb, then (within a few characters) what. */
const BOUGHT = /(?:自己|自行)?(?:买了|买的|购买|药店|网上买|在吃|吃了|开始吃|服用|用了|贴了|擦了|喝了|泡了)|\b(?:bought|took|taking|started|using|got some)\b/i;
const THING = /药|片|胶囊|颗粒|丸|冲剂|口服液|膏|贴|茶|汤剂|保健品|中成药|维生素|钙片|酵素|\b(?:pills?|tablets?|medicine|capsules?|cream|patch|supplements?|tea|drops)\b/i;
/** A medicine named as not taken, or as stopped: never one the patient added. */
const NOT_TAKEN = /没(?:有)?(?:吃|用|服|买|喝|擦|贴|开始)|不吃|未服|还没(?:吃|用)|\b(?:didn't|did not|never|haven't|have not|hasn't|not)\s+(?:take|taken|taking|start|started|use|used|buy|bought)\b/i;
const STOPPED = /停(?:了|用|药|掉)|不吃了|不用了|\bstopped\b|\bquit\b/i;

/**
 * What the patient says they bought or took, clause by clause: the clause itself (their words), and the product the
 * tables recognise in it — none, and the words are what is kept.  A medicine named as not taken or stopped comes with
 * that use (`use`): it is how a signed medicine was taken, never one the patient added.
 * @param {string} text @returns {{ words: string, product: string, use: "" | "not_started" | "stopped" }[]}
 */
export function boughtIn(text) {
  /** @type {{ words: string, product: string, use: "" | "not_started" | "stopped" }[]} */
  const out = [];
  const list = String(text || "").slice(0, 2000).split(/[，,。；;！!？?\n]+|但是|可是|不过(?![敏度分量夜])|但(?!愿)|\bbut\b/i).map((c) => c.trim()).filter(Boolean);
  const useOf = (/** @type {string} */ c) => (STOPPED.test(c) ? "stopped" : NOT_TAKEN.test(c) ? "not_started" : "");
  list.forEach((clause, i) => {
    const named = productsIn(clause);
    const known = [...named.proposed, ...named.avoided];
    // the use said of it here, or in the next clause naming no medicine of its own (布洛芬吃了胃疼，就停了)
    const next = list[i + 1] && !productsIn(list[i + 1]).proposed.length ? list[i + 1] : "";
    const use = /** @type {"" | "not_started" | "stopped"} */ (useOf(clause) || (known.length && next ? useOf(next) : ""));
    if (!known.length && !(BOUGHT.test(clause) && THING.test(clause))) return;
    if (known.length) for (const product of known) out.push({ words: clause.slice(0, 60), product, use });
    else if (!use) out.push({ words: clause.slice(0, 60), product: "", use: "" });
  });
  return out;
}

/**
 * A product the patient took of their own accord, added as current: the tables' entry when they name it, else the
 * patient's words as its name — flagged to verify (the label in hand, when it was started); the review cannot check it
 * and says so.  @param {Encounter} rec @param {{ words: string, product: string }} b @param {string} id @param {number} now
 */
export function addBought(rec, b, id, now) {
  const known = Boolean(b.product && PRODUCT[b.product]);
  const m = medFrom(known ? b.product : "custom", id, now);
  Object.assign(m, { status: "current", source: "self", note: `患者自述：「${b.words}」`.slice(0, 200) });
  if (!known) Object.assign(m, { product: "custom", name: b.words.slice(0, 60), note: "原话保留，待核实：看包装（成分）与开始时间".slice(0, 200) });
  rec.meds.push(m);
  log(rec, now, frozen(rec) ? "medicine after freeze" : "medicine", `+${known ? b.product : "custom"} (self, follow-up)`);
  return m;
}

/**
 * The red flags asked again at a follow-up: the universal screen's, and what the pathway's own urgent rules read (the
 * knee's; a specialty's emergency and urgent rules) — current risks first, whatever the last visit found.
 * @param {Encounter} rec @returns {string[]}
 */
export function recheckIds(rec) {
  // the knee pathway's own urgent rules (a case of it opened from a complaint has a specialty too: both are read)
  const knee = !rec.consult || packOf(rec) === "knee_pain" ? URGENT.flatMap((u) => ruleReads(u)) : [];
  const specialty = rec.consult?.specialty
    ? packFor(rec.consult.specialty).rules.filter((r) => r.level === "emergency" || r.level === "urgent").flatMap((r) => ruleReads(r)) : [];
  // only findings a record holds: a rule's derived facts (age_65, female) are the measures', never asked as flags
  return [...new Set([...FLAG_IDS, ...knee, ...specialty])].filter(isFinding);
}

/** The medicines the follow-up asks about: those the decision was signed with, still on the list. @param {Encounter} rec @returns {Med[]} */
export function toAsk(rec) {
  const signed = new Set((rec.decision?.basis?.meds || []).map((m) => m.id));
  return rec.meds.filter((m) => (signed.size ? signed.has(m.id) : m.status !== "stopped"));
}

/**
 * Whether the follow-up is due: none to do (no decision), done (one recorded after the decision), due (the review date
 * not past), or missing — the review date past with none recorded: missing, which says nothing of benefit.
 * A date ends at its end, in China (UTC+8).  @param {Encounter} rec @param {number} now
 * @returns {"none" | "done" | "due" | "missing"}
 */
export function followState(rec, now) {
  const d = rec.decision;
  if (!d) return "none";
  if (rec.followups.some((f) => f.at >= d.at)) return "done";
  if (!d.reviewOn) return "due";
  return now > Date.parse(`${d.reviewOn}T23:59:59+08:00`) ? "missing" : "due";
}

/**
 * The four lines of the note, each a list of phrases (the view translates and joins them; the clinician confirms what
 * the page shows): the goal and how it changed; the actual use and the patient's own changes; tolerability and new risks;
 * the next review and who does it.
 * @param {Encounter} rec
 * @param {Pick<FollowUp, "outcome"> & Partial<FollowUp>} fu the follow-up as entered so far
 * @param {{ flagName?: (id: string) => string, names?: (m: Med) => string, goalName?: (id: string) => string }} [o] how a red flag, a
 *   medicine and one of the pathway's goals are named where shown
 * @returns {Part[][]}
 */
export function fourLines(rec, fu, o = {}) {
  const meds = toAsk(rec);
  const uses = new Map((fu.meds || []).map((m) => [m.id, m.use]));
  const selfMeds = rec.meds.filter((m) => m.source === "self" && m.status === "current" && (!rec.decision || m.known >= rec.decision.at));
  const name = o.names || ((/** @type {Med} */ m) => m.name || PRODUCT[m.product]?.zh || m.product);
  const useOf = (/** @type {Med} */ m) => uses.get(m.id) || "unknown";
  const notAsPlanned = meds.some((m) => useOf(m) !== "as_planned");
  const changedOwn = meds.some((m) => useOf(m) === "changed" || useOf(m) === "stopped") || selfMeds.length > 0;
  const unclear = meds.some((m) => useOf(m) === "unknown" || useOf(m) === "not_started");

  // 1 · the goal and how it changed — an improvement observed, never credited to the formula
  /** @type {Part[]} */
  const goal = [];
  // the goal the patient chose (as written, or the pathway's own), else the complaint — said to be no goal of its own
  const chosen = rec.goals[0] ? (o.goalName ? o.goalName(rec.goals[0]) : GOALS.find(([id]) => id === rec.goals[0])?.[1] || rec.goals[0]) : "";
  if (fu.goal || chosen) goal.push({ zh: "目标：{0}", args: [fu.goal || chosen] });
  else if (rec.consult?.complaint) goal.push({ zh: "主诉：{0}（未写可比的目标）", args: [rec.consult.complaint] });
  else goal.push({ zh: "目标未记录", args: [] });
  if (typeof fu.before === "number" && typeof fu.after === "number") goal.push({ zh: "上次 {0}，本次 {1}", args: [fu.before, fu.after] });
  if (!fu.outcome) goal.push({ zh: "结局未记录：不能判断有无获益", args: [] });
  else goal.push({ zh: OUTCOME_ZH[fu.outcome], args: [] });
  if (fu.outcome === "better") goal.push(changedOwn ? { zh: "同期有自行用药或用法改变：好转不能归因于上次方药", args: [] }
    : unclear ? { zh: "用药情况不全：好转不能归因于上次方药", args: [] } : { zh: "好转与上次方药的关系未定", args: [] });
  if ((fu.outcome === "same" || fu.outcome === "worse") && notAsPlanned) goal.push({ zh: "未按计划使用：不能据此判断无效", args: [] });

  // 2 · the actual use and the patient's own changes
  /** @type {Part[]} */
  const use = meds.map((m) => ({ zh: "{0}：{1}", args: [name(m), USE_ZH[uses.get(m.id) || "unknown"]] }));
  for (const m of selfMeds) use.push(m.product === "custom" ? { zh: "自行加用：「{0}」（待核实）", args: [m.name] } : { zh: "自行加用：{0}", args: [name(m)] });
  if (!use.length) use.push({ zh: "未用药，或用药情况未记录", args: [] });

  // 3 · tolerability and new risks
  /** @type {Part[]} */
  const risk = [fu.adverse ? { zh: "不适：{0}", args: [fu.adverse] } : fu.outcome === "adverse" ? { zh: "不良反应：未写明", args: [] } : { zh: "未诉不适", args: [] }];
  if (fu.flags?.length) risk.push({ zh: "新出现：{0}", args: [fu.flags.map(o.flagName || ((id) => id)).join("、")] });
  else risk.push(fu.screened ? { zh: "红旗征象已复查，未见", args: [] } : { zh: "红旗征象尚未复查", args: [] });
  if (selfMeds.some((m) => m.product === "custom")) risk.push({ zh: "自行加用的品种待核实：联合用药是否安全暂不判断", args: [] });

  // 4 · the next review and who does it
  /** @type {Part[]} */
  const next = fu.next && fu.owner ? [{ zh: "下次复诊：{0}；负责人：{1}", args: [fu.next, fu.owner] }] : [{ zh: "下次复诊与负责人未定", args: [] }];
  return [goal, use, risk, next];
}

/** Whether the note may be confirmed: the outcome, the red flags asked again, the next review and who does it. @param {Partial<FollowUp>} fu */
export const confirmable = (fu) => Boolean(fu.outcome && fu.screened && fu.next && fu.owner);

/**
 * The five records of an encounter the proposal asks every evaluation to keep: the clinician's initial judgment, the
 * suggestions shown, the final decision, what the patient did, the outcome — and whether there is a baseline at all
 * (an encounter without an initial judgment is analysed apart from decision change).  @param {Encounter} rec
 */
export function fiveRecords(rec) {
  const last = rec.followups.at(-1);
  return {
    initial: rec.plan.tcm || "", shown: rec.shown.length, readingsShown: rec.audit.filter((a) => a.what === "readings shown").map((a) => a.detail),
    final: rec.decision ? [...rec.decision.final] : null,
    did: last?.meds ? last.meds.map((m) => `${m.id}:${m.use}`) : null, outcome: last?.outcome || null,
    readings: (rec.readings || []).map((r) => `${r.id}:${r.action}`), baseline: Boolean(rec.plan.tcm),
  };
}
