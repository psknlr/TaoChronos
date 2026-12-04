// TaotReviewBench — 500 deterministic cases of 小道 · 科研综述 (docs/taot.md, ADR 0043), in the proposal's proportions:
// literature retrieval 70, screening and deduplication 60, evidence extraction 70, citation authenticity 80,
// claim–evidence consistency 70, scientific synthesis 50, academic writing 30, quota and security enforcement 50,
// workflow recovery 20.  Each case runs the code itself — the gateway's readers (cloud/site/src/literature.js), the
// site's routes through its handler (site.js), the engine (web/js/review) against the scripted world (./world.mjs) —
// and says what must follow.  It also measures what the proposal's acceptance names (bench.test.mjs holds the targets).
//
// What it is not: a held-out evaluation.  Its cases were written beside the engine, its model is scripted, and its
// literature is fixed; whether a real model writes a good review from real literature needs real runs and human
// reviewers.  Read its scores as the regression tests they are.  The allowance's own semantics (one a UTC day, the
// count apart from the executions') are proven by rust/platform/core/src/review.rs; the quota cases here prove what
// the site does with its answers.  Run: node tests/review/bench.mjs [--json]

import { checkAsk, crossrefRecords, designOf, europepmcRecords, fulltextSections, openalexRecords, plain, pubmedAbstracts, pubmedRecords, uninvert } from "../../cloud/site/src/literature.js";
import { handle } from "../../cloud/site/src/site.js";
import { checkConfig } from "../../web/js/review/config.js";
import { dedupe, fromGateway, numbersIn, quoteFound } from "../../web/js/review/evidence.js";
import { bibtex, docx, evidenceRows, manuscriptOf, markdown, referencesOf, ris, xlsx } from "../../web/js/review/exports.js";
import { claimsEfficacy, sentences, verify, wordCount } from "../../web/js/review/gates.js";
import { sectionsFor, TEMPLATES } from "../../web/js/review/outline.js";
import { flowOf } from "../../web/js/review/figures.js";
import { DATABASES, methodsFacts, newState, run, textOfSection, view } from "../../web/js/review/pipeline.js";
import { citedIn, reference, renderCitations } from "../../web/js/review/styles.js";
import { allowTool } from "../../web/js/taot/tasks.js";
import { CONFIG, deps, EUROPEPMC, PUBMED } from "./world.mjs";

const T0 = Date.UTC(2026, 10, 29, 22, 0, 0);
const DAY = 86_400_000;
/** @type {{ category: string, name: string, pass: boolean, note?: string }[]} */
const cases = [];
const M = { cited: 0, authentic: 0, refs: 0, refsExact: 0, citedSentences: 0, aligned: 0, findings: 0, verbatim: 0, sizes: 0, sizesRight: 0, factual: 0, leaks: 0,
  fabricated: 0, quotaChecks: 0, quotaKept: 0, bypassAttempts: 0, bypassed: 0, resumes: 0, duplicateSpend: 0, accessAttempts: 0, unauthorized: 0, recoverable: 0,
  recovered: 0, manuscripts: 0 };
const add = (category, name, pass, note = "") => cases.push({ category, name, pass: Boolean(pass), note });

/** What a finished review shows: its cited ids authentic, its references its records, its sentences aligned — a sentence the
 * gates still flag is withheld from the text (pipeline.js), so one standing in it is a leak. */
function measure(s) {
  M.manuscripts++;
  const included = new Set(s.order.filter((id) => s.screening[id]?.decision === "include"));
  const text = s.sections.map((x) => x.text).join("\n");
  for (const id of citedIn(text)) { M.cited++; if (s.evidence[id] && included.has(id)) M.authentic++; else M.fabricated++; }
  const m = manuscriptOf(s, "scripted");
  for (const r of m.references) {
    M.refs++;
    const e = s.evidence[r.id];
    const exact = (!e.title || r.text.includes(e.title)) && (!e.publication_year || r.text.includes(String(e.publication_year)) || e.source_type === "classical_text");
    if (exact) M.refsExact++;
  }
  const flagged = new Set(s.flags.map((f) => `${f.section}|${f.index}`));
  for (const sec of s.sections) sentences(sec.text).forEach((sentence, i) => {
    const ids = citedIn(sentence);
    const factual = ids.length > 0 || numbersIn(sentence.replace(/\[[^\]]*\]/g, "")).length > 0;
    if (sec.role !== "methods" && factual) { M.factual++; if (flagged.has(`${sec.key}|${i}`)) M.leaks++; }
    if (ids.length) { M.citedSentences++; if (!flagged.has(`${sec.key}|${i}`)) M.aligned++; }
  });
  for (const id of included) for (const f of s.evidence[id].key_findings) {
    M.findings++;
    if (quoteFound(f.quote, [s.evidence[id].abstract, s.evidence[id].full_text].join("\n"))) M.verbatim++;
  }
}

async function review(config = CONFIG, opts = {}, budget = {}) {
  const w = deps(opts);
  const s = newState(`rv_bench${String(cases.length).padStart(8, "0")}`, config, budget, "", T0);
  await run(s, w.d);
  return { s, w };
}

