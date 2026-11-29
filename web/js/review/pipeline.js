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
//   9 verification  an independent reading of every cited sentence, the gates R2–R9, at most two rounds of revision of
//                   what they flag; one editing pass of the prose (prose.js), an edit kept only where the section keeps
//                   its substance and every gate holds; what is still wrong is marked in the text and listed
//  10 assembly      the manuscript, its references, its supplementary records
//
// Everything a stage asks of a model is bounded by the review's budget (the server's: tao_platform::review), checked
// before it is asked and reported after.  A search or a full text the budget or the window refuses ends that stage's
// searching, listed; a model call the budget refuses stops the review where it is (failed: "budget"), with all it has
// kept and shown as incomplete — never written on past its bounds.

import { BUDGET, looksIn, STAGES } from "./config.js";
import { dedupe, EV_ID, fromGateway, fromPassage, merge, number, numbersIn, quoteFound } from "./evidence.js";
import { flagsBySection, sentences, sentencesOf, verify, wordCount } from "./gates.js";
import { blocks, citesEvidence, sectionsFor, textOfBlocks } from "./outline.js";
import { labelOf, names, plan as figurePlan, sentenceFor } from "./figures.js";
import { proseFindings } from "./prose.js";
import * as P from "./prompts.js";
import { citedIn } from "./styles.js";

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
 * @property {boolean} [polished]  the editing pass done
 * @property {any[]} found    the records the searches returned, before they are made one
 * @property {Record<string, Evidence & { full_text?: string }>} evidence
 * @property {string[]} order
 * @property {{ kept: string, dropped: string | null, why: string }[]} duplicates
 * @property {Record<string, { decision: string, reason: string, by: string }>} screening
 * @property {any[]} themes
 * @property {{ a: string, b: string, about: string }[]} conflicts
 * @property {{ year: number | null, dynasty: string | null, id: string }[]} timeline
 * @property {string} title
 * @property {string[]} keywords
 * @property {any[]} sections
 * @property {string} abstract
 * @property {Record<string, { i: number, verdict: string, reason: string }[]>} critic
 * @property {Record<string, any>} gates
 * @property {any[]} flags
 * @property {any[]} issues
 * @property {number} rounds  revision rounds done
 * @property {{ input_tokens: number, output_tokens: number, tool_calls: number, candidates: number, fulltexts: number, local_tools: number, model_calls: number, revisions: number }} spent
 * @property {{ at: number, stage: string, note: string }[]} log
 */

/**
 * @typedef {object} Deps  what a review is run with (app.js gives them)
 * @property {(ask: P.Ask, meta: { stage: string, call: string }) => Promise<{ text: string, usage: { input: number, output: number } }>} model
 * @property {(body: any) => Promise<any>} literature  the site's gateway for this review; throws an error with `status` and `code`
 * @property {(name: string, args: any) => Promise<any>} tool   the runtime's tools (classics.search, classics.get_passage)
 * @property {(spent: { call_id: string, input_tokens?: number, output_tokens?: number, revisions?: number }) => Promise<any>} report
 * @property {(state: ReviewState) => Promise<void>} save
 * @property {() => number} now
 * @property {(state: ReviewState) => void} [progress]
 * @property {AbortSignal} [signal]
 */

const SCREEN_BATCH = 25;
const EXTRACT_BATCH = 4;
const SECTION_EVIDENCE = 12;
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
const DESIGNS = new Set(["randomized_controlled_trial", "clinical_trial", "observational", "systematic_review", "meta_analysis", "review", "case_report", "animal",
  "in_vitro", "in_silico", "classical_text", "other"]);
/** The databases by the names they publish under. */
export const DATABASES = Object.freeze({ pubmed: "PubMed", europepmc: "Europe PMC", crossref: "Crossref", openalex: "OpenAlex", semanticscholar: "Semantic Scholar",
  clinicaltrials: "ClinicalTrials.gov" });
