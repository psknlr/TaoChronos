// @ts-check
// The specialties a consultation may belong to (docs/clinic.md, all specialties), and the rule packs: a condition whose
// pathway is written as decision tables — checked against its sources, its urgent rules, tiers and reminder computed by
// the engine — where the consultation uses them.  Every other complaint, in any specialty, is a general consultation:
// the universal red flags and NEWS2 (universal.js, triage.js), the medicines' review, and the assistant where a model is
// approved.  A pack is added by writing its tables; until then its complaints are general.

/** @typedef {{ id: string, zh: string }} Specialty */
/** @typedef {{ id: string, zh: string, specialties: string[], match: RegExp }} Pack */

/** The departments of a general hospital, as a consultation is filed under them.  @type {Specialty[]} */
export const SPECIALTIES = [
  { id: "general", zh: "全科（普通内科）" },
  { id: "cardiology", zh: "心血管内科" },
  { id: "respiratory", zh: "呼吸内科" },
  { id: "gastroenterology", zh: "消化内科" },
  { id: "neurology", zh: "神经内科" },
  { id: "endocrinology", zh: "内分泌科" },
  { id: "nephrology", zh: "肾内科" },
  { id: "rheumatology", zh: "风湿免疫科" },
  { id: "infectious", zh: "感染科" },
  { id: "haematology", zh: "血液科" },
  { id: "oncology", zh: "肿瘤科" },
  { id: "surgery", zh: "普通外科" },
  { id: "orthopaedics", zh: "骨科" },
  { id: "urology", zh: "泌尿外科" },
  { id: "obstetrics", zh: "妇产科" },
  { id: "paediatrics", zh: "儿科" },
  { id: "dermatology", zh: "皮肤科" },
  { id: "ophthalmology", zh: "眼科" },
  { id: "ent", zh: "耳鼻咽喉科" },
  { id: "stomatology", zh: "口腔科" },
  { id: "psychiatry", zh: "精神心理科" },
  { id: "rehabilitation", zh: "康复医学科" },
  { id: "emergency", zh: "急诊科" },
  { id: "tcm", zh: "中医科" },
];
export const SPECIALTY_IDS = new Set(SPECIALTIES.map((s) => s.id));

/** The rule packs: so far one, adult knee pain (knowledge.js).  @type {Pack[]} */
export const PACKS = [
  { id: "knee_pain", zh: "成人膝痛（规则路径）", specialties: ["general", "orthopaedics", "rheumatology", "rehabilitation", "tcm"], match: /膝|knee/i },
];
export const PACK_IDS = new Set(PACKS.map((p) => p.id));

/**
 * The pack a complaint suggests in a specialty, or "" (a general consultation).  A suggestion only: the clinician chooses.
 * @param {string} specialty @param {string} complaint
 */
export function suggestPack(specialty, complaint) {
  return PACKS.find((p) => p.specialties.includes(specialty) && p.match.test(complaint))?.id || "";
}

/**
 * The pack an encounter follows: one made before specialties existed is a knee-pain encounter.
 * @param {{ consult?: { pack: string } }} rec
 */
export const packOf = (rec) => (rec.consult ? rec.consult.pack : "knee_pain");

/** Whether an encounter is a general consultation (no rule pack).  @param {{ consult?: { pack: string } }} rec */
export const isGeneral = (rec) => packOf(rec) === "";
