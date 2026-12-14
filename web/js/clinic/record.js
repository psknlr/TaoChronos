// @ts-check
// An encounter as TaoClin keeps it (docs/clinic.md): the facts a clinician records, each with two clocks — when it
// occurred and when it reached the clinician —; the medicines (current, stopped, proposed; mutually exclusive ones in
// an alternative group); the clinician's own initial plan, frozen with a snapshot of exactly what was known at that
// moment before any suggestion is shown; what was shown; the decision (what was accepted or rejected and why, who signs
// it, when it is reviewed); and what happened next.  Every change is written to the encounter's audit log.  An encounter
// holds no name, identity number, telephone or record number (privacy.js refuses them); the patient is a pseudonym.
//
// A consultation in any specialty (`consult`, docs/clinic.md): its specialty, chief complaint and rule pack (none: a
// general consultation), the vital signs, the facts in the clinician's words (each present or absent, with who first
// stated it), the conversation with the assistant, and the passages it was given; its decision has a diagnosis and plan
// items in words.  An encounter made before has none, and follows the knee pack.

import { DERIVED, FINDINGS, VERSION } from "./knowledge.js";
import { FLAG_IDS, NEW_FLAG_IDS, UNIVERSAL_VERSION } from "./universal.js";
import { PACK_IDS, SPECIALTY_IDS } from "./specialties.js";
import { PACK_FLAG_IDS, RETIRED_FLAG_IDS, SPECIALTY_FLAG_IDS, SPECIALTY_VERSION } from "./specialty.js";
import { SCORES, scoreOf, valuesOk } from "./scores.js";

/** @typedef {import("./knowledge.js").State} State */
/** @typedef {{ state: State, at: string, known: number, note: string }} Fact  `at`: when it occurred (a date or a span, as known); `known`: when it reached the clinician */
/** @typedef {{ ingredient: string, mg: number | null }} Dose  a daily amount, from the label in hand; null while unknown */
/**
 * @typedef {{ id: string, product: string, name: string, items: Dose[], route: "oral" | "topical",
 *   status: "current" | "stopped" | "proposed", source: "prescription" | "self" | "herbal" | "food" | "supplement",
 *   alt: string, note: string, known: number, strength?: string, start?: string, stop?: string, review?: MedCheck }} Med
 *   `strength`: the product's, from its package; `start`, `stop`: when it was actually started and stopped, as known;
 *   `review`: its check recorded (checkMed)
 */
/** @typedef {{ role: string, at: number, note: string }} MedCheck  a medicine's check: by a role (never a name), when, what was checked */
/** @typedef {import("./triage.js").Vitals} Vitals */
/** @typedef {{ id: string, text: string, state: "present" | "absent", known: number, by: "clinician" | "assistant" }} Note  a fact in words */
/** @typedef {{ text: string, finding: string, flag: string }} Ask  a question the assistant suggests (`flag`: the red flag it settles) */
/** @typedef {{ text: string, state: "present" | "absent", flag: string }} Proposed  a fact the assistant read in the clinician's words, until confirmed */
/** @typedef {{ name: string, likelihood: "high" | "moderate" | "low", for: string[], against: string[], next: string }} Diff */
/** @typedef {{ pattern: string, basis: string[], cites: string[] }} Tcm */
/**
 * @typedef {{ id: string, kind: "investigation" | "nondrug" | "medicine" | "formula" | "referral" | "followup" | "safety",
 *   text: string, why: string, cites: string[], product: string, dosed: boolean }} PlanItem  `product`: the tables' product it names, or ""
 */
/**
 * @typedef {{ at: number, role: "agent" | "clinician", kind: "ask" | "assess" | "plan" | "said", text: string, asks: Ask[], facts: Proposed[],
 *   diff: Diff[], tcm: Tcm | null, items: PlanItem[], cites: string[], model: string }} Turn
 */
