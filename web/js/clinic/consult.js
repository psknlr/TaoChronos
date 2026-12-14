// @ts-check
// The assistant in a consultation, in any specialty (docs/clinic.md, the consultation agent): an agent whose every step
// the physician sees and decides on.  Each turn it is given the case as the page holds it — de-identified: no pseudonym,
// no date, none of the clinician's own impression, which stays theirs — and it answers with one action: ask (the next
// questions, the facts it read in the clinician's words), search (the classical corpus, which the page searches in this
// browser and gives back), assess (the diagnoses to compare, what speaks for and against each, and, apart, the
// traditional pattern) or plan (a draft for the physician to adopt, change and sign).  What is kept of an answer: the
// red flags by their ids only; citations only to the passages it was given; no dose, amount or conversion of a
// classical amount anywhere (doses, agent.js); its medicines named to the tables where they can be, so the medicines'
// review checks them once adopted.  It decides nothing: a fact is the clinician's once confirmed, a plan item once
// adopted, the decision once signed.  This module sends nothing: ../clinic-model.js does.

import { DERIVED, FINDING, FINDINGS, INGREDIENTS, PRODUCT, PRODUCTS } from "./knowledge.js";
import { FLAG_IDS, RED_FLAGS, UNIVERSAL } from "./universal.js";
import { NEWS2_RULES } from "./triage.js";
import { SPECIALTIES } from "./specialties.js";
import { packFor, specialtyRule } from "./specialty.js";
import { SCORES, scoreOf, whoOf } from "./scores.js";
import { doses, jsonIn, namesOf, regimen } from "./agent.js";
import { LANGUAGE } from "../i18n.js";

/** @typedef {import("./record.js").Encounter} Encounter */
/** @typedef {import("./record.js").Turn} Turn */
/** @typedef {import("./record.js").Passage} Passage */
/** @typedef {import("./record.js").PlanItem} PlanItem */
/** @typedef {ReturnType<typeof import("./triage.js").triage>} Triage */
/** @typedef {"next" | "assess" | "plan"} Mode */

export const ACTIONS = ["ask", "search", "assess", "plan"];
export const ITEM_KINDS = ["investigation", "nondrug", "medicine", "formula", "referral", "followup", "safety"];
/** How many searches a step may make before it must answer. */
export const SEARCH_ROUNDS = 2;

const FLAG_NAME = Object.fromEntries(RED_FLAGS.map((f) => [f.id, f.zh || FINDING[f.id]?.zh || f.id]));
/** A red flag's words, universal or a specialty's.  @param {string} id @param {{ id: string, zh: string }[]} own */
const flagName = (id, own) => FLAG_NAME[id] || own.find((f) => f.id === id)?.zh || FINDING[id]?.zh || (/^age_\d+$/.test(id) ? `年龄 ≥ ${id.slice(4)} 岁（由年龄得出）` : id);
/** A rule's name and action, universal, NEWS2's or a specialty's.  @param {string} id */
const ruleOf = (id) => RULE_NAME[id] || (specialtyRule(id) ? { zh: specialtyRule(id)?.zh || id, act: specialtyRule(id)?.act || "" } : { zh: id, act: "" });
const RULE_NAME = Object.fromEntries([...UNIVERSAL.map((u) => [u.id, { zh: u.zh, act: u.act }]),
  ...Object.entries(NEWS2_RULES).map(([id, x]) => [id, { zh: x.zh, act: x.act }])]);
const BACKGROUND = FINDINGS.filter((f) => f.section === "background" && !DERIVED.includes(f.id)).map((f) => f.id);

/**
 * What the model is given: the case as the page holds it, de-identified, and what the physician asked for.
 * @param {Encounter} rec @param {Record<string, string>} st the findings' states (record.js statesOf) @param {Triage} tri
 * @param {{ mode: Mode, search: boolean, fresh?: Passage[] }} o
 */
