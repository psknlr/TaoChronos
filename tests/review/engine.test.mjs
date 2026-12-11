// 小道 · 科研综述's engine (web/js/review): the ten stages against a scripted world (./world.mjs) — a literature of fixed
// records, the gateway as the site answers, the runtime's classics, and a model with the faults the gates must catch.
// Run: node --test tests/review/engine.test.mjs

import assert from "node:assert/strict";
import test from "node:test";

import { checkConfig, canonical } from "../../web/js/review/config.js";
import { dedupe, fromGateway, numbersIn, quoteFound, termsOf } from "../../web/js/review/evidence.js";
import { bibtex, docx, evidenceRows, fileName, labelsFor, manuscriptOf, markdown, referencesOf, ris, xlsx } from "../../web/js/review/exports.js";
import { claimsEfficacy, sentences, wordCount } from "../../web/js/review/gates.js";
import { methodsFacts, newState, run, UNVERIFIED } from "../../web/js/review/pipeline.js";
const MARKS = Object.values(UNVERIFIED);
import { citedIn, reference, renderCitations } from "../../web/js/review/styles.js";
import { CONFIG, deps, EUROPEPMC, PUBMED, SOURCES } from "./world.mjs";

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
  // what it spent is within its budget, every model call reported, every step saved
  for (const k of ["input_tokens", "output_tokens"]) assert.ok(s.spent[k] <= s.budget[k]);
  assert.equal(w.reports.filter((r) => r.call_id.startsWith("m-")).length, s.spent.model_calls);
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

test("the budget is kept: a model call past it stops the review where it is, with what it has", async () => {
  const { s } = await review(CONFIG, {}, { output_tokens: 1200 });
  assert.equal(s.status, "failed");
  assert.equal(s.error.code, "budget");
  assert.ok(s.question && s.protocol, "what it had stays");
  assert.ok(s.spent.output_tokens <= 1200);
  // a search the gateway's budget refuses ends the searching, listed — the review goes on with what it found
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
