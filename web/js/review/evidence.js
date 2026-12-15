// @ts-check
// 小道 · 科研综述 — a review's evidence (the proposal's §6.2): one record a study or a classical passage, made only from
// what a retrieval returned — the literature gateway's records (cloud/site/src/literature.js) or the corpus's passages
// (classics.search) — never from what a model wrote.  What a source did not say stays null; a value extracted later
// stands only with the words of the source it was read from (gates.js: R4).  Pure: records in, records out.

/**
 * @typedef {{ family: string, given: string | null }} Author
 * @typedef {{ text: string, quote: string, location: string | null, match?: "approximate" }} Finding  what a study found, in its
 *   source's words (match "approximate": they are its words once the spaces that are typography are set aside, for a person to confirm)
 * @typedef {object} Evidence
 * @property {string | null} evidence_id         ev_000001 …: the review's own number for it
 * @property {string | null} ref                  pmid:… | doi:… | openalex:… | nct:… | s2:… | passage:…
 * @property {string} source_type                 journal_article | review | preprint | clinical_trial | trial_registration | book | classical_text |
 *                                                retraction_notice | other
 * @property {{ doi: string | null, pmid: string | null, pmcid: string | null, openalex: string | null, passage_id: string | null,
 *   s2?: string | null, nct?: string | null }} identifiers   s2: Semantic Scholar's paper id; nct: a ClinicalTrials.gov registration
 * @property {string | null} title
 * @property {Author[]} authors
 * @property {number | null} publication_year
 * @property {string | null} journal
 * @property {string | null} volume
 * @property {string | null} issue
 * @property {string | null} pages
 * @property {string | null} abstract            the source's own summary (a passage: its text)
 * @property {string | null} language
 * @property {string[]} publication_types
 * @property {string | null} study_design
 * @property {string | null} research_population
 * @property {number | null} sample_size
 * @property {Finding[]} key_findings
 * @property {string[]} limitations
 * @property {{ source: string, url?: string | null, passage_id?: string }[]} source_locations
 * @property {boolean} full_text_available
 * @property {boolean} full_text_access           its full text was read (an open-access text; a passage)
 * @property {boolean} metadata_verified          the registry of its identifier said it (PubMed, Crossref; the corpus)
 * @property {string} retraction_status           retracted | concern | none_reported | unchecked | not_applicable
 * @property {string} verification_status         pending | verified | partial | failed
 * @property {string | null} dynasty               a classical source's period
 * @property {string | null} locator
 * @property {{ source: string, retrieved_at: string, query?: string, lookup?: boolean, citations?: string }[]} provenance
 * @property {Registration} [registration]       a trial registration's record, as its registry states it
 */
/**
 * @typedef {{ status: string | null, phases: string[], enrollment: number | null, allocation: string | null, conditions: string[],
 *   interventions: string[], has_results: boolean, start: string | null }} Registration
 */

const SEVERITY = { retracted: 4, concern: 3, none_reported: 1, unchecked: 0, not_applicable: 0 };
const S2 = /^[0-9a-f]{40}$/;
const NCT = /^NCT\d{8}$/;
/** @param {unknown} v @param {number} most */
const list = (v, most) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim().slice(0, 200)).slice(0, most) : []);
/** A registration as its registry states it; unknowns null.  @param {any} g @returns {Registration} */
const registrationOf = (g) => ({
  status: str(g?.status), phases: list(g?.phases, 4), enrollment: Number.isInteger(g?.enrollment) && g.enrollment >= 0 ? g.enrollment : null,
  allocation: str(g?.allocation), conditions: list(g?.conditions, 8), interventions: list(g?.interventions, 8), has_results: g?.has_results === true,
  start: typeof g?.start === "string" && /^\d{4}(-\d{2})?$/.test(g.start) ? g.start : null,
});

