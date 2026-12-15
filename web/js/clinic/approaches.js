// @ts-check
// The historical approaches (docs/clinic.md, TaoClin 2.0; ADR 0052): treatment approaches ranked before formulas, as
// reading material for the clinician — never a prescription, never a modern dose, never above a safety rule.
//
//   01  Safety decides what may appear: routine care closed (gate.js) shows only why; tables past review stay readable,
//       not adoptable; nothing here lifts a hold or a prohibition (recommend.js trial).
//   02  Four retrieval routes over the readings — the passages' own features (keyword route), the formula–finding network
//       (assess.js patterns), historical first visits (cases.js, their presentation only: never the treatment or the
//       outcome) and the clinician's own decided records — fused by reciprocal rank, RRF(c) = Σ 1/(60 + rank), each
//       source cluster (a formula and the later copies of its passage) counted once per route.
//   03  Each reading reranked on the features its passage states, each weighted and marked where it tells the reading
//       apart: S = (M − 1.5X)/(M + X + U + D) — M the weight present, X the distinguishing features denied, U the weight
//       still unknown, D the other features denied (not deducted, but never ignored: a denial never raises a score; D = 0
//       gives the proposal's formula).  No score where the passage states too little (total weight < 5) or too little of
//       it is known (< 30 %): too sparse to rank, still listed to read.  A reading contradicted goes to the comparison.
//   04  Approaches before formulas: each approach led by its strongest independent reading, distinct approaches first
//       (MMR); a practitioner preference reorders only within a tier, the neutral order kept beside it.
//
// The approaches are interpretations for retrieval (inferred unless the source records the principle), and the weights
// illustrate a design to be validated on independent cases: a score is relevance to a text, not a chance of benefit.

import { BOOKS, FINDINGS, FORMULA, PATTERNS, PEOPLE, PRODUCT, PRODUCTS, QUESTIONS, INGREDIENTS, CASES } from "./knowledge.js";
import { fuse, mmr, similarity, MIN_S } from "./cases.js";
import { statesOf } from "./record.js";
import { open } from "./facts.js";
import { trial } from "./recommend.js";

/** @typedef {import("./record.js").Encounter} Encounter */
/** @typedef {import("./knowledge.js").State} State */
/** @typedef {import("./recommend.js").Standing} Standing */
/** @typedef {import("./medication.js").Problem} Problem */
/**
 * @typedef {{ id: string, w: number, key?: true, words: string }} Feature  a finding the passage states, its weight, whether it
 *   tells the reading apart (only its denial is deducted), and the passage's own words for it
 */
/**
 * @typedef {{ id: string, era: string, year: number, book: string, edition: string, pid: string, pids?: string[], place: string, page?: string,
 *   quote: string, formula: string, cluster: string, approach: string, principle: "inferred" | "recorded", kind: "formula" | "case",
 *   who: string, features: Feature[], notes?: string[], outcome?: string }} Reading
 *   `pids`: other passages its features are read from (the indication in one, the description in another); `notes`: versions the
 *   source itself records, verbatim; `outcome`: what the case reports after treatment — shown on request, never ranked
 */

/** The pathway's complaint, present for every knee encounter: pain of the knees or legs. */
export const COMPLAINT = "complaint";
export const COMPLAINT_ZH = "膝或腿痛（本路径主诉）";
/** The weights of the rerank (illustrative: to be validated on independent cases). */
export const RERANK = { penalty: 1.5, minTotal: 5, minKnown: 0.3 };

/** The approaches, as the readings are grouped: interpretations for retrieval, never a source's words. */
export const APPROACHES = {
  fuzheng: "扶正祛邪：补肝肾、益气血，兼祛风寒湿",
  sanhan: "温经散寒、益气和营",
  chushi: "除湿通痹",
  qufeng: "祛风通痹",
  qingre: "清热通痹",
  ziyin: "滋补肝肾之阴",
};

/**
 * The readings: passages the corpus holds, each with the features it states in its own words (tests/clinic: every quote
 * and every feature's words occur in the passage cited).  Chronological; the order implies nothing about efficacy.
 * @type {Reading[]}
 */
