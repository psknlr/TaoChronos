// 小道 · 科研综述's engine (web/js/review): the ten stages against a scripted world (./world.mjs) — a literature of fixed
// records, the gateway as the site answers, the runtime's classics, and a model with the faults the gates must catch.
// Run: node --test tests/review/engine.test.mjs

import assert from "node:assert/strict";
import test from "node:test";

import { checkConfig, canonical, STAGES } from "../../web/js/review/config.js";
import { dedupe, fromGateway, numbersIn, possibleDuplicates, quoteFound, quoteMatch, termsOf } from "../../web/js/review/evidence.js";
import { bibtex, docx, evidenceRows, fileName, labelsFor, manuscriptOf, markdown, referencesOf, ris, verificationReport, xlsx } from "../../web/js/review/exports.js";
import { claimsEfficacy, sentences, verify, wordCount } from "../../web/js/review/gates.js";
import { methodsFacts, newState, reverify, run, UNVERIFIED, yearsOf } from "../../web/js/review/pipeline.js";
const MARKS = Object.values(UNVERIFIED);
import { citedIn, reference, renderCitations } from "../../web/js/review/styles.js";
import { CONFIG, CROSSREF, deps, EUROPEPMC, PUBMED, SOURCES } from "./world.mjs";

const T0 = Date.UTC(2026, 10, 29, 22, 0, 0);
const TM = { ...CONFIG, type: "traditional", scope: "classical_modern" };
const included = (s) => s.order.filter((id) => s.screening[id]?.decision === "include");
const allText = (s) => s.sections.map((x) => x.text).join("\n");

async function review(config = CONFIG, opts = {}, budget = {}) {
  const w = deps(opts);
  const s = newState("rv_test00000001", config, budget, "", T0);
  await run(s, w.d);
  return { s, w };
}

test("a narrative review runs its ten stages from a question to a manuscript whose every citation is a record a search returned", async () => {
  const { s, w } = await review();
  assert.equal(s.status, "succeeded", JSON.stringify(s.error));
  assert.equal(s.stage, 10);
  const cited = citedIn(allText(s));
  assert.ok(cited.length >= 5);
  for (const id of cited) assert.ok(included(s).includes(id), `${id} is an included record`);
  for (const g of ["R0", "R1", "R3", "R4", "R5", "R6", "R7", "R8", "R9"]) assert.notEqual(s.gates[g].status, "fail", `${g}: ${s.gates[g].problems}`);
  assert.equal(s.issues.filter((i) => i.severity === "fail").length, 0);
  // the methods state the search log's numbers and no others
  const facts = new Set(Object.values(methodsFacts(s).facts).map(String));
  const methods = s.sections.find((x) => x.role === "methods").text;
  for (const n of numbersIn(methods)) assert.ok(facts.has(n), `${n} is in the search log`);
  assert.match(methods, /PubMed, Europe PMC, Crossref, OpenAlex/);
  // what it spent counted, every model call reported with its tokens, every step saved
  assert.ok(s.spent.input_tokens > 0 && s.spent.output_tokens > 0);
  assert.equal(w.reports.filter((r) => r.call_id.startsWith("m-")).length, s.spent.model_calls);
  for (const k of ["input_tokens", "output_tokens"]) assert.equal(w.reports.reduce((a, r) => a + (r[k] || 0), 0), s.spent[k], `${k} reported`);
  assert.ok(w.saved.length > 15);
  assert.ok(w.g.asked.every((a) => /^(search|lookup|fulltext|cite)-/.test(a.call_id)), "every gateway call named");
  // the manuscript: its references exactly what it cites, its disclosure, Vancouver's numbers
  const m = manuscriptOf(s, "Tao-R1");
  assert.equal(m.references.length, cited.length);
  assert.match(m.sections[0].text, /\[\d+\]/);
  assert.match(m.disclosure.join(" "), /not a systematic review/);
});

