// 小道 · 科研综述 — what stands between a draft and its release (web/js/review/release.js, gates.js, pipeline.js): the
// citation anchors made one form, the release gate, sentences withheld rather than marked, the flow's arithmetic in
// the text, the text, tables and references one set of records, the repairs, the review's shape and its evidence gate,
// the order of dates, the disclaimers said once, the reading of the whole for its coherence, and a classical work's
// bibliography.  Run: node --test tests/review/release.test.mjs

import assert from "node:assert/strict";
import test from "node:test";

import { anchors, leaksIn, releaseCheck } from "../../web/js/review/release.js";
import { claimsEfficacy, DISCLAIMING, disclaims, negated, sentences, verify } from "../../web/js/review/gates.js";
import { archetypeOf, chronological, gate, sectionsFor } from "../../web/js/review/outline.js";
import { flowOf, prismaSentence } from "../../web/js/review/figures.js";
import { DATABASES, methodsFacts, newState, run, textOfSection, upgrade, UNVERIFIED, view } from "../../web/js/review/pipeline.js";
import { evidenceRows, manuscriptOf, markdown, verificationReport } from "../../web/js/review/exports.js";
import { ERAS, eraLabel } from "../../web/js/review/classics.js";
import { citedIn, reference } from "../../web/js/review/styles.js";
import { numbersIn } from "../../web/js/review/evidence.js";
import { CONFIG, deps, LUNG_BRIDGE, LUNG_PASSAGES } from "./world.mjs";

const T0 = Date.UTC(2026, 10, 29, 22, 0, 0);
const TM = { ...CONFIG, type: "traditional", scope: "classical_modern" };
const included = (s) => s.order.filter((id) => s.screening[id]?.decision === "include");
const allText = (s) => s.sections.map((x) => x.text).join("\n");
async function review(config = CONFIG, opts = {}, budget = {}) {
  const w = deps(opts);
  const s = newState("rv_test00000002", config, budget, "", T0);
  await run(s, w.d);
  return { s, w };
}

test("a model's citation anchors are made one form; an id no record has is kept for the verification to find", () => {
  const known = (id) => ["ev_000017", "ev_000018", "ev_000003"].includes(id);
  const cases = [["A [[ev_000017]].", "A [ev_000017]."], ["A 【ev_000017】。", "A [ev_000017]。"], ["A (ev_000017; ev_000018).", "A [ev_000017; ev_000018]."],
    ["A [ev_17].", "A [ev_000017]."], ["A [ev_000017, ev_000018].", "A [ev_000017; ev_000018]."], ["A [ev_000017][ev_000018].", "A [ev_000017; ev_000018]."],
    ["A [ev_000017] [ev_000018].", "A [ev_000017; ev_000018]."], ["A ev_000017.", "A [ev_000017]."], ["A [ev_000017; ev_000017].", "A [ev_000017]."],
    ["肺积见于《难经》（ev_000003）。", "肺积见于《难经》[ev_000003]。"], ["x [ev_999999].", "x [ev_999999]."], ["EV71 and Stage 3 NSCLC [ev_000017].", "EV71 and Stage 3 NSCLC [ev_000017]."]];
  for (const [given, want] of cases) assert.equal(anchors(given, known), want, given);
});

test("the release gate: an evidence id, a verification mark, an internal field or id, an instruction or a check's record — never the literature's look-alikes", () => {
  for (const [text, kind] of [["as ev_000017 shows", "evidence id"], ["肺痿 [待核实]。", "verification mark"], ["a claim [unverified].", "verification mark"],
    ["its source_type is classical_text", "internal field"], ["见 TaoChronos corpus, tab_390_0a7261aa40", "internal identifier"], ["shanghanlun.c013 says", "internal identifier"],
    ["Stage 8 — write the section", "instruction"], ["Return JSON: {}", "instruction"], ["以下是修改后的段落", "instruction"],
    ["cites ev_1, which no search returned", "verification record"], ["R5: states a finding without a citation", "verification record"]]) {
    assert.ok(leaksIn("t", text).some((l) => l.kind === kind), `${text} → ${kind}`);
  }
  for (const text of ["EV71 infection in children", "Stage 3 non-small cell lung cancer", "R0 resection was achieved", "R2 of 0.81", "the record shows"]) {
    assert.deepEqual(leaksIn("t", text), [], text);
  }
  assert.equal(releaseCheck([{ where: "a", text: "clean" }, { where: "b", text: "ev_000001" }]).ok, false);
});