export const READINGS = [
  { id: "jinkui_wutou", era: "东汉", year: 210, book: "jinkui_yaolue", edition: "四部丛刊影印明刊本", pid: "jinkui_yaolue.001.00142", place: "中风历节病", page: "001-20a",
    quote: "痛歷節不可屈伸疼痛烏頭湯主之", formula: "wutou_tang", cluster: "wutou_jinkui", approach: "sanhan", principle: "inferred", kind: "formula", who: "",
    features: [{ id: COMPLAINT, w: 2, words: "疼痛" }] },
  { id: "jinkui_baihu", era: "东汉", year: 210, book: "jinkui_yaolue", edition: "四部丛刊影印明刊本", pid: "jinkui_yaolue.001.00124", place: "疟病", page: "001-15b",
    quote: "身無寒但熱骨節疼煩時嘔白虎加桂枝湯主之", formula: "baihu_guizhi", cluster: "baihu_jinkui", approach: "qingre", principle: "inferred", kind: "formula", who: "",
    features: [{ id: COMPLAINT, w: 2, words: "骨節疼煩" }, { id: "fever", w: 3, key: true, words: "但熱" }, { id: "phlegm_signs", w: 1, words: "時嘔" }] },
  { id: "qianjin_duhuo", era: "唐", year: 652, book: "qianjin_yaofang", edition: "文渊阁四库全书本", pid: "qianjin_yaofang.027.02084", place: "卷二十七", page: "027-6a",
    quote: "喜流入脚膝為偏枯冷痺緩弱疼重或腰痛攣脚重痺", formula: "duhuo_jisheng", cluster: "duhuo_qianjin", approach: "fuzheng", principle: "inferred", kind: "formula", who: "",
    features: [{ id: COMPLAINT, w: 2, words: "流入脚膝" }, { id: "heaviness", w: 2, words: "脚重痺" }, { id: "knee_weakness", w: 3, key: true, words: "緩弱" },
      { id: "back_weak", w: 3, key: true, words: "腰痛" }],
    notes: ["寄生（古今録驗用續斷）", "肘後有附子一枚大者無寄生人參甘草當歸"] },
  { id: "jisheng_juanbi", era: "宋", year: 1253, book: "jisheng_fang", edition: "文渊阁四库全书本", pid: "jisheng_fang.002.00059", place: "卷三 痹", page: "002-7b",
    quote: "手足冷痺腰腿沉重筋脉無力", formula: "juanbi_tang", cluster: "juanbi_yan", approach: "sanhan", principle: "inferred", kind: "formula", who: "yan_yonghe",
    features: [{ id: COMPLAINT, w: 2, words: "身體煩疼" }, { id: "heaviness", w: 2, words: "腰腿沉重" }, { id: "worse_cold", w: 3, key: true, words: "手足冷痺" },
      { id: "knee_weakness", w: 2, words: "筋脉無力" }, { id: "walk_difficulty", w: 1, words: "舉動艱難" }] },
  { id: "lizhai_dafangfeng", era: "明", year: 1528, book: "jc_i001", edition: "笈成整理本", pid: "jc_i001.00465", place: "卷三",
    quote: "此鶴膝風也。與大防風湯", formula: "dafangfeng_tang", cluster: "dafangfeng_lizhai", approach: "fuzheng", principle: "inferred", kind: "case", who: "xue_ji",
    features: [{ id: COMPLAINT, w: 2, words: "患腿痛" }, { id: "swelling", w: 2, words: "膝微腫" }, { id: "pulse_tight", w: 3, key: true, words: "按之弦緊" }],
    outcome: "二劑已退二三" },
  { id: "gujin_liuwei", era: "明", year: 1540, book: "cm_gujin_yian_an", edition: "CMETA 精校本", pid: "cm_gujin_yian_an.01436", place: "卷七 鹤膝风", page: "526",
    quote: "作足三陰血虚火燥治之", formula: "liuwei_dihuang", cluster: "liuwei_xueji", approach: "ziyin", principle: "recorded", kind: "case", who: "xue_ji",
    features: [{ id: COMPLAINT, w: 2, words: "二膝腫痛" }, { id: "deficiency_heat", w: 3, key: true, words: "發熱口乾" }, { id: "fatigue_poor_appetite", w: 2, words: "肢體倦怠" },
      { id: "swelling", w: 2, words: "腫痛" }, { id: "bilateral", w: 1, words: "二膝" }, { id: "chronic", w: 1, words: "半載後" }],
    outcome: "兩月餘。形體漸徤。飲食漸進。膝腫漸消。半載而痊。" },
  { id: "mingyi_juanbi", era: "明", year: 1556, book: "jc_o038", edition: "笈成整理本", pid: "jc_o038.02104", pids: ["jc_o038.02103"], place: "卷七 痹证",
    quote: "蠲痹湯治寒痹", formula: "juanbi_tang", cluster: "juanbi_yan", approach: "sanhan", principle: "inferred", kind: "formula", who: "",
    features: [{ id: COMPLAINT, w: 2, words: "身體煩疼" }, { id: "heaviness", w: 2, words: "或重或痛" }, { id: "worse_cold", w: 3, key: true, words: "寒痹" },
      { id: "knee_weakness", w: 2, words: "腰腿沉重無力" }, { id: "walk_difficulty", w: 1, words: "舉體艱難" }] },
  { id: "mingyi_yiyiren", era: "明", year: 1556, book: "jc_o038", edition: "笈成整理本", pid: "jc_o038.02103", place: "卷七 痹证",
    quote: "寒濕痹痛，薏苡仁湯", formula: "yiyiren_tang", cluster: "yiyiren_mingyi", approach: "chushi", principle: "inferred", kind: "formula", who: "",
    features: [{ id: COMPLAINT, w: 2, words: "痹痛" }, { id: "worse_cold", w: 2, words: "寒濕" }, { id: "worse_damp", w: 3, key: true, words: "寒濕" }] },
  { id: "mingyi_fuling", era: "明", year: 1556, book: "jc_o038", edition: "笈成整理本", pid: "jc_o038.02095", place: "卷七 痹证",
    quote: "濕勝，脈沉緩，留住不去，四肢麻木拘急，浮腫，茯苓川芎湯", formula: "fuling_chuanxiong", cluster: "fuling_mingyi", approach: "chushi", principle: "inferred", kind: "formula", who: "",
    features: [{ id: "heaviness", w: 2, words: "四肢麻木" }, { id: "swelling", w: 3, key: true, words: "浮腫" }] },
  { id: "mingyi_sanbi", era: "明", year: 1556, book: "jc_o038", edition: "笈成整理本", pid: "jc_o038.02088", pids: ["jc_o038.02084"], place: "卷七 痹证",
    quote: "三痹湯治風、寒、濕痹", formula: "sanbi_tang", cluster: "sanbi_chen", approach: "fuzheng", principle: "inferred", kind: "formula", who: "",
    features: [{ id: "knee_weakness", w: 3, key: true, words: "手足緩弱" }, { id: "heaviness", w: 2, words: "頑痹不仁" }] },
  { id: "mingyi_fangfeng", era: "明", year: 1556, book: "jc_o038", edition: "笈成整理本", pid: "jc_o038.02085", pids: ["jc_o038.02084"], place: "卷七 痹证",
    quote: "防風湯治風痹、血痹", formula: "fangfeng_tang", cluster: "fangfeng_mingyi", approach: "qufeng", principle: "inferred", kind: "formula", who: "",
    features: [{ id: "migratory", w: 3, key: true, words: "風痹" }, { id: "heaviness", w: 2, words: "身體不仁" }] },
];
export const READING = Object.fromEntries(READINGS.map((r) => [r.id, r]));