/** @param {any} v */
const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** A record of the gateway's as a piece of evidence.  @param {any} r @returns {Evidence} */
export function fromGateway(r) {
  const id = r?.identifiers || {};
  return {
    evidence_id: null,
    ref: str(r?.ref),
    source_type: str(r?.source_type) || "other",
    identifiers: { doi: str(id.doi), pmid: str(id.pmid), pmcid: str(id.pmcid), openalex: str(id.openalex), passage_id: null,
      s2: S2.test(String(id.s2 || "")) ? id.s2 : null, nct: NCT.test(String(id.nct || "")) ? id.nct : null },
    title: str(r?.title),
    authors: Array.isArray(r?.authors) ? r.authors.filter((/** @type {any} */ a) => a && str(a.family)).map((/** @type {any} */ a) => ({ family: String(a.family), given: str(a.given) })) : [],
    publication_year: Number.isInteger(r?.publication_year) ? r.publication_year : null,
    journal: str(r?.journal), volume: str(r?.volume), issue: str(r?.issue), pages: str(r?.pages),
    abstract: str(r?.abstract),
    language: str(r?.language),
    publication_types: Array.isArray(r?.publication_types) ? r.publication_types.map(String) : [],
    study_design: str(r?.study_design),
    research_population: null,
    sample_size: null,
    key_findings: [],
    limitations: [],
    source_locations: Array.isArray(r?.source_locations) ? r.source_locations.filter((/** @type {any} */ l) => l && str(l.source)) : [],
    full_text_available: r?.full_text_available === true,
    full_text_access: false,
    metadata_verified: r?.metadata_verified === true,
    retraction_status: ["retracted", "concern", "none_reported", "unchecked", "not_applicable"].includes(r?.retraction_status) ? r.retraction_status : "unchecked",
    verification_status: "pending",
    dynasty: null,
    locator: null,
    provenance: r?.provenance && str(r.provenance.source) ? [{ ...r.provenance }] : [],
    ...(str(r?.source_type) === "trial_registration" ? { registration: registrationOf(r?.registration) } : {}),
  };
}

/** A passage of the classics (classics.search's hit) as a piece of evidence: the corpus is its registry.
 * @param {any} hit @param {string} at @param {string} query @returns {Evidence | null} */
export function fromPassage(hit, at, query) {
  const pid = str(hit?.passage_id);
  if (!pid) return null;
  const authors = (Array.isArray(hit.authors) ? hit.authors : str(hit.authors) ? [hit.authors] : []).map((/** @type {any} */ a) => ({ family: String(a), given: null }));
  return {
    evidence_id: null,
    ref: `passage:${pid}`,
    source_type: "classical_text",
    identifiers: { doi: null, pmid: null, pmcid: null, openalex: null, passage_id: pid, s2: null, nct: null },
    title: str(hit.title) || str(hit.book_id),
    authors,
    publication_year: Number.isInteger(hit.year) ? hit.year : null,
    journal: null, volume: null, issue: null, pages: null,
    abstract: str(hit.text),
    language: "lzh",
    publication_types: ["classical text"],
    study_design: "classical_text",
    research_population: null,
    sample_size: null,
    key_findings: [],
    limitations: [],
    source_locations: [{ source: "corpus", passage_id: pid }],
    full_text_available: true,
    full_text_access: false,
    metadata_verified: true,
    retraction_status: "not_applicable",
    verification_status: "pending",
    dynasty: str(hit.dynasty) || str(hit.period),
    locator: str(hit.locator),
    provenance: [{ source: "corpus", retrieved_at: at, query }],
  };
}

// ------------------------------------------------------------------ text, as the checks read it
/** Text for comparing: Unicode-normalised, lower-cased, its quotes, dashes and spaces one each.  @param {unknown} s */
export function normal(s) {
  return String(s ?? "").normalize("NFKC").toLowerCase()
    .replace(/[‘’‚‛′]/g, "'").replace(/[“”„‟″「」『』]/g, '"')
    .replace(/[‐-―−]/g, "-").replace(/\s+/g, " ").trim();
}

/** A title as a key: its letters and digits (and the characters of Chinese, Japanese, Korean) alone.  @param {unknown} s */
export const fingerprint = (s) => normal(s).replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * How `quote` stands in `text`: "exact" — word for word, normal() aside; "approximate" — only once the spaces that are
 * typography, not words, are set aside on both sides (squeeze: "HR = 0.72" in "HR=0.72", "治疗 组" in "治疗组"), which a
 * person is to confirm; null — not in it, or too short to say anything (fewer than 8 letters or digits).
 * @param {unknown} quote @param {unknown} text @returns {"exact" | "approximate" | null}
 */
