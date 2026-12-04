// @ts-check
// What keeps an encounter de-identified (docs/clinic.md).  The workspace is for synthetic and de-identified cases: it
// refuses to keep free text that carries a resident identity number, a mobile or landline number, an e-mail address or
// a labelled record number, and the patient is a pseudonym (record.js).  It cannot recognise a name in free text — the
// form says so — and a de-identified record may still identify someone, so nothing of a case leaves this page: no
// model, no relay, no analytics, no sync, no memory (tests/test_clinic.py holds the module to it).

/** @typedef {import("./record.js").Encounter} Encounter */

const PATTERNS = [
  ["resident_id", /(?<![0-9])[1-9][0-9]{5}(?:18|19|20)[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])[0-9]{3}[0-9Xx](?![0-9])/],
  ["mobile", /(?<![0-9])(?:\+?86[ -]?)?1[3-9][0-9][ -]?[0-9]{4}[ -]?[0-9]{4}(?![0-9])/],
  ["landline", /(?<![0-9])0[1-9][0-9]{1,2}-[0-9]{7,8}(?![0-9])/],
  ["email", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
  ["record_number", /(?:病历号|病案号|住院号|门诊号|就诊卡号|医保卡号|身份证|MRN|Medical record)\s*[:：#]?\s*[A-Za-z0-9-]{4,}/i],
  ["name_label", /(?:姓名|患者姓名|Name)\s*[:：]\s*\S/i],
];
/** @typedef {"resident_id" | "mobile" | "landline" | "email" | "record_number" | "name_label"} Kind */

/** The kinds of identifier a text carries.  @param {string} text @returns {Kind[]} */
export function identifiers(text) {
  const s = String(text || "");
  if (!s) return [];
  return /** @type {Kind[]} */ (PATTERNS.filter(([, re]) => /** @type {RegExp} */ (re).test(s)).map(([k]) => k));
}

/** Every free-text field of an encounter that carries an identifier.  @param {Encounter} rec @returns {{ field: string, kinds: Kind[] }[]} */
export function recordIdentifiers(rec) {
  /** @type {[string, string][]} */
  const fields = [["patient", rec.patient], ["goalNote", rec.goalNote], ["plan.note", rec.plan.note]];
  for (const [id, f] of Object.entries(rec.findings)) fields.push([`finding.${id}`, `${f.note} ${f.at}`]);
  for (const m of rec.meds) fields.push([`med.${m.id}`, `${m.name} ${m.note}`]);
  if (rec.decision) fields.push(["decision", `${rec.decision.note} ${rec.decision.handoff} ${Object.values(rec.decision.verdicts).map((v) => v.reason).join(" ")}`]);
  rec.followups.forEach((f, i) => fields.push([`followup.${i}`, f.note]));
  return fields.map(([field, text]) => ({ field, kinds: identifiers(text) })).filter((x) => x.kinds.length);
}

/** A whole encounter's identifiers, as one thrown error for a store that refuses them.  @param {Encounter} rec */
export function assertDeidentified(rec) {
  const found = recordIdentifiers(rec);
  if (found.length) {
    const err = new Error(`identifiers in ${found.map((x) => x.field).join(", ")}`);
    err.name = "IdentifierError";
    throw err;
  }
}