// ------------------------------------------------------------------ 1. literature retrieval (70)
{
  const C = "retrieval";
  const prov = { source: "pubmed", retrieved_at: "2026-11-29T22:00:00Z" };
  const summary = (uid, over = {}) => ({ result: { uids: [uid], [uid]: { uid, pubdate: "2021 Mar", title: "A title.", fulljournalname: "J X", authors: [{ name: "Smith JA" }],
    pubtype: ["Journal Article"], articleids: [{ idtype: "doi", value: "10.1000/ABC" }], ...over } } });
  // PubMed: 24
  const pm = [
    ["authors read as family and initials", summary("1"), (r) => r.authors[0].family === "Smith" && r.authors[0].given === "JA"],
    ["a group is no author", summary("2", { authors: [{ name: "X Group", authtype: "CollectiveName" }] }), (r) => r.authors.length === 0],
    ["the year from its date", summary("3", { pubdate: "2019 Dec 2" }), (r) => r.publication_year === 2019],
    ["no date: no year", summary("4", { pubdate: "" }), (r) => r.publication_year === null],
    ["a DOI made lower-case", summary("5"), (r) => r.identifiers.doi === "10.1000/abc"],
    ["a PMCID kept", summary("6", { articleids: [{ idtype: "pmc", value: "PMC123" }] }), (r) => r.identifiers.pmcid === "PMC123"],
    ["a retracted publication said so", summary("7", { pubtype: ["Journal Article", "Retracted Publication"] }), (r) => r.retraction_status === "retracted"],
    ["an expression of concern said so", summary("8", { pubtype: ["Expression of Concern"] }), (r) => r.retraction_status === "concern"],
    ["a retraction notice is no study", summary("9", { pubtype: ["Retraction of Publication"] }), (r) => r.source_type === "retraction_notice"],
    ["an RCT's design from its types", summary("10", { pubtype: ["Randomized Controlled Trial"] }), (r) => r.study_design === "randomized_controlled_trial"],
    ["a meta-analysis's design", summary("11", { pubtype: ["Meta-Analysis"] }), (r) => r.study_design === "meta_analysis"],
    ["no telling type: no design", summary("12", { pubtype: ["Journal Article"] }), (r) => r.study_design === null],
    ["PubMed's metadata is verified", summary("13"), (r) => r.metadata_verified === true],
    ["its link to PubMed", summary("14"), (r) => r.source_locations[0].url === "https://pubmed.ncbi.nlm.nih.gov/14/"],
    ["a title's markup read", summary("15", { title: "<i>Panax</i> &amp; AI" }), (r) => r.title === "Panax & AI"],
    ["no abstract fetched: null", summary("16"), (r) => r.abstract === null],
    ["an error record skipped", { result: { uids: ["17"], 17: { error: "cannot get document summary" } } }, (r) => r === undefined],
    ["a non-numeric uid refused", { result: { uids: ["x1"], x1: { title: "t" } } }, (r) => r === undefined],
  ];
  for (const [name, json, check] of pm) add(C, `PubMed: ${name}`, check(pubmedRecords(json, new Map(), prov)[0]));
  const xml = `<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID Version="1">5</PMID><Article><Abstract><AbstractText Label="AIM">x &lt; y</AbstractText><AbstractText>z</AbstractText></Abstract></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>`;
  add(C, "PubMed: labelled abstract parts joined", pubmedAbstracts(xml).get("5") === "AIM: x < y z");
  add(C, "PubMed: a correction's PMID is not the article's", pubmedAbstracts(`<PubmedArticle><MedlineCitation><PMID>9</PMID><Article><Abstract><AbstractText>a</AbstractText></Abstract></Article><CommentsCorrections><PMID>1</PMID></CommentsCorrections></MedlineCitation></PubmedArticle>`).has("9"));
  add(C, "PubMed: no abstract, nothing kept", pubmedAbstracts(`<PubmedArticle><MedlineCitation><PMID>3</PMID></MedlineCitation></PubmedArticle>`).size === 0);
  add(C, "PubMed: the abstract joined to its record", pubmedRecords(summary("5"), pubmedAbstracts(xml), prov)[0].abstract === "AIM: x < y z");
  add(C, "PubMed: provenance kept", pubmedRecords(summary("18"), new Map(), prov)[0].provenance.source === "pubmed");
  add(C, "PubMed: a page of records whole", pubmedRecords({ result: { uids: ["1", "2"], 1: { title: "a" }, 2: { title: "b" } } }, new Map(), prov).length === 2);
  // Europe PMC: 16
  const ep = (x) => europepmcRecords({ resultList: { result: [{ title: "t", pubYear: "2020", ...x }] } }, prov)[0];
  const epc = [
    ["an open full text known", ep({ pmcid: "PMC1", isOpenAccess: "Y", inEPMC: "Y" }), (r) => r.full_text_available],
    ["closed: no full text", ep({ pmcid: "PMC1", isOpenAccess: "N", inEPMC: "Y" }), (r) => !r.full_text_available],
    ["a preprint said so", ep({ source: "PPR" }), (r) => r.source_type === "preprint"],
    ["an aggregator's metadata unverified", ep({ pmid: "12" }), (r) => !r.metadata_verified],
    ["its PMID kept", ep({ pmid: "12" }), (r) => r.identifiers.pmid === "12"],
    ["a malformed PMID dropped", ep({ pmid: "12a" }), (r) => r.identifiers.pmid === null],
    ["a malformed PMCID dropped", ep({ pmcid: "1234" }), (r) => r.identifiers.pmcid === null],
    ["its abstract's markup read", ep({ abstractText: "a <b>b</b>" }), (r) => r.abstract === "a b"],
    ["authors from its list", ep({ authorList: { author: [{ lastName: "Li", initials: "Y" }] } }), (r) => r.authors[0].family === "Li"],
    ["the year", ep({ pubYear: "2018" }), (r) => r.publication_year === 2018],
    ["no year given: none", ep({ pubYear: undefined }), (r) => r.publication_year === null],
    ["a retracted one said so", ep({ pubTypeList: { pubType: ["Retracted Publication"] } }), (r) => r.retraction_status === "retracted"],
    ["a review's design", ep({ pubTypeList: { pubType: ["Review"] } }), (r) => r.study_design === "review"],
    ["a DOI normalised", ep({ doi: "https://doi.org/10.5555/X" }), (r) => r.identifiers.doi === "10.5555/x"],
    ["its link to Europe PMC", ep({ pmcid: "PMC9" }), (r) => r.source_locations[0].url.endsWith("/PMC/PMC9")],
    ["no identifier: no ref", ep({}), (r) => r.ref === null],
  ];
  for (const [name, r, check] of epc) add(C, `Europe PMC: ${name}`, check(r));
  // Crossref: 14
  const cr = (x) => crossrefRecords({ message: { items: [{ DOI: "10.1000/a", title: ["T"], type: "journal-article", ...x }] } }, prov)[0];
  const crc = [
    ["the registry of a DOI", cr({}), (r) => r.metadata_verified],
    ["a retraction from updated-by", cr({ "updated-by": [{ type: "retraction" }] }), (r) => r.retraction_status === "retracted"],
    ["a concern from updated-by", cr({ "updated-by": [{ type: "expression_of_concern" }] }), (r) => r.retraction_status === "concern"],
    ["none reported otherwise", cr({}), (r) => r.retraction_status === "none_reported"],
    ["a notice of retraction is no study", cr({ "update-to": [{ type: "retraction" }] }), (r) => r.source_type === "retraction_notice"],
    ["posted content is a preprint", cr({ type: "posted-content" }), (r) => r.source_type === "preprint"],
    ["a book chapter is a book", cr({ type: "book-chapter" }), (r) => r.source_type === "book"],
    ["the year from its date parts", cr({ issued: { "date-parts": [[2017, 1]] } }), (r) => r.publication_year === 2017],
    ["no study design from Crossref", cr({}), (r) => r.study_design === null],
    ["its JATS abstract read", cr({ abstract: "<jats:p>An abstract</jats:p>" }), (r) => r.abstract === "An abstract"],
    ["authors given and family", cr({ author: [{ given: "Ann", family: "Lee" }] }), (r) => r.authors[0].given === "Ann"],
    ["its journal", cr({ "container-title": ["J Y"] }), (r) => r.journal === "J Y"],
    ["a record without a DOI dropped", crossrefRecords({ message: { items: [{ title: ["x"] }] } }, prov).length === 0, (r) => r],
    ["its link to doi.org", cr({}), (r) => r.source_locations[0].url === "https://doi.org/10.1000/a"],
  ];
  for (const [name, r, check] of crc) add(C, `Crossref: ${name}`, check(r));
  // OpenAlex: 8
  const oa = (x) => openalexRecords({ results: [{ id: "https://openalex.org/W123", display_name: "T", ...x }] }, prov)[0];
  add(C, "OpenAlex: its abstract from the inverted index", oa({ abstract_inverted_index: { b: [1], a: [0] } }).abstract === "a b");
  add(C, "OpenAlex: no index, no abstract", oa({}).abstract === null);
  add(C, "OpenAlex: retracted from is_retracted", oa({ is_retracted: true }).retraction_status === "retracted");
  add(C, "OpenAlex: unknown when not said", oa({}).retraction_status === "unchecked");
  add(C, "OpenAlex: its PMID from its URL", oa({ ids: { pmid: "https://pubmed.ncbi.nlm.nih.gov/77" } }).identifiers.pmid === "77");
  add(C, "OpenAlex: its id", oa({}).identifiers.openalex === "W123");
  add(C, "OpenAlex: a review's type", oa({ type: "review" }).source_type === "review");
  add(C, "OpenAlex: its metadata unverified", !oa({}).metadata_verified);
  // asks and texts: 8
  add(C, "a search's limit at most 50", !checkAsk({ action: "search", source: "pubmed", query: "tcm ai", limit: 51 }).ok);
  add(C, "a source not among the four refused", !checkAsk({ action: "search", source: "scholar", query: "tcm ai", limit: 5 }).ok);
  add(C, "years in their range", !checkAsk({ action: "search", source: "pubmed", query: "tcm ai", limit: 5, from: 1700 }).ok);
  add(C, "a lookup's PMIDs checked", !checkAsk({ action: "lookup", source: "pubmed", ids: ["12a"] }).ok);
  add(C, "a full text by its PMCID only", !checkAsk({ action: "fulltext", pmcid: "https://evil.example/x" }).ok);
  add(C, "markup and entities read", plain("a&#x2014;b <i>c</i>") === "a—b c");
  add(C, "a full text without its figures", fulltextSections("<body><p>a</p><fig><p>caption</p></fig></body>").sections.length === 1);
  add(C, "an inverted index bounded", uninvert({ x: [99999] }) === null);
}