/**
 * Sources the proposal names that the corpus here does not hold: material to verify, never ranked, never given a
 * composition, an indication or a warning of another version (医学心悟's 蠲痹汤 is not 严用和's).
 * @type {{ id: string, name: string, era: string, year: number, book: string, cluster: string, note: string }[]}
 */
export const TO_VERIFY = [
  { id: "furen_sanbi", name: "三痹汤", era: "宋", year: 1237, book: "furen_daquan", cluster: "sanbi_chen", note: "三痹汤的出处（卷三，妇人风痹）；本地语料所收此书不全，未见该方原文，待核" },
  { id: "xinwu_juanbi", name: "蠲痹汤", era: "清", year: 1732, book: "jc_o071", cluster: "juanbi_cheng", note: "同名异方：来源与组成不同于严用和蠲痹汤；本地语料未见该方原文，组成待核，不得移用于宋明版本" },
];

/** How two readings' formulas relate: a later copy of one passage, the same name for another formula, or a modification. */
export const RELATIONS = [
  { a: "jisheng_juanbi", b: "mingyi_juanbi", kind: "copy", zh: "同源转引：主治文字相同，药味相同，剂量单位不同（各以原文为准）" },
  { a: "jisheng_juanbi", b: "xinwu_juanbi", kind: "same_name", zh: "同名异方：出处与组成不同，不可互相移用主治与禁忌" },
  { a: "qianjin_duhuo", b: "mingyi_sanbi", kind: "modified", zh: "组成相近：药味增减见下（据各自原文所载）" },
];

/** Which historical case options are one of the readings' formulas (cases.js: their presentation matched, never the options). */
const OPTION_FORMULA = /** @type {Record<string, string>} */ ({ dafangfeng: "dafangfeng_tang", liuwei: "liuwei_dihuang" });
const FINDING = Object.fromEntries(FINDINGS.map((f) => [f.id, f]));
/** The asks that are not one of the pathway's questions (knowledge.js QUESTIONS). */
export const ASKS = {
  q_weak_new: "腿无力是新出现的、在加重，或两腿都无力吗？",
  q_goal: "最想先改善哪一件事：走路、下楼，还是睡觉？",
};
/** Findings whose answer can also change urgency: asked before those that only tell readings apart (a leg weakness may be a neurological deficit). */
export const URGENCY_LINKED = /** @type {Record<string, string>} */ ({ knee_weakness: "bilateral_leg_deficit" });
const BURDEN = /** @type {Record<string, number>} */ (Object.fromEntries(QUESTIONS.flatMap((q) => q.findings.map((id) => [id, q.burden]))));
const QUESTION = /** @type {Record<string, string>} */ (Object.fromEntries(QUESTIONS.flatMap((q) => q.findings.map((id) => [id, q.id]))));

/** A reading's state of a finding: the complaint present on the pathway, else as recorded. @param {Record<string, State>} st @param {string} id */
const stateOf = (st, id) => (id === COMPLAINT ? "present" : st[id] || "unknown");

/**
 * The rerank of a reading on the features its passage states.
 * @param {Reading} r @param {Record<string, State>} st
 */
