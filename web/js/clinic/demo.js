// @ts-check
// The synthetic walkthrough of the design (docs/clinic.md): a 62-year-old woman with established knee osteoarthritis,
// six months of recurrent load-related pain and about ten minutes of morning stiffness, who wants to walk to the market
// on her own.  She takes an ARB and a thiazide for hypertension and paracetamol as needed, and asks about a cold remedy
// whose strength nobody has checked.  Whether the knee became hot or swollen, and how far she can walk, are not yet
// known: the workspace asks.  Every value here is invented, and the encounter is marked synthetic.

import { addNote, newEncounter, setFinding, setMeasure } from "./record.js";
import { medFrom } from "./medication.js";
import { FLAG_IDS } from "./universal.js";

/** @typedef {import("./record.js").Encounter} Encounter */

/** @param {string} id @param {number} now @param {(s: string) => string} [tr] the page's language (its notes are data, written in it) @returns {Encounter} */
export function demoEncounter(id, now, tr = (s) => s) {
  const rec = newEncounter({ id, now, synthetic: true, patient: "DEMO-62" });
  setMeasure(rec, "age", 62, now);
  setMeasure(rec, "sex", "female", now);
  setMeasure(rec, "bmi", 26.5, now);
  rec.goals = ["walk", "pain"];
  rec.goalNote = tr("想自己走到附近的市场");
  for (const id of ["oa_established", "activity_pain", "chronic", "recurrent", "crepitus", "worse_cold", "fixed_pain", "tongue_pale", "hypertension", "meds_reconciled"]) {
    setFinding(rec, id, "present", now, id === "chronic" ? tr("6个月") : "");
  }
  for (const id of ["morning_stiff_long", "fever", "recent_trauma", "cannot_bear_weight", "calf_swelling", "weight_loss", "night_pain", "cancer_history",
    "gi_bleed_history", "cv_disease", "allergy_nsaid", "immunosuppressed", "prosthesis", "pregnancy", "locking"]) {
    setFinding(rec, id, "absent", now);
  }
  rec.findings.morning_stiff_long.note = tr("约10分钟");
  // the universal red-flag screen, asked item by item first (gate.js: no routine care before it): nothing present
  for (const id of FLAG_IDS) if (!rec.findings[id]) setFinding(rec, id, "absent", now);
  const valsartan = medFrom("valsartan", "m1", now);
  Object.assign(valsartan, { status: "current", items: [{ ingredient: "valsartan", mg: 80 }] });
  const hctz = medFrom("hctz", "m2", now);
  Object.assign(hctz, { status: "current", items: [{ ingredient: "hctz", mg: 25 }] });
  const paracetamol = medFrom("paracetamol", "m3", now);
  Object.assign(paracetamol, { status: "current", source: "prescription", items: [{ ingredient: "paracetamol", mg: 1000 }], note: tr("按需") });
  const cold = medFrom("cold_combo", "m4", now);
  Object.assign(cold, { status: "proposed", source: "self", note: tr("患者想加用；含量未核对") });
  const poria = medFrom("food:poria", "m5", now);
  Object.assign(poria, { note: tr("药膳") });
  rec.meds = [valsartan, hctz, paracetamol, cold, poria];
  rec.plan.actions = ["education", "exercise", "topical_nsaid", "review"];
  rec.plan.note = tr("外用 NSAID，4周后复诊");
  rec.audit.push({ at: now, what: "demo", detail: "synthetic walkthrough" });
  return rec;
}

/**
 * A general consultation to try (docs/clinic.md, all specialties): a 35-year-old woman in neurology with three days of
 * recurrent frontal headache.  The red flags are not yet screened and no vital sign is taken: the workspace asks.  Its
 * facts are written in Chinese, as a clinician there would; every value is invented, and the encounter is synthetic.
 * @param {string} id @param {number} now @returns {Encounter}
 */
export function generalDemo(id, now) {
  const rec = newEncounter({ id, now, synthetic: true, patient: "DEMO-35", consult: { specialty: "neurology", complaint: "反复头痛三天，以前额为主", pack: "" } });
  setMeasure(rec, "age", 35, now);
  setMeasure(rec, "sex", "female", now);
  addNote(rec, "胀痛，午后加重", "present", "clinician", now);
  addNote(rec, "近期睡眠差、工作紧张", "present", "clinician", now);
  addNote(rec, "恶心呕吐", "absent", "clinician", now);
  return rec;
}
