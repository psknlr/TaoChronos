// 小道 · 科研综述's manuscript: its standard figures and tables (figures.js), its prose as an editor reads it (prose.js),
// its structure (subheadings, paragraphs), the one editing pass and what it may not change, and the exports that carry
// the figures and tables.  Run: node --test tests/review/manuscript.test.mjs

import assert from "node:assert/strict";
import test from "node:test";

import { dedupe, fromGateway, numbersIn } from "../../web/js/review/evidence.js";
import { docx, manuscriptOf, markdown } from "../../web/js/review/exports.js";
import { designName, designsSpec, flowOf, flowSVG, labelOf, names, plan, sentenceFor, wrapText, yearsSpec } from "../../web/js/review/figures.js";
import { sentences } from "../../web/js/review/gates.js";
import { blocks, textOfBlocks } from "../../web/js/review/outline.js";
import { DATABASES, keeps, newState, run, textOfSection } from "../../web/js/review/pipeline.js";
import { proseFindings } from "../../web/js/review/prose.js";
import { reference } from "../../web/js/review/styles.js";
import { CONFIG, deps, PUBMED, SOURCES } from "./world.mjs";

const T0 = Date.UTC(2026, 10, 29, 22, 0, 0);
const TM = { ...CONFIG, type: "traditional", scope: "classical_modern" };
async function review(config = CONFIG, opts = {}) {
  const w = deps(opts);
  const s = newState("rv_test00000001", config, {}, "", T0);
  await run(s, w.d);
  return { s, w };
}
const sec = (key, text, role = "theme") => ({ key, heading: key, role, list: sentences(text), paragraphs: blocks(text).filter((b) => b.kind === "paragraph").map((b) => sentences(b.text)) });

test("the flow diagram counts what the review did: the searches as they returned, the duplicates, every decision", async () => {
  const { s } = await review(TM);
  const f = flowOf(s, DATABASES);
  const fromDb = s.searches.filter((x) => x.source !== "corpus" && x.kind !== "citations").reduce((a, x) => a + x.count, 0);
  assert.equal(f.databases.reduce((a, x) => a + x.n, 0), fromDb);
  assert.equal(f.identified, fromDb + f.citations + f.classical);
  assert.equal(f.screened, s.order.length);
  assert.equal(f.duplicates, f.identified - f.screened);
  assert.equal(f.excluded + f.included, f.screened, "every record screened was excluded or included");
  assert.equal(f.reasons.reduce((a, x) => a + x.n, 0), f.excluded);
  assert.equal(f.modern + f.registrations + f.passages, f.included);
  assert.ok(f.databases.every((d) => Object.values(DATABASES).includes(d.name)), "the databases by their names");
});

test("the figures and tables: numbered in the order they stand, placed after the section that introduces them, named in its text", async () => {
  const { s } = await review(TM);
  const { figures, tables } = plan(s, DATABASES);
  assert.deepEqual(figures.map((x) => [x.id, x.n, x.after]), [["flow", 1, "methods"], ["years", 2, "modern"], ["designs", 3, "modern"]]);
  assert.deepEqual(tables.map((x) => [x.id, x.n, x.after]), [["studies", 1, "methods"], ["classical", 2, "historical"]]);
  for (const x of [...figures, ...tables]) {
    const text = textOfSection(s, s.sections.find((y) => y.key === x.after));
    assert.ok(names(text, x.kind, x.n, "en"), `${x.id} is named in ${x.after}`);
  }
  assert.ok(!s.gates.R9.problems.some((p) => /named nowhere/.test(p)));
  // the tables, the references and the text hold the same records: every one included is cited, and referenced
  const m = manuscriptOf(s, "Tao-R1");
  const included = s.order.filter((id) => s.screening[id]?.decision === "include");
  assert.ok(included.every((id) => m.references.some((r) => r.id === id)), "every included study is referenced");
  assert.equal(m.references.length, included.length, "and nothing else is");
  assert.ok(m.tables[0].rows.every((r) => /^\[\d+\]$/.test(r[0])), "a numbered style's reference numbers in the table");
  // the figures carry their data, never more than the records give
  const years = figures.find((x) => x.id === "years").spec;
  assert.equal(years.rows.reduce((a, r) => a + r.n, 0), s.order.filter((id) => s.screening[id]?.decision === "include" && s.evidence[id].source_type !== "classical_text"
    && Number.isInteger(s.evidence[id].publication_year)).length);
});

