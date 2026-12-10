// @ts-check
// Each specialty's own decision support (docs/clinic.md, all specialties), beside the universal screen: its red-flag
// findings and the rules on them, each as its source says it (a verbatim quote kept with it, checked on the date below —
// a rule whose source's text could not be read is not here); the history a consultation in it should take, as prompts
// (not rules); and the validated scores it uses (scores.js).  The screen reads a specialty's rules with the universal
// ones (triage.js); the assistant is given its prompts and scores.

import { SCORES } from "./scores.js";

/** The tables' version, and the date they are due to be checked again against their sources. */
export const SPECIALTY_VERSION = "taoclin-specialty/2026-12-10";
export const SPECIALTY_REVIEW_BY = "2027-06-10";

/** @typedef {{ cite: string, title: string, where: string, url: string }} Source */
/** @typedef {{ is: (id: string) => boolean, no: (id: string) => boolean }} Reads */
/**
 * @typedef {{ id: string, zh: string, act: string, level: "emergency" | "urgent" | "soon", when: (f: Reads) => boolean,
 *   src: [string, string][], quote: string }} Rule  `quote`: the source's own words, verbatim
 */
/** @typedef {{ flags: { id: string, zh: string }[], rules: Rule[], history: string[], scores: string[] }} Pack */

/** @type {Record<string, Source>} */
export const SPECIALTY_SOURCES = {
  ng138: { cite: "NICE NG138", title: "Pneumonia (community-acquired): antimicrobial prescribing", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng138" },
  ng158: { cite: "NICE NG158", title: "Venous thromboembolic diseases: diagnosis, management and thrombophilia testing", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng158" },
  ng196: { cite: "NICE NG196", title: "Atrial fibrillation: diagnosis and management", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng196" },
  ng84: { cite: "NICE NG84", title: "Sore throat (acute): antimicrobial prescribing", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng84" },
  teasdale: { cite: "Teasdale G, Jennett B. Lancet 1974;2:81–4", title: "Assessment of coma and impaired consciousness: a practical scale", where: "INT", url: "https://www.glasgowcomascale.org/" },
  phq: { cite: "Kroenke K et al. J Gen Intern Med 2001;16:606–13", title: "The PHQ-9: validity of a brief depression severity measure", where: "INT", url: "https://www.phqscreeners.com/" },
  gad: { cite: "Spitzer RL et al. Arch Intern Med 2006;166:1092–7", title: "A brief measure for assessing generalized anxiety disorder: the GAD-7", where: "INT", url: "https://www.phqscreeners.com/" },
};

/** @type {Pack} */
const EMPTY = { flags: [], rules: [], history: [], scores: [] };

/**
 * The packs, by specialty (specialties.js).  Filled from the sources as verified; a specialty with no verified rule yet
 * still has its prompts and scores, and the universal screen.
 * @type {Record<string, Pack>}
 */
export const SPECIALTY_PACKS = {
  general: { ...EMPTY, scores: ["crb65", "feverpain", "centor", "wells_dvt", "phq9", "gad7"] },
  cardiology: { ...EMPTY, scores: ["chads_vasc", "orbit", "wells_pe"] },
  respiratory: { ...EMPTY, scores: ["crb65", "wells_pe"] },
  gastroenterology: { ...EMPTY },
  neurology: { ...EMPTY, scores: ["gcs"] },
  endocrinology: { ...EMPTY },
  nephrology: { ...EMPTY },
  rheumatology: { ...EMPTY },
  infectious: { ...EMPTY, scores: ["crb65"] },
  haematology: { ...EMPTY, scores: ["wells_dvt", "wells_pe"] },
  oncology: { ...EMPTY, scores: ["wells_dvt", "wells_pe"] },
  surgery: { ...EMPTY, scores: ["wells_dvt"] },
  orthopaedics: { ...EMPTY, scores: ["wells_dvt"] },
  urology: { ...EMPTY },
  obstetrics: { ...EMPTY },
  paediatrics: { ...EMPTY },
  dermatology: { ...EMPTY },
  ophthalmology: { ...EMPTY },
  ent: { ...EMPTY, scores: ["feverpain", "centor"] },
  stomatology: { ...EMPTY },
  psychiatry: { ...EMPTY, scores: ["phq9", "gad7"] },
  rehabilitation: { ...EMPTY, scores: ["wells_dvt", "gcs"] },
  emergency: { ...EMPTY, scores: ["gcs", "crb65", "wells_pe", "wells_dvt"] },
  tcm: { ...EMPTY },
};

/** The pack of a specialty (none for one not listed).  @param {string} specialty @returns {Pack} */
export const packFor = (specialty) => SPECIALTY_PACKS[specialty] || EMPTY;

/** Every specialty's own red-flag findings: the ids a record may hold. */
export const SPECIALTY_FLAG_IDS = [...new Set(Object.values(SPECIALTY_PACKS).flatMap((p) => p.flags.map((f) => f.id)))];

/** A rule of any specialty by its id.  @param {string} id */
export const specialtyRule = (id) => Object.values(SPECIALTY_PACKS).flatMap((p) => p.rules).find((r) => r.id === id) || null;

/** A finding of any specialty by its id: its words.  @param {string} id */
export const specialtyFlag = (id) => Object.values(SPECIALTY_PACKS).flatMap((p) => p.flags).find((f) => f.id === id)?.zh || "";

/** The scores a pack names exist.  */
export const unknownScores = () => Object.entries(SPECIALTY_PACKS).flatMap(([k, p]) => p.scores.filter((s) => !SCORES[s]).map((s) => `${k}:${s}`));
