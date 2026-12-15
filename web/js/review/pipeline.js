// @ts-check
// 小道 · 科研综述 — the ten stages of a review (the proposal's §5), one after another, each saved before the next begins
// (and within a long stage after each batch), so that a page closed in the middle takes the review up where it was:
// the same review, nothing admitted again, nothing searched twice (a search is named by its call: the server tells a
// call asked again, and spends nothing more for it).
//
//   1 understand    the question, its concepts, its scope (R0)
//   2 protocol      the searches and the criteria (R1)
//   3 discovery     the literature gateway's searches, and the classics' (the runtime's classics.search)
//   4 screening     duplicates made one, the rules (retracted, out of the years, nothing to read), the model's reading of
//                   titles and abstracts — every exclusion with its reason (R3); then citation searching (snowballing):
//                   the included records' references and the works citing them, screened the same way; the included
//                   records' metadata asked of their registries (R2)
//   5 extraction    the open full texts read; each finding kept only with the words of its source it rests on (R4)
//   6 integration   themes, a timeline, the disagreements
//   7 outline       the kind's sections, titled in the manuscript's language, each with its plan: the one thing it
//                   establishes, its points in order, how it leads on, its subheadings when it is long
//   8 writing       each section from its own evidence, in its place in the whole (the outline, the close of the section
//                   before, what was said already), naming its figures and tables; the methods from the search log alone;
//                   the abstract
//   9 verification  an independent reading of every cited sentence, every gate (gates.js), at most two rounds of repair:
//                   the sentences they flag revised, the sections they ask for repaired (a disagreement undiscussed, a
//                   record cited nowhere, a historical section out of the order of its dates); one editing pass of the
//                   prose (prose.js) and one reading of the whole for its coherence, an edit kept only where the section
//                   keeps its substance and every gate holds; a sentence still failing is withheld from the text and
//                   listed (never marked in it), and a record the text cites nowhere is left out of the review
//  10 assembly      the manuscript, its references (the records cited, and only those), its supplementary records, and
//                   the release gate (release.js): what is not the review's own is withheld, and a manuscript that still
//                   holds it is not exported
//
// Everything a stage asks of a model is bounded by the review's budget (the server's: tao_platform::review), checked
// before it is asked and reported after.  A search or a full text the budget or the window refuses ends that stage's
// searching, listed; a model call the budget refuses stops the review where it is (failed: "budget"), with all it has
// kept and shown as incomplete — never written on past its bounds.

import { BUDGET, looksIn, STAGES } from "./config.js";
import { dedupe, EV_ID, fromGateway, fromPassage, merge, number, numbersIn, possibleDuplicates, quoteFound, quoteMatch } from "./evidence.js";
import { flagsBySection, sentences, sentencesOf, verify, wordCount } from "./gates.js";
import { archetypeOf, blocks, CHRONOLOGICAL, chronological, citesEvidence, gate, GATED, purposeOf, reweigh, sectionsFor, SHAPES, textOfBlocks } from "./outline.js";
import { flowOf, labelOf, names, plan as figurePlan, prismaSentence, sentenceFor } from "./figures.js";
import { proseFindings } from "./prose.js";
import * as P from "./prompts.js";
import { citedIn, reference } from "./styles.js";
import { ANCHOR, anchors, leaksIn, resolvedForCheck } from "./release.js";
import { anachronisms, ERAS, eraLabel, expandTerms, hydrate, nearDuplicates, quotationOf, queriesOf, recordOf, searchClassics, titleKey, toSimplified,
  tracePrimary } from "./classics.js";

/** @typedef {import("./evidence.js").Evidence} Evidence */
/** @typedef {import("./config.js").ReviewConfig} ReviewConfig */

/**
 * @typedef {object} ReviewState  all a review holds, saved after each step (store.js)
 * @property {number} v
 * @property {string} id
 * @property {ReviewConfig} config
 * @property {typeof BUDGET} budget
 * @property {number} created
 * @property {number} updated
 * @property {"running" | "paused" | "succeeded" | "failed" | "cancelled"} status
 * @property {number} stage   the stage under way (an index of STAGES)
 * @property {number} step    how far into it
 * @property {{ stage: string, code: string, message: string } | null} error
 * @property {string} context the author's own notes the person let the review read (小道), or ""
 * @property {any} question
 * @property {any} protocol
 * @property {{ call_id: string, source: string, query: string, status: string, count: number, at: string, kind?: string }[]} searches
 *   kind "citations": a citation search (snowballing), apart from the databases' searches
 * @property {{ done: boolean, seeds: number, found: number, added: number } | null} [chase]  the citation searching, once done
 * @property {ClassicsLog} [classics]  the classical search, once done (classics.js)
 * @property {boolean} [polished]  the editing pass done
 * @property {boolean} [coherent]  the reading of the whole for its coherence done
 * @property {any[]} found    the records the searches returned, before they are made one
 * @property {Record<string, Evidence & { full_text?: string }>} evidence
 * @property {string[]} order
 * @property {import("./evidence.js").Duplicate[]} duplicates
 * @property {Record<string, { decision: string, reason: string, by: string }>} screening
 * @property {any[]} themes
 * @property {{ a: string, b: string, about: string }[]} conflicts
 * @property {{ year: number | null, dynasty: string | null, id: string }[]} timeline
 * @property {{ id: string, book: string, dynasty_year: string, topic_tags: string[], is_primary_source: boolean, assigned_sections: string[] }[]} [matrix]
 *   the evidence matrix: each included record, what it is, the sections it bears on (integration) and those it was given (outline)
 * @property {string[]} [scope]  what the evidence gate left out of the review (no evidence was found for it), as the methods state it
 * @property {string} title
 * @property {string[]} keywords
 * @property {any[]} sections
 * @property {string} abstract
 * @property {Record<string, { i: number, verdict: string, reason: string, asserts_efficacy?: boolean }[]>} critic
 * @property {Record<string, any>} gates
 * @property {any[]} flags
 * @property {any[]} issues
 * @property {{ section: string, heading: string, sentence: string, why: string[] }[]} [withheld]  the sentences the verification
 *   could not let stand, taken out of the text and listed for the authors
 * @property {{ ok: boolean, leaks: import("./release.js").Leak[] } | null} [release]  the release gate, at assembly
 * @property {number} rounds  revision rounds done
 * @property {{ input_tokens: number, output_tokens: number, tool_calls: number, candidates: number, fulltexts: number, local_tools: number, model_calls: number, revisions: number }} spent
 * @property {{ at: number, stage: string, note: string }[]} log
 */

/**
 * @typedef {object} ClassicsLog  what the classical search did, as the flow and the methods count it
 * @property {boolean} done
 * @property {string[]} names        the names searched (each once without bounds and once in each era)
 * @property {string} via            where the names came from: "bridge.reverse" (今病溯古) or "model"
 * @property {number} found          the distinct passages the searches found
 * @property {number} kept           those selected (a quota for each era, a place for each foundational classic)
 * @property {number} ranked         those ranked below the selection, never screened (the flow counts them apart)
 * @property {number} read           those read whole before screening
 * @property {{ kept: string, dropped: string, why: string }[]} near  the same passage in several witnesses, folded into the earliest
 * @property {number} quotations     passages quoting an earlier work (secondary quotations)
 * @property {number} traced         quotations traced to the passage they quote, which joined the records
 * @property {number} calls          the runtime calls the classics took
 * @property {Record<string, { found: number, kept: number }>} eras
 */

/**
 * @typedef {object} Deps  what a review is run with (app.js gives them)
 * @property {(ask: P.Ask, meta: { stage: string, call: string }) => Promise<{ text: string, usage: { input: number, output: number } }>} model
 * @property {(body: any) => Promise<any>} literature  the site's gateway for this review; throws an error with `status` and `code`
 * @property {(name: string, args: any) => Promise<any>} tool   the runtime's tools (classics.search, classics.get_passage, classics.canon,
 *   classics.list_books, bridge.reverse)
 * @property {(spent: { call_id: string, input_tokens?: number, output_tokens?: number, revisions?: number }) => Promise<any>} report
 * @property {(state: ReviewState) => Promise<void>} save
 * @property {() => number} now
 * @property {(state: ReviewState) => void} [progress]
 * @property {AbortSignal} [signal]
 */

const SCREEN_BATCH = 25;
const EXTRACT_BATCH = 4;
const SECTION_EVIDENCE = 16;
const MOST_QUERIES = 14;
const MOST_PER_SOURCE = 4;
/** Sources searched less: Semantic Scholar refuses most calls without a key (a refused search is still counted), and a
 * registry of trials answers a narrower question — at most two searches of at most 25 records each. */
const SPARING = Object.freeze({ semanticscholar: 2, clinicaltrials: 2 });
const SPARING_LIMIT = 25;
const CHASE_SEEDS = 25;  // included records whose citations are searched
const CHASE_MOST = 30;   // records a citation search brings back
/** The modern sources the protocol may search (cloud/site/src/literature.js: SOURCES). */
export const SOURCES = Object.freeze(["pubmed", "europepmc", "crossref", "openalex", "semanticscholar", "clinicaltrials"]);
const MOST_CLASSICAL = 6;
/** The classics' share of a review's runtime calls: a review of the classics alone may spend most of its allowance on
 * them; one of both literatures keeps back what the stages after discovery need (full texts, registry lookups, citation
 * searching).  `reading`: at most so many of the share to read the selected passages whole. */
const CLASSICS = Object.freeze({ alone: { most: 70, reserve: 4 }, both: { most: 40, reserve: 16 }, reading: 26 });
const CLASSICAL_NAMES = 7;   // the names searched, each without bounds and in each era
const CLASSICAL_QUOTA = 2;   // the passages each era with any keeps at least
const TRACES = 2;            // quotations traced to the passage they quote
const SCREEN_PASSAGE = 600;  // a passage as the screening and the tables read it: this many characters around its name
const DESIGNS = new Set(["randomized_controlled_trial", "clinical_trial", "observational", "systematic_review", "meta_analysis", "review", "case_report", "animal",
  "in_vitro", "in_silico", "classical_text", "other"]);
/** The databases by the names they publish under. */
export const DATABASES = Object.freeze({ pubmed: "PubMed", europepmc: "Europe PMC", crossref: "Crossref", openalex: "OpenAlex", semanticscholar: "Semantic Scholar",
  clinicaltrials: "ClinicalTrials.gov" });
/** The marks an earlier version wrote into a sentence it could not verify (upgrade() withholds such a sentence now). */
export const UNVERIFIED = Object.freeze({ en: "[unverified]", zh: "［待核实］", "zh-Hant": "［待核實］", ja: "［未検証］", ko: "[미검증]", fr: "[non vérifié]",
  de: "[nicht verifiziert]", es: "[no verificado]", ru: "[не проверено]" });

/** A review's state as it begins.  @param {string} id @param {ReviewConfig} config @param {Partial<typeof BUDGET>} budget
 * @param {string} context @param {number} now @returns {ReviewState} */
export function newState(id, config, budget, context, now) {
  return {
    v: 1, id, config, budget: { ...BUDGET, ...budget }, created: now, updated: now, status: "running", stage: 0, step: 0, error: null,
    context: String(context || "").slice(0, 1200), question: null, protocol: null, searches: [], found: [], evidence: {}, order: [], duplicates: [],
    screening: {}, themes: [], conflicts: [], timeline: [], title: "", keywords: [], sections: [], abstract: "", critic: {}, gates: {}, flags: [],
    issues: [], withheld: [], release: null, rounds: 0, chase: null,
    spent: { input_tokens: 0, output_tokens: 0, tool_calls: 0, candidates: 0, fulltexts: 0, local_tools: 0, model_calls: 0, revisions: 0 },
    log: [],
  };
}