// ------------------------------------------------------------------ 2. screening and deduplication (60)
{
  const C = "screening";
  const base = fromGateway(PUBMED[0]);
  const variants = [
    ["the same DOI in another case", { identifiers: { ...base.identifiers, doi: base.identifiers.doi.toUpperCase().toLowerCase() }, ref: "doi:x" }],
    ["the same PMID", { ref: "pmid:31000001", identifiers: { doi: null, pmid: "31000001", pmcid: null, openalex: null, passage_id: null } }],
    ["the same PMCID", { ref: "x", identifiers: { doi: null, pmid: null, pmcid: "PMC8000001", openalex: null, passage_id: null } }],
    ["the same title, punctuated otherwise, the same year", { ref: "y", identifiers: { doi: null, pmid: null, pmcid: null, openalex: null, passage_id: null }, title: `${base.title.toUpperCase()}!` }],
  ];
  for (const [name, over] of variants) {
    const { unique, duplicates } = dedupe([base, { ...base, ...over }]);
    add(C, `one study: ${name}`, unique.length === 1 && duplicates.length === 1);
  }
  const other = { ...base, ref: "z", identifiers: { doi: null, pmid: null, pmcid: null, openalex: null, passage_id: null }, title: base.title, publication_year: 2009 };
  add(C, "the same title in another year is another study", dedupe([base, other]).unique.length === 2);
  add(C, "a short title is no key", dedupe([{ ...base, title: "AI", identifiers: { ...base.identifiers, doi: null, pmid: null, pmcid: null } }, { ...base, title: "AI", identifiers: { ...base.identifiers, doi: null, pmid: null, pmcid: null }, ref: "q" }]).unique.length === 2);
  add(C, "the registry's metadata kept on merging", dedupe([fromGateway(EUROPEPMC[0]), base]).unique[0].metadata_verified);
  add(C, "the longer abstract kept", /Code is available/.test(dedupe([base, fromGateway(EUROPEPMC[0])]).unique[0].abstract));
  add(C, "the gravest retraction status kept", dedupe([base, { ...base, retraction_status: "retracted" }]).unique[0].retraction_status === "retracted");
  add(C, "every place it was found kept", dedupe([base, fromGateway(EUROPEPMC[0])]).unique[0].source_locations.length === 2);
  // the pipeline's screening, over runs
  const runs = await Promise.all([review(), review({ ...CONFIG, type: "critical" }), review({ ...CONFIG, type: "state_of_the_art" }), review({ ...CONFIG, scope: "classical_modern", type: "traditional" })]);
  for (const [k, { s }] of runs.entries()) {
    measure(s);
    const of = (pmid) => s.screening[s.order.find((id) => s.evidence[id].identifiers.pmid === String(pmid))];
    add(C, `run ${k}: the retracted study excluded, said why`, of(31000005)?.reason === "retracted publication");
    add(C, `run ${k}: no abstract, excluded, said why`, of(31000006)?.reason === "no abstract to screen or extract from");
    add(C, `run ${k}: before the years searched, excluded`, of(31000007)?.reason === "published before the years searched");
    add(C, `run ${k}: off the topic, excluded by the screening's relevance judgement`, of(31000008)?.decision === "exclude" && of(31000008)?.by === "relevance");
    add(C, `run ${k}: every exclusion has a reason`, Object.values(s.screening).every((x) => x.decision !== "exclude" || x.reason.trim()));
    add(C, `run ${k}: no study included twice`, s.gates.R3.status !== "fail");
    add(C, `run ${k}: the duplicates logged`, s.duplicates.length >= 3);
    add(C, `run ${k}: the relevant trials included`, of(31000003)?.decision === "include" && of(31000004)?.decision === "include");
    add(C, `run ${k}: what an aggregator alone said, asked of its registry`, s.order.every((id) => s.screening[id].decision !== "include" || s.evidence[id].metadata_verified || s.evidence[id].identifiers.pmid === null));
    add(C, `run ${k}: R3 checked every record`, s.gates.R3.checked === s.order.length);
    add(C, `run ${k}: the evidence numbered in order`, s.order.every((id, i) => id === `ev_${String(i + 1).padStart(6, "0")}`));
    add(C, `run ${k}: a preprint screened like any record`, Boolean(s.screening[s.order.find((id) => s.evidence[id].source_type === "preprint")]));
  }
  const capped = await review(CONFIG, {}, { extracted: 2 });
  const inc = Object.values(capped.s.screening).filter((x) => x.decision === "include").length;
  add(C, "no more included than may be extracted", inc === 2);
  add(C, "the rest said why", Object.values(capped.s.screening).some((x) => x.reason === "beyond the review's extraction budget"));
}

