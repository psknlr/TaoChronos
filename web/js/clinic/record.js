// @ts-check
// An encounter as TaoClin keeps it (docs/clinic.md): the facts a clinician records, each with two clocks — when it
// occurred and when it reached the clinician —; the medicines (current, stopped, proposed; mutually exclusive ones in
// an alternative group); the clinician's own initial plan, frozen with a snapshot of exactly what was known at that
// moment before any suggestion is shown; what was shown; the decision (what was accepted or rejected and why, who signs
// it, when it is reviewed); and what happened next.  Every change is written to the encounter's audit log.  An encounter
// holds no name, identity number, telephone or record number (privacy.js refuses them); the patient is a pseudonym.

import { DERIVED, FINDINGS, VERSION } from "./knowledge.js";

/** @typedef {import("./knowledge.js").State} State */
/** @typedef {{ state: State, at: string, known: number, note: string }} Fact  `at`: when it occurred (a date or a span, as known); `known`: when it reached the clinician */
/** @typedef {{ ingredient: string, mg: number | null }} Dose  a daily amount, from the label in hand; null while unknown */
/**
 * @typedef {{ id: string, product: string, name: string, items: Dose[], route: "oral" | "topical",
 *   status: "current" | "stopped" | "proposed", source: "prescription" | "self" | "herbal" | "food" | "supplement",
 *   alt: string, note: string, known: number }} Med
 */
/** @typedef {{ age: number | null, sex: "female" | "male" | null, bmi: number | null, goals: string[], findings: Record<string, Fact>, meds: Med[], cutoff: number }} Snapshot */
/** @typedef {{ actions: string[], done: string[], note: string, frozen: number, snapshot: Snapshot | null, silent: boolean }} Plan */
/** @typedef {{ verdict: "accept" | "reject", reason: string }} Verdict */
/**
 * @typedef {{ at: number, final: string[], verdicts: Record<string, Verdict>, role: string, reviewOn: string, handoff: string,
 *   note: string, added: string[], removed: string[] }} Decision
 */
/** @typedef {{ at: number, on: string, outcome: "better" | "same" | "worse" | "adverse", walk: number | null, pain: number | null, used: string[], done: string[], note: string }} FollowUp */
/** @typedef {{ at: number, items: string[], version: string }} Shown */
/** @typedef {{ at: number, what: string, detail: string }} AuditEntry */
/** @typedef {"synthetic" | "sparse" | "incomplete" | "local"} Denominator */
/** @typedef {{ rarity: boolean, denominator: Denominator, prefer: string[], preferOn: boolean }} Settings */
/**
 * @typedef {{ schema: 1, id: string, created: number, updated: number, synthetic: boolean, patient: string, episode: string,
 *   visit: number, age: number | null, sex: "female" | "male" | null, bmi: number | null, goals: string[], goalNote: string,
 *   findings: Record<string, Fact>, meds: Med[], plan: Plan, shown: Shown[], decision: Decision | null, followups: FollowUp[],
 *   completed: string[], settings: Settings, audit: AuditEntry[], knowledge: string }} Encounter
 */

export const SCHEMA = 1;
const STATES = new Set(["present", "absent", "unknown", "conflicting"]);
const KNOWN_IDS = new Set(FINDINGS.map((f) => f.id));

/** A new encounter.  @param {{ id: string, now: number, synthetic: boolean, patient?: string }} o @returns {Encounter} */
export function newEncounter({ id, now, synthetic, patient = "" }) {
  const rec = /** @type {Encounter} */ ({
    schema: SCHEMA, id, created: now, updated: now, synthetic, patient: cleanPseudonym(patient) || (synthetic ? "DEMO" : "P1"),
    episode: "E1", visit: 1, age: null, sex: null, bmi: null, goals: [], goalNote: "", findings: {}, meds: [],
    plan: { actions: [], done: [], note: "", frozen: 0, snapshot: null, silent: false }, shown: [], decision: null, followups: [],
    completed: [], settings: { rarity: true, denominator: synthetic ? "synthetic" : "local", prefer: [], preferOn: false },
    audit: [], knowledge: VERSION,
  });
  log(rec, now, "created", synthetic ? "synthetic" : "de-identified");
  return rec;
}

/** A pseudonym: letters, digits, - and _ only, so it cannot carry a name.  @param {string} s */
export const cleanPseudonym = (s) => String(s || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24);

/** Write to the audit log.  @param {Encounter} rec @param {number} now @param {string} what @param {string} [detail] */
export function log(rec, now, what, detail = "") {
  rec.audit.push({ at: now, what, detail: String(detail).slice(0, 300) });
  rec.updated = now;
}

/** Whether the initial plan is frozen.  @param {Encounter} rec */
export const frozen = (rec) => Boolean(rec.plan.frozen);