/** @typedef {{ id: string, book: string, title: string, text: string }} Passage  a passage of the corpus the assistant was given */
/** @typedef {{ values: Record<string, number | boolean>, known: number }} ScoreEntry  a score's items as answered (scores.js) */
/**
 * @typedef {{ specialty: string, complaint: string, pack: string, vitals: Vitals | null, notes: Note[], turns: Turn[], evidence: Passage[],
 *   lastNote?: number, scores?: Record<string, ScoreEntry> }} Consult  `lastNote`: the last note number given
 */
/** @typedef {{ id: string, kind: string, text: string, by: "clinician" | "assistant" }} DecisionItem */
/**
 * @typedef {{ age: number | null, sex: "female" | "male" | null, bmi: number | null, goals: string[], findings: Record<string, Fact>, meds: Med[], cutoff: number,
 *   notes?: Note[], vitals?: Vitals | null }} Snapshot
 */
/** @typedef {{ actions: string[], done: string[], note: string, frozen: number, snapshot: Snapshot | null, silent: boolean }} Plan */
/** @typedef {{ verdict: "accept" | "reject", reason: string }} Verdict */
/**
 * @typedef {{ at: number, final: string[], verdicts: Record<string, Verdict>, role: string, reviewOn: string, handoff: string,
 *   note: string, added: string[], removed: string[], diagnosis?: string, items?: DecisionItem[], tables?: string, paused?: string[] }} Decision
 *   `tables`: the versions of the tables a consultation's decision was made under; `paused`: the routine items a closed gate
 *   (gate.js) kept out of a decision signed with a handoff — "a:<action>", "m:<medicine id>", "i:<decision item id>" —, kept in
 *   the record and reviewed again once the risk is settled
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
 *   completed: string[], settings: Settings, audit: AuditEntry[], knowledge: string, consult?: Consult }} Encounter
 */

export const SCHEMA = 1;
const STATES = new Set(["present", "absent", "unknown", "conflicting"]);
const KNOWN_IDS = new Set([...FINDINGS.map((f) => f.id), ...NEW_FLAG_IDS, ...SPECIALTY_FLAG_IDS, ...RETIRED_FLAG_IDS]);
/** How much a consultation keeps: what the clinician and the assistant said, and the passages it was given. */
export const CONSULT_LIMITS = { notes: 300, turns: 300, evidence: 40, items: 40, text: 2000 };

/**
 * A new encounter: of the knee pack unless `consult` says otherwise (a specialty, a chief complaint, a pack or none).
 * @param {{ id: string, now: number, synthetic: boolean, patient?: string, consult?: { specialty: string, complaint: string, pack: string } }} o
 * @returns {Encounter}
 */