export function rerank(r, st) {
  let M = 0, X = 0, U = 0, D = 0;
  /** @type {Feature[]} */
  const support = [], against = [], denied = [], unknown = [];
  for (const f of r.features) {
    const s = stateOf(st, f.id);
    if (s === "present") { M += f.w; support.push(f); }
    else if (s === "absent") { if (f.key) { X += f.w; against.push(f); } else { D += f.w; denied.push(f); } }
    else { U += f.w; unknown.push(f); }
  }
  const total = M + X + U + D;
  const S = total ? (M - RERANK.penalty * X) / total : null;
  const known = total ? (M + X + D) / total : 0;
  // too sparse to rank: the passage states too little; too little of it present or denied where it tells readings apart
  // (other denials never lift a reading into the ranking); or nothing beyond the complaint matches
  const telling = total ? (M + X) / total : 0;
  const beyond = support.some((f) => f.id !== COMPLAINT);
  const sparse = S === null || total < RERANK.minTotal || telling < RERANK.minKnown || (!beyond && !against.length);
  return { S: S === null ? null : Math.round(S * 1000) / 1000, M, X, U, D, total, known: Math.round(known * 1000) / 1000, sparse, support, against, denied, unknown };
}

/** The four retrieval routes, each a ranking of clusters (best first).
 * @param {Encounter} rec @param {Record<string, State>} st @param {Encounter[]} records @param {number} now */
export function routes(rec, st, records, now) {
  // 1 · the passages' own features: a matched feature weighs more where fewer passages state it
  /** @type {Record<string, number>} */
  const df = {};
  for (const r of READINGS) for (const f of r.features) df[f.id] = (df[f.id] || 0) + 1;
  const N = READINGS.length;
  const kw = (/** @type {Reading} */ r) => r.features.filter((f) => f.id !== COMPLAINT && st[f.id] === "present").reduce((a, f) => a + f.w * Math.log(1 + N / df[f.id]), 0);
  const passages = byCluster(READINGS.map((r) => [r, kw(r)]));

  // 2 · the formula–finding network: the patterns the observations support, then the formula's own fit
  const tcm = patternsOf(st);
  const net = (/** @type {Reading} */ r) => {
    const f = FORMULA[r.formula];
    if (!f || tcm.unresolved) return 0;
    const best = Math.max(0, ...f.patterns.map((p) => tcm.status[p] === "supported" ? 2 : tcm.status[p] === "possible" ? 1 : 0));
    return best ? best * 10 + f.fit.filter((id) => st[id] === "present").length : 0;
  };
  const network = byCluster(READINGS.map((r) => [r, net(r)]));

  // 3 · historical first visits: their presentation alone (the cases' treatments and outcomes are not inputs)
  const caseS = (/** @type {Reading} */ r) => {
    const own = r.kind === "case" ? matchOf(st, Object.fromEntries(r.features.filter((f) => f.id !== COMPLAINT).map((f) => [f.id, "present"])), "knee") : 0;
    const via = CASES.filter((c) => c.options.some((o) => OPTION_FORMULA[o] === r.formula)).map((c) => matchOf(st, c.features, c.site));
    return Math.max(own, 0, ...via);
  };
  const cases = byCluster(READINGS.map((r) => [r, caseS(r)]));

  // 4 · the clinician's own decided records, as known at `now`: those that proposed one of the readings' formulas
  const later = (/** @type {Encounter} */ r) => r.patient === rec.patient && r.episode === rec.episode && r.visit >= rec.visit;
  const mine = records.filter((r) => r.id !== rec.id && r.synthetic === rec.synthetic && r.decision && r.decision.at <= now && r.plan.snapshot && !later(r));
  const own = (/** @type {Reading} */ r) => Math.max(0, ...mine.filter((x) => (x.decision?.basis?.meds || []).some((m) => m.product === r.formula && m.status !== "stopped"))
    .map((x) => {
      /** @type {Record<string, string>} */
      const theirs = {};
      for (const [id, s] of Object.entries(statesOf(/** @type {import("./record.js").Snapshot} */ (x.plan.snapshot)))) if (s === "present" || s === "absent") theirs[id] = s;
      return matchOf(st, theirs, "knee");
    }));
  const records_ = byCluster(READINGS.map((r) => [r, own(r)]));
  return { passages, network, cases, records: records_ };
}

/** A case's match, 0 when not called similar (cases.js: below its floor, or a decisive contradiction). @param {Record<string, State>} st @param {Record<string, string>} features @param {"knee" | "leg"} site */
function matchOf(st, features, site) {
  const m = similarity(st, features, site);
  return m && !m.decisive.length && m.S >= MIN_S ? m.S : 0;
}

/** Clusters ranked by their best reading's score (each cluster once; none that scores nothing). @param {[Reading, number][]} scored */
function byCluster(scored) {
  /** @type {Map<string, number>} */
  const best = new Map();
  for (const [r, v] of scored) if (v > 0 && v > (best.get(r.cluster) || 0)) best.set(r.cluster, v);
  return [...best.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c);
}