/**
 * A finding recorded or changed: its state, and when it occurred (as known).  A change after the plan was frozen leaves
 * the frozen snapshot as it was; the audit says what changed and when.
 * @param {Encounter} rec @param {string} id @param {State} state @param {number} now @param {string} [at]
 */
export function setFinding(rec, id, state, now, at) {
  if (!KNOWN_IDS.has(id) || !STATES.has(state)) return false;
  const was = rec.findings[id];
  if (was && was.state === state && (at === undefined || was.at === at)) return false;
  if (state === "unknown" && !was?.note && !was?.at) delete rec.findings[id];
  else rec.findings[id] = { state, at: at ?? was?.at ?? "", known: now, note: was?.note || "" };
  log(rec, now, frozen(rec) ? "finding after freeze" : "finding", `${id}: ${was?.state || "unknown"} → ${state}`);
  return true;
}

/**
 * When a finding occurred, or a note on it, without changing its state (one not yet answered keeps them as unknown).
 * @param {Encounter} rec @param {string} id @param {{ at?: string, note?: string }} d @param {number} now
 */
export function noteFinding(rec, id, d, now) {
  if (!KNOWN_IDS.has(id)) return false;
  const x = rec.findings[id] || { state: /** @type {State} */ ("unknown"), at: "", known: now, note: "" };
  if (d.at !== undefined) x.at = String(d.at).trim().slice(0, 40);
  if (d.note !== undefined) x.note = String(d.note).trim().slice(0, 200);
  if (x.state === "unknown" && !x.at && !x.note) delete rec.findings[id];
  else rec.findings[id] = x;
  log(rec, now, frozen(rec) ? "finding detail after freeze" : "finding detail", id);
  return true;
}

/** Age, sex or BMI.  @param {Encounter} rec @param {"age" | "sex" | "bmi"} key @param {any} value @param {number} now */
export function setMeasure(rec, key, value, now) {
  let v = value;
  if (key === "sex") v = value === "female" || value === "male" ? value : null;
  else {
    const n = value === "" || value === null || value === undefined ? NaN : Number(value);
    v = Number.isFinite(n) && n > 0 && n < (key === "age" ? 120 : 80) ? Math.round(n * 10) / 10 : null;
  }
  if (rec[key] === v) return false;
  log(rec, now, frozen(rec) ? "measure after freeze" : "measure", `${key}: ${rec[key] ?? "?"} → ${v ?? "?"}`);
  /** @type {any} */ (rec)[key] = v;
  return true;
}

/**
 * The findings as states: what was recorded, with those the form derives from a measure in its place (age ≥ 45, sex,
 * BMI ≥ 24 on the Chinese adult scale, WS/T 428—2013).
 * @param {{ age: number | null, sex: "female" | "male" | null, bmi: number | null, findings: Record<string, Fact> }} r
 * @returns {Record<string, State>}
 */
export function statesOf(r) {
  /** @type {Record<string, State>} */
  const st = {};
  for (const [id, f] of Object.entries(r.findings)) st[id] = f.state;
  const d = derived(r);
  for (const id of DERIVED) if (d[id]) st[id] = d[id];
  return st;
}

/** The findings derived from a measure, where it is given.  @param {{ age: number | null, sex: string | null, bmi: number | null }} r @returns {Record<string, State>} */
export function derived(r) {
  /** @type {Record<string, State>} */
  const out = {};
  if (r.age !== null && r.age !== undefined) out.age_45 = r.age >= 45 ? "present" : "absent";
  if (r.sex) out.female = r.sex === "female" ? "present" : "absent";
  if (r.bmi !== null && r.bmi !== undefined) out.overweight = r.bmi >= 24 ? "present" : "absent";
  return out;
}

/**
 * What was known at `cutoff`: facts and medicines that had reached the clinician by then (a fact entered later is
 * unknown in it).
 * @param {Encounter} rec @param {number} cutoff @returns {Snapshot}
 */
export function snapshot(rec, cutoff) {
  /** @type {Record<string, Fact>} */
  const findings = {};
  for (const [id, f] of Object.entries(rec.findings)) if (f.known <= cutoff) findings[id] = { ...f };
  return structuredClone({ age: rec.age, sex: rec.sex, bmi: rec.bmi, goals: [...rec.goals], findings,
    meds: rec.meds.filter((m) => m.known <= cutoff), cutoff });
}

/** The plan frozen: the snapshot it was made on, and the time.  @param {Encounter} rec @param {number} now */
export function freeze(rec, now) {
  if (frozen(rec)) return false;
  rec.plan.frozen = now;
  rec.plan.snapshot = snapshot(rec, now);
  log(rec, now, "plan frozen", `${rec.plan.actions.join(", ") || "—"}${rec.plan.silent ? " (silent)" : ""}`);
  return true;
}