export function newEncounter({ id, now, synthetic, patient = "", consult }) {
  const rec = /** @type {Encounter} */ ({
    schema: SCHEMA, id, created: now, updated: now, synthetic, patient: cleanPseudonym(patient) || (synthetic ? "DEMO" : "P1"),
    episode: "E1", visit: 1, age: null, sex: null, bmi: null, goals: [], goalNote: "", findings: {}, meds: [],
    plan: { actions: [], done: [], note: "", frozen: 0, snapshot: null, silent: false }, shown: [], decision: null, followups: [],
    completed: [], settings: { rarity: true, denominator: synthetic ? "synthetic" : "local", prefer: [], preferOn: false },
    audit: [], knowledge: VERSION,
  });
  if (consult) {
    rec.consult = { specialty: SPECIALTY_IDS.has(consult.specialty) ? consult.specialty : "general", complaint: String(consult.complaint || "").trim().slice(0, 200),
      pack: PACK_IDS.has(consult.pack) ? consult.pack : "", vitals: null, notes: [], turns: [], evidence: [] };
  }
  log(rec, now, "created", `${synthetic ? "synthetic" : "de-identified"}${consult ? ` · ${rec.consult?.specialty} · ${rec.consult?.pack || "general"}` : ""}`);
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
 * A vital sign recorded, changed or cleared (null): within its plausible range, or refused.
 * @param {Encounter} rec @param {"rr" | "spo2" | "o2" | "sbp" | "hr" | "acvpu" | "temp"} key @param {any} value @param {number} now
 */
export function setVital(rec, key, value, now) {
  if (!rec.consult) return false;
  const v = rec.consult.vitals ||= { rr: null, spo2: null, o2: null, sbp: null, hr: null, acvpu: null, temp: null, known: now };
  /** @type {any} */
  let x = null;
  if (key === "o2") x = value === true || value === false ? value : null;
  else if (key === "acvpu") x = ["A", "C", "V", "P", "U"].includes(value) ? value : null;
  else if (value !== "" && value !== null && value !== undefined) {
    const n = Number(value);
    const r = VITAL_RANGES[key];
    if (!Number.isFinite(n) || n < r[0] || n > r[1]) return false;
    x = key === "temp" ? Math.round(n * 10) / 10 : Math.round(n);
  }
  if (/** @type {any} */ (v)[key] === x) return false;
  log(rec, now, frozen(rec) ? "vital after freeze" : "vital", `${key}: ${/** @type {any} */ (v)[key] ?? "?"} → ${x ?? "?"}`);
  /** @type {any} */ (v)[key] = x;
  v.known = now;
  return true;
}
/** @type {Record<string, [number, number]>} */
const VITAL_RANGES = { rr: [1, 80], spo2: [50, 100], sbp: [40, 300], hr: [20, 250], temp: [30, 45] };

/**
 * An item of a score answered, changed, or cleared (null): within what the score allows (scores.js), or refused.
 * @param {Encounter} rec @param {string} id the score @param {string} item @param {number | boolean | null} value @param {number} now
 */
export function setScore(rec, id, item, value, now) {
  const sc = SCORES[id];
  if (!rec.consult || !sc) return false;
  const all = rec.consult.scores ||= {};
  const entry = all[id] || { values: {}, known: now };
  const values = { ...entry.values };
  if (value === null) delete values[item]; else values[item] = value;
  // one of a group ticked: the others of the group are not (CHA₂DS₂-VASc's age bands)
  const excl = /** @type {any} */ (sc.items.find((x) => x.id === item))?.excl;
  if (excl && value === true) for (const x of sc.items) if (x.id !== item && /** @type {any} */ (x).excl === excl && values[x.id] === true) values[x.id] = false;
  if (!valuesOk(id, values)) return false;
  if (entry.values[item] === values[item]) return false;
  all[id] = { values, known: now };
  log(rec, now, frozen(rec) ? "score after freeze" : "score", `${id}.${item}: ${entry.values[item] ?? "?"} → ${value ?? "?"}`);
  // what an answer asks again (PHQ-9's ninth item: the self-harm questions), however they were answered before
  const before = scoreOf(sc, entry.values).ask, after = scoreOf(sc, values).ask;
  for (const f of after.filter((x) => !before.includes(x))) if (rec.findings[f]?.state === "absent") setFinding(rec, f, "unknown", now);
  return true;
}

/**
 * A fact in words, present or absent: added (or, the same words already there, its state changed); who first stated it.
 * The caller has refused identifiers (privacy.js).
 * @param {Encounter} rec @param {string} text @param {"present" | "absent"} state @param {"clinician" | "assistant"} by @param {number} now
 */
export function addNote(rec, text, state, by, now) {
  if (!rec.consult || (state !== "present" && state !== "absent")) return null;
  const t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!t) return null;
  const same = rec.consult.notes.find((n) => n.text === t);
  if (same) {
    if (same.state === state) return same;
    log(rec, now, frozen(rec) ? "note after freeze" : "note", `${same.id}: ${same.state} → ${state}`);
    same.state = state;
    same.known = now;
    return same;
  }
  if (rec.consult.notes.length >= CONSULT_LIMITS.notes) return null;
  // a number never used before in this encounter (one withdrawn does not free its own)
  const used = Math.max(0, ...rec.consult.notes.map((n) => Number(n.id.slice(1)) || 0), rec.consult.lastNote || 0);
  rec.consult.lastNote = used + 1;
  const note = { id: `n${used + 1}`, text: t, state, known: now, by };
  rec.consult.notes.push(note);
  log(rec, now, frozen(rec) ? "note after freeze" : "note", `${note.id} ${state}${by === "assistant" ? " (assistant, confirmed)" : ""}`);
  return note;
}

