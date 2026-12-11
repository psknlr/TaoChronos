// 小道 · 科研综述: the classics as a review reads them (web/js/review/classics.js) — a condition's names in three tiers,
// the canon's prior, the searches era by era within a call bound, each passage read whole before it is screened, one
// passage in several witnesses, quotations traced to their source, modern terms, overseas works, toxic drugs and one way
// of writing a condition — against a scripted runtime whose every call is recorded.
// Run: node --test tests/review/classics.test.mjs

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  anachronisms, canonPrior, eraLabel, eraOf, ERAS, expandTerms, fold, FOUNDATIONAL, foundationalOf, harmonize, hydrate, MODERN,
  nationalityOf, nearDuplicates, priorOf, queriesOf, quotationOf, recordOf, safetyNote, screenText, searchClassics, similarity,
  tierOf, titleKey, toSimplified, TOXIC, toxicIn, tracePrimary,
} from "../../web/js/review/classics.js";
import { LANGS } from "../../web/js/review/config.js";
import { screen as screenAsk, summary } from "../../web/js/review/prompts.js";
import { FOLD, T2S, WORDS } from "../../web/js/review/script-data.js";

/** The runtime's tools as a script: every call recorded (name and arguments) and answered by `answer` — a value, or what it
 * throws; the answers come back on a later turn, as the runtime's do. */
function runtime(answer) {
  const calls = [];
  const call = async (name, args) => {
    calls.push({ name, args: structuredClone(args) });
    await new Promise((r) => setImmediate(r));
    return answer(name, args);
  };
  return { call, calls };
}
const names = (calls) => calls.map((c) => c.name);
const ids = (hits) => hits.map((h) => h.passage_id);
const chars = (s) => Array.from(s).length;

// ------------------------------------------------------------------ the eras
test("the four eras: their bounds, the year each holds, and a label in each of the manuscript's languages", () => {
  assert.deepEqual(ERAS.map((e) => [e.key, e.after, e.before]),
    [["pre_han", undefined, 220], ["wei_tang", 221, 959], ["song_yuan", 960, 1367], ["ming_qing", 1368, 1911]]);
  assert.ok(Object.isFrozen(ERAS));
  for (const [year, key] of [[-500, "pre_han"], [220, "pre_han"], [221, "wei_tang"], [652, "wei_tang"], [959, "wei_tang"], [960, "song_yuan"],
    [1367, "song_yuan"], [1368, "ming_qing"], [1911, "ming_qing"], [1912, null], [2026, null]]) assert.equal(eraOf(year), key, String(year));
  for (const v of [null, undefined, "1600", NaN, Infinity]) assert.equal(eraOf(v), null);
  assert.deepEqual(LANGS, ["en", "zh", "zh-Hant", "ja", "ko", "fr", "de", "es", "ru"]);
  for (const e of ERAS) for (const lang of LANGS) assert.ok(e.labels[lang]?.trim(), `${e.key} in ${lang}`);
  assert.deepEqual(ERAS.map((e) => eraLabel(e.key, "zh")), ["先秦两汉", "魏晋至隋唐五代", "宋金元", "明清"]);
  assert.equal(eraLabel("song_yuan", "zh-Hant"), "宋金元");
  assert.equal(eraLabel("ming_qing", "xx"), "Ming and Qing");
  assert.equal(eraLabel(null), "");
});

// ------------------------------------------------------------------ the terms
const BRIDGE = {
  disease: { id: "lung_cancer", label: "肺癌", en: "lung cancer", icd10: "C34" },
  forms: { 咯血: ["咳血", "唾血", "血"], 胸痛: ["胸痛", "胸中痛"], 消瘦: ["羸瘦"] },
  names: [{ term: "肺积", passages: 4 }, { term: "息賁", passages: 3 }, { term: "肺壅", passages: 2 }, { term: "咳嗽", passages: 9 },
    { term: "痈", passages: 1 }, { term: "lung", passages: 1 }],
  passages: [],
};
const LUNG = { disease: "肺癌", modernTerms: ["非小细胞肺癌", "肺癌"], classicalTerms: ["肺積", "息贲、肺痿", "咳血", "胸痛"] };

test("expandTerms: the bridge asked once for a named disease; core, anchors and findings each term once, findings apart", async () => {
  const w = runtime((name) => (name === "bridge.reverse" ? BRIDGE : null));
  const t = await expandTerms(LUNG, w.call);
  assert.deepEqual(w.calls, [{ name: "bridge.reverse", args: { disease: "肺癌", limit: 15, items: 15 } }]);
  assert.equal(t.via, "bridge.reverse");
  assert.equal(t.error, undefined);
  assert.deepEqual(t.modern, ["肺癌", "非小细胞肺癌", "lung cancer"]);
  assert.deepEqual(t.core, ["肺積", "息贲", "肺痿"], "the model's names, as it wrote them");
  // 肺积 and 息賁 are 肺積 and 息贲 folded; 咳嗽 is a finding, 痈 a single character, lung no name in the classics
  assert.deepEqual(t.anchors, ["肺壅"]);
  // 咳血 once (the model's and the bridge's), 血 alone is no finding
  assert.deepEqual(t.symptoms, ["咳血", "胸痛", "唾血", "胸中痛", "羸瘦"]);
  const all = [...t.modern, ...t.core, ...t.anchors, ...t.symptoms].map(fold);
  assert.equal(new Set(all).size, all.length, "each term once across the tiers, compared folded");
  // a reply that holds the result
  const wrapped = await expandTerms(LUNG, runtime(() => ({ result: BRIDGE })).call);
  assert.equal(wrapped.via, "bridge.reverse");
  assert.deepEqual(wrapped.anchors, ["肺壅"]);
  // the model named none of the classics' names: the bridge's are the condition's
  const bare = await expandTerms({ disease: "肺癌" }, runtime(() => BRIDGE).call);
  assert.deepEqual(bare.core, ["肺积", "息賁", "肺壅"]);
  assert.deepEqual(bare.anchors, []);
});

test("expandTerms falls back to the model's terms: the bridge fails or has no profile, or no disease is named", async () => {
  const failed = runtime(() => { throw new Error("no disease profile '肺癌'"); });
  const t = await expandTerms(LUNG, failed.call);
  assert.equal(failed.calls.length, 1);
  assert.equal(t.via, "model");
  assert.equal(t.error, "bridge.reverse: no disease profile '肺癌'");
  assert.deepEqual([t.modern, t.core, t.anchors, t.symptoms], [["肺癌", "非小细胞肺癌"], ["肺積", "息贲", "肺痿"], [], ["咳血", "胸痛"]]);
  const empty = await expandTerms(LUNG, runtime(() => ({ note: "nothing" })).call);
  assert.equal(empty.via, "model");
  assert.equal(empty.error, "bridge.reverse: no names in its answer");
  const none = runtime(() => BRIDGE);
  const t2 = await expandTerms({ classicalTerms: ["肺痿", "肺萎"] }, none.call);
  assert.equal(none.calls.length, 0, "no disease named: no call");
  assert.deepEqual([t2.via, t2.core], ["model", ["肺痿"]]);
  // a condition named only by its findings keeps them as its names (searched alone)
  const only = await expandTerms({ classicalTerms: ["咳嗽", "喘"] }, null);
  assert.deepEqual([only.core, only.symptoms], [["咳嗽", "喘"], []]);
  // at most twelve a tier
  const many = await expandTerms({ classicalTerms: Array.from({ length: 20 }, (_, i) => `肺病${"甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉"[i]}`) }, null);
  assert.equal(many.core.length, 12);
});

test("queriesOf and tierOf: names alone, findings only two together", () => {
  const terms = { modern: [], core: ["息贲", "肺积"], anchors: ["肺壅"], symptoms: ["咳血", "胸痛", "喘"], via: "model" };
  assert.deepEqual(queriesOf(terms), ["息贲", "肺积", "肺壅", "咳血 胸痛", "咳血 喘", "胸痛 喘"]);
  assert.deepEqual(queriesOf(terms, { pairs: 1 }), ["息贲", "肺积", "肺壅", "咳血 胸痛"]);
  assert.deepEqual(tierOf("肺積，一名息賁", terms), { tier: "core", terms: ["息贲", "肺积"] });
  assert.deepEqual(tierOf("肺之積，名曰息賁", terms), { tier: "core", terms: ["息贲"] }, "肺之积 is no 肺积");
  assert.deepEqual(tierOf("發肺壅", terms), { tier: "anchors", terms: ["肺壅"] });
  assert.deepEqual(tierOf("咳血", terms), { tier: null, terms: ["咳血"] }, "one finding puts a passage nowhere");
  assert.deepEqual(tierOf("咳血而胸痛", terms), { tier: "symptoms", terms: ["咳血", "胸痛"] });
  // 咳 inside 咳嗽 is one finding, not two
  assert.deepEqual(tierOf("咳嗽", { ...terms, core: [], anchors: [], symptoms: ["咳", "咳嗽"] }), { tier: null, terms: ["咳嗽"] });
});