export function consultContext(rec, st, tri, o) {
  const c = rec.consult;
  if (!c) throw new Error("not a consultation");
  const pack = packFor(c.specialty);
  const flag = (/** @type {string} */ id) => ({ id, name: flagName(id, pack.flags) });
  const own = pack.flags.map((f) => f.id);
  const recent = c.turns.slice(-16).map((t) => (t.role === "agent"
    ? { by: "assistant", kind: t.kind, said: t.text, asked: t.asks.map((a) => a.text) }
    : { by: "physician", said: t.text }));
  const evidence = [...c.evidence, ...(o.fresh || []).filter((x) => !c.evidence.some((e) => e.id === x.id))].slice(-24);
  return {
    specialty: SPECIALTIES.find((s) => s.id === c.specialty)?.zh || c.specialty,
    complaint: c.complaint,
    patient: { age: rec.age, sex: rec.sex },
    redFlags: {
      present: [...FLAG_IDS, ...own].filter((id) => st[id] === "present").map(flag),
      absent: [...FLAG_IDS, ...own].filter((id) => st[id] === "absent").map(flag),
      unscreened: tri.unscreened.map(flag),
      urgent: tri.met.map((m) => ({ id: m.id, level: m.level, name: ruleOf(m.id).zh, act: ruleOf(m.id).act })),
      referral: tri.soon.map((m) => ({ id: m.id, name: ruleOf(m.id).zh, act: ruleOf(m.id).act })),
      // a contraindication a source gives (the signing waits until the facts change), and what a source says to heed
      contraindicated: tri.blocks.map((m) => ({ id: m.id, name: ruleOf(m.id).zh, act: ruleOf(m.id).act })),
      cautions: tri.cautions.map((m) => ({ id: m.id, name: ruleOf(m.id).zh, act: ruleOf(m.id).act })),
      notYetRuledOut: tri.pending.map((p) => ({ id: p.id, name: ruleOf(p.id).zh, ask: p.waits.map(flag) })),
      // the specialty's own findings not yet asked: asked as its rules need them
      specialtyUnasked: own.filter((id) => !(st[id] === "present" || st[id] === "absent")).map(flag),
    },
    // the specialty's own history to take, as prompts, and the scores answered
    specialtyHistory: pack.history,
    scores: Object.entries(c.scores || {}).filter(([id]) => SCORES[id]).map(([id, e]) => {
      const r = scoreOf(SCORES[id], e.values, whoOf(rec, st));
      // a score not complete is a subtotal and its range, never a reading (the review's B01–B03: no category, no advice)
      return { name: SCORES[id].zh, complete: r.complete, ...(r.complete ? { total: r.total, reading: r.band } : { subtotal: r.total, range: [r.low, r.high], unanswered: r.missing.length }),
        answers: e.values, ...(r.ask.length ? { asksAgain: r.ask.map(flag) } : {}) };
    }),
    vitals: c.vitals ? { rr: c.vitals.rr, spo2: c.vitals.spo2, oxygen: c.vitals.o2, sbp: c.vitals.sbp, hr: c.vitals.hr, consciousness: c.vitals.acvpu, temp: c.vitals.temp } : null,
    news2: tri.news2.applicable ? { score: tri.news2.score, level: tri.news2.level, complete: tri.news2.complete } : { notApplicable: tri.news2.why },
    background: BACKGROUND.filter((id) => st[id] === "present" || st[id] === "absent").map((id) => ({ name: FINDING[id]?.zh || id, state: st[id] })),
    facts: c.notes.map((n) => ({ text: n.text, state: n.state })),
    medicines: rec.meds.filter((m) => m.status !== "stopped").map((m) => ({ name: PRODUCT[m.product]?.zh || m.name || m.product, status: m.status })),
    conversation: recent,
    evidence: evidence.map((e) => ({ id: e.id, book: e.book, title: e.title, text: e.text })),
    // before the clinician's own impression is frozen, the history only: no diagnosis, no treatment
    stage: rec.plan.frozen ? "assessment" : "history",
    mode: rec.plan.frozen ? o.mode : "next",
    search: o.search,
  };
}