test("citation searching: the included records' references and citing works, made one with what was found, screened, numbered after the last", async () => {
  // the references hold a verified copy of a study already found (it must keep its number and its decision), and a new
  // study; the citing works hold a new study and one about something else
  const oa = (id, title, year, abstract, extra = {}) => ({ ref: `openalex:${id}`, source_type: "journal_article", identifiers: { doi: extra.doi || null, pmid: null, pmcid: null, openalex: id },
    title, authors: [{ family: "Li", given: "Q" }], publication_year: year, journal: "Chinese Medicine", volume: "18", issue: null, pages: "41", abstract, language: "en",
    publication_types: ["article"], study_design: null, full_text_available: false, metadata_verified: extra.verified === true, retraction_status: "none_reported",
    source_locations: [{ source: "openalex", url: `https://openalex.org/${id}` }], provenance: { source: "openalex", retrieved_at: "2026-11-29T22:00:00.000Z", citations: extra.dir } });
  const copy = { ...structuredClone(PUBMED[0]), metadata_verified: true, provenance: { source: "openalex", retrieved_at: "2026-11-29T22:00:00.000Z", citations: "backward" } };
  const citations = {
    backward: [copy, oa("W4100000001", "Graph neural networks prioritise traditional Chinese medicine compounds for drug discovery", 2021,
      "A graph neural network ranked 3,412 traditional Chinese medicine compounds against 86 disease targets. The top 20 candidates included 9 with published activity.", { dir: "backward" })],
    forward: [oa("W4100000002", "Machine learning guided discovery of anti-inflammatory compounds from traditional Chinese medicine", 2024,
      "Machine learning screened 5,120 traditional Chinese medicine compounds and identified 14 anti-inflammatory candidates, 6 of which were active in cell assays.", { dir: "forward" }),
    oa("W4100000003", "Machine learning for engine fault detection in heavy vehicles", 2023, "A model detected engine faults with 95% accuracy in 1,000 vehicles.", { dir: "forward" })],
  };
  // PubMed without the study: the review first holds Europe PMC's unverified copy, and the verified one leads the merge
  const { s, w } = await review(CONFIG, { gw: { citations, sources: { ...SOURCES, pubmed: PUBMED.slice(1) } } });
  assert.equal(s.status, "succeeded", JSON.stringify(s.error));
  const first = w.saved.find((x) => x.stage >= 3 && x.order.length);
  const before = first.order.find((id) => first.evidence[id].identifiers.pmid === "31000001");
  assert.equal(first.evidence[before].metadata_verified, false);
  const asked = w.g.asked.filter((a) => a.action === "citations");
  assert.deepEqual(asked.map((a) => a.direction), ["backward", "forward"]);
  assert.ok(asked.every((a) => a.ids.length >= 1 && a.ids.length <= 25 && a.limit >= 5 && a.limit <= 30));
  assert.ok(!("query" in asked[0]) && asked[1].query, "the references are the seeds' own; the citing works are kept to the topic");
  // the study already held: one record, its number and its decision kept
  const held = s.order.filter((id) => s.evidence[id].identifiers.pmid === "31000001");
  assert.equal(held.length, 1);
  assert.equal(held[0], before, "its number kept");
  assert.equal(s.evidence[held[0]].metadata_verified, true, "the registry's copy merged in");
  assert.equal(s.screening[held[0]].decision, "include");
  assert.ok(s.duplicates.some((x) => x.why === "doi" || x.why === "pmid"));
  // the new ones: numbered after the last of the first searches, every one screened, the one about engines excluded
  const fresh = s.order.filter((id) => ["W4100000001", "W4100000002", "W4100000003"].includes(s.evidence[id].identifiers.openalex));
  assert.equal(fresh.length, 3);
  assert.deepEqual(fresh, [...fresh].sort());
  assert.ok(fresh.every((id) => s.screening[id]));
  assert.equal(s.screening[fresh.find((id) => s.evidence[id].identifiers.openalex === "W4100000003")].decision, "exclude");
  assert.ok(fresh.some((id) => s.screening[id].decision === "include"), "a study the citations led to is included");
  assert.deepEqual({ ...s.chase, done: true }, { done: true, seeds: s.chase.seeds, found: 4, added: 3 });
  // the log and the methods tell the citation searching apart from the databases'
  const cites = s.searches.filter((x) => x.kind === "citations");
  assert.deepEqual(cites.map((x) => x.count), [2, 2]);
  // the counts are the search log's, for the sentence the page writes after the methods (the model is given none)
  const facts = methodsFacts(s);
  assert.equal(facts.facts.records_from_citation_searching, 4);
  assert.equal(facts.facts.records_found, s.searches.filter((x) => x.source !== "corpus" && !x.kind).reduce((a, x) => a + x.count, 0));
  assert.ok(!("records_from_citation_searching" in facts.prompt) && !("records_found" in facts.prompt));
});

test("the same study found in four sources is one record, with its registry's metadata", () => {
  const records = [fromGateway(EUROPEPMC[0]), fromGateway(PUBMED[0]), fromGateway(PUBMED[1]), fromGateway({ ...PUBMED[1], identifiers: { doi: "10.1016/J.JEP.2020.000002" }, ref: "doi:x" })];
  const { unique, duplicates } = dedupe(records);
  assert.equal(unique.length, 2);
  assert.deepEqual(duplicates.map((d) => d.why), ["doi", "doi"]);
  const one = unique[0];
  assert.equal(one.metadata_verified, true, "PubMed's word over Europe PMC's");
  assert.deepEqual(one.source_locations.map((l) => l.source).sort(), ["europepmc", "pubmed"]);
  assert.match(one.abstract, /Code is available/, "the longer abstract kept");
  assert.equal(one.identifiers.pmcid, "PMC8000001");
});

test("what the screening excludes it excludes for a reason: retracted, nothing to read, out of the years, about something else", async () => {
  const { s } = await review();
  const of = (pmid) => s.screening[s.order.find((id) => s.evidence[id].identifiers.pmid === String(pmid))];
  assert.deepEqual([of(31000005).decision, of(31000005).reason], ["exclude", "retracted publication"]);
  assert.equal(of(31000006).reason, "no abstract to screen or extract from");
  assert.equal(of(31000007).reason, "published before the years searched");
  // about something else: the screening's relevance judgement, named as such in the flow
  assert.deepEqual([of(31000008).decision, of(31000008).by], ["exclude", "relevance"]);
  for (const x of Object.values(s.screening)) if (x.decision === "exclude") assert.ok(x.reason.trim());
});

test("a finding stands only with its source's words, a sample size only if its source states it", async () => {
  const { s } = await review(CONFIG, { faults: { misquote: true } });
  for (const id of included(s)) {
    const r = s.evidence[id];
    assert.ok(r.key_findings.every((f) => !/invented/.test(f.text)), "the misquoted finding was dropped");
    assert.equal(r.sample_size, null, "9999 is in no source");
    assert.ok(["partial", "failed"].includes(r.verification_status));
  }
  assert.equal(s.gates.R4.status, "pass", "what stands, stands on its source");
  const trial = s.evidence[s.order.find((id) => s.evidence[id].identifiers.pmid === "31000003")];
  assert.ok(quoteFound(trial.key_findings[0].quote, trial.abstract));
});