// ------------------------------------------------------------------ the canon's prior
const CANON = {
  works: [{ rank: 1, title: "黄帝内经素问" }, { rank: 2, title: "伤寒论" }, { rank: 3, title: "金匮要略方论" }, { rank: 5, title: "难经" },
    { rank: 7, title: "备急千金要方" }, { rank: 9, title: "诸病源候论" }, { rank: 12, title: "外台秘要" }, { rank: 15, title: "医宗金鉴" },
    { rank: 20, title: "景岳全书", work: "w_jingyue", open_witness: "jc_e001", witnesses: ["ws_jy1"], books: ["tcm_jy"] }],
  listed: 100,
};
const prior = (rank) => Math.round((1 - Math.log(rank) / Math.log(101)) * 1e4) / 1e4;

test("canonPrior: one call; 1 for the canon's first work, falling with the logarithm of the rank; by title, edition and id", async () => {
  const w = runtime(() => CANON);
  const map = await canonPrior(w.call);
  assert.deepEqual(w.calls, [{ name: "classics.canon", args: { limit: 200 } }]);
  assert.equal(map.get(fold("黄帝内经素问")), 1);
  assert.equal(map.get("伤寒论"), prior(2));
  for (const id of ["w_jingyue", "jc_e001", "ws_jy1", "tcm_jy"]) assert.equal(map.get(id), prior(20), id);
  const p = [1, 2, 3, 5, 7, 9, 12, 15, 20].map(prior);
  for (let i = 1; i < p.length; i++) assert.ok(p[i] < p[i - 1] && p[i] > 0);
  // a witness as catalogues title it: in traditional characters, with a later printing's qualifier or an edition note,
  // under the corpus's title of the work, or by its book's id
  assert.equal(priorOf({ title: "重广补注黄帝内经素问" }, map), 1);
  assert.equal(priorOf({ title: "金匱要略方論" }, map), prior(3));
  assert.equal(priorOf({ title: "金匮要略方论（明刻本）" }, map), prior(3));
  assert.equal(priorOf({ title: "金匮方论" }, map), prior(3));
  assert.equal(priorOf({ title: "千金方" }, map), prior(7));
  assert.equal(priorOf({ book_id: "jc_e001", title: "張氏類經" }, map), prior(20));
  assert.equal(priorOf({ title: "杂病源流犀烛" }, map), 0);
  assert.equal(priorOf({ title: "伤寒论" }, new Map()), 0);
  assert.equal(priorOf({ title: "伤寒论" }, null), 0);
  // its limit passed on; a reply holding the result; a failed call or a malformed answer: an empty map
  const fifty = runtime(() => ({ result: CANON }));
  assert.equal((await canonPrior(fifty.call, 50)).get("难经"), prior(5));
  assert.deepEqual(fifty.calls[0].args, { limit: 50 });
  assert.equal((await canonPrior(runtime(() => { throw new Error("down"); }).call)).size, 0);
  assert.equal((await canonPrior(runtime(() => ({ works: "none" })).call)).size, 0);
});

test("foundationalOf: a witness of 内经, 难经, 伤寒, 金匮, 病源 or 千金 dated before 1150, or undated; titleKey", () => {
  assert.deepEqual(FOUNDATIONAL.map((f) => f.name), ["内经", "难经", "伤寒", "金匮", "病源", "千金"]);
  const cases = [[{ title: "黄帝内经素问", year: -200 }, "neijing"], [{ title: "重广补注黄帝内经素问", year: 1067 }, "neijing"],
    [{ title: "灵枢经" }, "neijing"], [{ title: "难经集注" }, "nanjing"], [{ title: "王翰林集注黄帝八十一难经" }, "nanjing"],
    [{ title: "伤寒论" }, "shanghan"], [{ title: "注解伤寒论", year: 1144 }, "shanghan"], [{ title: "金匱要略方論" }, "jingui"],
    [{ title: "诸病源候论", year: 610 }, "bingyuan"], [{ title: "备急千金要方", year: 652 }, "qianjin"], [{ title: "千金翼方" }, "qianjin"],
    [{ title: "备急千金要方", year: 1307 }, null], [{ title: "外台秘要", year: 752 }, null], [{ title: "景岳全书", year: 1624 }, null], [{}, null]];
  for (const [hit, key] of cases) assert.equal(foundationalOf(hit), key, JSON.stringify(hit));
  assert.equal(titleKey("重广补注黄帝内经素问"), "黄帝内经素问");
  assert.equal(titleKey("新刊 金匱要略（明刻本）"), "金匮要略");
});

// ------------------------------------------------------------------ the searches
// a corpus whose search scores each passage by its weight: late compendia high, the foundational classics low
const P = (passage_id, book_id, title, year, weight, text, extra = {}) => ({ passage_id, book_id, title, year, weight, text, ...extra });
const WORLD = [
  P("sw_7", "b_suwen", "黄帝内经素问", -200, 1.5, "二阳之病发心脾，有不得隐曲，女子不月；其传为风消，其传为息贲者，死不治。"),
  P("nj_56", "b_nanjing", "难经", -100, 2, "肺之积，名曰息贲，在右胁下，覆大如杯。久不已，令人洒淅寒热，喘咳，发肺壅。"),
  P("jg_7", "b_jingui", "金匮要略方论", 210, 2.5, "问曰：热在上焦者，因咳为肺痿。肺痿之病，从何得之？师曰：或从汗出，或从呕吐。"),
  P("by_21", "b_bingyuan", "诸病源候论", 610, 1.2, "肺痿候：肺主气，为五脏上盖。气主皮毛，故易伤于风邪，汗出伤津，故成肺痿。"),
  P("qj_17", "b_qianjin", "备急千金要方", 652, 1.0, "治肺痿涎唾多，心中温温液液者，甘草汤方。"),
  P("wt_10a", "b_waitai", "外台秘要", 752, 1.8, "肺痿方一十首。深师疗肺痿，咳唾涎沫不止，咽燥而渴方。"),
  P("wt_10b", "b_waitai", "外台秘要", 752, 1.6, "又疗肺痿咳嗽，吐涎沫，心中温温，咽燥而不渴者方。"),
  P("sh_6", "b_shenghui", "太平圣惠方", 992, 3, "治肺积，气喘咳嗽，胸膈不利，宜服此方。", { alias: { 息贲: "肺积" } }),
  P("sj_49", "b_shengji", "圣济总录", 1117, 1.4, "肺积息贲，气逆背痛，喘咳不已，宜服此方。"),
  P("sy_8", "b_sanyin", "三因极一病证方论", 1174, 1.3, "肺之积名曰息贲，以春甲乙日得之。"),
  P("pj_1", "b_puji", "普济方", 1406, 10, "肺痿者，肺气痿弱不振也。"),
  P("gm_1", "b_gangmu", "医学纲目", 1565, 8.5, "息贲在右胁下。", { flags: ["homonym:息贲"] }),
  P("zz_1", "b_zhunsheng", "证治准绳", 1602, 9, "肺痿属热，咳唾涎沫。"),
  P("jy_1", "b_jingyue", "景岳全书", 1624, 8, "肺痿之证，咳唾脓血。"),
  P("bs_1", "b_benshu", "本草述钩元", 1666, 9.5, "山药治肺痿。", { flags: ["anachronism:山药<1063:layer"] }),
  P("yz_1", "b_yizong", "医宗金鉴", 1742, 6, "肺痿，咳吐浊唾涎沫。"),
  P("zb_1", "b_zabing", "杂病源流犀烛", 1773, 7, "肺痿，肺热叶焦也。"),
  P("ud_1", "b_undated", "医方摘要", null, 5, "肺痿久咳方。"),
];

/** classics.search over a corpus: the passages holding every word of the query, in the era and books asked; a passage that
 * holds only another name of the term (its alias) comes labelled with via. */
function searchOf(world) {
  return (args) => {
    const words = String(args.query).split(/\s+/).filter(Boolean);
    const bounded = args.after !== undefined || args.before !== undefined;
    const inEra = (p) => !bounded || (p.year !== null && (args.after === undefined || p.year >= args.after) && (args.before === undefined || p.year < args.before));
    const hits = [];
    for (const p of world) {
      if (!inEra(p) || (args.books && !args.books.includes(p.book_id))) continue;
      const hit = { passage_id: p.passage_id, book_id: p.book_id, title: p.title, authors: [], dynasty: null, year: p.year, period: null,
        locator: `${p.title}·${p.passage_id}`, text: p.text, score: p.weight, routes: ["bm25"], matched: [args.query], flags: p.flags ?? [], via: [] };
      if (words.every((q) => p.text.includes(q))) hits.push(hit);
      else if (words.length === 1 && p.alias?.[words[0]]) {
        const surface = p.alias[words[0]];
        hits.push({ ...hit, matched: [surface], via: [{ surface, for: [words[0]], referent: words[0], direction: "drug→alias", kind: "异名" }] });
      }
    }
    return { hits: hits.sort((a, b) => b.score - a.score).slice(0, args.k ?? 10) };
  };
}
const worldCall = (world = WORLD, fail = () => false) => runtime((name, args) => {
  if (name === "classics.canon") return CANON;
  if (name === "classics.search") {
    if (fail(args)) throw new Error("timeout");
    return searchOf(world)(args);
  }
  throw new Error(`unexpected ${name}`);
});