/** The instructions and the case, as the model reads them.  @param {ReturnType<typeof consultContext>} ctx */
export function consultMessages(ctx) {
  const system = [
    "You assist a physician during a consultation, in any specialty, on a de-identified case given as JSON. You do not decide, diagnose for the physician or prescribe: you suggest what to ask next, read facts in the physician's words, compare the diagnoses worth considering with what speaks for and against each, and draft a plan the physician will review, change and sign.",
    "Urgent first: if redFlags.urgent is not empty, do not plan routine care — say in one or two sentences what it requires. While red flags that matter for this complaint are in redFlags.unscreened or redFlags.notYetRuledOut, ask about them first, giving their id in \"flag\". redFlags.specialtyUnasked lists this specialty's own findings not yet asked: ask those that matter for this complaint, giving their id in \"flag\"; a fact the physician states about one of them carries its id in \"flag\".",
    "Ask at most three questions at a time, the most useful first, never one already answered in facts, redFlags, background or conversation; take the history specialtyHistory lists for this specialty. A fact is only what the physician's last message states, present or absent: never infer one.",
    "redFlags.referral lists referrals or prompt tests a source requires (such as a suspected-cancer pathway): name them in a plan. redFlags.contraindicated lists contraindications a source gives: never propose what they name, and say that the prescription must change. redFlags.cautions lists what a source says to heed: say it where it applies. scores are validated scores the physician answered: use their readings, do not recompute them; a score's asksAgain names red flags its answers call for (PHQ-9's ninth item: self-harm) — ask them now.",
    "Never give a dose, an amount, a frequency or a duration of a medicine, and never convert an amount of a classical text into a modern unit. Name a medicine by its generic name, a Chinese medicine by its formula's name.",
    "Historical cases and classical formulas are history, not modern evidence: say so. Cite only ids from evidence. When passages of the classical corpus would help (similar historical cases, a formula's source) and search is true, ask for a search (terms in classical Chinese) instead of answering.",
    `Say what is uncertain. Write in ${LANGUAGE?.english || "English"}; keep each text short.`,
    "stage \"history\": the physician has not yet written their own impression — only ask or search, and name no diagnosis and no treatment. stage \"assessment\": mode is what the physician asked for — \"next\" (your choice of ask, search or assess), \"assess\" (assess now), \"plan\" (draft the plan now).",
    "Answer with one JSON object and nothing else, one of:",
    "{\"action\":\"ask\",\"say\":\"…\",\"questions\":[{\"text\":\"…\",\"finding\":\"<the finding in a few words>\",\"flag\":\"<a red-flag id, or empty>\"}],\"facts\":[{\"text\":\"…\",\"state\":\"present\"|\"absent\",\"flag\":\"<a red-flag id, or empty>\"}]}",
    "{\"action\":\"search\",\"queries\":[\"<terms>\"]}",
    "{\"action\":\"assess\",\"say\":\"…\",\"differential\":[{\"name\":\"…\",\"likelihood\":\"high\"|\"moderate\"|\"low\",\"for\":[\"…\"],\"against\":[\"…\"],\"next\":\"<what would tell it apart>\"}],\"tcm\":{\"pattern\":\"<the pattern, or empty>\",\"basis\":[\"…\"],\"cites\":[\"<evidence id>\"]},\"questions\":[],\"facts\":[]}",
    "{\"action\":\"plan\",\"say\":\"…\",\"items\":[{\"kind\":\"investigation\"|\"nondrug\"|\"medicine\"|\"formula\"|\"referral\"|\"followup\"|\"safety\",\"text\":\"…\",\"why\":\"…\",\"cites\":[\"<evidence id>\"]}]}",
  ].join("\n");
  return { system, text: `The case and what the physician asks for:\n${JSON.stringify(ctx)}` };
}