export function quoteMatch(quote, text) {
  const q = normal(quote).replace(/^["'.,;:\s…]+|["'.,;:\s…]+$/g, "");
  if (q.replace(/[^\p{L}\p{N}]/gu, "").length < 8) return null;
  const t = normal(text);
  if (t.includes(q)) return "exact";
  return squeeze(t).includes(squeeze(q)) ? "approximate" : null;
}

/** Is `quote` in `text`, word for word (normal() aside), and long enough to say something?  @param {unknown} quote @param {unknown} text */
export const quoteFound = (quote, text) => quoteMatch(quote, text) === "exact";

const WORD = /[\p{L}\p{N}]/u;
/** A normal() text without the spaces that are typography: one beside a mark or a symbol ("HR = 0.72", "( 95% CI"), or
 * beside a character of Chinese, Japanese or Korean, which set no space between words.  The space between two words, or
 * two numbers, stays: "no table" is not "notable", nor "10 0" "100".  @param {string} t */
const squeeze = (t) => t.replace(/ /g, (_, /** @type {number} */ at) => {
  const a = t[at - 1] || "", b = t[at + 1] || "";
  return WORD.test(a) && WORD.test(b) && !WIDE.test(a) && !WIDE.test(b) ? " " : "";
});

const WIDE = /[぀-ヿ㐀-鿿豈-﫿가-힯]/;
const STOP = new Set(("a an the of in on at to for and or but with without by from as is are was were be been being this that these those it its their "
  + "we our they them which who whom whose than then there here into onto over under about after before between among within via also may might can could "
  + "should would will shall not no nor such both either neither each every all any some more most less least other others than very much many few "
  + "has have had do does did done using used use based study studies research review reviews result results data").split(" "));

/** A text's content terms: its words (stop words and short ones aside), and the character pairs of its Chinese,
 * Japanese or Korean runs.  @param {unknown} s @returns {Set<string>} */
export function termsOf(s) {
  const t = normal(s);
  const out = new Set();
  for (const w of t.match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) || []) {
    if (WIDE.test(w)) {
      const chars = [...w].filter((c) => WIDE.test(c));
      for (let i = 0; i + 1 < chars.length; i++) out.add(chars[i] + chars[i + 1]);
      if (chars.length === 1) out.add(chars[0]);
      continue;
    }
    const word = w.replace(/'s$/, "");
    if (word.length > 2 && !STOP.has(word)) out.add(word.length > 5 ? word.replace(/(ies|es|s|ed|ing)$/, "") : word);
  }
  return out;
}

/** The numbers a text states: 12, 0.91, 1,204, 35%, 3.5-fold — as written, their separators read.  Not a citation's id,
 * nor the number of a section.  @param {unknown} s @returns {string[]} */
export function numbersIn(s) {
  const t = String(s ?? "").normalize("NFKC")
    .replace(/\[(?:ev_\d{6}(?:\s*[;,]\s*)?)+\]/g, " ")         // citations
    // a figure, a table or a section the text names (in any of the manuscript's languages), not a count: "Figures 2 and 3", "图2", "рис. 1"
    .replace(/(?<!\p{L})(?:sections?|figures?|tables?|figs?\.|chapters?|tableaux?|abbildung(?:en)?|tabellen?|figuras?|tablas?|рисун(?:ок|ке|ки|ков)|таблиц[аеыу]?|рис\.|табл\.|그림|표)\s*\d+(?:\.\d+)*(?:\s*(?:,|and|et|und|y|и|–|-)\s*\d+)*/giu, " ")
    .replace(/[图圖図表]\s*\d+(?:\s*[、和与與と]\s*[图圖図表]?\s*\d+)*/gu, " ")
    .replace(/^\s*\d+(?:\.\d+)+\s+|^\s*\d+\.\s+(?=\p{Lu})/gmu, " ")
    // a number against Chinese, Japanese or Korean writing is a number all the same (纳入14项, 9건): the scripts are no letters of a word
    .replace(/(?<=[\p{sc=Han}\p{sc=Hangul}\p{sc=Hiragana}\p{sc=Katakana}])(?=\d)|(?<=\d)(?=[\p{sc=Han}\p{sc=Hangul}\p{sc=Hiragana}\p{sc=Katakana}])/gu, " "); // a heading's number (2.1, or "2. Methods"), not a count's
  const out = [];
  for (const m of t.matchAll(/(?<![\p{L}\p{N}.])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?![\p{L}\p{N}])/gu)) {
    out.push(m[1].replace(/,/g, "") + (m[2] ? `.${m[2]}` : ""));
  }
  return out;
}

/** Everything a record says, as one text: what the checks look in for a claim's words and numbers.  @param {Evidence} r */
export function textOf(r) {
  return [r.title, r.abstract, r.journal, r.publication_year, r.research_population, r.sample_size,
    ...r.key_findings.flatMap((f) => [f.text, f.quote]), ...r.limitations].filter((x) => x !== null && x !== undefined).join(" \n ");
}

// ------------------------------------------------------------------ one record a study
/** How much a title says, in letters: a Chinese character (a word, about) as four, a kana or a Hangul syllable as two.
 * @param {string} f its fingerprint */
function sayOf(f) {
  let n = 0;
  for (const c of f) n += /\p{sc=Han}/u.test(c) ? 4 : /[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u.test(c) ? 2 : 1;
  return n;
}
const TITLE_KEY = 24;  // a title saying this much is a key with its year alone
const SHORT_KEY = 8;   // a shorter one, with its year and its first author's name too; one saying less ("AI") is none
/** A record's first author, as a key.  @param {Evidence} r */
const authorOf = (r) => fingerprint(r.authors?.[0]?.family || "");

/** The keys a record is known by: its identifiers, and its title with its year (and, a short title, its first author).
 * @param {Evidence} r */
export function keysOf(r) {
  const k = [];
  const id = r.identifiers;
  if (id.doi) k.push(`doi:${id.doi.toLowerCase()}`);
  if (id.pmid) k.push(`pmid:${id.pmid}`);
  if (id.pmcid) k.push(`pmcid:${id.pmcid.toUpperCase()}`);
  if (id.openalex) k.push(`openalex:${id.openalex}`);
  if (id.passage_id) k.push(`passage:${id.passage_id}`);
  if (id.nct) k.push(`nct:${id.nct}`);
  if (id.s2) k.push(`s2:${id.s2}`);
  // by title and year a study, never a classical passage (two passages of one book share both): a title that says
  // enough (膝痛随访研究 does) with its year alone; a shorter one ("Acupuncture for knee pain") with its year and its first
  // author's name as well; one that says too little ("AI"), never
  const f = r.source_type === "classical_text" ? "" : fingerprint(r.title);
  const says = sayOf(f);
  if (says >= TITLE_KEY) k.push(`title:${f}|${r.publication_year ?? ""}`);
  else if (says >= SHORT_KEY && Number.isInteger(r.publication_year) && authorOf(r)) k.push(`short:${f}|${r.publication_year}|${authorOf(r)}`);
  return k;
}

/** The identifiers that each name one work in their registry: two records holding two different ones are two works. */
const ONE_WORK = /** @type {const} */ (["doi", "pmid", "pmcid", "nct"]);
const KIND = { doi: "DOIs", pmid: "PMIDs", pmcid: "PMCIDs", nct: "registrations" };
/** The identifiers of a kind two records hold, and hold different: ["DOIs 10.1/a and 10.1/b"].  @param {Evidence} a @param {Evidence} b */
function idsApart(a, b) {
  const out = [];
  for (const k of ONE_WORK) {
    const x = a.identifiers[k], y = b.identifiers[k];
    if (x && y && String(x).toLowerCase() !== String(y).toLowerCase()) out.push(`${KIND[k]} ${x} and ${y}`);
  }
  return out;
}
/** @param {string} f */
const wideShare = (f) => { const cs = [...f]; return cs.length ? cs.filter((c) => WIDE.test(c)).length / cs.length : 0; };
/** The share of their character pairs two fingerprints hold in common (Dice).  @param {string} a @param {string} b */
function dice(a, b) {
  /** @param {string} f */
  const pairs = (f) => {
    const cs = [...f];
    /** @type {Map<string, number>} */
    const m = new Map();
    for (let i = 0; i + 1 < cs.length; i++) m.set(cs[i] + cs[i + 1], (m.get(cs[i] + cs[i + 1]) || 0) + 1);
    return m;
  };
  const A = pairs(a), B = pairs(b);
  let both = 0, all = 0;
  for (const [p, n] of A) { both += Math.min(n, B.get(p) || 0); all += n; }
  for (const n of B.values()) all += n;
  return all ? (2 * both) / all : 0;
}
/** Two titles that are one title: the same letters, one holding the other (a subtitle left out), most of their letter
 * pairs in common (a misprint, a word's other form), or in two scripts (a title and its translation).
 * @param {string} x @param {string} y */
function oneTitle(x, y) {
  const a = fingerprint(x), b = fingerprint(y);
  if (!a || !b || a.includes(b) || b.includes(a)) return true;
  if ((wideShare(a) >= 0.5) !== (wideShare(b) >= 0.5)) return true;
  return dice(a, b) >= 0.7;
}
/** @param {string} s */
const clip = (s) => (s.length > 60 ? `${s.slice(0, 59)}…` : s);
/**
 * What two records made one say differently, for a person to confirm: identifiers of one kind that differ, titles that are
 * not one title, years more than one apart (online first and in print are one apart).  "" where they agree.
 * @param {Evidence} a @param {Evidence} b
 */
function conflictOf(a, b) {
  const out = idsApart(a, b).map((x) => `different ${x}`);
  if (a.title && b.title && !oneTitle(a.title, b.title)) out.push(`titles differ ("${clip(a.title)}" and "${clip(b.title)}")`);
  const ya = a.publication_year, yb = b.publication_year;
  if (Number.isInteger(ya) && Number.isInteger(yb) && Math.abs(/** @type {number} */ (ya) - /** @type {number} */ (yb)) > 1) out.push(`years differ (${ya} and ${yb})`);
  return out.join("; ");
}

/**
 * Two records of one study as one: the registry's word first (a verified record's metadata over an aggregator's), each
 * identifier either had, the longer abstract, every place it was found, the gravest retraction status.
 * @param {Evidence} a @param {Evidence} b @returns {Evidence}
 */
export function merge(a, b) {
  const [first, second] = b.metadata_verified && !a.metadata_verified ? [b, a] : [a, b];
  /** @param {keyof Evidence} k */
  const pick = (k) => first[k] ?? second[k];
  const abstract = (first.abstract || "").length >= (second.abstract || "").length ? first.abstract : second.abstract;
  const seen = new Set();
  return {
    ...first,
    identifiers: /** @type {Evidence["identifiers"]} */ (Object.fromEntries([...new Set([...Object.keys(first.identifiers), ...Object.keys(second.identifiers)])]
      .map((k) => [k, /** @type {any} */ (first.identifiers)[k] ?? /** @type {any} */ (second.identifiers)[k] ?? null]))),
    title: /** @type {string | null} */ (pick("title")),
    authors: first.authors.length ? first.authors : second.authors,
    publication_year: /** @type {number | null} */ (pick("publication_year")),
    journal: /** @type {string | null} */ (pick("journal")),
    volume: /** @type {string | null} */ (pick("volume")), issue: /** @type {string | null} */ (pick("issue")), pages: /** @type {string | null} */ (pick("pages")),
    abstract,
    language: /** @type {string | null} */ (pick("language")),
    publication_types: [...new Set([...first.publication_types, ...second.publication_types])],
    study_design: /** @type {string | null} */ (pick("study_design")),
    source_locations: [...first.source_locations, ...second.source_locations].filter((l) => {
      const key = `${l.source}|${l.url || l.passage_id || ""}`;
      return !seen.has(key) && Boolean(seen.add(key));
    }),
    full_text_available: first.full_text_available || second.full_text_available,
    metadata_verified: first.metadata_verified || second.metadata_verified,
    retraction_status: (SEVERITY[/** @type {keyof typeof SEVERITY} */ (second.retraction_status)] ?? 0) > (SEVERITY[/** @type {keyof typeof SEVERITY} */ (first.retraction_status)] ?? 0)
      ? second.retraction_status : first.retraction_status,
    provenance: [...first.provenance, ...second.provenance].slice(0, 8),
    ...(first.registration || second.registration ? { registration: first.registration || second.registration } : {}),
  };
}

/** @typedef {{ kept: string, dropped: string | null, why: string, conflict?: string }} Duplicate  a record made one with
 * another: why (the key they share), and what the two said differently, for a person to confirm (conflictOf) */

/**
 * Records found more than once — by any identifier, or by title and year — made one (merge), the duplicates kept with
 * what they were merged into, and what the two said differently.  A title is no match between two records whose
 * identifiers say they are two works (two DOIs: a preprint and its journal version, or two works of one title): they are
 * kept apart, and possibleDuplicates() lists them for a person.  Order kept: a record stands where its first copy was found.
 * @param {Evidence[]} records @returns {{ unique: Evidence[], duplicates: Duplicate[] }}
 */
export function dedupe(records) {
  /** @type {Evidence[]} */
  const unique = [];
  /** @type {Map<string, number>} */
  const index = new Map();
  /** @type {Duplicate[]} */
  const duplicates = [];
  for (const r of records) {
    const keys = keysOf(r);
    const hit = keys.find((k) => {
      const i = index.get(k);
      return i !== undefined && !(/^(?:title|short):/.test(k) && idsApart(unique[i], r).length);
    });
    if (hit === undefined) {
      unique.push(r);
      for (const k of keys) if (!index.has(k)) index.set(k, unique.length - 1);
      continue;
    }
    const at = /** @type {number} */ (index.get(hit));
    const kept = unique[at];
    const conflict = conflictOf(kept, r);
    duplicates.push({ kept: kept.ref || "", dropped: r.ref, why: hit.split(":")[0], ...(conflict ? { conflict } : {}) });
    unique[at] = merge(kept, r);
    for (const k of keysOf(unique[at])) if (!index.has(k)) index.set(k, at);
  }
  return { unique, duplicates };
}

/**
 * Records kept apart that may be one work, for a person to decide — never merged on a guess: the same title a year apart
 * (online first and in print), or with one of the two undated; the same title and year under two DOIs (or PMIDs) — a
 * preprint and its journal version, or two works; the same short title and year where a first author is wanting to tell
 * them by.  A short title (keysOf) is one work only under one first author.  Classical passages aside (classics.js
 * folds their witnesses).  @param {Evidence[]} records @returns {{ a: Evidence, b: Evidence, why: string }[]}
 */
export function possibleDuplicates(records) {
  /** @type {Map<string, Evidence[]>} */
  const byTitle = new Map();
  for (const r of records) {
    if (!r || r.source_type === "classical_text") continue;
    const f = fingerprint(r.title);
    if (sayOf(f) < SHORT_KEY) continue;
    const list = byTitle.get(f) || [];
    list.push(r);
    byTitle.set(f, list);
  }
  /** @type {{ a: Evidence, b: Evidence, why: string }[]} */
  const out = [];
  for (const [f, list] of byTitle) {
    const long = sayOf(f) >= TITLE_KEY;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const fa = authorOf(a), fb = authorOf(b);
      if (!long && fa && fb && fa !== fb) continue;  // a short title under two first authors: two works
      const ya = Number.isInteger(a.publication_year) ? /** @type {number} */ (a.publication_year) : null;
      const yb = Number.isInteger(b.publication_year) ? /** @type {number} */ (b.publication_year) : null;
      const apart = idsApart(a, b);
      const why = ya !== null && yb !== null && Math.abs(ya - yb) === 1 ? `the same title a year apart (${ya} and ${yb})`
        : (ya === null) !== (yb === null) ? `the same title, one of the two undated (the other ${ya ?? yb})`
          : ya === yb && apart.length ? `the same title and year, but ${apart.join("; ")}`
            : ya === yb && !long ? "the same short title and year, and no first author to tell them apart"
              : "";
      if (why) out.push({ a, b, why });
    }
  }
  return out;
}

/** The review's numbers, in the order the records stand, after the last given.  @param {Evidence[]} records @param {number} [after] */
export function number(records, after = 0) {
  let n = after;
  for (const r of records) if (!r.evidence_id) r.evidence_id = `ev_${String(++n).padStart(6, "0")}`;
  return n;
}

export const EV_ID = /^ev_\d{6}$/;