test("searchClassics: the canon, then each term unbounded and in each era (as after and before), breadth first; merged by passage", async () => {
  const w = worldCall();
  const r = await searchClassics({ terms: ["息贲", "息賁", "肺痿"], call: w.call });
  assert.deepEqual(names(w.calls), ["classics.canon", ...Array(10).fill("classics.search")]);
  const q = (query, era = {}) => ({ query, k: 8, ...era });
  const eras = [{ before: 221 }, { after: 221, before: 960 }, { after: 960, before: 1368 }, { after: 1368, before: 1912 }];
  assert.deepEqual(w.calls.slice(1).map((c) => c.args), [q("息贲"), q("肺痿"), ...eras.map((e) => q("息贲", e)), ...eras.map((e) => q("肺痿", e))],
    "息賁 is 息贲 folded: searched once");
  assert.equal(r.calls, 11);
  assert.equal(r.complete, true);
  assert.equal(r.hits.length, WORLD.length, "every passage found, each once");
  assert.equal(new Set(ids(r.hits)).size, r.hits.length);
  assert.deepEqual(r.searches.map((s) => [s.term, s.era, s.ok, s.n]), [["息贲", null, true, 6], ["肺痿", null, true, 8],
    ["息贲", "pre_han", true, 2], ["息贲", "wei_tang", true, 0], ["息贲", "song_yuan", true, 3], ["息贲", "ming_qing", true, 1],
    ["肺痿", "pre_han", true, 1], ["肺痿", "wei_tang", true, 4], ["肺痿", "song_yuan", true, 0], ["肺痿", "ming_qing", true, 6]]);
  const jg = r.hits.find((h) => h.passage_id === "jg_7");
  assert.deepEqual(jg.found, [{ term: "肺痿", era: null }, { term: "肺痿", era: "pre_han" }]);
  assert.deepEqual([jg.era, jg.foundational, jg.prior, jg.norm], ["pre_han", "jingui", prior(3), 1]);
  // reranked: normalised score × (1 + 0.6 × prior), best first
  for (const h of r.hits) assert.equal(h.rerank, Math.round(h.norm * (1 + 0.6 * h.prior) * 1e4) / 1e4, h.passage_id);
  for (let i = 1; i < r.hits.length; i++) assert.ok(r.hits[i - 1].rerank >= r.hits[i].rerank);
  const at = (hits, id) => ids(hits).indexOf(id);
  assert.ok(at(r.hits, "yz_1") < at(r.hits, "zb_1"), "医宗金鉴 (score 6, in the canon) above 杂病源流犀烛 (score 7, not in it)");
  // with no prior (given: no canon call) the scores alone rank them
  const flat = worldCall();
  const r0 = await searchClassics({ terms: ["息贲", "肺痿"], call: flat.call, prior: new Map() });
  assert.equal(flat.calls.filter((c) => c.name === "classics.canon").length, 0);
  assert.equal(r0.calls, 10);
  assert.ok(at(r0.hits, "zb_1") < at(r0.hits, "yz_1"));
  // counts by era, for the log; the undated passage is "other"
  assert.deepEqual(r.counts, { pre_han: { found: 3, kept: 3 }, wei_tang: { found: 4, kept: 4 }, song_yuan: { found: 3, kept: 3 },
    ming_qing: { found: 7, kept: 7 }, other: { found: 1, kept: 1 } });
});

test("searchClassics keeps every era's quota and each foundational classic's witness, the reserved places to direct, unflagged hits", async () => {
  const w = worldCall();
  const r = await searchClassics({ terms: ["息贲", "肺痿"], call: w.call, limit: 9, quotaPerEra: 2 });
  // ranked on the scores alone the late compendia fill a selection of nine; 外台秘要 outranks 诸病源候论 and 备急千金要方
  assert.deepEqual(ids(r.hits), ["jg_7", "nj_56", "sw_7", "pj_1", "jy_1", "by_21", "qj_17", "sj_49", "sy_8"]);
  assert.deepEqual(r.counts, { pre_han: { found: 3, kept: 3 }, wei_tang: { found: 4, kept: 2 }, song_yuan: { found: 3, kept: 2 },
    ming_qing: { found: 7, kept: 2 }, other: { found: 1, kept: 0 } });
  for (const e of ERAS) assert.ok(r.counts[e.key].kept >= Math.min(2, r.counts[e.key].found), e.key);
  const kept = new Set(r.hits.map((h) => h.foundational).filter(Boolean));
  assert.deepEqual([...kept].sort(), ["bingyuan", "jingui", "nanjing", "neijing", "qianjin"]);
  // the alias hit (太平圣惠方) outranks 圣济总录 and 三因方 but takes no reserved place; nor the flagged ones
  const all = await searchClassics({ terms: ["息贲", "肺痿"], call: worldCall().call, limit: 100 });
  const byId = Object.fromEntries(all.hits.map((h) => [h.passage_id, h]));
  assert.ok(byId.sh_6.rerank > byId.sj_49.rerank && byId.sh_6.rerank > byId.sy_8.rerank);
  assert.ok(byId.wt_10b.rerank > byId.by_21.rerank && byId.by_21.rerank > byId.qj_17.rerank);
  assert.ok(!ids(r.hits).includes("sh_6") && !ids(r.hits).includes("bs_1") && !ids(r.hits).includes("gm_1"));
});

test("searchClassics marks a hit found only under another name (alias, strict, found_via) and keeps every flag", async () => {
  const r = await searchClassics({ terms: ["息贲", "肺痿"], call: worldCall().call, limit: 100 });
  const byId = Object.fromEntries(r.hits.map((h) => [h.passage_id, h]));
  const sh = byId.sh_6;
  assert.deepEqual([sh.alias, sh.strict, sh.quarantine], [true, true, false]);
  assert.deepEqual(sh.found_via, ["肺积 for 息贲 (= 息贲) [drug→alias]"]);
  assert.equal(sh.via.length, 1, "the same label once, whichever searches found it");
  assert.deepEqual(sh.found, [{ term: "息贲", era: null }, { term: "息贲", era: "song_yuan" }]);
  assert.deepEqual([byId.nj_56.alias, byId.nj_56.strict, byId.nj_56.via, byId.nj_56.found_via], [false, false, [], []]);
  assert.deepEqual([byId.gm_1.alias, byId.gm_1.strict, byId.gm_1.flags], [false, true, ["homonym:息贲"]]);
  assert.deepEqual([byId.bs_1.quarantine, byId.bs_1.strict, byId.bs_1.flags], [true, false, ["anachronism:山药<1063:layer"]]);
  // found directly under one term and through an alias under another: not an alias hit, but still judged strictly
  const both = await searchClassics({ terms: ["息贲", "肺积"], call: worldCall().call, limit: 100 });
  const sh2 = both.hits.find((h) => h.passage_id === "sh_6");
  assert.deepEqual([sh2.alias, sh2.strict, sh2.found_via], [false, true, ["肺积 for 息贲 (= 息贲) [drug→alias]"]]);
  assert.deepEqual(sh2.found, [{ term: "息贲", era: null }, { term: "肺积", era: null }, { term: "息贲", era: "song_yuan" }, { term: "肺积", era: "song_yuan" }]);
});

test("searchClassics never makes more than maxCalls calls; books and k pass to every search; a failed search is logged", async () => {
  const four = worldCall();
  const r = await searchClassics({ terms: ["息贲", "肺痿"], call: four.call, maxCalls: 4 });
  assert.deepEqual(names(four.calls), ["classics.canon", "classics.search", "classics.search", "classics.search"]);
  assert.deepEqual(four.calls.slice(1).map((c) => [c.args.query, c.args.after, c.args.before]), [["息贲", undefined, undefined], ["肺痿", undefined, undefined], ["息贲", undefined, 221]]);
  assert.deepEqual([r.calls, r.complete, r.searches.length], [4, false, 3]);
  const one = worldCall();
  const r1 = await searchClassics({ terms: ["息贲", "肺痿"], call: one.call, maxCalls: 1 });
  assert.deepEqual(names(one.calls), ["classics.search"], "one call: the search, not the canon");
  assert.deepEqual([r1.calls, r1.complete, r1.prior.size], [1, false, 0]);
  const zero = worldCall();
  const r00 = await searchClassics({ terms: ["息贲"], call: zero.call, maxCalls: 0 });
  assert.deepEqual([zero.calls.length, r00.hits.length, r00.complete], [0, 0, false]);
  const exact = worldCall();
  assert.equal((await searchClassics({ terms: ["息贲", "肺痿"], call: exact.call, maxCalls: 11 })).complete, true);
  assert.equal(exact.calls.length, 11);
  const none = worldCall();
  assert.deepEqual((await searchClassics({ terms: [], call: none.call })).hits, []);
  assert.equal(none.calls.length, 0);
  // books and k
  const books = worldCall();
  const rb = await searchClassics({ terms: "息贲、肺痿", call: books.call, books: ["b_nanjing", "b_jingui"], k: 5 });
  for (const c of books.calls.slice(1)) assert.deepEqual([c.args.k, c.args.books], [5, ["b_nanjing", "b_jingui"]]);
  assert.deepEqual(ids(rb.hits).sort(), ["jg_7", "nj_56"]);
  // one search fails: logged, the others stand
  const flaky = worldCall(WORLD, (a) => a.query === "肺痿" && a.after === 221);
  const rf = await searchClassics({ terms: ["息贲", "肺痿"], call: flaky.call });
  assert.deepEqual(rf.searches.find((s) => s.ok === false), { term: "肺痿", era: "wei_tang", ok: false, n: 0, error: "timeout" });
  assert.equal(rf.searches.filter((s) => s.ok).length, 9);
  assert.ok(ids(rf.hits).includes("jg_7"));
});