/** The traditional patterns' standing (assess.js, by its rule), without importing the whole of it twice. @param {Record<string, State>} st */
function patternsOf(st) {
  /** @type {Record<string, string>} */
  const status = {};
  let supported = 0;
  for (const p of PATTERNS) {
    const sup = p.support.filter((id) => st[id] === "present").length, ag = p.against.filter((id) => st[id] === "present").length;
    status[p.id] = ag > sup ? "against" : sup >= 2 && !ag ? "supported" : sup ? "possible" : "none";
    if (status[p.id] === "supported") supported++;
  }
  const clash = status.cold === "supported" && status.heat === "supported";
  return { status, unresolved: clash || !supported };
}

/**
 * The readings for an encounter, ranked and grouped (01–04 above), with the comparison and the next questions.
 * @param {Encounter} rec @param {{ gate: { routine: boolean, why: string }, urgent: { met: unknown[] }, states: Record<string, State>,
 *   questions?: { id: string, urgent?: boolean }[], knowledge?: { expired?: boolean, lapsed?: { by: string }[] } }} s the encounter's support (engine.js)
 * @param {{ records?: Encounter[], now: number, prefer?: string[], preferOn?: boolean }} o
 */
export function approaches(rec, s, o) {
  // 01 · safety first: routine care closed — only why
  if (s.urgent.met.length || !s.gate.routine) return { closed: s.urgent.met.length ? "urgent" : s.gate.why || "closed", ...empty() };
  const st = s.states;
  const lapsedBy = s.knowledge?.expired ? s.knowledge.lapsed?.[0]?.by || "lapsed" : "";
  const view = rank(rec, st, o.records || [], o.now, o);
  const questions = nextAsks(rec, st, view, o);
  const shown = [...view.ranked, ...view.sparse, ...view.compare.filter((c) => c.kind === "contradiction").map((c) => ({ id: c.a, formula: READING[c.a].formula }))];
  return { closed: "", lapsed: Boolean(lapsedBy), ...view, questions,
    // the standing today of each reading shown: a relevance score never lifts a hold or a prohibition
    standing: Object.fromEntries(shown.map((x) => [x.id, trial(rec, st, x.formula, lapsedBy)])) };
}

/** Nothing to show (routine care closed). */
function empty() {
  return { lapsed: false, ranked: /** @type {View[]} */ ([]), groups: /** @type {Group[]} */ ([]), neutral: /** @type {string[]} */ ([]), sparse: /** @type {View[]} */ ([]),
    compare: /** @type {Compare[]} */ ([]), routes: { passages: 0, network: 0, cases: 0, records: 0 }, tooSparse: false, questions: /** @type {Ask[]} */ ([]),
    standing: /** @type {Record<string, ReturnType<typeof trial>>} */ ({}), weakness: false };
}

/**
 * @typedef {ReturnType<typeof rerank> & { id: string, formula: string, cluster: string, approach: string, rrf: number, via: string[], preferred: boolean,
 *   tier: "strong" | "partial" }} View
 * @typedef {{ approach: string, lead: View, more: View[] }} Group
 * @typedef {{ kind: "contradiction" | "contrast", a: string, b: string, findings: string[], ask: string }} Compare
 * @typedef {{ id: string, findings: string[], kind: "weakness" | "medication" | "distinguish" | "goal", value: number, why: string, urgency?: true }} Ask
 *   `id`: a question of the pathway (knowledge.js QUESTIONS), one of ASKS, or else the finding asked itself; `urgency`: its answer may also change urgency
 */

/**
 * Steps 02–04 over the facts as they are (or as a question supposes them).
 * @param {Encounter} rec @param {Record<string, State>} st @param {Encounter[]} records @param {number} now @param {{ prefer?: string[], preferOn?: boolean }} o
 */
