// @ts-check
// The safeguards every pathway shares (docs/clinic.md; ADR 0051).  One triage, read first and before anything routine:
// the universal red flags and NEWS2, the specialty's own rules and, on a rule pathway, the pathway's own urgent rules.
// Then the population the pathway is for.  Routine care — a pathway's items, a medicine, a formula — is open only when
// nothing urgent is met, nothing is not yet ruled out, the red-flag screen is complete and the patient is one the pathway
// is for.  While it is closed, what may be recorded and signed is what clarifies (the questions), the clinician's own
// assessment and a handoff: never a routine item, which stays in the record, paused, to be reviewed once the risk is
// settled.  Each pathway reads the gate the same way: its suggestions, its selections, its drafts and its signature.

import { triage } from "./triage.js";
import { SPECIALTY_REVIEW_BY, ageStates, packFor } from "./specialty.js";
import { packOf } from "./specialties.js";
import { REVIEW_BY } from "./knowledge.js";
import { UNIVERSAL_REVIEW_BY } from "./universal.js";

/** @typedef {import("./record.js").Encounter} Encounter */
/** @typedef {Record<string, import("./knowledge.js").State>} States */
/** @typedef {{ id: string, level: string, raise: string[] }} Met */
/** @typedef {{ id: string, level?: string, waits: string[] }} Pending */
/** @typedef {"" | "urgent" | "pending" | "screen" | "child" | "age"} Why  why routine care is closed ("": it is open) */

/**
 * The population a rule pathway is for: adult knee pain is NICE NG226's, "people aged 16 and over".  A general
 * consultation is for anyone (the page says when its screen is an adult's).
 * @type {Record<string, { minAge: number }>}
 */
export const POPULATION = { knee_pain: { minAge: 16 } };

/**
 * Whether the patient is one the pathway is for: "" yes (or no pathway), "age" not known yet, "child" too young.
 * @param {Encounter} rec
 */
export function populationOf(rec) {
  const p = POPULATION[packOf(rec)];
  if (!p) return "";
  if (rec.age === null || rec.age === undefined) return "age";
  return rec.age < p.minAge ? "child" : "";
}

/**
 * The gate over an encounter's facts as they are (or as a question supposes them).
 * @param {Encounter} rec @param {States} st the findings' states (record.js statesOf)
 * @param {(st: States) => { met: { id: string, raise?: string[] }[], pending: Pending[] }} [own] the pathway's own urgent rules,
 *   read over the same facts the triage reads (the vital signs' among them)
 */
export function gate(rec, st, own) {
  const pack = packFor(rec.consult?.specialty || "");
  const tri = triage({ ...st, ...ageStates(rec.age) }, rec.consult?.vitals || null, { age: rec.age }, { flags: pack.flags.map((f) => f.id), rules: pack.rules });
  const mine = own ? own(tri.states) : { met: [], pending: [] };
  /** @type {Met[]} */
  const met = [...mine.met.map((m) => ({ id: m.id, level: "urgent", raise: m.raise || [] })), ...tri.met.map((m) => ({ id: m.id, level: m.level, raise: [] }))];
  /** @type {Pending[]} */
  const pending = [...mine.pending.map((p) => ({ ...p, level: "urgent" })), ...tri.pending];
  // an emergency or urgent rule not yet ruled out closes routine care; a referral, a contraindication or a caution not yet
  // ruled out is asked before the signature, the rest of the plan going on (general.js, engine.js)
  const urgentPending = pending.filter((p) => p.level === "emergency" || p.level === "urgent");
  const population = populationOf(rec);
  /** @type {Why} */
  const why = met.length ? "urgent" : urgentPending.length ? "pending" : !tri.screened ? "screen" : /** @type {Why} */ (population);
  return { tri, pack, met, pending, population, routine: !why, why, states: tri.states };
}

/**
 * The tables past their review date at `now` (the review's F01), the earliest first: the knee pathway's and the
 * medicines' (knowledge.js), the universal screen's, the specialties'.  The routine advice they support waits; a decision
 * is signed only with a manual review recorded — who reviewed it, against which current sources —, and a handoff always.
 * A date lapses at its end, in China (UTC+8).
 * @param {number} now @returns {{ tables: "knee" | "universal" | "specialty", by: string }[]}
 */
export function lapsed(now) {
  /** @type {["knee" | "universal" | "specialty", string][]} */
  const all = [["knee", REVIEW_BY], ["universal", UNIVERSAL_REVIEW_BY], ["specialty", SPECIALTY_REVIEW_BY]];
  return all.filter(([, by]) => now > Date.parse(`${by}T23:59:59+08:00`)).map(([tables, by]) => ({ tables, by })).sort((a, b) => a.by.localeCompare(b.by));
}

/** What a decision needs while the tables have lapsed (F01): a manual review recorded.  */
export const MANUAL = "规则已过复核期（{0}）：签署前须记录人工复核——由谁、依据哪些现行来源";

/** What a closed gate says: why routine care waits (a message of its own, in the page's language).  @type {Record<Why, string>} */
export const WHY = {
  "": "",
  urgent: "急症优先：常规方案暂停",
  pending: "尚未排除的急症：先回答其问题，常规方案暂停",
  screen: "危险信号尚未筛查完：常规方案暂停",
  child: "本路径仅适用于16岁及以上：常规方案不适用，请按儿科评估",
  age: "须先填写年龄：本路径仅适用于16岁及以上",
};