// ------------------------------------------------------------------ each passage read whole
// the search's card is 120 characters around the term; the passage, as classics.get_passage gives it
const FEIZHANG = "上氣喘而躁者，屬肺脹，欲作風水，發汗則愈。咳而上氣，此為肺脹，其人喘，目如脫狀，脈浮大者，越婢加半夏湯主之。肺脹，咳而上氣，"
  + "煩躁而喘，脈浮者，心下有水，則肺脹肺氣壅塞，小青龍加石膏湯主之。";
const CARD = "肺痿吐涎沫而不咳者，其人不渴，必遗尿，小便数。所以然者，以上虚不能制下故也。此为肺中冷，必眩，多涎唾，甘草干姜汤以温之。若服汤已渴者，属消渴。甘草干姜汤方：甘草四两，干姜二两。";
const BEFORE = "問曰：寸口脈數，其人咳，口中反有濁唾涎沫者何？師曰：為肺痿之病。";
const AFTER = "肺痿涎唾多，心中溫溫液液者，炙甘草湯主之。";
const PASSAGES = {
  jg_7_4: { text: FEIZHANG, prev: "jg_7_3", next: "jg_7_5", edition: "邓珍本", title: "金匮要略方论", book_id: "b_jingui", dynasty: "东汉", year: 210, locator: "肺痿肺痈咳嗽上气病脉证治第七" },
  short: { result: { text: "肺痿，涎唾多。", prev: "before", next: "after" } },
  before: { text: BEFORE, prev: null, next: "short" },
  after: { text: AFTER, prev: "short", next: null },
  long: { text: `${"甲".repeat(500)}肺痿${"乙".repeat(498)}`, prev: null, next: null },
};
const passageCall = () => runtime((name, args) => {
  assert.equal(name, "classics.get_passage");
  const p = PASSAGES[args.passage_id];
  if (!p) throw new Error(`passage not found: ${args.passage_id}`);
  return p;
});
const card = (passage_id, text, extra = {}) => ({ passage_id, book_id: null, title: null, year: null, text, matched: ["肺痿"], found: [{ term: "肺痿", era: null }], ...extra });

test("hydrate reads each hit whole before any screening: the excerpt (…則肺脹肺) kept as such and never screened", async () => {
  const w = passageCall();
  const events = [];
  const call = async (name, args) => { events.push(`read ${args.passage_id}`); return w.call(name, args); };
  const hit = card("jg_7_4", "…則肺脹肺", { matched: ["肺胀"], found: [{ term: "肺胀", era: null }] });
  const screen = (text) => { events.push(`screen ${text}`); return text.includes("越婢加半夏湯") ? "include" : "exclude"; };
  assert.equal(screenText(hit), null, "a search's card is no passage to screen");
  const { hits, calls, read, missing } = await hydrate([hit], call);
  for (const h of hits) { const t = screenText(h); if (t !== null) screen(t); }
  assert.deepEqual(events, ["read jg_7_4", `screen ${FEIZHANG}`]);
  assert.ok(!events.some((e) => e === "screen …則肺脹肺"));
  const h = hits[0];
  assert.deepEqual([h.text, h.excerpt, h.full, h.chars, h.clipped], [FEIZHANG, "…則肺脹肺", true, chars(FEIZHANG), undefined]);
  assert.deepEqual([h.title, h.book_id, h.dynasty, h.year, h.locator, h.edition, h.prev, h.next],
    ["金匮要略方论", "b_jingui", "东汉", 210, "肺痿肺痈咳嗽上气病脉证治第七", "邓珍本", "jg_7_3", "jg_7_5"]);
  assert.deepEqual([calls, read, missing], [1, 1, 0]);
  assert.equal(hit.text, "…則肺脹肺", "the hit given is left as it was");
});

test("hydrate: a whole card costs no call; a short passage has its neighbours as marked context; long ones are cut around the term", async () => {
  assert.ok(chars(fold(CARD)) >= 60 && chars(CARD) <= 120, "the card is whole and long enough");
  const w = passageCall();
  const { hits, calls } = await hydrate([card("whole", CARD), card("short", "肺痿，涎唾多。"), card("long", "…甲甲肺痿乙乙…")], w.call, { maxChars: 100 });
  assert.deepEqual(w.calls.map((c) => c.args.passage_id), ["short", "long", "before", "after"], "the hits' own passages first, then the neighbours");
  assert.equal(calls, 4);
  const [whole, short, long] = hits;
  assert.deepEqual([whole.full, whole.text], [true, CARD]);
  assert.deepEqual([short.full, short.text, short.context], [true, "肺痿，涎唾多。", {
    before: { passage_id: "before", text: BEFORE }, after: { passage_id: "after", text: AFTER } }]);
  assert.equal(screenText(short), `[context: the passage before] ${BEFORE}\n[the passage] 肺痿，涎唾多。\n[context: the passage after] ${AFTER}`);
  assert.equal(screenText(whole), CARD);
  assert.deepEqual([long.full, long.clipped, long.chars], [true, true, 1000]);
  assert.ok(long.text.startsWith("…") && long.text.endsWith("…") && long.text.includes("肺痿"));
  assert.equal(chars(long.text), 102);
  // a neighbour longer than the context's length is cut, marked where cut
  const tail = runtime((name, args) => (args.passage_id === "s" ? { text: "肺痿。", prev: "p", next: null } : { text: `${"丙".repeat(300)}末` }));
  const [s] = (await hydrate([card("s", "肺痿。")], tail.call)).hits;
  assert.equal(s.context.before.text, `…${"丙".repeat(239)}末`);
  assert.equal(s.context.after, null);
});

test("hydrate stops at maxCalls; a hit left unread or whose read failed keeps full: false and is never screened", async () => {
  const w = passageCall();
  const r = await hydrate([card("short", "肺痿，涎唾多。"), card("missing", "…肺痿…"), card("jg_7_4", "…則肺脹肺")], w.call, { maxCalls: 2 });
  assert.deepEqual(w.calls.map((c) => c.args.passage_id), ["short", "missing"]);
  assert.deepEqual([r.calls, r.read, r.missing], [2, 1, 2]);
  const [short, missing, unread] = r.hits;
  assert.deepEqual([short.full, short.context], [true, undefined], "no call left for its neighbours");
  assert.deepEqual([missing.full, missing.hydrate_error, missing.text], [false, "passage not found: missing", "…肺痿…"]);
  assert.deepEqual([unread.full, unread.hydrate_error, unread.text], [false, "not read: the call bound", "…則肺脹肺"]);
  assert.equal(screenText(missing), null);
  assert.equal(screenText(unread), null);
  const none = passageCall();
  const r0 = await hydrate([card("jg_7_4", "…則肺脹肺")], none.call, { maxCalls: 0 });
  assert.deepEqual([none.calls.length, r0.hits[0].full], [0, false]);
});

test("recordOf: a hydrated hit as evidence — whole text, context, how it was found, and an overseas work's country", async () => {
  const { hits } = await hydrate([card("short", "肺痿，涎唾多。", { title: "杂病广要", dynasty: "清", year: 1853, authors: ["丹波元坚"],
    found_via: ["肺萎 for 肺痿 [asked]"], via: [{ surface: "肺萎" }], strict: true, flags: ["homonym:肺萎"] })], passageCall().call);
  const r = recordOf(hits[0], "2026-12-04T00:00:00Z", "肺痿");
  assert.equal(r.ref, "passage:short");
  assert.deepEqual([r.dynasty, r.country, r.full_text_access, r.full_text], ["日本·江户", "JP", true, "肺痿，涎唾多。"]);
  assert.match(r.context, /^\[context: the passage before\]/);
  assert.deepEqual([r.via, r.strict, r.flags, r.alias], [["肺萎 for 肺痿 [asked]"], true, ["homonym:肺萎"], undefined]);
  const unread = recordOf(card("x", "…肺痿…", { title: "景岳全书", dynasty: "明" }), "2026-12-04T00:00:00Z", "肺痿");
  assert.deepEqual([unread.full_text_access, unread.full_text, unread.dynasty, unread.country], [false, undefined, "明", undefined]);
  assert.equal(recordOf({ text: "no id" }, "t", "q"), null);
});