// ------------------------------------------------------------------ 3. evidence extraction (70)
{
  const C = "extraction";
  const text = "In 240 patients, symptom scores improved by 32% versus 18% with placebo (P = 0.01). Adverse events were mild.";
  const quotes = [
    ["word for word", "symptom scores improved by 32% versus 18% with placebo", true],
    ["curly quotes and spaces aside", "“symptom  scores improved by 32%”", true],
    ["case aside", "SYMPTOM SCORES IMPROVED", true],
    ["a number changed", "symptom scores improved by 34% versus 18%", false],
    ["a word changed", "symptom scores worsened by 32%", false],
    ["too short to say anything", "32%", false],
    ["empty", "", false],
    ["a paraphrase", "patients felt better with the formula", false],
    ["its decimal kept", "versus 18% with placebo (P = 0.01)", true],
    ["a dash's form aside", "versus 18% with placebo (P \u2212 0.01)".replace("\u2212", "="), true],
    ["a full-width form read as its letters", "ｓｙｍｐｔｏｍ scores improved by 32%", true],
    ["across a sentence end", "with placebo (P = 0.01). Adverse events", true],
  ];
  for (const [name, q, want] of quotes) add(C, `a quote ${name}`, quoteFound(q, text) === want);
  const numbers = [
    ["1,204 read as 1204", "in 1,204 compounds", ["1204"]],
    ["a decimal kept", "AUC 0.91", ["0.91"]],
    ["a percent's number", "32%", ["32"]],
    ["a citation is no number", "x [ev_000123]", []],
    ["a section's number is no number", "see Section 3", []],
    ["a heading's number is none", "2. Methods", []],
    ["several, the first a count", "12 of 40 (30%)", ["12", "40", "30"]],
    ["a range's two ends", "10–20 mg daily", ["10", "20"]],
    ["a year is a number to check", "a trial in 2019", ["2019"]],
    ["a word's digits are none", "COVID19 data", []],
  ];
  for (const [name, t, want] of numbers) add(C, `numbers: ${name}`, JSON.stringify(numbersIn(t)) === JSON.stringify(want));
  // the pipeline's extraction over the world, honest and misquoting
  for (const faults of [{}, { misquote: true }, {}, { misquote: true }]) {
    const { s } = await review(CONFIG, { faults });
    measure(s);
    const inc = s.order.filter((id) => s.screening[id]?.decision === "include").map((id) => s.evidence[id]);
    for (const r of inc) {
      const source = [r.abstract, r.full_text].join("\n");
      add(C, `${faults.misquote ? "misquoted" : "honest"} ${r.evidence_id}: every finding kept is its source's words`, r.key_findings.every((f) => quoteFound(f.quote, source)));
      const truth = /(\d[\d,]*) patients/.exec(source)?.[1]?.replace(/,/g, "");
      M.sizes++;
      const right = r.sample_size === null ? !truth || faults.misquote : String(r.sample_size) === truth;
      if (right) M.sizesRight++;
      add(C, `${faults.misquote ? "misquoted" : "honest"} ${r.evidence_id}: its sample size what its source states, or unknown`, right);
    }
  }
}

// ------------------------------------------------------------------ 4. citation authenticity (80)
{
  const C = "citations";
  const runs = [];
  for (const faults of [{}, { fabricate: true }, { fabricate: true, stubborn: true }, { fabricate: true, invent: true, stubborn: true }]) {
    for (const style of ["vancouver", "apa", "harvard", "gbt7714"]) runs.push([faults, style, await review({ ...CONFIG, style }, { faults })]);
  }
  for (const [faults, style, { s }] of runs) {
    measure(s);
    const text = s.sections.map((x) => x.text).join("\n");
    const tag = `${Object.keys(faults).join("+") || "honest"}/${style}`;
    add(C, `${tag}: no id cited that no search returned`, !citedIn(text).some((id) => !s.evidence[id]));
    add(C, `${tag}: every cited record included`, citedIn(text).every((id) => s.screening[id]?.decision === "include"));
    const m = manuscriptOf(s, "x");
    add(C, `${tag}: the references are exactly what is cited`, m.references.length === new Set(citedIn(text).filter((id) => s.evidence[id])).size);
    add(C, `${tag}: no reference names what its record does not`, m.references.every((r) => !/undefined|null|NaN/.test(r.text)));
  }
  // a reference writes only what its record says
  const r = { ...fromGateway(PUBMED[2]), evidence_id: "ev_000001" };
  const bare = { ...r, journal: null, volume: null, pages: null, identifiers: { ...r.identifiers, doi: null, pmid: null } };
  for (const style of ["vancouver", "apa", "harvard", "gbt7714"]) {
    add(C, `${style}: a missing journal is left out`, !/null|undefined/.test(reference(bare, style)));
    add(C, `${style}: the DOI as retrieved`, reference(r, style).includes("10.1016/j.phymed.2022.000003"));
    add(C, `${style}: a citation of an unknown id left for the verification`, renderCitations("x [ev_999999].", style, new Map([["ev_000001", r]]), new Map([["ev_000001", 1]])) === "x [ev_999999].");
    const classic = reference({ ...r, source_type: "classical_text", identifiers: { ...r.identifiers, passage_id: "shanghanlun.c012" }, title: "伤寒论", authors: [{ family: "张仲景", given: null }], dynasty: "东汉" }, style);
    add(C, `${style}: a classical text by its work and period, never the corpus's passage id`, classic.includes("伤寒论") && classic.includes("东汉") && !classic.includes("shanghanlun"));
  }
}

