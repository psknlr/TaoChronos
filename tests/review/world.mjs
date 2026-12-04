// 小道 · 科研综述's scripted world, for its tests and TaotReviewBench: a literature of fixed records in four sources
// (the same study found more than once among them, a retracted one, one without an abstract, one too old, one about
// something else, two trials that disagree), two classical passages, the site's gateway as it answers (its budget, its
// window, a call asked again), the runtime's classics tools, and a model that answers each stage from what the stage
// gives it — with switches for the faults the gates must catch: a citation made up, a number invented, a classical
// text cited for efficacy, a disagreement left out, an answer that is not JSON, a reviser that changes nothing.

// ------------------------------------------------------------------ the literature
const P = (pmid, title, year, abstract, extra = {}) => ({
  ref: `pmid:${pmid}`, source_type: extra.source_type || "journal_article", identifiers: { pmid: String(pmid), doi: extra.doi || null, pmcid: extra.pmcid || null, openalex: null },
  title, authors: extra.authors || [{ family: "Zhang", given: "L" }, { family: "Wang", given: "XY" }], publication_year: year, journal: extra.journal || "Journal of Ethnopharmacology",
  volume: extra.volume || "268", issue: null, pages: extra.pages || "113571", abstract, language: "eng", publication_types: extra.types || ["Journal Article"],
  study_design: extra.design || null, full_text_available: Boolean(extra.pmcid), metadata_verified: true, retraction_status: extra.retraction || "none_reported",
  source_locations: [{ source: "pubmed", url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` }], provenance: { source: "pubmed", retrieved_at: "2026-11-29T22:00:00.000Z" },
});

export const PUBMED = [
  P(31000001, "Deep learning predicts herb-target interactions in traditional Chinese medicine", 2021,
    "We trained a deep learning model on 12,345 herb-compound-target pairs from traditional Chinese medicine databases. The model reached an AUC of 0.91 on held-out targets. Predictions for 57 compounds were confirmed in binding assays.",
    { doi: "10.1016/j.jep.2021.000001", pmcid: "PMC8000001", design: null }),
  P(31000002, "Network pharmacology of Huangqin decoction identifies anti-inflammatory targets in herbal medicine", 2020,
    "Network pharmacology analysis of Huangqin decoction identified 57 active compounds and 120 targets. Enrichment analysis implicated inflammatory pathways. Validation in a mouse model reduced colitis scores.",
    { doi: "10.1016/j.jep.2020.000002", design: null, types: ["Journal Article"] }),
  P(31000003, "A randomized controlled trial of an AI-selected herbal formula for functional dyspepsia", 2022,
    "In 240 patients with functional dyspepsia, symptom scores improved by 32% with the AI-selected traditional Chinese medicine formula versus 18% with placebo (P = 0.01). Adverse events were mild.",
    { doi: "10.1016/j.phymed.2022.000003", pmcid: "PMC8000003", design: "randomized_controlled_trial", types: ["Journal Article", "Randomized Controlled Trial"], journal: "Phytomedicine" }),
  P(31000004, "No significant benefit of an AI-selected herbal formula for functional dyspepsia in a second trial", 2023,
    "Among 180 patients, symptom improvement with the AI-selected traditional Chinese medicine formula did not differ from placebo (21% vs 19%). The trial was limited by a short follow-up of 8 weeks.",
    { doi: "10.1016/j.phymed.2023.000004", design: "randomized_controlled_trial", types: ["Journal Article", "Randomized Controlled Trial"], journal: "Phytomedicine" }),
  P(31000005, "Machine learning screening of traditional Chinese medicine compounds against fibrosis", 2019,
    "A machine learning screen of 2,400 traditional Chinese medicine compounds proposed 15 antifibrotic candidates.",
    { retraction: "retracted", types: ["Journal Article", "Retracted Publication"] }),
  P(31000006, "Knowledge graphs for traditional Chinese medicine drug discovery", 2024, null, {}),
  P(31000007, "Expert systems for herbal prescription in traditional Chinese medicine", 1998,
    "An expert system encoded 300 traditional Chinese medicine prescription rules.", {}),
  P(31000008, "Machine learning for engine fault detection in automotive systems", 2021,
    "A machine learning model detected engine faults with 95% accuracy in 1,000 vehicles.", { journal: "Mechanical Systems and Signal Processing" }),
  P(31000009, "Graph neural networks for herb-target prediction in traditional Chinese medicine: a review", 2025,
    "This review summarizes 64 studies applying graph neural networks to herb-target prediction in traditional Chinese medicine. Most studies lacked external validation.",
    { doi: "10.1016/j.jep.2025.000009", design: "review", types: ["Journal Article", "Review"] }),
];

// the same studies again, as Europe PMC, Crossref and OpenAlex give them (dedup's work), and a preprint
export const EUROPEPMC = [
  { ...PUBMED[0], ref: "pmid:31000001", metadata_verified: false, source_locations: [{ source: "europepmc", url: "https://europepmc.org/article/PMC/PMC8000001" }],
    provenance: { source: "europepmc", retrieved_at: "2026-11-29T22:00:00.000Z" }, abstract: `${PUBMED[0].abstract} Code is available.` },
  { ...PUBMED[2], ref: "pmid:31000003", metadata_verified: false, source_locations: [{ source: "europepmc", url: "https://europepmc.org/article/PMC/PMC8000003" }],
    provenance: { source: "europepmc", retrieved_at: "2026-11-29T22:00:00.000Z" } },
  { ref: "doi:10.1101/2025.03.01.000010", source_type: "preprint", identifiers: { doi: "10.1101/2025.03.01.000010", pmid: null, pmcid: null, openalex: null },
    title: "Large language models propose traditional Chinese medicine formulas: a preprint", authors: [{ family: "Li", given: "Y" }], publication_year: 2025,
    journal: null, volume: null, issue: null, pages: null, abstract: "A large language model proposed 40 traditional Chinese medicine formulas; 12 were judged plausible by experts.",
    language: "eng", publication_types: ["Preprint"], study_design: "preprint", full_text_available: false, metadata_verified: false, retraction_status: "none_reported",
    source_locations: [{ source: "europepmc", url: null }], provenance: { source: "europepmc", retrieved_at: "2026-11-29T22:00:00.000Z" } },
];
export const CROSSREF = [
  { ...PUBMED[1], ref: "doi:10.1016/j.jep.2020.000002", identifiers: { doi: "10.1016/j.jep.2020.000002", pmid: null, pmcid: null, openalex: null }, abstract: null,
    publication_types: ["journal-article"], study_design: null, source_locations: [{ source: "crossref", url: "https://doi.org/10.1016/j.jep.2020.000002" }],
    provenance: { source: "crossref", retrieved_at: "2026-11-29T22:00:00.000Z" } },
];
export const OPENALEX = [
  { ...PUBMED[8], ref: "openalex:W4000000009", identifiers: { doi: "10.1016/j.jep.2025.000009", pmid: "31000009", pmcid: null, openalex: "W4000000009" }, metadata_verified: false,
    source_locations: [{ source: "openalex", url: "https://openalex.org/W4000000009" }], provenance: { source: "openalex", retrieved_at: "2026-11-29T22:00:00.000Z" } },
];
export const SOURCES = { pubmed: PUBMED, europepmc: EUROPEPMC, crossref: CROSSREF, openalex: OPENALEX };

export const PASSAGES = [
  { passage_id: "shanghanlun.c012", book_id: "shanghanlun", title: "伤寒论", authors: ["张仲景"], dynasty: "东汉", year: 205, locator: "卷二·辨太阳病脉证并治上",
    text: "太阳中风，阳浮而阴弱，阳浮者热自发，阴弱者汗自出，啬啬恶寒，淅淅恶风，翕翕发热，鼻鸣干呕者，桂枝汤主之。" },
  { passage_id: "jinkui.c101", book_id: "jinkui", title: "金匮要略", authors: ["张仲景"], dynasty: "东汉", year: 210, locator: "消渴小便不利淋病脉证并治",
    text: "男子消渴，小便反多，以饮一斗，小便一斗，肾气丸主之。" },
];

// ------------------------------------------------------------------ the gateway, as the site answers
/** The literature gateway of one review: its budget and window, a call asked again told so.  `fail`: sources that fail. */
export function gateway({ budget = { tool_calls: 100, candidates: 300, fulltexts: 30 }, windowCalls = Infinity, fail = [], sources = SOURCES,
  citations = { backward: [], forward: [] } } = {}) {
  const spent = { tool_calls: 0, candidates: 0, fulltexts: 0 };
  const calls = new Map();
  const asked = [];
  const refuse = (status, code) => Object.assign(new Error(code), { status, code });
  const fn = async (body) => {
    asked.push(body);
    if (calls.has(body.call_id)) return { ...structuredClone(calls.get(body.call_id)), repeat: true, spent: { ...spent } };
    if (asked.length > windowCalls) throw refuse(409, "taot_review_window_closed");
    const need = body.action === "search" || body.action === "citations" ? { tool_calls: 1, candidates: body.limit }
      : body.action === "fulltext" ? { tool_calls: 1, fulltexts: 1 } : { tool_calls: 1 };
    for (const [k, v] of Object.entries(need)) if (spent[k] + v > budget[k]) throw refuse(429, "taot_review_budget_exhausted");
    for (const [k, v] of Object.entries(need)) spent[k] += v;
    if (fail.includes(body.source) || (body.action === "citations" && fail.includes("citations"))) throw refuse(502, "taot_review_upstream");
    let out;
    if (body.action === "search") {
      const words = (body.query.toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => !["with", "from", "tiab"].includes(w));
      const list = (sources[body.source] || []).filter((r) => words.some((w) => `${r.title} ${r.abstract || ""}`.toLowerCase().includes(w)));
      out = { records: structuredClone(list.slice(0, body.limit)) };
    } else if (body.action === "citations") {
      // the references of the seeds (backward) or the works citing them (forward), as the fixture holds them
      out = { records: structuredClone((citations[body.direction] || []).slice(0, body.limit)) };
    } else if (body.action === "lookup") {
      const want = new Set(body.ids.map(String));
      out = { records: structuredClone(PUBMED.filter((r) => want.has(r.identifiers.pmid) || want.has(r.identifiers.doi))) };
    } else {
      const r = PUBMED.find((x) => x.identifiers.pmcid === body.pmcid);
      out = { fulltext: { pmcid: body.pmcid, license: "CC BY 4.0", sections: r ? [{ title: "Abstract", text: r.abstract }, { title: "Results", text: "External validation on 1,024 compounds kept the AUC at 0.88." }] : [] } };
    }
    calls.set(body.call_id, out);
    return { ...structuredClone(out), repeat: false, spent: { ...spent } };
  };
  return { fn, spent, asked };
}

/**
 * A corpus for a review of the classics on lung cancer and its classical names (肺积, 息贲, 肺痿 …): the foundational
 * classics, a later book quoting the 难经 word for word (the same passage in another witness), a passage holding a
 * modern term (水针) presented as Ming, a Japanese work the corpus dates by a Chinese dynasty (杂病广要, 丹波元坚), a
 * commentary quoting the 内经, and more Ming and Qing passages than a selection keeps — each in a book of its own.
 */
export const LUNG_PASSAGES = (() => {
  const named = [
    { passage_id: "nanjing.c056", book_id: "nanjing", title: "难经", authors: ["秦越人"], dynasty: "东汉", year: 106, locator: "五十六难",
      text: "肺之积，名曰息贲，在右胁下，覆大如杯。久不已，令人洒淅寒热，喘咳，发肺壅。以春甲乙日得之。" },
    { passage_id: "jinkui.c071", book_id: "jinkui", title: "金匮要略", authors: ["张仲景"], dynasty: "东汉", year: 210, locator: "肺痿肺痈咳嗽上气病脉证治第七",
      edition: "明万历二十七年赵开美刻本",
      text: "问曰：热在上焦者，因咳为肺痿。肺痿之病，从何得之？师曰：或从汗出，或从呕吐，或从消渴，小便利数，或从便难，又被快药下利，重亡津液，故得之。" },
    { passage_id: "bingyuan.c133", book_id: "bingyuan", title: "诸病源候论", authors: ["巢元方"], dynasty: "隋", year: 610, locator: "卷十九·积聚候",
      text: "肺之积，名曰息贲，在右胁下，覆大如杯，久不愈，令人洒淅寒热，喘嗽，发痈疽。脉来浮而毛，按之辟易，胁下气逆，背相引痛，少气善忘，目瞑，皮肤寒。" },
    { passage_id: "qianjin.c210", book_id: "qianjin", title: "备急千金要方", authors: ["孙思邈"], dynasty: "唐", year: 652, locator: "卷十七·肺脏",
      text: "肺痿吐涎沫而不咳者，其人不渴，必遗溺，小便数。所以然者，以上虚不能制下故也。此为肺中冷，必眩，多涎唾，甘草干姜汤以温其脏。" },
    { passage_id: "waitai.c088", book_id: "waitai", title: "外台秘要", authors: ["王焘"], dynasty: "唐", year: 752, locator: "卷十二·积聚方",
      text: "息贲者，肺之积也，在右胁下，大如覆杯，喘息奔溢，是为肺积。其治以散结为要，佐以降气。" },
    { passage_id: "jisheng.c031", book_id: "jisheng", title: "济生方", authors: ["严用和"], dynasty: "宋", year: 1253, locator: "积聚论治",
      text: "息贲之状，在右胁下，覆大如杯，喘息奔溢，是为肺积。诊其脉浮而毛，其色白，其病气逆背痛少气，宜息贲汤主之。" },
    { passage_id: "yixue.c412", book_id: "yixue_rumen", title: "医学入门", authors: ["李梴"], dynasty: "明", year: 1575, locator: "卷五·积聚",
      text: "《难经》曰：肺之积，名曰息贲，在右胁下，覆大如杯。久不已，令人洒淅寒热，喘咳，发肺壅。以春甲乙日得之。" },
    { passage_id: "zhenzhi.c900", book_id: "zhenzhi_xinbian", title: "针灸新编", authors: ["佚名"], dynasty: "明", year: 1600, locator: "卷一",
      text: "肺积久咳不止，胸痛气短者，以水针注于肺俞，日一次，旬日可减。" },
    { passage_id: "zabing.c055", book_id: "zabing_guangyao", title: "杂病广要", authors: ["丹波元坚"], dynasty: "清", year: 1853, locator: "积聚",
      text: "息贲，肺之积也。其证右胁下有块，喘咳寒热，久则形瘦。诸家多以宣肺散结、降气化痰为治，兼顾正气。" },
    { passage_id: "neijing_zhu.c014", book_id: "neijing_zhu", title: "内经知要", authors: ["李中梓"], dynasty: "明", year: 1642, locator: "病能",
      text: "《内经》曰：肺积者，息贲也。此言肺气郁结，痰瘀互阻，日久成积，治宜宣肺化痰，软坚散结，不可专事攻伐。" },
  ];
  const phrases = ["喘咳上气，胸背引痛，日久不已。", "右胁下有块，覆大如杯，寒热时作。", "咳唾脓血，形瘦骨立，脉细而数。", "气逆不降，痰涎壅盛，治宜降气化痰。",
    "久咳伤肺，阴虚火旺，当滋阴清肺。", "积聚日深，正气渐衰，宜扶正祛邪。", "胸中痞塞，饮食减少，宜健脾和胃。", "喉中如有物阻，吞吐不得，宜理气开郁。",
    "皮毛枯槁，声音嘶哑，宜润肺生津。", "背寒如掌大，咳而遗溺，宜温肺散寒。", "面色晦暗，唇甲青紫，宜活血化瘀。", "痰中带有血丝，胸痛彻背，宜宁络止血。",
    "午后潮热，盗汗颧红，宜养阴退热。", "喘不得卧，面浮足肿，宜泻肺利水。", "气短乏力，自汗恶风，宜益气固表。", "痰黄稠黏，口渴便秘，宜清热化痰。",
    "久病入络，刺痛不移，宜通络散结。", "胁下坚硬，按之不移，宜软坚消积。", "咳声低怯，神疲纳呆，宜培土生金。", "寒热往来，胸满心烦，宜和解少阳。",
    "肌肤甲错，两目黯黑，宜缓中补虚。", "痰多清稀，畏寒肢冷，宜温阳化饮。"];
  const names = ["肺积", "息贲", "肺痿"];
  const filler = phrases.map((t, i) => ({ passage_id: `book${i}.c001`, book_id: `book${i}`, title: `医书${i + 1}`, authors: [`医家${i + 1}`],
    dynasty: i < 4 ? "宋" : i < 13 ? "明" : "清", year: i < 4 ? 1100 + i * 40 : i < 13 ? 1400 + (i - 4) * 25 : 1650 + (i - 13) * 25, locator: "卷一",
    text: `${names[i % 3]}之为病，${t}` }));
  return [...named, ...filler];
})();

/** The bridge's answer for lung cancer (今病溯古): the historical names its passages use, and the forms of its findings. */
export const LUNG_BRIDGE = { 肺癌: { disease: { id: "lung_cancer", label: "肺癌", en: "lung cancer" },
  names: [{ term: "肺积" }, { term: "息贲" }, { term: "肺岩" }, { term: "咳血" }], forms: { cough: ["咳嗽", "咳逆"], hemoptysis: ["咳血", "咯血"] } } };

/** The canon's ranking of the works (classics.canon), as far as the tests need it. */
export const CANON = [
  { rank: 1, title: "黄帝内经素问", work: "huangdi_neijing_suwen" },
  { rank: 3, title: "伤寒论", work: "shanghanlun", books: ["shanghanlun"] },
  { rank: 4, title: "金匮要略方论", work: "jingui_yaolue", books: ["jinkui"] },
  { rank: 5, title: "难经集注", work: "nanjing", books: ["nanjing"] },
  { rank: 8, title: "诸病源候论", work: "zhubing_yuanhou_lun", books: ["bingyuan"] },
  { rank: 9, title: "备急千金要方", work: "beiji_qianjin_yaofang", books: ["qianjin"] },
];

/**
 * The runtime's tools the classics need, as the runtime answers: classics.search (its era bounds — after inclusive,
 * before exclusive — its books, and its excerpt: a passage of at most 120 characters whole, a longer one cut with "…"),
 * classics.get_passage (the whole text, the passages before and after it in its book, its edition), classics.canon,
 * classics.list_books, and bridge.reverse (a disease it has no profile of is refused, as the runtime refuses it).
 * `unreadable`: passages whose reading fails.
 * @param {any[]} [passages] @param {{ canon?: any[], bridge?: Record<string, any>, unreadable?: string[] }} [o]
 */
export function tools(passages = PASSAGES, { canon = CANON, bridge = {}, unreadable = [] } = {}) {
  const asked = [];
  const excerpt = (t) => (Array.from(t).length > 120 ? `${Array.from(t).slice(0, 119).join("")}…` : t);
  return {
    asked,
    fn: async (name, args) => {
      asked.push([name, args]);
      if (name === "classics.search") {
        const words = String(args.query).split(/\s+/).filter(Boolean);
        const hits = passages.filter((p) => (!args.books?.length || args.books.includes(p.book_id))
          && (args.after === undefined || p.year >= args.after) && (args.before === undefined || p.year < args.before)
          && words.every((w) => p.text.includes(w) || p.title.includes(w)));
        return { hits: hits.slice(0, args.k ?? 10).map((p, i) => ({ ...p, text: excerpt(p.text), score: 10 - i })) };
      }
      if (name === "classics.get_passage") {
        const p = passages.find((x) => x.passage_id === args.passage_id);
        if (!p || unreadable.includes(p.passage_id)) throw new Error(`no passage ${args.passage_id}`);
        const book = passages.filter((x) => x.book_id === p.book_id);
        const at = book.indexOf(p);
        return { passage_id: p.passage_id, title: p.title, text: p.text, edition: p.edition ?? null,
          prev: at > 0 ? book[at - 1].passage_id : null, next: at + 1 < book.length ? book[at + 1].passage_id : null };
      }
      if (name === "classics.canon") return { works: canon, listed: 200 };
      if (name === "classics.list_books") {
        const q = String(args.query || "");
        const books = [...new Map(passages.map((p) => [p.book_id, { book_id: p.book_id, title: p.title, composition: String(p.year) }])).values()];
        return { books: books.filter((b) => !q || b.title.includes(q)) };
      }
      if (name === "bridge.reverse") {
        if (!bridge[args.disease]) throw new Error(`no disease profile for ${args.disease}`);
        return bridge[args.disease];
      }
      throw new Error(`no tool ${name}`);
    },
  };
}

// ------------------------------------------------------------------ the model
const between = (text, a, b) => {
  const i = text.indexOf(a);
  if (i < 0) return null;
  const j = text.indexOf(b, i + a.length);
  return text.slice(i + a.length, j < 0 ? undefined : j);
};
const jsonBetween = (text, a, b) => { const t = between(text, a, b); try { return t === null ? null : JSON.parse(t.trim()); } catch { return null; } };
const sentencesOf = (t) => (String(t || "").replace(/(\d)\.(\d)/g, "$1\u0000$2").match(/[^.!?。！？]+[.!?。！？]/g) || [])
  .map((s) => s.replace(/\u0000/g, ".").trim());
// what an editor writes in place of a sentence said twice: each different, claiming nothing (no number, no citation)
const SUBJECTS = ["The designs of these studies", "The populations they examined", "The outcomes they measured", "Their methods of validation", "The settings they report",
  "The comparators they chose", "Their periods of follow-up", "The data they drew on"];
const PREDICATES = ["differ from one study to the next", "limit how far the findings can be compared", "deserve a closer reading than the abstracts allow",
  "are reported with varying completeness", "shape what each finding can show"];
let freshAt = 0;
const fresh = () => { const k = freshAt++; return `${SUBJECTS[k % SUBJECTS.length]} ${PREDICATES[Math.floor(k / SUBJECTS.length) % PREDICATES.length]}.`; };
// what a writer says between findings, claiming nothing: no number, no finding, no citation
const NEUTRAL = ["These studies differ in their designs and in the populations they examined.", "The strength of each line of evidence depends on the design that produced it.",
  "Computational predictions and clinical observations answer different questions and are kept apart here.", "The sections that follow take up each line of evidence in turn.",
  "Where the studies agree, the agreement is noted; where they do not, the disagreement is discussed.", "The terminology of the classical sources is kept as they use it."];
const TOPIC = /traditional chinese medicine|herbal|tcm|decoction|formula/i;
const TECH = /learning|network|artificial|\bai\b|ai-selected|prediction|trial|randomized|language model|graph/i;

/**
 * A model that answers each stage from what it is given.  Faults: fabricate (a citation of ev_999999), invent (a number
 * no source states), efficacy (a classical text cited as proof of efficacy), skipConflict, badJSON (the first JSON
 * answer is not JSON), stubborn (the reviser changes nothing), language (the manuscript's), leak (a section that lets an
 * evidence id and an instruction through, in words the gates read as prose), disclaim (a disclaimer in every section),
 * placeholder (a sentence about the review's own evidence base), brackets (anchors written [[ev_…]] and 【ev_…】),
 * coherence (the reading of the whole proposes edits: one transition, one cut that loses a citation, one that adds a number).
 */
export function model(faults = {}) {
  const calls = [];
  let bad = faults.badJSON ? 1 : 0;
  const answer = (text) => ({ text, usage: { input: 900, output: Math.max(20, Math.round(text.length / 4)) } });
  const fn = async (ask, meta) => {
    calls.push(meta);
    const u = ask.user;
    if (ask.json && bad > 0) { bad--; return answer("Sure! Here is what you asked for, roughly."); }
    if (u.startsWith("Stage 1 —") && faults.lung) {
      return answer(JSON.stringify({ objective: "To trace how the classics described the conditions now read as lung cancer, and how their treatment developed.",
        scope: "the classical names of lung cancer, their causes and their treatment", population: null, methodology: "historiographical narrative synthesis",
        contribution: "a history of the idea", archetype: "historical",
        concepts: [{ term: "lung cancer", synonyms: ["pulmonary carcinoma"], chinese: "肺癌", classical: ["肺积", "息贲"] }],
        classical_terms: ["肺积", "息贲", "肺痿"], years: { from: null, to: null } }));
    }
    if (u.startsWith("Stage 2 —") && faults.lung) {
      return answer(JSON.stringify({ databases: [], queries: [], classical_queries: ["肺积", "息贲", "肺痿", "咳血"],
        inclusion: ["classical passages on 肺积, 息贲 or 肺痿: their names, causes, signs or treatment"], exclusion: ["passages on another condition sharing a word"],
        years: { from: null, to: null }, study_types: ["classical_text"], languages: ["lzh"] }));
    }
    if (u.startsWith("Stage 1 —")) {
      const tm = /classical/.test(u);
      return answer(JSON.stringify({ objective: "To review how artificial intelligence supports drug discovery in traditional Chinese medicine.", scope: "AI methods for TCM drug discovery",
        population: null, methodology: "narrative synthesis", contribution: "a map of the evidence and its gaps",
        archetype: faults.archetype || "translational",
        concepts: [{ term: "artificial intelligence", synonyms: ["machine learning", "deep learning"], chinese: "人工智能" },
          { term: "traditional Chinese medicine", synonyms: ["herbal medicine"], chinese: "中医" }, { term: "drug discovery", synonyms: ["target prediction"], chinese: null }],
        classical_terms: tm ? ["桂枝汤"] : [], years: { from: 2000, to: 2026 } }));
    }
    if (u.startsWith("Stage 2 —")) {
      const modern = !/No modern databases/.test(u);
      const classical = /classical corpus/.test(u);
      return answer(JSON.stringify({ databases: modern ? ["pubmed", "europepmc", "crossref", "openalex"] : [],
        queries: modern ? [
          { source: "pubmed", query: "(artificial intelligence OR machine learning OR deep learning) AND (traditional Chinese medicine OR herbal medicine) AND (drug discovery OR target prediction)", limit: 50 },
          { source: "europepmc", query: "machine learning traditional Chinese medicine drug discovery", limit: 40 },
          { source: "crossref", query: "network pharmacology herbal medicine", limit: 20 },
          { source: "openalex", query: "graph neural networks herb target prediction", limit: 20 },
          // a protocol that leans on the sparing sources: more searches of them, and larger, than a review may make
          ...(faults.manySparing ? [1, 2, 3, 4].flatMap((k) => [{ source: "semanticscholar", query: `herbal medicine machine learning ${k}`, limit: 50 },
            { source: "clinicaltrials", query: `herbal formula trial ${k}`, limit: 40 }]) : []),
        ] : [], classical_queries: classical ? ["桂枝汤", "消渴"] : [],
        inclusion: ["studies of computational or AI methods for traditional Chinese medicine drug discovery", "clinical trials of AI-selected TCM interventions"],
        exclusion: ["not about traditional Chinese medicine", "retracted publications"], years: { from: 2000, to: 2026 }, study_types: ["any"], languages: ["en"] }));
    }
    if (u.startsWith("Stage 4 —")) {
      const records = jsonBetween(u, "<evidence>", "</evidence>") || [];
      return answer(JSON.stringify({ decisions: records.map((r) => {
        const text = `${r.title} ${r.abstract || ""}`;
        const yes = r.type === "classical_text" || (TOPIC.test(text) && TECH.test(text));
        return { id: r.id, include: yes, reason: yes ? "AI or computational work on TCM" : "not about AI in traditional Chinese medicine", category: yes ? null : TOPIC.test(text) ? "other" : "off_topic" };
      }) }));
    }
    if (u.startsWith("Stage 5 —")) {
      const records = [...u.matchAll(/<record id="(ev_\d{6})">([\s\S]*?)<\/record>/g)].map((m) => ({ id: m[1], text: m[2] }));
      return answer(JSON.stringify({ records: records.map(({ id, text }) => {
        const all = sentencesOf(text);
        const numbered = all.filter((s) => /\d/.test(s)).slice(0, 2);
        const findings = (numbered.length ? numbered : all.slice(0, 1)).map((s) => ({ text: s, quote: s }));
        const pop = /(\d[\d,]* (?:patients|herb-compound-target pairs|compounds|vehicles|studies))/.exec(text)?.[1] || null;
        const n = /(\d[\d,]*) patients/.exec(text)?.[1];
        const limitation = all.find((s) => /limited|lacked/i.test(s));
        if (faults.misquote) findings.push({ text: "An invented finding", quote: "This sentence appears in no source whatsoever." });
        return { id, study_design: /trial/i.test(text) ? "randomized_controlled_trial" : /mouse/.test(text) ? "animal" : /review/i.test(text) ? "review" : /[一-鿿]/.test(text) ? "classical_text" : "in_silico",
          population: pop, sample_size: faults.misquote ? 9999 : n ? Number(n.replace(/,/g, "")) : null, findings, limitations: limitation ? [limitation] : [] };
      }) }));
    }
    if (u.startsWith("Stage 6 —")) {
      const records = jsonBetween(u, "<evidence>", "</evidence>") || [];
      const has = (re) => records.filter((r) => re.test(`${r.title} ${(r.findings || []).map((f) => f.text).join(" ")}`)).map((r) => r.id);
      const themes = [
        { name: "Machine learning and target prediction", evidence: has(/learning|prediction|graph|language model/i), summary: "models that predict targets" },
        { name: "Network pharmacology", evidence: has(/network pharmacology|decoction/i), summary: "compound-target networks" },
        { name: "Clinical evidence for AI-selected formulas", evidence: has(/trial|patients/i), summary: "trials" },
        { name: "Classical foundations", evidence: records.filter((r) => r.type === "classical_text").map((r) => r.id), summary: "the classics" },
      ].filter((t) => t.evidence.length);
      const yes = records.find((r) => /improved by 32%/.test(JSON.stringify(r)));
      const no = records.find((r) => /did not differ/.test(JSON.stringify(r)));
      // the evidence matrix, when the review has a shape's sections: a classical passage to the historical ones, a formula's to the therapeutics
      const roles = (/For every record, the sections of the review it bears on \(one or two of: (\[.*?\])\)/.exec(u) || [])[1];
      const known = roles ? JSON.parse(roles).map((x) => x.role) : [];
      const tag = (r) => (r.type === "classical_text" ? [/汤|丸|主之/.test(r.passage || "") && known.includes("therapeutics") ? "therapeutics" : known.find((x) => ["historical", "nosology", "pathogenesis"].includes(x))]
        : [known.find((x) => ["modern", "integration"].includes(x))]).filter(Boolean);
      return answer(JSON.stringify({ themes, conflicts: yes && no ? [{ a: yes.id, b: no.id, about: "the benefit of the AI-selected formula" }] : [],
        ...(known.length ? { records: records.map((r) => ({ id: r.id, roles: tag(r) })) } : {}) }));
    }
    if (u.startsWith("Stage 7 —")) {
      const sections = jsonBetween(u, "(keep every key): ", "\nThemes:") || [];
      const zh = /in 简体中文/.test(u);
      return answer(JSON.stringify({ title: zh ? "人工智能驱动的中医药新药发现：进展、挑战与展望" : "Artificial Intelligence-Driven Drug Discovery in Traditional Chinese Medicine: Advances, Challenges, and Future Perspectives",
        keywords: ["artificial intelligence", "traditional Chinese medicine", "drug discovery", "network pharmacology"],
        sections: sections.map((s) => ({ key: s.key, heading: s.heading || s.role.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) })) }));
    }
    if (u.startsWith('Stage 8 — write the "Literature Search Methods"')) {
      // the facts hold no counts of records (the page states them after the text): the methods say how, not how many
      const f = jsonBetween(u, "state it in one sentence. ", "\n") || {};
      const scope = (f.scope_boundary || []).length ? ` The review does not cover ${f.scope_boundary.map((x) => x.split(":")[0].toLowerCase()).join(" or ")}, for which no evidence was found.` : "";
      return answer(`This AI-assisted narrative search covered ${(f.databases || []).join(", ") || "the classical corpus"}, from ${f.years?.from ?? "the earliest records"} to ${f.years?.to ?? "the present"}. Records were screened on their titles and abstracts against the inclusion and exclusion criteria, and ${f.full_texts || "their abstracts"} were read for extraction.${scope}`);
    }
    if (u.startsWith("Stage 8 — write the section")) {
      const records = jsonBetween(u, "<evidence>", "</evidence>") || [];
      const conflicts = /disagree; discuss each disagreement[^:]*: (\[.*\])/.exec(u);
      const out = [];
      for (const r of records) {
        if (r.type === "classical_text") {
          out.push(`The classical text ${r.book} records the passage "${(r.passage || "").slice(0, 24)}" as part of its historical account [${r.id}].`);
          if (faults.efficacy) out.push(`This passage proves that the formula is clinically effective today [${r.id}].`);
          continue;
        }
        const f = (r.findings || [])[0];
        if (f) out.push(`${f.quote.replace(/\.$/, "")} [${r.id}].`);
        else if (r.abstract) out.push(`${sentencesOf(r.abstract)[0]?.replace(/\.$/, "") || r.title} [${r.id}].`);
      }
      if (conflicts && !faults.skipConflict) {
        for (const c of JSON.parse(conflicts[1])) out.push(`The two trials disagree about the benefit of the AI-selected formula for functional dyspepsia [${c.a}; ${c.b}].`);
      }
      if (faults.fabricate && records.length) out.push(`A further trial confirmed the herbal formula for functional dyspepsia [ev_999999].`);
      if (faults.invent && records.length) out.push(`The deep learning model reached an AUC of 0.97 on held-out targets [${records[0].id}].`);
      if (faults.disclaim && records.length) out.push("These classical records have historical and textual value but cannot establish modern clinical efficacy.");
      if (faults.placeholder && records.length) out.push("No relevant records are available in the provided evidence for this question.");
      if (faults.leak && records.length) out.push(`As the record ev_${String(records[0].id).slice(3)} shows in its abstract, Stage 8 — the findings are mixed.`);
      if (faults.brackets && records.length) out.push(`The first record is cited again here [[${records[0].id}]], and once more 【${records[0].id}】.`);
      if (!out.length) out.push("Further work should examine these questions in prospective designs with external validation.");
      // about the length asked for, with sentences that claim nothing
      const target = Number(/about (\d+) words/.exec(u)?.[1] || 0) * 0.8;
      for (let k = 0; out.join(" ").split(/\s+/).length < target && k < 60; k++) out.push(NEUTRAL[k % NEUTRAL.length]);
      return answer(out.join(" "));
    }
    if (u.startsWith("Write the abstract")) {
      return answer("Background: artificial intelligence is being applied to drug discovery in traditional Chinese medicine. Objectives: this review maps the methods and the evidence behind them. Principal findings: deep learning and network pharmacology propose targets and compounds, a few predictions were confirmed in assays, and the clinical trials of AI-selected formulas disagree. Conclusions: the evidence is promising but early, and prospective validation is needed before any clinical use. The classical texts provide historical context rather than clinical proof, and the computational predictions require experimental confirmation in independent cohorts.");
    }
    if (u.startsWith("Stage 9 — for each numbered sentence")) {
      const list = jsonBetween(u, "Sentences: ", "\nReturn JSON") || [];
      const records = jsonBetween(u, "<evidence>", "</evidence>") || [];
      const text = JSON.stringify(records).toLowerCase();
      return answer(JSON.stringify({ verdicts: list.map(({ i, sentence }) => {
        const words = (sentence.toLowerCase().replace(/\[[^\]]*\]/g, "").match(/[a-z]{5,}/g) || []);
        const held = words.filter((w) => text.includes(w)).length;
        const wrongNumber = (sentence.replace(/\[[^\]]*\]/g, "").match(/\d+(?:\.\d+)?/g) || []).some((n) => !text.includes(n));
        const efficacy = /clinically effective|proves that/i.test(sentence);
        return { i, verdict: wrongNumber || efficacy || (words.length > 3 && held / words.length < 0.4) ? "unsupported" : "supported", reason: wrongNumber ? "a number the sources do not state" : efficacy ? "a historical text is no clinical proof" : "",
          asserts_efficacy: efficacy };
      }) }));
    }
    if (u.startsWith("Stage 9 — edit the section")) {
      // the copy editor: each flagged sentence that cites nothing said anew, in words used nowhere before; with the faults,
      // an editor that drops a citation, adds a number, or hands the section back as it was
      const text = between(u, "The section:\n", "\nReturn the whole edited section");
      const found = jsonBetween(u, "An editor found these problems: ", "\nMend them") || [];
      if (faults.idleEditor) return answer(text);
      let out = text;
      for (const f of found) {
        if (/\[ev_/.test(f.sentence)) continue;
        const at = out.lastIndexOf(f.sentence);
        if (at >= 0) out = out.slice(0, at) + fresh() + out.slice(at + f.sentence.length);
      }
      if (faults.dropCitation) out = out.replace(/\[(ev_\d{6})\]/, "");
      if (faults.addNumber) out = out.replace(/\.(\s|$)/, ". Some 42 further studies were found.$1");
      return answer(out);
    }
    if (u.startsWith("Stage 9 — revise the section")) {
      const text = between(u, "The section:\n", "\nReturn the whole revised section");
      const wrong = jsonBetween(u, "failed verification:\n", "\nFor each") || [];
      const tasks = jsonBetween(u, "The section as a whole needs: ", "\nKeep every other") || [];
      const records = jsonBetween(u, "<evidence>", "</evidence>") || [];
      if (faults.stubborn) return answer(text);
      let out = text;
      for (const w of wrong) out = out.replace(w.sentence, "");
      // the repairs: a disagreement discussed in one sentence citing both sides; records cited, each by its first finding
      for (const t of tasks) {
        const ids = (t.match(/ev_\d{6}/g) || []);
        if (/disagreement/.test(t) && ids.length === 2) out += ` However, the two trials disagree about the benefit of the AI-selected formula [${ids[0]}; ${ids[1]}].`;
        else if (/cite each of these records/.test(t) && !faults.noCoverage) {
          for (const id of ids) {
            const r = records.find((x) => x.id === id);
            const f = r?.findings?.[0];
            if (f) out += ` ${f.quote.replace(/\.$/, "")} [${id}].`;
            else if (r?.type === "classical_text") out += ` The classical text ${r.book} records this passage as part of its historical account [${id}].`;
          }
        }
      }
      return answer(out.replace(/[ \t]{2,}/g, " ").trim());
    }
    if (u.startsWith("Stage 9 — read the whole review")) {
      if (!faults.coherence) return answer(JSON.stringify({ edits: [] }));
      const sections = [...u.matchAll(/<section key="([^"]+)" heading=[^>]*>\n([\s\S]*?)\n<\/section>/g)].map((m) => ({ key: m[1], text: m[2] }));
      const second = sections[1];
      const first = sentencesOf(second?.text || "")[0];
      const cited = sections.flatMap((x) => sentencesOf(x.text)).find((x) => /\[ev_\d{6}\]/.test(x));
      const edits = [];
      if (first) edits.push({ section: second.key, find: first, replace: `Building on the introduction, ${first.charAt(0).toLowerCase()}${first.slice(1)}`, why: "a transition" });
      if (cited) edits.push({ section: sections.find((x) => x.text.includes(cited)).key, find: cited, replace: cited.replace(/\s*\[ev_\d{6}(?:; ev_\d{6})*\]/, ""), why: "drops a citation" });
      if (cited) edits.push({ section: sections.find((x) => x.text.includes(cited)).key, find: cited, replace: cited.replace(/\.$/, " in 77 studies."), why: "adds a number" });
      return answer(JSON.stringify({ edits }));
    }
    return answer("{}");
  };
  return { fn, calls };
}

/** Everything a review runs with, scripted: the model, the gateway, the tools, a store in memory, a clock. */
export function deps({ faults = {}, gw = {}, start = Date.UTC(2026, 10, 29, 22, 0, 0), passages = PASSAGES, bridge = {}, unreadable = [] } = {}) {
  const m = model(faults);
  const g = gateway(gw);
  const t = tools(passages, { bridge, unreadable });
  const saved = [];
  const reports = [];
  let now = start;
  return {
    m, g, t, saved, reports,
    d: {
      model: m.fn, literature: g.fn, tool: t.fn,
      report: async (x) => { reports.push(x); return { repeat: false }; },
      save: async (s) => { saved.push(structuredClone(s)); },
      now: () => (now += 1000),
    },
  };
}

export const CONFIG = { topic: "Artificial intelligence-driven drug discovery in traditional Chinese medicine", type: "narrative", language: "en",
  journal: "Journal of Ethnopharmacology", words: 3000, scope: "modern", style: "vancouver", memory: false, verification: true };