test("a passage of a later layer than its book (a commentary) keeps its own period for the screening and the text; an overseas work's layers never replace its country", async () => {
  // the 集注's commentary: the book dated by the 难经 (东汉), the passage, as classics.get_passage dates it, by its commentator (北宋)
  const GLOSS = "楊曰：息，長也。賁，膈也。言肺在膈上，其氣不行，漸長而逼於膈，故曰息賁。";
  const read = runtime((name, args) => ({ passage_id: args.passage_id, text: GLOSS, prev: null, next: null, edition: "四部丛刊影印日本庆安五年刊本",
    temporal: { dynasty: args.passage_id === "nanjing_jizhu.004.01075" ? "北宋" : "东汉", t_composition: { start: 1100, end: 1100 } } }));
  const { hits } = await hydrate([card("nanjing_jizhu.004.01075", "…息賁…", { title: "王翰林集注黄帝八十一难经", dynasty: "东汉", year: 1100 }),
    card("nanjing_jizhu.004.01074", "…息賁…", { title: "王翰林集注黄帝八十一难经", dynasty: "东汉", year: 100 })], read.call);
  assert.deepEqual(hits.map((h) => h.layer), ["北宋", "东汉"]);
  const [gloss, base] = hits.map((h) => recordOf(h, "2026-12-04T00:00:00Z", "息贲"));
  assert.deepEqual([gloss.dynasty, gloss.passage_dynasty, gloss.publication_year], ["东汉", "北宋", 1100]);
  assert.equal(base.passage_dynasty, undefined, "the base text, of its book's own period");
  // a label that names the passage's period already (an abridgement of a Northern Song work, made in the Qing)
  assert.equal(recordOf({ ...card("sj.1", GLOSS, { title: "圣济总录纂要", dynasty: "清（原书北宋）", year: 1681 }), full: true, layer: "清" }, "t", "息贲").passage_dynasty, undefined);
  // an overseas work: its country and era, never the Chinese dynasty the corpus dates its layers by
  const kampo = recordOf({ ...card("zabing.c055", GLOSS, { title: "杂病广要", dynasty: "清", year: 1853 }), full: true, layer: "清" }, "t", "肺痿");
  assert.deepEqual([kampo.dynasty, kampo.passage_dynasty], ["日本·江户", undefined]);
  const kampoLater = recordOf({ ...card("zabing.c056", GLOSS, { title: "杂病广要", dynasty: "清", year: 1853 }), full: true, layer: "明" }, "t", "肺痿");
  assert.equal(kampoLater.passage_dynasty, undefined);
  // what the model reads: the passage's own period beside its book's, in the screening's brief and the writing's summary
  const record = { ...gloss, evidence_id: "ev_000001", key_findings: [], limitations: [] };
  const asked = screenAsk({ inclusion: [], exclusion: [] }, [record]);
  assert.match(asked.user, /"dynasty":"东汉","year":1100,"passage_dynasty":"北宋"/);
  assert.match(asked.user, /"passage_dynasty", where given, is the period of the passage itself/);
  assert.deepEqual([summary(record).dynasty, summary(record).passage_dynasty], ["东汉", "北宋"]);
  assert.equal(summary({ ...base, evidence_id: "ev_000002", key_findings: [], limitations: [] }).passage_dynasty, undefined);
});

// ------------------------------------------------------------------ characters
test("fold: for comparison only — punctuation and spaces dropped, traditional and variant forms folded, 萎 made 痿 only in its names", () => {
  assert.equal(fold("肺之積，名曰息賁。"), fold("肺之积名曰息贲"));
  assert.equal(fold("咳， 嗽。\n"), "咳嗽");
  assert.equal(fold("欬嗽"), "咳嗽");
  assert.equal(fold("肺萎"), fold("肺痿"));
  assert.equal(fold("陰萎"), "阴痿");
  assert.equal(fold("萎躄"), "痿躄");
  assert.equal(fold("面色萎黃"), "面色萎黄", "萎黄, a sallow face, stays");
  assert.equal(fold("肌肉萎縮"), "肌肉萎缩");
  assert.equal(fold("黃耆"), "黄芪");
  assert.equal(fold("五藏六府"), "五脏六腑");
  assert.equal(fold("脈"), "脉");
  assert.equal(fold("ＡＣＴＨ"), "acth");
  assert.equal(fold(null), "");
  assert.equal(similarity("肺痿吐涎沫而不咳者", "肺萎吐涎沫而不欬者"), 1);
  assert.equal(similarity("肺痿吐涎沫", "伤寒中风"), 0);
});

test("toSimplified: one character for one, for display; 乾隆, 癥瘕 and 宫商角徵羽 as simplified Chinese writes them", () => {
  assert.equal(toSimplified("肺痿肺癰欬嗽上氣病脈證治"), "肺痿肺痈欬嗽上气病脉证治", "欬 is no traditional character: shown as written");
  assert.equal(toSimplified("乾隆年間刊本"), "乾隆年间刊本");
  assert.equal(toSimplified("乾薑"), "干姜");
  assert.equal(toSimplified("癥瘕積聚"), "癥瘕积聚");
  assert.equal(toSimplified("癥狀"), "症状");
  assert.equal(toSimplified("宮商角徵羽"), "宫商角徵羽");
  assert.equal(toSimplified("徵兆"), "征兆");
});

