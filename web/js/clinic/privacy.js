// @ts-check
// What keeps an encounter de-identified (docs/clinic.md).  The workspace is for synthetic and de-identified cases: it
// refuses to keep free text that carries a resident identity number, a mobile or landline number, an e-mail address or
// a labelled record number, and the patient is a pseudonym (record.js).  It cannot recognise a name in free text — the
// form says so — and a de-identified record may still identify someone, so nothing of a case leaves this page: no
// model, no relay, no analytics, no sync, no memory (tests/test_clinic.py holds the module to it).

/** @typedef {import("./record.js").Encounter} Encounter */

// Read after NFKC normalisation, so full-width digits, letters, colons and hyphens count as their ASCII forms.
const PATTERNS = [
  // a resident identity number (18 characters, a date of birth inside, spaces or hyphens allowed between its parts); and
  // Taiwan's (a letter, then 1 or 2, then eight digits)
  ["resident_id", /(?<![0-9])[1-9][0-9]{5}[ -]?(?:18|19|20)[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])[ -]?[0-9]{3}[0-9Xx](?![0-9])/],
  ["resident_id", /(?<![A-Za-z0-9])[A-Z][12][0-9]{8}(?![0-9])/],
  // a mobile number: the mainland's (+86, eleven digits from 13–19) and Taiwan's (ten digits from 09)
  ["mobile", /(?<![0-9])(?:\+?86[ -]?)?1[3-9][0-9][ -]?[0-9]{4}[ -]?[0-9]{4}(?![0-9])/],
  ["mobile", /(?<![0-9])09[0-9]{2}[ -]?[0-9]{3}[ -]?[0-9]{3}(?![0-9])/],
  // a landline: an area code from 0, in brackets or not, then seven or eight digits, with or without spaces or hyphens
  ["landline", /(?<![0-9])(?:\(0[1-9][0-9]{1,2}\)|0[1-9][0-9]{1,2})[ -]?[0-9]{3,4}[ -]?[0-9]{4}(?![0-9])/],
  ["email", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
  // a labelled record or card number: the label, then (after a colon, #, 为 or 是, or nothing) a code with a digit in it
  ["record_number", /(?:(?:病[历歷]|病案|住院|[门門][诊診]|就[诊診]卡|[医醫]保卡|健保卡)[号號][码碼]?|身[份分][证證](?:字?[号號][码碼]?)?|\bMRN\b|\bmedical record (?:number|no\.?|#)|\bhospital (?:number|no\.?))\s*(?:[:#]|为|為|是)?\s*(?=[A-Za-z0-9-]*[0-9])[A-Za-z0-9-]{4,}/i],
  // a labelled name: 姓名 or 名字 and a name after a colon, 为, 是 or 叫, or a space; a person's "name:", not a brand's,
  // a product's or a formula's
  ["name_label", /(?:姓名|名字)(?:\s*:\s*|\s*(?:为|為|是|叫)\s*|\s+)[㐀-鿿A-Za-z]/],
  ["name_label", /(?<!\b(?:brand|trade|product|generic|drug|file|user|herb|formula|medicine|device|display|company|manufacturer)\s+)\b(?:(?:patient(?:'s)?|full|family|given|first|last)\s+)?(?:sur)?name\s*:\s*\S/i],
];
/** @typedef {"resident_id" | "mobile" | "landline" | "email" | "record_number" | "name_label"} Kind */

/** The kinds of identifier a text carries.  @param {string} text @returns {Kind[]} */
export function identifiers(text) {
  const s = String(text || "").normalize("NFKC");
  if (!s) return [];
  return /** @type {Kind[]} */ ([...new Set(PATTERNS.filter(([, re]) => /** @type {RegExp} */ (re).test(s)).map(([k]) => k))]);
}

/**
 * Every string of an encounter that carries an identifier — its free text, and every other string and key in it (an
 * imported record may carry one anywhere: the audit, the snapshot, the decision).
 * @param {Encounter} rec @returns {{ field: string, kinds: Kind[] }[]}
 */
export function recordIdentifiers(rec) {
  /** @type {{ field: string, kinds: Kind[] }[]} */
  const out = [];
  const name = (/** @type {string} */ k) => (/^[A-Za-z0-9_]{1,40}$/.test(k) ? k : "?"); // a path never repeats what it found
  /** @param {unknown} v @param {string} path */
  const walk = (v, path) => {
    if (typeof v === "string") {
      const kinds = identifiers(v);
      if (kinds.length) out.push({ field: path, kinds });
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        const at = path ? `${path}.${name(k)}` : name(k);
        const kinds = identifiers(k);
        if (kinds.length) out.push({ field: `${at} (key)`, kinds });
        walk(x, at);
      }
    }
  };
  walk(rec, "");
  return out;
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