/**
 * Whether an instruction begins by saying to avoid, stop or hold (避免阿司匹林, 停用华法林, avoid ibuprofen): what it names is
 * not proposed.  Only at its start — after a joining word —: an avoidance said of something else (布洛芬（避免空腹服用）,
 * ibuprofen with food to avoid stomach upset) leaves the medicine proposed and checked; 慎用 (with caution) is no
 * avoidance either (the review: an avoid word anywhere hid a medicine from the check).
 */
const AVOID = /^(?:[\s,，、;；:：.。]|但是?|并且?|且|同时|另外|请|应当?|宜|需要?|必须|须|and\b|but\b|also\b|then\b|please\b)*(?:避免|停用|停服|停药|暂停|暫停|不用|勿用|禁用|忌用|减停|減停|不宜|不要|不再|别用|avoid|stop|discontinu|withh?old|hold\b|do not|don't|no longer|cease)/i;
/** @param {string} text */
export const avoids = (text) => AVOID.test(String(text || "").trim());

/**
 * The product of the tables a plan item names, if one: the first it proposes (productsIn).  None for an item that says
 * only to avoid or stop.
 * @param {string} text
 */
export const productOf = (text) => productsIn(text).proposed[0] || "";

/**
 * Every product of the tables a text names, clause by clause (the review's F02: "ibuprofen and warfarin" names both):
 * those a clause proposes, and those a clause says to avoid or stop ("停用 A，改用 B": A avoided, B proposed; a
 * parenthesis is a clause of its own).  By its name on the page or in the tables, the longest first, each span read once;
 * or by an ingredient only one single-ingredient product has.  A drug the tables know as an ingredient with no product
 * of its own (萘普生, naproxen) is named as that ingredient (`ingredients`), so its entry carries the ingredient and the
 * review its class (an NSAID allergy, say) — never left as words the review cannot read.
 * @param {string} text @returns {{ proposed: string[], avoided: string[], ingredients: string[] }}
 */
export function productsIn(text) {
  const pairs = namesOf().flatMap(([id, names]) => names.map((n) => /** @type {[string, string]} */ ([id, n.toLowerCase()]))).sort((a, b) => b[1].length - a[1].length);
  /** @type {string[]} */
  const proposed = [];
  /** @type {string[]} */
  const avoided = [];
  /** @type {string[]} */
  const ingredients = [];
  for (const clause of String(text || "").split(/[，,；;。\n（）()]|改用|换用|改为|换成|switch(?:ed)? to|instead/i)) {
    let t = clause.toLowerCase();
    const avoid = avoids(clause);
    const into = avoid ? avoided : proposed;
    /** @type {[string, string][]} a drug ingredient with no product of its own: named as itself, unless a product's name covers it */
    const bare = [];
    for (const [id, n] of pairs) {
      if (!t.includes(n)) continue;
      let product = "";
      if (id.startsWith("p:")) product = id.slice(2);
      else if (id.startsWith("i:")) {
        // a medicine named by its ingredient: the product of that ingredient alone (the one that bears its name first)
        const ing = id.slice(2);
        const only = PRODUCTS.filter((p) => p.items.length === 1 && p.items[0] === ing);
        product = (only.find((p) => p.id === ing) || only[0])?.id || "";
        // none: a drug waits for a product's name that may cover it (阿司匹林 → 小剂量阿司匹林); a medicinal's name in a
        // formula's (川芎 in 川芎茶调散) is no medicine of its own
        if (!product && !INGREDIENTS[ing]?.herb) { bare.push([ing, n]); continue; }
      }
      t = t.split(n).join(" ".repeat(n.length)); // read once: a shorter name inside it is not a second medicine
      if (product && !into.includes(product)) into.push(product);
    }
    for (const [ing, n] of bare) {
      if (!t.includes(n)) continue;
      t = t.split(n).join(" ".repeat(n.length));
      if (!avoid && !ingredients.includes(ing)) ingredients.push(ing);
    }
  }
  return { proposed, avoided, ingredients };
}

/**
 * What is kept of an answer: its action and what the action carries, within bounds, or null when it is not one.
 * @param {string} answer @param {ReturnType<typeof consultContext>} ctx
 */
export function parseConsult(answer, ctx) {
  const j = jsonIn(answer);
  if (!j || typeof j !== "object" || !ACTIONS.includes(j.action)) return null;
  const s = (/** @type {any} */ v, /** @type {number} */ n) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
  /** @template T @param {any} v @param {number} n @param {(x: any) => T | null} f @returns {T[]} */
  const list = (v, n, f) => /** @type {T[]} */ ((Array.isArray(v) ? v : []).map(f).filter((x) => x !== null && x !== "")).slice(0, n);
  // a finding by an id the context gave: the screen's, or the specialty's own — never one the measures give (age, sex)
  const given = new Set([...FLAG_IDS, ...[ctx.redFlags.present, ctx.redFlags.absent, ctx.redFlags.unscreened, ctx.redFlags.specialtyUnasked,
    ...ctx.redFlags.notYetRuledOut.map((p) => p.ask)].flat().map((x) => x.id)]);
  const flag = (/** @type {any} */ v) => (typeof v === "string" && given.has(v) && !DERIVED.includes(v) && !/^age_\d+$/.test(v) ? v : "");
  const known = new Set(ctx.evidence.map((e) => e.id));
  // an assessment or a plan may quote no amount but a passage's; a question or a fact may echo the clinician's own words
  const strict = { evidence: ctx.evidence };
  let dropped = 0;
  const cites = (/** @type {any} */ v) => list(v, 6, (x) => { if (typeof x === "string" && known.has(x)) return x; if (x) dropped++; return null; });
  // a dose anywhere drops the text that carries it (the source's own amounts, quoted from the evidence, are not doses)
  let dosed = 0;
  const keepIn = (/** @type {object} */ given) => (/** @type {string} */ t) => { if (t && doses(t, given).length) { dosed++; return null; } return t; };
  const keep = keepIn(ctx), keepStrict = keepIn(strict);
  const asks = list(j.questions, 3, (q) => {
    const text = keep(s(q?.text, 200));
    // the finding is recorded as the clinician's own once answered: no amount in it at all, an echoed one included
    const finding = keepStrict(s(q?.finding, 80));
    return text && finding !== null ? { text, finding: finding || text.slice(0, 80), flag: flag(q?.flag) } : null;
  });
  const facts = list(j.facts, 12, (f) => {
    const text = keep(s(f?.text, 200));
    return text && (f.state === "present" || f.state === "absent") ? { text, state: /** @type {"present" | "absent"} */ (f.state), flag: flag(f?.flag) } : null;
  });
  // a search's terms go to the corpus and the audit: none that carries an amount
  const queries = list(j.queries, 3, (q) => keepIn({})(s(q, 40)) || null);
  const diff = list(j.differential, 6, (x) => {
    const name = keepStrict(s(x?.name, 80));
    if (!name) return null;
    const likelihood = /** @type {"high" | "moderate" | "low"} */ (["high", "moderate", "low"].includes(x.likelihood) ? x.likelihood : "low");
    return { name, likelihood, for: list(x.for, 6, (y) => keepStrict(s(y, 120))), against: list(x.against, 6, (y) => keepStrict(s(y, 120))),
      next: keepStrict(s(x.next, 160)) || "" };
  });
  const tcm = j.tcm && typeof j.tcm === "object" && keepStrict(s(j.tcm.pattern, 40))
    ? { pattern: s(j.tcm.pattern, 40), basis: list(j.tcm.basis, 6, (y) => keepStrict(s(y, 120))), cites: cites(j.tcm.cites) } : null;
  let n = 0;
  /** @type {PlanItem[]} */
  const items = list(j.items, 15, (x) => {
    const kind = ITEM_KINDS.includes(x?.kind) ? x.kind : null;
    const text = s(x?.text, 200);
    if (!kind || !text) return null;
    const why = s(x?.why, 300);
    // an item that gives a dose — an amount, or how often and how long a medicine is taken (the review's F03) — is kept
    // only as the fact that one was given: its words are not, a dose the clinician mentioned included (the plan is the
    // assistant's words)
    const drug = kind === "medicine" || kind === "formula" || productsIn(text).proposed.length > 0;
    const hasDose = doses(`${text} ${why}`, strict).length > 0 || (drug && regimen(`${text} ${why}`, strict).length > 0);
    if (hasDose) dosed++;
    // a citation it was not given: the item is not verified — shown in the discussion, never adopted (F03)
    const unverified = (Array.isArray(x.cites) ? x.cites : []).some((/** @type {any} */ c) => c && !(typeof c === "string" && known.has(c)));
    return { id: `i${++n}`, kind, text: hasDose ? "" : text, why: hasDose ? "" : why, cites: cites(x.cites),
      product: !hasDose && (kind === "medicine" || kind === "formula") ? productOf(text) : "", dosed: hasDose, ...(unverified ? { unverified: true } : {}) };
  });
  const action = /** @type {"ask" | "search" | "assess" | "plan"} */ (j.action);
  let say = (action === "assess" || action === "plan" ? keepStrict : keep)(s(j.say, 600)) || "";
  // what a plan says around its items: no regimen either
  if (action === "plan" && say && regimen(say, strict).length) { dosed++; say = ""; }
  // before the impression is frozen, an assessment or a plan is not kept — not even its words
  if (ctx.stage === "history" && (action === "assess" || action === "plan")) {
    return { action: /** @type {const} */ ("ask"), say: "", asks, facts, queries: [], diff: [], tcm: null, items: [], dropped, dosed, early: true };
  }
  return { action, say, asks, facts, queries, diff, tcm, items, dropped, dosed, early: false };
}

/**
 * The turn an answer becomes, as the record keeps it.
 * @param {NonNullable<ReturnType<typeof parseConsult>>} got @param {string} model @returns {Omit<Turn, "at">}
 */
export function agentTurn(got, model) {
  const kind = got.action === "plan" ? "plan" : got.action === "assess" ? "assess" : "ask";
  const cites = [...new Set([...(got.tcm?.cites || []), ...got.items.flatMap((i) => i.cites)])].slice(0, 12);
  return { role: "agent", kind, text: got.say, asks: got.asks, facts: got.facts, diff: got.diff, tcm: got.tcm, items: got.items, cites, model: model.slice(0, 120) };
}

/** What the clinician said, as a turn.  @param {string} text @returns {Omit<Turn, "at">} */
export const clinicianTurn = (text) => ({ role: "clinician", kind: "said", text: String(text || "").slice(0, 2000), asks: [], facts: [], diff: [], tcm: null, items: [], cites: [], model: "" });

/**
 * The passages a search of the classical corpus found (classics.search, in this browser), as the record keeps them.
 * @param {any} result @returns {Passage[]}
 */
export function passagesOf(result) {
  const hits = Array.isArray(result?.hits) ? result.hits : Array.isArray(result?.result?.hits) ? result.result.hits : [];
  const str = (/** @type {any} */ v, /** @type {number} */ n) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
  return hits.map((/** @type {any} */ h) => ({ id: str(h?.passage_id, 80), book: str(h?.book_id, 80), title: str(h?.title, 120), text: str(h?.text, 300) }))
    .filter((/** @type {Passage} */ p) => p.id && p.text).slice(0, 6);
}