class Stop extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** @param {ReviewState} s @param {string} note */
const log = (s, note) => { s.log.push({ at: s.updated, stage: STAGES[s.stage] || "done", note }); if (s.log.length > 300) s.log.splice(0, s.log.length - 300); };

/** @param {ReviewState} s @param {string} gate @param {string} message @param {"warn" | "fail"} [severity] @param {string} [from] who listed it
 * ("gates": the last verification, listed anew each time; "withheld": a sentence taken out of the text; "protocol": the
 * year window turned round; "duplicates": a merge whose two copies said different things) */
const issue = (s, gate, message, severity = "warn", from = "") => { if (s.issues.length < 200) s.issues.push({ gate, severity, message, ...(from ? { from } : {}) }); };
/** An issue the review's own course listed — its searches, its full texts, its year window, its merges, a sentence
 * withheld — which stands when the gates are read again (theirs are listed anew).  @param {{ gate: string, from?: string }} i */
const lasting = (i) => i.gate === "R1" || i.gate === "R4" || ["withheld", "protocol", "duplicates"].includes(i.from || "");

/** A duplicate made one, logged; one whose two records said different things (two titles, years far apart, two DOIs)
 * listed for the authors as well, for a person to confirm.  @param {ReviewState} s @param {import("./evidence.js").Duplicate} dup @param {string} what */
const said = (s, dup, what) => {
  log(s, `${what}: ${dup.dropped} → ${dup.kept} (${dup.why}${dup.conflict ? `; ${dup.conflict}` : ""})`);
  if (!dup.conflict) return;
  const message = `${dup.dropped} was made one with ${dup.kept} by their ${KEYS[/** @type {keyof typeof KEYS} */ (dup.why)] || dup.why}, but ${dup.conflict}: to be confirmed by a person`;
  // once: a screening taken up again at its first step lists its duplicates anew
  if (!s.issues.some((i) => i.message === message)) issue(s, "R3", message, "warn", "duplicates");
};
/** The keys a duplicate is found by (evidence.js: keysOf), as a person names them. */
const KEYS = Object.freeze({ doi: "DOI", pmid: "PMID", pmcid: "PMCID", openalex: "OpenAlex id", passage: "passage", nct: "registration", s2: "Semantic Scholar id",
  title: "title and year", short: "title, year and first author" });

/** @param {ReviewState} s */
const included = (s) => s.order.filter((id) => s.screening[id]?.decision === "include").map((id) => s.evidence[id]);

/** Ask the model, within the budget, once more if its JSON did not parse.  @param {ReviewState} s @param {Deps} d
 * @param {P.Ask} a @param {string} call */
async function ask(s, d, a, call) {
  const stage = STAGES[s.stage];
  const once = async (/** @type {P.Ask} */ q, /** @type {string} */ name) => {
    const estimate = Math.ceil((q.system.length + q.user.length) / 3);
    const left = s.budget.output_tokens - s.spent.output_tokens;
    if (s.spent.input_tokens + estimate > s.budget.input_tokens || left < 150) throw new Stop("budget", `the review's token budget is spent (at ${stage})`);
    if (d.signal?.aborted) throw new DOMException("stopped", "AbortError");
    const out = await d.model({ ...q, maxTokens: Math.min(q.maxTokens, left) }, { stage, call: name });
    const input = Math.max(0, Math.round(out.usage?.input || estimate));
    const output = Math.max(0, Math.round(out.usage?.output || Math.ceil(String(out.text || "").length / 3)));
    s.spent.input_tokens += input;
    s.spent.output_tokens += output;
    s.spent.model_calls += 1;
    try {
      await d.report({ call_id: `m-${name}`, input_tokens: input, output_tokens: output });
    } catch (err) {
      const e = /** @type {any} */ (err);
      if (e?.code === "taot_review_budget_exhausted") throw new Stop("budget", "the review's token budget is spent");
      // the report could not be made: the page's own count stands, and the review goes on
    }
    return String(out.text || "");
  };
  const text = await once(a, call);
  if (!a.json) return text;
  const parsed = P.parseJSON(text);
  if (parsed) return parsed;
  const again = await once({ ...a, user: `${a.user}\n\nYour previous answer was not valid JSON. Return only the JSON object.` }, `${call}r`);
  return P.parseJSON(again);
}

/**
 * A year window as the question or the protocol states it: each bound a year from 1800 to 2100, or none; and the earlier
 * first — a window given the wrong way round (2026–2000) would ask every search for nothing and exclude every dated
 * record, so it is turned round, and `reversed` says so for the review to say it.
 * @param {any} from @param {any} to @returns {{ from: number | null, to: number | null, reversed: boolean }}
 */
export function yearsOf(from, to) {
  const a = yearOf(from), b = yearOf(to);
  return a !== null && b !== null && a > b ? { from: b, to: a, reversed: true } : { from: a, to: b, reversed: false };
}
/** A bound of a year window: a year from 1800 to 2100, or none.  @param {any} y @returns {number | null} */
const yearOf = (y) => (Number.isInteger(y) && y >= 1800 && y <= 2100 ? y : null);

/** @param {any} v @param {number} most */
const strings = (v, most, len = 200) => (Array.isArray(v) ? v : []).map((x) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, len)).filter(Boolean).slice(0, most);