function rank(rec, st, records, now, o) {
  const r = routes(rec, st, records, now);
  const rrf = fuse([r.passages, r.network, r.cases, r.records]);
  const via = (/** @type {string} */ c) => /** @type {string[]} */ (Object.entries(r).filter(([, list]) => list.includes(c)).map(([k]) => k));
  const prefer = o.preferOn ? new Set(o.prefer || []) : new Set();
  /** @type {View[]} */
  const all = READINGS.filter((x) => rrf.has(x.cluster)).map((x) => {
    const rr = rerank(x, st);
    return { ...rr, id: x.id, formula: x.formula, cluster: x.cluster, approach: x.approach, rrf: Math.round((rrf.get(x.cluster) || 0) * 1e5) / 1e5, via: via(x.cluster),
      preferred: Boolean(x.who && prefer.has(x.who)), tier: /** @type {"strong" | "partial"} */ ((rr.S ?? 0) >= 0.5 ? "strong" : "partial") };
  });
  // each cluster once: its strongest reading (the earliest on a tie — the origin before its copies)
  /** @type {Map<string, View>} */
  const lead = new Map();
  for (const v of all) {
    const cur = lead.get(v.cluster);
    if (!cur || (v.S ?? -9) > (cur.S ?? -9) || ((v.S ?? -9) === (cur.S ?? -9) && READING[v.id].year < READING[cur.id].year)) lead.set(v.cluster, v);
  }
  const reps = [...lead.values()];
  const beyond = (/** @type {View} */ v) => v.support.some((f) => f.id !== COMPLAINT);
  // a distinguishing feature denied: to the comparison, if anything else of it matches (else it is simply not this patient's)
  const contradicted = reps.filter((v) => v.against.length && beyond(v));
  const ranked = reps.filter((v) => !v.against.length && !v.sparse && (v.S ?? 0) > 0);
  const sparse = reps.filter((v) => !v.against.length && v.sparse);
  // the score, then the weight it rests on (a fuller match before a thin one), then the routes' agreement
  const neutralOrder = (/** @type {View} */ a, /** @type {View} */ b) => (b.S ?? 0) - (a.S ?? 0) || b.M - a.M || b.rrf - a.rrf || a.id.localeCompare(b.id);
  // a preference reorders only within a tier
  const tierOf = (/** @type {View} */ v) => (v.tier === "strong" ? 0 : 1);
  const order = (/** @type {View} */ a, /** @type {View} */ b) => tierOf(a) - tierOf(b) || Number(b.preferred) - Number(a.preferred) || neutralOrder(a, b);
  ranked.sort(order);
  // approaches before formulas: each led by its strongest reading, distinct approaches first
  /** @type {Map<string, View[]>} */
  const byApproach = new Map();
  for (const v of ranked) byApproach.set(v.approach, [...(byApproach.get(v.approach) || []), v]);
  const leads = [...byApproach.values()].map((list) => list[0]);
  const like = (/** @type {View} */ a, /** @type {View} */ b) => ((a.approach === b.approach ? 1 : 0) + (READING[a.id].book === READING[b.id].book ? 1 : 0)) / 2;
  const top = Math.max(...ranked.map((v) => v.S ?? 0), 1e-9);
  const diverse = mmr(leads, (v) => (v.S ?? 0) / top, like, leads.length);
  /** @type {Group[]} */
  const groups = diverse.map((l) => ({ approach: l.approach, lead: l, more: (byApproach.get(l.approach) || []).slice(1) }));

  // the comparison: a reading a denial contradicts (with what was denied), and the two leading approaches told apart
  /** @type {Compare[]} */
  const compare = contradicted.map((v) => ({ kind: /** @type {const} */ ("contradiction"), a: v.id, b: "", findings: v.against.map((f) => f.id), ask: "" }));
  if (groups.length >= 2) {
    // the contrast: the strongest other approach a question can still decide — one with a distinguishing feature open
    const a = groups[0].lead;
    const openKeys = (/** @type {View} */ v) => READING[v.id].features.filter((f) => f.key && open(st, f.id)).map((f) => f.id);
    const b = groups.slice(1).map((g) => g.lead).find((v) => openKeys(v).length) || groups[1].lead;
    const tells = [...new Set([...openKeys(b), ...openKeys(a), ...telling(READING[a.id], READING[b.id], st)])];
    compare.push({ kind: "contrast", a: a.id, b: b.id, findings: tells, ask: tells[0] || "" });
  }
  const neutral = [...ranked].sort(neutralOrder).map((v) => v.id);
  return { ranked, groups, neutral, sparse, compare, routes: { passages: r.passages.length, network: r.network.length, cases: r.cases.length, records: r.records.length },
    tooSparse: !ranked.length && sparse.length > 0, weakness: st.knee_weakness === "present" };
}

/** The open findings that tell two readings apart, the heavier difference first. @param {Reading} a @param {Reading} b @param {Record<string, State>} st */
function telling(a, b, st) {
  const w = (/** @type {Reading} */ r, /** @type {string} */ id) => r.features.find((f) => f.id === id)?.w || 0;
  const ids = [...new Set([...a.features, ...b.features].map((f) => f.id))].filter((id) => id !== COMPLAINT && open(st, id));
  return ids.map((id) => [id, Math.abs(w(a, id) - w(b, id))]).filter(([, d]) => Number(d) > 0)
    .sort((x, y) => Number(y[1]) - Number(x[1]) || String(x[0]).localeCompare(String(y[0]))).map(([id]) => String(id));
}

/**
 * The next questions: one or two at a time, the urgent first (the engine's own), then a weakness to be told from a
 * neurological deficit, then the medicines, then those whose answer — simulated present and absent, both weighed equally
 * without a reliable prior — changes which approach leads or the scores, less their burden; last, what the patient
 * most wants to improve.  None whose answer either way changes nothing.
 * @param {Encounter} rec @param {Record<string, State>} st @param {ReturnType<typeof rank>} view
 * @param {{ records?: Encounter[], now: number, prefer?: string[], preferOn?: boolean, questions?: { id: string, urgent?: boolean }[] }} o
 * @returns {Ask[]}
 */