/** A fact in words withdrawn.  @param {Encounter} rec @param {string} id @param {number} now */
export function removeNote(rec, id, now) {
  if (!rec.consult) return false;
  const n = rec.consult.notes.length;
  rec.consult.notes = rec.consult.notes.filter((x) => x.id !== id);
  if (rec.consult.notes.length === n) return false;
  log(rec, now, frozen(rec) ? "note after freeze" : "note", `${id} removed`);
  return true;
}

/**
 * A turn of the conversation kept (the oldest dropped past the limit), and the passages it cites with it.
 * @param {Encounter} rec @param {Omit<Turn, "at">} turn @param {number} now @param {Passage[]} [passages]
 */
export function addTurn(rec, turn, now, passages = []) {
  if (!rec.consult) return;
  rec.consult.turns.push({ ...structuredClone(turn), text: String(turn.text || "").slice(0, CONSULT_LIMITS.text), at: now });
  if (rec.consult.turns.length > CONSULT_LIMITS.turns) rec.consult.turns.splice(0, rec.consult.turns.length - CONSULT_LIMITS.turns);
  for (const x of passages) if (!rec.consult.evidence.some((e) => e.id === x.id)) rec.consult.evidence.push(structuredClone(x));
  if (rec.consult.evidence.length > CONSULT_LIMITS.evidence) rec.consult.evidence.splice(0, rec.consult.evidence.length - CONSULT_LIMITS.evidence);
  rec.updated = now;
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
  for (const id of [...DERIVED, "age_56"]) if (d[id]) st[id] = d[id];
  return st;
}