test("a citation made up is revised away — or, the reviser stubborn, its sentence withheld from the text and listed, never marked in it", async () => {
  const fixed = await review(CONFIG, { faults: { fabricate: true } });
  assert.ok(!allText(fixed.s).includes("ev_999999"));
  assert.equal(fixed.s.gates.R2.status === "fail", false);
  assert.ok(fixed.s.rounds >= 1);
  const stuck = await review(CONFIG, { faults: { fabricate: true, stubborn: true } });
  assert.ok(!allText(stuck.s).includes("ev_999999"), "no record of that id: the sentence goes");
  assert.ok(MARKS.every((m) => !allText(stuck.s).includes(m)), "no sentence is marked in the text");
  assert.ok(stuck.s.withheld.some((x) => x.sentence.includes("ev_999999") && x.why.some((y) => /^R2:/.test(y))), "withheld, with why");
  assert.ok(stuck.s.issues.some((i) => i.from === "withheld" && /ev_999999|further trial/.test(i.message)));
  assert.notEqual(stuck.s.gates.R2.status, "fail", "what stands cites records a search returned (a preprint unconfirmed by its registry is a warning)");
  assert.equal(stuck.s.rounds, 2, "two rounds at most");
});

test("a number no source states is flagged; unrevised, its sentence is withheld and listed", async () => {
  const { s } = await review(CONFIG, { faults: { invent: true, stubborn: true } });
  assert.ok(!allText(s).includes("0.97"), "withheld from the text");
  assert.ok(s.withheld.some((x) => x.sentence.includes("0.97") && x.why.some((y) => /^R6:/.test(y))));
  assert.equal(s.gates.R6.status, "pass", "what stands states its sources' numbers");
  const ok = await review(CONFIG, { faults: { invent: true } });
  assert.ok(!allText(ok.s).includes("0.97"), "revised away");
  assert.equal(ok.s.withheld.length, 0, "nothing left to withhold");
});