export const UNVERIFIED = Object.freeze({ en: "[unverified]", zh: "［待核实］", "zh-Hant": "［待核實］", ja: "［未検証］", ko: "[미검증]", fr: "[non vérifié]",
  de: "[nicht verifiziert]", es: "[no verificado]", ru: "[не проверено]" });

/** A review's state as it begins.  @param {string} id @param {ReviewConfig} config @param {Partial<typeof BUDGET>} budget
 * @param {string} context @param {number} now @returns {ReviewState} */
export function newState(id, config, budget, context, now) {
  return {
    v: 1, id, config, budget: { ...BUDGET, ...budget }, created: now, updated: now, status: "running", stage: 0, step: 0, error: null,
    context: String(context || "").slice(0, 1200), question: null, protocol: null, searches: [], found: [], evidence: {}, order: [], duplicates: [],
    screening: {}, themes: [], conflicts: [], timeline: [], title: "", keywords: [], sections: [], abstract: "", critic: {}, gates: {}, flags: [],
    issues: [], rounds: 0, chase: null,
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

/** @param {ReviewState} s @param {string} gate @param {string} message @param {"warn" | "fail"} [severity] */
const issue = (s, gate, message, severity = "warn") => { if (s.issues.length < 200) s.issues.push({ gate, severity, message }); };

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

/** @param {any} v @param {number} most */
const strings = (v, most, len = 200) => (Array.isArray(v) ? v : []).map((x) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, len)).filter(Boolean).slice(0, most);

// ------------------------------------------------------------------ the stages
/** @type {Record<string, (s: ReviewState, d: Deps) => Promise<void>>} */
const RUN = {
  async understand(s, d) {
    const q = await ask(s, d, P.understand(s.config, s.context), "understand");
    const concepts = (Array.isArray(q?.concepts) ? q.concepts : []).map((/** @type {any} */ c) => ({
      term: String(c?.term || "").trim().slice(0, 80), synonyms: strings(c?.synonyms, 6, 80), chinese: String(c?.chinese || "").trim().slice(0, 20) || null,
    })).filter((/** @type {any} */ c) => c.term).slice(0, 6);
    const objective = String(q?.objective || "").trim().slice(0, 600);
    if (!objective || !concepts.length) throw new Stop("R0", "the research question could not be understood: no objective or no key concepts");
    const yr = (/** @type {any} */ y) => (Number.isInteger(y) && y >= 1800 && y <= 2100 ? y : null);
    s.question = { objective, scope: String(q.scope || "").slice(0, 400), population: q.population ? String(q.population).slice(0, 200) : null,
      methodology: String(q.methodology || "").slice(0, 300), contribution: String(q.contribution || "").slice(0, 300), concepts,
      classical_terms: strings(q.classical_terms, MOST_CLASSICAL, 12), years: { from: yr(q.years?.from), to: yr(q.years?.to) } };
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
    const yr = (/** @type {any} */ y) => (Number.isInteger(y) && y >= 1800 && y <= 2100 ? y : null);
    s.protocol = {
      databases: [...new Set([...databases, ...queries.map((/** @type {any} */ x) => x.source)])],
      queries,
      classical_queries: where.classical ? [...new Set([...strings(p?.classical_queries, MOST_CLASSICAL, 12), ...(s.question.classical_terms || [])])].slice(0, MOST_CLASSICAL) : [],
      inclusion: strings(p?.inclusion, 8), exclusion: strings(p?.exclusion, 8),
      years: { from: yr(p?.years?.from) ?? s.question.years.from, to: yr(p?.years?.to) ?? s.question.years.to },
      study_types: strings(p?.study_types, 8, 60), languages: strings(p?.languages, 6, 12),
    };
    if (!s.protocol.inclusion.length || !s.protocol.exclusion.length) throw new Stop("R1", "the protocol has no inclusion or no exclusion criteria");
    if (!s.protocol.queries.length && !s.protocol.classical_queries.length) throw new Stop("R1", "the protocol has no searches");
  },

  async discovery(s, d) {
    const p = s.protocol;
    const stamp = new Date(d.now()).toISOString();
    // the modern literature, one search a step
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
          break;
        }
        issue(s, "R1", `${q.source} did not answer the search "${q.query.slice(0, 80)}"`);
      }
      s.step += 1;
      await d.save(s);
    }
    // the classics, through the runtime
    const total = (/** @type {ReviewState} */ x) => x.spent.tool_calls + x.spent.local_tools;
    for (let j = s.step - p.queries.length; j < p.classical_queries.length; j++) {
      halt(d);
      if (total(s) >= s.budget.tool_calls) { issue(s, "R1", "the tool budget is spent: classical searches stopped"); break; }
      const term = p.classical_queries[j];
      s.spent.local_tools += 1;
      try {
        const out = await d.tool("classics.search", { query: term, k: 10 });
        const hits = Array.isArray(out?.hits) ? out.hits : Array.isArray(out?.result?.hits) ? out.result.hits : [];
        const records = hits.map((/** @type {any} */ h) => fromPassage(h, stamp, term)).filter(Boolean);
        s.found.push(...records.map((/** @type {any} */ r) => ({ ...r, classical: true })));
        s.searches.push({ call_id: `classics-${j}`, source: "corpus", query: term, status: "ok", count: records.length, at: stamp });
      } catch {
        s.searches.push({ call_id: `classics-${j}`, source: "corpus", query: term, status: "failed", count: 0, at: stamp });
        issue(s, "R1", `the classics could not be searched for "${term}"`);
      }
      s.step = p.queries.length + j + 1;
      await d.save(s);
    }
    // made one, and numbered
    const records = s.found.map((r) => (r.classical ? (({ classical, ...rest }) => rest)(r) : fromGateway(r)));
    const { unique, duplicates } = dedupe(records);
    number(unique);
    s.evidence = Object.fromEntries(unique.map((r) => [/** @type {string} */ (r.evidence_id), r]));
    s.order = unique.map((r) => /** @type {string} */ (r.evidence_id));
    s.duplicates = duplicates;
    s.found = [];
    if (!s.order.length) throw new Stop("R2", "the searches found no literature");
  },

  async screening(s, d) {
    if (s.step === 0) {
      rules(s, s.order);
      for (const dup of s.duplicates) if (dup.dropped) log(s, `duplicate: ${dup.dropped} → ${dup.kept} (${dup.why})`);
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
            s.spent.local_tools += 1;
            const out = await d.tool("classics.get_passage", { passage_id: r.identifiers.passage_id });
            const text = String(out?.text || out?.passage?.text || out?.result?.text || "");
            if (text) s.evidence[id] = { ...s.evidence[id], full_text: text.slice(0, 12_000), full_text_access: true };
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
        const findings = (Array.isArray(x.findings) ? x.findings : []).slice(0, 3)
          .map((/** @type {any} */ f) => ({ text: String(f?.text || "").trim().slice(0, 400), quote: String(f?.quote || "").trim().slice(0, 300), location: r.full_text_access ? "full text" : "abstract" }))
          .filter((/** @type {any} */ f) => f.text && quoteFound(f.quote, source));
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
      }
      s.step += 1;
      await d.save(s);
    }
  },

  async integration(s, d) {
    const list = included(s);
    const out = await ask(s, d, P.integrate(s.question, list.map(P.summary).map((x) => ({ ...x, findings: x.findings.slice(0, 2) }))), "integrate");
    const known = new Set(list.map((r) => r.evidence_id));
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
    const base = sectionsFor(s.config.type, s.themes, s.config.words);
    const out = await ask(s, d, P.outline(s.config, base, s.themes), "outline");
    const given = new Map((Array.isArray(out?.sections) ? out.sections : []).map((/** @type {any} */ x) => [String(x?.key || ""), x]));
    const titled = new Map([...given].map(([k, x]) => [k, String(x?.heading || "").trim().slice(0, 160)]));
    /** @param {any} x @param {number} words */
    const planOf = (x, words) => ({ focus: String(x?.focus || "").replace(/\s+/g, " ").trim().slice(0, 300), points: strings(x?.points, 4, 160),
      link: String(x?.link || "").replace(/\s+/g, " ").trim().slice(0, 200), subheadings: words >= 450 ? strings(x?.subheadings, 3, 120) : [] });
    const classical = list.filter((r) => r.source_type === "classical_text").map((r) => /** @type {string} */ (r.evidence_id));
    const modern = list.filter((r) => r.source_type !== "classical_text").map((r) => /** @type {string} */ (r.evidence_id));
    const lab = list.filter((r) => ["animal", "in_vitro", "in_silico"].includes(r.study_design || "")).map((r) => /** @type {string} */ (r.evidence_id));
    const limited = list.filter((r) => r.limitations.length).map((r) => /** @type {string} */ (r.evidence_id));
    const all = list.map((r) => /** @type {string} */ (r.evidence_id));
    s.sections = base.map((sec) => {
      const evidence = sec.evidence.length ? sec.evidence
        : sec.role === "historical" ? classical : sec.role === "modern" ? modern : sec.role === "mechanisms" ? (lab.length ? lab : modern)
          : ["challenges", "appraisal"].includes(sec.role) ? (limited.length ? limited : all) : citesEvidence(sec.role) ? all : [];
      return { ...sec, heading: titled.get(sec.key) || sec.heading || sec.role, evidence: evidence.slice(0, SECTION_EVIDENCE), text: "", revised: 0,
        plan: planOf(given.get(sec.key), sec.words || 0) };
    });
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
        sec.text = String(await ask(s, d, P.methods(s.config, methodsFacts(s).prompt, callouts), `write-${sec.key}`)).trim();
      } else {
        const records = sec.evidence.map((/** @type {string} */ id) => s.evidence[id]).filter(Boolean).map(P.summary);
        const conflicts = s.conflicts.filter((c) => sec.evidence.includes(c.a) && sec.evidence.includes(c.b));
        const flow = { outline, said: saidBefore(s, i), before: i ? closing(s.sections[i - 1].text) : "", callouts };
        sec.text = String(await ask(s, d, P.write(s.config, s.question, sec, records, conflicts, s.context, flow), `write-${sec.key}`)).trim();
      }
      named(s, sec, fp);
      s.step = i + 1;
      await d.save(s);
    }
    s.abstract = String(await ask(s, d, P.abstract(s.config, s.title, s.sections), "abstract")).trim();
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
        .map((/** @type {any} */ v) => ({ i: v.i, verdict: v.verdict, reason: String(v.reason || "").slice(0, 200) }));
    };
    if (s.step === 0) {
      for (const sec of s.sections) await read(sec, `critic-${sec.key}`);
      s.step = 1;
      await d.save(s);
    }
    let result = verify(view(s));
    // at most two rounds of revision of what the gates flag
    while (result.flags.length && s.rounds < Math.min(2, s.budget.revisions)) {
      s.rounds += 1;
      try { await d.report({ call_id: `revision-${s.rounds}`, revisions: 1 }); } catch (err) {
        if (/** @type {any} */ (err)?.code === "taot_review_budget_exhausted") break;
      }
      s.spent.revisions += 1;
      const by = flagsBySection(result.flags);
      for (const sec of s.sections) {
        const wrong = by.get(sec.key);
        if (!wrong) continue;
        const list = sentences(sec.text);
        const asked = [...wrong].map(([index, problems]) => ({ index, sentence: list[index] || "", problems }));
        const records = sec.evidence.map((/** @type {string} */ id) => s.evidence[id]).filter(Boolean).map(P.summary);
        sec.text = String(await ask(s, d, P.revise(s.config, sec, sec.text, asked, records), `revise-${s.rounds}-${sec.key}`)).trim();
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
      result = verify(view(s));
    }
    // what is still wrong: a made-up citation taken out, every flagged sentence marked, all of it listed — paragraph by
    // paragraph, the subheadings where they stand
    const mark = UNVERIFIED[/** @type {keyof typeof UNVERIFIED} */ (s.config.language)] || UNVERIFIED.en;
    const by = flagsBySection(result.flags);
    for (const sec of s.sections) {
      const wrong = by.get(sec.key);
      if (!wrong) continue;
      let index = 0;
      const wide = /^(?:zh|zh-Hant|ja)$/.test(s.config.language);
      sec.text = textOfBlocks(blocks(sec.text).map((b) => {
        if (b.kind !== "paragraph") return b;
        const list = sentencesOf(b.text).map((sentence) => {
          const i = index++;
          if (!wrong.has(i)) return sentence;
          const clean = sentence.replace(/\[((?:ev_\d{6}(?:\s*[;,]\s*)?)+)\]/g, (m, inner) => {
            const ids = inner.split(/\s*[;,]\s*/).filter((/** @type {string} */ id) => EV_ID.test(id) && s.evidence[id] && s.screening[id]?.decision === "include");
            return ids.length ? `[${ids.join("; ")}]` : "";
          });
          return clean.includes(mark) ? clean : marked(clean, mark);
        });
        return { kind: "paragraph", text: list.join(wide ? "" : " ") };
      }));
    }
    const fp = figurePlan(s, DATABASES);
    for (const sec of s.sections) named(s, sec, fp);
    for (const f of result.flags) issue(s, f.gate, `${s.sections.find((x) => x.key === f.section)?.heading || f.section}: "${f.sentence.slice(0, 160)}" — ${f.why}`, "fail");
    const final = verify(view(s));
    s.gates = final.gates;
    s.flags = final.flags;
    for (const [g, r] of Object.entries(final.gates)) if (r.status === "warn") for (const p of r.problems.slice(0, 10)) issue(s, g, p);
  },

  async assembly(s) {
    s.status = "succeeded";
  },
};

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
    if (x.after !== sec.key || !String(sec.text || "").trim() || names(sec.text, x.kind, x.n, lang)) continue;
    sec.text = `${String(sec.text).trimEnd()}${wide ? "" : " "}${sentenceFor(x, lang)}`;
    log(s, `${sec.key}: ${labelOf(x.kind, x.n, lang)} named by a sentence of its own`);
  }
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