// ------------------------------------------------------------------ the stages
/** @type {Record<string, (s: ReviewState, d: Deps) => Promise<void>>} */
const RUN = {
  async understand(s, d) {
    const q = await ask(s, d, P.understand(s.config, s.context), "understand");
    const concepts = (Array.isArray(q?.concepts) ? q.concepts : []).map((/** @type {any} */ c) => ({
      term: String(c?.term || "").trim().slice(0, 80), synonyms: strings(c?.synonyms, 6, 80), chinese: String(c?.chinese || "").trim().slice(0, 20) || null,
      classical: strings(c?.classical, 6, 12),
    })).filter((/** @type {any} */ c) => c.term).slice(0, 6);
    const objective = String(q?.objective || "").trim().slice(0, 600);
    if (!objective || !concepts.length) throw new Stop("R0", "the research question could not be understood: no objective or no key concepts");
    const years = yearsOf(q.years?.from, q.years?.to);
    s.question = { objective, scope: String(q.scope || "").slice(0, 400), population: q.population ? String(q.population).slice(0, 200) : null,
      methodology: String(q.methodology || "").slice(0, 300), contribution: String(q.contribution || "").slice(0, 300), concepts,
      classical_terms: strings(q.classical_terms, MOST_CLASSICAL, 12), years: { from: years.from, to: years.to },
      archetype: archetypeOf(s.config, q) };
    if (years.reversed) issue(s, "R0", `the question's year window was reversed (${years.to}–${years.from}): read as ${years.from}–${years.to}`, "warn", "protocol");
    log(s, `the review's shape: ${s.question.archetype}`);
  },

  async protocol(s, d) {
    const where = looksIn(s.config.scope);
    // what the citation searching will need is set aside from the databases' searches
    const room = s.budget.candidates - chaseReserve(s);
    const p = await ask(s, d, P.protocol(s.config, s.question, where, room), "protocol");
    const databases = where.modern ? strings(p?.databases, SOURCES.length, 20).filter((x) => SOURCES.includes(x)) : [];
    /** @type {Map<string, number>} */
    const per = new Map();
    const seen = new Set();
    let queries = where.modern ? (Array.isArray(p?.queries) ? p.queries : []).map((/** @type {any} */ x) => ({
      source: String(x?.source || ""), query: String(x?.query || "").replace(/\s+/g, " ").trim().slice(0, 500), limit: Math.max(5, Math.min(50, Math.trunc(Number(x?.limit) || 25))),
    })).map((/** @type {any} */ x) => (x.source in SPARING ? { ...x, limit: Math.min(x.limit, SPARING_LIMIT) } : x)).filter((/** @type {any} */ x) => {
      // each source at most MOST_PER_SOURCE times, and no search twice: breadth across the sources
      const key = `${x.source}|${x.query.toLowerCase()}`;
      if (!SOURCES.includes(x.source) || x.query.length < 2 || seen.has(key)) return false;
      seen.add(key);
      per.set(x.source, (per.get(x.source) || 0) + 1);
      return /** @type {number} */ (per.get(x.source)) <= (SPARING[/** @type {keyof typeof SPARING} */ (x.source)] ?? MOST_PER_SOURCE);
    }).slice(0, MOST_QUERIES) : [];
    // within the candidates the review may bring back, all searches together
    let total = queries.reduce((/** @type {number} */ a, /** @type {any} */ x) => a + x.limit, 0);
    if (total > room) {
      const scale = room / total;
      queries = queries.map((/** @type {any} */ x) => ({ ...x, limit: Math.max(5, Math.floor(x.limit * scale)) }));
      while ((total = queries.reduce((/** @type {number} */ a, /** @type {any} */ x) => a + x.limit, 0)) > room) queries.pop();
    }
    // each bound the protocol's, else the question's; the two together the right way round
    const years = yearsOf(yearOf(p?.years?.from) ?? s.question.years.from, yearOf(p?.years?.to) ?? s.question.years.to);
    s.protocol = {
      databases: [...new Set([...databases, ...queries.map((/** @type {any} */ x) => x.source)])],
      queries,
      classical_queries: where.classical ? [...new Set([...strings(p?.classical_queries, MOST_CLASSICAL, 12), ...(s.question.classical_terms || [])])].slice(0, MOST_CLASSICAL) : [],
      inclusion: strings(p?.inclusion, 8), exclusion: strings(p?.exclusion, 8),
      years: { from: years.from, to: years.to },
      study_types: strings(p?.study_types, 8, 60), languages: strings(p?.languages, 6, 12),
    };
    if (years.reversed) {
      issue(s, "R1", `the protocol's year window was reversed (${years.to}–${years.from}): searched and screened as ${years.from}–${years.to}`, "warn", "protocol");
      log(s, `the year window turned round: ${years.from}–${years.to}`);
    }
    if (!s.protocol.inclusion.length || !s.protocol.exclusion.length) throw new Stop("R1", "the protocol has no inclusion or no exclusion criteria");
    if (!s.protocol.queries.length && !s.protocol.classical_queries.length) throw new Stop("R1", "the protocol has no searches");
  },

  async discovery(s, d) {
    const p = s.protocol;
    const stamp = new Date(d.now()).toISOString();
    // the modern literature, one search a step; when they found next to nothing, simpler searches once (relaxed),
    // decided before the classics are searched (so that a review taken up again finds its steps where they were)
    for (;;) {
      await searchModern(s, d, stamp);
      if (p.relaxed !== undefined || s.step !== p.queries.length) break;
      p.relaxed = false;
      const found = s.searches.filter((x) => x.source !== "corpus").reduce((a, x) => a + x.count, 0);
      // never where the person asked for the classics alone
      const extra = found < 5 && looksIn(s.config.scope).modern ? relaxedQueries(s) : [];
      if (!extra.length) break;
      const empty = s.searches.filter((x) => x.source !== "corpus" && (x.count === 0 || x.status !== "ok"));
      issue(s, "R1", `the modern searches found ${found} record(s) (${empty.map((x) => `${x.source}: ${x.status === "ok" ? "none" : x.status}`).join(", ") || "—"}): ${extra.length} simpler search(es) tried`);
      p.queries.push(...extra);
      p.relaxed = true;
      await d.save(s);
    }
    // the classics, through the runtime
    await searchClassical(s, d, stamp);
    // made one, and numbered
    const records = s.found.map((r) => (r.classical ? (({ classical, ...rest }) => rest)(r) : fromGateway(r)));
    const { unique, duplicates } = dedupe(records);
    number(unique);
    s.evidence = Object.fromEntries(unique.map((r) => [/** @type {string} */ (r.evidence_id), r]));
    s.order = unique.map((r) => /** @type {string} */ (r.evidence_id));
    // the same classical passage in several witnesses, folded into the earliest before (classics.js): duplicates too
    s.duplicates = [...duplicates, ...(s.classics?.near || [])];
    s.found = [];
    if (!s.order.length) throw new Stop("R2", "the searches found no literature");
  },

  async screening(s, d) {
    if (s.step === 0) {
      rules(s, s.order);
      for (const dup of s.duplicates) if (dup.dropped) said(s, dup, "duplicate");
      for (const x of possibleDuplicates(s.order.map((id) => s.evidence[id]))) {
        log(s, `possible duplicate, kept apart for a person to decide: ${x.a.evidence_id} and ${x.b.evidence_id} (${x.why})`);
      }
    }
    await screenOpen(s, d);
    // the literature the included records lead to (snowballing), screened the same way
    if (!s.chase?.done) {
      await chase(s, d);
      await d.save(s);
    }
    await screenOpen(s, d);
    // no more than the review may read in detail
    const keep = s.order.filter((id) => s.screening[id].decision === "include");
    for (const id of keep.slice(s.budget.extracted)) s.screening[id] = { decision: "exclude", reason: "beyond the review's extraction budget", by: "rule" };
    // their registries asked, for what an aggregator alone said (R2)
    const unverified = included(s).filter((r) => !r.metadata_verified && r.source_type !== "classical_text");
    const byPmid = unverified.filter((r) => r.identifiers.pmid).map((r) => /** @type {string} */ (r.identifiers.pmid));
    const byDoi = unverified.filter((r) => !r.identifiers.pmid && r.identifiers.doi).map((r) => /** @type {string} */ (r.identifiers.doi));
    const lookups = [...chunks(byPmid, 20).map((ids, k) => ({ source: "pubmed", ids, k })), ...chunks(byDoi, 20).map((ids, k) => ({ source: "crossref", ids, k: k + 100 }))];
    for (const l of lookups) {
      try {
        const out = await d.literature({ call_id: `lookup-${l.source}-${l.k}`, action: "lookup", source: l.source, ids: l.ids });
        if (out?.spent) Object.assign(s.spent, { tool_calls: out.spent.tool_calls, candidates: out.spent.candidates, fulltexts: out.spent.fulltexts });
        for (const rec of Array.isArray(out?.records) ? out.records : []) {
          const e = fromGateway(rec);
          const target = included(s).find((r) => (e.identifiers.pmid && r.identifiers.pmid === e.identifiers.pmid) || (e.identifiers.doi && r.identifiers.doi === e.identifiers.doi));
          if (!target) continue;
          const id = /** @type {string} */ (target.evidence_id);
          s.evidence[id] = { ...merge(target, e), evidence_id: id, ref: target.ref };
          if (s.evidence[id].retraction_status === "retracted") s.screening[id] = { decision: "exclude", reason: "retracted publication (its registry)", by: "rule" };
        }
      } catch (err) {
        issue(s, "R2", `the registries could not confirm some records' metadata (${/** @type {any} */ (err)?.code || "unavailable"})`);
        if (/** @type {any} */ (err)?.code === "taot_review_window_closed") break;
      }
    }
    if (!included(s).length) throw new Stop("R3", "no record met the criteria");
  },

  async extraction(s, d) {
    const list = included(s);
    // the open full texts, and the classical passages, read whole first
    if (s.step === 0) {
      let reads = 0;
      for (const r of list) {
        if (s.spent.tool_calls + s.spent.local_tools >= s.budget.tool_calls) break;
        const id = /** @type {string} */ (r.evidence_id);
        try {
          if (r.source_type === "classical_text" && r.identifiers.passage_id) {
            // read whole before its screening (discovery), its edition known: not again
            if (r.full_text_access && typeof /** @type {any} */ (r).edition === "string") continue;
            s.spent.local_tools += 1;
            const out = await d.tool("classics.get_passage", { passage_id: r.identifiers.passage_id });
            const text = String(out?.text || out?.passage?.text || out?.result?.text || "");
            const edition = String(out?.edition || "").trim();
            if (text) s.evidence[id] = { ...s.evidence[id], full_text: text.slice(0, 12_000), full_text_access: true, ...(edition ? { edition } : {}) };
          } else if (r.full_text_available && r.identifiers.pmcid && reads < s.budget.fulltexts) {
            reads += 1;
            const out = await d.literature({ call_id: `fulltext-${r.identifiers.pmcid}`, action: "fulltext", pmcid: r.identifiers.pmcid });
            if (out?.spent) Object.assign(s.spent, { tool_calls: out.spent.tool_calls, candidates: out.spent.candidates, fulltexts: out.spent.fulltexts });
            const sections = Array.isArray(out?.fulltext?.sections) ? out.fulltext.sections : [];
            const text = sections.map((/** @type {any} */ x) => `${x.title ? `${x.title}\n` : ""}${x.text}`).join("\n\n");
            if (text) s.evidence[id] = { ...s.evidence[id], full_text: text.slice(0, 12_000), full_text_access: true };
          }
        } catch (err) {
          const code = /** @type {any} */ (err)?.code;
          if (code === "taot_review_window_closed" || code === "taot_review_budget_exhausted") { issue(s, "R4", `full texts stopped: ${code}`); break; }
        }
      }
      s.step = 1;
      await d.save(s);
    }
    const ids = included(s).map((r) => /** @type {string} */ (r.evidence_id));
    for (let i = (s.step - 1) * EXTRACT_BATCH; i < ids.length; i += EXTRACT_BATCH) {
      halt(d);
      const batch = ids.slice(i, i + EXTRACT_BATCH).map((id) => s.evidence[id]);
      const texts = batch.map((r) => ({ id: /** @type {string} */ (r.evidence_id), text: sourceText(r).slice(0, r.full_text_access ? 4000 : 2000) }));
      const out = await ask(s, d, P.extract(texts, s.config.language), `extract-${s.step}`);
      const rows = Array.isArray(out?.records) ? out.records : [];
      for (const r of batch) {
        const id = /** @type {string} */ (r.evidence_id);
        const x = rows.find((/** @type {any} */ y) => y?.id === id) || {};
        const source = sourceText(r);
        // a finding stands with its source's words: word for word, or (its spacing aside) marked for a person to confirm
        /** @type {import("./evidence.js").Finding[]} */
        const findings = (Array.isArray(x.findings) ? x.findings : []).slice(0, 3).flatMap((/** @type {any} */ f) => {
          const finding = { text: String(f?.text || "").trim().slice(0, 400), quote: String(f?.quote || "").trim().slice(0, 300), location: r.full_text_access ? "full text" : "abstract" };
          const match = finding.text ? quoteMatch(finding.quote, source) : null;
          return match === "exact" ? [finding] : match === "approximate" ? [{ ...finding, match: /** @type {"approximate"} */ ("approximate") }] : [];
        });
        const asked = Array.isArray(x.findings) ? Math.min(3, x.findings.length) : 0;
        const population = x.population && quoteFound(x.population, source) ? String(x.population).slice(0, 200) : null;
        const n = Number.isInteger(x.sample_size) && x.sample_size > 0 && numbersIn(source).includes(String(x.sample_size)) ? x.sample_size : null;
        const limitations = strings(x.limitations, 2, 300).filter((l) => quoteFound(l, source));
        s.evidence[id] = {
          ...s.evidence[id], key_findings: findings, research_population: population, sample_size: n, limitations,
          study_design: s.evidence[id].study_design || (DESIGNS.has(x.study_design) ? x.study_design : null),
          verification_status: findings.length === 0 ? "failed" : findings.length < asked ? "partial" : "verified",
        };
        if (asked > findings.length) log(s, `${id}: ${asked - findings.length} finding(s) dropped — not in its source's words`);
        const near = findings.filter((f) => f.match === "approximate").length;
        if (near) log(s, `${id}: ${near} finding(s) in its source's words only with their spacing set aside — kept, marked for a person to confirm`);
      }
      s.step += 1;
      await d.save(s);
    }
  },

  async integration(s, d) {
    const list = included(s);
    // the sections a record may bear on: a review of Chinese medicine's, by its shape (the thematic kinds have themes)
    const shape = s.config.type === "traditional" ? SHAPES[/** @type {keyof typeof SHAPES} */ (s.question?.archetype || "translational")] || [] : [];
    const roles = shape.filter((r) => GATED.includes(r)).map((role) => ({ role, purpose: purposeOf(role) }));
    const out = await ask(s, d, P.integrate(s.question, list.map(P.summary).map((x) => ({ ...x, findings: x.findings.slice(0, 2) })), roles), "integrate");
    const known = new Set(list.map((r) => r.evidence_id));
    /** @type {Map<string, string[]>} */
    const tags = new Map((Array.isArray(out?.records) ? out.records : []).map((/** @type {any} */ x) => [String(x?.id || ""),
      strings(x?.roles, 2, 20).filter((r) => roles.some((y) => y.role === r))]));
    s.matrix = list.map((r) => {
      const id = /** @type {string} */ (r.evidence_id);
      const classical = r.source_type === "classical_text";
      return { id, book: (classical ? r.title : r.journal || r.title) || "", dynasty_year: [r.dynasty, r.publication_year].filter((x) => x !== null && x !== undefined && x !== "").join(" "),
        topic_tags: tags.get(id)?.length ? /** @type {string[]} */ (tags.get(id)) : classical && roles.length ? guessRoles(r, roles.map((x) => x.role)) : [],
        is_primary_source: classical ? !(/** @type {any} */ (r).quotes) : !["review", "systematic_review", "meta_analysis"].includes(r.study_design || ""), assigned_sections: [] };
    });
    s.themes = (Array.isArray(out?.themes) ? out.themes : []).map((/** @type {any} */ t) => ({
      name: String(t?.name || "").trim().slice(0, 120), summary: String(t?.summary || "").slice(0, 400),
      evidence: [...new Set(strings(t?.evidence, 40, 12).filter((id) => known.has(id)))],
    })).filter((/** @type {any} */ t) => t.name && t.evidence.length).slice(0, 5);
    s.conflicts = (Array.isArray(out?.conflicts) ? out.conflicts : []).map((/** @type {any} */ c) => ({ a: String(c?.a || ""), b: String(c?.b || ""), about: String(c?.about || "").slice(0, 200) }))
      .filter((/** @type {any} */ c) => known.has(c.a) && known.has(c.b) && c.a !== c.b).slice(0, 6);
    s.timeline = list.map((r) => ({ year: r.publication_year, dynasty: r.dynasty, id: /** @type {string} */ (r.evidence_id) }))
      .sort((a, b) => (a.year ?? -1e9) - (b.year ?? -1e9));
    if (!s.themes.length) {
      // no themes given: one, of all the evidence
      s.themes = [{ name: "Findings", summary: "", evidence: [...known].filter(Boolean).slice(0, 30) }];
      issue(s, "R9", "the evidence was not grouped into themes: one section holds all of it");
    }
  },

  async outline(s, d) {
    const list = included(s);
    const archetype = s.question?.archetype || "translational";
    const shaped = sectionsFor(s.config.type, s.themes, s.config.words, archetype);
    // each section's records: the themes', the matrix's, else by their kind
    const classicalIds = list.filter((r) => r.source_type === "classical_text").map((r) => /** @type {string} */ (r.evidence_id));
    const modernIds = list.filter((r) => r.source_type !== "classical_text").map((r) => /** @type {string} */ (r.evidence_id));
    const labIds = list.filter((r) => ["animal", "in_vitro", "in_silico"].includes(r.study_design || "")).map((r) => /** @type {string} */ (r.evidence_id));
    // a section about modern research holds modern records only, whatever a record's tags say: "Modern Integration" of
    // classical passages alone is no such section (the evidence gate leaves it out, and the methods say so)
    const modernOnly = (/** @type {string} */ role) => ["modern", "mechanisms", "integration"].includes(role);
    const tagged = (/** @type {string} */ role) => (s.matrix || [])
      .filter((m) => m.topic_tags.includes(role) && !(modernOnly(role) && s.evidence[m.id]?.source_type === "classical_text")).map((m) => m.id);
    const anyTags = (s.matrix || []).some((m) => m.topic_tags.length);
    for (const sec of shaped) {
      if (sec.evidence.length || !GATED.includes(sec.role)) continue;
      sec.evidence = anyTags && tagged(sec.role).length ? tagged(sec.role)
        : sec.role === "historical" ? classicalIds : sec.role === "modern" || sec.role === "integration" ? modernIds
          : sec.role === "mechanisms" ? (labIds.length ? labIds : []) : CHRONOLOGICAL.includes(sec.role) ? tagged(sec.role) : [];
    }
    // a record no topical section holds goes to the first that holds its kind (none is left out unread)
    const held = new Set(shaped.filter((x) => GATED.includes(x.role)).flatMap((x) => x.evidence));
    for (const id of list.map((r) => /** @type {string} */ (r.evidence_id))) {
      if (held.has(id)) continue;
      const classical = s.evidence[id].source_type === "classical_text";
      const home = shaped.find((x) => GATED.includes(x.role) && (classical ? CHRONOLOGICAL.includes(x.role) : ["modern", "integration", "theme", "positions", "mechanisms", "emerging"].includes(x.role)))
        || shaped.find((x) => GATED.includes(x.role));
      if (home) { home.evidence.push(id); held.add(id); }
    }
    // a historical section's sources in the order of their dates
    for (const sec of shaped) if (CHRONOLOGICAL.includes(sec.role)) sec.evidence = chronological(sec.evidence, (id) => s.evidence[id]?.publication_year);
    // the evidence gate: no section without evidence, none of a single record alone
    const gated = gate(shaped);
    s.scope = gated.pruned.map((x) => `${x.heading}: ${x.purpose}`);
    for (const m of gated.merged) log(s, `outline: "${m.from}" has a single record — joined to "${m.into}"`);
    for (const x of gated.pruned) log(s, `outline: no evidence for "${x.heading}" — left out, and said in the methods`);
    const base = reweigh(gated.sections, s.config.words);
    const out = await ask(s, d, P.outline(s.config, base, s.themes), "outline");
    const given = new Map((Array.isArray(out?.sections) ? out.sections : []).map((/** @type {any} */ x) => [String(x?.key || ""), x]));
    const titled = new Map([...given].map(([k, x]) => [k, String(x?.heading || "").trim().slice(0, 160)]));
    /** @param {any} x @param {number} words */
    const planOf = (x, words) => ({ focus: String(x?.focus || "").replace(/\s+/g, " ").trim().slice(0, 300), points: strings(x?.points, 4, 160),
      link: String(x?.link || "").replace(/\s+/g, " ").trim().slice(0, 200), subheadings: words >= 450 ? strings(x?.subheadings, 3, 120) : [] });
    const limited = list.filter((r) => r.limitations.length).map((r) => /** @type {string} */ (r.evidence_id));
    const all = list.map((r) => /** @type {string} */ (r.evidence_id));
    s.sections = base.map((sec) => {
      const evidence = sec.evidence.length ? sec.evidence
        : ["challenges", "appraisal"].includes(sec.role) ? (limited.length ? limited : all) : citesEvidence(sec.role) ? all : [];
      return { ...sec, heading: titled.get(sec.key) || sec.heading || sec.role, evidence: evidence.slice(0, SECTION_EVIDENCE), text: "", revised: 0,
        plan: planOf(given.get(sec.key), sec.words || 0), ...(sec.role === "introduction" && s.scope?.length ? { scope: s.scope } : {}) };
    });
    for (const m of s.matrix || []) m.assigned_sections = s.sections.filter((x) => GATED.includes(x.role) && x.evidence.includes(m.id)).map((x) => x.key);
    s.title = String(out?.title || "").trim().slice(0, 300) || s.config.topic;
    s.keywords = strings(out?.keywords, 6, 60);
  },

  async writing(s, d) {
    const fp = figurePlan(s, DATABASES);
    const outline = s.sections.map((x) => ({ heading: x.heading, establishes: x.plan?.focus || x.purpose }));
    for (let i = s.step; i < s.sections.length; i++) {
      halt(d);
      const sec = s.sections[i];
      const callouts = calloutsFor(fp, sec.key, s.config.language);
      if (sec.role === "methods") {
        // the flow's numbers are the page's sentence after the text (textOfSection): the model states none of them
        const named = callouts.filter((c) => !c.startsWith(labelOf("figure", flowNumber(fp), s.config.language)));
        sec.text = cleaned(s, await ask(s, d, P.methods(s.config, methodsFacts(s).prompt, named), `write-${sec.key}`));
      } else {
        const records = sec.evidence.map((/** @type {string} */ id) => s.evidence[id]).filter(Boolean).map(P.summary);
        const conflicts = s.conflicts.filter((c) => sec.evidence.includes(c.a) && sec.evidence.includes(c.b));
        const flow = { outline, said: saidBefore(s, i), before: i ? closing(s.sections[i - 1].text) : "", callouts };
        sec.text = cleaned(s, await ask(s, d, P.write(s.config, s.question, sec, records, conflicts, s.context, flow), `write-${sec.key}`));
      }
      named(s, sec, fp);
      s.step = i + 1;
      await d.save(s);
    }
    s.abstract = String(await ask(s, d, P.abstract(s.config, s.title, s.sections.map((x) => ({ ...x, text: textOfSection(s, x) }))), "abstract")).trim();
  },

  async verification(s, d) {
    // the independent reading, section by section, of the sentences that cite
    const read = async (/** @type {any} */ sec, /** @type {string} */ call) => {
      if (!citesEvidence(sec.role)) return;
      const list = sentences(sec.text).map((sentence, i) => ({ i, sentence })).filter((x) => citedIn(x.sentence).length);
      if (!list.length) { s.critic[sec.key] = []; return; }
      const ids = [...new Set(list.flatMap((x) => citedIn(x.sentence)))].filter((id) => s.evidence[id]);
      const out = await ask(s, d, P.critic(list.slice(0, 40), ids.map((id) => P.summary(s.evidence[id]))), call);
      s.critic[sec.key] = (Array.isArray(out?.verdicts) ? out.verdicts : [])
        .filter((/** @type {any} */ v) => Number.isInteger(v?.i) && ["supported", "partial", "unsupported"].includes(v?.verdict))
        .map((/** @type {any} */ v) => ({ i: v.i, verdict: v.verdict, reason: String(v.reason || "").slice(0, 200),
          ...(typeof v.asserts_efficacy === "boolean" ? { asserts_efficacy: v.asserts_efficacy } : {}) }));
    };
    if (s.step === 0) {
      for (const sec of s.sections) await read(sec, `critic-${sec.key}`);
      s.step = 1;
      await d.save(s);
    }
    let result = verify(view(s));
    // at most two rounds of repair: the sentences the gates flag, and the sections they ask to be repaired, one call a
    // section a round
    while ((result.flags.length || result.repairs.length) && s.rounds < Math.min(2, s.budget.revisions)) {
      s.rounds += 1;
      try { await d.report({ call_id: `revision-${s.rounds}`, revisions: 1 }); } catch (err) {
        if (/** @type {any} */ (err)?.code === "taot_review_budget_exhausted") break;
      }
      s.spent.revisions += 1;
      const by = flagsBySection(result.flags);
      /** @type {Map<string, import("./gates.js").Repair[]>} */
      const tasks = new Map();
      for (const r of result.repairs) tasks.set(r.section, [...(tasks.get(r.section) || []), r]);
      for (const sec of s.sections) {
        halt(d);
        const wrong = by.get(sec.key);
        const todo = tasks.get(sec.key) || [];
        if (!wrong && !todo.length) continue;
        const list = sentences(sec.text);
        const asked = wrong ? [...wrong].map(([index, problems]) => ({ index, sentence: list[index] || "", problems })) : [];
        // the records the section was given, and those its repairs bear on
        const ids = [...new Set([...sec.evidence, ...todo.flatMap((t) => t.ids)])];
        const records = ids.map((id) => s.evidence[id]).filter(Boolean).map(P.summary);
        const revised = cleaned(s, await ask(s, d, P.revise(s.config, sec, sec.text, asked, records, todo.map((t) => t.task)), `revise-${s.rounds}-${sec.key}`));
        // a revision that lost most of the section is no revision: the section stands, and what is wrong is withheld later
        if (wordCount(revised) < wordCount(sec.text) * 0.5) { log(s, `${sec.key}: the revision was set aside — it lost most of the section`); continue; }
        sec.text = revised;
        for (const id of todo.flatMap((t) => t.ids)) if (!sec.evidence.includes(id) && citedIn(sec.text).includes(id)) sec.evidence.push(id);
        sec.revised += 1;
        await read(sec, `critic-${s.rounds}-${sec.key}`);
      }
      await d.save(s);
      result = verify(view(s));
    }
    // one editing pass of the prose: what prose.js finds mended, an edit kept only where nothing it says is lost
    if (!s.polished) {
      await polishAll(s, d, read);
      s.polished = true;
      await d.save(s);
    }
    // one reading of the whole for its coherence: transitions, one name for one thing, a point said in two places
    if (!s.coherent) {
      await coherenceAll(s, d, read);
      s.coherent = true;
      await d.save(s);
    }
    // what still fails is withheld: a sentence the gates cannot let stand leaves the text (listed for the authors), a
    // citation of a record the screening excluded is taken out of a sentence that stands without it
    for (let k = 0; k < 3; k++) {
      const left = verify(view(s)).flags;
      if (!left.length) break;
      withhold(s, left);
    }
    // a record the text cites nowhere is left out of the review: the tables, the references and the text hold the same
    const out = prune(s);
    if (out) log(s, `${out} included record(s) cited nowhere: left out of the review (not synthesized)`);
    // a section the withholding emptied is no section
    const empty = s.sections.filter((x) => x.role !== "methods" && !String(x.text || "").trim());
    for (const x of empty) issue(s, "R9", `"${x.heading}": every sentence of it was withheld — the section is left out`);
    s.sections = s.sections.filter((x) => !empty.includes(x));
    const fp = figurePlan(s, DATABASES);
    for (const sec of s.sections) named(s, sec, fp);
    finish(s);
  },

  async assembly(s) {
    // the release gate: what is not the review's own leaves the text; a manuscript still holding it is not exported
    s.release = releaseOf(s);
    if (!s.release.ok) {
      for (const sec of s.sections) {
        const leaks = leaksIn(sec.key, resolvedForCheck(sec.text, (id) => Boolean(s.evidence[id])));
        if (!leaks.length) continue;
        /** @type {import("./gates.js").Flag[]} */
        const flags = sentences(sec.text).flatMap((sentence, index) => leaksIn(sec.key, resolvedForCheck(sentence, (id) => Boolean(s.evidence[id])))
          .map((l) => ({ gate: "release", section: sec.key, index, sentence, why: `holds ${l.kind}: "${l.excerpt.slice(0, 60)}"` })));
        withhold(s, flags);
      }
      if (leaksIn("abstract", s.abstract).length) {
        s.abstract = sentencesOf(s.abstract).filter((x) => !leaksIn("abstract", x).length).join(/^(?:zh|zh-Hant|ja)$/.test(s.config.language) ? "" : " ");
      }
      if (leaksIn("title", s.title).length) s.title = s.config.topic;
      s.keywords = s.keywords.filter((k) => !leaksIn("keywords", k).length);
      finish(s);
      s.release = releaseOf(s);
    }
    for (const l of s.release.leaks) issue(s, "release", `${l.where}: holds ${l.kind} — "${l.excerpt}"`, "fail");
    s.status = "succeeded";
  },
};