test("the charts' data: the years between shown as none, a long span in five-year spans, the designs commonest first, too little no chart", () => {
  const r = (y, d) => ({ publication_year: y, study_design: d });
  const y = yearsSpec([r(2018), r(2021), r(2021)], "en");
  assert.deepEqual(y.rows.map((x) => [x.year, x.n]), [["2018", 1], ["2019", 0], ["2020", 0], ["2021", 2]]);
  assert.equal(yearsSpec([r(1950), r(1990), r(2021)], "en").rows[0].year, "1950–1954");
  assert.equal(yearsSpec([r(2020), r(2021)], "en"), null, "two studies: no chart");
  const d = designsSpec([r(2020, "review"), r(2021, "randomized_controlled_trial"), r(2022, "randomized_controlled_trial")], "zh");
  assert.deepEqual(d.rows.map((x) => x.design), ["随机对照试验", "综述"]);
  assert.equal(designName("in_silico", "de"), "In-silico-Studie");
  assert.equal(designName(null, "fr"), "Non rapporté");
});

test("how the text names a figure or a table, in each language — and a sentence that names it where the text does not", () => {
  assert.ok(names("as Figures 2 and 3 show", "figure", 3, "en"));
  assert.ok(!names("as Figure 12 shows", "figure", 1, "en"));
  assert.ok(names("见图2和图3。", "figure", 3, "zh"));
  assert.ok(names("показано на рис. 2 и 3", "figure", 3, "ru"));
  assert.ok(names("die Merkmale zeigt Tabelle 1", "table", 1, "de"));
  assert.ok(names("그림 2에 제시하였다", "figure", 2, "ko"));
  assert.equal(labelOf("figure", 2, "ja"), "図2");
  assert.equal(sentenceFor({ id: "flow", n: 1 }, "en"), "The search and selection are summarised in Figure 1.");
  assert.equal(sentenceFor({ id: "studies", n: 1 }, "zh"), "纳入研究的基本特征见表1。");
  assert.match(sentenceFor({ id: "years", n: 2 }, "ru"), /^Распределение .*рис\. 2\.$/);
  // what names a figure is no count: a figure's number is never taken for one
  assert.deepEqual(numbersIn("As Figures 2 and 3 show, 12 trials"), ["12"]);
  assert.deepEqual(numbersIn("见图2和图3，共纳入 14 项研究"), ["14"]);
  // and a number against Chinese, Japanese or Korean writing is a number
  assert.deepEqual(numbersIn("纳入14项研究，其中3项为随机对照试验"), ["14", "3"]);
  assert.deepEqual(numbersIn("그림 2에 따르면 9건"), ["9"]);
  assert.deepEqual(numbersIn("COVID19 and H2O"), []);
});

test("the flow diagram is SVG whose every text is escaped, its stages upright in Chinese", () => {
  const f = { databases: [{ name: "<b>DB</b> & co", n: 3 }], citations: 2, classical: 0, identified: 5, duplicates: 1, screened: 4, excluded: 2,
    reasons: [{ key: "not_eligible", n: 2 }], included: 2, modern: 2, registrations: 0, passages: 0, fulltexts: 1 };
  const en = flowSVG(f, "en").svg;
  assert.ok(en.startsWith("<svg") && en.includes("&lt;b&gt;DB&lt;/b&gt; &amp; co") && !en.includes("<b>DB"));
  assert.match(en, /Records identified \(n = 5\)/);
  const zh = flowSVG(f, "zh").svg;
  assert.ok(zh.includes("<tspan") && zh.includes(">检<") && zh.includes(">索<"), "the stages' characters one under another");
  assert.ok(wrapText("文献检索与筛选流程参照格式", 60, 11).every((ln) => ln.length <= 6));
});

