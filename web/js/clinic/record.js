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

import { DERIVED, FINDINGS, LASTING, RESPONSES, VERSION } from "./knowledge.js";
import { FLAG_IDS, NEW_FLAG_IDS, UNIVERSAL_VERSION } from "./universal.js";
import { PACK_IDS, SPECIALTY_IDS } from "./specialties.js";
import { LASTING_FLAG_IDS, PACK_FLAG_IDS, RETIRED_FLAG_IDS, SPECIALTY_FLAG_IDS, SPECIALTY_VERSION } from "./specialty.js";
import { SCORES, scoreOf, valuesOk } from "./scores.js";

/** @typedef {import("./knowledge.js").State} State */
/**
 * @typedef {{ state: State, at: string, known: number, note: string, words?: string }} Fact  `at`: when it occurred (a date or a span, as
 *   known); `known`: when it reached the clinician; `words`: the patient's own words it rests on, where it was read from them (capture.js)
 */
/** @typedef {{ ingredient: string, mg: number | null }} Dose  a daily amount, from the label in hand; null while unknown */
/**
 * @typedef {{ id: string, product: string, name: string, items: Dose[], route: "oral" | "topical",
 *   status: "current" | "stopped" | "proposed", source: "prescription" | "self" | "herbal" | "food" | "supplement",
 *   alt: string, note: string, known: number, strength?: string, start?: string, stop?: string, review?: MedCheck }} Med
 *   `strength`: the product's, from its package; `start`, `stop`: when it was actually started and stopped, as known;
 *   `review`: its check recorded (checkMed)
 */
/** @typedef {{ role: string, at: number, note: string }} MedCheck  a medicine's check: by a role (never a name), when, what was checked */
/**
 * @typedef {{ findings: Record<string, State>, meds: { id: string, product: string, name: string, status: string }[], vitals: Vitals | null,
 *   scores: Record<string, ScoreEntry>, notes: { text: string, state: "present" | "absent" }[] }} Basis
 *   what a decision was signed on (the review's F04): the findings known then, the medicines, the vital signs, the scores' answers and the
 *   facts in words — the second of an encounter's two snapshots (the first is the initial plan's, at the freeze)
 */
/** @typedef {import("./triage.js").Vitals} Vitals */
/** @typedef {{ id: string, text: string, state: "present" | "absent", known: number, by: "clinician" | "assistant" }} Note  a fact in words */
/** @typedef {{ text: string, finding: string, flag: string }} Ask  a question the assistant suggests (`flag`: the red flag it settles) */
/** @typedef {{ text: string, state: "present" | "absent", flag: string }} Proposed  a fact the assistant read in the clinician's words, until confirmed */
/** @typedef {{ name: string, likelihood: "high" | "moderate" | "low", for: string[], against: string[], next: string }} Diff */
/** @typedef {{ pattern: string, basis: string[], cites: string[] }} Tcm */
/**
 * @typedef {{ id: string, kind: "investigation" | "nondrug" | "medicine" | "formula" | "referral" | "followup" | "safety",
 *   text: string, why: string, cites: string[], product: string, dosed: boolean, unverified?: boolean }} PlanItem  `product`: the tables' product it names, or "";
 *   `unverified`: it cited a passage the assistant was not given — shown, never adopted
 */
/**
 * @typedef {{ at: number, role: "agent" | "clinician", kind: "ask" | "assess" | "plan" | "said", text: string, asks: Ask[], facts: Proposed[],
 *   diff: Diff[], tcm: Tcm | null, items: PlanItem[], cites: string[], model: string, withheld?: string[] }} Turn
 *   `withheld`: why the agent's words were not shown (copilot.js: a dose, an identifier, a treatment named too early)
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
/**
 * @typedef {{ actions: string[], done: string[], note: string, frozen: number, snapshot: Snapshot | null, silent: boolean, tcm?: string }} Plan
 *   `tcm`: the clinician's own reading of the pattern before any is suggested — a pattern's id, or "undecided" (none yet)
 */