/** The findings derived from a measure, where it is given.  @param {{ age: number | null, sex: string | null, bmi: number | null }} r @returns {Record<string, State>} */
export function derived(r) {
  /** @type {Record<string, State>} */
  const out = {};
  if (r.age !== null && r.age !== undefined) out.age_45 = r.age >= 45 ? "present" : "absent";
  if (r.age !== null && r.age !== undefined) out.age_56 = r.age >= 56 ? "present" : "absent";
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
  /** @type {Snapshot} */
  const sn = { age: rec.age, sex: rec.sex, bmi: rec.bmi, goals: [...rec.goals], findings, meds: rec.meds.filter((m) => m.known <= cutoff), cutoff };
  if (rec.consult) {
    sn.notes = rec.consult.notes.filter((n) => n.known <= cutoff);
    sn.vitals = rec.consult.vitals && rec.consult.vitals.known <= cutoff ? rec.consult.vitals : null;
  }
  return structuredClone(sn);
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
 * changed from the initial plan is kept — the change of mind is the record most worth having.  A consultation's adds its
 * diagnosis and its plan items in words.
 * @param {Encounter} rec
 * @param {{ final: string[], verdicts: Record<string, Verdict>, role: string, reviewOn: string, handoff?: string, note?: string, diagnosis?: string, items?: DecisionItem[], paused?: string[] }} d
 * @param {number} now
 */
export function decide(rec, d, now) {
  if (!frozen(rec)) throw new Error("plan not frozen");
  const initial = new Set(rec.plan.actions);
  const final = [...new Set(d.final)];
  rec.decision = { at: now, final, verdicts: structuredClone(d.verdicts), role: d.role, reviewOn: d.reviewOn || "", handoff: d.handoff || "",
    note: d.note || "", added: final.filter((a) => !initial.has(a)), removed: [...initial].filter((a) => !final.includes(a)) };
  if (d.paused?.length) rec.decision.paused = d.paused.slice(0, 60).map((/** @type {string} */ x) => String(x).slice(0, 80));
  if (rec.consult) {
    rec.decision.diagnosis = String(d.diagnosis || "").trim().slice(0, 300);
    rec.decision.items = structuredClone((d.items || []).slice(0, CONSULT_LIMITS.items));
    rec.decision.tables = `${UNIVERSAL_VERSION} · ${SPECIALTY_VERSION}`;
  }
  log(rec, now, "decision", rec.consult && !rec.consult.pack
    ? `${rec.decision.items?.length || 0} items (${rec.decision.items?.filter((i) => i.by === "assistant").length || 0} from the assistant) · ${d.role}`
    : `+${rec.decision.added.join(",") || "∅"} −${rec.decision.removed.join(",") || "∅"} · ${d.role}`);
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
  // a consultation's specialty, complaint, pack and facts in words go on; its vital signs, conversation and red flags do
  // not (they are asked again at every visit)
  if (prev.consult) {
    rec.consult = { ...structuredClone(prev.consult), vitals: null, turns: [], evidence: [], scores: {} };
    for (const id of [...FLAG_IDS, ...PACK_FLAG_IDS]) delete rec.findings[id];
  }
  log(rec, now, "next visit", `${prev.id} → visit ${rec.visit}`);
  return rec;
}

/**
 * A medicine's check recorded (the review's C02): by a role — a pharmacist's, say; never a name —, when, and what was
 * checked; with no role, the record of it withdrawn (the audit keeps both).
 * @param {Encounter} rec @param {string} id @param {{ role: string, note: string }} r @param {number} now
 */
export function checkMed(rec, id, r, now) {
  const m = rec.meds.find((x) => x.id === id);
  if (!m) return;
  if (r.role) m.review = { role: r.role.slice(0, 20), at: now, note: r.note.trim().slice(0, 200) };
  else delete m.review;
  log(rec, now, frozen(rec) ? "medicine after freeze" : "medicine", `${id} ${r.role ? `checked (${m.review?.role})` : "check withdrawn"}`);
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
      && MED_SOURCE.has(m.source) && str(m.alt, 8) && str(m.note, 200) && num(m.known) && Array.isArray(m.items) && m.items.length <= 50 && m.items.every(item)
      && ["strength", "start", "stop"].every((k) => m[k] === undefined || str(m[k], k === "strength" ? 40 : 20))
      && (m.review === undefined || (obj(m.review) && str(m.review.role, 20) && Boolean(m.review.role) && num(m.review.at) && str(m.review.note, 200)));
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
      || !str(d.handoff, 200) || !str(d.note, 600) || !strs(d.added, 100) || !strs(d.removed, 100) || !(d.paused === undefined || strs(d.paused, 60))) p.push("decision");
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
  if (rec.consult !== undefined) consultProblems(rec.consult, p);
  if (d && obj(d) && (d.diagnosis !== undefined || d.items !== undefined || d.tables !== undefined)) {
    const item = (/** @type {any} */ x) => obj(x) && str(x.id, 24) && str(x.kind, 24) && str(x.text, 200) && (x.by === "clinician" || x.by === "assistant");
    if (!str(d.diagnosis ?? "", 300) || !Array.isArray(d.items ?? []) || (d.items ?? []).length > CONSULT_LIMITS.items || !(d.items ?? []).every(item)
      || !str(d.tables ?? "", 200)) p.push("decision items");
  }
  if (plan?.snapshot && (plan.snapshot.notes !== undefined || plan.snapshot.vitals !== undefined)) {
    if (!Array.isArray(plan.snapshot.notes ?? []) || !(plan.snapshot.notes ?? []).every(noteOk) || !vitalsOk(plan.snapshot.vitals ?? null)) p.push("snapshot consult");
  }
  return p;
}