test("the prose as an editor reads it: what is said twice, the stock phrases, the same opening, a paragraph too long", () => {
  const a = "Deep learning models trained on herb–target pairs reached high accuracy on held-out targets [ev_000001].";
  const found = proseFindings([
    sec("introduction", `${a} It is worth noting that the field is young.`, "introduction"),
    sec("theme_1", `Deep learning models trained on herb–target pairs reached high accuracy on held-out targets [ev_000002]. In recent years the methods changed. In recent years the data grew.`),
    sec("theme_2", "Moreover, the trials were small. Moreover, they were short. The designs varied. Moreover, follow-up was brief."),
  ], "en");
  const kinds = (k) => found.filter((f) => f.kind === k);
  assert.equal(kinds("repeat").length, 1);
  assert.equal(kinds("repeat")[0].section, "theme_1", "the later of the two is flagged");
  assert.ok(kinds("stock").some((f) => /worth noting/.test(f.why)), "a filler at its first use");
  assert.equal(kinds("stock").filter((f) => /in recent years/i.test(f.why)).length, 1, "a commonplace from its second use");
  assert.ok(kinds("opening").some((f) => f.section === "theme_2"), "a section opening its sentences alike");
  // Chinese: the summing-up phrase belongs to the conclusions
  const zh = proseFindings([sec("theme_1", "综上所述，证据有限。"), sec("conclusions", "综上所述，仍需更多研究。", "conclusions")], "zh");
  assert.deepEqual(zh.filter((f) => f.kind === "stock").map((f) => f.section), ["theme_1"]);
  // a near repeat in Chinese, three characters at a time
  const twice = proseFindings([sec("a", "深度学习模型在中药靶点预测中取得了较高的准确率，但外部验证仍然不足。"), sec("b", "深度学习模型在中药靶点预测中取得了较高的准确率，但外部验证仍显不足。")], "zh");
  assert.equal(twice.filter((f) => f.kind === "repeat").length, 1);
  // a paragraph too long to follow
  const long = Array.from({ length: 30 }, (_, i) => `Sentence ${["one", "two", "three"][i % 3]} adds another clause of words to this paragraph.`).join(" ");
  assert.ok(proseFindings([sec("a", long)], "en").some((f) => f.kind === "paragraph"));
});

test("a section's structure: its subheadings apart from its sentences, its paragraphs kept, a sentence never across two", () => {
  const text = "### Data sources\nThe first paragraph ends here. It has two sentences [ev_000001].\n\nThe second paragraph has no stop at its end\n\n### Models\nA third.";
  const b = blocks(text);
  assert.deepEqual(b.map((x) => x.kind), ["heading", "paragraph", "paragraph", "heading", "paragraph"]);
  assert.equal(b[0].text, "Data sources");
  assert.deepEqual(sentences(text), ["The first paragraph ends here.", "It has two sentences [ev_000001].", "The second paragraph has no stop at its end", "A third."]);
  assert.equal(textOfBlocks(b), "### Data sources\n\nThe first paragraph ends here. It has two sentences [ev_000001].\n\nThe second paragraph has no stop at its end\n\n### Models\n\nA third.");
  assert.equal(blocks("### 2.1 Numbered\ntext")[0].text, "Numbered", "a number the model gave a subheading is the manuscript's to give");
});

test("an edit keeps what a section says: its citations, its numbers, its figures named, its subheadings, most of its length", () => {
  const a = "### Models\nThe model reached an AUC of 0.91 [ev_000001]. Figure 2 shows the years. Some prose that says little and could be shorter.";
  const items = [{ kind: "figure", n: 2 }];
  assert.ok(keeps(a, a.replace("Some prose that says little and could be shorter.", "Prose that says a little, more briefly."), "en", items));
  assert.ok(!keeps(a, a.replace(" [ev_000001]", ""), "en", items), "a citation dropped");
  assert.ok(!keeps(a, a.replace("0.91", "0.93"), "en", items), "a number changed");
  assert.ok(!keeps(a, `${a} About 42 more.`, "en", items), "a number added");
  assert.ok(!keeps(a, a.replace("Figure 2 shows the years.", "The years are shown."), "en", items), "a figure no longer named");
  assert.ok(!keeps(a, a.replace("### Models", "### Methods"), "en", items), "a subheading changed");
  assert.ok(!keeps(a, "### Models\nThe model reached an AUC of 0.91 [ev_000001]. Figure 2.", "en", items), "most of it cut");
});