/** The modern searches of the protocol not yet run, one a step.  @param {ReviewState} s @param {Deps} d @param {string} stamp */
async function searchModern(s, d, stamp) {
  const p = s.protocol;
  while (s.step < p.queries.length) {
    halt(d);
    const q = p.queries[s.step];
    const call = `search-${s.step}`;
    try {
      const out = await d.literature({ call_id: call, action: "search", source: q.source, query: q.query, limit: q.limit, from: p.years.from, to: p.years.to });
      const records = Array.isArray(out?.records) ? out.records : [];
      s.found.push(...records);
      if (out?.spent) Object.assign(s.spent, { tool_calls: out.spent.tool_calls, candidates: out.spent.candidates, fulltexts: out.spent.fulltexts });
      s.searches.push({ call_id: call, source: q.source, query: q.query, status: "ok", count: records.length, at: stamp });
    } catch (err) {
      const e = /** @type {any} */ (err);
      s.searches.push({ call_id: call, source: q.source, query: q.query, status: e?.code || "failed", count: 0, at: stamp });
      if (e?.code === "taot_review_budget_exhausted" || e?.code === "taot_review_window_closed" || e?.code === "taot_review_ended") {
        issue(s, "R1", `searching stopped: ${e.code}`);
        s.step = p.queries.length;
        p.relaxed = p.relaxed ?? false;
        break;
      }
      issue(s, "R1", `${q.source} did not answer the search "${q.query.slice(0, 80)}"`);
    }
    s.step += 1;
    await d.save(s);
  }
}