function nextAsks(rec, st, view, o) {
  /** @type {Ask[]} */
  const out = [];
  // a leg weakness, present: first whether it is new or progressive — asked again when the screen's answer predates it
  const weak = rec.findings.knee_weakness, deficit = rec.findings.bilateral_leg_deficit;
  if (view.weakness && weak && (!deficit || deficit.state === "unknown" || deficit.known < weak.known)) {
    out.push({ id: "q_weak_new", findings: ["bilateral_leg_deficit"], kind: "weakness", value: 1, why: "先排除新发或进行性加重的双下肢无力" });
  }
  // the medicines, not yet reconciled: no combination can be judged safe without them
  if (st.meds_reconciled !== "present") out.push({ id: "q_meds", findings: ["meds_reconciled"], kind: "medication", value: 0.9, why: "用药未核对：组合是否安全无从判断" });
  // what tells the readings apart
  const base = signature(view);
  const ids = [...new Set(READINGS.flatMap((r) => r.features.map((f) => f.id)))]
    .filter((id) => id !== COMPLAINT && open(st, id) && FINDING[id] && FINDING[id].section !== "redflag");
  /** @type {Ask[]} */
  const distinguish = [];
  for (const id of ids) {
    const as = (/** @type {State} */ v) => signature(rank(rec, { ...st, [id]: v }, o.records || [], o.now, o));
    const yes = as("present"), no = as("absent");
    const value = 0.5 * change(base, yes) + 0.5 * change(base, no) - (BURDEN[id] ?? 0.05);
    if (value <= 0) continue; // neither answer changes the next step: not asked
    /** @type {Ask} */
    const ask = { id: QUESTION[id] || id, findings: [id], kind: "distinguish", value: Math.round(value * 1000) / 1000, why: "可改变历代思路的先后" };
    if (URGENCY_LINKED[id]) Object.assign(ask, { urgency: true, why: "可改变历代思路的先后；新发或加重的无力另须排除神经急症" });
    distinguish.push(ask);
  }
  // those whose answer may change urgency first, then by value
  distinguish.sort((a, b) => Number(Boolean(b.urgency)) - Number(Boolean(a.urgency)) || b.value - a.value || a.id.localeCompare(b.id));
  out.push(...distinguish);
  if (!rec.goals.length) out.push({ id: "q_goal", findings: [], kind: "goal", value: 0, why: "记入复诊目标：下次同样一问，变化才看得出" });
  return out.slice(0, 2);
}

/** What a ranking leads with and how it scores. @param {ReturnType<typeof rank>} v */
const signature = (v) => ({ lead: v.groups[0]?.approach || "", order: v.groups.map((g) => g.approach).join(","),
  leads: /** @type {Record<string, string>} */ (Object.fromEntries(v.groups.map((g) => [g.approach, g.lead.id]))),
  S: /** @type {Record<string, number>} */ (Object.fromEntries(v.ranked.map((x) => [x.cluster, x.S ?? 0]))), ranked: v.ranked.length });
/**
 * How much a ranking changed: the approach that leads (1), the order of the approaches (0.5), each approach led by
 * another reading or no longer ranked (0.25), the scores (their mean shift), each reading ranked or no longer (0.25).
 * @param {ReturnType<typeof signature>} a @param {ReturnType<typeof signature>} b
 */
function change(a, b) {
  const clusters = new Set([...Object.keys(a.S), ...Object.keys(b.S)]);
  let shift = 0;
  for (const c of clusters) shift += Math.abs((a.S[c] ?? 0) - (b.S[c] ?? 0));
  const groups = new Set([...Object.keys(a.leads), ...Object.keys(b.leads)]);
  const led = [...groups].filter((g) => a.leads[g] !== b.leads[g]).length;
  return (a.lead !== b.lead ? 1 : 0) + (a.order !== b.order ? 0.5 : 0) + 0.25 * led + (clusters.size ? shift / clusters.size : 0) + 0.25 * Math.abs(a.ranked - b.ranked);
}

// ------------------------------------------------------------------ the clinician's own choice, checked

const TRAD = /** @type {Record<string, string>} */ ({ 湯: "汤", 獨: "独", 風: "风", 烏: "乌", 頭: "头", 痺: "痹", 黃: "黄", 歸: "归", 藥: "药", 參: "参", 術: "术", 薑: "姜",
  棗: "枣", 澤: "泽", 蘇: "苏", 實: "实", 補: "补", 劑: "剂", 圓: "圆", 膠: "胶", 續: "续", 斷: "断", 陰: "阴", 陽: "阳", 氣: "气", 濕: "湿", 熱: "热", 經: "经",
  絡: "络", 腎: "肾", 龍: "龙", 鳥: "鸟", 蘆: "芦", 陳: "陈", 異: "异", 擬: "拟", 頁: "页", 葉: "叶", 萬: "万", 癥: "症", 癱: "瘫", 為: "为", 與: "与" });