test("the editing pass mends the prose, and sets aside an edit that drops a citation, adds a number or mends nothing", async () => {
  // the same review with an editor that hands every section back as it was: the text before any edit (the world is the same)
  const idle = await review(TM, { faults: { idleEditor: true } });
  assert.equal(idle.s.status, "succeeded");
  assert.ok(idle.s.log.some((x) => /mended nothing/.test(x.note)) && !idle.s.log.some((x) => /edited for its prose/.test(x.note)));
  const { s } = await review(TM);
  assert.equal(s.status, "succeeded");
  assert.equal(s.polished, true);
  assert.ok(s.log.some((x) => /edited for its prose/.test(x.note)), "a section edited");
  const count = (st) => proseFindings(st.sections.map((x) => sec(x.key, x.text, x.role)), "en").length;
  assert.ok(count(s) < count(idle.s), `the prose's problems fewer (${count(idle.s)} → ${count(s)})`);
  // what the edits kept: every citation, every number, every figure named
  const cites = (st) => st.sections.flatMap((x) => x.text.match(/ev_\d{6}/g) || []).sort().join();
  assert.equal(cites(s), cites(idle.s));
  for (const fault of ["dropCitation", "addNumber"]) {
    const r = await review(TM, { faults: { [fault]: true } });
    assert.equal(r.s.status, "succeeded", fault);
    assert.ok(r.s.log.some((x) => /set aside — it changed what the section says/.test(x.note)), `${fault}: set aside`);
    // whatever was kept lost no citation and added no number (an edit where the fault found nothing to break may stand)
    assert.equal(cites(r.s), cites(idle.s), `${fault}: every citation kept`);
    const nums = (st) => st.sections.flatMap((x) => numbersIn(x.text)).sort().join();
    assert.equal(nums(r.s), nums(idle.s), `${fault}: no number added or lost`);
  }
});

test("the exports carry the figures and tables: Markdown's drawings and tables, Word's own tables and pictures, subheadings numbered", async () => {
  const { s } = await review(TM);
  s.sections.find((x) => x.role === "modern").text = `### Computational studies\n${s.sections.find((x) => x.role === "modern").text}\n\n### Clinical studies\nThe trials are few.`;
  const m = manuscriptOf(s, "Tao-R1");
  const md = markdown(m, s);
  assert.match(md, /!\[Figure 1\. Flow of the literature search[^\]]*\]\(data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+\)/);
  assert.match(md, /\*\*Table 1\.\*\* Characteristics of the included studies\.\n\n\| Ref\. \| Study \| Year \| Design \| N \| Main finding \|/);
  assert.match(md, /\*Figure 2\.\* Included studies by year of publication\.\n\n\| Year of publication \| Number of studies \|/, "a chart not drawn: its data");
  assert.match(md, /### 4\.1 Computational studies[\s\S]*### 4\.2 Clinical studies/);
  // Word: its tables, the picture given for a figure, and its media
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
  const text = new TextDecoder("latin1").decode(docx(m, s, { flow: { png, width: 624, height: 341 } }));
  assert.ok(text.includes("word/media/figure1.png") && text.includes('Extension="png"'));
  assert.ok((text.match(/<w:tbl>/g) || []).length >= 2, "the tables as Word's own");
  assert.ok(text.includes("<w:drawing>") && text.includes('r:embed="rIdImg1"'));
  assert.ok(text.includes('w:val="Heading2"') && text.includes("4.1 Computational studies"));
});