/** What the citation searching may bring back, set aside from the databases' searches.  @param {ReviewState} s */
const chaseReserve = (s) => (looksIn(s.config.scope).modern ? Math.min(CHASE_MOST * 2, Math.floor(s.budget.candidates * 0.2)) : 0);

/** The screening's rules, before any model reads a record: what cannot be screened or may not be included.
 * @param {ReviewState} s @param {string[]} ids */
function rules(s, ids) {
  const p = s.protocol;
  for (const id of ids) {
    if (s.screening[id]) continue;
    const r = s.evidence[id];
    const why = r.retraction_status === "retracted" ? "retracted publication"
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
        ? { decision: x.include ? "include" : "exclude", reason: reason || (x.include ? "meets the inclusion criteria" : "does not meet the inclusion criteria"), by: "model" }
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
  for (const dup of duplicates) if (dup.dropped) log(s, `duplicate (citation searching): ${dup.dropped} → ${dup.kept} (${dup.why})`);
  rules(s, s.order.slice(before.length));
  s.chase = { done: true, seeds: seeds.length, found: found.length, added: unique.length - before.length };
  log(s, `citation searching: ${found.length} records found from ${seeds.length} included, ${unique.length - before.length} new`);
}

/** A sentence marked as unverified, the mark inside it: before its last stop (and after its citations).
 * @param {string} sentence @param {string} mark */
export function marked(sentence, mark) {
  const m = /^([\s\S]*?)([.!?。！？]+)(\s*\[(?:ev_\d{6}(?:\s*[;,]\s*)?)+\])?\s*$/.exec(sentence);
  return m ? `${m[1].trimEnd()}${m[3] ? ` ${m[3].trim()}` : ""} ${mark}${m[2]}` : `${sentence} ${mark}`;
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
export const sourceText = (r) => [r.abstract || "", r.full_text || ""].filter(Boolean).join("\n\n");

/** The search log as the methods state it: the prompt's facts, and their numbers for the gate (R6).  @param {ReviewState} s */
export function methodsFacts(s) {
  const modern = s.searches.filter((x) => x.source !== "corpus" && x.kind !== "citations");
  const citing = s.searches.filter((x) => x.kind === "citations");
  const classical = s.searches.filter((x) => x.source === "corpus");
  const excluded = Object.values(s.screening).filter((x) => x.decision === "exclude").length;
  const fulltexts = Object.values(s.evidence).filter((r) => r.full_text_access && r.source_type !== "classical_text").length;
  const prompt = {
    databases: [...new Set(modern.map((x) => DATABASES[/** @type {keyof typeof DATABASES} */ (x.source)] || x.source))],
    searches: modern.map((x) => ({ database: DATABASES[/** @type {keyof typeof DATABASES} */ (x.source)] || x.source, query: x.query, records: x.count, status: x.status })),
    classical_corpus_searches: classical.map((x) => ({ term: x.query, passages: x.count })), searched_on: (modern[0]?.at || classical[0]?.at || "").slice(0, 10),
    records_found: modern.reduce((a, x) => a + x.count, 0), classical_passages_found: classical.reduce((a, x) => a + x.count, 0),
    citation_searching: citing.map((x) => ({ direction: x.call_id === "cite-backward" ? "backward: the references of the included records" : "forward: the works citing them",
      records: x.count, status: x.status })),
    records_from_citation_searching: citing.reduce((a, x) => a + x.count, 0),
    after_deduplication: s.order.length, excluded_at_screening: excluded, included: included(s).length, full_texts_read: fulltexts,
    years: s.protocol?.years || {}, inclusion: s.protocol?.inclusion || [], exclusion: s.protocol?.exclusion || [],
  };
  /** @type {Record<string, number>} */
  const facts = { records_found: prompt.records_found, classical_passages_found: prompt.classical_passages_found, after_deduplication: prompt.after_deduplication,
    excluded_at_screening: excluded, included: prompt.included, full_texts_read: fulltexts, databases: prompt.databases.length,
    records_from_citation_searching: prompt.records_from_citation_searching };
  citing.forEach((x, i) => { facts[`citations_${i}`] = x.count; });
  modern.forEach((x, i) => { facts[`search_${i}`] = x.count; });
  if (prompt.years.from) facts.from = prompt.years.from;
  if (prompt.years.to) facts.to = prompt.years.to;
  return { prompt, facts };
}

/** A review its author edited: the gates run again (no model asked: the independent reading of an edited section is
 * set aside, its words read against its sources instead), the gates' issues listed anew — the searches' kept.
 * @param {ReviewState} s @param {string[]} [edited] the keys of the sections edited */
export function reverify(s, edited = []) {
  for (const key of edited) delete s.critic[key];
  const result = verify(view(s));
  s.gates = result.gates;
  s.flags = result.flags;
  s.issues = s.issues.filter((i) => i.gate === "R1" || i.gate === "R4");
  for (const f of result.flags) issue(s, f.gate, `${s.sections.find((x) => x.key === f.section)?.heading || f.section}: "${f.sentence.slice(0, 160)}" — ${f.why}`, "fail");
  for (const [g, r] of Object.entries(result.gates)) if (r.status === "warn") for (const p of r.problems.slice(0, 10)) issue(s, g, p);
  return s;
}

/** The review as the gates read it.  @param {ReviewState} s @returns {import("./gates.js").ReviewView} */
export function view(s) {
  return {
    config: s.config, question: s.question, protocol: s.protocol, searches: s.searches,
    evidence: new Map(Object.entries(s.evidence)), screening: new Map(Object.entries(s.screening)), conflicts: s.conflicts,
    sections: s.sections.map((x) => ({ key: x.key, role: x.role, heading: x.heading, text: x.text })), abstract: s.abstract,
    critic: new Map(Object.entries(s.critic)), methods: { facts: methodsFacts(s).facts }, budgetWords: s.budget.words,
    figures: (({ figures, tables }) => [...figures, ...tables].map((x) => ({ kind: x.kind, n: x.n })))(s.sections.some((x) => x.text) ? figurePlan(s, DATABASES) : { figures: [], tables: [] }),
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