/** @typedef {{ verdict: "accept" | "reject", reason: string }} Verdict */
/**
 * @typedef {{ at: number, final: string[], verdicts: Record<string, Verdict>, role: string, reviewOn: string, handoff: string,
 *   note: string, added: string[], removed: string[], diagnosis?: string, items?: DecisionItem[], tables?: string, paused?: string[], manual?: string,
 *   basis?: Basis, resumed?: string[] }} Decision
 *   `manual`: the manual review recorded while the tables had lapsed (gate.js lapsed: who reviewed, against which sources);
 *   `resumed`: what the decision before it had paused and this one signs again, once reviewed (reactivated);
 *   `basis`: what it was signed on (basisOf);
 *   `tables`: the versions of the tables a consultation's decision was made under; `paused`: the routine items a closed gate
 *   (gate.js) kept out of a decision signed with a handoff — "a:<action>", "m:<medicine id>", "i:<decision item id>" —, kept in
 *   the record and reviewed again once the risk is settled
 */
/** @typedef {"as_planned" | "changed" | "stopped" | "not_started" | "unknown"} Use  how a medicine was actually taken */
/**
 * @typedef {{ at: number, on: string, outcome: "better" | "same" | "worse" | "adverse", walk: number | null, pain: number | null, used: string[], done: string[], note: string,
 *   meds?: { id: string, use: Use }[], goal?: string, before?: number | null, after?: number | null, adverse?: string, next?: string, owner?: string,
 *   summary?: string[], screened?: boolean, flags?: string[] }} FollowUp
 *   `meds`: each medicine of the visit as it was actually taken; `goal`: the goal the patient chose and how it changed; `adverse`: what was not
 *   tolerated; `before`, `after`: the goal's own measure last time and now (days a week bloated after meals, metres walked); `next`, `owner`:
 *   the next review and who does it; `summary`: the four-line note the clinician confirmed (followup.js); `screened`: the red flags asked
 *   again at the follow-up, `flags`: those present then
 */
/** @typedef {{ text: string, at: number }} Narrative  the patient's own words, as the clinician entered them */
/** @typedef {{ id: string, action: "saved" | "rejected" | "asked" | "checked", reason: string, at: number }} ReadingAct  what the clinician did with a historical reading (approaches.js) */
/** @typedef {{ at: number, items: string[], version: string }} Shown */
/** @typedef {{ at: number, what: string, detail: string }} AuditEntry */
/** @typedef {"synthetic" | "sparse" | "incomplete" | "local"} Denominator */
/** @typedef {{ rarity: boolean, denominator: Denominator, prefer: string[], preferOn: boolean }} Settings */
/**
 * @typedef {{ schema: 1, id: string, created: number, updated: number, synthetic: boolean, patient: string, episode: string,
 *   visit: number, age: number | null, sex: "female" | "male" | null, bmi: number | null, goals: string[], goalNote: string,
 *   findings: Record<string, Fact>, meds: Med[], plan: Plan, shown: Shown[], decision: Decision | null, followups: FollowUp[],
 *   completed: string[], settings: Settings, audit: AuditEntry[], knowledge: string, consult?: Consult, revisions?: Decision[],
 *   narrative?: Narrative[], readings?: ReadingAct[], chat?: Turn[], documents?: Doc[] }} Encounter
 *   `revisions`: the decisions signed before the current one, each whole, oldest first (decide); `chat`: the agent's
 *   conversation on an encounter of the knee pathway (a consultation's is `consult.turns`); `documents`: what the agent
 *   drafted and the clinician kept (clinic/documents.js)
 */
/** @typedef {"note" | "handout" | "referral" | "followup"} DocKind */
/**
 * @typedef {{ id: string, kind: DocKind, at: number, text: string, by: string, lang: string }} Doc  a document kept: its
 *   text as the clinician kept it, who drafted it ("rules", or the model as "label · model"), the page's language then
 */