const ok = {
  obj: (/** @type {any} */ v) => Boolean(v) && typeof v === "object" && !Array.isArray(v),
  str: (/** @type {any} */ v, max = 2000) => typeof v === "string" && v.length <= max,
  num: (/** @type {any} */ v) => typeof v === "number" && Number.isFinite(v),
  strs: (/** @type {any} */ v, n = 6, max = 200) => Array.isArray(v) && v.length <= n && v.every((x) => typeof x === "string" && x.length <= max),
};
const numOr = (/** @type {any} */ v) => v === null || ok.num(v);
/** @param {any} v */
function vitalsOk(v) {
  return v === null || (ok.obj(v) && ["rr", "spo2", "sbp", "hr", "temp"].every((k) => numOr(v[k])) && (v.o2 === null || typeof v.o2 === "boolean")
    && (v.acvpu === null || ["A", "C", "V", "P", "U"].includes(v.acvpu)) && ok.num(v.known));
}
/** @param {any} n */
function noteOk(n) {
  return ok.obj(n) && ok.str(n.id, 12) && ok.str(n.text, 200) && (n.state === "present" || n.state === "absent") && ok.num(n.known) && (n.by === "clinician" || n.by === "assistant");
}
const KINDS = new Set(["investigation", "nondrug", "medicine", "formula", "referral", "followup", "safety"]);
/** @param {any} t */
function turnOk(t) {
  const ask = (/** @type {any} */ a) => ok.obj(a) && ok.str(a.text, 200) && ok.str(a.finding, 80) && ok.str(a.flag, 40);
  const fact = (/** @type {any} */ f) => ok.obj(f) && ok.str(f.text, 200) && (f.state === "present" || f.state === "absent") && ok.str(f.flag, 40);
  const diff = (/** @type {any} */ x) => ok.obj(x) && ok.str(x.name, 80) && ["high", "moderate", "low"].includes(x.likelihood) && ok.strs(x.for, 6, 120) && ok.strs(x.against, 6, 120) && ok.str(x.next, 160);
  const tcm = (/** @type {any} */ x) => x === null || (ok.obj(x) && ok.str(x.pattern, 40) && ok.strs(x.basis, 6, 120) && ok.strs(x.cites, 6, 80));
  const item = (/** @type {any} */ x) => ok.obj(x) && ok.str(x.id, 24) && KINDS.has(x.kind) && ok.str(x.text, 200) && ok.str(x.why, 300) && ok.strs(x.cites, 6, 80)
    && ok.str(x.product, 60) && typeof x.dosed === "boolean";
  return ok.obj(t) && ok.num(t.at) && (t.role === "agent" || t.role === "clinician") && ["ask", "assess", "plan", "said"].includes(t.kind) && ok.str(t.text, CONSULT_LIMITS.text)
    && Array.isArray(t.asks) && t.asks.length <= 3 && t.asks.every(ask) && Array.isArray(t.facts) && t.facts.length <= 12 && t.facts.every(fact)
    && Array.isArray(t.diff) && t.diff.length <= 6 && t.diff.every(diff) && tcm(t.tcm) && Array.isArray(t.items) && t.items.length <= 15 && t.items.every(item)
    && ok.strs(t.cites, 12, 80) && ok.str(t.model, 120);
}
/** What is wrong with a consultation's own fields.  @param {any} c @param {string[]} p */
function consultProblems(c, p) {
  if (!ok.obj(c) || !SPECIALTY_IDS.has(c.specialty) || !ok.str(c.complaint, 200) || !(c.pack === "" || PACK_IDS.has(c.pack))) { p.push("consult"); return; }
  if (!vitalsOk(c.vitals)) p.push("consult vitals");
  if (!Array.isArray(c.notes) || c.notes.length > CONSULT_LIMITS.notes || !c.notes.every(noteOk)
    || new Set(c.notes.map((/** @type {any} */ n) => n.id)).size !== c.notes.length) p.push("consult notes");
  if (c.lastNote !== undefined && !(Number.isInteger(c.lastNote) && c.lastNote >= 0 && c.lastNote <= 100000)) p.push("consult lastNote");
  if (c.scores !== undefined && (!ok.obj(c.scores) || !Object.entries(c.scores).every(([id, e]) => ok.obj(e) && ok.num(/** @type {any} */ (e).known)
    && valuesOk(id, /** @type {any} */ (e).values)))) p.push("consult scores");
  if (!Array.isArray(c.turns) || c.turns.length > CONSULT_LIMITS.turns || !c.turns.every(turnOk)) p.push("consult turns");
  const passage = (/** @type {any} */ x) => ok.obj(x) && ok.str(x.id, 80) && ok.str(x.book, 80) && ok.str(x.title, 120) && ok.str(x.text, 400);
  if (!Array.isArray(c.evidence) || c.evidence.length > CONSULT_LIMITS.evidence || !c.evidence.every(passage)) p.push("consult evidence");
}
