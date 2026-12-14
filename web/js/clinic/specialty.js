// @ts-check
// Each specialty's own decision support (docs/clinic.md, all specialties), beside the universal screen: its red-flag
// findings and the rules on them, each as its source says it (a verbatim quote kept with it, checked on the date below —
// a rule whose source's text could not be read is not here); the history a consultation in it should take, as prompts
// (not rules); and the validated scores it uses (scores.js).  The screen reads a specialty's rules with the universal
// ones (triage.js); the assistant is given its prompts and scores.

import { SCORES } from "./scores.js";
import { CONTENT, CONTENT_SOURCES } from "./specialty-content.js";
import { named } from "./facts.js";

/** The tables' version, and the date they are due to be checked again against their sources. */
export const SPECIALTY_VERSION = "taoclin-specialty/2026-12-10";
export const SPECIALTY_REVIEW_BY = "2027-06-10";

/** @typedef {{ cite: string, title: string, where: string, url: string }} Source */
/** @typedef {{ is: (id: string) => boolean, no: (id: string) => boolean }} Reads */
/**
 * @typedef {{ id: string, zh: string, act: string, level: "emergency" | "urgent" | "soon" | "block" | "caution", when: (f: Reads) => boolean,
 *   src: [string, string][], quote: string }} Rule  `quote`: the source's own words, verbatim.  Levels: emergency and urgent
 *   come first and stop the routine plan; soon is a referral or a prompt test (a suspected-cancer pathway); block stops the signing while it
 *   holds (a contraindication: the prescription is changed); caution is said
 */
/**
 * @typedef {{ flags: { id: string, zh: string }[], rules: Rule[], history: string[], scores: string[],
 *   refs: { title: string, source: string, items: string[] }[] }} Pack  `flags`: its own findings (zh empty: one of the tables' own, by its words there)
 */