export const SCHEMA = 1;
const STATES = new Set(["present", "absent", "unknown", "conflicting"]);
const KNOWN_IDS = new Set([...FINDINGS.map((f) => f.id), ...NEW_FLAG_IDS, ...SPECIALTY_FLAG_IDS, ...RETIRED_FLAG_IDS]);
/** Whether a record may hold a finding of this id (a derived one — age_65, female — it never holds).  @param {string} id */
export const isFinding = (id) => KNOWN_IDS.has(id);
/** How much a consultation keeps: what the clinician and the assistant said, and the passages it was given. */
export const CONSULT_LIMITS = { notes: 300, turns: 300, evidence: 40, items: 40, text: 2000 };
/** The documents an encounter keeps, and the length of each. */
export const DOC_LIMITS = { documents: 50, text: 8000 };
export const DOC_KINDS = /** @type {DocKind[]} */ (["note", "handout", "referral", "followup"]);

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
 * A finding asked again and confirmed as it stands — a safety question re-asked once the facts around it changed (a
 * weakness told after the screen's answer, approaches.js): its state kept, when it was known moved to now.
 * @param {Encounter} rec @param {string} id @param {number} now
 */
export function reconfirm(rec, id, now) {
  const f = rec.findings[id];
  if (!f || f.state === "unknown") return false;
  f.known = now;
  log(rec, now, frozen(rec) ? "finding reconfirmed after freeze" : "finding reconfirmed", `${id}: ${f.state}`);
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

/**
 * What the assistant read that the record says otherwise (the review's V02): each fact of its turns — a red flag, or a
 * fact in words — whose recorded state differs and was stated before the assistant read it.  Both statements are kept,
 * with their times, until the clinician resolves the conflict (resolveConflict); the assistant never changes the record.
 * @param {Encounter} rec
 * @returns {{ flag: string, text: string, state: "present" | "absent", read: number, was: State, known: number }[]}
 */
export function conflicts(rec) {
  if (!rec.consult) return [];
  /** @type {Map<string, { flag: string, text: string, state: "present" | "absent", read: number, was: State, known: number }>} */
  const out = new Map();
  for (const t of rec.consult.turns) {
    if (t.role !== "agent") continue;
    for (const f of t.facts) {
      const was = f.flag ? rec.findings[f.flag] : rec.consult.notes.find((n) => n.text === f.text);
      if (!was || was.state === "unknown" || was.state === f.state || was.known >= t.at) continue;
      out.set(f.flag || `t:${f.text}`, { flag: f.flag, text: f.text, state: f.state, read: t.at, was: was.state, known: was.known });
    }
  }
  return [...out.values()];
}

/**
 * A conflict resolved by the clinician: the record's statement kept, or the assistant's reading taken — stated again
 * now either way (so the reading is older than it), and written to the audit with both statements.
 * @param {Encounter} rec @param {{ flag: string, text: string, state: "present" | "absent" }} x @param {boolean} take @param {number} now
 */
export function resolveConflict(rec, x, take, now) {
  const fact = x.flag ? rec.findings[x.flag] : null;
  const note = x.flag ? null : rec.consult?.notes.find((n) => n.text === x.text);
  const was = fact || note;
  if (!was) return false;
  const from = was.state;
  if (take) was.state = x.state;
  was.known = now;
  if (take && note) note.by = "assistant";
  log(rec, now, frozen(rec) ? "conflict after freeze" : "conflict",
    `${x.flag || note?.id}: recorded ${from}, the assistant read ${x.state} — ${take ? "the reading confirmed" : "the record kept"}`);
  return true;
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
 * A turn of the agent's conversation on an encounter of the knee pathway — what the clinician wrote, or what the model
 * answered as kept (copilot.js parseAgent) —, in the shape of a consultation's turn; the oldest dropped past the limit.
 * @param {Encounter} rec @param {Turn} turn @param {number} now
 */
export function addChat(rec, turn, now) {
  const t = { ...structuredClone(turn), text: String(turn.text || "").slice(0, CONSULT_LIMITS.text), at: now };
  rec.chat = [...(rec.chat || []), t].slice(-CONSULT_LIMITS.turns);
  rec.updated = now;
}

/**
 * A document the clinician keeps, as edited (clinic/documents.js drafts it; the page checks it for identifiers first):
 * each kept beside the earlier ones, the oldest dropped past the limit, and written to the audit.
 * @param {Encounter} rec @param {{ kind: DocKind, text: string, by: string, lang: string }} d @param {number} now @returns {Doc | null}
 */
export function keepDocument(rec, d, now) {
  const text = String(d.text || "").replace(/\r\n?/g, "\n").trim().slice(0, DOC_LIMITS.text);
  if (!DOC_KINDS.includes(d.kind) || !text) return null;
  const by = String(d.by || "rules").slice(0, 120);
  /** @type {Doc} */
  const doc = { id: `d${now.toString(36)}${(rec.documents?.length || 0).toString(36)}`.slice(0, 24), kind: d.kind, at: now, text, by, lang: String(d.lang || "").slice(0, 16) };
  rec.documents = [...(rec.documents || []), doc].slice(-DOC_LIMITS.documents);
  log(rec, now, "document", `${d.kind} · ${by === "rules" ? "rules" : "model"} · ${text.length} characters`);
  return doc;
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
 * @param {{ final: string[], verdicts: Record<string, Verdict>, role: string, reviewOn: string, handoff?: string, note?: string, diagnosis?: string, items?: DecisionItem[], paused?: string[],
 *   manual?: string, resumed?: string[] }} d
 * @param {number} now
 */
export function decide(rec, d, now) {
  if (!frozen(rec)) throw new Error("plan not frozen");
  const initial = new Set(rec.plan.actions);
  const final = [...new Set(d.final)];
  // signed again — a revision (the review's F04): the decision before it kept whole, never overwritten
  const revising = Boolean(rec.decision);
  if (rec.decision) rec.revisions = [...(rec.revisions || []), structuredClone(rec.decision)].slice(-20);
  rec.decision = { at: now, final, verdicts: structuredClone(d.verdicts), role: d.role, reviewOn: d.reviewOn || "", handoff: d.handoff || "",
    note: d.note || "", added: final.filter((a) => !initial.has(a)), removed: [...initial].filter((a) => !final.includes(a)) };
  if (d.paused?.length) rec.decision.paused = d.paused.slice(0, 60).map((/** @type {string} */ x) => String(x).slice(0, 80));
  if (d.manual?.trim()) rec.decision.manual = d.manual.trim().slice(0, 300);
  if (d.resumed?.length) rec.decision.resumed = d.resumed.slice(0, 60).map((/** @type {string} */ x) => String(x).slice(0, 80));
  rec.decision.basis = basisOf(rec);
  if (rec.consult) {
    rec.decision.diagnosis = String(d.diagnosis || "").trim().slice(0, 300);
    rec.decision.items = structuredClone((d.items || []).slice(0, CONSULT_LIMITS.items));
    rec.decision.tables = `${UNIVERSAL_VERSION} · ${SPECIALTY_VERSION}`;
  }
  log(rec, now, revising ? "decision revised" : "decision", rec.consult && !rec.consult.pack
    ? `${rec.decision.items?.length || 0} items (${rec.decision.items?.filter((i) => i.by === "assistant").length || 0} from the assistant) · ${d.role}`
    : `+${rec.decision.added.join(",") || "∅"} −${rec.decision.removed.join(",") || "∅"} · ${d.role}`);
}

/**
 * What the current decision paused — while routine care was closed — that a decision about to be signed takes up again:
 * an action of its final plan, a medicine still proposed, an item of its words (the review's A03: reviewed before it is
 * reactivated).  @param {Encounter} rec @param {{ final?: string[], items?: { kind: string, text: string }[] }} d @returns {string[]}
 */
export function reactivated(rec, d) {
  const paused = rec.decision?.paused || [];
  const proposed = new Set(rec.meds.filter((m) => m.status === "proposed").map((m) => m.id));
  const items = new Set((d.items || []).map((i) => `i:${i.kind}:${i.text}`.slice(0, 80)));
  return paused.filter((x) => (x.startsWith("a:") ? (d.final || []).includes(x.slice(2)) : x.startsWith("m:") ? proposed.has(x.slice(2)) : items.has(x)));
}

/**
 * What a decision is signed on (its basis, the review's F04): the findings known, the medicines current or proposed, the
 * vital signs, the scores' answers and the facts in words, as they are now.
 * @param {Encounter} rec @returns {Basis}
 */
export function basisOf(rec) {
  /** @type {Record<string, State>} */
  const findings = {};
  for (const [id, f] of Object.entries(rec.findings)) if (f.state !== "unknown") findings[id] = f.state;
  return { findings, meds: rec.meds.filter((m) => m.status !== "stopped").map((m) => ({ id: m.id, product: m.product, name: m.name, status: m.status })),
    vitals: rec.consult?.vitals ? structuredClone(rec.consult.vitals) : null, scores: structuredClone(rec.consult?.scores || {}),
    notes: (rec.consult?.notes || []).map((n) => ({ text: n.text, state: n.state })) };
}

/**
 * What has changed since the decision was signed (the review's F04): each finding, medicine and fact in words that is not
 * as it was, and whether the vital signs or the scores' answers are — so the clinician can revise it.  Nothing for a
 * decision signed before its basis was kept.
 * @param {Encounter} rec @returns {{ findings: string[], meds: string[], notes: string[], vitals: boolean, scores: boolean }}
 */
export function changedSince(rec) {
  const none = { findings: [], meds: [], notes: [], vitals: false, scores: false };
  const b = rec.decision?.basis;
  if (!b) return none;
  const n = basisOf(rec);
  const findings = [...new Set([...Object.keys(b.findings), ...Object.keys(n.findings)])].filter((id) => b.findings[id] !== n.findings[id]).sort();
  const key = (/** @type {Basis["meds"][number]} */ m) => `${m.product}|${m.name}|${m.status}`;
  const was = new Map(b.meds.map((m) => [m.id, key(m)]));
  const is = new Map(n.meds.map((m) => [m.id, key(m)]));
  const meds = [...new Set([...was.keys(), ...is.keys()])].filter((id) => was.get(id) !== is.get(id))
    .map((id) => /** @type {Basis["meds"][number]} */ (n.meds.find((m) => m.id === id) || b.meds.find((m) => m.id === id)))
    .map((m) => (m.product === "custom" ? `t:${m.name || "—"}` : m.product.startsWith("food:") ? `t:${m.name || m.product.slice(5)}` : `p:${m.product}`));
  const noteOf = (/** @type {Basis["notes"]} */ ns) => new Map(ns.map((x) => [x.text, x.state]));
  const wn = noteOf(b.notes), nn = noteOf(n.notes);
  const notes = [...new Set([...wn.keys(), ...nn.keys()])].filter((t) => wn.get(t) !== nn.get(t));
  return { findings, meds: [...new Set(meds)], notes, vitals: JSON.stringify(b.vitals) !== JSON.stringify(n.vitals), scores: JSON.stringify(b.scores) !== JSON.stringify(n.scores) };
}

/** A follow-up; what it reports done is no longer suggested.  @param {Encounter} rec @param {Omit<FollowUp, "at">} fu @param {number} now */
export function addFollowUp(rec, fu, now) {
  rec.followups.push({ ...structuredClone(fu), at: now });
  for (const a of fu.done) if (!rec.completed.includes(a)) rec.completed.push(a);
  log(rec, now, "follow-up", `${fu.on} ${fu.outcome}${fu.done.length ? ` done:${fu.done.join(",")}` : ""}`);
}

/**
 * A follow-up of the same visit taken further — the card's note and the form's measures are one visit, one entry.
 * @param {Encounter} rec @param {number} index @param {Partial<FollowUp>} patch @param {number} now
 */
export function amendFollowUp(rec, index, patch, now) {
  const f = rec.followups[index];
  if (!f) return false;
  Object.assign(f, structuredClone(patch));
  for (const a of patch.done || []) if (!rec.completed.includes(a)) rec.completed.push(a);
  log(rec, now, "follow-up", `${f.on} ${f.outcome} (amended)`);
  return true;
}

/**
 * The next visit of the same patient: what lasts carried over — a lasting condition known to be present, the known prior
 * responses, the medicines (one proposed stays proposed until someone confirms it was started), each with the time it was
 * known —; everything else asked again (the review's E01: every negative, symptom, sign and red flag, the screen of every
 * pathway, the pregnancy, the medicines' reconciliation and any check of a medicine); the plan new, and what has been
 * done not suggested again.
 * @param {Encounter} prev @param {string} id @param {number} now @returns {Encounter}
 */
export function nextVisit(prev, id, now) {
  const rec = newEncounter({ id, now, synthetic: prev.synthetic, patient: prev.patient });
  rec.episode = prev.episode;
  rec.visit = prev.visit + 1;
  rec.age = prev.age; rec.sex = prev.sex; rec.bmi = prev.bmi;
  rec.goals = [...prev.goals]; rec.goalNote = prev.goalNote;
  const lasting = new Set([...LASTING, ...LASTING_FLAG_IDS]);
  for (const [id, f] of Object.entries(prev.findings)) {
    if (RESPONSES.includes(id) ? f.state !== "unknown" : lasting.has(id) && f.state === "present") rec.findings[id] = structuredClone(f);
  }
  // the medicines current then, still current; those proposed, still proposed with their alternatives — nobody has yet
  // said which were started —; those stopped, not carried; a check of one was for that visit's combination: done again
  // a medicine the last decision paused (routine care was closed) was never approved: not carried as a proposal
  const paused = new Set((prev.decision?.paused || []).filter((x) => x.startsWith("m:")).map((x) => x.slice(2)));
  rec.meds = structuredClone(prev.meds.filter((m) => (m.status === "current" || m.status === "proposed") && !paused.has(m.id)));
  for (const m of rec.meds) delete m.review;
  rec.plan.done = [...new Set([...prev.plan.done, ...prev.completed])];
  rec.settings = structuredClone(prev.settings);
  // a consultation's specialty, complaint and pack go on; its facts in words, vital signs, conversation and scores do
  // not — asked again at every visit, like the red flags above (a fact in words cannot say whether it lasts: "no fever"
  // is only as current as the visit that asked it)
  if (prev.consult) rec.consult = { ...structuredClone(prev.consult), notes: [], vitals: null, turns: [], evidence: [], scores: {} };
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

/**
 * A finding read from the patient's own words and confirmed by the clinician (capture.js): its state, with the words it
 * rests on kept beside it — the provenance an evidence card shows (why a reading was retrieved).
 * @param {Encounter} rec @param {string} id @param {State} state @param {string} words @param {number} now @returns {boolean} whether it changed
 */
export function fromWords(rec, id, state, words, now) {
  const changed = setFinding(rec, id, state, now);
  const f = rec.findings[id];
  const w = String(words || "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (f && w && f.words !== w) {
    f.words = w;
    if (!changed) log(rec, now, frozen(rec) ? "finding detail after freeze" : "finding detail", `${id} words`);
  }
  return changed;
}

/** The patient's own words, as entered (each kept; the findings read from them are confirmed one by one).  @param {Encounter} rec @param {string} text @param {number} now */
export function addNarrative(rec, text, now) {
  const t = String(text || "").trim().slice(0, 4000);
  if (!t) return false;
  rec.narrative = [...(rec.narrative || []), { text: t, at: now }].slice(-50);
  log(rec, now, frozen(rec) ? "narrative after freeze" : "narrative", `${t.length} characters`);
  return true;
}

/**
 * The clinician's own reading of the pattern, before any is suggested (the first of an encounter's two snapshots keeps
 * it): a pattern's id, or "undecided".  Only while the plan is not frozen — afterwards it would no longer be one's own.
 * @param {Encounter} rec @param {string} tcm @param {number} now
 */
export function setJudgment(rec, tcm, now) {
  if (frozen(rec)) return false;
  const v = String(tcm || "").slice(0, 40);
  if ((rec.plan.tcm || "") === v) return false;
  if (v) rec.plan.tcm = v; else delete rec.plan.tcm;
  log(rec, now, "initial judgment", v || "—");
  return true;
}

/**
 * What the clinician did with a historical reading: saved it, rejected it (with why), asked its question, checked a
 * formula against it.  @param {Encounter} rec @param {string} id @param {ReadingAct["action"]} action @param {string} reason @param {number} now
 */
export function noteReading(rec, id, action, reason, now) {
  const entry = { id: String(id).slice(0, 60), action, reason: String(reason || "").slice(0, 200), at: now };
  const last = rec.readings?.at(-1);
  if (last && last.id === entry.id && last.action === entry.action && last.reason === entry.reason) return false; // the same act again: once
  rec.readings = [...(rec.readings || []), entry].slice(-300);
  log(rec, now, "reading", `${id} ${action}${reason ? ` (${reason.slice(0, 60)})` : ""}`);
  return true;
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
const USES = new Set(["as_planned", "changed", "stopped", "not_started", "unknown"]);
const READING_ACTS = new Set(["saved", "rejected", "asked", "checked"]);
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
      else if (!obj(x) || !STATES.has(x.state) || !num(x.known) || !str(x.at, 40) || !str(x.note, 200) || !(x.words === undefined || str(x.words, 120))) p.push(`${at} ${id} shape`);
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
  if (!obj(plan) || !strs(plan.actions, 100) || !strs(plan.done, 100) || !str(plan.note, 600) || !num(plan.frozen) || typeof plan.silent !== "boolean"
    || !(plan.tcm === undefined || str(plan.tcm, 40))) p.push("plan");
  else if (plan.frozen) {
    const sn = plan.snapshot;
    if (!obj(sn) || !num(sn.cutoff) || !strs(sn.goals, 50) || !numOrNull(sn.age) || !numOrNull(sn.bmi) || !sex(sn.sex)) p.push("snapshot");
    else { findings(sn.findings, "snapshot finding"); meds(sn.meds, "snapshot meds"); }
  } else if (plan.snapshot !== null) p.push("snapshot before freeze");
  if (!Array.isArray(rec.shown) || rec.shown.length > 5000 || !rec.shown.every((/** @type {any} */ x) => obj(x) && num(x.at) && strs(x.items) && str(x.version, 60))) p.push("shown");
  /** What is wrong with a decision's own shape: its fields, a consultation's diagnosis and items, its basis.  */
  const decisionShape = (/** @type {any} */ x) => {
    const verdict = (/** @type {any} */ v) => obj(v) && (v.verdict === "accept" || v.verdict === "reject") && str(v.reason, 40);
    if (!obj(x) || !num(x.at) || !strs(x.final, 100) || !obj(x.verdicts) || !Object.values(x.verdicts).every(verdict) || !str(x.role, 40) || !str(x.reviewOn, 20)
      || !str(x.handoff, 200) || !str(x.note, 600) || !strs(x.added, 100) || !strs(x.removed, 100) || !(x.paused === undefined || strs(x.paused, 60))
      || !(x.manual === undefined || str(x.manual, 300)) || !(x.resumed === undefined || strs(x.resumed, 60))) return ["decision"];
    /** @type {string[]} */
    const q = [];
    if (x.diagnosis !== undefined || x.items !== undefined || x.tables !== undefined) {
      const item = (/** @type {any} */ i) => obj(i) && str(i.id, 24) && str(i.kind, 24) && str(i.text, 200) && (i.by === "clinician" || i.by === "assistant");
      if (!str(x.diagnosis ?? "", 300) || !Array.isArray(x.items ?? []) || (x.items ?? []).length > CONSULT_LIMITS.items || !(x.items ?? []).every(item)
        || !str(x.tables ?? "", 200)) q.push("decision items");
    }
    const b = x.basis;
    if (b !== undefined && !(obj(b) && obj(b.findings) && Object.entries(b.findings).every(([id, s]) => KNOWN_IDS.has(id) && STATES.has(s))
      && Array.isArray(b.meds) && b.meds.length <= 100 && b.meds.every((/** @type {any} */ m) => obj(m) && str(m.id, 40) && str(m.product, 60) && str(m.name, 60) && MED_STATUS.has(m.status))
      && vitalsOk(b.vitals) && obj(b.scores) && Object.values(b.scores).every((/** @type {any} */ e) => obj(e) && obj(e.values) && num(e.known))
      && Array.isArray(b.notes) && b.notes.length <= CONSULT_LIMITS.notes && b.notes.every((/** @type {any} */ n) => obj(n) && str(n.text, 200) && (n.state === "present" || n.state === "absent")))) q.push("decision basis");
    return q;
  };
  const d = rec.decision;
  if (d !== null) {
    const q = decisionShape(d);
    p.push(...q);
    if (!q.includes("decision") && (!obj(plan) || !plan.frozen)) p.push("decision before freeze");
  }
  // the decisions signed before the current one: each whole, and only beside a current one
  if (rec.revisions !== undefined && (!Array.isArray(rec.revisions) || rec.revisions.length > 20 || !d || rec.revisions.some((/** @type {any} */ x) => decisionShape(x).length))) p.push("revisions");
  const followup = (/** @type {any} */ f) => obj(f) && num(f.at) && str(f.on, 20) && OUTCOMES.has(f.outcome) && numOrNull(f.walk) && numOrNull(f.pain)
    && strs(f.used, 100) && strs(f.done, 100) && str(f.note, 200)
    && (f.meds === undefined || (Array.isArray(f.meds) && f.meds.length <= 100 && f.meds.every((/** @type {any} */ m) => obj(m) && str(m.id, 40) && USES.has(m.use))))
    && ["goal", "adverse"].every((k) => f[k] === undefined || str(f[k], 200)) && ["next", "owner"].every((k) => f[k] === undefined || str(f[k], 20))
    && ["before", "after"].every((k) => f[k] === undefined || f[k] === null || (num(f[k]) && f[k] >= 0 && f[k] <= 100000))
    && (f.screened === undefined || typeof f.screened === "boolean") && (f.flags === undefined || (strs(f.flags, 60) && f.flags.every((/** @type {string} */ x) => KNOWN_IDS.has(x))))
    && (f.summary === undefined || (Array.isArray(f.summary) && f.summary.length <= 6 && f.summary.every((/** @type {any} */ x) => str(x, 400))));
  if (!Array.isArray(rec.followups) || rec.followups.length > 200 || !rec.followups.every(followup)) p.push("followups");
  if (rec.narrative !== undefined && !(Array.isArray(rec.narrative) && rec.narrative.length <= 50
    && rec.narrative.every((/** @type {any} */ n) => obj(n) && str(n.text, 4000) && num(n.at)))) p.push("narrative");
  if (rec.chat !== undefined && !(Array.isArray(rec.chat) && rec.chat.length <= CONSULT_LIMITS.turns && rec.chat.every(turnOk))) p.push("chat");
  if (rec.documents !== undefined && !(Array.isArray(rec.documents) && rec.documents.length <= DOC_LIMITS.documents
    && rec.documents.every((/** @type {any} */ x) => obj(x) && str(x.id, 24) && Boolean(x.id) && DOC_KINDS.includes(x.kind) && num(x.at)
      && str(x.text, DOC_LIMITS.text) && Boolean(x.text) && str(x.by, 120) && str(x.lang, 16)))) p.push("documents");
  if (rec.readings !== undefined && !(Array.isArray(rec.readings) && rec.readings.length <= 300
    && rec.readings.every((/** @type {any} */ r) => obj(r) && str(r.id, 60) && READING_ACTS.has(r.action) && str(r.reason, 200) && num(r.at)))) p.push("readings");
  if (!strs(rec.completed, 100)) p.push("completed");
  const st = rec.settings;
  if (!obj(st) || typeof st.rarity !== "boolean" || !DENOMINATORS.has(st.denominator) || !strs(st.prefer, 50) || typeof st.preferOn !== "boolean") p.push("settings");
  if (!Array.isArray(rec.audit) || rec.audit.length > 20000 || !rec.audit.every((/** @type {any} */ a) => obj(a) && num(a.at) && str(a.what, 60) && str(a.detail, 300))) p.push("audit");
  if (!str(rec.knowledge, 60)) p.push("knowledge");
  if (rec.consult !== undefined) consultProblems(rec.consult, p);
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
/** Why an agent's words were withheld (copilot.js). */
const WITHHELD = new Set(["dose", "identifier", "early", "closed", "unread"]);
/** @param {any} t */
function turnOk(t) {
  const ask = (/** @type {any} */ a) => ok.obj(a) && ok.str(a.text, 200) && ok.str(a.finding, 80) && ok.str(a.flag, 40);
  const fact = (/** @type {any} */ f) => ok.obj(f) && ok.str(f.text, 200) && (f.state === "present" || f.state === "absent") && ok.str(f.flag, 40);
  const diff = (/** @type {any} */ x) => ok.obj(x) && ok.str(x.name, 80) && ["high", "moderate", "low"].includes(x.likelihood) && ok.strs(x.for, 6, 120) && ok.strs(x.against, 6, 120) && ok.str(x.next, 160);
  const tcm = (/** @type {any} */ x) => x === null || (ok.obj(x) && ok.str(x.pattern, 40) && ok.strs(x.basis, 6, 120) && ok.strs(x.cites, 6, 80));
  const item = (/** @type {any} */ x) => ok.obj(x) && ok.str(x.id, 24) && KINDS.has(x.kind) && ok.str(x.text, 200) && ok.str(x.why, 300) && ok.strs(x.cites, 6, 80)
    && ok.str(x.product, 60) && typeof x.dosed === "boolean" && (x.unverified === undefined || typeof x.unverified === "boolean");
  return ok.obj(t) && ok.num(t.at) && (t.role === "agent" || t.role === "clinician") && ["ask", "assess", "plan", "said"].includes(t.kind) && ok.str(t.text, CONSULT_LIMITS.text)
    && Array.isArray(t.asks) && t.asks.length <= 3 && t.asks.every(ask) && Array.isArray(t.facts) && t.facts.length <= 12 && t.facts.every(fact)
    && Array.isArray(t.diff) && t.diff.length <= 6 && t.diff.every(diff) && tcm(t.tcm) && Array.isArray(t.items) && t.items.length <= 15 && t.items.every(item)
    && ok.strs(t.cites, 12, 80) && ok.str(t.model, 120) && (t.withheld === undefined || (ok.strs(t.withheld, 4, 20) && t.withheld.every((/** @type {string} */ w) => WITHHELD.has(w))));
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