/**
 * Simpler searches, when the protocol's found next to nothing: the concepts' plain names (no fields, no operators) in
 * the two broadest sources, and in Chinese where the concept has a Chinese name — within the candidates left.
 * @param {ReviewState} s
 */
function relaxedQueries(s) {
  const concepts = (s.question?.concepts || []).slice(0, 3);
  const plain = concepts.map((/** @type {any} */ c) => c.term).filter(Boolean).join(" ").slice(0, 200);
  const chinese = concepts.map((/** @type {any} */ c) => c.chinese).filter(Boolean).join(" ").slice(0, 60);
  const left = s.budget.candidates - s.spent.candidates - chaseReserve(s);
  const tried = new Set(s.protocol.queries.map((/** @type {any} */ q) => `${q.source}|${q.query.toLowerCase()}`));
  return [{ source: "europepmc", query: plain }, { source: "openalex", query: plain }, ...(chinese ? [{ source: "openalex", query: chinese }] : [])]
    .filter((q) => q.query.length >= 2 && !tried.has(`${q.source}|${q.query.toLowerCase()}`))
    .slice(0, Math.max(0, Math.floor(left / 25))).map((q) => ({ ...q, limit: 25 }));
}

/**
 * The classics searched as the classics name things (classics.js), in one step after the modern searches: the
 * condition's names in three tiers (its names in the classics, the bridge's anchors — 今病溯古 — and findings two
 * together), each searched without bounds and in each era; the hits reranked by the canon's rank of their works and
 * selected with a quota for each era and a place for each foundational classic; each read whole before it is screened
 * (a short one with its neighbours); a passage quoting an earlier work marked as such, and a few such quotations traced
 * to the passage they quote; the same passage in several witnesses folded into the earliest.  Within the classics'
 * share of the runtime calls; what it did is kept (s.classics) for the flow and the methods.
 * @param {ReviewState} s @param {Deps} d @param {string} stamp
 */
async function searchClassical(s, d, stamp) {
  const p = s.protocol;
  if (!looksIn(s.config.scope).classical || s.classics?.done) return;
  halt(d);
  const share = looksIn(s.config.scope).modern ? CLASSICS.both : CLASSICS.alone;
  let left = Math.min(share.most, s.budget.tool_calls - s.spent.tool_calls - s.spent.local_tools - share.reserve);
  /** @type {ClassicsLog} */
  const c = { done: true, names: [], via: "model", found: 0, kept: 0, ranked: 0, read: 0, near: [], quotations: 0, traced: 0, calls: 0, eras: {} };
  if (left < 3) {
    s.classics = c;
    issue(s, "R1", "the tool budget is spent: the classics were not searched");
    return;
  }
  /** @type {(name: string, args: any) => Promise<any>} */
  const call = async (name, args) => {
    halt(d);
    if (left <= 0) throw new Error("the classics' share of the runtime calls is spent");
    left -= 1;
    c.calls += 1;
    s.spent.local_tools += 1;
    return d.tool(name, args);
  };
  // the names: the protocol's and the understanding's, the bridge's anchors where it knows the condition
  const concepts = Array.isArray(s.question?.concepts) ? s.question.concepts : [];
  const lead = concepts[0];
  const terms = await expandTerms({
    disease: lead ? lead.chinese || lead.term : null,
    modernTerms: concepts.flatMap((/** @type {any} */ x) => [x.term, x.chinese]).filter(Boolean),
    classicalTerms: [...p.classical_queries, ...concepts.flatMap((/** @type {any} */ x) => x.classical || [])],
  }, call);
  halt(d);
  c.via = terms.via;
  if (terms.error) log(s, `classics: the bridge (今病溯古) gave no names (${terms.error}); the protocol's stand alone`);
  // the searches, by era, within the share less what reading the selection takes: as many names as can each be searched
  // without bounds and in every era (the canon's ranking asked once first)
  const searching = Math.max(2, left - Math.min(CLASSICS.reading, Math.ceil(left * 0.4)));
  c.names = namesToSearch(terms, concepts, Math.max(1, Math.min(CLASSICAL_NAMES, Math.floor((searching - 1) / (ERAS.length + 1)))));
  if (!c.names.length) {
    s.classics = c;
    issue(s, "R1", "no classical name to search the classics for");
    return;
  }
  const res = await searchClassics({ terms: c.names, quotaPerEra: CLASSICAL_QUOTA, k: 8, call, maxCalls: searching });
  halt(d);
  /** @type {Map<string, { n: number, ok: number, failed: number, error: string }>} */
  const byName = new Map();
  for (const x of res.searches) {
    const e = byName.get(x.term) || { n: 0, ok: 0, failed: 0, error: "" };
    e.n += x.n;
    if (x.ok) e.ok += 1;
    else { e.failed += 1; e.error ||= String(x.error || ""); }
    byName.set(x.term, e);
  }
  let j = 0;
  for (const [term, e] of byName) {
    // one line a name: its searches' records as they came (one passage found in two eras' searches is two)
    s.searches.push({ call_id: `classics-${j++}`, source: "corpus", query: term, status: e.ok ? "ok" : "failed", count: e.n, at: stamp });
    if (!e.ok) issue(s, "R1", `the classics could not be searched for "${term}"${e.error ? ` (${e.error.slice(0, 80)})` : ""}`);
    else if (e.failed) log(s, `classics: "${term}" — ${e.failed} of ${e.ok + e.failed} searches failed`);
  }
  if (!res.complete) issue(s, "R1", `the classics' share of the runtime calls ran out: ${c.names.length * (ERAS.length + 1) - res.searches.length} of their searches not run`);
  c.eras = res.counts;
  c.found = Object.values(res.counts).reduce((a, x) => a + x.found, 0);
  c.kept = res.hits.length;
  c.ranked = Math.max(0, c.found - c.kept);
  // each read whole before it is screened
  const read = await hydrate(res.hits, call, { maxCalls: Math.max(0, left) });
  halt(d);
  c.read = read.read;
  // a passage not read whole is never screened on its search card (a fragment, "…則肺脹肺"): it is set aside, so counted
  if (read.missing) issue(s, "R1", `${read.missing} classical passage(s) could not be read whole: set aside unscreened`);
  /** @type {any[]} */
  const hits = read.hits;
  // a passage quoting an earlier work is a secondary quotation; a few are traced to the passage they quote
  const titles = [...new Set(hits.map((h) => String(h.title || "")).filter(Boolean))];
  for (const h of hits) {
    const q = quotationOf(h.text, titles.filter((t) => t !== h.title));
    if (q.quotes) { h.quotes = q.quotes; c.quotations += 1; }
  }
  const held = new Set(hits.map((h) => titleKey(h.title)));
  let tried = 0;
  for (const h of hits.filter((x) => x.quotes && !held.has(titleKey(x.quotes)))) {
    if (tried >= TRACES || left < 4) break;
    tried += 1;
    const primary = await tracePrimary(h, call, { maxCalls: 4, knownTitles: titles });
    halt(d);
    if (!primary || hits.some((x) => x.passage_id === primary.passage_id)) continue;
    hits.push({ ...primary, found: [{ term: primary.span, era: null }], found_via: [`quoted in ${h.title}`], matched: [] });
    held.add(titleKey(primary.title));
    c.traced += 1;
    s.searches.push({ call_id: `classics-trace-${c.traced}`, source: "corpus", query: `${primary.quotes}: ${String(primary.span).slice(0, 40)}`, status: "ok", count: 1, at: stamp });
  }
  // the same passage in several witnesses: the earliest kept, the rest counted as duplicates
  const nd = nearDuplicates(hits, 0.8, res.prior);
  c.near = nd.dropped.map((x) => ({ kept: `passage:${x.kept}`, dropped: `passage:${x.id}`,
    why: x.measure === "overlap" ? `the same passage, divided otherwise in another witness of the work (held at ${x.similarity})` : `the same passage (similarity ${x.similarity})` }));
  for (const h of nd.kept) {
    const r = recordOf(h, stamp, h.found?.[0]?.term || c.names[0]);
    if (!r) continue;
    const text = String(r.full_text || r.abstract || "");
    s.found.push({
      ...r, classical: true,
      // the passage as the screening and the tables read it: around the name it was found under, never mid-phrase at random
      abstract: Array.from(text).length > SCREEN_PASSAGE ? around(text, [...(h.matched || []), ...c.names], SCREEN_PASSAGE) : text,
      // its edition, for the bibliography, where the passage was read ("" where its book names none); one whole in its
      // excerpt was not read, and is read for it at the extraction
      ...(h.edition ? { edition: String(h.edition) } : "prev" in h ? { edition: "" } : {}),
      ...(h.quotes ? { quotes: String(h.quotes) } : {}),
      ...(h.full === true ? {} : { unread: true }),
    });
  }
  s.classics = c;
  const eras = ERAS.map((e) => `${eraLabel(e.key, "en")} ${res.counts[e.key]?.kept ?? 0}`).join(", ");
  log(s, `classics: ${c.names.length} name(s) (${c.via}) searched in ${ERAS.length} eras — ${c.found} passage(s) found, ${c.kept} selected (${eras}), ${c.read} read whole, `
    + `${c.near.length} the same passage in another witness, ${c.quotations} secondary quotation(s), ${c.traced} traced; ${c.calls} runtime call(s)`);
  await d.save(s);
}