test("a trial registration is its registry's record: cited as a registration, listed with its status and enrollment; a record known only to Semantic Scholar by its page", () => {
  const nct = { ref: "nct:NCT01234567", source_type: "trial_registration", identifiers: { nct: "NCT01234567", doi: null, pmid: null, pmcid: null, openalex: null, s2: null },
    title: "Acupuncture for chronic insomnia: a randomized trial", authors: [], publication_year: 2021, journal: "ClinicalTrials.gov",
    abstract: "This randomized trial compares acupuncture with sham acupuncture in adults with chronic insomnia.", study_design: "randomized_controlled_trial",
    metadata_verified: true, retraction_status: "not_applicable", source_locations: [{ source: "clinicaltrials", url: "https://clinicaltrials.gov/study/NCT01234567" }],
    provenance: { source: "clinicaltrials", retrieved_at: "2026-11-29T22:00:00.000Z" },
    registration: { status: "RECRUITING", phases: ["PHASE3"], enrollment: 120, allocation: "RANDOMIZED", conditions: ["Insomnia"], interventions: ["Acupuncture"], has_results: false, start: "2021-03" } };
  const e = fromGateway(nct);
  assert.equal(e.identifiers.nct, "NCT01234567");
  assert.deepEqual([e.registration.status, e.registration.enrollment, e.registration.has_results, e.retraction_status], ["RECRUITING", 120, false, "not_applicable"]);
  assert.equal(fromGateway({ ...nct, identifiers: { nct: "NCT123" } }).identifiers.nct, null, "a malformed number is no number");
  assert.equal(reference(e, "vancouver"), "Acupuncture for chronic insomnia: a randomized trial. ClinicalTrials.gov identifier: NCT01234567. Registered 2021. Available from: https://clinicaltrials.gov/study/NCT01234567");
  assert.match(reference(e, "apa"), /^ClinicalTrials\.gov\. \(2021\)\. .*\(Identifier NCT01234567\)\. https:\/\/clinicaltrials\.gov\/study\/NCT01234567$/);
  // found twice (two searches), one record
  assert.equal(dedupe([fromGateway(nct), fromGateway({ ...nct, title: "Acupuncture for insomnia" })]).unique.length, 1);
  // in Table 1: the registration's number, its design and status, its planned enrollment
  const s = { config: { language: "en", style: "vancouver" }, sections: [{ key: "methods", role: "methods" }], searches: [{ source: "clinicaltrials", count: 1 }],
    order: ["ev_000001"], screening: { ev_000001: { decision: "include", reason: "", by: "model" } }, evidence: { ev_000001: { ...e, evidence_id: "ev_000001" } } };
  assert.deepEqual(plan(s, DATABASES).tables[0].rows[0].slice(1, 5), ["NCT01234567", "2021", "Randomized controlled trial (recruiting)", "120"]);
  assert.equal(flowOf(s, DATABASES).registrations, 1);
  // a record Semantic Scholar alone knows: cited with its page
  const s2 = fromGateway({ ref: "s2:" + "a".repeat(40), source_type: "journal_article", identifiers: { s2: "a".repeat(40) }, title: "A study", authors: [{ family: "Li", given: "Q" }],
    publication_year: 2024, journal: "Chinese Medicine", source_locations: [{ source: "semanticscholar", url: `https://www.semanticscholar.org/paper/${"a".repeat(40)}` }] });
  assert.equal(s2.identifiers.s2, "a".repeat(40));
  assert.match(reference(s2, "vancouver"), /Available from: https:\/\/www\.semanticscholar\.org\/paper\/a{40}$/);
});

test("the sparing sources are searched at most twice, 25 records a search; a seed OpenAlex's filter would misread is no seed", async () => {
  const { s } = await review(CONFIG, { faults: { manySparing: true } });
  assert.equal(s.status, "succeeded", JSON.stringify(s.error));
  for (const source of ["semanticscholar", "clinicaltrials"]) {
    const qs = s.protocol.queries.filter((q) => q.source === source);
    assert.equal(qs.length, 2, source);
    assert.ok(qs.every((q) => q.limit <= 25), source);
  }
  assert.ok(s.protocol.queries.reduce((a, q) => a + q.limit, 0) <= s.budget.candidates - 60, "the citation searching's share set aside");
  // an included study whose DOI holds a "|": included, and kept out of the chase's seeds
  const odd = { ...structuredClone(PUBMED[1]), ref: "pmid:31000077", identifiers: { ...PUBMED[1].identifiers, pmid: "31000077", doi: "10.1016/j.jep.2020.0|2" },
    title: `${PUBMED[1].title}: a second cohort` };
  const r = await review(CONFIG, { gw: { sources: { ...SOURCES, pubmed: [...PUBMED, odd] } } });
  const id = r.s.order.find((x) => r.s.evidence[x].identifiers.pmid === "31000077");
  assert.equal(r.s.screening[id]?.decision, "include");
  const chased = r.w.g.asked.filter((a) => a.action === "citations");
  assert.ok(chased.length && chased.every((a) => a.ids.every((x) => !/[|,]/.test(x)) && !a.ids.includes("10.1016/j.jep.2020.0|2")));
});