test("a leak the model writes is withheld at assembly: the released manuscript holds none, and its anchors are one form", async () => {
  const { s } = await review(CONFIG, { faults: { leak: true, brackets: true, stubborn: true } });
  assert.equal(s.status, "succeeded");
  assert.ok(!/Stage 8 —/.test(allText(s)) && !/record ev_/.test(allText(s)), "the leaking sentences are gone");
  assert.ok(!/\[\[|【/.test(allText(s)), "the anchors are one form");
  assert.ok(s.release.ok, JSON.stringify(s.release.leaks));
  const m = manuscriptOf(s, "Tao-R1");
  assert.ok(m.release.ok, JSON.stringify(m.release.leaks));
  assert.ok(!/ev_\d/.test(markdown(m, s)), "no evidence id anywhere in the export");
  // what the author then writes in is caught by the gate, and blocks the export of the text
  const sec = s.sections.find((x) => x.role !== "methods");
  sec.text += " Note: R5: states a finding without a citation.";
  assert.equal(manuscriptOf(s, "Tao-R1").release.ok, false);
});

test("the flow's arithmetic holds in the figure, the methods and the disclosure: identified − duplicates = screened, screened − excluded = included", async () => {
  for (const config of [CONFIG, TM]) {
    const { s } = await review(config);
    const f = flowOf(s, DATABASES);
    assert.equal(f.identified - f.duplicates, f.screened);
    assert.equal(f.screened - f.excluded, f.included);
    assert.equal(f.included, included(s).length);
    assert.equal(s.gates.R_prisma_math.status, "pass", s.gates.R_prisma_math.problems.join("; "));
    // the model's methods state no count of records; the page's sentence states them all, from the flow
    const methods = s.sections.find((x) => x.role === "methods");
    for (const n of numbersIn(methods.text)) assert.ok(!/^\d{1,3}$/.test(n) || n === String(f.databases.length), `the model stated ${n}`);
    const whole = textOfSection(s, methods);
    assert.ok(whole.endsWith(prismaSentence(f, "en", "Figure 1")));
    for (const n of [f.identified, f.duplicates, f.screened, f.excluded, f.included]) assert.ok(numbersIn(whole).includes(String(n)), `${n} stated`);
    const facts = new Set(Object.values(methodsFacts(s).facts).map(String));
    for (const n of numbersIn(whole)) assert.ok(facts.has(n) || /^(19|20)\d\d$/.test(n), `${n} is in the search log`);
    const m = manuscriptOf(s, "Tao-R1");
    assert.match(m.disclosure.join(" "), new RegExp(`${f.identified} records identified.*${f.screened} after deduplication, ${f.included} included`));
  }
  // in Chinese, one sentence too
  const zh = prismaSentence({ databases: [{ name: "PubMed", n: 120 }], citations: 30, classical: 40, identified: 190, duplicates: 20, screened: 170, excluded: 120, included: 50 }, "zh", "图1");
  assert.equal(zh, "检索共获得记录190条（数据库检索120条、引文追溯30条、古籍语料40段），去除重复记录20条后筛选170条，其中排除120条，最终纳入50条（图1）。");
});

test("the text, the tables and the references hold one set of records: a record cited nowhere is repaired in, or left out of the review", async () => {
  const kept = await review(TM);
  const m = manuscriptOf(kept.s, "Tao-R1");
  const cited = new Set(kept.s.sections.flatMap((x) => citedIn(textOfSection(kept.s, x))));
  const rows = new Set(m.tables.flatMap((t) => t.rows.map((r) => r[0])));
  assert.deepEqual([...cited].sort(), included(kept.s).sort(), "cited = included");
  assert.equal(m.references.length, cited.size, "references = cited");
  assert.equal(rows.size, cited.size, "the tables' rows = cited");
  assert.equal(kept.s.gates.R_table_sync.status, "pass", kept.s.gates.R_table_sync.problems.join("; "));
  // a reviser that will not cite them: the records cited nowhere leave the review, with their reason, in the flow
  const pruned = await review(TM, { faults: { noCoverage: true, skipConflict: true, stubborn: true } });
  const out = Object.values(pruned.s.screening).filter((x) => x.by === "coverage");
  for (const x of out) assert.equal(x.reason, "not synthesized: cited in no section of the review");
  const f = flowOf(pruned.s, DATABASES);
  assert.equal(f.screened - f.excluded, f.included);
  assert.equal(new Set(pruned.s.sections.flatMap((x) => citedIn(x.text))).size, included(pruned.s).length);
  assert.equal(pruned.s.gates.R_table_sync.status, "pass");
});

test("R9 reads a denial as no claim: in each language's clause, and by the independent reading where it judged", () => {
  for (const [s, lang] of [["This record does not prove that the formula is effective [ev_000001].", "en"], ["It cannot establish clinical efficacy [ev_000001].", "en"],
    ["该记载并不能证明其临床疗效[ev_000001]。", "zh"], ["其疗效尚未证实[ev_000001]。", "zh"], ["Cela ne prouve pas son efficacité [ev_000001].", "fr"],
    ["Das belegt keine Wirksamkeit [ev_000001].", "de"], ["Esto no demuestra su eficacia [ev_000001].", "es"]]) {
    assert.ok(negated(s, lang), s);
    assert.equal(claimsEfficacy(s, lang), false, s);
  }
  for (const [s, lang] of [["The formula is effective for cough [ev_000001].", "en"], ["该方治疗咳嗽有效[ev_000001]。", "zh"], ["Not only the dose but the formula proved effective, it is clinically proven [ev_000001].", "en"]]) {
    assert.ok(claimsEfficacy(s, lang) || negated(s, lang), s);
  }
  assert.ok(claimsEfficacy("The formula is effective for cough [ev_000001].", "en"));
  // the critic's verdict decides where it gave one
  const v = (verdict) => ({ config: { language: "en", words: 3000 }, question: { objective: "x", concepts: [{ term: "x" }] }, protocol: {}, searches: [],
    evidence: new Map([["ev_000001", { evidence_id: "ev_000001", source_type: "classical_text", provenance: [{}], key_findings: [], limitations: [], identifiers: {}, title: "伤寒论", publication_year: 205 }]]),
    screening: new Map([["ev_000001", { decision: "include", reason: "" }]]), conflicts: [],
    sections: [{ key: "historical", role: "historical", heading: "H", text: "The decoction is effective in this account [ev_000001]." }], abstract: "", critic: new Map([["historical", [verdict]]]),
    methods: { facts: {} }, budgetWords: 99999 });
  assert.ok(verify(v({ i: 0, verdict: "supported", reason: "", asserts_efficacy: true })).flags.some((f) => f.gate === "R9"), "asserts: flagged");
  assert.ok(!verify(v({ i: 0, verdict: "supported", reason: "", asserts_efficacy: false })).flags.some((f) => f.gate === "R9"), "judged no assertion: not flagged");
});

test("disclaimers said once, where the review states its scope; a placeholder about the review's own evidence never stands", async () => {
  assert.ok(disclaims("These classical records have historical and textual value but cannot establish modern clinical efficacy.", "en"));
  assert.ok(disclaims("这些古籍记载具有历史和文献价值，但不能作为现代临床疗效的证据。", "zh"));
  assert.ok(!disclaims("The Shanghan lun records the decoction for cold damage [ev_000001].", "en"));
  const { s } = await review(TM, { faults: { disclaim: true, placeholder: true, stubborn: true } });
  for (const x of s.sections) {
    const said = sentences(x.text).filter((y) => disclaims(y, "en"));
    if (DISCLAIMING.includes(x.role)) continue;
    assert.equal(said.length, 0, `${x.key} says no disclaimer`);
  }
  // said where the review states its scope (the editing pass may keep it in one of them only: a repeat is cut)
  assert.ok(s.sections.filter((x) => DISCLAIMING.includes(x.role)).some((x) => sentences(x.text).some((y) => disclaims(y, "en"))), "said where it belongs");
  assert.ok(!/provided evidence/.test(allText(s)), "the placeholder is gone");
  assert.ok(s.withheld.some((x) => /provided evidence/.test(x.sentence)));
});

test("the router and the shapes: a review of the classics is a historiography — names, causes, treatment, today — and a section without evidence is not written", async () => {
  assert.equal(archetypeOf({ scope: "classical" }, {}), "historical");
  assert.equal(archetypeOf({ scope: "modern" }, { archetype: "historical" }), "clinical");
  assert.equal(archetypeOf({ scope: "classical_modern" }, { archetype: "historical" }), "historical");
  assert.equal(archetypeOf({ scope: "classical_modern" }, {}), "translational");
  assert.deepEqual(sectionsFor("traditional", [], 3000, "historical").map((x) => x.role),
    ["introduction", "methods", "nosology", "pathogenesis", "therapeutics", "integration", "challenges", "conclusions"]);
  // the gate: none → left out (said in the methods); one → joins its neighbour, its thinness said there
  const g = gate([{ key: "a", role: "nosology", heading: "A", purpose: "a", evidence: ["e1", "e2"], share: 0.1 },
    { key: "b", role: "pathogenesis", heading: "B", purpose: "b", evidence: ["e3"], share: 0.1 },
    { key: "c", role: "integration", heading: "C", purpose: "c", evidence: [], share: 0.1 },
    { key: "d", role: "conclusions", heading: "D", purpose: "d", evidence: [], share: 0.1 }]);
  assert.deepEqual(g.sections.map((x) => x.key), ["a", "d"]);
  assert.deepEqual(g.sections[0].evidence, ["e1", "e2", "e3"]);
  assert.match(g.sections[0].limits[0], /single source/);
  assert.deepEqual(g.pruned.map((x) => x.role), ["integration"]);
  // a whole review of the classics: the shape's sections, no modern section, the scope said in the methods
  const { s } = await review({ ...TM, scope: "classical" });
  assert.equal(s.status, "succeeded", JSON.stringify(s.error));
  assert.equal(s.question.archetype, "historical");
  const roles = s.sections.map((x) => x.role);
  assert.ok(!roles.includes("modern") && !roles.includes("mechanisms"), roles.join(","));
  assert.ok(roles.some((r) => ["nosology", "pathogenesis", "therapeutics"].includes(r)), roles.join(","));
  assert.ok(!roles.includes("integration"), "no modern record: no integration section");
  assert.ok(s.scope.some((x) => /Modern Integration/.test(x)), "the boundary kept");
  assert.match(s.sections.find((x) => x.role === "methods").text, /does not cover/);
  // every included record has its place in the matrix
  for (const id of included(s)) assert.ok(s.matrix.find((m) => m.id === id)?.assigned_sections.length, `${id} assigned`);
});

test("the order of dates: a historical section's sources follow their years, and one out of order is asked to be put in order", () => {
  const years = { a: 1600, b: 200, c: 1100, d: 650, e: null };
  assert.deepEqual(chronological(["a", "b", "c", "d", "e"], (id) => years[id]), ["b", "d", "c", "a", "e"]);
  const rec = (id, y) => [id, { evidence_id: id, source_type: "classical_text", publication_year: y, provenance: [{}], key_findings: [], limitations: [], identifiers: {}, title: id }];
  const ids = ["ev_000001", "ev_000002", "ev_000003", "ev_000004", "ev_000005"];
  const ev = new Map([rec(ids[0], 1600), rec(ids[1], 200), rec(ids[2], 1100), rec(ids[3], 650), rec(ids[4], 1800)]);
  const base = { config: { language: "en", words: 3000 }, question: { objective: "x", concepts: [{ term: "x" }] }, protocol: {}, searches: [], evidence: ev,
    screening: new Map(ids.map((id) => [id, { decision: "include", reason: "" }])), conflicts: [], abstract: "", critic: new Map(), methods: { facts: {} }, budgetWords: 99999 };
  const out = verify({ ...base, sections: [{ key: "p", role: "pathogenesis", heading: "P", text: ids.map((id) => `A source of its time records the cause [${id}].`).join(" ") }] });
  assert.equal(out.gates.R_chrono_order.status, "warn");
  const r = out.repairs.find((x) => x.gate === "R_chrono_order");
  assert.deepEqual(r.ids, [ids[1], ids[3], ids[2], ids[0], ids[4]]);
  const fine = verify({ ...base, sections: [{ key: "p", role: "pathogenesis", heading: "P", text: [ids[1], ids[3], ids[2], ids[0], ids[4]].map((id) => `A source records the cause [${id}].`).join(" ") }] });
  assert.equal(fine.gates.R_chrono_order.status, "pass");
});

test("the reading of the whole for its coherence: an edit kept where it keeps its sentence's citations and numbers, set aside where it does not", async () => {
  const { s } = await review(CONFIG, { faults: { coherence: true } });
  assert.equal(s.status, "succeeded");
  assert.ok(s.log.some((x) => /revised for coherence — a transition/.test(x.note)), "the transition kept");
  assert.ok(!s.log.some((x) => /drops a citation|adds a number/.test(x.note)), "the others set aside");
  assert.ok(!/in 77 studies/.test(allText(s)));
});

test("a review written before sentences were withheld: its marked sentences withheld on opening, the text clean", async () => {
  const { s } = await review(CONFIG);
  const sec = s.sections.find((x) => x.role !== "methods" && citedIn(x.text).length);
  const first = sentences(sec.text)[0];
  sec.text = sec.text.replace(first, first.replace(/\.$/, ` ${UNVERIFIED.en}.`));
  s.withheld = undefined;
  assert.equal(upgrade(s), 1);
  assert.ok(!allText(s).includes(UNVERIFIED.en));
  assert.equal(s.withheld.length, 1);
  assert.equal(upgrade(s), 0, "once");
  assert.ok(s.release.ok);
});

test("a classical work's reference: its period, its author, its title, its juan and chapter, its edition — never the corpus's internal ids", () => {
  const r = { source_type: "classical_text", title: "伤寒论", authors: [{ family: "张机", given: null }], publication_year: 205, dynasty: "东汉",
    locator: "卷二 · 辨太阳病脉证并治上", edition: "明万历二十七年赵开美刻本", identifiers: { passage_id: "shanghanlun.c012", doi: null, pmid: null }, source_locations: [] };
  assert.equal(reference(r, "gbt7714"), "（东汉）张机. 伤寒论: 卷二 · 辨太阳病脉证并治上[M]. 明万历二十七年赵开美刻本.");
  assert.equal(reference(r, "vancouver"), "张机. 伤寒论, 卷二 · 辨太阳病脉证并治上 (东汉, c. 205). 明万历二十七年赵开美刻本.");
  const bare = { ...r, locator: "tab_390_0a7261aa40", edition: null };
  for (const style of ["gbt7714", "vancouver", "apa", "harvard"]) {
    assert.deepEqual(leaksIn("ref", reference(bare, style)), [], style);
    assert.ok(!/tab_390|shanghanlun|TaoChronos/.test(reference(bare, style)), style);
  }
});

test("a review of the classics alone: its names in three tiers, every era kept, each passage read whole, one witness of a passage, the anachronism and the overseas work, and the flow counting what was ranked out", async () => {
  const CL = { ...CONFIG, type: "traditional", scope: "classical" };
  const { s, w } = await review(CL, { faults: { lung: true }, passages: LUNG_PASSAGES, bridge: LUNG_BRIDGE });
  assert.equal(s.status, "succeeded", JSON.stringify(s.error));
  const c = s.classics;
  // the names: the protocol's, the bridge's anchor (肺岩), a pair of findings (never one alone)
  assert.equal(c.via, "bridge.reverse");
  assert.deepEqual(c.names, ["肺积", "息贲", "肺岩", "肺痿", "咳血 咳嗽"]);
  const searched = w.t.asked.filter(([n, a]) => n === "classics.search" && !a.books);
  assert.equal(searched.length, c.names.length * 5, "each name without bounds and in each of the four eras");
  assert.ok(searched.some(([, a]) => a.query === "肺积" && a.before === 221) && searched.some(([, a]) => a.query === "肺积" && a.after === 1368));
  // every era with hits keeps two places, and each foundational classic found its best witness
  for (const e of ["pre_han", "wei_tang", "song_yuan", "ming_qing"]) assert.ok(c.eras[e].kept >= Math.min(2, c.eras[e].found), e);
  const kept = Object.values(s.evidence).map((r) => r.identifiers.passage_id);
  for (const id of ["nanjing.c056", "jinkui.c071", "bingyuan.c133", "qianjin.c210"]) assert.ok(kept.includes(id), id);
  // found but ranked out: counted apart in the flow, whose arithmetic holds in the figure and the methods
  assert.ok(c.found > c.kept && c.ranked === c.found - c.kept);
  const f = flowOf(s, DATABASES);
  assert.equal(f.ranked, c.ranked);
  assert.equal(f.identified - f.duplicates - f.ranked, f.screened);
  assert.equal(f.screened - f.excluded, f.included);
  assert.equal(s.gates.R_prisma_math.status, "pass");
  const methods = s.sections.find((x) => x.role === "methods");
  assert.match(textOfSection(s, methods), new RegExp(`${f.ranked} classical passages ranked below the era-stratified selection`));
  // the 医学入门 quoting the 难经 word for word: one passage, kept in its earliest witness, counted among the duplicates
  assert.ok(s.duplicates.some((d) => d.dropped === "passage:yixue.c412" && d.kept === "passage:nanjing.c056"));
  assert.ok(!kept.includes("yixue.c412"));
  // the passage holding 水针, presented as Ming: excluded as an anachronism, so counted in the flow
  const needle = Object.values(s.evidence).find((r) => r.identifiers.passage_id === "zhenzhi.c900");
  assert.ok(needle, "selected");
  assert.equal(s.screening[needle.evidence_id].decision, "exclude");
  assert.match(s.screening[needle.evidence_id].reason, /^anachronism: holds 水针/);
  assert.ok(f.reasons.some((r) => r.key === "anachronism" && r.n >= 1));
  // the Japanese work the corpus dates by a Chinese dynasty, dated by its country and era
  const zabing = Object.values(s.evidence).find((r) => r.identifiers.passage_id === "zabing.c055");
  assert.ok(zabing, "selected");
  assert.equal(zabing.dynasty, "日本·江户");
  // the commentary quoting the 内经: a secondary quotation, no primary source in the matrix
  const commentary = Object.values(s.evidence).find((r) => r.identifiers.passage_id === "neijing_zhu.c014");
  assert.ok(commentary?.quotes, "a secondary quotation");
  const row = (s.matrix || []).find((m) => m.id === commentary.evidence_id);
  if (row) assert.equal(row.is_primary_source, false);
  assert.ok(c.quotations >= 1);
  // each passage read whole before its screening, the whole text kept; a passage's edition kept for its reference
  for (const id of included(s)) assert.ok(s.evidence[id].full_text_access, id);
  const jinkui = Object.values(s.evidence).find((r) => r.identifiers.passage_id === "jinkui.c071");
  assert.equal(jinkui.edition, "明万历二十七年赵开美刻本");
  assert.equal(jinkui.full_text, LUNG_PASSAGES.find((x) => x.passage_id === "jinkui.c071").text);
  // every runtime call counted, within the classics' share; and the review's shape a historiography
  assert.equal(s.spent.local_tools, w.t.asked.length);
  assert.ok(c.calls <= 70, `${c.calls} calls`);
  assert.equal(s.question.archetype, "historical");
  assert.ok(!s.sections.some((x) => ["modern", "mechanisms"].includes(x.role)));
});

test("the verification report audits the flow — each search and what it found, the classical search, the duplicates, the exclusions — by the ids the text never names", async () => {
  const CL = { ...CONFIG, type: "traditional", scope: "classical" };
  const { s } = await review(CL, { faults: { lung: true }, passages: LUNG_PASSAGES, bridge: LUNG_BRIDGE });
  assert.equal(s.status, "succeeded", JSON.stringify(s.error));
  const m = manuscriptOf(s, "Tao-R1");
  const report = verificationReport(m, s);
  const f = flowOf(s, DATABASES);
  const section = (h) => report.split(`## ${h}\n`)[1]?.split("\n## ")[0] || "";
  // every search, one row each, and their counts add up to the records the flow identified
  const rows = section("Searches").split("\n").filter((x) => /^\| (?!Source|---)/.test(x));
  assert.equal(rows.length, s.searches.length);
  assert.equal(rows.reduce((a, x) => a + Number(x.split("|").at(-2)), 0), f.identified);
  assert.ok(rows.every((x) => x.startsWith("| classics (TaoChronos corpus) |")));
  // the classical search: its names, each era's passages, what was ranked below the selection
  const c = s.classics;
  const classics = section("The classical search");
  assert.ok(classics.includes(`| ${c.names.join(", ")} |`));
  assert.ok(classics.includes(`| Passages found · selected · ranked below the selection | ${c.found} · ${c.kept} · ${c.ranked} |`));
  for (const e of ERAS) assert.ok(classics.includes(`| ${eraLabel(e.key, "en")}: found · selected | ${c.eras[e.key].found} · ${c.eras[e.key].kept} |`), e.key);
  // the passage another book copies, folded into its earliest witness; the anachronism, excluded with its reason
  assert.match(section("Duplicates removed"), /^- passage:yixue\.c412 → passage:nanjing\.c056 \(the same passage/m);
  assert.match(section("Records excluded at screening"), /\| ev_\d{6} \| passage:zhenzhi\.c900 \| [^|]* \| anachronism: holds 水针[^|]* \| [^|]+ \|/);
  // the ids are the audit's: the manuscript names none of them
  const md = markdown(m, s);
  assert.ok(!/passage:|ev_\d{6}|zhenzhi\.c900/.test(md));
  // the evidence table: a classical passage's period (its country's, for an overseas work), its edition, the work it quotes
  const [head, ...table] = evidenceRows(s);
  const col = (name) => head.indexOf(name);
  const rowOf = (pid) => table.find((r) => r[col("passage_id")] === pid);
  assert.equal(rowOf("jinkui.c071")[col("edition")], "明万历二十七年赵开美刻本");
  assert.equal(rowOf("zabing.c055")[col("period")], "日本·江户");
  assert.equal(rowOf("neijing_zhu.c014")[col("quotes")], "黄帝内经素问");
  assert.ok(table.every((r) => r[col("period")] && r.length === head.length && r.every((v) => v !== undefined)));
  // an issue raised by several sentences is one line, with its count
  const issues = section("Unresolved issues for the authors").split("\n").filter((x) => x.startsWith("- "));
  assert.equal(new Set(issues.map((x) => x.replace(/ \(×\d+\)$/, ""))).size, issues.length);
});

test("a classical passage that could not be read whole is never screened on its search card: set aside, and counted so", async () => {
  const CL = { ...CONFIG, type: "traditional", scope: "classical" };
  const { s } = await review(CL, { faults: { lung: true }, passages: LUNG_PASSAGES, bridge: LUNG_BRIDGE, unreadable: ["jisheng.c031"] });
  assert.equal(s.status, "succeeded", JSON.stringify(s.error));
  const r = Object.values(s.evidence).find((x) => x.identifiers.passage_id === "jisheng.c031");
  assert.ok(r && r.unread && !r.full_text_access);
  assert.deepEqual(s.screening[r.evidence_id], { decision: "exclude", reason: "not read whole: the passage could not be retrieved before screening", by: "rule" });
  assert.ok(s.issues.some((i) => i.gate === "R1" && /1 classical passage\(s\) could not be read whole: set aside unscreened/.test(i.message)));
  const f = flowOf(s, DATABASES);
  assert.ok(f.reasons.some((x) => x.key === "not_retrieved" && x.n === 1));
  assert.equal(f.identified - f.duplicates - f.ranked, f.screened);
  assert.equal(f.screened - f.excluded, f.included);
});

test("two passages of one book are two records, however long its title: a classical passage is made one with another only by its id", async () => {
  const { dedupe } = await import("../../web/js/review/evidence.js");
  const { fromPassage } = await import("../../web/js/review/evidence.js");
  const title = "黄帝内经素问补注释文附刻灵枢经脉翼与类经图翼附翼合刊本卷之一至卷之二十四";
  const a = fromPassage({ passage_id: "x.c001", title, year: 1600, text: "肺之积，名曰息贲。" }, "2026-12-04T00:00:00Z", "息贲");
  const b = fromPassage({ passage_id: "x.c002", title, year: 1600, text: "肺痿吐涎沫而不咳者。" }, "2026-12-04T00:00:00Z", "肺痿");
  const c = fromPassage({ passage_id: "x.c001", title, year: 1600, text: "肺之积，名曰息贲。" }, "2026-12-04T00:00:00Z", "肺积");
  const { unique, duplicates } = dedupe([a, b, c]);
  assert.equal(unique.length, 2);
  assert.deepEqual(duplicates.map((d) => d.why), ["passage"]);
});

test("a review of both literatures keeps the classics to their share of the calls: as many names as can each be searched in every era", async () => {
  const { s, w } = await review({ ...CONFIG, type: "traditional", scope: "classical_modern" }, { faults: { lung: true }, passages: LUNG_PASSAGES, bridge: LUNG_BRIDGE });
  const c = s.classics;
  assert.equal(c.names.length, 4, "four names of five searches each, within the 40 calls of the share");
  assert.equal(w.t.asked.filter(([n, a]) => n === "classics.search" && !a.books).length, c.names.length * 5);
  assert.ok(!s.issues.some((i) => /of their searches not run/.test(i.message)));
  assert.ok(c.calls <= 40, `${c.calls} calls`);
});