/** A name as compared: simplified, lower case, without spaces, punctuation or the trailing 汤/丸/散 (tang/wan/san). @param {string} s */
const norm = (s) => [...String(s || "")].map((c) => TRAD[c] || c).join("").toLowerCase().replace(/[\s·・，,。（）()'-]/g, "").replace(/(汤|丸|散|饮|方|tang|wan|san|yin)$/, "");

/**
 * The versions a name may mean: the readings of that formula (each its source, edition and passage), and the sources
 * to verify that bear the name — the clinician picks one before anything is checked.
 * @param {string} name
 */
export function versionsOf(name) {
  const n = norm(name);
  if (!n) return { readings: /** @type {string[]} */ ([]), verify: /** @type {string[]} */ ([]), products: /** @type {string[]} */ ([]) };
  const named = (/** @type {string} */ product) => {
    const p = PRODUCT[product];
    return Boolean(p) && [p.zh, p.formula || "", product.replace(/_/g, "")].some((x) => Boolean(x) && norm(x) === n);
  };
  const readings = READINGS.filter((r) => named(r.formula)).map((r) => r.id);
  const verify = TO_VERIFY.filter((v) => norm(v.name) === n).map((v) => v.id);
  // a product of the tables with no reading to compare (小活络丸): still checked for today
  const products = PRODUCTS.filter((p) => named(p.id) && !READINGS.some((r) => r.formula === p.id)).map((p) => p.id);
  return { readings, verify, products };
}

/**
 * "Check my proposed formula": the version first, then what supports it here, what argues against it (a distinguishing
 * feature denied, a finding its pattern is set aside by), what is critically missing (its distinguishing features not
 * yet asked), the other approaches with their scores, and the review's word on the product today (duplicates,
 * interactions, population risks: recommend.js trial).
 * @param {Encounter} rec @param {Parameters<typeof approaches>[1]} s @param {string} reading the version chosen (a reading's id)
 * @param {{ records?: Encounter[], now: number }} o
 */
export function checkFormula(rec, s, reading, o) {
  const r = READING[reading];
  if (!r) return null;
  const st = s.states;
  const rr = rerank(r, st);
  const f = FORMULA[r.formula];
  const against = [...rr.against.map((x) => x.id), ...(f ? f.patterns.flatMap((p) => PATTERNS.find((x) => x.id === p)?.against || []) : []).filter((id) => st[id] === "present")];
  const missing = rr.unknown.filter((x) => x.key).map((x) => x.id);
  const closed = Boolean(s.urgent.met.length) || !s.gate.routine;
  const lapsedBy = s.knowledge?.expired ? s.knowledge.lapsed?.[0]?.by || "lapsed" : "";
  const view = closed ? null : rank(rec, st, o.records || [], o.now, {});
  const others = view ? view.groups.filter((g) => g.approach !== r.approach).map((g) => ({ id: g.lead.id, approach: g.approach, S: g.lead.S })) : [];
  return { id: r.id, formula: r.formula, cluster: r.cluster, approach: r.approach, ...rr, against: [...new Set(against)], missing, others,
    closed: closed ? (s.urgent.met.length ? "urgent" : s.gate.why || "closed") : "", review: trial(rec, st, r.formula, lapsedBy),
    versions: versionsOf(PRODUCT[r.formula]?.zh || ""), relations: relationsOf(r.id) };
}

/** The relations a reading has (a copy, a same-name formula, a modification), each with the medicinals that differ. @param {string} id */
export function relationsOf(id) {
  return RELATIONS.filter((x) => x.a === id || x.b === id).map((x) => {
    const other = x.a === id ? x.b : x.a;
    const a = READING[id], b = READING[other];
    const items = (/** @type {Reading | undefined} */ r) => new Set(r ? PRODUCT[r.formula]?.items || [] : []);
    const ia = items(a), ib = items(b);
    const only = (/** @type {Set<string>} */ p, /** @type {Set<string>} */ q) => [...p].filter((i) => !q.has(i)).map((i) => INGREDIENTS[i]?.zh || i);
    return { other, kind: x.kind, zh: x.zh, verify: !b, onlyHere: b ? only(ia, ib) : [], onlyThere: b ? only(ib, ia) : [] };
  });
}

/** Every reading and every source to verify, by year: a reading list, not a ranking. */
export function chronology() {
  return [...READINGS.map((r) => ({ id: r.id, era: r.era, year: r.year, book: r.book, formula: PRODUCT[r.formula]?.zh || r.formula, verify: false })),
    ...TO_VERIFY.map((v) => ({ id: v.id, era: v.era, year: v.year, book: v.book, formula: v.name, verify: true }))].sort((a, b) => a.year - b.year || a.id.localeCompare(b.id));
}

/** Who a reading's source is by, as the tables name them. @param {Reading} r */
export function sourceOf(r) {
  const b = BOOKS[r.book];
  return { book: b?.zh || r.book, latin: b?.latin || "", year: r.year, who: r.who ? PEOPLE[r.who]?.zh || "" : b?.compiler ? PEOPLE[b.compiler]?.zh || "" : "" };
}