/** @type {Record<string, Source & { en?: string }>} */
export const SPECIALTY_SOURCES = {
  ...CONTENT_SOURCES,
  ng250: { cite: "NICE NG250", title: "Pneumonia: diagnosis and management (2025; replaces CG191 and NG138)", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng250" },
  ng158: { cite: "NICE NG158", title: "Venous thromboembolic diseases: diagnosis, management and thrombophilia testing", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng158" },
  ng196: { cite: "NICE NG196", title: "Atrial fibrillation: diagnosis and management", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng196" },
  ng84: { cite: "NICE NG84", title: "Sore throat (acute): antimicrobial prescribing", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng84" },
  teasdale: { cite: "Teasdale G, Jennett B. Lancet 1974;2:81–4", title: "Assessment of coma and impaired consciousness: a practical scale (and the GCS assessment aid)", where: "INT", url: "https://www.glasgowcomascale.org/" },
  ng232: { cite: "NICE NG232", title: "Head injury: assessment and early management (2023)", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng232" },
  phq: { cite: "Kroenke K et al. J Gen Intern Med 2001;16:606–13", title: "The PHQ-9: validity of a brief depression severity measure", where: "INT", url: "https://www.phqscreeners.com/" },
  gad: { cite: "Spitzer RL et al. Arch Intern Med 2006;166:1092–7", title: "A brief measure for assessing generalized anxiety disorder: the GAD-7", where: "INT", url: "https://www.phqscreeners.com/" },
};

/** @type {Pack} */
const EMPTY = { flags: [], rules: [], history: [], scores: [], refs: [] };
/** A specialty's pack: its verified content (specialty-content.js) and its scores.  @param {string} id @param {string[]} [scores] @returns {Pack} */
const pack = (id, scores = []) => ({ flags: CONTENT[id]?.flags || [], rules: CONTENT[id]?.rules || [], history: CONTENT[id]?.history || [], refs: CONTENT[id]?.refs || [], scores });

/**
 * The packs, by specialty (specialties.js).  Filled from the sources as verified; a specialty with no verified rule yet
 * still has its prompts and scores, and the universal screen.
 * @type {Record<string, Pack>}
 */
export const SPECIALTY_PACKS = {
  general: pack("general", ["crb65", "feverpain", "centor", "wells_dvt", "phq9", "gad7"]),
  cardiology: pack("cardiology", ["chads_vasc", "orbit", "wells_pe"]),
  respiratory: pack("respiratory", ["crb65", "wells_pe"]),
  gastroenterology: pack("gastroenterology", ["gbs"]),
  neurology: pack("neurology", ["gcs"]),
  endocrinology: pack("endocrinology"),
  nephrology: pack("nephrology"),
  rheumatology: pack("rheumatology"),
  infectious: pack("infectious", ["crb65"]),
  haematology: pack("haematology", ["wells_dvt", "wells_pe"]),
  oncology: pack("oncology", ["wells_dvt", "wells_pe"]),
  surgery: pack("surgery", ["wells_dvt"]),
  orthopaedics: pack("orthopaedics", ["wells_dvt"]),
  urology: pack("urology"),
  obstetrics: pack("obstetrics"),
  paediatrics: pack("paediatrics"),
  dermatology: pack("dermatology", ["seven_point"]),
  ophthalmology: pack("ophthalmology"),
  ent: pack("ent", ["feverpain", "centor"]),
  stomatology: pack("stomatology"),
  psychiatry: pack("psychiatry", ["phq9", "gad7"]),
  rehabilitation: pack("rehabilitation", ["wells_dvt", "gcs"]),
  emergency: pack("emergency", ["gcs", "crb65", "wells_pe", "wells_dvt", "gbs"]),
  tcm: pack("tcm"),
};

/** The pack of a specialty (none for one not listed).  @param {string} specialty @returns {Pack} */
export const packFor = (specialty) => (Object.prototype.hasOwnProperty.call(SPECIALTY_PACKS, specialty) ? SPECIALTY_PACKS[specialty] : EMPTY);

/** Every specialty's own red-flag findings: the ids a record may hold (those the knee pack defines it holds already). */
export const SPECIALTY_FLAG_IDS = [...new Set(Object.values(SPECIALTY_PACKS).flatMap((p) => p.flags.filter((f) => f.zh).map((f) => f.id)))];
/** Every finding a pack asks, its own and those it shares with the knee tables (asked again at each visit). */
/**
 * The specialty findings that describe a lasting condition or a history: carried to the next visit when present, like
 * the knee tables' (knowledge.js LASTING; the review's E01).  Every other finding of a pack is asked again.
 */
export const LASTING_FLAG_IDS = ["card_fh_scd", "resp_copd_on_ltot", "resp_copd_comorbidity", "endo_type1_diabetes", "endo_diabetes", "neph_renal_transplant",
  "neph_ckd_stage_4_5", "neph_rare_genetic_ckd", "surg_known_aaa", "surg_smoker", "urol_gu_abnormality", "urol_diabetes", "psyc_cognitive_impairment",
  "psyc_fdr_psychosis", "psyc_ed_known", "rehb_brain_surgery", "rehb_bleeding_disorder", "paed_known_diabetes"];

export const PACK_FLAG_IDS = [...new Set(Object.values(SPECIALTY_PACKS).flatMap((p) => p.flags.map((f) => f.id)))];
/**
 * Findings once released and since renamed or removed from the content: a record holding one stays valid (its finding
 * read by no rule).  An id is never reused for another finding.  tests/clinic/released-finding-ids.json holds every id
 * released; the tests fail if one of them stops being valid.
 */
export const RETIRED_FLAG_IDS = /** @type {string[]} */ ([]);

/**
 * The age thresholds a specialty's rules read (age_<n>), as the recorded age gives them: present at or over, absent under,
 * unknown while the age is.
 * @param {number | null} age @returns {Record<string, "present" | "absent">}
 */
export function ageStates(age) {
  /** @type {Record<string, "present" | "absent">} */
  const out = {};
  if (age === null || age === undefined) return out;
  for (const n of AGE_THRESHOLDS) out[`age_${n}`] = age >= n ? "present" : "absent";
  return out;
}

/**
 * Every finding a rule reads, in the order its logic names them — from the logic's text, a rule being written as
 * f.is("…") and f.no("…") joined by && and || (evaluating it misses what short-circuiting hides: c in a && (b || c)).
 * @param {{ when: Function }} r @returns {string[]}
 */
export function ruleReads(r) {
  return named(r.when);
}
/** The findings a rule reads as absent (male: not female).  @param {{ when: Function }} r @returns {string[]} */
export function ruleNegates(r) {
  return [...new Set([...String(r.when).matchAll(/\.no\("([^"]+)"\)/g)].map((m) => m[1]))];
}

/**
 * A pack's findings by the rule that asks for them, each once (under the first rule that reads it): a specialty's chips
 * grouped by why they are asked.  Findings no rule reads, if any, come last, under no rule.
 * @param {Pack} pack @returns {{ rule: Rule | null, ids: string[] }[]}
 */
export function flagGroups(pack) {
  const own = pack.flags.map((f) => f.id);
  const placed = new Set();
  /** @type {{ rule: Rule | null, ids: string[] }[]} */
  const out = [];
  for (const r of pack.rules) {
    const ids = ruleReads(r).filter((id) => own.includes(id) && !placed.has(id));
    for (const id of ids) placed.add(id);
    if (ids.length) out.push({ rule: r, ids });
  }
  const rest = own.filter((id) => !placed.has(id));
  if (rest.length) out.push({ rule: null, ids: rest });
  return out;
}

/** Every age threshold a rule reads. */
export const AGE_THRESHOLDS = [...new Set(Object.values(SPECIALTY_PACKS).flatMap((p) => p.rules).flatMap((r) => ruleReads(r))
  .map((id) => /^age_(\d+)$/.exec(id)).filter((m) => m !== null).map((m) => Number(/** @type {RegExpExecArray} */ (m)[1])))];

/** A rule of any specialty by its id.  @param {string} id */
export const specialtyRule = (id) => Object.values(SPECIALTY_PACKS).flatMap((p) => p.rules).find((r) => r.id === id) || null;

/** A finding of any specialty by its id: its words.  @param {string} id */
export const specialtyFlag = (id) => Object.values(SPECIALTY_PACKS).flatMap((p) => p.flags).find((f) => f.id === id)?.zh || "";

/** The scores a pack names exist.  */
export const unknownScores = () => Object.entries(SPECIALTY_PACKS).flatMap(([k, p]) => p.scores.filter((s) => !SCORES[s]).map((s) => `${k}:${s}`));