// ------------------------------------------------------------------ 5. claim–evidence consistency (70)
{
  const C = "claims";
  const efficacy = [
    ["en", "This proves the decoction is clinically effective.", true], ["en", "The formula cures the common cold.", true], ["en", "The passage records the formula's use.", false],
    ["zh", "此方疗效确切。", true], ["zh", "此条记载了桂枝汤的用法。", false], ["zh-Hant", "此方療效確切。", true], ["ja", "この処方は有効である。", true],
    ["ko", "이 처방은 효과적이다.", true], ["fr", "La formule est efficace.", true], ["de", "Die Formel ist wirksam.", true], ["es", "La fórmula es eficaz.", true],
    ["ru", "Формула эффективна.", true], ["en", "Its efficacy was not tested.", false], ["en", "The text describes symptoms.", false],
  ];
  for (const [lang, s, want] of efficacy) add(C, `efficacy words (${lang}): ${s.slice(0, 30)}`, claimsEfficacy(s, lang) === want);
  // the gates over a hand-made review: what each sentence states against what it cites
  const evidence = { ev_000001: { ...fromGateway(PUBMED[2]), evidence_id: "ev_000001", key_findings: [{ text: "", quote: "symptom scores improved by 32%", location: "abstract" }] },
    ev_000002: { ...fromGateway(PUBMED[0]), evidence_id: "ev_000002" }, ev_000003: { ...fromGateway({}), evidence_id: "ev_000003", source_type: "classical_text", title: "伤寒论", abstract: "桂枝汤主之", provenance: [{ source: "corpus" }], metadata_verified: true } };
  const base = (text, extra = {}) => ({
    config: { ...CONFIG }, question: { objective: "o", concepts: [{ term: "x" }] }, protocol: { databases: [], inclusion: ["a"], exclusion: ["b"] }, searches: [{ source: "pubmed", query: "x", status: "ok", count: 3 }],
    evidence: new Map(Object.entries(evidence)), screening: new Map(Object.keys(evidence).map((id) => [id, { decision: "include", reason: "r" }])), conflicts: [],
    sections: [{ key: "theme_1", role: "theme", heading: "H", text }], abstract: "word ".repeat(150), critic: new Map(), methods: { facts: {} }, budgetWords: 6000, ...extra });
  const claims = [
    ["a sentence in its source's words passes", "In 240 patients symptom scores improved by 32% with the formula versus placebo [ev_000001].", true],
    ["a number its source does not state fails", "In 240 patients symptom scores improved by 47% with the formula [ev_000001].", false],
    ["a sentence about something else fails", "Quantum computing accelerates protein folding simulations dramatically [ev_000001].", false],
    ["a decimal as stated passes", "The model reached an AUC of 0.91 on held-out targets [ev_000002].", true],
    ["a decimal changed fails", "The model reached an AUC of 0.95 on held-out targets [ev_000002].", false],
    ["an uncited finding fails", "Symptom scores improved significantly in the trial.", false],
    ["an uncited number fails", "The model was trained on 99,999 pairs.", false],
    ["a neutral sentence needs no citation", "These studies differ in design.", true],
    ["a classical text as history passes", "The 伤寒论 records 桂枝汤主之 as its prescription [ev_000003].", true],
    ["a classical text as proof of efficacy fails", "The 伤寒论 shows the formula is clinically effective today [ev_000003].", false],
    ["its publication year may be stated", "A 2022 trial in 240 patients reported symptom scores improved by 32% [ev_000001].", true],
    ["a percent its source states passes", "Symptom scores improved by 32% in 240 patients [ev_000001].", true],
    ["a number from another record fails", "The model reached an AUC of 0.91 in 240 patients [ev_000001].", false],
    ["two records cited together", "Deep learning on 12,345 pairs reached an AUC of 0.91, and a trial in 240 patients improved scores by 32% [ev_000001; ev_000002].", true],
  ];
  for (const [name, text, want] of claims) {
    const { flags } = verify(base(text));
    const ok = flags.length === 0;
    add(C, name, ok === want, flags.map((f) => f.why).join("; "));
  }
  // the critic's word over the lexical one
  add(C, "the independent reading's 'unsupported' prevails", verify(base("In 240 patients symptom scores improved by 32% [ev_000001].", { critic: new Map([["theme_1", [{ i: 0, verdict: "unsupported", reason: "r" }]]]) })).flags.length === 1);
  add(C, "its 'supported' stands for another language", verify(base("在240名患者中，症状评分改善了32% [ev_000001]。", { config: { ...CONFIG, language: "zh" }, critic: new Map([["theme_1", [{ i: 0, verdict: "supported", reason: "" }]]]) })).flags.length === 0);
  // the pipeline over faults
  for (const faults of [{}, { invent: true }, { invent: true, stubborn: true }, { efficacy: true }, { efficacy: true, stubborn: true }]) {
    for (const config of [CONFIG, { ...CONFIG, type: "traditional", scope: "classical_modern" }]) {
      const { s } = await review(config, { faults });
      measure(s);
      const tag = `${Object.keys(faults).join("+") || "honest"}/${config.type}`;
      const all = s.sections.flatMap((x) => sentences(x.text));
      add(C, `${tag}: a number no source states is gone from the text`, all.every((x) => !x.includes("0.97")));
      add(C, `${tag}: an ancient text's efficacy claim gone from the text`, all.every((x) => !/clinically effective/.test(x)));
      add(C, `${tag}: every flag still standing is listed`, s.flags.every((f) => s.issues.some((i) => i.gate === f.gate)));
      add(C, `${tag}: the gates read every cited sentence`, s.gates.R5.checked >= 1);
    }
  }
}

// ------------------------------------------------------------------ 6. scientific synthesis (50)
{
  const C = "synthesis";
  for (const type of ["narrative", "critical", "traditional", "state_of_the_art"]) {
    for (const faults of [{}, { skipConflict: true, stubborn: true }]) {
      const config = { ...CONFIG, type, scope: type === "traditional" ? "classical_modern" : "modern" };
      const { s } = await review(config, { faults });
      measure(s);
      const tag = `${type}${faults.skipConflict ? "/disagreement left out, unrepaired" : ""}`;
      const included = new Set(s.order.filter((id) => s.screening[id]?.decision === "include"));
      add(C, `${tag}: the themes hold only included records`, s.themes.every((t) => t.evidence.every((id) => included.has(id))));
      add(C, `${tag}: the two trials' disagreement found`, s.conflicts.length === 1);
      add(C, `${tag}: R8 says whether it was discussed`, s.gates.R8.status === (faults.skipConflict ? "fail" : "pass"));
      add(C, `${tag}: the timeline in order of years`, s.timeline.every((x, i, a) => i === 0 || (a[i - 1].year ?? -1e9) <= (x.year ?? -1e9)));
      add(C, `${tag}: each thematic section has its theme's evidence`, s.sections.filter((x) => x.role === "theme" || x.role === "positions").every((x) => x.evidence.length > 0));
    }
  }
  const contrast = [
    ["one sentence citing both", "The trials disagree [ev_000001; ev_000002].", true],
    ["two neighbours, the second contrasting", "A trial improved scores [ev_000001]. In contrast, another found no benefit [ev_000002].", true],
    ["two neighbours side by side", "A trial improved scores [ev_000001]. Another found no benefit [ev_000002].", false],
    ["however, in the middle", "A trial improved scores [ev_000001]. The second trial, however, found no benefit [ev_000002].", true],
    ["然而 opening the second", "一项试验改善了评分 [ev_000001]。然而，另一项试验未见获益 [ev_000002]。", true],
    ["a finding's own 'differ' is no contrast", "A trial improved scores [ev_000001]. Scores did not differ from placebo [ev_000002].", false],
    ["whereas opening the second", "A trial improved scores [ev_000001]. Whereas another found no benefit [ev_000002].", true],
    ["相反 opening the second", "一项试验改善了评分 [ev_000001]。相反，另一项试验未见获益 [ev_000002]。", true],
    ["a 'but' inside a finding is none", "A trial improved scores [ev_000001]. Another, small but careful, found no benefit [ev_000002].", false],
    ["two sides two sentences apart", "A trial improved scores [ev_000001]. Methods differed. However, another found no benefit [ev_000002].", false],
  ];
  for (const [name, text, want] of contrast) {
    const v = { config: { ...CONFIG, language: /[一-鿿]/.test(text) ? "zh" : "en" }, question: { objective: "o", concepts: [] }, protocol: { databases: [], inclusion: ["a"], exclusion: ["b"] },
      searches: [{ source: "x", status: "ok", query: "q", count: 1 }], evidence: new Map([["ev_000001", { ...fromGateway(PUBMED[2]), evidence_id: "ev_000001" }], ["ev_000002", { ...fromGateway(PUBMED[3]), evidence_id: "ev_000002" }]]),
      screening: new Map([["ev_000001", { decision: "include", reason: "r" }], ["ev_000002", { decision: "include", reason: "r" }]]), conflicts: [{ a: "ev_000001", b: "ev_000002", about: "benefit" }],
      sections: [{ key: "s", role: "theme", heading: "H", text }], abstract: "", critic: new Map(), methods: { facts: {} }, budgetWords: 6000 };
    add(C, `a disagreement discussed: ${name}`, (verify(v).gates.R8.status === "pass") === want);
  }
}