/**
 * The names the classics are searched for, at most `n`: each concept's first classical name the tiers hold (so that each
 * concept is searched for), then two core names for each of the bridge's anchors, and a pair of findings where room is left.
 * @param {import("./classics.js").Terms} terms @param {any[]} concepts @param {number} n @returns {string[]}
 */
function namesToSearch(terms, concepts, n) {
  const all = queriesOf(terms, { pairs: 1 });
  /** @type {string[]} */
  const out = [];
  const add = (/** @type {string | undefined} */ t) => { if (t && !out.includes(t) && out.length < n) out.push(t); };
  for (const x of concepts) add((Array.isArray(x?.classical) ? x.classical : []).find((/** @type {string} */ t) => all.includes(t)));
  const core = [...terms.core], anchors = [...terms.anchors], pairs = all.filter((t) => !core.includes(t) && !anchors.includes(t));
  while (out.length < n && (core.length || anchors.length || pairs.length)) {
    add(core.shift());
    add(core.shift());
    add(anchors.shift());
    if (!core.length && !anchors.length) add(pairs.shift());
  }
  return out;
}

/** A passage cut to `most` characters around the first of the names it holds (in either script), marked "…" where cut.
 * @param {string} text @param {string[]} names @param {number} most */
function around(text, names, most) {
  const chars = Array.from(text);
  if (chars.length <= most) return text;
  const plain = Array.from(toSimplified(text)).join("");
  let at = -1;
  for (const t of names) {
    const i = t ? plain.indexOf(toSimplified(t)) : -1;
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  const centre = at < 0 ? 0 : Array.from(plain.slice(0, at)).length;
  const start = Math.max(0, Math.min(chars.length - most, centre - Math.floor(most / 3)));
  return `${start > 0 ? "…" : ""}${chars.slice(start, start + most).join("")}${start + most < chars.length ? "…" : ""}`;
}

/** The figures and tables a section introduces, as its text should name them: "Figure 1 (the flow …)".
 * @param {{ figures: any[], tables: any[] }} fp @param {string} key @param {string} lang */
function calloutsFor(fp, key, lang) {
  return [...fp.figures, ...fp.tables].filter((x) => x.after === key).map((x) => `${labelOf(x.kind, x.n, lang)} (${String(x.caption).replace(/[.。]$/, "")})`);
}

/** A figure or a table its section's text does not name is named by a sentence of its own, at the section's end.
 * @param {ReviewState} s @param {any} sec @param {{ figures: any[], tables: any[] }} fp */
function named(s, sec, fp) {
  const lang = s.config.language;
  const wide = /^(?:zh|zh-Hant|ja)$/.test(lang);
  for (const x of [...fp.figures, ...fp.tables]) {
    if (x.after !== sec.key || !String(sec.text || "").trim() || names(textOfSection(s, sec), x.kind, x.n, lang)) continue;
    sec.text = `${String(sec.text).trimEnd()}${wide ? "" : " "}${sentenceFor(x, lang)}`;
    log(s, `${sec.key}: ${labelOf(x.kind, x.n, lang)} named by a sentence of its own`);
  }
}

/** The flow figure's number (1 when there is none yet).  @param {{ figures: any[] }} fp */
const flowNumber = (fp) => fp.figures.find((f) => f.id === "flow")?.n || 1;

/**
 * A section's text as the manuscript has it: the methods followed by the flow's numbers, a sentence the page writes
 * from the search log (figures.js, prismaSentence) — never the model, so that the methods, the flow diagram and the
 * tables state one set of numbers.  @param {ReviewState} s @param {{ role: string, text: string }} x
 */
export function textOfSection(s, x) {
  if (x.role !== "methods" || !s.searches.length || !s.order.length) return x.text;
  const fp = figurePlan(s, DATABASES);
  const sentence = prismaSentence(flowOf(s, DATABASES), s.config.language, labelOf("figure", flowNumber(fp), s.config.language));
  return `${String(x.text || "").trimEnd()}\n\n${sentence}`.trim();
}

/** A model's section as the review keeps it: trimmed, its citation anchors in the review's one form (release.js).
 * @param {ReviewState} s @param {unknown} text */
const cleaned = (s, text) => anchors(String(text ?? "").trim(), (id) => Boolean(s.evidence[id]));

/** The record ids of a sentence that the review included.  @param {ReviewState} s @param {string} sentence */
const keepIncluded = (s, sentence) => sentence.replace(/\[((?:ev_\d{6}(?:\s*[;,]\s*)?)+)\]/g, (_m, inner) => {
  const ids = inner.split(/\s*[;,]\s*/).filter((/** @type {string} */ id) => EV_ID.test(id) && s.evidence[id] && s.screening[id]?.decision === "include");
  return ids.length ? `[${ids.join("; ")}]` : "";
}).replace(/\s+([.,;:!?。，；：！？])/g, "$1");

/**
 * The sentences the gates still flag taken out of the text and listed (s.withheld) — never marked in it.  A sentence
 * whose only fault is citing a record the screening excluded keeps its other citations, and stands if it has one.  The
 * independent reading's verdicts follow their sentences to their new places; a subheading left with nothing under it
 * goes too.  @param {ReviewState} s @param {import("./gates.js").Flag[]} flags @returns {number} the sentences withheld
 */
export function withhold(s, flags) {
  const by = flagsBySection(flags);
  const wide = /^(?:zh|zh-Hant|ja)$/.test(s.config.language);
  s.withheld ||= [];
  let n = 0;
  for (const sec of s.sections) {
    const wrong = by.get(sec.key);
    if (!wrong) continue;
    let index = 0;
    let next = 0;
    /** @type {Map<number, number>} */
    const moved = new Map();
    const out = blocks(sec.text).map((b) => {
      if (b.kind !== "paragraph") return b;
      const list = sentencesOf(b.text).flatMap((sentence) => {
        const i = index++;
        const problems = wrong.get(i);
        if (!problems) { moved.set(i, next++); return [sentence]; }
        if (problems.every((p) => p.startsWith("R2:") && p.includes("which the screening excluded"))) {
          const clean = keepIncluded(s, sentence);
          if (citedIn(clean).length) { moved.set(i, next++); return [clean]; }
        }
        s.withheld?.push({ section: sec.key, heading: sec.heading, sentence, why: problems });
        issue(s, problems[0]?.split(":")[0] || "R9", `withheld from "${sec.heading}": "${sentence.replace(ANCHOR, "").trim().slice(0, 160)}" — ${problems.join("; ")}`, "warn", "withheld");
        n++;
        return [];
      });
      return { kind: "paragraph", text: list.join(wide ? "" : " ") };
    }).filter((b) => b.text.trim());
    // a subheading with nothing under it, before the next one or at the end
    const kept = out.filter((b, k) => b.kind !== "heading" || out.slice(k + 1).find((x) => x.kind === "paragraph" || x.kind === "heading")?.kind === "paragraph");
    sec.text = textOfBlocks(kept);
    s.critic[sec.key] = (s.critic[sec.key] || []).filter((x) => moved.has(x.i)).map((x) => ({ ...x, i: /** @type {number} */ (moved.get(x.i)) }));
  }
  if (n) log(s, `${n} sentence(s) withheld from the text: the verification could not let them stand`);
  return n;
}

/** The included records the text cites nowhere, left out of the review: what the tables list, the references hold
 * and the text cites are one set (R_table_sync).  @param {ReviewState} s @returns {number} */
export function prune(s) {
  const cited = new Set(s.sections.flatMap((x) => citedIn(x.text)));
  let n = 0;
  for (const id of s.order) {
    if (s.screening[id]?.decision !== "include" || cited.has(id)) continue;
    s.screening[id] = { decision: "exclude", reason: "not synthesized: cited in no section of the review", by: "coverage" };
    n++;
  }
  if (n) s.conflicts = s.conflicts.filter((c) => s.screening[c.a]?.decision === "include" && s.screening[c.b]?.decision === "include");
  return n;
}

/** The gates read once more, and what they leave listed anew.  @param {ReviewState} s */
function finish(s) {
  const final = verify(view(s));
  s.gates = final.gates;
  s.flags = final.flags;
  s.issues = s.issues.filter((i) => i.from !== "gates");
  for (const f of final.flags) issue(s, f.gate, `${s.sections.find((x) => x.key === f.section)?.heading || f.section}: "${f.sentence.slice(0, 160)}" — ${f.why}`, "fail", "gates");
  for (const [g, r] of Object.entries(final.gates)) {
    if (g === "R10" || r.status === "pass") continue;
    for (const p of r.problems.slice(0, 10)) issue(s, g, p, r.status === "fail" ? "fail" : "warn", "gates");
  }
}

/**
 * The release gate over the review as its reader will read it: the title, the abstract, the keywords, each section
 * (its anchors of the review's records standing for their numbers), the tables' cells and the references.
 * @param {ReviewState} s @returns {{ ok: boolean, leaks: import("./release.js").Leak[] }}
 */
export function releaseOf(s) {
  const known = (/** @type {string} */ id) => Boolean(s.evidence[id]);
  const cited = [...new Set(s.sections.flatMap((x) => citedIn(x.text)))].filter(known);
  const fp = figurePlan(s, DATABASES);
  const parts = [{ where: "title", text: s.title }, { where: "abstract", text: s.abstract }, { where: "keywords", text: s.keywords.join("; ") },
    ...s.sections.map((x) => ({ where: x.key, text: resolvedForCheck(textOfSection(s, x), known) })),
    ...fp.tables.map((t) => ({ where: t.id, text: t.rows.map((r) => r.slice(1).join(" | ")).join("\n") })),
    ...cited.map((id) => ({ where: `reference ${id}`, text: reference(s.evidence[id], s.config.style) }))];
  const leaks = parts.flatMap((p) => leaksIn(p.where, p.text));
  return { ok: leaks.length === 0, leaks: leaks.slice(0, 40) };
}

/**
 * A review written before sentences were withheld (they were marked, [unverified] and its like): each marked sentence
 * taken out and listed, as a review now does — the same text otherwise.  @param {ReviewState} s @returns {number} the sentences withheld
 */
export function upgrade(s) {
  s.withheld ||= [];
  if (!("release" in s)) s.release = null;
  const marks = Object.values(UNVERIFIED);
  /** @type {import("./gates.js").Flag[]} */
  const flags = [];
  for (const sec of s.sections || []) sentences(sec.text).forEach((sentence, index) => {
    if (marks.some((m) => sentence.includes(m))) flags.push({ gate: "R9", section: sec.key, index, sentence, why: "marked unverified in an earlier version" });
  });
  if (!flags.length) return 0;
  const n = withhold(s, flags);
  if (s.status === "succeeded") {
    s.issues = s.issues.filter(lasting);
    finish(s);
    s.release = releaseOf(s);
  }
  return n;
}

/** The last paragraph of a section, for the next to carry on from.  @param {string} text */
const closing = (text) => {
  const paras = blocks(text).filter((b) => b.kind === "paragraph");
  return paras.length ? paras[paras.length - 1].text.replace(/\[(?:ev_\d{6}(?:\s*[;,]\s*)?)+\]/g, "").slice(-700) : "";
};

/** What the sections before a section said already: each paragraph's opening sentence (the methods aside), the latest last.
 * @param {ReviewState} s @param {number} i */
function saidBefore(s, i) {
  return s.sections.slice(0, i).filter((x) => x.role !== "methods").flatMap((x) => blocks(x.text).filter((b) => b.kind === "paragraph")
    .map((b) => (sentencesOf(b.text)[0] || "").replace(/\[(?:ev_\d{6}(?:\s*[;,]\s*)?)+\]/g, "").trim().slice(0, 200))).filter(Boolean).slice(-18);
}

/** The sections as prose.js reads them.  @param {ReviewState} s */
const proseOf = (s) => s.sections.map((x) => ({ key: x.key, heading: x.heading, role: x.role, list: sentences(x.text),
  paragraphs: blocks(x.text).filter((b) => b.kind === "paragraph").map((b) => sentencesOf(b.text)) }));

/** Whether the budget holds a call of about `input` tokens in and `output` out (and the margin ask() keeps).
 * @param {ReviewState} s @param {number} input @param {number} output */
const room = (s, input, output) => s.spent.input_tokens + input <= s.budget.input_tokens && s.budget.output_tokens - s.spent.output_tokens >= output + 150;

/**
 * Whether an edit keeps what a section says: its citations (each id as often), its numbers (no more, no fewer), the
 * figures and tables it names, its subheadings, and most of its length.
 * @param {string} a the section before @param {string} b after @param {string} lang @param {{ kind: "figure" | "table", n: number }[]} items
 */
export function keeps(a, b, lang, items) {
  if (!b.trim()) return false;
  const cited = (/** @type {string} */ t) => citedIn(t).sort().join(",");
  if (cited(a) !== cited(b)) return false;
  const set = (/** @type {string} */ x) => [...new Set(numbersIn(x))].sort().join(",");
  if (set(a) !== set(b)) return false;
  if (items.some((x) => names(a, x.kind, x.n, lang) && !names(b, x.kind, x.n, lang))) return false;
  const heads = (/** @type {string} */ t) => blocks(t).filter((x) => x.kind === "heading").map((x) => x.text).join("|");
  if (heads(a) !== heads(b)) return false;
  const wa = wordCount(a), wb = wordCount(b);
  return wb >= wa * 0.7 && wb <= wa * 1.15;
}

/**
 * The editing pass: each section prose.js finds wanting (the methods, written from the log, aside) asked to be mended,
 * within the budget; an edit kept only if it keeps the section's substance (keeps), its independent reading finds no
 * more wrong in it, and the editor's problems in it are fewer — else the section stands as it was.
 * @param {ReviewState} s @param {Deps} d @param {(sec: any, call: string) => Promise<void>} read
 */
async function polishAll(s, d, read) {
  const lang = s.config.language;
  const fp = figurePlan(s, DATABASES);
  const items = [...fp.figures, ...fp.tables];
  const found = proseFindings(proseOf(s), lang);
  for (let i = 0; i < s.sections.length; i++) {
    halt(d);
    const sec = s.sections[i];
    const mine = found.filter((f) => f.section === sec.key);
    if (!mine.length || sec.role === "methods" || sec.polished) continue;
    const flow = { before: i ? closing(s.sections[i - 1].text) : "", next: s.sections[i + 1]?.heading || "",
      callouts: items.filter((x) => names(sec.text, x.kind, x.n, lang)).map((x) => labelOf(x.kind, x.n, lang)) };
    const ask1 = P.polish(s.config, sec, sec.text, mine.slice(0, 12), flow);
    // the edit and its reading again, both within what is left
    const need = Math.ceil((ask1.system.length + ask1.user.length) / 3) * 2 + 2500;
    if (!room(s, need, ask1.maxTokens + 600)) { issue(s, "R9", `the editing pass stopped at "${sec.heading}": too little of the token budget is left`); break; }
    const before = { text: sec.text, critic: s.critic[sec.key] };
    const was = verify(view(s)).flags.filter((f) => f.section === sec.key).length;
    const edited = String(await ask(s, d, ask1, `polish-${sec.key}`)).trim();
    if (!keeps(before.text, edited, lang, items)) {
      log(s, `${sec.key}: the edit was set aside — it changed what the section says`);
      continue;
    }
    sec.text = edited;
    await read(sec, `critic-polish-${sec.key}`);
    const now = verify(view(s)).flags.filter((f) => f.section === sec.key).length;
    const left = proseFindings(proseOf(s), lang).filter((f) => f.section === sec.key).length;
    if (now > was || left >= mine.length) {
      sec.text = before.text;
      s.critic[sec.key] = before.critic;
      log(s, `${sec.key}: the edit was set aside — ${now > was ? "the verification found more wrong in it" : "it mended nothing"}`);
    } else {
      sec.polished = true;
      log(s, `${sec.key}: edited for its prose (${mine.length - left} of ${mine.length} problems mended)`);
    }
    await d.save(s);
  }
}

/**
 * The reading of the whole for its coherence (prompts.js, coherence): its edits applied where each keeps what its
 * sentence says — a revision its citations and numbers, a cut no record the review cites nowhere else — and each
 * section edited read again by the independent reading, its edits set aside if the verification finds more wrong.
 * @param {ReviewState} s @param {Deps} d @param {(sec: any, call: string) => Promise<void>} read
 */
async function coherenceAll(s, d, read) {
  const body = s.sections.filter((x) => x.role !== "methods" && String(x.text || "").trim());
  if (body.length < 2) return;
  const a = P.coherence(s.config, s.title, body.map((x) => ({ key: x.key, heading: x.heading, text: x.text })));
  const need = Math.ceil((a.system.length + a.user.length) / 3) + 6000;
  if (!room(s, need, a.maxTokens + 1500)) { issue(s, "R9", "the reading of the whole for its coherence was not done: too little of the token budget is left"); return; }
  const out = await ask(s, d, a, "coherence");
  const edits = Array.isArray(out?.edits) ? out.edits.slice(0, 12) : [];
  const flagged = verify(view(s)).flags;
  const was = new Map(s.sections.map((x) => [x.key, flagged.filter((f) => f.section === x.key).length]));
  /** @type {Map<string, { text: string, critic: any }>} */
  const before = new Map();
  for (const e of edits) {
    const sec = s.sections.find((x) => x.key === String(e?.section || ""));
    const find = String(e?.find || "").trim();
    const replace = cleaned(s, e?.replace);
    if (!sec || sec.role === "methods" || find.length < 8 || sec.text.split(find).length !== 2) continue;
    if (replace) {
      if ([...citedIn(find)].sort().join() !== [...citedIn(replace)].sort().join()) continue;
      if ([...new Set(numbersIn(find))].sort().join() !== [...new Set(numbersIn(replace))].sort().join()) continue;
    } else {
      const elsewhere = new Set(s.sections.flatMap((x) => citedIn(x === sec ? x.text.replace(find, "") : x.text)));
      if (citedIn(find).some((id) => !elsewhere.has(id))) continue;
    }
    if (!before.has(sec.key)) before.set(sec.key, { text: sec.text, critic: s.critic[sec.key] });
    sec.text = textOfBlocks(blocks(sec.text.replace(find, () => replace)));  // as written: a "$" in it is no pattern
    log(s, `${sec.key}: ${replace ? "revised" : "cut"} for coherence — ${String(e?.why || "").slice(0, 120)}`);
  }
  for (const [key, old] of before) {
    const sec = s.sections.find((x) => x.key === key);
    await read(sec, `critic-coherence-${key}`);
    const now = verify(view(s)).flags.filter((f) => f.section === key).length;
    if (now > (was.get(key) || 0)) {
      sec.text = old.text;
      s.critic[key] = old.critic;
      log(s, `${key}: the coherence edits were set aside — the verification found more wrong in them`);
    }
  }
}

/** A classical passage's sections, guessed from its words when the integration gave none: a formula or a treatment
 * (汤, 散, 主之 …) the therapeutics; a name and what it is (名曰, 谓之, 之为病 …) the nosology; a cause (因, 所致, 邪 …)
 * the pathogenesis; else the first historical section.  @param {Evidence} r @param {string[]} roles */
function guessRoles(r, roles) {
  const t = String(r.abstract || "");
  /** @type {string[]} */
  const out = [];
  if (roles.includes("therapeutics") && /(?:汤|湯|散|丸|饮|飲|膏|丹|主之|治之|治以|方)/.test(t)) out.push("therapeutics");
  if (roles.includes("nosology") && /(?:名曰|名为|名為|谓之|謂之|之为病|之為病|病名|者，名)/.test(t)) out.push("nosology");
  if (roles.includes("pathogenesis") && /(?:因|所致|所生|邪|虚|虛|病机|病機|由于|由於)/.test(t)) out.push("pathogenesis");
  if (!out.length) { const first = roles.find((x) => CHRONOLOGICAL.includes(x)) || roles[0]; if (first) out.push(first); }
  return out.slice(0, 2);
}

/** What the citation searching may bring back, set aside from the databases' searches.  @param {ReviewState} s */
const chaseReserve = (s) => (looksIn(s.config.scope).modern ? Math.min(CHASE_MOST * 2, Math.floor(s.budget.candidates * 0.2)) : 0);

/** The screening's rules, before any model reads a record: what cannot be screened or may not be included.
 * @param {ReviewState} s @param {string[]} ids */
function rules(s, ids) {
  const p = s.protocol;
  for (const id of ids) {
    if (s.screening[id]) continue;
    const r = s.evidence[id];
    // a classical passage holding a modern term (水针, 抗生素 …) before the term came into use: no ancient source as it stands
    const modern = r.source_type === "classical_text" ? anachronisms(String(r.full_text || r.abstract || ""), { year: r.publication_year ?? null }) : [];
    const why = modern.length ? `anachronism: holds ${modern.slice(0, 3).join(", ")} — a modern term in a text presented as pre-modern, set apart for a human to read`
      : r.source_type === "classical_text" && /** @type {any} */ (r).unread ? "not read whole: the passage could not be retrieved before screening"
      : r.retraction_status === "retracted" ? "retracted publication"
      : r.source_type === "retraction_notice" ? "a retraction notice, not a study"
        : !r.title ? "no title"
          : r.source_type !== "classical_text" && p.years.from && r.publication_year && r.publication_year < p.years.from ? "published before the years searched"
            : r.source_type !== "classical_text" && p.years.to && r.publication_year && r.publication_year > p.years.to ? "published after the years searched"
              : r.source_type !== "classical_text" && !r.abstract ? "no abstract to screen or extract from"
                : null;
    if (why) s.screening[id] = { decision: "exclude", reason: why, by: "rule" };
  }
}

/** The model's reading of the titles and abstracts not yet decided, a batch at a step.  @param {ReviewState} s @param {Deps} d */
async function screenOpen(s, d) {
  const open = s.order.filter((id) => !s.screening[id]);
  for (let i = 0; i < open.length; i += SCREEN_BATCH) {
    halt(d);
    const batch = open.slice(i, i + SCREEN_BATCH).map((id) => s.evidence[id]);
    const out = await ask(s, d, P.screen(s.protocol, batch), `screen-${s.step}`);
    const decisions = Array.isArray(out?.decisions) ? out.decisions : [];
    for (const r of batch) {
      const x = decisions.find((/** @type {any} */ y) => y?.id === r.evidence_id);
      const reason = String(x?.reason || "").trim().slice(0, 200);
      s.screening[/** @type {string} */ (r.evidence_id)] = x && typeof x.include === "boolean"
        ? { decision: x.include ? "include" : "exclude", reason: reason || (x.include ? "meets the inclusion criteria" : "does not meet the inclusion criteria"),
          by: !x.include && x.category === "off_topic" ? "relevance" : "model" }
        : { decision: "exclude", reason: "not screened (no decision was given)", by: "rule" };
    }
    s.step += 1;
    await d.save(s);
  }
}

/**
 * Citation searching (snowballing), through OpenAlex: the references of the records included so far (backward) and the
 * works that cite them (forward, kept to the topic's terms).  What it finds is made one with what was found before —
 * a record already held keeps its number and its decision — and the new records are numbered after the last.
 * @param {ReviewState} s @param {Deps} d
 */
async function chase(s, d) {
  const seeds = included(s).filter((r) => r.source_type !== "classical_text" && r.source_type !== "trial_registration")
    // a DOI OpenAlex's filter would read as its own syntax (| ,) is no seed: the gateway refuses a chase that holds one
    .map((r) => r.identifiers.openalex || r.identifiers.doi).filter((x) => typeof x === "string" && x && !/[|,]/.test(x)).slice(0, CHASE_SEEDS);
  const limit = Math.min(CHASE_MOST, Math.floor((s.budget.candidates - s.spent.candidates) / 2));
  if (!looksIn(s.config.scope).modern || !seeds.length || limit < 5) {
    s.chase = { done: true, seeds: seeds.length, found: 0, added: 0 };
    if (seeds.length && limit < 5) issue(s, "R1", "no candidates were left for citation searching");
    return;
  }
  const topic = (s.question?.concepts || []).slice(0, 2).map((/** @type {any} */ c) => c.term).filter(Boolean).join(" ");
  const stamp = new Date(d.now()).toISOString();
  /** @type {any[]} */
  const found = [];
  for (const direction of ["backward", "forward"]) {
    halt(d);
    if (s.spent.tool_calls + s.spent.local_tools >= s.budget.tool_calls) { issue(s, "R1", "the tool budget is spent: citation searching stopped"); break; }
    const call = `cite-${direction}`;
    const what = direction === "backward" ? `references of ${seeds.length} included records` : `works citing ${seeds.length} included records${topic ? ` (${topic})` : ""}`;
    try {
      const out = await d.literature({ call_id: call, action: "citations", direction, ids: seeds, limit, from: s.protocol.years.from, to: s.protocol.years.to,
        ...(direction === "forward" && topic.length >= 2 ? { query: topic } : {}) });
      const records = Array.isArray(out?.records) ? out.records : [];
      if (out?.spent) Object.assign(s.spent, { tool_calls: out.spent.tool_calls, candidates: out.spent.candidates, fulltexts: out.spent.fulltexts });
      found.push(...records);
      s.searches.push({ call_id: call, source: "openalex", query: what, status: "ok", count: records.length, at: stamp, kind: "citations" });
    } catch (err) {
      const code = /** @type {any} */ (err)?.code || "failed";
      s.searches.push({ call_id: call, source: "openalex", query: what, status: code, count: 0, at: stamp, kind: "citations" });
      issue(s, "R1", `citation searching (${direction}) did not answer (${code})`);
      if (["taot_review_budget_exhausted", "taot_review_window_closed", "taot_review_ended"].includes(code)) break;
    }
  }
  const before = s.order.map((id) => s.evidence[id]);
  const { unique, duplicates } = dedupe([...before, ...found.map(fromGateway)]);
  // a record held before stands where it stood, with its number (a merge may lead with the newer, verified copy)
  unique.forEach((r, i) => { if (i < before.length) Object.assign(r, { evidence_id: before[i].evidence_id, ref: before[i].ref || r.ref }); });
  const last = s.order.reduce((m, id) => Math.max(m, Number(id.slice(3)) || 0), 0);
  number(unique.slice(before.length), last);
  s.evidence = Object.fromEntries(unique.map((r) => [/** @type {string} */ (r.evidence_id), r]));
  s.order = unique.map((r) => /** @type {string} */ (r.evidence_id));
  s.duplicates.push(...duplicates);
  for (const dup of duplicates) if (dup.dropped) said(s, dup, "duplicate (citation searching)");
  rules(s, s.order.slice(before.length));
  s.chase = { done: true, seeds: seeds.length, found: found.length, added: unique.length - before.length };
  log(s, `citation searching: ${found.length} records found from ${seeds.length} included, ${unique.length - before.length} new`);
}

/** Stopped (the page closed, the person stopped it): taken up later where it is.  @param {Deps} d */
function halt(d) {
  if (d.signal?.aborted) throw new DOMException("stopped", "AbortError");
}

/** @template T @param {T[]} list @param {number} n @returns {T[][]} */
function chunks(list, n) {
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

/** What a record's checks read it in: its full text when it was read, else its abstract.  @param {Evidence & { full_text?: string }} r */
export const sourceText = (r) => {
  const a = r.abstract || "", f = r.full_text || "";
  // a classical passage's excerpt is cut from its whole text: the whole alone
  if (r.source_type === "classical_text" && f && a && f.includes(a.replace(/^…|…$/g, ""))) return f;
  return [a, f].filter(Boolean).join("\n\n");
};

/**
 * The search log as the methods state it: the prompt's facts (what was searched, where, how and when — no counts of
 * records: the page states those, one sentence after the model's text, from the flow), and every number the methods
 * may state, for the gate (R6).  @param {ReviewState} s
 */
export function methodsFacts(s) {
  const modern = s.searches.filter((x) => x.source !== "corpus" && x.kind !== "citations");
  const citing = s.searches.filter((x) => x.kind === "citations");
  const classical = s.searches.filter((x) => x.source === "corpus");
  const flow = flowOf(s, DATABASES);
  const fulltexts = Object.values(s.evidence).filter((r) => r.full_text_access && r.source_type !== "classical_text").length;
  const prompt = {
    databases: [...new Set(modern.map((x) => DATABASES[/** @type {keyof typeof DATABASES} */ (x.source)] || x.source))],
    searches: modern.map((x) => ({ database: DATABASES[/** @type {keyof typeof DATABASES} */ (x.source)] || x.source, query: x.query, status: x.status })),
    classical_corpus_searches: classical.map((x) => ({ term: x.query })), searched_on: (modern[0]?.at || classical[0]?.at || "").slice(0, 10),
    citation_searching: citing.map((x) => ({ direction: x.call_id === "cite-backward" ? "backward: the references of the included records" : "forward: the works citing them",
      status: x.status })),
    full_texts: fulltexts ? "the open full texts of included studies were read where available" : "titles and abstracts",
    years: s.protocol?.years || {}, inclusion: s.protocol?.inclusion || [], exclusion: s.protocol?.exclusion || [],
    ...(s.scope?.length ? { scope_boundary: s.scope } : {}),
    ...(s.classics?.names?.length ? { classical_corpus_method: classicalMethod(s.classics) } : {}),
  };
  const records_found = flow.databases.reduce((a, x) => a + x.n, 0);
  /** @type {Record<string, number>} */
  const facts = { records_found, classical_passages_found: flow.classical, after_deduplication: flow.screened, identified: flow.identified,
    duplicates: flow.duplicates, screened: flow.screened, excluded_at_screening: flow.excluded, included: flow.included, full_texts_read: fulltexts,
    databases: prompt.databases.length, searches: modern.length, records_from_citation_searching: flow.citations };
  // the classical search's own numbers, which the methods may state (its names, eras and quota; what it kept and ranked out)
  if (s.classics?.names?.length) Object.assign(facts, { classical_names: s.classics.names.length, eras: ERAS.length, quota_per_era: CLASSICAL_QUOTA,
    passages_selected: s.classics.kept, ranked_out: flow.ranked || 0 });
  citing.forEach((x, i) => { facts[`citations_${i}`] = x.count; });
  modern.forEach((x, i) => { facts[`search_${i}`] = x.count; });
  if (prompt.years.from) facts.from = prompt.years.from;
  if (prompt.years.to) facts.to = prompt.years.to;
  return { prompt, facts };
}

/** How the classics were searched, as the methods' facts give it to the model (in English; it writes the methods in the
 * review's language).  @param {ClassicsLog} c */
const classicalMethod = (c) => `each name searched once without date bounds and once within each of ${ERAS.length} eras (${ERAS.map((e) => eraLabel(e.key, "en")).join("; ")}); `
  + `the passages found ranked by their match and by the canon's ranking of their works (要籍), and at least ${CLASSICAL_QUOTA} kept for each era with passages, `
  + `with the earliest witness of each foundational classic found; each passage kept read whole (a short one with the passages around it) before it was screened; `
  + `the same passage in several books kept once, in its earliest witness; a passage quoting an earlier work marked as a secondary quotation; `
  + `the names from ${c.via === "bridge.reverse" ? "the protocol and the corpus's modern-to-classical bridge (今病溯古)" : "the protocol"}`;

/** A review its author edited: the gates run again (no model asked: the independent reading of an edited section is
 * set aside, its words read against its sources instead), the gates' issues listed anew — the searches' kept.
 * @param {ReviewState} s @param {string[]} [edited] the keys of the sections edited */
export function reverify(s, edited = []) {
  for (const key of edited) delete s.critic[key];
  s.issues = s.issues.filter(lasting);
  finish(s);
  s.release = releaseOf(s);
  return s;
}

/** The review as the gates read it.  @param {ReviewState} s @returns {import("./gates.js").ReviewView} */
export function view(s) {
  return {
    config: s.config, question: s.question, protocol: s.protocol, searches: s.searches,
    evidence: new Map(Object.entries(s.evidence)), screening: new Map(Object.entries(s.screening)), conflicts: s.conflicts,
    sections: s.sections.map((x) => ({ key: x.key, role: x.role, heading: x.heading, text: textOfSection(s, x), evidence: x.evidence || [] })), abstract: s.abstract,
    critic: new Map(Object.entries(s.critic)), methods: { facts: methodsFacts(s).facts }, budgetWords: s.budget.words,
    figures: (({ figures, tables }) => [...figures, ...tables].map((x) => ({ kind: x.kind, n: x.n })))(s.sections.some((x) => x.text) ? figurePlan(s, DATABASES) : { figures: [], tables: [] }),
    flow: s.order.length ? flowOf(s, DATABASES) : undefined,
  };
}

/** The review's words now.  @param {ReviewState} s */
export const wordsOf = (s) => s.sections.reduce((a, x) => a + wordCount(x.text), 0) + wordCount(s.abstract);

/**
 * Run a review from where it is to its end (or a stop): each stage, each step saved.  Returns the state; its status
 * says how it ended — succeeded, failed (`error`: the stage, the code, why), or paused (stopped: the page closed or
 * the person stopped it; `run` again takes it up).
 * @param {ReviewState} s @param {Deps} d @returns {Promise<ReviewState>}
 */
export async function run(s, d) {
  if (s.status !== "running" && s.status !== "paused") return s;
  s.status = "running";
  try {
    while (s.stage < STAGES.length) {
      if (d.signal?.aborted) throw new DOMException("stopped", "AbortError");
      const stage = STAGES[s.stage];
      s.updated = d.now();
      d.progress?.(s);
      await RUN[stage](s, d);
      log(s, "done");
      s.stage += 1;
      s.step = 0;
      s.updated = d.now();
      await d.save(s);
      d.progress?.(s);
    }
    s.status = "succeeded";
  } catch (err) {
    const e = /** @type {any} */ (err);
    if (e?.name === "AbortError") s.status = "paused";
    else {
      s.status = "failed";
      s.error = { stage: STAGES[s.stage] || "assembly", code: e instanceof Stop ? e.code : String(e?.code || "error"), message: String(e?.message || e).slice(0, 300) };
      log(s, `failed: ${s.error.message}`);
    }
  }
  s.updated = d.now();
  await d.save(s);
  d.progress?.(s);
  return s;
}