/** What was shown, when it differs from what was last shown.  @param {Encounter} rec @param {string[]} items @param {number} now */
export function noteShown(rec, items, now) {
  const last = rec.shown.at(-1);
  if (last && last.items.join("|") === items.join("|")) return false;
  rec.shown.push({ at: now, items: [...items], version: VERSION });
  log(rec, now, "shown", items.join(", "));
  return true;
}

/**
 * The decision: the final plan, a verdict and reason on each item shown, who signs it and when it is reviewed.  What
 * changed from the initial plan is kept — the change of mind is the record most worth having.
 * @param {Encounter} rec @param {{ final: string[], verdicts: Record<string, Verdict>, role: string, reviewOn: string, handoff?: string, note?: string }} d @param {number} now
 */
export function decide(rec, d, now) {
  if (!frozen(rec)) throw new Error("plan not frozen");
  const initial = new Set(rec.plan.actions);
  const final = [...new Set(d.final)];
  rec.decision = { at: now, final, verdicts: structuredClone(d.verdicts), role: d.role, reviewOn: d.reviewOn || "", handoff: d.handoff || "",
    note: d.note || "", added: final.filter((a) => !initial.has(a)), removed: [...initial].filter((a) => !final.includes(a)) };
  log(rec, now, "decision", `+${rec.decision.added.join(",") || "∅"} −${rec.decision.removed.join(",") || "∅"} · ${d.role}`);
}

/** A follow-up; what it reports done is no longer suggested.  @param {Encounter} rec @param {Omit<FollowUp, "at">} fu @param {number} now */
export function addFollowUp(rec, fu, now) {
  rec.followups.push({ ...structuredClone(fu), at: now });
  for (const a of fu.done) if (!rec.completed.includes(a)) rec.completed.push(a);
  log(rec, now, "follow-up", `${fu.on} ${fu.outcome}${fu.done.length ? ` done:${fu.done.join(",")}` : ""}`);
}

/**
 * The next visit of the same patient: the facts and the medicines carried over (with the times they were known; one
 * proposed stays proposed until someone confirms it was started), the plan new, and what has been done not suggested
 * again.
 * @param {Encounter} prev @param {string} id @param {number} now @returns {Encounter}
 */
export function nextVisit(prev, id, now) {
  const rec = newEncounter({ id, now, synthetic: prev.synthetic, patient: prev.patient });
  rec.episode = prev.episode;
  rec.visit = prev.visit + 1;
  rec.age = prev.age; rec.sex = prev.sex; rec.bmi = prev.bmi;
  rec.goals = [...prev.goals]; rec.goalNote = prev.goalNote;
  rec.findings = structuredClone(prev.findings);
  // the medicines current then, still current; those proposed, still proposed with their alternatives — nobody has yet
  // said which were started —; those stopped, not carried
  rec.meds = structuredClone(prev.meds.filter((m) => m.status === "current" || m.status === "proposed"));
  rec.plan.done = [...new Set([...prev.plan.done, ...prev.completed])];
  rec.settings = structuredClone(prev.settings);
  log(rec, now, "next visit", `${prev.id} → visit ${rec.visit}`);
  return rec;
}

/** Where the encounter is.  @param {Encounter} rec @returns {"facts" | "support" | "decided" | "followed"} */
export function stage(rec) {
  if (rec.followups.length) return "followed";
  if (rec.decision) return "decided";
  return frozen(rec) ? "support" : "facts";
}

const ROUTES = new Set(["oral", "topical"]);
const MED_STATUS = new Set(["current", "stopped", "proposed"]);
const MED_SOURCE = new Set(["prescription", "self", "herbal", "food", "supplement"]);
const OUTCOMES = new Set(["better", "same", "worse", "adverse"]);
const DENOMINATORS = new Set(["synthetic", "sparse", "incomplete", "local"]);

/**
 * What is wrong with an encounter read back or imported (empty when it is sound): every field the engine and the page
 * read, of its type and within its bounds — a snapshot once the plan is frozen, a decision only after —, so a damaged or
 * hostile file is refused whole rather than failing the page later.
 * @param {any} rec @returns {string[]}
 */