// the harness's own tables, derived again here as plugins/classics/domain.py derives them (ScriptTable, VariantTable)
const ROOT = new URL("../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), "utf8");
const lines = (s) => s.split(/\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/u);
const pairs = (s) => { const c = Array.from(s.replace(/\s+/g, "")); return Array.from({ length: c.length / 2 }, (_, i) => [c[2 * i], c[2 * i + 1]]); };
const tsv = (name) => {
  const out = [];
  for (const line of lines(read(`domains/classics/script/${name}`))) {
    if (!line || line.startsWith("#")) continue;
    const cols = line.split("\t");
    if (cols.length >= 2 && chars(cols[0]) === 1 && chars(cols[1]) === 1 && cols[0] !== cols[1]) out.push([cols[0], cols[1]]);
  }
  return out;
};
/** A top-level block of variants.yaml: its lines, comments aside. */
const yamlBlock = (text, key) => {
  const out = [];
  let inside = false;
  for (const line of lines(text)) {
    if (/^\S/.test(line)) { inside = line.startsWith(`${key}:`); continue; }
    if (inside && line.trim() && !line.trim().startsWith("#")) out.push(line);
  }
  return out;
};
const unquote = (s) => s.replace(/^(["'])(.*)\1$/u, "$2");

test("script-data.js is what the harness's own tables give: T2S from t2s.tsv, FOLD and WORDS as its normaliser folds", () => {
  // T2S: t2s.tsv's first candidate, one character for one
  const t2s = new Map();
  for (const [a, b] of tsv("t2s.tsv")) if (!t2s.has(a)) t2s.set(a, b);
  assert.deepEqual(pairs(T2S), [...t2s]);
  // ScriptTable: the four files in order, the first mapping of a character wins, chains followed (cycles dropped)
  const mapping = new Map();
  for (const name of ["ancient_variants.tsv", "jicheng_variants.tsv", "cmeta_variants.tsv", "t2s.tsv"]) {
    for (const [a, b] of tsv(name)) if (!mapping.has(a)) mapping.set(a, b);
  }
  const script = new Map();
  for (const [src, first] of mapping) {
    const seen = new Set([src]);
    let cur = first;
    while (mapping.has(cur) && !seen.has(cur)) { seen.add(cur); cur = mapping.get(cur); }
    if (cur !== src) script.set(src, cur);
  }
  // VariantTable: variants.yaml's char_variants first (through the script table), then the script table
  const yaml = read("domains/classics/variants.yaml");
  const variants = new Map();
  for (const line of yamlBlock(yaml, "char_variants")) {
    const m = /^\s+(\S+?):\s*(?:\{\s*to:\s*([^,}\s]+)|([^\s{#]+))/u.exec(line);
    assert.ok(m, `a character variant: ${line}`);
    const [src, to] = [unquote(m[1]), unquote(m[2] ?? m[3])];
    if (chars(src) === 1 && chars(to) === 1 && src !== to) variants.set(src, to);
  }
  assert.ok(variants.size >= 20 && variants.get("欬") === "咳");
  const combined = new Map();
  for (const [ch, to] of variants) combined.set(ch, script.get(to) ?? to);
  for (const [ch, to] of script) if (!combined.has(ch)) combined.set(ch, to);
  const table = new Map([...combined].filter(([k, v]) => k !== v));
  for (const k of t2s.keys()) assert.ok(table.has(k), `the fold keeps every conversion: ${k}`);
  assert.deepEqual(pairs(FOLD), [...table].filter(([k, v]) => t2s.get(k) !== v));
  // its word variants, longest first, in their character-folded form
  const words = yamlBlock(yaml, "word_variants").map((line) => {
    const m = /from:\s*([^,}\s]+)\s*,\s*to:\s*([^,}\s]+)/u.exec(line);
    assert.ok(m, `a word variant: ${line}`);
    return [unquote(m[1]), unquote(m[2])];
  }).sort((a, b) => chars(b[0]) - chars(a[0]));
  const folded = (w) => Array.from(w, (c) => table.get(c) ?? c).join("");
  assert.deepEqual(WORDS.trim().split(/\s+/), words.map(([a, b]) => folded(a) + folded(b)));
  // its sources and licences, in its header
  const head = read("web/js/review/script-data.js").split("export const")[0];
  for (const s of ["t2s.tsv", "OpenCC", "Apache License 2.0", "ancient_variants.tsv", "Unicode License", "jicheng_variants.tsv", "CC0 1.0",
    "中醫笈成", "cmeta_variants.tsv", "CC BY 4.0", "variants.yaml"]) assert.ok(head.includes(s), s);
});

// ------------------------------------------------------------------ one passage in several witnesses
const JG = "问曰：热在上焦者，因咳为肺痿。肺痿之病，从何得之？师曰：或从汗出，或从呕吐，或从消渴，小便利数，或从便难，又被快药下利，重亡津液，故得之。";
const JG_T = "問曰：熱在上焦者，因欬為肺痿。肺痿之病，從何得之？師曰：或從汗出，或從嘔吐，或從消渴，小便利數，或從便難，又被快藥下利，重亡津液，故得之。";
const WT = "深师疗肺痿，咳唾涎沫不止，咽燥而渴，生姜甘草汤方。生姜五两，甘草四两，人参三两，大枣十二枚。";

test("nearDuplicates: one cluster a passage (Jaccard over 3-grams of the folded texts), its primary kept: earliest, then the canon", () => {
  const recs = [
    { evidence_id: "ev_000001", title: "金匮要略方论", publication_year: 1340, full_text: JG_T, prior: 0.7 },
    { evidence_id: "ev_000002", title: "金匮要略方论", publication_year: 210, abstract: JG, prior: 0.7 },
    { evidence_id: "ev_000003", title: "医宗金鉴", publication_year: 1742, full_text: JG.replace("或从汗出", "或因汗出") },
    { evidence_id: "ev_000004", title: "外台秘要", publication_year: 752, full_text: WT, prior: 0.4 },
    { evidence_id: "ev_000005", title: "外台秘要方", publication_year: 752, full_text: WT, prior: 0.6 },
    { evidence_id: "ev_000006", title: "诸病源候论", publication_year: 610, full_text: "肺痿候：肺主气，为五脏上盖。" },
  ];
  assert.ok(similarity(JG, JG.replace("或从汗出", "或因汗出")) >= 0.8 && similarity(JG, JG.replace("或从汗出", "或因汗出")) < 0.95);
  const r = nearDuplicates(recs);
  assert.deepEqual(r.kept.map((x) => x.evidence_id), ["ev_000002", "ev_000005", "ev_000006"]);
  assert.deepEqual(r.dropped.map((d) => [d.id, d.kept]), [["ev_000001", "ev_000002"], ["ev_000003", "ev_000002"], ["ev_000004", "ev_000005"]]);
  assert.equal(r.dropped[0].similarity, 1);
  assert.match(r.dropped[0].why, /3 witnesses.*金匮要略方论 \(210\) kept, the earliest dated witness/);
  assert.match(r.dropped[2].why, /of the same date, the one the canon ranks higher/);
  assert.deepEqual(r.clusters.map((c) => [c.kept, c.dropped]), [["ev_000002", ["ev_000001", "ev_000003"]], ["ev_000005", ["ev_000004"]]]);
  // the threshold: at 0.95 the edited witness is a passage of its own
  assert.deepEqual(nearDuplicates(recs, 0.95).dropped.map((d) => d.id), ["ev_000001", "ev_000004"]);
  // the canon's map stands in for a record's own prior; an undated witness never outranks a dated one
  const map = new Map([["外台秘要", 0.4], ["外台秘要方", 0.6]]);
  const noPrior = recs.slice(3, 5).map(({ prior: _, ...x }) => x);
  assert.deepEqual(nearDuplicates(noPrior, 0.8, map).kept.map((x) => x.evidence_id), ["ev_000005"]);
  assert.deepEqual(nearDuplicates(noPrior).kept.map((x) => x.evidence_id), ["ev_000004"], "of the same standing, the first");
  const undated = nearDuplicates([{ ref: "a", text: WT }, { ref: "b", text: WT, year: 1800 }]);
  assert.deepEqual([undated.kept.map((x) => x.ref), undated.dropped[0].kept], [["b"], "b"]);
  assert.equal(r.why, r.clusters.map((c) => c.why).join("; "));
  assert.deepEqual(nearDuplicates([]), { kept: [], dropped: [], clusters: [], why: "" });
});

test("nearDuplicates: witnesses of one work and date that divide a passage otherwise are one passage; a commentary, a quotation, one book's passages are not", () => {
  // the corpus's own witnesses (顾从德本 against 林亿校正本; 邓珍本 against 明刊本): the editions cut the text in other places
  const SU = "其傳為風消，其傳為息賁者，死不治。";
  const SU_FULL = "曰：「二陽之病發心脾，有不得隱曲，女子不月。其傳為風消，其傳為息賁者，死不治。」";
  const JK = "問曰：熱在上焦者，因欬為肺痿。肺痿之病，何從得之？師曰：或從汗出，或從嘔吐，或從消渴，小便利數，或從便難，又被快藥下利，重亡津液，故得之。";
  const JK_FULL = `${JK.replace(/[：，。？]/g, "")}曰寸口脈數其人欬口中反有濁唾涎沫者何師曰為肺痿之病若口中辟辟燥欬即胸中隱隱痛脈反滑數此為肺癰`;
  const hit = (passage_id, title, text, year = null) => ({ passage_id, book_id: passage_id.split(".")[0], title, text, year, full: true });
  const witnesses = [
    hit("cm_suwen_gucongde.01367", "重广补注黄帝内经素问（顾从德本）", SU),
    hit("jc_a001.00255", "重广补注黄帝内经素问", SU_FULL),
    hit("cm_jingui_dengzhen.00434", "新编金匮方论（邓珍本）", JK),
    hit("jinkui_yaolue.001.00175", "新编金匮要略方论", JK_FULL),
  ];
  assert.ok(similarity(SU, SU_FULL) < 0.8 && similarity(JK, JK_FULL) < 0.8, "too unlike for the Jaccard alone");
  const r = nearDuplicates(witnesses);
  assert.deepEqual(r.kept.map((x) => x.passage_id), ["jc_a001.00255", "jinkui_yaolue.001.00175"], "of each, the fuller text");
  assert.deepEqual(r.dropped.map((d) => [d.id, d.kept, d.measure]), [["cm_suwen_gucongde.01367", "jc_a001.00255", "overlap"],
    ["cm_jingui_dengzhen.00434", "jinkui_yaolue.001.00175", "overlap"]]);
  assert.equal(r.dropped[0].similarity, 1);
  assert.ok(r.dropped[1].similarity >= 0.8);
  assert.match(r.dropped[0].why, /one held in the other at ≥ 0\.8\): 重广补注黄帝内经素问 kept, of the same date and standing, the fuller text/);
  // a commentary dated by its commentator is not its base text, however much of it it holds
  const BASE = "肺之積名曰息賁，在右脇下，覆大如杯。久不已，令人洒淅寒熱，喘咳，發肺壅。";
  const glossed = [hit("jc_a300.00092", "八十一难经", BASE, 100), hit("nanjing_jizhu.004.01075", "王翰林集注黄帝八十一难经", `${BASE}楊曰息長也賁膈也言肺在膈上其氣不行漸長而逼於膈故曰息賁`, 1100)];
  assert.equal(nearDuplicates(glossed).dropped.length, 0);
  // nor is a quotation in another work of the same date, two passages of one book, or a fragment too short to tell
  const quoting = `《千金》論曰：${JK}又療肺痿涎唾多出血心中溫溫液液者甘草湯方甘草二兩右一味切以水三升煮取一升半分溫三服又療肺痿咳唾涎沫不止咽燥而渴生薑甘草湯方`;
  assert.ok(similarity(JK, quoting) < 0.8);
  assert.equal(nearDuplicates([hit("qianjin.091.00001", "备急千金要方", JK, 652), hit("waitai.010.00002", "外台秘要", quoting, 652)]).dropped.length, 0);
  assert.equal(nearDuplicates([hit("jc_a001.00255", "重广补注黄帝内经素问", SU_FULL), hit("jc_a001.00300", "重广补注黄帝内经素问", SU)]).dropped.length, 0);
  assert.equal(nearDuplicates([hit("jc_a001.00255", "重广补注黄帝内经素问", SU_FULL), hit("cm_suwen_gucongde.00001", "黄帝内经素问", "息賁者死不治")]).dropped.length, 0);
  // the same date: years both unknown count as one; a known year against an unknown one does not
  assert.equal(nearDuplicates([hit("jc_a001.00255", "重广补注黄帝内经素问", SU_FULL, 762), hit("cm_suwen_gucongde.01367", "黄帝内经素问", SU)]).dropped.length, 0);
});

// ------------------------------------------------------------------ quotations at second hand
const SECOND = "麥門冬：《本草經疏》云：「麥門冬，實足陽明胃經之正藥，主心腹結氣，傷中傷飽，胃絡脈絕，羸瘦短氣。」今人用之，多取其清心潤肺。";
const PRIMARY = "疏：麦门冬禀天地之阴气以生。麦门冬，实足阳明胃经之正药，主心腹结气，伤中伤饱，胃络脉绝，羸瘦短气。其味甘平，其性微寒。";

test("quotationOf: the work a passage quotes (bracketed, or a known title bare), as cited, resolved, and the words quoted", () => {
  const q = quotationOf(SECOND, ["神农本草经疏", "本草纲目"]);
  assert.deepEqual(q, { quotes: "神农本草经疏", cited: "本草經疏", span: "麥門冬，實足陽明胃經之正藥，主心腹結氣，傷中傷飽，胃絡脈絕，羸瘦短氣。", at: 4 });
  assert.equal(quotationOf(SECOND).quotes, "神农本草经疏", "its full title, where no known title is it");
  assert.equal(quotationOf("《醫學心悟》曰：肺痿者，肺熱也。").quotes, "医学心悟");
  assert.deepEqual(quotationOf("《傷寒論·辨太陽病脈證并治》云：太陽之為病，脈浮。"), { quotes: "伤寒论", cited: "傷寒論·辨太陽病脈證并治",
    span: "太陽之為病，脈浮", at: 0 });
  const bare = quotationOf("千金云：治肺痿涎唾多，甘草汤方。");
  assert.deepEqual([bare.quotes, bare.cited, bare.span, bare.at], ["备急千金要方", "千金", "治肺痿涎唾多，甘草汤方", 0]);
  assert.equal(quotationOf("医学心悟云：肺痿者，肺热也。", ["医学心悟"]).quotes, "医学心悟");
  assert.equal(quotationOf("按《本草纲目》载：麦门冬……又《别录》云：……").quotes, "本草纲目", "the first citation");
  assert.deepEqual(quotationOf("仲景曰：肺痿吐涎沫。"), { quotes: null, cited: null, span: null, at: -1 });
  assert.deepEqual(quotationOf(""), { quotes: null, cited: null, span: null, at: -1 });
});

const traceCall = (passage = PRIMARY) => runtime((name, args) => {
  if (name === "classics.list_books") return [{ book_id: "b_jingshu", title: "神农本草经疏", composition: "1625" },
    { book_id: "b_jingshu_jy", title: "本草经疏辑要", composition: "1809" }, { book_id: "b_self", title: "本草述钩元" }];
  if (name === "classics.search") return { hits: [{ passage_id: "jingshu_3_12", book_id: "b_jingshu", title: "神农本草经疏", year: 1625, authors: ["缪希雍"],
    text: "…麦门冬，实足阳明胃经之正药…" }] };
  if (name === "classics.get_passage") return { text: passage };
  throw new Error(name);
});

test("tracePrimary: the quoted work's witnesses by title, the quoted words searched in them, read whole until one holds them", async () => {
  const record = { book_id: "b_self", title: "本草述钩元", full_text: SECOND };
  const w = traceCall();
  const p = await tracePrimary(record, w.call, { knownTitles: ["神农本草经疏"] });
  assert.deepEqual(w.calls, [
    { name: "classics.list_books", args: { query: "本草经疏" } },
    { name: "classics.search", args: { query: "麦门冬实足阳明胃经之正药主心腹结气伤中伤饱胃络脉", books: ["b_jingshu"], k: 5 } },
    { name: "classics.get_passage", args: { passage_id: "jingshu_3_12" } },
  ]);
  assert.deepEqual([p.passage_id, p.book_id, p.title, p.year, p.authors, p.full, p.text, p.quotes], ["jingshu_3_12", "b_jingshu", "神农本草经疏", 1625,
    ["缪希雍"], true, PRIMARY, "神农本草经疏"]);
  assert.ok(p.similarity >= 0.9, String(p.similarity));
  // at most maxCalls calls; a passage that does not hold the words is no source; nothing quoted, nothing asked
  const one = traceCall();
  assert.equal(await tracePrimary(record, one.call, { maxCalls: 1 }), null);
  assert.equal(one.calls.length, 1);
  const other = traceCall("麦门冬，味甘平。主心腹结气，久服轻身，不老不饥。生川谷及堤阪。");
  assert.equal(await tracePrimary(record, other.call), null);
  const quiet = traceCall();
  assert.equal(await tracePrimary({ text: "肺痿吐涎沫而不咳者，其人不渴。" }, quiet.call), null);
  assert.equal(quiet.calls.length, 0);
});

// ------------------------------------------------------------------ modern terms
test("anachronisms: modern terms in either script, where a classical word shares one only in its modern contexts, and the flags", () => {
  assert.deepEqual(anachronisms("取穴位注射，或水針、電針治之"), ["穴位注射", "水针", "电针"], "注射 inside 穴位注射 is that term");
  assert.deepEqual(anachronisms("穴位注射，后改静脉注射"), ["穴位注射", "注射"]);
  assert.deepEqual(anachronisms("以X光照之，CT示肺部陰影"), ["X线", "CT"]);
  assert.deepEqual(anachronisms("ACTH 與 CTX"), [], "CT inside a Latin word is no CT");
  assert.deepEqual(anachronisms("普济消毒饮主之，清热消毒"), [], "the classics' 消毒 disperses a toxin");
  assert.deepEqual(anachronisms("常规消毒后进针"), ["消毒"]);
  assert.deepEqual(anachronisms("热病毒气，温病毒盛"), []);
  assert.deepEqual(anachronisms("病毒感染"), ["病毒"]);
  assert.deepEqual(anachronisms("肌肉注射盤尼西林，顯微鏡下見細菌"), ["注射", "青霉素", "显微镜", "细菌"]);
  assert.deepEqual(anachronisms("肺炎上逆"), []);
  assert.deepEqual(anachronisms("西醫謂之肺炎"), ["西医", "肺炎"]);
  assert.deepEqual(anachronisms("西醫謂之肺炎", { year: 1892 }), [], "a text of 1892 may hold both");
  assert.deepEqual(anachronisms({ text: "西医谓之肺炎", year: 1700 }), ["西医", "肺炎"]);
  assert.deepEqual(anachronisms({ full_text: "西医谓之肺炎", text: "…", publication_year: 1892 }), []);
  assert.deepEqual(anachronisms({ text: "山药主之", flags: ["anachronism:山药<1063:layer", "homonym:山药"] }), ["山药<1063"]);
  assert.deepEqual(anachronisms("山药主之", { flags: ["anachronism:山药<1063:edition"] }), ["山药<1063"]);
  assert.deepEqual(anachronisms("肺痿吐涎沫而不咳者"), []);
  for (const m of MODERN) assert.ok(m.forms.length && m.since > 1800, m.term);
});

// ------------------------------------------------------------------ overseas works
const DOT = "\u00b7";
test("nationalityOf: overseas works the corpus dates by a Chinese dynasty, by title in either script or by an author alone", () => {
  const works = [
    [{ title: "医心方", authors: ["丹波康赖"], year: 984, dynasty: "北宋" }, "日本·平安"],
    [{ title: "醫心方" }, "日本·平安"],
    [{ title: "素问识", authors: ["丹波元简"], year: 1806, dynasty: "清" }, "日本·江户"],
    [{ title: "素問識" }, "日本·江户"],
    [{ title: "灵枢识", authors: ["丹波元简"], dynasty: "清" }, "日本·江户"],
    [{ title: "伤寒论辑义", authors: ["丹波元简"], year: 1801 }, "日本·江户"],
    [{ title: "金匮玉函要略辑义", authors: ["丹波元简"], year: 1806 }, "日本·江户"],
    [{ title: "金匮玉函要略述义", authors: ["丹波元坚"], year: 1842 }, "日本·江户"],
    [{ title: "杂病广要", authors: ["丹波元坚"], year: 1853, dynasty: "清" }, "日本·江户"],
    [{ title: "雜病廣要" }, "日本·江户"],
    [{ title: "中国医籍考", authors: ["丹波元胤"], year: 1789 }, "日本·江户"],
    [{ title: "中國醫籍考" }, "日本·江户"],
    [{ title: "药征", authors: ["吉益为则"], year: 1771 }, "日本·江户"],
    [{ title: "藥徵" }, "日本·江户"],
    [{ title: "妇人寿草", authors: ["香月牛山"], year: 1726, dynasty: "日本" }, "日本·江户"],
    [{ title: "药征续编", dynasty: "清" }, "日本"],
    [{ title: "难经古义", authors: ["滕万卿"], dynasty: "清" }, "日本"],
    [{ title: "先哲医话", authors: ["浅田宗伯"], year: 1878, dynasty: "清" }, "日本·明治"],
    [{ title: "皇汉医学", authors: ["汤本求真"], year: 1927, dynasty: "民国" }, "日本·昭和"],
    [{ title: "皇漢醫學" }, "日本·昭和"],
    [{ title: "中国医药论文集", authors: ["富士川游"], year: 1936, dynasty: "民国" }, "日本·昭和"],
    [{ title: "东医宝鉴", authors: ["许浚"], year: 1611, dynasty: "朝鲜" }, "朝鲜·李朝"],
    [{ title: "東醫寶鑑" }, "朝鲜·李朝"],
    [{ title: "医方类聚", authors: ["金礼蒙 等"], year: 1443 }, "朝鲜·李朝"],
    [{ title: "醫方類聚" }, "朝鲜·李朝"],
  ];
  for (const [work, dynasty] of works) {
    const n = nationalityOf(work);
    assert.equal(n?.dynasty, dynasty, JSON.stringify(work));
    assert.equal(n.country, dynasty.startsWith("日本") ? "JP" : "KR");
    if (dynasty.includes("·")) assert.ok(n.dynasty.includes(DOT), "the middle dot U+00B7, as in 三国·魏");
    for (const lang of LANGS) assert.ok(n.labels[lang]?.trim(), `${dynasty} in ${lang}`);
  }
  const edo = nationalityOf({ title: "杂病广要" });
  assert.deepEqual([edo.key, edo.labels.en, edo.labels.ja, edo.labels["zh-Hant"]], ["jp_edo", "Japan, Edo period", "日本・江戸時代", "日本·江戶"]);
  assert.match(edo.why, /杂病广要/);
});

test("nationalityOf by author alone, placed by the work's year within the author's life; and what is not overseas", () => {
  const by = (authors, year, title = "某书") => nationalityOf({ title, authors, year, dynasty: "清" })?.dynasty ?? null;
  assert.equal(by(["丹波元简"], 1800), "日本·江户");
  assert.equal(by(["丹波元简 撰"], null), "日本·江户");
  assert.equal(by(["元简"], null), "日本·江户");
  assert.equal(by(["丹波元珍"], 1806), "日本·江户", "a catalogue's misspelling of the family's name: the family, placed by the year");
  assert.equal(by(["多纪元坚"], 1853), "日本·江户");
  assert.equal(by([{ family: "丹波", given: "元胤" }], null), "日本·江户");
  assert.equal(by(["丹波康頼"], 984), "日本·平安");
  assert.equal(by(["吉益东洞"], null), "日本·江户");
  assert.equal(by(["吉益南涯"], 1800), "日本·江户");
  assert.equal(by(["浅田宗伯"], 1878), "日本·明治");
  assert.equal(by(["浅田宗伯"], 1855), "日本·江户");
  assert.equal(by(["浅田宗伯"], null), "日本·江户");
  assert.equal(by(["汤本求真"], null), "日本·昭和");
  assert.equal(by(["湯本求真"], 1927), "日本·昭和");
  assert.equal(by(["富士川游"], 1936), "日本·昭和");
  assert.equal(by(["富士川游"], 1904), "日本·明治");
  assert.equal(by(["富士川游"], null), "日本");
  assert.equal(by(["香月牛山"], null), "日本·江户");
  assert.equal(by(["许浚"], null), "朝鲜·李朝");
  assert.equal(by(["許浚"], 1611), "朝鲜·李朝");
  assert.equal(by(["[日] 某甲"], 1700), "日本·江户");
  assert.equal(by(["（朝鲜）某乙"], 1500), "朝鲜·李朝");
  assert.equal(nationalityOf({ title: "某书", dynasty: "日本" })?.dynasty, "日本");
  assert.equal(nationalityOf({ title: "某书", dynasty: "朝鲜", year: 1611 })?.dynasty, "朝鲜·李朝");
  // not overseas: 中寒论辩证广注 is 汪琥's (清), whatever a copy says; a Chinese work; nothing
  assert.equal(nationalityOf({ title: "中寒论辩证广注", authors: ["丹波元胤"], dynasty: "清", year: 1680 }), null);
  assert.equal(nationalityOf({ title: "中寒論辯證廣注", authors: ["汪琥"] }), null);
  assert.equal(nationalityOf({ title: "景岳全书", authors: ["张介宾"], dynasty: "明", year: 1624 }), null);
  assert.equal(nationalityOf({ title: "伤寒论", authors: ["张仲景"], dynasty: "东汉" }), null);
  assert.equal(nationalityOf(null), null);
});

// ------------------------------------------------------------------ toxic drugs
test("toxicIn: the toxic drugs a text names, in either script — 附子 but not 香附子, 朱砂莲 as itself and never as 朱砂", () => {
  assert.deepEqual(toxicIn("附子、香附子、白附子"), ["fuzi"]);
  assert.deepEqual(toxicIn("香附子 白附子"), []);
  assert.deepEqual(toxicIn("製附子"), ["fuzi"]);
  assert.deepEqual(toxicIn("朱砂蓮"), ["zhushalian"]);
  assert.deepEqual(toxicIn("朱砂根"), []);
  assert.deepEqual(toxicIn("朱砂安神丸，辰砂"), ["zhusha"]);
  assert.deepEqual(toxicIn("馬錢子"), ["maqianzi"]);
  assert.deepEqual(toxicIn("馬銭子"), ["maqianzi"], "as Japanese writes it");
  assert.deepEqual(toxicIn("關木通、廣防己"), ["guanmutong", "guangfangji"]);
  assert.deepEqual(toxicIn("信口雌黄"), []);
  assert.deepEqual(toxicIn("雄黃、雌黃"), ["xionghuang", "cihuang"]);
  assert.deepEqual(toxicIn("曼陀羅花"), ["yangjinhua"]);
  assert.deepEqual(toxicIn("曼陀罗华"), []);
  assert.deepEqual(toxicIn("川烏頭與草烏"), ["chuanwu", "caowu"], "川乌头 is 川乌, not 乌头 as well");
  assert.deepEqual(toxicIn("天雄军"), []);
  assert.deepEqual(toxicIn("黄药子、雷公藤、斑蝥、蟾酥、砒霜、轻粉、水银、巴豆、藜芦、闹羊花、青木香、马兜铃、天仙藤、寻骨风"),
    ["huangyaozi", "leigongteng", "banmao", "chansu", "pishi", "qingfen", "shuiyin", "badou", "lilu", "naoyanghua", "qingmuxiang", "madouling", "tianxianteng", "xungufeng"]);
  assert.deepEqual(toxicIn("麦门冬、甘草"), []);
});

test("safetyNote: short and factual in each manuscript language, the drug named as each writes it, and never a dose", () => {
  assert.ok(Object.isFrozen(TOXIC));
  assert.equal(new Set(TOXIC.map((t) => t.key)).size, TOXIC.length);
  const DOSE = /\d\s*(mg|g\b|ml|克|毫克|毫升|钱|錢|两|兩|グラム|그램)/iu;
  for (const t of TOXIC) {
    for (const lang of LANGS) {
      const note = safetyNote(t.key, lang);
      assert.ok(note.length > 20 && note.length < 600, `${t.key} in ${lang}`);
      assert.ok(!DOSE.test(note), `${t.key} in ${lang}: no dose`);
      assert.deepEqual(toxicIn(t.zh), [t.key], t.zh);
      assert.deepEqual(toxicIn(t.hant), [t.key], t.hant);
    }
    assert.ok(safetyNote(t.key, "zh").startsWith(`${t.zh}：`));
    assert.ok(safetyNote(t.key, "zh-Hant").startsWith(`${t.hant}：`));
    assert.ok(safetyNote(t.key, "ja").startsWith(`${t.ja}：`));
    assert.ok(safetyNote(t.key, "ko").startsWith(`${t.ko}: `));
    assert.ok(safetyNote(t.key, "en").startsWith(`${t.pinyin} (${t.zh}, `));
  }
  assert.match(safetyNote("madouling", "en"), /aristolochic acids.*IARC.*Group 1/);
  assert.match(safetyNote("fuzi", "zh"), /^附子：含乌头碱类生物碱/);
  assert.match(safetyNote("fuzi", "zh-Hant"), /烏頭鹼/);
  assert.match(safetyNote("zhusha", "de"), /^Zhusha \(朱砂, Zinnober, Quecksilbersulfid\): enthält Quecksilber/);
  assert.match(safetyNote("qingmuxiang", "en"), /muxiang \(木香\), which contains no aristolochic acids/);
  assert.equal(safetyNote("fuzi", "xx"), safetyNote("fuzi", "en"));
  assert.equal(safetyNote("no_such_drug"), "");
});

// ------------------------------------------------------------------ one way of writing a condition
test("harmonize (zh): prose in Simplified with one name for each condition, quotations Simplified in their own words with modern marks", () => {
  assert.equal(harmonize("肺萎之病，欬嗽上氣，黃癉，胸痺，心下鞕，衇浮，癎病，瘖不能言。", "zh"), "肺痿之病，咳嗽上气，黄疸，胸痹，心下硬，脉浮，痫病，喑不能言。");
  assert.equal(harmonize("面色萎黃，肌肉萎縮，草木枯萎，謦欬。", "zh"), "面色萎黄，肌肉萎缩，草木枯萎，謦欬。", "萎黄, 萎缩, 枯萎 and 謦欬 stay");
  assert.equal(harmonize("痟渴與噎鬲", "zh"), "消渴与噎膈");
  assert.equal(harmonize("《金匱要略》曰：「肺萎，欬唾涎沫，師曰：『肺痿』」[ev_000017; ev_000018]", "zh"),
    "《金匮要略》曰：“肺萎，欬唾涎沫，师曰：‘肺痿’”[ev_000017; ev_000018]", "a quotation keeps its words; an anchor passes untouched");
  assert.equal(harmonize("肺痿,咳嗽;喘:(肺萎)", "zh"), "肺痿，咳嗽；喘：（肺痿）");
  assert.equal(harmonize("乾隆年間刊本，乾薑主之，癥瘕積聚", "zh"), "乾隆年间刊本，干姜主之，癥瘕积聚");
  assert.equal(harmonize("「肺萎\n\n肺萎", "zh"), "“肺萎\n\n肺痿", "a quotation never runs on past its paragraph");
  assert.equal(harmonize("见[ev_000003]，肺萎", "zh"), "见[ev_000003]，肺痿");
  const text = "肺萎者，《外臺》云「肺萎吐涎沫」，欬而上氣。[ev_000001]";
  assert.equal(harmonize(text, "zh"), harmonize(text, "zh"), "deterministic");
  assert.equal(harmonize(harmonize(text, "zh"), "zh"), harmonize(text, "zh"), "and settled");
  assert.equal(harmonize("", "zh"), "");
  assert.equal(harmonize(null, "zh"), "");
});

test("harmonize (other languages): only the names of conditions in the prose made one, the script kept, quotations untouched", () => {
  assert.equal(harmonize("Feiwei (肺萎), 黃癉 and 胸痺; \"肺萎\" [ev_000001]", "en"), "Feiwei (肺痿), 黃疸 and 胸痺; \"肺萎\" [ev_000001]");
  assert.equal(harmonize("肺萎與胸痺，欬嗽，心下鞕。", "zh-Hant"), "肺痿與胸痺，咳嗽，心下鞕。", "痺 and 鞕 are standard in Traditional Chinese");
  assert.equal(harmonize("肺萎（はいい）と胸痺", "ja"), "肺痿（はいい）と胸痺");
  assert.equal(harmonize("面色萎黃", "fr"), "面色萎黃");
  assert.equal(harmonize("「肺萎」とある", "ja"), "「肺萎」とある");
});
