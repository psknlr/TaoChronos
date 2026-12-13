// @ts-check
// The universal screen of a consultation (docs/clinic.md, the red flags): NEWS2 from the vital signs, and the universal
// rules over the red-flag findings — each met (emergency or urgent care first), not yet ruled out (a finding it reads is
// present and another it needs is unknown: ask), or not yet screened (every finding it reads unknown).  The screen is
// complete once no red-flag finding is unknown: a plan is drafted, and a decision signed, only then.

import { FLAG_IDS, NEWS2_BANDS, UNIVERSAL } from "./universal.js";
import { named, open, tri, waitsFor } from "./facts.js";
import { DERIVED } from "./knowledge.js";

/** @typedef {import("./facts.js").States} States */
/** @typedef {{ rr: number | null, spo2: number | null, o2: boolean | null, sbp: number | null, hr: number | null, acvpu: "A" | "C" | "V" | "P" | "U" | null, temp: number | null, known: number }} Vitals */
/**
 * @typedef {{ applicable: boolean, why: "" | "child" | "pregnancy", score: number, parts: Record<string, number>, complete: boolean,
 *   single3: boolean, level: "" | "low" | "low-medium" | "medium" | "high", missing: string[] }} News2
 */

const PARAMS = ["rr", "spo2", "o2", "sbp", "hr", "acvpu", "temp"];

/** The points of a value in its bands.  @param {number} v @param {number[][]} bands */
const band = (v, bands) => /** @type {number} */ (bands.find(([upper]) => v <= upper)?.[1] ?? 0);

/**
 * NEWS2 on the vital signs recorded: each parameter's points, the sum, and the clinical response it calls for.  With a
 * parameter missing the sum can only rise, so only what it already reaches is said (a single 3 counts whatever the rest).
 * Not for under 16s, nor in pregnancy (RCP 2017).
 * @param {Vitals | null} v @param {{ age: number | null, pregnant: boolean }} who @returns {News2}
 */
export function news2(v, who) {
  /** @type {News2} */
  const out = { applicable: true, why: "", score: 0, parts: {}, complete: false, single3: false, level: "", missing: [] };
  if (who.age !== null && who.age < 16) return { ...out, applicable: false, why: "child" };
  if (who.pregnant) return { ...out, applicable: false, why: "pregnancy" };
  const x = v || /** @type {Vitals} */ ({ rr: null, spo2: null, o2: null, sbp: null, hr: null, acvpu: null, temp: null, known: 0 });
  for (const k of ["rr", "spo2", "sbp", "hr", "temp"]) {
    const val = /** @type {any} */ (x)[k];
    if (typeof val === "number") out.parts[k] = band(val, /** @type {any} */ (NEWS2_BANDS)[k]);
  }
  if (x.o2 !== null && x.o2 !== undefined) out.parts.o2 = x.o2 ? 2 : 0;
  if (x.acvpu) out.parts.acvpu = x.acvpu === "A" ? 0 : 3;
  out.missing = PARAMS.filter((k) => !(k in out.parts));
  out.complete = out.missing.length === 0;
  out.score = Object.values(out.parts).reduce((a, b) => a + b, 0);
  out.single3 = Object.values(out.parts).some((p) => p === 3);
  if (out.score >= 7) out.level = "high";
  else if (out.score >= 5) out.level = "medium";
  else if (out.single3) out.level = "low-medium";
  else if (out.complete) out.level = "low";
  return out;
}

/** @typedef {{ id: string, level: "emergency" | "urgent" | "soon" | "block" | "caution", when: (f: import("./universal.js").Reads) => boolean }} AnyRule */

/**
 * The screen over the facts as they are, the vital signs among them: a temperature of 38 °C or more is fever, a
 * consciousness other than alert is a reduced level of consciousness, whatever was answered before (a measurement
 * outranks an answer; it never makes a finding absent).  The universal rules always; a specialty's own (specialty.js)
 * beside them, its findings screened with the universal ones.  A rule met at emergency or urgent level comes first and
 * stops the routine plan; one at "soon" (a referral within weeks, such as a suspected-cancer pathway) is said, and the
 * decision must say who refers, without stopping the plan.
 * @param {States} recorded the findings' states (record.js statesOf) @param {Vitals | null} vitals @param {{ age: number | null }} who
 * @param {{ flags: string[], rules: AnyRule[] }} [pack] the specialty's own findings and rules
 */
export function triage(recorded, vitals, who, pack = { flags: [], rules: [] }) {
  const st = { ...recorded };
  if (typeof vitals?.temp === "number" && vitals.temp >= 38) st.fever = "present";
  if (vitals?.acvpu && vitals.acvpu !== "A") st.reduced_consciousness = "present";
  const none = new Set();
  const ids = [...new Set([...FLAG_IDS, ...pack.flags])];
  /** @type {{ id: string, level: "emergency" | "urgent" }[]} */
  const met = [];
  /** @type {{ id: string }[]} */
  const soon = [], blocks = [], cautions = [];
  /** @type {{ id: string, level: string, waits: string[] }[]} */
  const pending = [];
  // a finding reported raises a rule's questions; what the measures give (an age threshold, the sex, the BMI) does not
  // by itself: a woman of 65 is not asked every rule that names women or that age
  const told = (/** @type {string} */ id) => st[id] === "present" && !DERIVED.includes(id) && !/^age_\d+$/.test(id);
  for (const u of [...UNIVERSAL, ...pack.rules]) {
    const t = tri(u.when, st, none);
    if (t === "yes") {
      if (u.level === "soon") soon.push({ id: u.id });
      else if (u.level === "block") blocks.push({ id: u.id });
      else if (u.level === "caution") cautions.push({ id: u.id });
      else met.push({ id: u.id, level: u.level });
    }
    else if (t === "maybe" && named(u.when).some(told)) {
      // what would settle it: every finding it names, the screen's and its own, and an age or sex it reads (asked where
      // they are entered)
      const all = named(u.when);
      const waits = waitsFor(u.when, st, none, [...new Set([...ids, ...all])]);
      pending.push({ id: u.id, level: u.level, waits: waits.length ? waits : all.filter((id) => open(st, id)) });
    }
  }
  const score = news2(vitals, { age: who.age, pregnant: st.pregnancy === "present" });
  if (score.level === "high") met.push({ id: "u_news2_high", level: "emergency" });
  else if (score.level === "medium" || score.level === "low-medium") met.push({ id: "u_news2_urgent", level: "urgent" });
  const unscreened = FLAG_IDS.filter((id) => open(st, id));
  return { met, soon, blocks, cautions, pending, unscreened, screened: unscreened.length === 0, news2: score, child: who.age !== null && who.age < 16, states: st };
}

/** The labels and actions of the two NEWS2 rules, beside the universal ones. */
export const NEWS2_RULES = {
  u_news2_high: { zh: "NEWS2 ≥ 7：高风险", act: "紧急或急救处理（如呼叫120），须有危重症处理能力的团队；记录交接", src: [["news2", "Chart 2"]] },
  u_news2_urgent: { zh: "NEWS2 5–6，或单项 3 分：须紧急评估", act: "由能评估与处理急症的临床医师紧急评估；记录交接", src: [["news2", "Chart 2"]] },
};