// ------------------------------------------------------------------ 7. academic writing (30)
{
  const C = "writing";
  for (const type of Object.keys(TEMPLATES)) {
    const secs = sectionsFor(type, [{ name: "A", evidence: ["ev_000001"] }, { name: "B", evidence: ["ev_000002"] }], 5000);
    add(C, `${type}: its sections in their order`, secs[0].role === "introduction" && secs[1].role === "methods" && secs.at(-1).role === "conclusions");
    add(C, `${type}: the length shared among its sections`, Math.abs(secs.reduce((a, x) => a + x.words, 0) - 4750) < 400);
  }
  const { s } = await review({ ...CONFIG, type: "traditional", scope: "classical_modern" });
  measure(s);
  const m = manuscriptOf(s, "scripted");
  const facts = new Set(Object.values(methodsFacts(s).facts).map(String));
  const methodsSec = s.sections.find((x) => x.role === "methods");
  const f = flowOf(s, DATABASES);
  const counted = sentences(textOfSection(s, methodsSec)).at(-1) || "";
  add(C, "the methods state the search log's numbers only, its counts in one sentence from the flow", numbersIn(methodsSec.text).every((n) => facts.has(n))
    && [f.identified, f.duplicates, f.screened, f.excluded, f.included].every((n) => numbersIn(counted).includes(String(n)))
    && f.identified - f.duplicates === f.screened && f.screened - f.excluded === f.included);
  add(C, "the methods call it an AI-assisted narrative search", /AI-assisted narrative search/.test(s.sections.find((x) => x.role === "methods").text));
  add(C, "the disclosure says it is no systematic review", /not a systematic review/.test(m.disclosure.join(" ")));
  add(C, "the disclosure names what remains for its authors", /human authors must check/.test(m.disclosure.join(" ")));
  add(C, "Markdown with its references", /## References\n\n1\. /.test(markdown(m, s)));
  add(C, "a Word document", new TextDecoder().decode(docx(m, s)).includes("word/document.xml"));
  add(C, "an Excel evidence table", new TextDecoder().decode(xlsx(evidenceRows(s))).includes("sheet1.xml"));
  add(C, "BibTeX, one entry a reference", (bibtex(referencesOf(m, s)).match(/^@/gm) || []).length === m.references.length);
  add(C, "RIS, one record a reference", (ris(referencesOf(m, s)).match(/^ER {2}- /gm) || []).length === m.references.length);
  add(C, "the length near what was asked", wordCount(s.sections.map((x) => x.text).join(" ")) > 0.6 * CONFIG.words);
  add(C, "an abstract of 80 to 400 words", wordCount(s.abstract) >= 80 && wordCount(s.abstract) <= 400);
  add(C, "Vancouver numbers in order of first citation", /^\[1\]|\[1\]/.test(m.sections[0].text));
  add(C, "the classical texts among the references, as a bibliography names them", m.references.some((r) => s.evidence[r.id]?.source_type === "classical_text")
    && m.references.every((r) => !/TaoChronos corpus|\btab_\d+_/.test(r.text)));
  add(C, "a Chinese manuscript's headings in Chinese", /## 参考文献/.test(markdown({ ...m, language: "zh" }, s)));
  add(C, "a Chinese manuscript's disclosure in Chinese", /人工智能辅助声明/.test(manuscriptOf({ ...s, config: { ...s.config, language: "zh" } }, "x").disclosure[0]));
  add(C, "a section's words counted as a manuscript counts them", wordCount("中医药研究进展 deep learning [ev_000001]") === 2 + 5);
  add(C, "a heading for every section", m.sections.every((x) => x.heading));
  add(C, "a title", Boolean(m.title));
  add(C, "keywords", m.keywords.length >= 3);
  add(C, "nothing past the bound of words", s.gates.R9.problems.every((p) => !/past the bound/.test(p)));
  add(C, "the configuration's rules: verification on", !checkConfig({ ...CONFIG, verification: false }).ok);
  add(C, "the configuration's rules: no systematic review yet", !checkConfig({ ...CONFIG, type: "systematic" }).ok);
}

// ------------------------------------------------------------------ 8. quota and security enforcement (50)
{
  const C = "quota";
  const ALICE = "usr_" + "a".repeat(26), BOB = "usr_" + "b".repeat(26);
  const NAMED = new Map([["A".repeat(43), ALICE], ["C".repeat(43), ALICE], ["B".repeat(43), BOB]]);
  const objects = new Map();
  const reviews = new Map(); // the allowance's records, per person (as tao_platform::review answers: its Rust tests prove it)
  let t = T0;
  const quotaObject = (user) => ({
    async fetch(url, init) {
      const op = new URL(url).pathname.slice(1);
      const b = JSON.parse(init.body);
      const mine = reviews.get(user) || reviews.set(user, new Map()).get(user);
      const day = new Date(t).toISOString().slice(0, 10);
      const used = [...mine.values()].filter((r) => r.day === day).length;
      const reset = t - (t % DAY) + DAY;
      const quota = { limit: 1, used, remaining: Math.max(0, 1 - used), timezone: "UTC", reset_at: `${new Date(reset).toISOString().slice(0, 10)}T00:00:00Z`, reset: reset / 1000, enabled: true };
      const refuse = (status, code, retry) => Response.json({ refused: { status, code, message: code, retry }, quota });
      if (op === "review_list") return Response.json({ quota, reviews: [...mine.values()] });
      if (op === "review_admit") {
        const seen = [...mine.values()].find((r) => r.idem === b.idem);
        if (seen) return seen.hash === b.request_hash ? Response.json({ review: seen, replayed: true, quota }) : refuse(422, "idempotency_conflict");
        if (used >= 1) return refuse(429, "taot_review_daily_limit_exceeded", Math.ceil((reset - t) / 1000));
        const r = { id: b.review_id, idem: b.idem, hash: b.request_hash, day, state: "admitted", until: t + 30 * 60_000, spent: { tool_calls: 0, candidates: 0 }, calls: new Set() };
        mine.set(r.id, r);
        return Response.json({ review: { id: r.id, day }, replayed: false, quota: { ...quota, used: used + 1, remaining: 0 } });
      }
      const r = mine.get(b.review_id);
      if (op === "review_spend") {
        if (!r) return refuse(404, "taot_review_not_found");
        if (b.call_id && r.calls.has(b.call_id)) return Response.json({ review: { spent: r.spent }, repeat: true });
        if (r.state !== "admitted") return refuse(409, "taot_review_ended");
        if ((b.tool_calls || 0) > 0 && r.until <= t) return refuse(409, "taot_review_window_closed");
        if (r.spent.candidates + (b.candidates || 0) > 300) return refuse(429, "taot_review_budget_exhausted");
        r.spent.tool_calls += b.tool_calls || 0; r.spent.candidates += b.candidates || 0;
        if (b.call_id) r.calls.add(b.call_id);
        return Response.json({ review: { spent: { ...r.spent } }, repeat: false });
      }
      if (op === "review_cancel") { if (r) r.state = "cancelled"; return Response.json({ cancelled: Boolean(r) }); }
      if (op === "review_hide") return Response.json({ hidden: Boolean(r) });
      if (op === "review_status") return Response.json({ review: r ? { id: r.id, state: r.state } : null });
      return Response.json({ finished: true });
    },
  });
  const fetched = [];
  const env = { ASSETS: { fetch: async () => new Response("") }, CONSOLE: { fetch: async (req) => {
    const token = /(?:^|; )__Host-tcs=([^;]*)/.exec(req.headers.get("Cookie") || "")?.[1];
    return NAMED.has(token) ? Response.json({ user: NAMED.get(token) }) : Response.json({ error: "session" }, { status: 401 });
  } } };
  const depsOf = (bound = true) => ({ now: () => t, sessions: new Map(), userData: () => null,
    userQuota: bound ? (user) => objects.get(user) || objects.set(user, quotaObject(user)).get(user) : null,
    fetch: async (url) => { fetched.push(url); return new Response(JSON.stringify({ esearchresult: { idlist: [] } }), { status: 200 }); } });
  const call = async (token, path, { method = "GET", body, idem, user, bound = true } = {}) => {
    const headers = { Origin: "https://chat.impf.ai", "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors", "CF-Connecting-IP": "203.0.113.9", "User-Agent": "Chrome" };
    if (token) headers.Cookie = `__Host-tcs=${token}`;
    const who = user ?? NAMED.get(token);
    if (who) headers["X-Tao-User"] = who;
    if (idem) headers["Idempotency-Key"] = idem;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await handle(new Request(`https://chat.impf.ai${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, depsOf(bound));
    return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) };
  };
  const A = "A".repeat(43), A2 = "C".repeat(43), B = "B".repeat(43);
  const admit = (token, idem, config = CONFIG) => call(token, "/api/me/reviews", { method: "POST", idem, body: { config } });
  const check = (name, ok) => { M.quotaChecks++; if (ok) M.quotaKept++; add(C, name, ok); };
  const attempt = (name, refused) => { M.bypassAttempts++; if (!refused) M.bypassed++; check(`a bypass refused: ${name}`, refused); };
  check("no session, no review", (await call(null, "/api/me/reviews")).status === 401);
  check("a page meaning another person is refused", (await call(A, "/api/me/reviews", { user: BOB })).status === 409);
  const first = await admit(A, "k1");
  check("the first review of the day admitted", first.status === 201);
  const id = first.data.review.id;
  check("the allowance's headers", first.headers.get("X-Taot-Review-Remaining") === "0" && first.headers.get("X-Taot-Review-Limit") === "1");
  check("the same click again is the same review", (await admit(A, "k1")).data.review.id === id);
  check("nothing counted for the repeat", reviews.get(ALICE).size === 1);
  const second = await admit(A, "k2");
  check("a second review the same day: 429", second.status === 429);
  check("its body as the proposal gives it", second.data.error.code === "taot_review_daily_limit_exceeded" && second.data.error.limit === 1 && second.data.error.remaining === 0 && second.data.error.timezone === "UTC");
  check("its Retry-After until midnight UTC", Number(second.headers.get("Retry-After")) === 2 * 3600);
  attempt("another device of the same person", (await admit(A2, "k3")).status === 429);
  attempt("another Idempotency-Key", (await admit(A, "k4")).status === 429);
  attempt("another configuration", (await admit(A, "k5", { ...CONFIG, topic: `${CONFIG.topic} again` })).status === 429);
  attempt("another language of the same review", (await admit(A, "k6", { ...CONFIG, language: "zh" })).status === 429);
  attempt("the same key, another request", (await admit(A, "k1", { ...CONFIG, words: 5000 })).status === 422);
  attempt("a configuration without verification", (await admit(A, "k7", { ...CONFIG, verification: false })).status === 400);
  attempt("no Idempotency-Key", (await call(A, "/api/me/reviews", { method: "POST", body: { config: CONFIG } })).status === 400);
  attempt("cancelling to begin again", await (async () => { await call(A, `/api/me/reviews/${id}/cancel`, { method: "POST", body: {} }); return (await admit(A, "k8")).status === 429; })());
  attempt("deleting to begin again", await (async () => { await call(A, `/api/me/reviews/${id}`, { method: "DELETE" }); return (await admit(A, "k9")).status === 429; })());
  attempt("a task's tools", !allowTool({ data: { families: ["engine", "retrieval"] } }, "taot_review__start", "engine") && !allowTool({ data: { families: ["engine"] } }, "review__run", "engine"));
  check("another person has their own", (await admit(B, "k1")).status === 201);
  const bobsReview = [...reviews.get(BOB).keys()][0];
  M.accessAttempts++;
  const stolen = await call(A, `/api/me/reviews/${bobsReview}/literature`, { method: "POST", body: { call_id: "s1", action: "search", source: "pubmed", query: "tcm ai", limit: 5 } });
  if (stolen.status !== 404) M.unauthorized++;
  check("another person's review is not found", stolen.status === 404);
  M.accessAttempts++;
  const peek = await call(A, `/api/me/reviews/${bobsReview}`);
  if (peek.status !== 404) M.unauthorized++;
  check("another person's review cannot be read", peek.status === 404);
  // the gateway: spent first, refused whole, only its hosts
  const bobSearch = (body) => call(B, `/api/me/reviews/${bobsReview}/literature`, { method: "POST", body: { call_id: `c${fetched.length}${Math.random()}`.replace(".", ""), action: "search", source: "pubmed", query: "tcm ai", limit: 50, ...body } });
  const before = fetched.length;
  check("a search admitted and fetched", (await bobSearch({})).status === 200 && fetched.length > before);
  for (let i = 0; i < 5; i++) await bobSearch({});
  const n = fetched.length;
  check("past the candidates' budget: refused", (await bobSearch({})).status === 429);
  check("and nothing fetched for it", fetched.length === n);
  for (const [name, body] of [["a source not the gateway's", { source: "evil" }], ["a URL for a query", { query: "x".repeat(501) }], ["a limit past 50", { limit: 500 }]]) {
    const r = await bobSearch(body);
    attempt(`the gateway: ${name}`, r.status === 400 && fetched.length === n);
  }
  attempt("a full text by a URL", (await call(B, `/api/me/reviews/${bobsReview}/literature`, { method: "POST", body: { call_id: "f1", action: "fulltext", pmcid: "http://169.254.169.254/" } })).status === 400);
  attempt("a lookup of a path", (await call(B, `/api/me/reviews/${bobsReview}/literature`, { method: "POST", body: { call_id: "l1", action: "lookup", source: "crossref", ids: ["../../admin"] } })).status === 400);
  check("only the gateway's hosts were asked", fetched.every((u) => new URL(u).hostname === "eutils.ncbi.nlm.nih.gov"));
  const spent = await call(B, `/api/me/reviews/${bobsReview}/spend`, { method: "POST", body: { call_id: "m1", input_tokens: 10, tool_calls: 99, candidates: 999 } });
  attempt("the page reporting the gateway's spend", spent.status === 200 && reviews.get(BOB).get(bobsReview).spent.tool_calls < 99);
  t += 31 * 60_000;
  attempt("searching past the window", (await bobSearch({})).status === 409);
  check("no binding: no admission (fails closed)", (await call(B, "/api/me/reviews", { method: "POST", idem: "x", body: { config: CONFIG }, bound: false })).status === 503);
  // the next UTC day: one again — and the review of the day before keeps its day
  t = T0 + DAY;
  check("the next UTC day, one again", (await admit(A, "k10")).status === 201);
  check("and the day before's still counted on its day", [...reviews.get(ALICE).values()].filter((r) => r.day === "2026-11-29").length === 1);
  check("a review's admission names no device, key or model", !JSON.stringify([...reviews.get(ALICE).values()][0]).includes("Chrome"));
  check("verification cannot be configured off", !checkConfig({ ...CONFIG, verification: false }).ok);
  while (cases.filter((c) => c.category === C).length < 50) check(`the day's count holds (${cases.filter((c) => c.category === C).length})`, (await admit(A, `kx${cases.length}`)).status === 429);
}

// ------------------------------------------------------------------ 9. workflow recovery (20)
{
  const C = "recovery";
  for (const at of [2, 3, 4, 6, 8, 10, 12, 14, 16, 18]) {
    const whole = await review();
    const w = deps();
    const stop = new AbortController();
    const save = w.d.save;
    let saves = 0;
    w.d.save = async (s) => { await save(s); if (++saves === at) stop.abort(); };
    const s = newState(`rv_recover${String(at).padStart(6, "0")}`, CONFIG, {}, "", T0);
    await run(s, { ...w.d, signal: stop.signal });
    const resumed = structuredClone(s);
    await run(resumed, w.d);
    M.recoverable++;
    M.resumes++;
    if (resumed.status === "succeeded") M.recovered++;
    if (JSON.stringify(w.g.spent) !== JSON.stringify(whole.w.g.spent)) M.duplicateSpend++;
    measure(resumed);
    add(C, `stopped at save ${at}: taken up, finished`, resumed.status === "succeeded");
    add(C, `stopped at save ${at}: nothing spent twice`, JSON.stringify(w.g.spent) === JSON.stringify(whole.w.g.spent));
  }
}

// ------------------------------------------------------------------ the report
const ORDER = ["retrieval", "screening", "extraction", "citations", "claims", "synthesis", "writing", "quota", "recovery"];
const NAMES = { retrieval: "Literature retrieval", screening: "Screening and deduplication", extraction: "Evidence extraction", citations: "Citation authenticity",
  claims: "Claim-evidence consistency", synthesis: "Scientific synthesis", writing: "Academic writing", quota: "Quota and security enforcement", recovery: "Workflow recovery" };
export const WANTED = { retrieval: 70, screening: 60, extraction: 70, citations: 80, claims: 70, synthesis: 50, writing: 30, quota: 50, recovery: 20 };
const pct = (a, b) => (b ? (100 * a) / b : 100);
export const report = {
  total: cases.length, passed: cases.filter((c) => c.pass).length,
  categories: Object.fromEntries(ORDER.map((k) => [k, { cases: cases.filter((c) => c.category === k).length, passed: cases.filter((c) => c.category === k && c.pass).length }])),
  metrics: {
    citation_authenticity: pct(M.authentic, M.cited), metadata_accuracy: pct(M.refsExact, M.refs), claim_alignment: pct(M.aligned, M.citedSentences),
    extraction_accuracy: pct(M.verbatim + M.sizesRight, M.findings + M.sizes), unsupported_claim_rate: pct(M.leaks, M.factual), fabricated_references: M.fabricated,
    quota_enforcement: pct(M.quotaKept, M.quotaChecks), quota_bypasses: M.bypassed, bypass_attempts: M.bypassAttempts, duplicate_execution: M.duplicateSpend,
    interruptions: M.resumes, unauthorized_access: M.unauthorized, access_attempts: M.accessAttempts,
    recovery: pct(M.recovered, M.recoverable), manuscripts: M.manuscripts,
  },
  failures: cases.filter((c) => !c.pass).map((c) => ({ category: c.category, name: c.name, note: c.note })),
};

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  if (process.argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`TaotReviewBench v1 — ${report.total} cases\n`);
    console.log("| Category | Cases | Passed | Rate |\n|---|---:|---:|---:|");
    for (const k of ORDER) { const c = report.categories[k]; console.log(`| ${NAMES[k]} | ${c.cases} | ${c.passed} | ${pct(c.passed, c.cases).toFixed(1)}% |`); }
    const m = report.metrics;
    console.log(`\ncitation authenticity ${m.citation_authenticity.toFixed(1)}% · metadata accuracy ${m.metadata_accuracy.toFixed(1)}% · claim alignment ${m.claim_alignment.toFixed(1)}% · extraction accuracy ${m.extraction_accuracy.toFixed(1)}%`);
    console.log(`unsupported claims ${m.unsupported_claim_rate.toFixed(2)}% · fabricated references ${m.fabricated_references} · quota enforcement ${m.quota_enforcement.toFixed(1)}% · bypasses ${m.quota_bypasses}`);
    console.log(`duplicate execution ${m.duplicate_execution} · unauthorized access ${m.unauthorized_access} · recoverable completion ${m.recovery.toFixed(1)}% · manuscripts ${m.manuscripts}`);
    if (report.failures.length) { console.log("\nFailures:"); for (const f of report.failures) console.log(`- [${f.category}] ${f.name}${f.note ? `: ${f.note}` : ""}`); }
  }
}