export function validate(rec) {
  /** @type {string[]} */
  const p = [];
  const obj = (/** @type {any} */ v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
  if (!obj(rec)) return ["not an object"];
  const str = (/** @type {any} */ v, max = 2000) => typeof v === "string" && v.length <= max;
  const num = (/** @type {any} */ v) => typeof v === "number" && Number.isFinite(v);
  const numOrNull = (/** @type {any} */ v) => v === null || num(v);
  const sex = (/** @type {any} */ v) => v === null || v === "female" || v === "male";
  const strs = (/** @type {any} */ v, max = 200) => Array.isArray(v) && v.length <= max && v.every((x) => str(x, 200));
  if (rec.schema !== SCHEMA) p.push("schema");
  if (!str(rec.id, 43) || !/^cl_[a-z0-9]{6,40}$/.test(rec.id)) p.push("id");
  for (const k of ["created", "updated"]) if (!num(rec[k])) p.push(k);
  if (typeof rec.synthetic !== "boolean") p.push("synthetic");
  if (!str(rec.patient, 24) || !rec.patient || cleanPseudonym(rec.patient) !== rec.patient) p.push("patient");
  if (!str(rec.episode, 24) || !/^[A-Za-z0-9_-]{1,24}$/.test(rec.episode)) p.push("episode");
  if (!Number.isInteger(rec.visit) || rec.visit < 1 || rec.visit > 999) p.push("visit");
  if (!numOrNull(rec.age) || !numOrNull(rec.bmi) || !sex(rec.sex)) p.push("measures");
  if (!strs(rec.goals, 50) || !str(rec.goalNote, 200)) p.push("goals");
  const findings = (/** @type {any} */ f, /** @type {string} */ at) => {
    if (!obj(f)) return void p.push(at);
    for (const [id, x] of Object.entries(f)) {
      if (!KNOWN_IDS.has(id)) p.push(`${at} ${id}`);
      else if (!obj(x) || !STATES.has(x.state) || !num(x.known) || !str(x.at, 40) || !str(x.note, 200)) p.push(`${at} ${id} shape`);
    }
  };
  const meds = (/** @type {any} */ ms, /** @type {string} */ at) => {
    const item = (/** @type {any} */ d) => obj(d) && str(d.ingredient, 60) && (d.mg === null || (num(d.mg) && d.mg >= 0));
    const med = (/** @type {any} */ m) => obj(m) && str(m.id, 40) && str(m.product, 60) && str(m.name, 60) && ROUTES.has(m.route) && MED_STATUS.has(m.status)
      && MED_SOURCE.has(m.source) && str(m.alt, 8) && str(m.note, 200) && num(m.known) && Array.isArray(m.items) && m.items.length <= 50 && m.items.every(item);
    if (!Array.isArray(ms) || ms.length > 100 || !ms.every(med)) p.push(at);
  };
  findings(rec.findings, "finding");
  meds(rec.meds, "meds");
  const plan = rec.plan;
  if (!obj(plan) || !strs(plan.actions, 100) || !strs(plan.done, 100) || !str(plan.note, 600) || !num(plan.frozen) || typeof plan.silent !== "boolean") p.push("plan");
  else if (plan.frozen) {
    const sn = plan.snapshot;
    if (!obj(sn) || !num(sn.cutoff) || !strs(sn.goals, 50) || !numOrNull(sn.age) || !numOrNull(sn.bmi) || !sex(sn.sex)) p.push("snapshot");
    else { findings(sn.findings, "snapshot finding"); meds(sn.meds, "snapshot meds"); }
  } else if (plan.snapshot !== null) p.push("snapshot before freeze");
  if (!Array.isArray(rec.shown) || rec.shown.length > 5000 || !rec.shown.every((/** @type {any} */ x) => obj(x) && num(x.at) && strs(x.items) && str(x.version, 60))) p.push("shown");
  const d = rec.decision;
  if (d !== null) {
    const verdict = (/** @type {any} */ v) => obj(v) && (v.verdict === "accept" || v.verdict === "reject") && str(v.reason, 40);
    if (!obj(d) || !num(d.at) || !strs(d.final, 100) || !obj(d.verdicts) || !Object.values(d.verdicts).every(verdict) || !str(d.role, 40) || !str(d.reviewOn, 20)
      || !str(d.handoff, 200) || !str(d.note, 600) || !strs(d.added, 100) || !strs(d.removed, 100)) p.push("decision");
    else if (!obj(plan) || !plan.frozen) p.push("decision before freeze");
  }
  const followup = (/** @type {any} */ f) => obj(f) && num(f.at) && str(f.on, 20) && OUTCOMES.has(f.outcome) && numOrNull(f.walk) && numOrNull(f.pain)
    && strs(f.used, 100) && strs(f.done, 100) && str(f.note, 200);
  if (!Array.isArray(rec.followups) || rec.followups.length > 200 || !rec.followups.every(followup)) p.push("followups");
  if (!strs(rec.completed, 100)) p.push("completed");
  const st = rec.settings;
  if (!obj(st) || typeof st.rarity !== "boolean" || !DENOMINATORS.has(st.denominator) || !strs(st.prefer, 50) || typeof st.preferOn !== "boolean") p.push("settings");
  if (!Array.isArray(rec.audit) || rec.audit.length > 20000 || !rec.audit.every((/** @type {any} */ a) => obj(a) && num(a.at) && str(a.what, 60) && str(a.detail, 300))) p.push("audit");
  if (!str(rec.knowledge, 60)) p.push("knowledge");
  return p;
}