test("an ancient text is no proof of clinical efficacy: the sentence that says so is revised, or withheld", async () => {
  const stuck = await review(TM, { faults: { efficacy: true, stubborn: true } });
  assert.ok(!/clinically effective/.test(allText(stuck.s)), "withheld from the text");
  assert.ok(stuck.s.withheld.some((x) => /clinically effective/.test(x.sentence) && x.why.some((y) => /^R9:/.test(y))));
  // listed for the authors with every reason it failed (R5's and R9's)
  assert.ok(stuck.s.issues.some((i) => i.from === "withheld" && /R9: an ancient text's association presented as clinical efficacy/.test(i.message)));
  const fixed = await review(TM, { faults: { efficacy: true } });
  assert.notEqual(fixed.s.gates.R9.status, "fail");
  assert.ok(!/clinically effective/.test(allText(fixed.s)));
  // and the classics were searched through the runtime by era, and read whole once, before their screening
  const asked = fixed.w.t.asked.map(([n]) => n);
  assert.deepEqual([...new Set(asked)].sort(), ["bridge.reverse", "classics.canon", "classics.get_passage", "classics.search"]);
  assert.equal(asked.filter((n) => n === "classics.search").length, 10, "two names, each without bounds and in each of the four eras");
  assert.equal(asked.filter((n) => n === "classics.get_passage").length, 2, "each passage read whole once, not again at the extraction");
  assert.deepEqual(fixed.s.classics.names, ["桂枝汤", "消渴"]);
  assert.equal(fixed.s.spent.local_tools, asked.length, "every runtime call counted");
  const classical = included(fixed.s).map((id) => fixed.s.evidence[id]).filter((r) => r.source_type === "classical_text");
  assert.ok(classical.length === 2 && classical.every((r) => r.full_text_access && r.metadata_verified));
});

test("a disagreement the writing leaves out is repaired in the section holding both sides — or, the reviser stubborn, fails R8 and is listed", async () => {
  const { s } = await review(CONFIG, { faults: { skipConflict: true } });
  assert.equal(s.conflicts.length, 1);
  assert.equal(s.gates.R8.status, "pass", "repaired: one sentence cites both sides");
  assert.ok(sentences(allText(s)).some((x) => x.includes(s.conflicts[0].a) && x.includes(s.conflicts[0].b)));
  const stuck = await review(CONFIG, { faults: { skipConflict: true, stubborn: true } });
  assert.equal(stuck.s.gates.R8.status, "fail");
  assert.match(stuck.s.gates.R8.problems[0], /disagree on the benefit/);
  assert.ok(stuck.s.gates.R10.problems.some((p) => p.startsWith("R8")));
  assert.equal(stuck.s.rounds, 2, "two rounds of repair, at most");
  const ok = await review();
  assert.equal(ok.s.gates.R8.status, "pass");
});

test("an answer that is not JSON is asked again, once", async () => {
  const { s, w } = await review(CONFIG, { faults: { badJSON: true } });
  assert.equal(s.status, "succeeded");
  assert.deepEqual(w.m.calls.slice(0, 2).map((c) => c.call), ["understand", "understandr"]);
});

test("a page closed mid-review takes it up where it was, and spends nothing twice", async () => {
  const whole = await review();
  const w = deps();
  const stop = new AbortController();
  const save = w.d.save;
  let saves = 0;
  w.d.save = async (s) => { await save(s); if (++saves === 3) stop.abort(); }; // after the first search was saved
  const s = newState("rv_test00000002", CONFIG, {}, "", T0);
  await run(s, { ...w.d, signal: stop.signal });
  assert.deepEqual([s.status, s.stage, s.step], ["paused", 2, 1], "stopped in discovery, its first search done");
  const resumed = structuredClone(s); // as the page reads it back
  await run(resumed, w.d);
  assert.equal(resumed.status, "succeeded");
  assert.equal(resumed.order.length, whole.s.order.length, "no record found twice");
  assert.deepEqual(w.g.spent, whole.w.g.spent, "the gateway spent what one run spends");
  const asked = w.g.asked.map((a) => a.call_id);
  assert.equal(new Set(asked).size, asked.length, "no call asked twice");
  // a page that died after a search's answer and before its save: the search asked again is told so, and spends nothing
  const lost = deps();
  const start = newState("rv_test00000003", CONFIG, {}, "", T0);
  await run(start, lost.d);
  const before = { ...lost.g.spent };
  const snapshot = structuredClone(lost.saved[2]); // saved after the first search; the others' answers were then lost
  await run(snapshot, lost.d);
  assert.equal(snapshot.status, "succeeded");
  assert.deepEqual(lost.g.spent, before, "nothing spent twice");
  assert.ok(lost.g.asked.some((a, i) => lost.g.asked.findIndex((b) => b.call_id === a.call_id) < i), "the lost calls were asked again");
});

test("a review's generation has no budget: past the token bounds it once had it writes on to its end, and a refused report stops nothing (ADR 0054)", async () => {
  // the bounds of an older server, far below what a review spends: read, and bounding nothing
  const { s, w } = await review(CONFIG, {}, { input_tokens: 2_000, output_tokens: 1_200 });
  assert.equal(s.status, "succeeded", JSON.stringify(s.error));
  assert.ok(s.spent.input_tokens > 2_000 && s.spent.output_tokens > 1_200, "it spent past them");
  assert.ok(!s.issues.some((i) => /token budget/.test(i.message)), "nothing left out for want of tokens");
  const asked = w.m.calls.map((c) => c.call);
  assert.ok(asked.includes("coherence") && asked.some((c) => /^polish-/.test(c)), "the reading of the whole and the editing pass were made");
  // a server that still bounds tokens refuses their report: the page's own count stands, and the review goes on
  const old = deps();
  const report = old.d.report;
  old.d.report = async (x) => {
    if (x.input_tokens || x.output_tokens) throw Object.assign(new Error("this review's budget of output_tokens (30000) would be passed"), { code: "taot_review_budget_exhausted" });
    return report(x);
  };
  const t = newState("rv_test00000005", CONFIG, {}, "", T0);
  await run(t, old.d);
  assert.equal(t.status, "succeeded", JSON.stringify(t.error));
  assert.equal(t.spent.model_calls, s.spent.model_calls);
  // a review its budget stopped before (failed: "budget", in its writing) is taken up where it stopped, as the page
  // resumes a failed review, and finished — nothing it had done done again
  const stopped = structuredClone(w.saved.find((x) => STAGES[x.stage] === "writing" && x.step > 0));
  Object.assign(stopped, { status: "failed", error: { stage: "writing", code: "budget", message: "the review's token budget is spent (at writing)" } });
  const calls = w.m.calls.length;
  const done = structuredClone(stopped);
  Object.assign(done, { status: "paused", error: null }); // app.js: resume
  await run(done, w.d);
  assert.equal(done.status, "succeeded", JSON.stringify(done.error));
  assert.equal(done.sections.length, s.sections.length);
  assert.ok(done.sections.every((x) => String(x.text || "").trim()), "every section written");
  for (const id of citedIn(allText(done))) assert.ok(included(done).includes(id), `${id} is an included record`);
  assert.ok(done.release && !done.issues.some((i) => i.severity === "fail"), "assembled, and released as a review run straight through is");
  assert.ok(!w.m.calls.slice(calls).some((c) => c.stage !== "writing" && STAGES.indexOf(c.stage) < STAGES.indexOf("writing")), "no stage before it asked again");
  // a search the gateway's bounds refuse ends the searching, listed — the review goes on with what it found
  const few = await review(CONFIG, { gw: { budget: { tool_calls: 2, candidates: 300, fulltexts: 30 } } });
  assert.equal(few.s.searches.filter((x) => x.status === "ok").length, 2);
  assert.ok(few.s.issues.some((i) => /searching stopped: taot_review_budget_exhausted/.test(i.message)));
  assert.ok(["succeeded", "failed"].includes(few.s.status));
});

// ------------------------------------------------------------------ the parts
test("four styles: numbered by first citation, or by author and year — and a field no source gave is left out", () => {
  const r = fromGateway(PUBMED[2]);
  r.evidence_id = "ev_000001";
  const many = { ...fromGateway(PUBMED[0]), evidence_id: "ev_000002", authors: Array.from({ length: 8 }, (_, i) => ({ family: `A${i}`, given: "B" })) };
  assert.equal(reference(r, "vancouver"), "Zhang L, Wang XY. A randomized controlled trial of an AI-selected herbal formula for functional dyspepsia. Phytomedicine. 2022;268:113571. doi:10.1016/j.phymed.2022.000003");
  assert.match(reference(many, "vancouver"), /^A0 B, A1 B, A2 B, A3 B, A4 B, A5 B, et al\./);
  assert.equal(reference(r, "apa"), "Zhang, L., & Wang, X. Y. (2022). A randomized controlled trial of an AI-selected herbal formula for functional dyspepsia. Phytomedicine, 268, 113571. https://doi.org/10.1016/j.phymed.2022.000003");
  assert.match(reference(r, "gbt7714"), /^ZHANG L, WANG X Y\. .*\[J\]\. Phytomedicine, 2022, 268: 113571\. DOI:10\.1016/);
  assert.match(reference(r, "harvard"), /^Zhang, L\. and Wang, X\.Y\. \(2022\) 'A randomized/);
  const bare = { ...r, journal: null, volume: null, pages: null, identifiers: { ...r.identifiers, doi: null, pmid: null } };
  assert.equal(reference(bare, "vancouver"), "Zhang L, Wang XY. A randomized controlled trial of an AI-selected herbal formula for functional dyspepsia. 2022.");
  const byId = new Map([["ev_000001", r], ["ev_000002", many], ["ev_000003", { ...r, evidence_id: "ev_000003" }], ["ev_000005", { ...r, evidence_id: "ev_000005" }]]);
  const numbers = new Map([["ev_000001", 1], ["ev_000002", 2], ["ev_000003", 3], ["ev_000005", 5]]);
  assert.equal(renderCitations("x [ev_000001; ev_000002; ev_000003; ev_000005]. y [ev_000009].", "vancouver", byId, numbers), "x [1-3,5]. y [ev_000009].");
  assert.equal(renderCitations("x [ev_000001; ev_000002].", "apa", byId, numbers), "x (Zhang & Wang, 2022; A0 et al., 2021).");
  assert.equal(renderCitations("x [ev_000001].", "harvard", byId, numbers), "x (Zhang and Wang 2022).");
});

test("the gates' readers: sentences, numbers, words, efficacy, length", () => {
  assert.deepEqual(sentences("Zhang et al. found 0.91 AUC [ev_000001]. Next one! 中文句子。"), ["Zhang et al. found 0.91 AUC [ev_000001].", "Next one!", "中文句子。"]);
  assert.deepEqual(numbersIn("In 1,204 compounds the AUC was 0.91 (35%) [ev_000012]; see Section 3."), ["1204", "0.91", "35"]);
  assert.ok(termsOf("Deep learning models predicted targets").has("deep"));
  assert.ok(termsOf("中医药研究").has("中医"));
  assert.ok(claimsEfficacy("This proves the formula is clinically effective [ev_000001].", "en"));
  assert.ok(claimsEfficacy("此方疗效确切。", "zh"));
  assert.ok(!claimsEfficacy("The passage describes the formula's place in the canon.", "en"));
  assert.equal(wordCount("Two words [ev_000001; ev_000002]"), 2);
  assert.equal(wordCount("中医药"), 2);
  assert.ok(quoteFound("“reached an AUC of 0.91”", "The model reached an AUC of 0.91 on held-out targets."));
  assert.ok(!quoteFound("AUC", "The AUC"), "too short to say anything");
});

test("the exports open as what they say they are", async () => {
  const { s } = await review(TM);
  const m = manuscriptOf(s, "Tao-R1");
  const md = markdown(m, s);
  assert.match(md, /^# Artificial Intelligence/);
  assert.match(md, /## References\n\n1\. /);
  assert.match(md, /AI-assistance disclosure/);
  const unzip = (bytes) => { const t = new TextDecoder().decode(bytes); return t; };
  const word = unzip(docx(m, s));
  assert.ok(word.startsWith("PK") && word.includes("word/document.xml") && word.includes("Artificial Intelligence-Driven Drug Discovery"));
  const sheet = unzip(xlsx(evidenceRows(s)));
  assert.ok(sheet.includes("xl/worksheets/sheet1.xml") && sheet.includes("evidence_id") && sheet.includes("retracted"));
  const refs = referencesOf(m, s);
  const bib = bibtex(refs);
  assert.equal((bib.match(/^@/gm) || []).length, refs.length);
  assert.match(bib, /doi = \{10\.1016\/j\.jep\.2021\.000001\}/);
  assert.match(bib, /@book\{.*\n.*title = \{伤寒论\}/);
  const r = ris(refs);
  assert.equal((r.match(/^TY  - /gm) || []).length, refs.length);
  assert.equal((r.match(/^ER  - /gm) || []).length, refs.length);
  // the manuscript's own headings and punctuation, in each language it can be written in
  assert.match(md, /^\*\*Abstract\.\*\* /m);
  assert.match(md, /^\*\*Keywords:\*\* \S/m);
  const zh = markdown({ ...m, language: "zh", keywords: ["中医药", "人工智能"] }, s);
  assert.match(zh, /^\*\*摘要：\*\* /m);
  assert.match(zh, /^\*\*关键词：\*\* 中医药；人工智能$/m);
  assert.match(zh, /^## 参考文献$/m);
  assert.match(markdown({ ...m, language: "fr", keywords: ["a", "b"] }, s), /^\*\*Mots-clés\u00a0:\*\* a\u00a0; b$/m);
  for (const lang of ["en", "zh", "zh-Hant", "ja", "ko", "fr", "de", "es", "ru"]) {
    const l = labelsFor(lang);
    assert.ok(l.abstract && l.keywords && l.references && l.disclosure && l.issues && l.gates && l.stop && l.colon && l.sep, lang);
    assert.ok(lang === "en" || l.references !== "References", `${lang} has its own headings`);
  }
  assert.equal(labelsFor("xx"), labelsFor("en"));
  assert.equal(fileName('A/B: "c"?', "docx"), "A B c.docx");
  // a cell that would be a formula is defused
  assert.ok(new TextDecoder().decode(xlsx([["h"], ["=HYPERLINK(1)"]])).includes("'=HYPERLINK(1)"));
});

test("a configuration is checked the same in the page and the site; verification cannot be turned off", () => {
  assert.equal(checkConfig({ ...CONFIG, verification: false }).ok, false);
  assert.equal(checkConfig({ ...CONFIG, type: "systematic" }).ok, false);
  const a = checkConfig(CONFIG);
  const b = checkConfig({ ...CONFIG, topic: ` ${CONFIG.topic}\n` });
  assert.equal(canonical(a.config), canonical(b.config));
});

// ------------------------------------------------------------------ the reproducibility kit's failure modes
// (Literature Review Tools Reproducibility Kit v2, its TaoChronos probes TC-03, TC-10 and TC-12 to TC-16)

/** A record as the gateway gives it, numbered and included.  @param {any} o */
const rec = (o) => ({ ...fromGateway({ source_type: "journal_article", journal: "J", metadata_verified: true, provenance: { source: "pubmed", retrieved_at: "2026-12-15T00:00:00.000Z" },
  ...o, identifiers: { doi: o.doi ?? null, pmid: o.pmid ?? null } }), evidence_id: o.id ?? null, ...(o.findings ? { key_findings: o.findings } : {}) });
/** What the gates read, for one section's text over the records given (all included).  @param {string} language @param {any[]} records @param {string} text */
const viewOf = (language, records, text, critic = new Map()) => ({ config: { language, words: 3000 }, question: { objective: "x", concepts: [{ term: "x" }] }, protocol: {},
  searches: [], evidence: new Map(records.map((r) => [r.evidence_id, r])), screening: new Map(records.map((r) => [r.evidence_id, { decision: "include", reason: "meets the criteria" }])),
  conflicts: [], abstract: "", critic, methods: { facts: {} }, budgetWords: 99999, sections: [{ key: "m", role: "modern", heading: "Modern evidence", text }] });

test("a quotation spaced otherwise than its source is found, and said to be approximate — never a word or a number made by taking out a space (TC-03)", () => {
  assert.equal(quoteMatch("reached an AUC of 0.91", "The model reached an AUC of 0.91 on held-out targets."), "exact");
  assert.equal(quoteMatch("HR = 0.72 (95% CI 0.60 to 0.86)", "A-B test: HR=0.72 (95% CI 0.60 to 0.86) overall."), "approximate");
  assert.equal(quoteMatch("HR=0.72 (95% CI 0.60-0.86)", "ＨＲ＝０．７２（95% CI 0.60–0.86）"), "approximate", "full-width forms and a dash's form aside");
  assert.equal(quoteMatch("治疗组 肿瘤未见明显缩小", "治疗组肿瘤未见明显缩小。"), "approximate", "Chinese sets no space between words");
  assert.equal(quoteMatch("no table difference in pain", "a notable difference in pain"), null, "the space between two words stays");
  assert.equal(quoteMatch("a total of 10 0 patients enrolled", "a total of 100 patients enrolled"), null, "nor are two numbers one");
  assert.equal(quoteMatch("p < 0.05 for the primary endpoint", "p>0.05 for the primary endpoint"), null);
  assert.equal(quoteMatch("HR=0.72", "HR = 0.72"), null, "too short to say anything, spaced or not");
  assert.equal(quoteFound("HR = 0.72 (95% CI 0.60 to 0.86)", "HR=0.72 (95% CI 0.60 to 0.86)"), false, "word for word is word for word");
  // R4: a finding whose quote is its source's words only once its spacing is set aside stands, and is listed for a person
  const r = rec({ id: "ev_000001", pmid: "1", title: "A trial of X", publication_year: 2024, abstract: "Overall, HR=0.72 (95% CI 0.60 to 0.86) for death with X.",
    findings: [{ text: "X lowered the hazard of death.", quote: "HR = 0.72 (95% CI 0.60 to 0.86)", location: "abstract", match: "approximate" }] });
  const g = verify(viewOf("en", [r], "X lowered the hazard of death [ev_000001].")).gates.R4;
  assert.equal(g.status, "warn");
  assert.match(g.problems.join("\n"), /ev_000001: a finding's quote is in its source only with its spacing set aside — to be confirmed by a person/);
  // and the evidence table says so beside it
  const rows = evidenceRows({ order: ["ev_000001"], evidence: { ev_000001: r }, screening: { ev_000001: { decision: "include", reason: "" } } });
  assert.match(String(rows[1][15]), /^"HR = 0\.72 \(95% CI 0\.60 to 0\.86\)" \(approximate: its spacing differs from the source's — to be confirmed\)$/);
});

test("without an independent reading, a Chinese sentence is read against Chinese sources by its character pairs; one nothing can read is listed as unverified, never passed as read (TC-10)", () => {
  const zh = rec({ id: "ev_000002", pmid: "2", title: "针刺治疗膝骨关节炎的随机对照试验", publication_year: 2024, language: "chi",
    abstract: "目的：评价针刺治疗膝骨关节炎的临床疗效。结果：治疗8周后，针刺组疼痛评分显著低于对照组。结论：针刺可有效缓解膝骨关节炎患者的疼痛，改善关节功能。" });
  const en = rec({ id: "ev_000001", pmid: "1", title: "Acupuncture for knee osteoarthritis", publication_year: 2024, language: "eng",
    abstract: "Acupuncture reduced knee pain scores more than sham acupuncture over eight weeks." });
  const r5 = (lang, records, text, critic) => { const out = verify(viewOf(lang, records, text, critic)); return { flags: out.flags.filter((f) => f.gate === "R5"), gate: out.gates.R5 }; };
  // unsupported: flagged, as an English sentence would be
  const off = r5("zh", [zh], "艾灸显著改善了老年女性的慢性失眠[ev_000002]。");
  assert.deepEqual(off.flags.map((f) => f.why), ["its words are not in what it cites"]);
  assert.equal(off.gate.status, "fail");
  // supported, in simplified or traditional characters (read simplified): not flagged
  assert.deepEqual(r5("zh", [zh], "针刺可有效缓解膝骨关节炎患者的疼痛[ev_000002]。").flags, []);
  assert.deepEqual(r5("zh-Hant", [zh], "針刺可有效緩解膝骨關節炎患者的疼痛[ev_000002]。").flags, []);
  // a Chinese sentence citing an English abstract, no verdict: no reading of words can judge it — listed, not flagged
  const across = r5("zh", [en], "针刺可缓解膝骨关节炎的疼痛[ev_000001]。");
  assert.deepEqual(across.flags, []);
  assert.equal(across.gate.status, "warn");
  assert.match(across.gate.problems.join("\n"), /Modern evidence: 1 cited sentence\(s\) not checked against what they cite — .*their support is unverified/);
  // nor is a classical passage read word for word against a sentence in English (a modern sentence restates it)
  const passage = { ...rec({ id: "ev_000003", title: "伤寒论", publication_year: 200, abstract: "太阳中风，阳浮而阴弱……桂枝汤主之。" }), source_type: "classical_text", language: "lzh" };
  const classical = r5("en", [passage], "The Shanghan lun treats wind strike of the greater yang with Guizhi decoction [ev_000003].");
  assert.deepEqual(classical.flags, []);
  assert.equal(classical.gate.status, "warn");
  // where the independent reading judged a sentence, its verdict stands, and nothing is listed
  assert.equal(r5("zh", [en], "针刺可缓解膝骨关节炎的疼痛[ev_000001]。", new Map([["m", [{ i: 0, verdict: "supported", reason: "" }]]])).gate.status, "pass");
});

test("a year window given the wrong way round is turned round and said: the searches ask for the years, and the review goes on (TC-12)", async () => {
  assert.deepEqual(yearsOf(2026, 2000), { from: 2000, to: 2026, reversed: true });
  assert.deepEqual(yearsOf(2000, 2026), { from: 2000, to: 2026, reversed: false });
  assert.deepEqual(yearsOf(1700, 2026), { from: null, to: 2026, reversed: false }, "a bound out of 1800–2100 is none");
  const w = deps();
  const model = w.d.model;
  w.d.model = async (ask, meta) => {
    const out = await model(ask, meta);
    return { ...out, text: out.text.replace(/"years":\{"from":2000,"to":2026\}/g, '"years":{"from":2026,"to":2000}') };
  };
  const s = newState("rv_test00000012", CONFIG, {}, "", T0);
  await run(s, w.d);
  assert.equal(s.status, "succeeded", JSON.stringify(s.error));
  assert.deepEqual([s.question.years, s.protocol.years], [{ from: 2000, to: 2026 }, { from: 2000, to: 2026 }]);
  const searches = w.g.asked.filter((x) => x.action === "search");
  assert.ok(searches.length && searches.every((x) => x.from === 2000 && x.to === 2026));
  const said = (x) => [x.some((i) => i.gate === "R0" && i.message === "the question's year window was reversed (2026–2000): read as 2000–2026"),
    x.some((i) => i.gate === "R1" && i.message === "the protocol's year window was reversed (2026–2000): searched and screened as 2000–2026")];
  assert.deepEqual(said(s.issues), [true, true]);
  assert.deepEqual(said(reverify(s, [s.sections[0].key]).issues), [true, true], "said still once an author's edit is verified again");
  assert.ok(included(s).length >= 5, "the review found its evidence");
  const of = (pmid) => s.screening[s.order.find((id) => s.evidence[id].identifiers.pmid === String(pmid))];
  assert.equal(of(31000007).reason, "published before the years searched", "the year rule as before: 1998 is before 2000");
});

test("one record a work: one DOI one record, its copies' differences noted; two DOIs two works whatever their title; a short title one with its year and first author; one title a year apart two, flagged for a person (TC-13 to TC-16)", () => {
  const E = (o) => rec({ ref: o.ref, title: o.title, publication_year: o.year ?? null, doi: o.doi, pmid: o.pmid, authors: o.authors || [] });
  const run1 = (...list) => { const { unique, duplicates } = dedupe(list); return { unique, duplicates, possible: possibleDuplicates(unique).map((x) => `${x.a.ref} · ${x.b.ref}: ${x.why}`) }; };
  // TC-13: one DOI on two titles and years: one record (a DOI names one work), what they said differently noted
  const a = run1(E({ ref: "doi:a1", doi: "10.1234/a", title: "Acupuncture for knee pain", year: 2020 }), E({ ref: "doi:a2", doi: "10.1234/A", title: "Moxibustion for asthma", year: 2017 }));
  assert.equal(a.unique.length, 1);
  assert.deepEqual(a.duplicates, [{ kept: "doi:a1", dropped: "doi:a2", why: "doi", conflict: 'titles differ ("Acupuncture for knee pain" and "Moxibustion for asthma"); years differ (2020 and 2017)' }]);
  // … and none where the copies agree: a subtitle left out, a misprint, the title's translation, online first and in print
  for (const [x, y] of [["Acupuncture for knee pain: a randomized trial", "Acupuncture for knee pain"], ["Accupuncture for knee osteoarthritis: a trial", "Acupuncture for knee osteoarthritis: a trial"],
    ["Acupuncture for knee pain: a randomized trial", "针刺治疗膝痛的随机对照试验"]]) {
    assert.equal(run1(E({ ref: "d1", doi: "10.1/x", title: x, year: 2020 }), E({ ref: "d2", doi: "10.1/x", title: y, year: 2021 })).duplicates[0].conflict, undefined, `${x} | ${y}`);
  }
  assert.match(run1(E({ ref: "p1", pmid: "1", doi: "10.1/a", title: "A title long enough to be a key of its own here", year: 2020 }),
    E({ ref: "p2", pmid: "1", doi: "10.1/b", title: "A title long enough to be a key of its own here", year: 2020 })).duplicates[0].conflict, /^different DOIs 10\.1\/a and 10\.1\/b$/);
  // TC-14: the same long title and year under two DOIs: two works, listed for a person (a preprint and its journal version?)
  const b = run1(E({ ref: "doi:sr1", doi: "10.1234/sr.1", title: "Acupuncture for chronic knee pain: a systematic review and meta-analysis", year: 2024 }),
    E({ ref: "doi:sr2", doi: "10.5678/sr.2", title: "Acupuncture for Chronic Knee Pain: A Systematic Review and Meta-Analysis", year: 2024 }));
  assert.deepEqual([b.unique.length, b.duplicates.length], [2, 0]);
  assert.deepEqual(b.possible, ["doi:sr1 · doi:sr2: the same title and year, but DOIs 10.1234/sr.1 and 10.5678/sr.2"]);
  // TC-15: a Chinese title of six characters says as much as a long one
  const c = run1(E({ ref: "t1", title: "膝痛随访研究", year: 2024 }), E({ ref: "t2", title: "膝痛随访研究。", year: 2024 }));
  assert.deepEqual([c.unique.length, c.duplicates[0].why], [1, "title"]);
  // a short title, with its year and its first author; under two first authors two works; with none, kept apart and listed
  const lee = [{ family: "Lee", given: "A" }];
  assert.deepEqual(run1(E({ ref: "s1", title: "Acupuncture for knee pain", year: 2020, authors: lee }), E({ ref: "s2", title: "Acupuncture for knee pain.", year: 2020, authors: [{ family: "LEE" }] }))
    .duplicates.map((d) => d.why), ["short"]);
  const kim = run1(E({ ref: "s1", title: "Acupuncture for knee pain", year: 2020, authors: lee }), E({ ref: "s2", title: "Acupuncture for knee pain", year: 2020, authors: [{ family: "Kim" }] }));
  assert.deepEqual([kim.unique.length, kim.possible], [2, []]);
  assert.deepEqual(run1(E({ ref: "s1", title: "Acupuncture for knee pain", year: 2020 }), E({ ref: "s2", title: "Acupuncture for knee pain", year: 2020 })).possible,
    ["s1 · s2: the same short title and year, and no first author to tell them apart"]);
  const ai = run1(E({ ref: "s1", title: "AI", year: 2020, authors: lee }), E({ ref: "s2", title: "AI", year: 2020, authors: lee }));
  assert.deepEqual([ai.unique.length, ai.possible], [2, []], "a title saying too little is no key, and no flag");
  // TC-16: one title a year apart (online first and in print?), or one of the two undated: two records, listed for a person
  const title = "Herbal formula X for chronic insomnia in older adults";
  assert.deepEqual(run1(E({ ref: "y1", title, year: 2023 }), E({ ref: "y2", title, year: 2024 })).possible, ["y1 · y2: the same title a year apart (2023 and 2024)"]);
  assert.deepEqual(run1(E({ ref: "y1", title, year: 2023 }), E({ ref: "y2", title })).possible, ["y1 · y2: the same title, one of the two undated (the other 2023)"]);
  assert.deepEqual(run1(E({ ref: "y1", title, year: 2021 }), E({ ref: "y2", title, year: 2024 })).possible, [], "three years apart: two works");
  // a classical passage is no title's work: its witnesses are classics.js's to fold
  assert.deepEqual(possibleDuplicates([{ ...E({ ref: "c1", title, year: 2023 }), source_type: "classical_text" }, { ...E({ ref: "c2", title, year: 2024 }), source_type: "classical_text" }]), []);
});

test("the authors are told: a merge whose copies disagreed and the records that may be one work, in the issues, R3 and the verification report (TC-13, TC-16)", async () => {
  // a Crossref copy of a PubMed study under its DOI, with another title and year: made one, and the difference listed
  const odd = { ...CROSSREF[0], title: "Herbal medicine networks for inflammatory pathways in another cohort", publication_year: 2015 };
  const w = deps({ gw: { sources: { ...SOURCES, crossref: [odd] } } });
  const s = newState("rv_test00000013", CONFIG, {}, "", T0);
  await run(s, w.d);
  assert.equal(s.status, "succeeded", JSON.stringify(s.error));
  const dup = s.duplicates.find((d) => d.conflict);
  assert.ok(dup && /titles differ .*; years differ \(2020 and 2015\)$/.test(dup.conflict), JSON.stringify(s.duplicates));
  const listed = (x) => x.some((i) => i.gate === "R3" && i.severity === "warn" && i.message.startsWith(`${dup.dropped} was made one with ${dup.kept} by their DOI, but titles differ`));
  assert.ok(listed(s.issues));
  assert.ok(listed(reverify(s, [s.sections[0].key]).issues), "and still once an author's edit is verified again");
  const report = verificationReport(manuscriptOf(s, "Tao-R1"), s);
  assert.match(report, new RegExp(`- ${dup.dropped.replace(/[.]/g, "\\.")} → ${dup.kept} \\(doi\\) — \\*\\*to be confirmed by a person\\*\\*: titles differ`));
  // two included records of one title a year apart: R3 warns, and the report lists them apart from the duplicates removed
  const [x, y] = included(s);
  s.evidence[y] = { ...s.evidence[y], title: s.evidence[x].title, publication_year: s.evidence[x].publication_year + 1, identifiers: { ...s.evidence[y].identifiers, doi: null, pmid: null, pmcid: null } };
  const gates = verify({ ...viewOf("en", [s.evidence[x], s.evidence[y]], "x"), screening: new Map([[x, { decision: "include", reason: "" }], [y, { decision: "include", reason: "" }]]) }).gates;
  assert.equal(gates.R3.status, "warn");
  assert.deepEqual(gates.R3.problems, [`possibly one work twice: ${x} and ${y} — the same title a year apart (${s.evidence[x].publication_year} and ${s.evidence[y].publication_year})`]);
  const again = verificationReport(manuscriptOf(s, "Tao-R1"), s);
  assert.match(again, new RegExp(`## Possible duplicates, kept apart for the authors to decide\\n\\n- ${x} · ${y}: the same title a year apart \\(\\d{4} and \\d{4}\\) \\(include · include\\)`));
  for (const lang of ["en", "zh", "zh-Hant", "ja", "ko", "fr", "de", "es", "ru"]) assert.ok(labelsFor(lang).possible, lang);
});
