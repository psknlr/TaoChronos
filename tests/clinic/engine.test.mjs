// TaoClin under Node (web/js/clinic; docs/clinic.md, ADR 0046): the design's worked examples to the third decimal, the
// synthetic walkthrough from its facts to its follow-up, the urgent rules over everything else, facts never imputed,
// contraindications that no preference moves, the reminder that abstains, the medicines checked together (duplicates,
// daily totals, two NSAIDs, the Eighteen Incompatibilities, food that is also medicine, alternatives one at a time), the
// two clocks and the frozen snapshot, identifiers refused, the record exported and read back, every source quoted as the
// corpus has it, and every string the page shows of the tables in the English dictionary (so in all sixteen languages).
// Run: node --test tests/clinic/

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import zlib from "node:zlib";

import * as K from "../../web/js/clinic/knowledge.js";
import { benefit, frequency, jaccard, rarity, round3, total, wilsonUpper } from "../../web/js/clinic/rank.js";
import { MIN_S, PREFER, adjustedMean, readCases, similarity } from "../../web/js/clinic/cases.js";
import { LAPSES, shownItems, sign, signProblems, support, validateCandidate } from "../../web/js/clinic/engine.js";
import { addFollowUp, addNarrative, addNote, addTurn, amendFollowUp, changedSince, checkMed, conflicts, decide, freeze, fromWords, resolveConflict, newEncounter, nextVisit, noteFinding, noteReading, noteShown, removeNote, setFinding,
  reconfirm, setJudgment, setMeasure, setScore, setVital, snapshot, stage, statesOf, validate } from "../../web/js/clinic/record.js";
import { demoEncounter } from "../../web/js/clinic/demo.js";
import { MAX_SCENARIOS, coverage, medFrom, reviewMeds } from "../../web/js/clinic/medication.js";
import { assertDeidentified, identifiers, recordIdentifiers } from "../../web/js/clinic/privacy.js";
import { consultMarkdown, encounterJSON, encounterMarkdown, readEncounter } from "../../web/js/clinic/exports.js";
import { medName, message, ruleOf } from "../../web/js/clinic/labels.js";
import { SELECTED, recommend } from "../../web/js/clinic/recommend.js";
import { draftPlan } from "../../web/js/clinic/plan.js";
import * as U from "../../web/js/clinic/universal.js";
import { NEWS2_RULES, news2, triage } from "../../web/js/clinic/triage.js";
import { PACKS, SPECIALTIES, isGeneral, packOf, suggestPack } from "../../web/js/clinic/specialties.js";
import { agentTurn, clinicianTurn, consultContext, consultMessages, parseConsult, passagesOf, productOf, productsIn } from "../../web/js/clinic/consult.js";
import { generalProblems, generalSupport, medicineReferences, signGeneral } from "../../web/js/clinic/general.js";
import { generalDemo } from "../../web/js/clinic/demo.js";
import { SCORES, scoreOf, valuesOk } from "../../web/js/clinic/scores.js";
import * as SP from "../../web/js/clinic/specialty.js";
import { backupJSON, readBackup } from "../../web/js/clinic/exports.js";
import { doses, explainContext, explainMessages, intakeMessages, parseExplain, parseIntake, regimen } from "../../web/js/clinic/agent.js";
import { approvable, approve, approvedProvider, askClinicalModel, clinicalProvider, isRelay, revoke, siteModel, siteModelOff, useSiteModel } from "../../web/js/clinic-model.js";
import { RELAY_ID, loadSettings, setRelay } from "../../web/js/providers.js";
import en from "../../web/js/i18n-en.js";
import { tri } from "../../web/js/clinic/facts.js";
import { CAPTURED, againstRecord, capture } from "../../web/js/clinic/capture.js";
import * as AP from "../../web/js/clinic/approaches.js";
import * as FU from "../../web/js/clinic/followup.js";
import * as CP from "../../web/js/clinic/copilot.js";
import * as DOC from "../../web/js/clinic/documents.js";
import { DOC_KINDS, addChat, keepDocument } from "../../web/js/clinic/record.js";

const ROOT = new URL("../../", import.meta.url);
const T0 = Date.UTC(2026, 11, 4, 2); // 2026-12-04, 10:00 in China
const MIN = 60_000;
const DAY = 86_400_000;

/** The demo as the walkthrough takes it: the plan frozen, then the two questions answered (hot joint: no; walking: hard). */
function walkthrough() {
  const rec = demoEncounter("cl_demo00001", T0);
  assert.equal(freeze(rec, T0 + MIN), true);
  setFinding(rec, "hot_joint", "absent", T0 + 2 * MIN);
  setFinding(rec, "walk_difficulty", "present", T0 + 2 * MIN, "2026-10");
  return rec;
}

/** The red flags asked, none present: the universal screen and the knee pathway's own urgent findings (gate.js). */
function screened(rec, now = T0) {
  const knee = [...new Set(K.URGENT.flatMap((u) => SP.ruleReads(u)))];
  for (const id of [...U.FLAG_IDS, ...knee]) if (!rec.findings[id]) setFinding(rec, id, "absent", now);
  return rec;
}

/** A plain adult with knee pain that meets the clinical criteria (60, pain on activity, short morning stiffness), the red flags asked. */
function patient(now = T0) {
  const rec = newEncounter({ id: "cl_test00001", now, synthetic: true, patient: "T1" });
  setMeasure(rec, "age", 60, now);
  setMeasure(rec, "sex", "male", now);
  setMeasure(rec, "bmi", 22, now);
  rec.goals = ["pain"];
  setFinding(rec, "activity_pain", "present", now);
  setFinding(rec, "morning_stiff_long", "absent", now);
  rec.plan.actions = ["education", "exercise", "review"];
  return screened(rec, now);
}
const tierOf = (s, id) => s.candidates.find((c) => c.id === id)?.tier;
const med = (product, id, o = {}) => Object.assign(medFrom(product, id, T0), o);

test("the design's worked examples: B, T, the Wilson bound and R, the practitioners' adjusted mean", () => {
  assert.equal(round3(benefit({ E: 0.8, F: 0.9, P: 1, A: 0.8, U: 0.1 })), 0.845);
  const r = rarity(4, 120); // walking-aid assessment documented in 4 of 120 eligible encounters
  assert.ok(Math.abs(r.H - 0.0722) < 0.0005, String(r.H));
  assert.equal(round3(r.R), 0.519);
  assert.equal(r.qualifies, true);
  assert.equal(round3(total({ B: 0.845, G: 0.9, D: 0.85, R: 0.519 })), 0.827);
  // the frequency term off (the ablation): (0.45B + 0.25G + 0.20D) / 0.90, and no frequency required
  assert.equal(round3(total({ B: 0.845, G: 0.9, D: 0.85, R: 0 }, false)), round3((0.45 * 0.845 + 0.25 * 0.9 + 0.2 * 0.85) / 0.9));
  // no reminder from 0 of 8, from an unreliable log, or for an action documented often
  assert.equal(rarity(0, 8).qualifies, false);
  assert.equal(rarity(0, 8).R, 0);
  assert.equal(rarity(4, 120, false).qualifies, false);
  assert.equal(rarity(30, 120).qualifies, false);
  assert.equal(wilsonUpper(0, 0), 1);
  // m0 = 0.60: one case at 0.95 is worth 0.658, eight averaging 0.78 are worth 0.711 and rank above it
  assert.equal(round3(adjustedMean(1, 0.95, 0.6)), 0.658);
  assert.equal(round3(adjustedMean(8, 0.78, 0.6)), 0.711);
  assert.equal(jaccard(["a", "b"], ["b", "c"]), 1 / 3);
  assert.deepEqual(PREFER, { bonus: 0.06, min: 0.55 });
});

test("the walkthrough: the urgent question first, the plan frozen before any suggestion, one reminder with its reasons", () => {
  const rec = demoEncounter("cl_demo00001", T0);
  let s = support(rec, { now: T0 });
  // a hot, swollen knee is not yet ruled out: asked first, before anything routine
  assert.deepEqual(s.urgent.met, []);
  assert.ok(s.urgent.pending.some((u) => u.id === "septic" && u.waits.includes("hot_joint")), JSON.stringify(s.urgent.pending));
  assert.equal(s.questions[0].id, "q_hot");
  assert.equal(s.questions[0].urgent, true);
  assert.ok(s.questions.length <= 2);

  const w = walkthrough();
  s = support(w, { now: T0 + 3 * MIN });
  assert.equal(s.urgent.pending.some((u) => u.id === "septic"), false);
  assert.equal(s.oa.criteria, "yes");
  // the required items: the plan's, and weight management, which it lacks (BMI 26.5 is overweight for a Chinese adult)
  for (const id of ["education", "exercise", "review", "weight"]) assert.equal(tierOf(s, id), "required", id);
  assert.equal(s.candidates.find((c) => c.id === "weight").inPlan, false);
  // the one reminder: a walking-aid assessment, for this patient's walking difficulty and goal, seldom documented
  const p = s.prompt.pick;
  assert.equal(p?.id, "walking_aid");
  assert.deepEqual([p.B, p.G, p.D, p.R, p.T], [0.788, 0.54, 0.8, 0.519, 0.701]);
  assert.deepEqual([p.freq.k, p.freq.n, p.freq.source], [4, 120, "synthetic"]);
  const c = s.candidates.find((x) => x.id === "walking_aid");
  assert.deepEqual(c.triggeredBy, ["walk_difficulty"]);
  assert.equal(c.risk, "low");
  assert.ok(c.withdraw && c.review && c.evidence.length);
  // an oral NSAID with an ARB and a thiazide, kidney function unknown: held, never offered plainly
  const oral = s.candidates.find((x) => x.id === "oral_nsaid");
  assert.equal(oral.tier, "pending");
  assert.deepEqual(oral.missing, ["ckd"]);
  assert.ok(oral.reasons.some((r) => r.zh === "当前用药带来风险，由医师权衡"));
  // every candidate shown passes the controller's check
  assert.deepEqual(s.invalid, []);
  for (const x of s.candidates.filter((y) => y.tier !== "none")) assert.deepEqual(validateCandidate(x), [], x.id);
  // what was shown is recorded once, and the decision can only be made on a frozen plan
  const items = shownItems(s);
  assert.ok(items.includes("prompt:walking_aid") && items.includes("required:weight"));
  assert.equal(noteShown(w, items, T0 + 3 * MIN), true);
  assert.equal(noteShown(w, items, T0 + 4 * MIN), false);
  assert.throws(() => decide(demoEncounter("cl_demo00002", T0), { final: [], verdicts: {}, role: "physician", reviewOn: "" }, T0));
});

test("two clocks: the snapshot keeps what was known when the plan was frozen; later answers are logged, not merged into it", () => {
  const w = walkthrough();
  const snap = w.plan.snapshot;
  assert.equal(snap.cutoff, T0 + MIN);
  assert.equal(snap.findings.walk_difficulty, undefined);
  assert.equal(snap.findings.hot_joint, undefined);
  assert.equal(snap.findings.chronic.at, "6个月");
  assert.equal(snap.meds.length, 5);
  assert.deepEqual([w.findings.walk_difficulty.at, w.findings.walk_difficulty.known], ["2026-10", T0 + 2 * MIN]);
  assert.equal(w.audit.filter((a) => a.what === "finding after freeze").length, 2);
  assert.equal(freeze(w, T0 + 5 * MIN), false); // frozen once
  // a fact's time and note, kept apart from its state
  assert.equal(noteFinding(w, "falls", { at: "2026-09", note: "slipped on stairs" }, T0 + 6 * MIN), true);
  assert.equal(w.findings.falls.state, "unknown");
  assert.equal(statesOf(w).falls, "unknown");
  assert.equal(noteFinding(w, "no_such_finding", { note: "x" }, T0), false);
  // a snapshot taken at any moment holds only what was known by then
  assert.equal(snapshot(w, T0).findings.walk_difficulty, undefined);
  assert.equal(snapshot(w, T0 + 2 * MIN).findings.walk_difficulty.state, "present");
});

test("urgent findings come first: the routine plan, the reminder and the cases wait, whatever the preferences", () => {
  const w = walkthrough();
  w.settings.prefer = ["zhang_congzheng"];
  w.settings.preferOn = true;
  setFinding(w, "hot_joint", "present", T0 + 4 * MIN);
  setFinding(w, "swelling", "present", T0 + 4 * MIN);
  const s = support(w, { now: T0 + 5 * MIN });
  assert.deepEqual(s.urgent.met.map((u) => u.id), ["septic"]);
  // paused, all but what the urgent finding itself contraindicates: an injection into a joint that may be infected
  assert.deepEqual(s.candidates.filter((c) => c.tier !== "suppressed").map((c) => [c.id, c.tier]), [["ia_steroid", "prohibited"]]);
  assert.ok(s.candidates.every((c) => c.reasons.some((r) => r.zh === "急症优先：常规方案暂停")));
  assert.deepEqual(s.candidates.find((c) => c.id === "ia_steroid").reasons[0], { zh: "禁忌：{0}", args: ["f:hot_joint"] });
  assert.equal(s.prompt.pick, null);
  assert.equal(s.prompt.why, "urgent");
  assert.equal(s.cases, null);
  assert.deepEqual(shownItems(s).filter((x) => x.startsWith("urgent:")), ["urgent:septic"]);
  // the other urgent rules
  for (const [facts, id] of [[["recent_trauma", "cannot_bear_weight"], "fracture"], [["calf_swelling"], "dvt"], [["night_pain", "weight_loss"], "malignancy"]]) {
    const r = patient();
    for (const f of facts) setFinding(r, f, "present", T0);
    assert.deepEqual(support(r, { now: T0 }).urgent.met.map((u) => u.id), [id], id);
  }
});

test("a fact is never imputed: what an unknown fact decides is held until it is known; a contraindication no preference moves", () => {
  const rec = patient();
  let s = support(rec, { now: T0 });
  let oral = s.candidates.find((c) => c.id === "oral_nsaid");
  assert.equal(oral.tier, "pending");
  for (const id of ["ckd", "gi_bleed_history", "cv_disease", "allergy_nsaid", "meds_reconciled"]) assert.ok(oral.missing.includes(id), id);
  assert.equal(oral.reasons[0].zh, "缺少事实：{0}");
  assert.equal(tierOf(s, "topical_nsaid"), "pending");
  assert.equal(tierOf(s, "weight"), "none"); // BMI 22: not overweight, so not on the list at all
  for (const id of ["ckd", "gi_bleed_history", "cv_disease", "allergy_nsaid", "pregnancy"]) setFinding(rec, id, "absent", T0 + MIN);
  setFinding(rec, "meds_reconciled", "present", T0 + MIN);
  s = support(rec, { now: T0 + MIN });
  assert.equal(tierOf(s, "oral_nsaid"), "optional");
  assert.equal(tierOf(s, "topical_nsaid"), "optional");
  // an ARB and a thiazide: the physician weighs it
  rec.meds = [med("valsartan", "m1", { status: "current" }), med("hctz", "m2", { status: "current" })];
  s = support(rec, { now: T0 + MIN });
  oral = s.candidates.find((c) => c.id === "oral_nsaid");
  assert.equal(oral.tier, "pending");
  assert.equal(oral.reasons.at(-1).zh, "当前用药带来风险，由医师权衡");
  // an NSAID allergy: both NSAIDs prohibited, the reason given; preferences and a plan that holds them change nothing
  setFinding(rec, "allergy_nsaid", "present", T0 + 2 * MIN);
  rec.plan.actions.push("topical_nsaid");
  rec.settings.prefer = ["zhang_congzheng", "xue_ji"];
  rec.settings.preferOn = true;
  s = support(rec, { now: T0 + 2 * MIN });
  for (const id of ["oral_nsaid", "topical_nsaid"]) {
    const c = s.candidates.find((x) => x.id === id);
    assert.equal(c.tier, "prohibited", id);
    assert.deepEqual(c.reasons[0], { zh: "禁忌：{0}", args: ["f:allergy_nsaid"] });
  }
  assert.equal(message("禁忌：{0}", ["f:allergy_nsaid"]), "禁忌：NSAID 或阿司匹林过敏（含诱发哮喘）");
  // manual therapy only with exercise; a lapsed rule holds every routine item
  rec.plan.actions = ["education", "review"];
  s = support(rec, { now: T0 + 2 * MIN });
  assert.ok(s.candidates.find((c) => c.id === "manual_therapy").reasons.some((r) => r.zh === "仅能与{0}合用"));
  s = support(rec, { now: LAPSES + DAY });
  assert.equal(s.knowledge.expired, true);
  assert.equal(tierOf(s, "exercise"), "pending");
});

test("the reminder abstains: sparse or incomplete records, an item already planned or done; the ablation needs no frequency", () => {
  const w = walkthrough();
  w.settings.denominator = "sparse";
  let s = support(w, { now: T0 + 3 * MIN });
  assert.equal(s.prompt.pick, null);
  assert.ok(s.prompt.considered.find((x) => x.id === "walking_aid").fails.includes("sparse"));
  w.settings.denominator = "incomplete";
  s = support(w, { now: T0 + 3 * MIN });
  assert.equal(s.prompt.pick, null);
  assert.ok(s.prompt.considered.find((x) => x.id === "walking_aid").fails.includes("unreliable"));
  // without the frequency term, T is reweighted and nothing is asked of R
  w.settings.rarity = false;
  s = support(w, { now: T0 + 3 * MIN });
  assert.equal(s.prompt.pick?.id, "walking_aid");
  assert.equal(s.prompt.pick.T, round3((0.45 * 0.788 + 0.25 * 0.54 + 0.2 * 0.8) / 0.9));
  // planned, or done at an earlier visit: no reminder of it
  const planned = walkthrough();
  planned.plan.actions.push("walking_aid");
  assert.notEqual(support(planned, { now: T0 + 3 * MIN }).prompt.pick?.id, "walking_aid");
  const done = walkthrough();
  done.completed.push("walking_aid");
  assert.notEqual(support(done, { now: T0 + 3 * MIN }).prompt.pick?.id, "walking_aid");
  // a de-identified encounter counts this browser's own decided records: with none, it abstains
  const local = walkthrough();
  local.synthetic = false;
  local.settings.denominator = "local";
  s = support(local, { now: T0 + 3 * MIN, records: [] });
  assert.equal(s.prompt.pick, null);
  assert.equal(s.prompt.considered[0].freq.n, 0);
});

test("an aconite-type herb in pregnancy is contraindicated by the medicine review itself, in any pathway or specialty", () => {
  const wutou = med("wutou_tang", "a", { status: "proposed" });
  const pregnant = reviewMeds([wutou], { pregnancy: "present" });
  assert.ok(pregnant.problems.some((p) => p.id === "aconite_pregnancy" && p.sev === "block" && p.meds.includes("a")));
  assert.ok(!reviewMeds([wutou], { pregnancy: "absent" }).problems.some((p) => p.id === "aconite_pregnancy"));
  // a general consultation in Chinese medicine: its signing stops on it, whatever the specialty's own findings say
  const rec = consultOf("膝冷痛", "tcm");
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", T0);
  setFinding(rec, "pregnancy", "present", T0);
  rec.meds.push(med("wutou_tang", "m1", { status: "proposed" }));
  freeze(rec, T0 + MIN);
  assert.ok(generalProblems(rec, { diagnosis: "痹证", handoff: "x" }, T0 + MIN).some((p) => p.zh.startsWith("禁用、不能在此采纳")));
});

test("the medicines are checked together: duplicates and daily totals, two NSAIDs, alternatives one at a time, herbs and food", () => {
  const w = walkthrough();
  let r = reviewMeds(w.meds, statesOf(w));
  // the cold remedy's paracetamol, strength unknown, on top of paracetamol: held until verified; its label to be checked
  const dup = r.problems.find((p) => p.id === "possible_duplicate");
  assert.equal(dup.sev, "hold");
  assert.deepEqual(dup.args, ["i:paracetamol"]);
  assert.ok(r.held.includes("m4"));
  assert.ok(r.problems.some((p) => p.id === "verify_label" && p.meds.includes("m4")));
  // over the adult maximum, and the total named
  const over = reviewMeds([med("paracetamol", "a", { status: "current", items: [{ ingredient: "paracetamol", mg: 3000 }] }),
    med("cold_combo", "b", { items: [{ ingredient: "paracetamol", mg: 1500 }] })], {});
  assert.deepEqual(over.problems.find((p) => p.id === "over_max")?.args, ["i:paracetamol", "n:4500", "n:4000"]);
  assert.equal(over.problems.find((p) => p.id === "over_max").sev, "block");
  // two systemic NSAIDs together; but as alternatives (one group) each combination is checked on its own
  const two = reviewMeds([med("ibuprofen", "a", { status: "current" }), med("celecoxib", "b")], {});
  assert.ok(two.problems.some((p) => p.id === "two_nsaids"));
  const alt = reviewMeds([med("ibuprofen", "a", { alt: "A" }), med("celecoxib", "b", { alt: "A" })], {});
  assert.equal(alt.scenarios, 2);
  assert.equal(alt.problems.some((p) => p.id === "two_nsaids"), false);
  // an NSAID proposed with an ARB and a diuretic (the kidneys); with an NSAID allergy, blocked
  const kidney = reviewMeds([med("ibuprofen", "a"), med("valsartan", "b", { status: "current" }), med("hctz", "c", { status: "current" })], {});
  for (const id of ["nsaid_arb", "nsaid_diuretic"]) assert.ok(kidney.problems.some((p) => p.id === id), id);
  r = reviewMeds([med("ibuprofen", "a")], { allergy_nsaid: "present" });
  assert.equal(r.problems.find((p) => p.id === "nsaid_allergy")?.sev, "block");
  assert.ok(r.held.includes("a"));
  // a topical NSAID is not a second systemic one
  assert.equal(reviewMeds([med("ibuprofen", "a", { status: "current" }), med("diclofenac_gel", "b")], {}).problems.some((p) => p.id === "two_nsaids"), false);
  // warfarin with danshen; the Eighteen Incompatibilities (甘草 and 甘遂); food that is also in the formula
  assert.ok(reviewMeds([med("warfarin", "a", { status: "current" }), med("danshen", "b")], {}).problems.some((p) => p.id === "warfarin_danshen"));
  const herbs = reviewMeds([med("duhuo_jisheng", "a"), med("custom", "b", { name: "甘遂末", items: [{ ingredient: "gansui", mg: null }], source: "herbal" })], {});
  assert.deepEqual(herbs.problems.find((p) => p.id === "incompatible")?.args, ["i:gancao", "i:gansui"]);
  assert.ok(herbs.problems.some((p) => p.id === "toxic"));
  const food = reviewMeds([med("food:poria", "a"), med("liuwei_dihuang", "b")], {});
  assert.deepEqual(food.problems.find((p) => p.id === "food_overlap")?.args, ["i:fuling"]);
  // the review says what it does not check
  assert.equal(r.notChecked, K.NOT_CHECKED);
});

test("the cases worth reading: a contradiction at the same site goes to the comparison with what to ask; no case is a basis for treatment", () => {
  const w = walkthrough();
  const s = support(w, { now: T0 + 3 * MIN });
  const cs = s.cases;
  assert.ok(cs.similar.length >= 1 && cs.similar.every((x) => x.match.S >= MIN_S && !x.match.decisive.length));
  const contra = cs.compare.find((x) => x.kind === "contradiction");
  assert.equal(contra.card.id, "xu_keyu");
  assert.deepEqual(contra.findings, ["fixed_pain"]);
  assert.equal(contra.ask, "migratory");
  // the classical options are scholarly only: none of them is an action the plan could hold
  assert.ok(s.scholarly.length > 0);
  for (const o of s.scholarly) assert.equal(K.ACTION[o.id], undefined, o.id);
  // the practitioners, by adjusted mean with κ = 5
  for (const p of cs.practitioners) assert.ok(p.A >= 0 && p.A <= 1 && p.n <= 10, p.who);
  // similarity: same site and agreeing findings score above a case that contradicts them
  const st = statesOf(w);
  const xu = K.CASES.find((c) => c.id === "xu_keyu");
  const m = similarity(st, xu.features, xu.site);
  assert.deepEqual(m.decisive, ["fixed_pain"]);
  assert.ok(m.missing.includes("migratory")); // the case records it, the patient's record does not: ask
  assert.equal(similarity({}, xu.features, xu.site), null); // nothing comparable: abstain
  // a preference re-ranks only above S = 0.55 and never alters the urgent rules (above) or a contraindication
  const neutral = readCases(st, w, [], { prefer: [], preferOn: false });
  const preferred = readCases(st, w, [], { prefer: ["xue_ji"], preferOn: true });
  for (const x of preferred.similar) assert.ok(x.bonus <= PREFER.bonus + 1e-9 && (x.bonus === 0 || x.match.S >= PREFER.min), x.id);
  assert.deepEqual(preferred.neutral.map((x) => x.id), neutral.similar.map((x) => x.id));
});

test("the decision, the follow-up and the next visit: what changed from the initial plan, and what is not suggested again", () => {
  const w = walkthrough();
  const s = support(w, { now: T0 + 3 * MIN });
  noteShown(w, shownItems(s), T0 + 3 * MIN);
  decide(w, { final: [...w.plan.actions, "walking_aid"], verdicts: { walking_aid: { verdict: "accept", reason: "" }, weight: { verdict: "reject", reason: "later" } },
    role: "physician", reviewOn: "2027-01-04", handoff: "药师——核对感冒药的成分与含量" }, T0 + 10 * MIN);
  assert.deepEqual(w.decision.added, ["walking_aid"]);
  assert.deepEqual(w.decision.removed, []);
  assert.equal(stage(w), "decided");
  addFollowUp(w, { on: "2027-01-04", outcome: "better", walk: 900, pain: 3, used: ["walking_aid"], done: ["walking_aid"], note: "" }, T0 + 31 * DAY);
  assert.equal(stage(w), "followed");
  assert.deepEqual(w.completed, ["walking_aid"]);
  const next = nextVisit(w, "cl_demo00003", T0 + 32 * DAY);
  assert.equal(next.visit, 2);
  assert.ok(next.plan.done.includes("walking_aid"));
  // a symptom of the last visit is asked again (the review's E01); a lasting condition would be carried (below)
  assert.equal(next.findings.walk_difficulty, undefined);
  // the medicines current then, still current; the one proposed (the cold remedy), still proposed with its alternatives:
  // nobody has said it was started
  assert.deepEqual(next.meds.map((m) => [m.id, m.status, m.alt]), w.meds.filter((m) => m.status !== "stopped").map((m) => [m.id, m.status, m.alt]));
  assert.ok(next.meds.some((m) => m.status === "proposed"));
  setFinding(next, "walk_difficulty", "present", T0 + 32 * DAY);
  assert.notEqual(support(next, { now: T0 + 32 * DAY }).prompt.pick?.id, "walking_aid");
  assert.deepEqual(validate(next), []);
  assert.ok(w.audit.some((a) => a.what === "decision") && w.audit.some((a) => a.what === "follow-up"));
});

test("identifiers are refused: identity, mobile and landline numbers, e-mail, record numbers and labelled names — and nothing else", () => {
  assert.deepEqual(identifiers("11010519491231002X"), ["resident_id"]);
  assert.deepEqual(identifiers("电话 13812345678"), ["mobile"]);
  assert.deepEqual(identifiers("0731-84822355"), ["landline"]);
  assert.deepEqual(identifiers("write to someone@example.org"), ["email"]);
  assert.deepEqual(identifiers("病历号：A123456"), ["record_number"]);
  assert.deepEqual(identifiers("姓名：张三"), ["name_label"]);
  for (const clean of ["右膝痛6个月，2026-06 起病", "对乙酰氨基酚 1000 mg，每日 2 次", "BMI 26.5，eGFR 72", "外用 NSAID，4周后复诊", "DEMO-62"]) {
    assert.deepEqual(identifiers(clean), [], clean);
  }
  const rec = walkthrough();
  assert.deepEqual(recordIdentifiers(rec), []);
  rec.goalNote = "电话 13812345678";
  assert.deepEqual(recordIdentifiers(rec).map((x) => x.field), ["goalNote"]);
  assert.throws(() => assertDeidentified(rec));
  assert.throws(() => encounterJSON(rec, T0));
});

test("the record exported and read back under a new id, its source recorded; the summary in the page's language", () => {
  const w = walkthrough();
  const s = support(w, { now: T0 + 3 * MIN });
  const text = encounterJSON(w, T0 + 4 * MIN);
  const back = readEncounter(text, "cl_import0001", T0 + 5 * MIN);
  assert.deepEqual(back.problems, []);
  assert.equal(back.rec.id, "cl_import0001");
  assert.equal(back.rec.audit.at(-1).what, "imported");
  assert.match(back.rec.audit.at(-1).detail, /^cl_demo00001 \(taoclin-knee\//);
  assert.deepEqual(readEncounter("{", "cl_x000001", T0).problems, ["json"]);
  assert.deepEqual(readEncounter(JSON.stringify({ format: "other" }), "cl_x000001", T0).problems, ["format"]);
  const tainted = JSON.parse(text);
  tainted.encounter.plan.note = "患者手机 13812345678";
  assert.deepEqual(readEncounter(JSON.stringify(tainted), "cl_x000001", T0).problems, ["identifiers"]);
  const md = encounterMarkdown(w, s, T0 + 4 * MIN);
  assert.match(md, /^# TaoClin · 临床决策支持 — DEMO-62 · 第1次就诊/);
  assert.ok(md.includes("临床决策支持，不是处方") && md.includes("本病例为合成示例。"));
  assert.ok(md.includes("评估助行器（如手杖） — B 0.788, G 0.54, D 0.8, R 0.519, T 0.701"));
  assert.ok(md.includes(K.NOT_CHECKED));
});

test("an item of the plan is always checked, whatever was done before; nothing contraindicated, or held without a handoff, is signed", () => {
  // done at an earlier visit and planned again, now with a fever: contraindicated, not dropped from the list
  const again = patient();
  again.plan.done = ["ia_steroid"];
  again.plan.actions.push("ia_steroid");
  setFinding(again, "fever", "present", T0);
  let s = support(again, { now: T0 });
  assert.equal(tierOf(s, "ia_steroid"), "prohibited");
  assert.deepEqual(s.candidates.find((c) => c.id === "ia_steroid").reasons[0], { zh: "禁忌：{0}", args: ["f:fever"] });
  // not eligible (no clinical diagnosis of osteoarthritis), and two causes each enough: in the plan, both named
  const young = newEncounter({ id: "cl_test00002", now: T0, synthetic: true, patient: "T2" });
  setMeasure(young, "age", 40, T0);
  setMeasure(young, "sex", "female", T0);
  setFinding(young, "allergy_nsaid", "present", T0);
  setFinding(young, "pregnancy", "present", T0);
  screened(young);
  young.plan.actions = ["oral_nsaid", "topical_nsaid"];
  s = support(young, { now: T0 });
  const oral = s.candidates.find((c) => c.id === "oral_nsaid");
  assert.equal(oral.tier, "prohibited");
  assert.deepEqual([...oral.reasons[0].args].sort(), ["f:allergy_nsaid", "f:pregnancy"]);
  assert.ok(!message(oral.reasons[0].zh, oral.reasons[0].args).includes("{0}"));
  assert.equal(tierOf(s, "topical_nsaid"), "prohibited");
  // in the plan though the pathway's conditions for it are not met: optional, the physician's to decide
  const lean = patient(); // BMI 22
  lean.plan.actions.push("weight");
  s = support(lean, { now: T0 });
  assert.equal(tierOf(s, "weight"), "optional");
  assert.ok(s.candidates.find((c) => c.id === "weight").reasons.some((r) => r.zh === "此患者不符合该项目的适用条件，由医师决定"));
  // signing: refused with a contraindicated item in the final plan, the record left unsigned
  freeze(young, T0 + MIN);
  const bad = { final: ["oral_nsaid"], verdicts: {}, role: "physician", reviewOn: "", handoff: "药师——核对" };
  assert.deepEqual(signProblems(young, bad, T0 + 2 * MIN), [{ zh: "禁用、不能在此采纳：{0}。若禁忌的依据有误，请先修改事实。", args: ["a:oral_nsaid"] }]);
  assert.throws(() => sign(young, bad, T0 + 2 * MIN), /not signed/);
  assert.equal(young.decision, null);
  // an item on hold (an oral NSAID, its kidneys and stomach unknown): signed only with a handoff
  const held = patient();
  held.plan.actions.push("oral_nsaid");
  freeze(held, T0 + MIN);
  const d = { final: [...held.plan.actions], verdicts: {}, role: "physician", reviewOn: "", handoff: "" };
  assert.deepEqual(signProblems(held, d, T0 + 2 * MIN).map((p) => p.args), [["a:oral_nsaid"]]);
  assert.throws(() => sign(held, d, T0 + 2 * MIN));
  sign(held, { ...d, handoff: "医师——下次询问肾功能与胃病史" }, T0 + 2 * MIN);
  assert.deepEqual(held.decision.final, d.final);
  // an urgent finding: a handoff, whatever the plan
  const urgent = walkthrough();
  setFinding(urgent, "hot_joint", "present", T0 + 3 * MIN);
  setFinding(urgent, "swelling", "present", T0 + 3 * MIN);
  // (and the demo's cold remedy, proposed and on hold for its unverified strength, needs it too)
  assert.deepEqual(signProblems(urgent, { final: [], handoff: "" }, T0 + 4 * MIN).map((p) => p.zh), ["急症优先：常规方案暂停", "急症：须填写交接"]);
  // the review's A03: a handoff never approves paused care — routine items stay out of the signed plan, kept as paused
  assert.deepEqual(signProblems(urgent, { final: ["exercise"], handoff: "已交接急诊" }, T0 + 4 * MIN).map((p) => p.zh),
    ["急症优先：常规方案暂停", "最终计划不能包含：{0}。这些项目保留在记录中，风险排除后重新评估。"]);
  sign(urgent, { final: [], verdicts: {}, role: "physician", reviewOn: "", handoff: "已交接急诊" }, T0 + 5 * MIN);
  assert.deepEqual(urgent.decision.final, []);
  assert.ok(urgent.decision.paused.includes("a:exercise") && urgent.decision.paused.includes("m:m4"), urgent.decision.paused.join(" "));
  assert.deepEqual(validate(urgent), []);
  // a rule of either-or parts not yet ruled out asks the findings it reads (septic arthritis, a tumour)
  const fresh = support(newEncounter({ id: "cl_test00003", now: T0, synthetic: true, patient: "T3" }), { now: T0 });
  assert.ok(fresh.urgent.pending.length >= 2);
  for (const u of fresh.urgent.pending) assert.ok(u.waits.length > 0, u.id);
});

test("the medicines: every combination of the alternatives, one entry's repeated ingredient, the allergy before a topical NSAID", () => {
  // four groups of two: sixteen combinations, each checked — the second member of the first group too
  const groups = [med("diclofenac_gel", "a1", { alt: "A" }), med("ibuprofen", "a2", { alt: "A" }), med("paracetamol", "b1", { alt: "B" }),
    med("tramadol", "b2", { alt: "B" }), med("omeprazole", "c1", { alt: "C" }), med("glucosamine", "c2", { alt: "C" }),
    med("valsartan", "d1", { alt: "D" }), med("benazepril", "d2", { alt: "D" })];
  let r = reviewMeds(groups, { allergy_nsaid: "present" });
  assert.equal(r.scenarios, 16);
  assert.equal(r.together, 0);
  for (const id of ["a1", "a2"]) assert.ok(r.problems.some((p) => p.id === "nsaid_allergy" && p.meds.includes(id)), id);
  // past the bound, everything together: stricter, never laxer, and said
  const many = Array.from({ length: 9 }, (_, i) => [med("paracetamol", `p${i}a`, { alt: `G${i}` }), med("glucosamine", `p${i}b`, { alt: `G${i}` })]).flat();
  r = reviewMeds(many, {});
  assert.ok(2 ** 9 > MAX_SCENARIOS);
  assert.equal(r.together, 2 ** 9);
  assert.equal(r.scenarios, 1);
  assert.ok(r.problems.some((p) => p.id === "possible_duplicate"));
  // one entry listing an ingredient twice: its amounts summed, and it no duplicate of itself
  r = reviewMeds([med("custom", "x", { name: "自配", source: "self", items: [{ ingredient: "paracetamol", mg: 500 }, { ingredient: "paracetamol", mg: 3800 }] })], {});
  assert.deepEqual(r.problems.find((p) => p.id === "over_max")?.args, ["i:paracetamol", "n:4300", "n:4000"]);
  assert.equal(r.problems.some((p) => p.id === "duplicate" || p.id === "possible_duplicate"), false);
  // an NSAID proposed for the skin while the allergy is not known: held until it is (a man here: no pregnancy to ask)
  for (const state of [null, "unknown", "conflicting"]) {
    r = reviewMeds([med("diclofenac_gel", "g")], state ? { allergy_nsaid: state, female: "absent" } : { female: "absent" });
    assert.deepEqual(r.problems.find((p) => p.id === "prerequisites")?.args, ["f:allergy_nsaid"], String(state));
  }
  assert.equal(reviewMeds([med("diclofenac_gel", "g")], { allergy_nsaid: "absent", female: "absent" }).problems.some((p) => p.id === "prerequisites"), false);
  // a woman of 32 with a pregnancy not known: the gel and the patch held too, as an NSAID by mouth is (the review's C03)
  for (const product of ["diclofenac_gel", "flurbiprofen_patch"]) {
    r = reviewMeds([med(product, "g")], { allergy_nsaid: "absent", female: "present", age_56: "absent" });
    assert.deepEqual(r.problems.find((p) => p.id === "prerequisites")?.args, ["f:pregnancy"], product);
  }
  assert.equal(reviewMeds([med("diclofenac_gel", "g")], { allergy_nsaid: "absent", female: "present", age_56: "absent", pregnancy: "absent" }).problems.some((p) => p.id === "prerequisites"), false);
});

test("nothing identifying anywhere in a record: every string and key of it, and an import refused whole when it is not sound", () => {
  // the patterns, both ways: full-width, spaced, bracketed, labelled without a colon — and ordinary clinical text
  for (const t of ["(010) 62751234", "010 6275 1234", "01062751234", "Tel 021 6404 1990", "021－64041990", "１３８００１３８０００", "110101 19900307 123X",
    "姓名 张三", "患者姓名为张三", "病历号为A123456", "住院号是 20261204", "Surname: Li", "0912-345-678", "A123456789", "病歷號：A20261204"]) {
    assert.ok(identifiers(t).length, t);
  }
  for (const t of ["Medical record reviewed: no prior NSAID use", "medical record shows OA", "Brand name: Voltaren gel", "Product name: Y", "接种 mRNA-1273 疫苗",
    "患者姓名不详", "请勿填写姓名、身份证号", "2026-10-04 09:30", "布洛芬 400 mg tid", "eGFR 58 mL/min/1.73m²", "taoclin-knee/2026-12-04"]) {
    assert.deepEqual(identifiers(t), [], t);
  }
  // anywhere in the record: an audit entry, as an old pseudonym change once wrote; a key
  const w = walkthrough();
  assert.deepEqual(recordIdentifiers(w), []);
  w.audit.push({ at: T0, what: "patient", detail: "DEMO-62 → 13800138000" });
  assert.deepEqual(recordIdentifiers(w).map((x) => x.kinds), [["mobile"]]);
  assert.throws(() => encounterJSON(w, T0), /identifiers/);
  // an import: refused for an identifier anywhere, a name as the patient, or a record the page cannot read whole
  const good = JSON.parse(encounterJSON(walkthrough(), T0));
  const hostile = [
    (x) => { x.encounter.patient = "张三"; },
    (x) => { x.encounter.episode = "a@b.cn"; },
    (x) => { x.encounter.plan.snapshot.findings.fever = { state: "absent", at: "", known: T0, note: "住院号：A20261204" }; },
    (x) => { x.encounter.decision = { verdicts: { "13900139000": { verdict: "accept", reason: "" } } }; },
    (x) => { delete x.encounter.plan.done; },
    (x) => { x.encounter.plan.snapshot = null; },
    (x) => { x.encounter.meds[0].items = "paracetamol"; },
    (x) => { x.encounter.followups = [{ at: T0 }]; },
  ];
  hostile.forEach((f, i) => {
    const x = structuredClone(good);
    f(x);
    assert.equal(readEncounter(JSON.stringify(x), "cl_imported01", T0).rec, null, String(i));
  });
  // the file's own version word is checked before the audit repeats it
  const odd = structuredClone(good);
  odd.knowledge = "电话13900139000";
  const got = readEncounter(JSON.stringify(odd), "cl_imported02", T0).rec;
  assert.ok(got && got.audit.at(-1).detail.endsWith("(?)"));
  assert.deepEqual(recordIdentifiers(got), []);
});

test("the candidates to click: the pathway's medicines and their products, the formulas of the supported pattern, the cases — each checked as if proposed", () => {
  const w = walkthrough();
  let rx = recommend(w, support(w, { now: T0 + 3 * MIN }));
  assert.deepEqual(rx.drugs.map((d) => [d.id, d.tier]), [["topical_nsaid", "optional"], ["oral_nsaid", "pending"], ["ia_steroid", "optional"]]);
  assert.deepEqual(rx.drugs[0].products.map((p) => [p.id, p.standing]), [["diclofenac_gel", "optional"], ["flurbiprofen_patch", "optional"]]);
  // 痛痹 supported (worse in the cold, fixed pain, a pale tongue): its two formulas; 乌头汤 as its source gives it (raw
  // 川乌 boiled in honey) is a toxic medicinal for the pharmacist, so on hold, and after what nothing holds
  assert.deepEqual(rx.formulas.map((f) => [f.id, f.pattern, f.standing]), [["juanbi_tang", "cold", "optional"], ["wutou_tang", "cold", "pending"]]);
  const wutou = rx.formulas[1];
  for (const id of ["toxic", "aconite", "ephedra_htn", "licorice_htn", "licorice_diuretic"]) assert.ok(wutou.problems.some((p) => p.id === id), id); // her pressure, her thiazide
  assert.deepEqual(wutou.fit, ["worse_cold"]);
  assert.ok(rx.cases.some((c) => c.kind === "similar") && rx.cases.some((c) => c.kind === "compare" && c.ask));
  // an NSAID allergy: the pathway's NSAIDs contraindicated, their products too
  const allergic = walkthrough();
  setFinding(allergic, "allergy_nsaid", "present", T0 + 3 * MIN);
  rx = recommend(allergic, support(allergic, { now: T0 + 4 * MIN }));
  assert.equal(rx.drugs.find((d) => d.id === "topical_nsaid").tier, "prohibited");
  assert.ok(rx.drugs.find((d) => d.id === "topical_nsaid").products.every((p) => p.standing === "prohibited"));
  // a woman of 40, 痛痹: a formula waits until a pregnancy is ruled out; in pregnancy, it is held; with heart disease, ephedra is held
  const young = patient();
  setMeasure(young, "age", 40, T0);
  setMeasure(young, "sex", "female", T0);
  setFinding(young, "pregnancy", "unknown", T0); // asked of a man before; a woman's not yet
  setFinding(young, "oa_established", "present", T0);
  for (const id of ["worse_cold", "fixed_pain", "tongue_pale", "meds_reconciled"]) setFinding(young, id, "present", T0);
  rx = recommend(young, support(young, { now: T0 }));
  // pregnancy is on the universal screen: unanswered, the screen is not complete and nothing is offered (gate.js)
  assert.deepEqual([rx.formulas, rx.drugs, rx.unresolved], [[], [], "screen"]);
  setFinding(young, "pregnancy", "present", T0);
  rx = recommend(young, support(young, { now: T0 }));
  assert.ok(rx.formulas.every((f) => f.problems.some((p) => p.id === "herbal_pregnancy")));
  setFinding(young, "pregnancy", "absent", T0);
  setFinding(young, "cv_disease", "present", T0);
  rx = recommend(young, support(young, { now: T0 }));
  assert.equal(rx.formulas.find((f) => f.id === "wutou_tang").standing, "pending");
  assert.equal(rx.formulas.find((f) => f.id === "juanbi_tang").standing, "optional");
  // nothing while something urgent is met; nothing while cold and heat signs contradict, or too little is observed
  const urgent = walkthrough();
  setFinding(urgent, "hot_joint", "present", T0 + 3 * MIN);
  setFinding(urgent, "swelling", "present", T0 + 3 * MIN);
  rx = recommend(urgent, support(urgent, { now: T0 + 4 * MIN }));
  assert.deepEqual([rx.formulas.length, rx.cases.length, rx.unresolved], [0, 0, "urgent"]);
  const clash = walkthrough();
  for (const id of ["tongue_red_yellow", "pulse_rapid", "pulse_tight"]) setFinding(clash, id, "present", T0 + 3 * MIN);
  rx = recommend(clash, support(clash, { now: T0 + 4 * MIN }));
  assert.deepEqual([rx.formulas.length, rx.unresolved], [0, "none"]); // each pattern now has findings against it
  rx = recommend(patient(), support(patient(), { now: T0 }));
  assert.deepEqual([rx.formulas.length, rx.unresolved], [0, "few"]);
  // a selection is a proposal with no amount; every formula's product, medicinals, patterns, book and cautions are the tables'
  assert.ok(medFrom("wutou_tang", "x", T0).items.every((i) => i.mg === null) && medFrom("wutou_tang", "x", T0).status === "proposed");
  for (const f of K.FORMULAS) {
    assert.ok(K.PRODUCT[f.product]?.formula, f.id);
    for (const i of K.PRODUCT[f.product].items) assert.ok(K.INGREDIENTS[i], `${f.id}: ${i}`);
    for (const p of f.patterns) assert.ok(K.PATTERNS.some((x) => x.id === p), `${f.id}: ${p}`);
    assert.ok(K.BOOKS[f.book] && f.pid.startsWith(`${f.book}.`), f.id);
    for (const k of [...f.cautions]) assert.ok(K.CAUTIONS[k], `${f.id}: ${k}`);
    for (const id of f.fit) assert.ok(K.FINDING[id], `${f.id}: ${id}`);
  }
});

test("what the second review found: nothing to pick while urgent or lapsed; a selection signed only as the review allows; no shortcut past pregnancy", () => {
  // while something urgent is met, no medicine to pick either (only the urgent step)
  const urgent = walkthrough();
  setFinding(urgent, "calf_swelling", "present", T0 + 3 * MIN);
  assert.deepEqual(recommend(urgent, support(urgent, { now: T0 + 4 * MIN })).drugs, []);
  // past the tables' review date, every candidate is held, with why
  const late = walkthrough();
  let rx = recommend(late, support(late, { now: LAPSES + DAY }));
  assert.ok(rx.lapsed && [...rx.formulas, ...rx.drugs.flatMap((d) => d.products)].every((x) => x.standing !== "optional" && x.problems.some((p) => p.id === "lapsed")));
  // a selection is not counted against itself, and the patient's own entry is theirs, not a selection
  const w = walkthrough();
  w.meds.push(Object.assign(medFrom("juanbi_tang", "sel_juanbi", T0), { status: "proposed" }));
  w.meds.push(Object.assign(medFrom("diclofenac_gel", "m9", T0), { status: "current" }));
  rx = recommend(w, support(w, { now: T0 + 3 * MIN }));
  const juanbi = rx.formulas.find((f) => f.id === "juanbi_tang");
  assert.deepEqual([juanbi.selected, juanbi.entered, juanbi.standing, juanbi.problems.some((p) => /duplicate/.test(p.id))], [true, "", "optional", false]);
  const gel = rx.drugs.find((d) => d.id === "topical_nsaid").products.find((p) => p.id === "diclofenac_gel");
  assert.deepEqual([gel.selected, gel.entered], [false, "current"]);
  // a proposed medicine the review blocks is not signed; one it holds needs a handoff
  const allergic = patient();
  setFinding(allergic, "allergy_nsaid", "present", T0);
  allergic.meds.push(medFrom("ibuprofen", "sel_ibu", T0));
  freeze(allergic, T0 + MIN);
  assert.deepEqual(signProblems(allergic, { final: allergic.plan.actions, handoff: "药师——核对" }, T0 + 2 * MIN),
    [{ zh: "禁用、不能在此采纳：{0}。若禁忌的依据有误，请先修改事实。", args: ["p:ibuprofen"] }]);
  assert.equal(message("禁用、不能在此采纳：{0}。若禁忌的依据有误，请先修改事实。", ["p:ibuprofen"]).includes("布洛芬"), true);
  // a formula is one by what it is: entered as self-bought, or a custom entry with aconite, it is still held in pregnancy;
  // a woman whose age is not recorded may be pregnant
  const pregnant = patient();
  setMeasure(pregnant, "sex", "female", T0);
  setFinding(pregnant, "pregnancy", "present", T0);
  const r1 = reviewMeds([med("duhuo_jisheng", "a", { source: "self" }), med("custom", "b", { name: "自配", source: "self", items: [{ ingredient: "fuzi", mg: null }] })], statesOf(pregnant));
  assert.deepEqual(r1.problems.find((p) => p.id === "herbal_pregnancy")?.meds, ["a", "b"]);
  const unknownAge = newEncounter({ id: "cl_test00009", now: T0, synthetic: true, patient: "T9" });
  setMeasure(unknownAge, "sex", "female", T0);
  assert.deepEqual(reviewMeds([med("juanbi_tang", "a")], statesOf(unknownAge)).problems.find((p) => p.id === "prerequisites")?.args, ["f:pregnancy"]);
});

test("the recommended plan: the pathway's items and the reminder, the first-line medicine, the formula with its recorded amounts, what to verify, recovered cases", () => {
  // the demo in the quick mode: no initial plan of the clinician's own
  const q = demoEncounter("cl_demo00002", T0);
  q.plan.actions = [];
  freeze(q, T0 + MIN);
  setFinding(q, "hot_joint", "absent", T0 + 2 * MIN);
  setFinding(q, "walk_difficulty", "present", T0 + 2 * MIN);
  let s = support(q, { now: T0 + 3 * MIN });
  let plan = draftPlan(q, s, recommend(q, s));
  assert.deepEqual(plan.actions, ["education", "exercise", "weight", "review", "walking_aid"]);
  assert.equal(plan.prompt, "walking_aid");
  assert.deepEqual(plan.products, [{ product: "diclofenac_gel", action: "topical_nsaid" }]);
  assert.equal(plan.formula?.id, "juanbi_tang");
  assert.ok(plan.formula.dosage.length && plan.formula.dosage.some(([, t]) => t.includes("一錢半")));
  assert.ok(plan.cases.length && plan.cases.every((x) => x.card.outcome === "recovered" && !x.card.flags.length));
  // the references are recoveries; the similar cases' outcomes, every one, are counted beside them (the denominator)
  const similar = recommend(q, s).cases.filter((x) => x.kind === "similar");
  assert.deepEqual(plan.outcomes, { n: similar.length, recovered: similar.filter((x) => x.card.outcome === "recovered").length,
    other: similar.filter((x) => x.card.outcome === "died").length, unknown: 0 });
  // little known yet: an urgent rule not yet ruled out first — no routine plan, nothing to adopt, only its questions
  const thin = newEncounter({ id: "cl_test00010", now: T0, synthetic: true, patient: "T10" });
  setMeasure(thin, "age", 64, T0);
  setFinding(thin, "activity_pain", "present", T0);
  freeze(thin, T0 + MIN);
  s = support(thin, { now: T0 + 2 * MIN });
  plan = draftPlan(thin, s, recommend(thin, s));
  assert.ok(plan.waiting.includes("septic") && plan.ask.includes("hot_joint"), plan.waiting.join(" "));
  assert.ok(!plan.urgent && !plan.actions.length && !plan.products.length && !plan.formula && !plan.cases.length);
  // ruled out: then the universal screen (gate.js), asked before anything routine
  for (const id of plan.ask) setFinding(thin, id, "absent", T0 + 2 * MIN);
  s = support(thin, { now: T0 + 3 * MIN });
  plan = draftPlan(thin, s, recommend(thin, s));
  assert.deepEqual([plan.waiting, plan.why, plan.actions], [[], "screen", []]);
  assert.ok(U.FLAG_IDS.every((id) => plan.ask.includes(id) || thin.findings[id]), plan.ask.join(" "));
  // the screen answered: what the diagnosis waits on is asked in place
  for (const id of plan.ask) setFinding(thin, id, "absent", T0 + 3 * MIN);
  s = support(thin, { now: T0 + 3 * MIN });
  plan = draftPlan(thin, s, recommend(thin, s));
  assert.deepEqual(plan.waiting, []);
  assert.ok(plan.ask.includes("morning_stiff_long") && plan.verify.length, plan.ask.join(" "));
  // something urgent: no routine plan at all
  const urgent = walkthrough();
  setFinding(urgent, "calf_swelling", "present", T0 + 3 * MIN);
  s = support(urgent, { now: T0 + 4 * MIN });
  assert.deepEqual(draftPlan(urgent, s, recommend(urgent, s)), { urgent: true, waiting: [], actions: [], prompt: "", products: [], formula: null, verify: [], ask: [], cases: [], why: "urgent",
    outcomes: { n: 0, recovered: 0, other: 0, unknown: 0 } });
});

test("the recommended plan drafts one NSAID and one formula at most: the one already selected, none beside the patient's or the clinician's own", () => {
  const base = () => {
    const q = demoEncounter("cl_demo00003", T0);
    q.plan.actions = [];
    freeze(q, T0 + MIN);
    setFinding(q, "hot_joint", "absent", T0 + 2 * MIN);
    setFinding(q, "walk_difficulty", "present", T0 + 2 * MIN);
    return q;
  };
  const draft = (q) => { const s = support(q, { now: T0 + 3 * MIN }); return draftPlan(q, s, recommend(q, s)); };
  const add = (q, product, id, status = "proposed") => { const m = medFrom(product, id, T0 + 2 * MIN); m.status = status; q.meds.push(m); };
  // the clinician's own topical NSAID: no second one drafted (the review's duplicate check covers oral use only)
  let q = base();
  add(q, "diclofenac_gel", "m_own1");
  assert.deepEqual(draft(q).products, []);
  // an oral NSAID the patient takes, or one selected: none either
  q = base();
  add(q, "ibuprofen", "m_own2", "current");
  assert.deepEqual(draft(q).products, []);
  q = base();
  add(q, "celecoxib", `${SELECTED}x1`);
  assert.deepEqual(draft(q).products, []);
  // a topical one selected from the candidates: that one, not another
  q = base();
  add(q, "flurbiprofen_patch", `${SELECTED}x2`);
  assert.deepEqual(draft(q).products, [{ product: "flurbiprofen_patch", action: "topical_nsaid" }]);
  // a formula selected: that one; one selected that the review holds (乌头汤's raw aconite, for the pharmacist): none
  // beside it; a formula of the clinician's own: none either
  q = base();
  add(q, "juanbi_tang", `${SELECTED}x3`);
  assert.equal(draft(q).formula?.id, "juanbi_tang");
  q = base();
  add(q, "wutou_tang", `${SELECTED}x4`);
  assert.equal(draft(q).formula, null);
  q = base();
  add(q, "juanbi_tang", "m_own3");
  assert.equal(draft(q).formula, null);
});

test("an answer that gives a dose is caught in Chinese numerals too, and in the page's other languages; the source's own amounts, lab values and everyday words not", () => {
  const ctx = { formulas: [{ recordedAmounts: "當歸（一錢半）　芍藥（一錢半）　生薑三片" }] };
  for (const t of ["当归约合现代五克", "可用当归十克", "每次两片，每日两次", "黄芪三钱", "每次1片", "当归 6 g", "1 gram", "400 milligrams", "400 мг", "10 единиц",
    "200ミリグラム", "２錠", "10 units", "1000 IU", "two tablets", "2 g/d", "10 mg/kg", "٤٠٠ ملغ", "400 מ\"ג", "400 มก.", "400 मिलीग्राम", "2 viên", "3정"]) assert.ok(doses(t, ctx).length, t);
  for (const t of ["一两个月后复诊", "两三天", "逐一克服困难", "减重五千克", "原书用當歸一錢半", "生薑三片", "疼痛评分7分", "水一升", "eGFR 60 mL/min", "肌酐 1.2 mg/dL",
    "血糖 7 mmol/L", "3정도", "4 groups", "NEWS2 7", "SpO2 95%", "3 ملاحظات", "2 еды"]) assert.deepEqual(doses(t, ctx), [], t);
});

test("the amounts the sources record — each formula's and each case's treatment — are the corpus's own text", () => {
  const want = new Set([...K.FORMULAS.flatMap((f) => f.dosage.map(([pid]) => pid)), ...K.CASES.map((c) => c.cluster[0])]);
  const text = new Map();
  for (const line of zlib.gunzipSync(fs.readFileSync(new URL("corpus/web/passages.jsonl.gz", ROOT))).toString("utf8").split("\n")) {
    const m = /"id": ?"([^"]+)"/.exec(line);
    if (m && want.has(m[1])) text.set(m[1], JSON.parse(line).text.replace(/\s+/g, ""));
  }
  const strip = (t) => t.replace(/\s+/g, "");
  for (const f of K.FORMULAS) {
    assert.ok(f.dosage.length, f.id);
    for (const [pid, t] of f.dosage) assert.ok(text.get(pid)?.includes(strip(t)), `${f.id}: 「${t}」 not in ${pid}`);
  }
  for (const c of K.CASES) assert.ok(c.regimen && text.get(c.cluster[0])?.includes(strip(c.regimen)), `${c.id}: 「${c.regimen}」 not in ${c.cluster[0]}`);
});

test("every formula's composition is the source's: each medicinal named in the passage it is taken from", () => {
  // the corpus writes the medicinals in their traditional (and sometimes variant) forms
  const ALIAS = {
    fangfeng: ["防風"], danggui: ["當歸"], fuling: ["茯苓"], qinjiao: ["秦艽", "秦芃"], shaoyao: ["芍藥", "白芍"], huangqin: ["黃芩", "黄芩"], duhuo: ["獨活"],
    rougui: ["桂心", "肉桂"], xingren: ["杏仁"], gancao: ["甘草"], mahuang: ["麻黃", "麻黄"], huangqi: ["黃耆", "黄耆", "黃芪", "黄芪", "黄氐", "黃（"],
    shengchuanwu: ["川烏"], fengmi: ["蜜"], qianghuo: ["羌活"], jianghuang: ["薑黃"], yiyiren: ["薏苡仁"], cangzhu: ["蒼朮"], sangbaipi: ["桑白皮"],
    chuanxiong: ["川芎", "芎藭"], zhimu: ["知母", "知毋"], shigao: ["石膏"], jingmi: ["粳米"], guizhi: ["桂枝", "桂（"], sangjisheng: ["寄生"],
    duzhong: ["杜仲"], niuxi: ["牛膝"], xixin: ["細辛"], dihuang: ["地黄", "地黃"], renshen: ["人參"], baizhu: ["白术", "白朮"], shudihuang: ["熟地"],
    fuzi: ["附子"], shanzhuyu: ["山萸", "山茱萸"], shanyao: ["山藥"], zexie: ["澤瀉"], mudanpi: ["丹皮"], xuduan: ["續斷"],
  };
  const want = new Set(K.FORMULAS.flatMap((f) => f.composition));
  const text = new Map();
  for (const line of zlib.gunzipSync(fs.readFileSync(new URL("corpus/web/passages.jsonl.gz", ROOT))).toString("utf8").split("\n")) {
    const m = /"id": ?"([^"]+)"/.exec(line);
    if (m && want.has(m[1])) text.set(m[1], JSON.parse(line).text.replace(/\s+/g, ""));
  }
  for (const f of K.FORMULAS) {
    const body = f.composition.map((pid) => { assert.ok(text.has(pid), `no passage ${pid}`); return text.get(pid); }).join("|");
    for (const i of K.PRODUCT[f.product].items) assert.ok((ALIAS[i] || []).some((a) => body.includes(a)), `${f.id}: ${i} not in ${f.composition.join(" ")}`);
  }
});

test("the assistant's part: an intake kept only where it is the form's, an explanation given the support's output and none of the patient's words", () => {
  const ask = intakeMessages("左膝痛");
  assert.ok(ask.system.includes("walk_difficulty:") && !ask.system.includes("age_45:") && ask.text === "左膝痛");
  const got = parseIntake("```json\n" + JSON.stringify({ findings: { walk_difficulty: "present", age_45: "present", nosuch: "present", fever: "maybe" },
    age: 300, sex: "x", bmi: 26.5, goals: ["walk", "fly", "walk"], meds: [{ product: "valsartan", status: "current" }, { product: "nosuch", status: "current" },
      { product: "valsartan", status: "proposed" }], unmatched: ["想去市场", 3] }) + "\n```");
  assert.deepEqual(got, { findings: [{ id: "walk_difficulty", state: "present" }], age: null, sex: null, bmi: 26.5, goals: ["walk"],
    meds: [{ product: "valsartan", status: "current" }], unmatched: ["想去市场"] });
  assert.equal(parseIntake("no answer"), null);
  // a proposal is never the intake's, nor a name of a property; a value is rounded before it is held to the form's range
  const odd = parseIntake(JSON.stringify({ findings: {}, age: 119.96, bmi: 9.97, meds: [{ product: "toString", status: "current" }, { product: "ibuprofen", status: "proposed" }] }));
  assert.deepEqual([odd.age, odd.bmi, odd.meds], [null, null, []]);
  // the explanation's context: what the support showed and its sources — not the patient's own words, not the plan's note
  const w = walkthrough();
  const s = support(w, { now: T0 + 3 * MIN });
  const rx = recommend(w, s);
  const ctx = explainContext(w, s, rx);
  const sent = JSON.stringify(explainMessages("为什么提示助行器评估？", ctx));
  assert.ok(!sent.includes(w.goalNote) && !sent.includes(w.plan.note));
  assert.equal(ctx.reminder.id, "walking_aid");
  assert.deepEqual(ctx.formulas.map((f) => f.id), ["juanbi_tang", "wutou_tang"]);
  assert.ok(ctx.sources.ng226 && ctx.sources["jc_o038.02104"]);
  assert.deepEqual(identifiers(sent), []);
  // an answer: only the sources it was given, and what the support did not show named back
  const a = parseExplain(JSON.stringify({ answer: "因为步行困难。也有人用曲马多，或乌头汤。", cites: ["ng226", "invented", "__proto__", "constructor"] }), ctx, w, rx);
  assert.deepEqual(a.cites, ["ng226"]);
  assert.ok(a.offList.includes("p:tramadol") && !a.offList.some((x) => x.includes("wutou")), a.offList.join(" "));
  assert.deepEqual(a.doses, []);
  assert.equal(parseExplain("plain words, no JSON", ctx, w, rx).text, "plain words, no JSON");
  // the longest name first (大防风汤 is not also 防风汤); letters in any case; a dose the support did not give is caught
  assert.deepEqual(parseExplain(JSON.stringify({ answer: "薛己用大防风汤。" }), ctx, w, rx).offList, ["p:dafangfeng_tang"]);
  assert.ok(parseExplain(JSON.stringify({ answer: "Some would add TRAMADOL." }), ctx, w, rx).offList.includes("i:tramadol"));
  // the amounts, and how often (the review's F03); not a score, nor a laboratory value
  assert.deepEqual(parseExplain(JSON.stringify({ answer: "制川乌 6 g，布洛芬 400 mg 每日三次；疼痛 3分；eGFR<60 mL/min" }), ctx, w, rx).doses, ["6g", "400mg", "每日三次"]);
});

test("the gate: an endpoint approved as it is now, never the relay by approval or by its address, over HTTPS, and never text with an identifier", async () => {
  const mem = new Map();
  globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  setRelay({ url: "https://relay.example", ok: true, model: "Tao-R1", models: ["Tao-R1"], logs: false });
  // the site's own Tao-R1 turned off (ADR 0056): what is left is the approval
  useSiteModel(null, false);
  const hospital = { id: "custom-h", label: "Hospital", format: "openai", base_url: "https://llm.hospital.example/v1", model: "clin-1" };
  const settings = { ...loadSettings({}), provider: RELAY_ID, customProviders: [hospital, { id: "custom-plain", label: "Plain", format: "openai", base_url: "http://llm.example/v1", model: "m" }] };
  const list = approvable(settings);
  assert.deepEqual(list.map((p) => p.id), ["custom-h"]); // not the relay, not plain HTTP; the presets want keys
  assert.ok(!list.some((p) => isRelay(p, settings)));
  // the relay by its address, and an address that is no URL: neither is approvable
  const sneaky = { ...settings, customProviders: [...settings.customProviders, { id: "custom-r", label: "R", format: "openai", base_url: "https://relay.example/v1", model: "x" },
    { id: "custom-bad", label: "Bad", format: "openai", base_url: "https://llm hospital.example/v1", model: "y" }] };
  assert.deepEqual(approvable(sneaky).map((p) => p.id), ["custom-h"]);
  assert.throws(() => approve(null, { ...list[0], relay: true }, T0), /relay/);
  assert.equal(approvedProvider(settings, null), null);
  await assert.rejects(askClinicalModel({ settings, user: null, system: "s", text: "左膝痛" }), (e) => e.code === "not_approved");
  approve(null, list[0], T0);
  assert.equal(approvedProvider(settings, null)?.id, "custom-h");
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: init.body });
    return new Response(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content: "{\"answer\":\"ok\"}" }, finish_reason: "stop" }] }), { headers: { "content-type": "application/json" } });
  };
  try {
    await assert.rejects(askClinicalModel({ settings, user: null, system: "s", text: "电话 13812345678，左膝痛" }), (e) => e.code === "identifiers");
    assert.equal(calls.length, 0);
    const r = await askClinicalModel({ settings, user: null, system: "s", text: "左膝痛" });
    assert.deepEqual([calls.length, calls[0].url, r.host, r.text], [1, "https://llm.hospital.example/v1/chat/completions", "llm.hospital.example", "{\"answer\":\"ok\"}"]);
    // straight to the approved endpoint, even where the page routes its chat through a server
    await askClinicalModel({ settings: { ...settings, route: "proxy", serverUrl: "http://192.168.1.20:8765" }, user: null, system: "s", text: "左膝痛" });
    assert.equal(calls[1].url, "https://llm.hospital.example/v1/chat/completions");
  } finally {
    globalThis.fetch = realFetch;
  }
  // the approval is bound to the address and the model, and is this person's
  assert.equal(approvedProvider({ ...settings, customProviders: [{ ...hospital, model: "clin-2" }] }, null), null);
  assert.equal(approvedProvider({ ...settings, customProviders: [{ ...hospital, base_url: "https://other.example/v1" }] }, null), null);
  assert.equal(approvedProvider(settings, "someone_else"), null);
  revoke(null);
  assert.equal(approvedProvider(settings, null), null);
  setRelay(null);
  delete globalThis.localStorage;
});

test("Tao-R1 by default (ADR 0056): the site's own model with nothing to set up, an approved endpoint first, one switch off; its pass and one question per message, nothing of them elsewhere; identifiers refused", async () => {
  const mem = new Map();
  globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const hospital = { id: "custom-h", label: "Hospital", format: "openai", base_url: "https://llm.hospital.example/v1", model: "clin-1" };
  const settings = { ...loadSettings({}), provider: RELAY_ID, customProviders: [hospital] };
  // no relay, a relay down, or one without Tao-R1: none, and the clinic answers by its rules
  assert.equal(siteModel(settings, null), null);
  setRelay({ url: "https://relay.example", ok: false, model: "Tao-R1", models: ["Tao-R1"], logs: false });
  assert.equal(siteModel(settings, null), null);
  setRelay({ url: "https://relay.example", ok: true, model: "Other-1", models: ["Other-1"], logs: false });
  assert.equal(siteModel(settings, null), null);
  // the site has it: Tao-R1, whatever model of the relay the chat was set to
  setRelay({ url: "https://relay.example", ok: true, model: "Tao-R1", models: ["Tao-R1", "GPT-6 Luna"], default: "Tao-R1", logs: true });
  const site = siteModel({ ...settings, models: { [RELAY_ID]: "GPT-6 Luna" } }, null);
  assert.deepEqual([site?.id, site?.model, site?.site, site?.baseUrl], [RELAY_ID, "Tao-R1", true, "https://relay.example/v1"]);
  assert.equal(clinicalProvider(settings, null)?.model, "Tao-R1");
  // still never approvable, nor an endpoint at its address
  assert.ok(!approvable(settings).some((p) => isRelay(p, settings)));
  assert.throws(() => approve(null, { ...site, relay: true }, T0), /relay/);
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, headers: Object.fromEntries(new Headers(init.headers).entries()), body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] }), { headers: { "content-type": "application/json" } });
  };
  try {
    // an identifier: refused before anything is sent, to Tao-R1 as to any model
    await assert.rejects(askClinicalModel({ settings, user: null, system: "s", text: "电话 13812345678，左膝痛" }), (e) => e.code === "identifiers");
    assert.equal(calls.length, 0);
    // the person's pass and the message's name go with it; the visitor's pass of the ledger never does
    const headers = { "X-Tao-Account": "pass-1", "X-Tao-Turn": "ct_abc123", "X-Tao-Visitor": "visitor-1", Authorization: "Bearer x" };
    const r = await askClinicalModel({ settings, user: null, system: "s", text: "左膝痛", headers });
    assert.deepEqual([calls[0].url, r.model, r.host], ["https://relay.example/v1/chat/completions", "Tao-R1", "relay.example"]);
    assert.equal(calls[0].body.model, "Tao-R1");
    assert.equal(calls[0].headers["x-tao-account"], "pass-1");
    assert.equal(calls[0].headers["x-tao-turn"], "ct_abc123");
    assert.equal(calls[0].headers["x-tao-visitor"], undefined);
    assert.equal(calls[0].headers.authorization, undefined);
    // an endpoint the person approved comes first, and the site's headers never go to it
    approve(null, approvable(settings)[0], T0);
    assert.equal(clinicalProvider(settings, null)?.id, "custom-h");
    await askClinicalModel({ settings, user: null, system: "s", text: "左膝痛", headers });
    assert.equal(calls[1].url, "https://llm.hospital.example/v1/chat/completions");
    assert.equal(calls[1].headers["x-tao-account"], undefined);
    assert.equal(calls[1].headers["x-tao-turn"], undefined);
    revoke(null);
    // one switch off, this person's in this browser; on again
    useSiteModel(null, false);
    assert.ok(siteModelOff(null));
    assert.equal(clinicalProvider(settings, null), null);
    assert.ok(siteModel(settings, null, { evenOff: true }));
    await assert.rejects(askClinicalModel({ settings, user: null, system: "s", text: "左膝痛" }), (e) => e.code === "not_approved");
    assert.equal(calls.length, 2);
    assert.equal(siteModelOff("someone_else"), false);
    useSiteModel(null, true);
    assert.equal(clinicalProvider(settings, null)?.model, "Tao-R1");
  } finally {
    globalThis.fetch = realFetch;
    setRelay(null);
    delete globalThis.localStorage;
  }
});

test("every quotation is the corpus's own text, in the passage it cites", () => {
  const want = new Map();
  // a quotation may stand in any of the passages given for it (a reading: the case itself or the commentary on it)
  const need = (pids, quote, where) => { for (const pid of [pids].flat()) if (!want.has(pid)) want.set(pid, []); quotes.push([[pids].flat(), quote, where]); };
  const quotes = [];
  for (const c of K.CASES) {
    need(c.cluster[0], c.quote, `${c.id} quote`);
    if (c.readingQuote) need([c.cluster[0], c.comment].filter(Boolean), c.readingQuote, `${c.id} reading`);
    if (c.disagree) need(c.disagree.pid, c.disagree.quote, `${c.id} disagreement`);
    for (const pid of c.cluster) need(pid, "", `${c.id} cluster`);
  }
  for (const p of K.PATTERNS) need(p.pid, p.quote, `pattern ${p.id}`);
  for (const f of K.FORMULAS) need(f.pid, f.quote, `formula ${f.id}`);
  // the historical readings: the quotation, each feature's own words and each version the source records, in its passages
  for (const r of AP.READINGS) {
    const pids = [r.pid, ...(r.pids || [])];
    need(r.pid, r.quote, `reading ${r.id}`);
    for (const f of r.features) need(pids, f.words, `reading ${r.id} ${f.id}`);
    for (const n of r.notes || []) need(r.pid, n, `reading ${r.id} note`);
    if (r.outcome) need(r.pid, r.outcome, `reading ${r.id} outcome`);
    assert.ok(K.BOOKS[r.book] && r.pid.startsWith(`${r.book}.`) && K.FORMULA[r.formula] && K.PRODUCT[r.formula] && AP.APPROACHES[r.approach], r.id);
  }
  for (const v of AP.TO_VERIFY) assert.ok(K.BOOKS[v.book], v.id);
  const text = new Map();
  const lines = zlib.gunzipSync(fs.readFileSync(new URL("corpus/web/passages.jsonl.gz", ROOT))).toString("utf8").split("\n");
  for (const line of lines) {
    const m = /"id": ?"([^"]+)"/.exec(line);
    if (m && want.has(m[1])) text.set(m[1], JSON.parse(line).text);
  }
  for (const pid of want.keys()) assert.ok(text.has(pid), `no passage ${pid}`);
  // the corpus's line breaks and spaces are not part of a quotation; its other characters are
  const body = (pid) => text.get(pid).replace(/\s+/g, "");
  for (const [pids, quote, where] of quotes) {
    if (quote) assert.ok(pids.some((pid) => body(pid).includes(quote.replace(/\s+/g, ""))), `${where}: 「${quote}」 not in ${pids.join(" or ")}`);
  }
});

test("every string the page shows of the tables is in the English dictionary, so in every language the checker holds", () => {
  const shown = [];
  for (const f of K.FINDINGS) shown.push(f.zh);
  for (const [, zh] of K.SECTIONS) shown.push(zh);
  for (const [, zh] of K.GOALS) shown.push(zh);
  for (const u of K.URGENT) shown.push(u.zh, u.act);
  for (const d of K.DIFFERENTIALS) shown.push(d.zh, ...(d.test ? [d.test] : []));
  for (const q of K.QUESTIONS) shown.push(q.zh);
  for (const a of K.ACTIONS) shown.push(a.zh, a.why, a.withdraw, a.review);
  for (const d of K.DO_NOT) shown.push(d.zh, ...(d.except ? [d.except] : []));
  for (const p of K.PATTERNS) shown.push(p.zh);
  for (const x of Object.values(K.HISTORICAL)) shown.push(x.zh);
  shown.push(...Object.values(K.FLAGS), ...Object.values(K.APPROACHES), ...K.CHECKED, K.NOT_CHECKED);
  for (const x of Object.values(K.PEOPLE)) shown.push(x.era);
  for (const c of K.CASES) shown.push(c.volume, c.section, c.reading, c.course);
  for (const x of Object.values(K.INGREDIENTS)) if (!x.herb) shown.push(x.zh);
  for (const x of K.PRODUCTS) if (!x.formula) shown.push(x.zh);
  for (const x of K.INTERACTIONS) shown.push(x.zh);
  shown.push(...Object.values(K.CAUTIONS), ...K.FORMULAS.map((f) => f.place));
  // the universal screen and the specialties
  for (const f of U.RED_FLAGS) if (f.zh) shown.push(f.zh);
  for (const [, zh] of U.FLAG_GROUPS) shown.push(zh);
  for (const u of U.UNIVERSAL) shown.push(u.zh, u.act);
  for (const x of Object.values(NEWS2_RULES)) shown.push(x.zh, x.act);
  for (const x of Object.values(U.VITALS)) shown.push(x.zh);
  for (const x of [...SPECIALTIES, ...PACKS]) shown.push(x.zh);
  // each specialty's own findings, rules and prompts, and the scores' words
  for (const pk of Object.values(SP.SPECIALTY_PACKS)) {
    for (const f of pk.flags) shown.push(f.zh);
    for (const r of pk.rules) shown.push(r.zh, r.act);
    shown.push(...pk.history, ...pk.refs.map((r) => r.title));
  }
  for (const sc of Object.values(SCORES)) {
    shown.push(sc.zh, ...sc.items.map((i) => i.zh), ...sc.bands.map(([, b]) => b), ...(sc.scale || []).map(([, x]) => x), ...(sc.note ? [sc.note] : []));
    for (const it of sc.items) if ("levels" in it) shown.push(...it.levels.map(([, x]) => x));
  }
  // the messages the medication review and the controller build, and the demo's notes (written in the page's language)
  for (const file of ["web/js/clinic/medication.js", "web/js/clinic/engine.js", "web/js/clinic/general.js"]) {
    for (const m of fs.readFileSync(new URL(file, ROOT), "utf8").matchAll(/zh: "([^"]+)"/g)) shown.push(m[1]);
  }
  for (const m of fs.readFileSync(new URL("web/js/clinic/demo.js", ROOT), "utf8").matchAll(/tr\("([^"]+)"\)/g)) shown.push(m[1]);
  // TaoClin 2.0: the approaches and their readings (era, place, edition), the sources to verify, the relations, the asks and
  // why they are asked, the uses of a medicine and the phrases of the follow-up note
  shown.push(...Object.values(AP.APPROACHES), AP.COMPLAINT_ZH, ...Object.values(AP.ASKS), ...AP.RELATIONS.map((x) => x.zh), ...Object.values(FU.USE_ZH));
  for (const r of AP.READINGS) shown.push(r.era, r.place, r.edition);
  for (const v of AP.TO_VERIFY) shown.push(v.era, v.note);
  for (const file of ["web/js/clinic/approaches.js", "web/js/clinic/followup.js", "web/js/clinic/copilot.js"]) {
    for (const m of fs.readFileSync(new URL(file, ROOT), "utf8").matchAll(/(?:zh|why): "([^"]+)"/g)) shown.push(m[1]);
  }
  const missing = [...new Set(shown.filter((s) => s && /[㐀-鿿]/.test(s)))].filter((s) => en[s] === undefined);
  assert.deepEqual(missing, []);
});

// ------------------------------------------------------------------ a consultation in any specialty

const consultOf = (complaint = "反复头痛三天", specialty = "neurology") => {
  const rec = newEncounter({ id: "cl_cons0001", now: T0, synthetic: true, consult: { specialty, complaint, pack: "" } });
  setMeasure(rec, "age", 35, T0);
  setMeasure(rec, "sex", "female", T0);
  return rec;
};
const VITALS_OK = { rr: 16, spo2: 98, o2: false, sbp: 120, hr: 72, acvpu: "A", temp: 36.8 };

test("NEWS2 by the RCP chart: each parameter's bands, the sum and the response; partial sums only rise; not for children or in pregnancy", () => {
  const score = (v) => news2({ ...VITALS_OK, known: 0, ...v }, { age: 40, pregnant: false });
  assert.deepEqual([score({}).score, score({}).level, score({}).complete], [0, "low", true]);
  const parts = (k, vals) => vals.map((x) => score({ [k]: x }).parts[k]);
  assert.deepEqual(parts("rr", [8, 9, 11, 12, 20, 21, 24, 25]), [3, 1, 1, 0, 0, 2, 2, 3]);
  assert.deepEqual(parts("spo2", [91, 92, 93, 94, 95, 96]), [3, 2, 2, 1, 1, 0]);
  assert.deepEqual(parts("sbp", [90, 91, 100, 101, 110, 111, 219, 220]), [3, 2, 2, 1, 1, 0, 0, 3]);
  assert.deepEqual(parts("hr", [40, 41, 50, 51, 90, 91, 110, 111, 130, 131]), [3, 1, 1, 0, 0, 1, 1, 2, 2, 3]);
  assert.deepEqual(parts("temp", [35.0, 35.1, 36.0, 36.1, 38.0, 38.1, 39.0, 39.1]), [3, 1, 1, 0, 0, 1, 1, 2]);
  assert.equal(score({ o2: true }).parts.o2, 2);
  assert.deepEqual(["A", "C", "V", "P", "U"].map((x) => score({ acvpu: x }).parts.acvpu), [0, 3, 3, 3, 3]);
  assert.equal(score({ hr: 135 }).level, "low-medium"); // a single 3
  assert.equal(score({ hr: 115, rr: 22, temp: 38.5 }).level, "medium"); // 2 + 2 + 1
  assert.equal(score({ hr: 135, rr: 26, sbp: 95 }).level, "high"); // 3 + 3 + 2
  // a parameter missing: what the sum already reaches, and no "low"
  const part = news2({ rr: 26, spo2: null, o2: null, sbp: 95, hr: null, acvpu: null, temp: null, known: 0 }, { age: 40, pregnant: false });
  assert.deepEqual([part.score, part.complete, part.level, part.missing.length], [5, false, "medium", 5]);
  assert.equal(news2({ rr: 16, spo2: null, o2: null, sbp: null, hr: null, acvpu: null, temp: null, known: 0 }, { age: 40, pregnant: false }).level, "");
  assert.deepEqual([news2(null, { age: 12, pregnant: false }).applicable, news2(null, { age: 30, pregnant: true }).why], [false, "pregnancy"]);
});

test("the universal screen: a rule met comes first, one partly present asks what it waits on, the rest wait for the screen", () => {
  const rec = consultOf();
  let g = generalSupport(rec, T0);
  assert.ok(!g.tri.screened && g.tri.unscreened.length === U.FLAG_IDS.length && !g.tri.met.length && !g.tri.pending.length);
  // pelvic pain, pregnancy unknown: not yet ruled out (NG126), asking what each rule waits on
  setFinding(rec, "pelvic_pain", "present", T0 + MIN);
  g = generalSupport(rec, T0 + MIN);
  assert.deepEqual(g.tri.pending, [{ id: "u_ectopic", level: "urgent", waits: ["pregnancy", "pelvic_tenderness"] }, { id: "u_early_bleed", level: "urgent", waits: ["pregnancy", "vaginal_bleeding"] }]);
  setFinding(rec, "pregnancy", "present", T0 + MIN);
  setFinding(rec, "pelvic_tenderness", "present", T0 + MIN);
  setFinding(rec, "vaginal_bleeding", "absent", T0 + MIN);
  g = generalSupport(rec, T0 + MIN);
  assert.deepEqual([g.tri.met, g.tri.pending], [[{ id: "u_ectopic", level: "urgent" }], []]);
  // each rule on its own findings
  const met = (ids) => {
    const st = Object.fromEntries(U.FLAG_IDS.map((id) => [id, ids.includes(id) ? "present" : "absent"]));
    return triage(st, null, { age: 40 }).met.map((m) => m.id);
  };
  assert.deepEqual(met([]), []);
  assert.deepEqual(met(["speech_disturbance"]), ["u_stroke"]);
  assert.deepEqual(met(["chest_pain_with"]), ["u_acs"]);
  assert.deepEqual(met(["abc_threat", "skin_mucosal"]), ["u_anaphylaxis", "u_abc"]);
  assert.deepEqual(met(["skin_mucosal"]), []);
  assert.deepEqual(met(["fever", "neck_stiffness"]), ["u_meningitis"]);
  // NG240 1.1.9: a non-blanching rash with a sign of meningitis, or one spreading (purpura over 2 mm) — not a rash alone
  assert.deepEqual(met(["nonblanching_rash"]), []);
  assert.deepEqual(met(["nonblanching_rash", "fever"]), ["u_meningococcal"]);
  assert.deepEqual(met(["rash_spreading"]), ["u_meningococcal"]);
  assert.deepEqual(met(["thunderclap"]), ["u_thunderclap"]);
  assert.deepEqual(met(["melaena"]), ["u_gi_bleed"]);
  assert.deepEqual(met(["bladder_bowel"]), ["u_cauda"]);
  assert.deepEqual(met(["bilateral_leg_deficit"]), ["u_cauda"]);
  assert.deepEqual(met(["self_harm"]), ["u_suicide"]);
  // pregnancy, pain and bleeding (NG126 1.3.9) but no tenderness: not 1.3.7's
  assert.deepEqual(met(["pregnancy", "pelvic_pain", "vaginal_bleeding"]), ["u_early_bleed"]);
  // a measurement outranks an answer: 39 °C is fever, a consciousness other than alert is reduced — the meningitis rule
  const answered = { ...Object.fromEntries(U.FLAG_IDS.map((id) => [id, "absent"])), neck_stiffness: "present" };
  const hot = triage(answered, { ...VITALS_OK, temp: 39.0, known: 0 }, { age: 40 });
  assert.equal(hot.states.fever, "present");
  assert.ok(hot.met.some((m) => m.id === "u_meningitis"));
  const drowsy = triage({ ...answered, neck_stiffness: "absent", fever: "present" }, { ...VITALS_OK, acvpu: "V", known: 0 }, { age: 40 });
  assert.ok(drowsy.met.some((m) => m.id === "u_meningitis") && drowsy.met.some((m) => m.id === "u_news2_urgent"));
  // NEWS2 joins them: a single 3 is urgent, 7 or more an emergency
  const st = Object.fromEntries(U.FLAG_IDS.map((id) => [id, "absent"]));
  assert.deepEqual(triage(st, { ...VITALS_OK, hr: 135, known: 0 }, { age: 40 }).met, [{ id: "u_news2_urgent", level: "urgent" }]);
  assert.deepEqual(triage(st, { ...VITALS_OK, hr: 135, rr: 26, sbp: 95, known: 0 }, { age: 40 }).met, [{ id: "u_news2_high", level: "emergency" }]);
  assert.ok(triage(st, null, { age: 10 }).child);
  // every rule's sources are in the table
  for (const u of [...U.UNIVERSAL, ...Object.values(NEWS2_RULES)]) for (const [id] of u.src) assert.ok(U.UNIVERSAL_SOURCES[id], id);
});

test("a consultation's record: its specialty, complaint and pack; vitals within range; facts in words; turns and passages bounded; validated whole", () => {
  const rec = consultOf();
  assert.ok(isGeneral(rec) && packOf(rec) === "" && packOf(walkthrough()) === "knee_pain");
  assert.equal(suggestPack("orthopaedics", "右膝痛半年"), "knee_pain");
  assert.equal(suggestPack("dermatology", "膝部皮疹"), "");
  assert.equal(setVital(rec, "hr", 400, T0), false); // outside its range: refused
  assert.ok(setVital(rec, "hr", 72, T0) && setVital(rec, "temp", 36.84, T0) && setVital(rec, "acvpu", "A", T0) && setVital(rec, "o2", false, T0));
  assert.equal(rec.consult.vitals.temp, 36.8);
  const n = addNote(rec, "  头痛以前额为主  ", "present", "clinician", T0);
  assert.equal(n.text, "头痛以前额为主");
  assert.equal(addNote(rec, "头痛以前额为主", "absent", "clinician", T0 + MIN).id, n.id); // the same words: its state changed
  assert.equal(rec.consult.notes.length, 1);
  addTurn(rec, clinicianTurn("头痛三天"), T0 + MIN, [{ id: "p1", book: "b", title: "t", text: "x" }]);
  assert.deepEqual(validate(rec), []);
  freeze(rec, T0 + 2 * MIN);
  assert.equal(rec.plan.snapshot.notes.length, 1);
  assert.equal(rec.plan.snapshot.vitals.hr, 72);
  assert.deepEqual(validate(rec), []);
  // damaged: refused whole
  for (const bad of [(r) => { r.consult.specialty = "nosuch"; }, (r) => { r.consult.notes[0].state = "maybe"; }, (r) => { r.consult.turns[0].role = "system"; },
    (r) => { r.consult.vitals.hr = "72"; }, (r) => { r.consult.evidence.push({ id: 1 }); }, (r) => { r.consult.turns[0].items = [{ id: "i1", kind: "dose" }]; }]) {
    const x = structuredClone(rec);
    bad(x);
    assert.ok(validate(x).length, String(bad));
  }
  assert.ok(removeNote(rec, n.id, T0 + 3 * MIN) && !rec.consult.notes.length);
  // a note's number is never given twice, a withdrawn one included
  const a1 = addNote(rec, "甲", "present", "clinician", T0 + 3 * MIN), a2 = addNote(rec, "乙", "present", "clinician", T0 + 3 * MIN);
  removeNote(rec, a1.id, T0 + 3 * MIN);
  const a3 = addNote(rec, "丙", "present", "clinician", T0 + 3 * MIN);
  assert.equal(new Set([n.id, a1.id, a2.id, a3.id]).size, 4);
  removeNote(rec, a2.id, T0 + 3 * MIN);
  removeNote(rec, a3.id, T0 + 3 * MIN);
  const twice = structuredClone(rec);
  twice.consult.notes = [{ id: "n9", text: "x", state: "present", known: T0, by: "clinician" }, { id: "n9", text: "y", state: "present", known: T0, by: "clinician" }];
  assert.ok(validate(twice).includes("consult notes"));
  // the next visit: the specialty and complaint go on; the facts in words, the vitals and the conversation are asked again
  addNote(rec, "睡眠差", "present", "clinician", T0 + 3 * MIN);
  addNote(rec, "发热", "absent", "clinician", T0 + 3 * MIN);
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", T0 + 3 * MIN);
  const next = nextVisit(rec, "cl_cons0002", T0 + 4 * MIN);
  assert.deepEqual([next.consult.specialty, next.consult.complaint, next.consult.notes.length, next.consult.vitals, next.consult.turns.length], ["neurology", "反复头痛三天", 0, null, 0]);
  assert.ok(!U.FLAG_IDS.some((id) => next.findings[id])); // the red flags are asked again at every visit
  assert.ok(!generalSupport(next, T0 + 4 * MIN).tri.screened);
  assert.deepEqual(validate(generalDemo("cl_cons0003", T0)), []);
});

test("the assistant in a consultation: the case de-identified and without the clinician's impression; its answer kept within bounds, no dose, red flags by id, citations to what it was given", () => {
  const rec = consultOf();
  rec.patient = "PSEUDO-7";
  addNote(rec, "胀痛", "present", "clinician", T0);
  rec.plan.note = "我的判断：紧张型头痛";
  const g = generalSupport(rec, T0);
  const ctx = consultContext(rec, g.st, g.tri, { mode: "next", search: true, fresh: [{ id: "jc_x.001", book: "jc_x", title: "某书", text: "頭痛，當歸一錢" }] });
  const sent = JSON.stringify(consultMessages(ctx));
  assert.ok(!sent.includes("PSEUDO-7") && !sent.includes("紧张型头痛") && sent.includes("反复头痛三天") && sent.includes("胀痛"));
  assert.equal(ctx.redFlags.unscreened.length, U.FLAG_IDS.length);
  const ask = parseConsult(JSON.stringify({ action: "ask", say: "先问危险信号", questions: [{ text: "是否突发剧烈头痛？", finding: "雷击样头痛", flag: "thunderclap" },
    { text: "q2" }, { text: "q3" }, { text: "q4" }], facts: [{ text: "发热", state: "absent", flag: "fever" }, { text: "x", state: "maybe" }, { text: "y", state: "present", flag: "nosuch" }] }), ctx);
  assert.equal(ask.asks.length, 3);
  assert.deepEqual(ask.asks[0], { text: "是否突发剧烈头痛？", finding: "雷击样头痛", flag: "thunderclap" });
  assert.deepEqual(ask.facts, [{ text: "发热", state: "absent", flag: "fever" }, { text: "y", state: "present", flag: "" }]);
  const answer = `\`\`\`json\n${JSON.stringify({ action: "plan", say: "可用布洛芬 400mg", items: [
    { kind: "medicine", text: "布洛芬，按需", why: "止痛", cites: ["jc_x.001", "made_up"] },
    { kind: "medicine", text: "对乙酰氨基酚", why: "每次 0.5 g" },
    { kind: "formula", text: "川芎茶调散", why: "原书：當歸一錢", cites: ["jc_x.001"] },
    { kind: "dose", text: "x" }] })}\n\`\`\``;
  // before the clinician's impression is frozen: the history only — an assessment or a plan is not kept, nor its words
  assert.equal(ctx.stage, "history");
  const early = parseConsult(answer, ctx);
  assert.deepEqual([early.action, early.say, early.items, early.diff, early.early], ["ask", "", [], [], true]);
  freeze(rec, T0 + MIN);
  const g2 = generalSupport(rec, T0 + MIN);
  const after = consultContext(rec, g2.st, g2.tri, { mode: "plan", search: true, fresh: [{ id: "jc_x.001", book: "jc_x", title: "某书", text: "頭痛，當歸一錢" }] });
  assert.equal(after.stage, "assessment");
  const plan = parseConsult(answer, after);
  assert.equal(plan.say, ""); // its text gave a dose
  assert.deepEqual(plan.items.map((i) => [i.kind, i.text, i.product, i.dosed, i.cites]), [
    ["medicine", "布洛芬，按需", "ibuprofen", false, ["jc_x.001"]],
    ["medicine", "", "", true, []],
    ["formula", "川芎茶调散", "", false, ["jc_x.001"]]]); // the source's own amount quoted is not a dose
  assert.equal(plan.dropped, 1);
  assert.equal(parseConsult("not json", ctx), null);
  assert.equal(parseConsult(JSON.stringify({ action: "prescribe" }), ctx), null);
  // a dose the clinician mentioned is still no dose for the plan to give; nor for a question's finding, nor a search
  addNote(rec, "自服布洛芬 400mg", "present", "clinician", T0 + 2 * MIN);
  const g3 = generalSupport(rec, T0 + 2 * MIN);
  const ctx3 = consultContext(rec, g3.st, g3.tri, { mode: "plan", search: true });
  const echo = parseConsult(JSON.stringify({ action: "plan", say: "", items: [{ kind: "medicine", text: "布洛芬 400mg 每日三次", why: "" }] }), ctx3);
  assert.deepEqual(echo.items.map((i) => [i.text, i.dosed]), [["", true]]);
  const asked = parseConsult(JSON.stringify({ action: "ask", say: "", questions: [{ text: "现在还在服吗？", finding: "布洛芬400mg每日三次" }, { text: "自服布洛芬 400mg 几天了？", finding: "服用天数" }],
    facts: [] }), ctx3);
  assert.deepEqual(asked.asks.map((a) => a.finding), ["服用天数"]); // the clinician's own amount may be echoed in a question, not given as a finding
  const searched = parseConsult(JSON.stringify({ action: "search", queries: ["川芎 三錢", "頭痛 川芎"] }), ctx3);
  assert.deepEqual(searched.queries, ["頭痛 川芎"]);
  // an item that says to avoid or stop a medicine proposes none
  assert.equal(productOf("避免布洛芬等 NSAID"), "");
  assert.equal(productOf("停用华法林"), "");
  assert.equal(productOf("Avoid ibuprofen"), "");
  assert.equal(productOf("布洛芬，按需"), "ibuprofen");
  const turn = agentTurn(plan, "Hospital · m");
  assert.equal(turn.kind, "plan");
  assert.deepEqual(turn.cites, ["jc_x.001"]);
  assert.equal(productOf("塞来昔布胶囊"), "celecoxib");
  assert.equal(productOf("某种新药"), "");
  assert.deepEqual(passagesOf({ hits: [{ passage_id: "a.1", book_id: "a", title: "甲", text: "  文  本 " }, { passage_id: "", text: "x" }] }), [{ id: "a.1", book: "a", title: "甲", text: "文 本" }]);
});

test("a consultation's decision: the screen complete, nothing not ruled out, a handoff when urgent or held, a diagnosis or an item — then signed", () => {
  const rec = consultOf();
  freeze(rec, T0 + MIN);
  const now = T0 + 2 * MIN;
  const zh = (d) => generalProblems(rec, d, now).map((p) => p.zh);
  // the screen not complete: routine care closed (gate.js) — what to answer, or a handoff at once
  assert.deepEqual(zh({}), ["危险信号尚未筛查完：常规方案暂停", "危险信号尚未筛查完：{0}"]);
  assert.deepEqual(zh({ handoff: "转急诊，由急诊医师评估" }), []);
  // a routine item while routine care is closed: not refused, and not signed — kept with the decision, paused (A03)
  assert.deepEqual(zh({ handoff: "x", items: [{ id: "d0", kind: "medicine", text: "布洛芬", by: "clinician" }] }), []);
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", now);
  assert.deepEqual(zh({}), ["请写下诊断，或至少一项计划"]);
  assert.deepEqual(zh({ diagnosis: "紧张型头痛" }), []);
  // an NSAID proposed: held until what it needs is known — a handoff
  const m = medFrom("ibuprofen", "sel_t1", now);
  rec.meds.push(m);
  assert.deepEqual(zh({ diagnosis: "紧张型头痛" }), ["最终计划中仍有暂缓的项目：{0}。请在交接中写明由谁解决。"]);
  assert.deepEqual(zh({ diagnosis: "紧张型头痛", handoff: "医师补问" }), []);
  // urgent: a handoff too
  setFinding(rec, "thunderclap", "present", now);
  assert.ok(zh({ diagnosis: "x", handoff: "" }).includes("急症：须填写交接"));
  setFinding(rec, "thunderclap", "absent", now);
  assert.throws(() => signGeneral(rec, { role: "physician", reviewOn: "", diagnosis: "" }, now), /not signed/);
  signGeneral(rec, { role: "physician", reviewOn: "", handoff: "医师补问", diagnosis: "紧张型头痛", items: [{ id: "d1", kind: "nondrug", text: "放松训练", by: "assistant" }] }, now);
  assert.equal(rec.decision.diagnosis, "紧张型头痛");
  assert.deepEqual(rec.decision.items.map((i) => i.by), ["assistant"]);
  assert.deepEqual(validate(rec), []);
  // a knee encounter's frequencies never count a consultation
  const knee = walkthrough();
  const s1 = support(knee, { now: T0 + 3 * MIN, records: [] });
  const s2 = support(knee, { now: T0 + 3 * MIN, records: [rec] });
  assert.deepEqual(shownItems(s1), shownItems(s2));
});

test("the review's C01, V01 and F02: a medicine a plan item names is a medicine of the record, checked as one; removed, its item is not signed", () => {
  // F02: every product a text names, clause by clause; what a clause says to avoid or stop is not proposed
  assert.deepEqual(productsIn("布洛芬和华法林"), { proposed: ["ibuprofen", "warfarin"], avoided: [], ingredients: [] });
  assert.deepEqual(productsIn("ibuprofen and warfarin"), { proposed: ["ibuprofen", "warfarin"], avoided: [], ingredients: [] });
  assert.deepEqual(productsIn("停用华法林，改用布洛芬"), { proposed: ["ibuprofen"], avoided: ["warfarin"], ingredients: [] });
  assert.deepEqual(productsIn("对乙酰氨基酚按需"), { proposed: ["paracetamol"], avoided: [], ingredients: [] }); // by its ingredient
  assert.deepEqual(productsIn("布洛芬缓释胶囊"), { proposed: ["ibuprofen"], avoided: [], ingredients: [] }); // a longer name read once
  // an avoidance said of something else leaves the medicine proposed and checked (the independent review); one that
  // begins the instruction avoids what follows
  for (const text of ["布洛芬缓释胶囊（避免空腹服用）", "Ibuprofen for no longer than 5 days", "ibuprofen with food to avoid stomach upset", "布洛芬，慎用于胃病患者"]) {
    assert.deepEqual(productsIn(text).proposed, ["ibuprofen"], text);
  }
  for (const text of ["避免布洛芬", "应避免布洛芬", "停用布洛芬", "Avoid ibuprofen", "Do not use ibuprofen", "但不要用布洛芬"]) assert.deepEqual(productsIn(text).avoided, ["ibuprofen"], text);
  // a name an ingredient with no product of its own shares with a product: the product (阿司匹林 → low-dose aspirin, as
  // before); a drug the tables know only as an ingredient: named as it, so its class is checked; a medicinal inside a
  // formula's name is no medicine of its own
  assert.deepEqual(productsIn("阿司匹林").proposed, ["aspirin_low"]);
  assert.deepEqual(productsIn("aspirin").proposed, ["aspirin_low"]);
  assert.deepEqual(productsIn("萘普生"), { proposed: [], avoided: [], ingredients: ["naproxen"] });
  assert.deepEqual(productsIn("naproxen 250"), { proposed: [], avoided: [], ingredients: ["naproxen"] });
  assert.deepEqual(productsIn("川芎茶调散"), { proposed: [], avoided: [], ingredients: [] });
  const rec = consultOf();
  const now = T0 + 2 * MIN;
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", now);
  freeze(rec, now);
  const zh = (d) => generalProblems(rec, d, now).map((p) => p.zh);
  const own = (text, kind = "medicine") => ({ id: "d9", kind, text, by: "clinician" });
  // C01: a free-text medicine not entered is not signed — it is entered, and then reviewed with the record's facts
  const UNLISTED = "计划项目中的药物不在用药列表中（已删除、已停用或未登记）：{0}。请在用药中登记，或修改该项目。";
  assert.ok(zh({ diagnosis: "x", items: [own("拟用布洛芬")] }).includes(UNLISTED));
  // whatever its kind says: a "non-drug" item that names a medicine is the medicine's
  assert.ok(zh({ diagnosis: "x", items: [own("布洛芬止痛", "nondrug")] }).includes(UNLISTED));
  setFinding(rec, "allergy_nsaid", "present", now);
  rec.meds.push(medFrom("ibuprofen", "sel_c1", now));
  const blocked = generalProblems(rec, { diagnosis: "x", handoff: "医师复核", items: [own("拟用布洛芬")] }, now);
  assert.ok(blocked.some((p) => p.zh.startsWith("禁用、不能在此采纳") && p.args.includes("p:ibuprofen")), JSON.stringify(blocked));
  assert.throws(() => signGeneral(rec, { role: "physician", reviewOn: "", handoff: "医师复核", diagnosis: "x", items: [own("拟用布洛芬")] }, now), /not signed/);
  // V01: the medicine removed (or stopped), its item still names it: not signed until the item is changed too
  rec.meds = rec.meds.filter((m) => m.id !== "sel_c1");
  assert.deepEqual(medicineReferences(rec, [own("拟用布洛芬")], "").map((p) => [p.zh, p.args]), [[UNLISTED, ["p:ibuprofen"]]]);
  rec.meds.push(Object.assign(medFrom("ibuprofen", "sel_c2", now), { status: "stopped" }));
  assert.deepEqual(medicineReferences(rec, [own("拟用布洛芬")], "x").map((p) => p.zh), [UNLISTED]);
  // an item that only says to avoid one proposes none and needs no entry
  assert.deepEqual(medicineReferences(rec, [own("避免阿司匹林"), own("停用布洛芬")], ""), []);
  // a medicine the tables do not hold: entered by its name, and then one the review cannot check — its check recorded, or
  // a handoff saying who does it (C02)
  setFinding(rec, "allergy_nsaid", "absent", now);
  const NEW = own("某种新药");
  assert.deepEqual(medicineReferences(rec, [NEW], "").map((p) => p.zh), ["未登记的药物：{0}。请在用药中按名称登记（用药核查会注明未覆盖），或修改该项目。"]);
  rec.meds.push(Object.assign(medFrom("custom", "sel_c3", now), { product: "custom", name: "某种新药", status: "proposed" }));
  const UNCHECKED = "用药核查未覆盖：{0}。请记录核对（如药师），或在交接中写明由谁核对。";
  assert.deepEqual(medicineReferences(rec, [NEW], "").map((p) => p.zh), [UNCHECKED]);
  assert.deepEqual(medicineReferences(rec, [NEW], "药师核对后再用"), []);
  checkMed(rec, "sel_c3", { role: "pharmacist", note: "成分与相互作用已核对" }, now);
  assert.deepEqual(medicineReferences(rec, [NEW], ""), []);
  assert.deepEqual(rec.meds.find((m) => m.id === "sel_c3").review, { role: "pharmacist", at: now, note: "成分与相互作用已核对" });
  assert.deepEqual(validate(rec), []);
  checkMed(rec, "sel_c3", { role: "", note: "" }, now);
  assert.deepEqual(medicineReferences(rec, [NEW], "").map((p) => p.zh), [UNCHECKED]);
  assert.ok(rec.audit.some((a) => a.detail === "sel_c3 checked (pharmacist)") && rec.audit.some((a) => a.detail === "sel_c3 check withdrawn"));
  // the patient's own combination the tables do not hold, beside anything proposed: checked too, after reconciliation as before
  rec.meds = rec.meds.filter((m) => m.id !== "sel_c3");
  rec.meds.push(Object.assign(medFrom("custom", "m_own", now), { product: "custom", name: "复方感冒片", status: "current", source: "self" }));
  setFinding(rec, "meds_reconciled", "present", now);
  assert.deepEqual(medicineReferences(rec, [], ""), []); // nothing proposed: nothing it could meet
  rec.meds.push(medFrom("paracetamol", "sel_c4", now));
  assert.deepEqual(medicineReferences(rec, [], "").map((p) => [p.zh, p.args]), [[UNCHECKED, ["t:复方感冒片"]]]);
  // what the review checks of each entry, apart from any prohibition: full, partial (each gap named) or none
  assert.deepEqual(coverage(medFrom("paracetamol", "x", now)), { level: "partial", gaps: ["mg:paracetamol"] });
  assert.deepEqual(coverage(Object.assign(medFrom("paracetamol", "x", now), { items: [{ ingredient: "paracetamol", mg: 2000 }] })), { level: "full", gaps: [] });
  assert.deepEqual(coverage(medFrom("ibuprofen", "x", now)), { level: "partial", gaps: ["max:ibuprofen"] });
  assert.deepEqual(coverage(medFrom("diclofenac_gel", "x", now)), { level: "partial", gaps: ["max:diclofenac"] });
  assert.deepEqual(coverage(medFrom("cold_combo", "x", now)), { level: "partial", gaps: ["label", "mg:paracetamol"] });
  assert.deepEqual(coverage(medFrom("juanbi_tang", "x", now)), { level: "partial", gaps: ["herb"] });
  assert.deepEqual(coverage(Object.assign(medFrom("custom", "x", now), { product: "custom", name: "复方感冒片" })), { level: "none", gaps: ["product"] });
  assert.deepEqual(coverage(Object.assign(medFrom("custom", "x", now), { product: "custom", name: "复方", items: [{ ingredient: "paracetamol", mg: null }] })).gaps, ["ingredients", "mg:paracetamol"]);
  // the product's strength and the dates it was actually started and stopped: recorded, bounded
  const withDates = Object.assign(medFrom("ibuprofen", "m_d", now), { strength: "0.3 g/粒", start: "2026-11-20", stop: "" });
  rec.meds.push(withDates);
  assert.deepEqual(validate(rec), []);
  withDates.strength = "x".repeat(41);
  assert.ok(validate(rec).includes("meds"));
  withDates.strength = "0.3 g/粒";
  withDates.review = { role: "", at: now, note: "" };
  assert.ok(validate(rec).includes("meds"));
});

test("the review's V02: what the assistant reads that the record says otherwise is a conflict — both statements kept, the clinician resolves it, the signing waits", () => {
  const rec = consultOf("上腹痛两天", "gastroenterology");
  const t0 = T0 + MIN;
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", t0);
  addNote(rec, "夜间痛醒", "absent", "clinician", t0);
  freeze(rec, t0);
  // later, the assistant reads melaena — and the night pain — in the clinician's words
  const read = t0 + 5 * MIN;
  const got = { action: "ask", say: "", asks: [], diff: [], tcm: null, items: [],
    facts: [{ text: "黑便", state: "present", flag: "melaena" }, { text: "夜间痛醒", state: "present", flag: "" }, { text: "反酸", state: "present", flag: "" }] };
  addTurn(rec, agentTurn(got, "Hospital · m"), read);
  // nothing changed silently: the record still says absent; both statements are there, with their times
  assert.equal(rec.findings.melaena.state, "absent");
  assert.deepEqual(conflicts(rec), [
    { flag: "melaena", text: "黑便", state: "present", read, was: "absent", known: t0 },
    { flag: "", text: "夜间痛醒", state: "present", read, was: "absent", known: t0 },
  ]); // a fact not recorded at all ("反酸") is no conflict: it is offered to confirm
  const now = read + MIN;
  const zh = (d) => generalProblems(rec, d, now).map((p) => p.zh);
  assert.ok(zh({ diagnosis: "x" }).includes("与记录不一致，须先核对：{0}"));
  assert.throws(() => signGeneral(rec, { role: "physician", reviewOn: "", diagnosis: "x" }, now), /not signed/);
  const md = consultMarkdown(rec, generalSupport(rec, now), now);
  assert.ok(md.includes("与记录不一致：请核对") && md.includes("夜间痛醒"), md);
  // the clinician resolves each: the reading taken, or the record kept — stated again now, both in the audit
  const [melaena, night] = conflicts(rec);
  assert.equal(resolveConflict(rec, night, false, now), true);
  assert.equal(rec.consult.notes.find((n) => n.text === "夜间痛醒").state, "absent");
  assert.equal(resolveConflict(rec, melaena, true, now), true);
  assert.equal(rec.findings.melaena.state, "present");
  assert.deepEqual(conflicts(rec), []);
  assert.ok(rec.audit.some((a) => a.what === "conflict after freeze" && a.detail === "melaena: recorded absent, the assistant read present — the reading confirmed"));
  assert.ok(rec.audit.some((a) => a.detail.endsWith("recorded absent, the assistant read present — the record kept")));
  // melaena now recorded: the emergency closes routine care; a handoff is signed, nothing routine
  assert.equal(generalSupport(rec, now).gate.routine, false);
  assert.ok(!zh({ diagnosis: "x" }).includes("与记录不一致，须先核对：{0}"));
  assert.deepEqual(zh({ handoff: "转急诊" }), []);
  // a later reading that agrees, or one older than the record's statement, is no conflict
  addTurn(rec, agentTurn({ ...got, facts: [{ text: "黑便", state: "present", flag: "melaena" }] }, "Hospital · m"), now + MIN);
  assert.deepEqual(conflicts(rec), []);
  assert.deepEqual(validate(rec), []);
});

test("the review's E01: a next visit carries what lasts — a condition known to be present —; every negative, symptom, sign and red flag, the pregnancy and the reconciliation are asked again", () => {
  const w = patient();
  setFinding(w, "ckd", "present", T0);
  setFinding(w, "gi_bleed_history", "absent", T0);
  setFinding(w, "swelling", "absent", T0);
  setFinding(w, "meds_reconciled", "present", T0);
  setFinding(w, "pregnancy", "absent", T0);
  setFinding(w, "responded_exercise", "absent", T0);
  w.meds.push(Object.assign(medFrom("paracetamol", "m_pcm", T0), { status: "current", review: { role: "pharmacist", at: T0, note: "" } }));
  assert.equal(w.findings.hot_joint.state, "absent"); // the screen answered at the first visit
  const next = nextVisit(w, "cl_next00001", T0 + 30 * DAY);
  // CKD carried, with the time it was known; a known prior response as answered; nothing else
  assert.deepEqual(Object.keys(next.findings).sort(), ["ckd", "responded_exercise"]);
  assert.equal(next.findings.ckd.known, T0);
  assert.equal(next.meds.find((m) => m.id === "m_pcm").review, undefined); // a check was for that visit's combination
  // the screen of every pathway asked again: routine care waits on it
  assert.equal(support(next, { now: T0 + 30 * DAY }).gate.routine, false);
  assert.deepEqual(validate(next), []);
  // a consultation: the specialty's lasting conditions too — CKD, though the nephrology pack lists it —, the rest asked again
  const cons = consultOf("乏力两周", "nephrology");
  for (const id of U.FLAG_IDS) setFinding(cons, id, "absent", T0);
  setFinding(cons, "ckd", "present", T0);
  setFinding(cons, "neph_ckd_stage_4_5", "present", T0);
  setFinding(cons, "neph_aki", "absent", T0);
  const n2 = nextVisit(cons, "cl_next00002", T0 + 30 * DAY);
  assert.deepEqual(Object.keys(n2.findings).sort(), ["ckd", "neph_ckd_stage_4_5"]);
  assert.deepEqual(validate(n2), []);
});

test("the review's E02 and E03: a replay reads only what was known then; a frequency's opportunities are fixed when they are decided", () => {
  // E02: the first visit replayed at its own time — the next visit of its episode and outcomes reported later unseen
  const v1 = patient(T0);
  freeze(v1, T0 + MIN);
  decide(v1, { final: v1.plan.actions, verdicts: {}, role: "physician", reviewOn: "" }, T0 + 2 * MIN);
  const v2 = screened(nextVisit(v1, "cl_test00002", T0 + DAY), T0 + DAY);
  setFinding(v2, "activity_pain", "present", T0 + DAY);
  setFinding(v2, "morning_stiff_long", "absent", T0 + DAY);
  freeze(v2, T0 + DAY + MIN);
  decide(v2, { final: ["exercise"], verdicts: {}, role: "physician", reviewOn: "" }, T0 + DAY + 2 * MIN);
  addFollowUp(v2, { on: "", outcome: "better", walk: null, pain: null, used: [], done: ["exercise"], note: "" }, T0 + 30 * DAY);
  const other = patient(T0 - 2 * DAY);
  other.id = "cl_test00003";
  other.patient = "T2";
  freeze(other, T0 - DAY);
  decide(other, { final: other.plan.actions, verdicts: {}, role: "physician", reviewOn: "" }, T0 - DAY + MIN);
  addFollowUp(other, { on: "", outcome: "better", walk: null, pain: null, used: [], done: [], note: "" }, T0 + 10 * DAY);
  const then = support(v1, { now: T0 + 3 * MIN, records: [v1, v2, other] });
  assert.deepEqual(then.cases.mine.map((x) => [x.id, x.followed]), [["cl_test00003", ""]]);
  // read later, the other patient's outcome is known; this patient's next visit is still never a similar case of the first
  const later = support(v1, { now: T0 + 40 * DAY, records: [v1, v2, other] });
  assert.deepEqual(later.cases.mine.map((x) => [x.id, x.followed]), [["cl_test00003", "better"]]);
  // E03: one eligible opportunity, documented: 1/1 — and still 1/1 once a follow-up reports the action done
  const rec = walkthrough();
  rec.synthetic = false;
  const r1 = walkthrough();
  r1.id = "cl_rank00001";
  r1.patient = "P1";
  r1.synthetic = false;
  r1.plan.actions = [...r1.plan.actions, "walking_aid"];
  decide(r1, { final: r1.plan.actions, verdicts: {}, role: "physician", reviewOn: "" }, T0 + 5 * MIN);
  const o = { now: T0 + 10 * MIN, eligibleIn: () => true, synthetic: {}, sparse: {} };
  const count = (x) => [x.k, x.n, x.undecided];
  assert.deepEqual(count(frequency("walking_aid", rec, [r1], o)), [1, 1, 0]);
  addFollowUp(r1, { on: "", outcome: "better", walk: null, pain: null, used: [], done: ["walking_aid"], note: "" }, T0 + 20 * MIN);
  assert.deepEqual(count(frequency("walking_aid", rec, [r1], { ...o, now: T0 + 30 * MIN })), [1, 1, 0]);
  // replayed before it was decided: not yet a decision
  assert.deepEqual(count(frequency("walking_aid", rec, [r1], { ...o, now: T0 + 4 * MIN })), [0, 0, 1]);
});

test("the review's F01: past the tables' review date, routine advice waits and a decision is signed only with a manual review recorded — a handoff always", () => {
  const late = Date.parse("2027-06-12T10:00:00+08:00");
  const MANUAL = "规则已过复核期（{0}）：签署前须记录人工复核——由谁、依据哪些现行来源";
  const rec = consultOf();
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", T0);
  freeze(rec, T0 + MIN);
  const g = generalSupport(rec, late);
  assert.deepEqual([g.expired, g.lapsed.map((x) => x.by)], [true, ["2027-06-04", "2027-06-05", "2027-06-10"]]);
  assert.equal(generalSupport(rec, Date.parse("2027-06-04T23:00:00+08:00")).expired, false); // a date lapses at its end, in China
  const zh = (d) => generalProblems(rec, d, late).map((p) => p.zh);
  // a diagnosis alone no longer signs (the review's finding): the manual review, recorded
  assert.deepEqual(zh({ diagnosis: "紧张型头痛" }), [MANUAL]);
  assert.deepEqual(generalProblems(rec, { diagnosis: "紧张型头痛" }, late)[0].args, ["t:2027-06-04"]);
  assert.deepEqual(zh({ diagnosis: "紧张型头痛", manual: "医师按现行指南（2027 版）人工核对" }), []);
  signGeneral(rec, { role: "physician", reviewOn: "", diagnosis: "紧张型头痛", manual: "医师按现行指南（2027 版）人工核对" }, late);
  assert.equal(rec.decision.manual, "医师按现行指南（2027 版）人工核对");
  assert.deepEqual(validate(rec), []);
  // an emergency: the handoff alone, at once — no manual review asked of it
  const urgent = consultOf();
  for (const id of U.FLAG_IDS) setFinding(urgent, id, "absent", T0);
  setFinding(urgent, "thunderclap", "present", T0);
  freeze(urgent, T0 + MIN);
  assert.deepEqual(generalProblems(urgent, { handoff: "转急诊" }, late).map((p) => p.zh), []);
  // the knee pathway: its candidates wait, with the earliest date lapsed; its signature asks the same
  const w = patient();
  freeze(w, T0 + MIN);
  const s = support(w, { now: Date.parse("2027-06-06T10:00:00+08:00") });
  assert.deepEqual(s.knowledge.lapsed.map((x) => x.tables), ["knee", "universal"]);
  assert.ok(s.candidates.some((c) => c.reasons.some((r) => r.zh.startsWith("规则已过复核期") && r.args[0] === "t:2027-06-04")));
  assert.ok(signProblems(w, { final: [] }, late).some((p) => p.zh === MANUAL));
  assert.ok(!signProblems(w, { final: [], manual: "医师人工核对" }, late).some((p) => p.zh === MANUAL));
  assert.ok(!signProblems(w, { final: [] }, T0 + 2 * MIN).some((p) => p.zh === MANUAL));
});

test("the review's F03: an item citing a passage the assistant was not given is shown, never adopted; how often and how long a medicine is taken is a dose too", () => {
  const rec = consultOf();
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", T0);
  freeze(rec, T0 + MIN);
  const g = generalSupport(rec, T0 + MIN);
  const ctx = consultContext(rec, g.st, g.tri, { mode: "plan", search: true, fresh: [{ id: "jc_x.001", book: "jc_x", title: "某书", text: "頭痛，川芎茶調散主之，每服二錢" }] });
  const got = parseConsult(JSON.stringify({ action: "plan", say: "布洛芬每日三次，连用7天", items: [
    { kind: "medicine", text: "布洛芬", why: "止痛", cites: ["jc_x.001", "made_up"] },
    { kind: "medicine", text: "布洛芬，每日三次", why: "" },
    { kind: "medicine", text: "对乙酰氨基酚，连用7天", why: "" },
    { kind: "medicine", text: "ibuprofen bid for 7 days", why: "" },
    { kind: "formula", text: "川芎茶调散", why: "每日一剂，分两次温服", cites: ["jc_x.001"] },
    { kind: "nondrug", text: "有氧运动，每周三次", why: "" },
    { kind: "nondrug", text: "布洛芬 每日三次", why: "" }] }), ctx);
  assert.equal(got.say, "");
  assert.deepEqual(got.items.map((i) => [i.text, i.dosed, Boolean(i.unverified)]), [
    ["布洛芬", false, true], // a citation it was not given: not verified, its recommendation with it
    ["", true, false], ["", true, false], ["", true, false], ["", true, false],
    ["有氧运动，每周三次", false, false], // how often to exercise is no dose
    ["", true, false]]); // a medicine named in a non-drug item: its regimen is a dose
  // kept with the turn, for the discussion; never adopted (the view)
  addTurn(rec, agentTurn(got, "Hospital · m"), T0 + 2 * MIN);
  assert.equal(rec.consult.turns.at(-1).items[0].unverified, true);
  assert.deepEqual(validate(rec), []);
});

test("the review's F04 and F05: what a decision was signed on is kept; what changed since is shown; a revision keeps the one before; the summary exports only what is current", () => {
  const rec = consultOf();
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", T0);
  freeze(rec, T0 + MIN);
  const g0 = generalSupport(rec, T0 + MIN);
  const ctx = consultContext(rec, g0.st, g0.tri, { mode: "plan", search: false });
  addTurn(rec, agentTurn(parseConsult(JSON.stringify({ action: "plan", say: "", items: [{ kind: "nondrug", text: "放松训练", why: "" }] }), ctx), "Hospital · m"), T0 + 2 * MIN);
  const md0 = consultMarkdown(rec, generalSupport(rec, T0 + 3 * MIN), T0 + 3 * MIN);
  assert.ok(md0.includes("助手的方案（草案") && md0.includes("放松训练"));
  signGeneral(rec, { role: "physician", reviewOn: "", diagnosis: "紧张型头痛", items: [{ id: "d1", kind: "nondrug", text: "放松训练", by: "assistant" }] }, T0 + 3 * MIN);
  // signed: its basis kept, nothing changed yet; the draft no longer exported as a plan to adopt
  assert.equal(rec.decision.basis.findings.melaena, "absent");
  assert.deepEqual(changedSince(rec), { findings: [], meds: [], notes: [], vitals: false, scores: false });
  let md = consultMarkdown(rec, generalSupport(rec, T0 + 4 * MIN), T0 + 4 * MIN);
  assert.ok(md.includes("已签署：助手的草案不再是待采用的方案") && !md.includes("助手的方案（草案"), md);
  // melaena recorded after the signature: the change shown; the routine item no longer current; a revision asked
  setFinding(rec, "melaena", "present", T0 + 5 * MIN);
  assert.deepEqual(changedSince(rec).findings, ["melaena"]);
  md = consultMarkdown(rec, generalSupport(rec, T0 + 6 * MIN), T0 + 6 * MIN);
  assert.ok(md.includes("签署后记录有变化") && md.includes("决策中的常规项目暂停"), md);
  // the revision: the handoff now; the decision before it kept whole
  signGeneral(rec, { role: "physician", reviewOn: "", handoff: "转急诊：疑似上消化道出血" }, T0 + 7 * MIN);
  assert.equal(rec.revisions.length, 1);
  assert.equal(rec.revisions[0].diagnosis, "紧张型头痛");
  assert.deepEqual(rec.revisions[0].items.map((i) => i.text), ["放松训练"]);
  assert.equal(rec.decision.handoff, "转急诊：疑似上消化道出血");
  assert.deepEqual(changedSince(rec).findings, []);
  assert.ok(rec.audit.some((a) => a.what === "decision revised"));
  assert.deepEqual(validate(rec), []);
  md = consultMarkdown(rec, generalSupport(rec, T0 + 8 * MIN), T0 + 8 * MIN);
  assert.ok(md.includes("修订历史") && md.includes("紧张型头痛"), md);
  // a damaged basis, or revisions without a current decision, refused
  const broken = structuredClone(rec);
  broken.decision.basis.findings.melaena = "maybe";
  assert.ok(validate(broken).includes("decision basis"));
  const orphan = structuredClone(rec);
  orphan.decision = null;
  assert.ok(validate(orphan).includes("revisions"));
  // the knee pathway alike: what changed since, the routine plan no longer current, a re-signature keeping the one before
  const w = patient();
  freeze(w, T0 + MIN);
  sign(w, { final: w.plan.actions, verdicts: {}, role: "physician", reviewOn: "" }, T0 + 2 * MIN);
  setFinding(w, "hot_joint", "present", T0 + 3 * MIN);
  setFinding(w, "swelling", "present", T0 + 3 * MIN); // a hot, swollen joint: suspected septic arthritis
  assert.deepEqual(changedSince(w).findings, ["hot_joint", "swelling"]);
  const kmd = encounterMarkdown(w, support(w, { now: T0 + 4 * MIN }), T0 + 4 * MIN);
  assert.ok(kmd.includes("签署后记录有变化") && kmd.includes("决策中的常规项目暂停"), kmd);
  sign(w, { final: [], verdicts: {}, role: "physician", reviewOn: "", handoff: "转急诊：疑似化脓性关节炎" }, T0 + 5 * MIN);
  assert.deepEqual([w.revisions.length, w.revisions[0].final], [1, ["education", "exercise", "review"]]);
  assert.deepEqual(validate(w), []);
});

test("the independent review: an avoidance said of something else, a block whatever the status, a drug named by its ingredient", () => {
  const rec = consultOf();
  const now = T0 + 2 * MIN;
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", now);
  setFinding(rec, "allergy_nsaid", "present", now);
  setFinding(rec, "meds_reconciled", "present", now);
  freeze(rec, now);
  const zh = (d) => generalProblems(rec, d, now).map((p) => p.zh);
  const BLOCK = "禁用、不能在此采纳：{0}。若禁忌的依据有误，请先修改事实。";
  const own = (text) => ({ id: "d1", kind: "medicine", text, by: "clinician" });
  // "(avoid an empty stomach)" is said of how it is taken: the ibuprofen is proposed, entered and blocked
  assert.ok(zh({ diagnosis: "x", items: [own("布洛芬缓释胶囊（避免空腹服用）")] }).includes("计划项目中的药物不在用药列表中（已删除、已停用或未登记）：{0}。请在用药中登记，或修改该项目。"));
  rec.meds.push(medFrom("ibuprofen", "sel_i1", now));
  assert.ok(zh({ diagnosis: "x", handoff: "医师", items: [own("布洛芬缓释胶囊（避免空腹服用）")] }).includes(BLOCK));
  // the entry switched to "taken now", the item still naming it: still blocked
  rec.meds.find((m) => m.id === "sel_i1").status = "current";
  assert.ok(zh({ diagnosis: "x", handoff: "医师", items: [own("布洛芬")] }).includes(BLOCK));
  // taken now, contraindicated, and not in the plan: who resolves it
  assert.deepEqual(zh({ diagnosis: "x" }), ["正在使用的药物有禁忌：{0}。请在交接中写明由谁、何时处理（如停用）。"]);
  assert.deepEqual(zh({ diagnosis: "x", handoff: "医师——今日停用布洛芬" }), []);
  rec.meds = [];
  // a drug the tables know only as an ingredient: an entry holding it, and its class read — the allergy blocks it
  assert.deepEqual(medicineReferences(rec, [own("萘普生")], "x").map((p) => p.args), [["i:naproxen"]]);
  rec.meds.push(Object.assign(medFrom("custom", "sel_n1", now), { product: "custom", name: "萘普生", status: "proposed", items: [{ ingredient: "naproxen", mg: null }] }));
  assert.deepEqual(medicineReferences(rec, [own("萘普生")], "x"), []);
  assert.ok(zh({ diagnosis: "x", handoff: "药师核对", items: [own("萘普生")] }).includes(BLOCK));
  // an aspirin allergy contraindicates low-dose aspirin too
  rec.meds = [medFrom("aspirin_low", "sel_a1", now)];
  assert.ok(reviewMeds(rec.meds, { allergy_nsaid: "present" }).problems.some((p) => p.id === "aspirin_allergy" && p.sev === "block"));
  assert.ok(zh({ diagnosis: "x", handoff: "医师", items: [own("阿司匹林")] }).includes(BLOCK));
});

test("the independent review: scores read the recorded vital signs and the screen; a regimen in more of its forms; a signature's basis as long as its notes", () => {
  // the PE Wells score with a heart rate of 105 recorded: its item from the record — "the rest none" cannot undo it
  const vitals = { rr: 16, spo2: 98, o2: false, sbp: 120, hr: 105, acvpu: "A", temp: 36.8, known: T0 };
  const who = { sex: "female", age: 50, st: {}, vitals };
  const rest = (id, values) => Object.fromEntries(SCORES[id].items.filter((i) => !(i.id in values)).map((i) => [i.id, false]));
  const pe = scoreOf(SCORES.wells_pe, { ...rest("wells_pe", { dvt_signs: true }), dvt_signs: true }, who);
  assert.deepEqual([pe.derived.hr100, pe.complete, pe.total, pe.band.startsWith("> 4 分")], [true, true, 4.5, true]);
  assert.equal(scoreOf(SCORES.wells_pe, {}, { ...who, vitals: { ...vitals, hr: 100 } }).derived.hr100, false); // more than 100
  // CRB65 with a respiratory rate of 32 and a systolic of 85: 2 from the record, never "0, low risk"
  const crb = scoreOf(SCORES.crb65, { confusion: false }, { sex: "male", age: 40, st: {}, vitals: { ...vitals, rr: 32, sbp: 85 } });
  assert.deepEqual([crb.derived.rr30, crb.derived.bp, crb.total, crb.complete], [true, true, 2, true]);
  // a systolic of 120 says nothing of the diastolic: the item stays the clinician's
  assert.equal(scoreOf(SCORES.crb65, {}, { sex: "male", age: 40, st: {}, vitals }).derived.bp, undefined);
  // confusion: from the screen, or from ACVPU below Alert
  assert.equal(scoreOf(SCORES.crb65, {}, { st: { reduced_consciousness: "present" } }).derived.confusion, true);
  assert.equal(scoreOf(SCORES.crb65, {}, { st: {}, vitals: { ...vitals, acvpu: "C" } }).derived.confusion, true);
  // how often and how long, in more of the ways advice writes them
  for (const t of ["three times daily", "3 times daily", "3x daily", "bd", "od", "nocte", "for up to 7 days", "for 1-2 weeks", "日三次", "每日服两次", "早晚各一次", "服一周", "疗程为两周"]) {
    assert.ok(regimen(t, {}).length, t);
  }
  for (const t of ["疼痛3个月", "加强锻炼，每周三次", "腹痛两天"]) assert.deepEqual(regimen(t, {}), [], t);
  // a signature's basis keeps every fact in words the record may hold, and the record stays valid
  const rec = consultOf();
  for (let i = 0; i < 260; i++) addNote(rec, `要点${i}`, "present", "clinician", T0);
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", T0);
  freeze(rec, T0 + MIN);
  signGeneral(rec, { role: "physician", reviewOn: "", diagnosis: "x" }, T0 + 2 * MIN);
  assert.equal(rec.decision.basis.notes.length, 260);
  assert.deepEqual(validate(rec), []);
});

test("the independent review: what a closed gate paused is kept, shown, not carried, and taken up again only once reviewed; a closed gate pauses every tier", () => {
  // the knee: a hot, swollen joint — the handoff signed, the gel and the plan's items paused
  const w = patient();
  setFinding(w, "allergy_nsaid", "absent", T0);
  setFinding(w, "meds_reconciled", "present", T0);
  w.meds.push(medFrom("diclofenac_gel", "sel_g1", T0));
  freeze(w, T0 + MIN);
  setFinding(w, "hot_joint", "present", T0 + 2 * MIN);
  setFinding(w, "swelling", "present", T0 + 2 * MIN);
  sign(w, { final: [], verdicts: {}, role: "physician", reviewOn: "", handoff: "转急诊：疑似化脓性关节炎" }, T0 + 3 * MIN);
  assert.ok(w.decision.paused.includes("m:sel_g1") && w.decision.paused.includes("a:exercise"), w.decision.paused.join(","));
  assert.ok(encounterMarkdown(w, support(w, { now: T0 + 4 * MIN }), T0 + 4 * MIN).includes("暂停的项目（风险排除后重新评估）"));
  // never carried to the next visit as a proposal: it was never approved
  assert.ok(!nextVisit(w, "cl_next00009", T0 + DAY).meds.some((m) => m.id === "sel_g1"));
  // the joint cleared: a revision taking the gel and the plan up again — only once reviewed
  setFinding(w, "hot_joint", "absent", T0 + 5 * MIN);
  setFinding(w, "swelling", "absent", T0 + 5 * MIN);
  const RESUME = "此前因风险暂停的项目：{0}。确认风险已排除并重新评估后，勾选确认再恢复。";
  assert.ok(signProblems(w, { final: ["education", "exercise", "review"] }, T0 + 6 * MIN).some((p) => p.zh === RESUME));
  assert.ok(!signProblems(w, { final: ["education", "exercise", "review"], resume: true }, T0 + 6 * MIN).some((p) => p.zh === RESUME));
  sign(w, { final: ["education", "exercise", "review"], verdicts: {}, role: "physician", reviewOn: "", resume: true }, T0 + 6 * MIN);
  assert.ok(w.decision.resumed.includes("m:sel_g1") && w.decision.resumed.includes("a:exercise"));
  assert.deepEqual(validate(w), []);
  // a consultation: the routine items of a handoff kept with the decision, paused — not signed, not lost
  const rec = consultOf();
  freeze(rec, T0 + MIN);
  signGeneral(rec, { role: "physician", reviewOn: "", handoff: "转急诊", items: [{ id: "d1", kind: "nondrug", text: "放松训练", by: "clinician" },
    { id: "d2", kind: "referral", text: "神经内科急会诊", by: "clinician" }] }, T0 + 2 * MIN);
  assert.deepEqual(rec.decision.items.map((i) => i.text), ["神经内科急会诊"]);
  assert.deepEqual(rec.decision.paused, ["i:nondrug:放松训练"]);
  // the screen completed: the item taken up again only once reviewed
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", T0 + 3 * MIN);
  const items = [{ id: "d1", kind: "nondrug", text: "放松训练", by: "clinician" }];
  assert.ok(generalProblems(rec, { diagnosis: "x", items }, T0 + 4 * MIN).some((p) => p.zh === RESUME));
  signGeneral(rec, { role: "physician", reviewOn: "", diagnosis: "紧张型头痛", items, resume: true }, T0 + 4 * MIN);
  assert.deepEqual(rec.decision.resumed, ["i:nondrug:放松训练"]);
  assert.deepEqual(validate(rec), []);
  // a child of 12 on the adult knee pathway: every routine tier paused, saying why — in the support and the export
  const child = screened(demoEncounter("cl_demo00012", T0)); // the urgent questions answered: the age is what closes it
  setMeasure(child, "age", 12, T0);
  freeze(child, T0 + MIN);
  const s = support(child, { now: T0 + 2 * MIN });
  assert.equal(s.gate.why, "child");
  assert.ok(!s.candidates.some((c) => c.tier === "required" || c.tier === "optional" || c.tier === "pending"), s.candidates.map((c) => `${c.id}:${c.tier}`).join(" "));
  assert.ok(s.candidates.some((c) => c.tier === "suppressed" && c.reasons.some((r) => r.zh === "本路径仅适用于16岁及以上：常规方案不适用，请按儿科评估")));
  const md = encounterMarkdown(child, s, T0 + 2 * MIN);
  assert.ok(!md.includes("**必需**") && !md.includes("**可选**"), md);
});

// ------------------------------------------------------------------ each specialty's own content, the scores, the backup

test("every specialty has its pack; every pack's scores exist; every rule names a source the tables hold, with its words", () => {
  assert.deepEqual(SPECIALTIES.filter((x) => !SP.SPECIALTY_PACKS[x.id]).map((x) => x.id), []);
  assert.deepEqual(SP.unknownScores(), []);
  const ids = new Set();
  /** @type {Map<string, string>} a finding two specialties share (cord compression in neurology and oncology) is worded the same in both */
  const worded = new Map();
  for (const [name, pk] of Object.entries(SP.SPECIALTY_PACKS)) {
    const own = new Set();
    for (const f of pk.flags) {
      // its own (worded here), or one of the knee pack's tables, shown by its words there — never a universal one again
      assert.ok(!U.FLAG_IDS.includes(f.id), `${name}: ${f.id} is universal`);
      if (!f.zh) { assert.ok(K.FINDINGS.some((x) => x.id === f.id), `${name}: ${f.id} has no words`); continue; }
      assert.ok(!K.FINDINGS.some((x) => x.id === f.id), `${name}: ${f.id} redefines a finding`);
      assert.ok(!own.has(f.id), `${name}: ${f.id} twice`);
      assert.ok(!worded.has(f.id) || worded.get(f.id) === f.zh, `${name}: ${f.id} worded otherwise in another specialty`);
      own.add(f.id);
      ids.add(f.id);
      worded.set(f.id, f.zh);
    }
    for (const r of pk.rules) {
      assert.ok(["emergency", "urgent", "soon", "block", "caution"].includes(r.level), r.id);
      assert.ok(r.src.length && r.src.every(([id]) => SP.SPECIALTY_SOURCES[id] || U.UNIVERSAL_SOURCES[id]), `${r.id}: a source the tables do not hold`);
      assert.ok(r.quote.length > 20, `${r.id}: the source's own words`);
      // the rule reads only findings the record may hold
      const read = new Set(SP.ruleReads(r));
      assert.ok(read.size, `${r.id}: reads nothing its text names`);
      for (const id of read) assert.ok(ids.has(id) || pk.flags.some((f) => f.id === id) || U.FLAG_IDS.includes(id) || K.FINDINGS.some((x) => x.id === id) || /^age_\d+$/.test(id), `${r.id} reads ${id}`);
    }
  }
  for (const sc of Object.values(SCORES)) for (const [id] of sc.src) assert.ok(SP.SPECIALTY_SOURCES[id] || U.UNIVERSAL_SOURCES[id], `${sc.id}: ${id}`);
});

test("the scores as their sources define them: points summed, levels and 0–3 items complete only when all answered, the band reached; nothing else accepted", () => {
  // every item answered: what is not ticked here answered "no", explicitly (a score is complete only so: the review's B01)
  const no = (id) => Object.fromEntries(SCORES[id].items.filter((i) => !("unit" in i) && !("levels" in i) && SCORES[id].kind !== "likert").map((i) => [i.id, false]));
  const total = (id, values) => scoreOf(SCORES[id], { ...no(id), ...values });
  // NG250: 0 low, 1 and 2 intermediate (1 may stay in primary care, 2 is referred), 3–4 high
  const crb = (v) => total("crb65", v).band.slice(0, 3);
  assert.deepEqual([total("crb65", {}).total, crb({})], [0, "0 分"]);
  // the review's B01–B02: one item answered is not a score — a subtotal and its range, the unanswered items, no category
  const one = scoreOf(SCORES.wells_pe, { dvt_signs: true });
  assert.deepEqual([one.complete, one.total, one.low, one.high, one.band, one.missing.length], [false, 3, 3, 12.5, "", 6]);
  const two = scoreOf(SCORES.wells_pe, { dvt_signs: true, hr100: true });
  assert.deepEqual([two.complete, two.total, two.band], [false, 4.5, ""]); // past the threshold, still no category while items are open
  // the negative item of the DVT Wells score lowers the lower bound
  assert.deepEqual([scoreOf(SCORES.wells_dvt, {}).low, scoreOf(SCORES.wells_dvt, {}).high], [-2, 9]);
  for (const id of ["crb65", "wells_pe", "wells_dvt", "chads_vasc", "orbit", "feverpain", "centor", "seven_point"]) {
    const first = SCORES[id].items[0].id;
    assert.equal(scoreOf(SCORES[id], { [first]: true }).complete, false, `${id}: complete after its first item`);
  }
  assert.equal(crb({ age65: true }), "1 分");
  assert.equal(crb({ confusion: true, age65: true }), "2 分");
  assert.equal(crb({ confusion: true, rr30: true, bp: true }), "3–4");
  assert.ok(total("crb65", { age65: true }).band.includes("当日急诊"));
  // NG158 tables 2 and 1: PE likely above 4, DVT likely from 2
  const pe = total("wells_pe", { hr100: true, immobile: true, haemoptysis: true });
  assert.deepEqual([pe.total, pe.band.startsWith("≤ 4 分：肺栓塞可能性小")], [4, true]);
  assert.ok(total("wells_pe", { dvt_signs: true, hr100: true }).band.startsWith("> 4 分：肺栓塞可能"));
  const dvt = total("wells_dvt", { leg: true, alt: true });
  assert.deepEqual([dvt.total, dvt.band.startsWith("≤ 1 分")], [-1, true]);
  assert.ok(total("wells_dvt", { leg: true, pitting: true }).band.startsWith("≥ 2 分：深静脉血栓可能"));
  // NG196: a woman's 1 is her sex alone (very low risk); 2 or more, anticoagulation offered
  assert.equal(total("chads_vasc", { htn: true, age75: true, female: true }).total, 4);
  assert.ok(total("chads_vasc", { female: true }).band.includes("女性（仅性别得分"));
  assert.ok(total("chads_vasc", { female: true, htn: true }).band.startsWith("≥ 2 分"));
  assert.equal(total("orbit", { hb: true, age74: true }).band, "3 分：中出血风险");
  assert.ok(SCORES.orbit.note?.includes("不作为决定是否抗凝的界值"));
  // every score's source is one the page lists, and its words are the source's when given
  for (const sc of Object.values(SCORES)) for (const [key] of sc.src) assert.ok(SP.SPECIALTY_SOURCES[key] || U.UNIVERSAL_SOURCES[key], `${sc.id}: ${key}`);
  assert.equal(total("gcs", { eye: 4, verbal: 5 }).complete, false);
  assert.deepEqual([total("gcs", { eye: 2, verbal: 2, motor: 4 }).total, total("gcs", { eye: 2, verbal: 2, motor: 4 }).complete], [8, true]);
  const phq = Object.fromEntries(SCORES.phq9.items.map((i) => [i.id, 1]));
  assert.deepEqual([total("phq9", phq).total, total("phq9", phq).band], [9, "5–9 分：轻度"]);
  assert.deepEqual(total("phq9", phq).ask, ["suicidal_intent", "self_harm"]); // its ninth item not "not at all": the self-harm questions now
  assert.deepEqual(total("phq9", { ...phq, q9: 0 }).ask, []);
  assert.equal(total("gad7", Object.fromEntries(SCORES.gad7.items.map((i) => [i.id, 2]))).band, "10–14 分：中度");
  // Glasgow-Blatchford: measured values in their bands, haemoglobin's by sex (CG141's table 9)
  const gbs = (values, sex) => scoreOf(SCORES.gbs, { ...no("gbs"), ...values }, { sex });
  assert.equal(gbs({ urea: 5, hb: 140, sbp: 120 }, "male").band, "0 分：可考虑早期出院（NICE 以 0 分为界）");
  assert.deepEqual([gbs({ urea: 6.5, hb: 125, sbp: 105, melaena: true }, "male").total, gbs({ urea: 6.5, hb: 125, sbp: 105, melaena: true }, "female").total], [5, 4]);
  assert.equal(gbs({ urea: 30, hb: 90, sbp: 85, pulse: true, syncope: true, hepatic: true, cardiac: true, melaena: true }, "female").total, 23);
  // the sex unknown: haemoglobin banded where both sexes' bands agree; otherwise open, its range both sexes' readings —
  // never a zero (the independent review: urea 5 and Hb 85 showed "0–0")
  assert.deepEqual([gbs({ urea: 5, hb: 140, sbp: 120 }, null).complete, gbs({ urea: 5, hb: 140, sbp: 120 }, null).total], [true, 0]);
  assert.deepEqual([gbs({ urea: 5, hb: 85, sbp: 120 }, null).complete, gbs({ urea: 5, hb: 85, sbp: 120 }, null).total], [true, 6]);
  const hb125 = gbs({ urea: 5, hb: 125, sbp: 120 }, null);
  assert.deepEqual([hb125.complete, hb125.low, hb125.high, hb125.band], [false, 0, 1, ""]);
  const open85 = scoreOf(SCORES.gbs, { urea: 5, hb: 85 }, {});
  assert.ok(open85.low >= 6 && open85.high > open85.low, JSON.stringify(open85));
  // the review's B03: melaena recorded and a pulse of 105 — taken from the record, never a zero with early discharge
  const bleed = scoreOf(SCORES.gbs, { urea: 5, hb: 140 }, { sex: "male", st: { melaena: "present" }, vitals: { hr: 105, sbp: 120 } });
  assert.deepEqual([bleed.derived, bleed.complete, bleed.total, bleed.band], [{ sbp: 120, pulse: true, melaena: true }, false, 2, ""]);
  const answered = scoreOf(SCORES.gbs, { urea: 5, hb: 140, syncope: false, hepatic: false, cardiac: false }, { sex: "male", st: { melaena: "present" }, vitals: { hr: 105, sbp: 120 } });
  assert.deepEqual([answered.complete, answered.total, answered.band], [true, 2, "> 0 分：可能需要干预"]);
  // a box ticked "no" before the record said otherwise: the record's word stands
  assert.equal(scoreOf(SCORES.gbs, { urea: 5, hb: 140, melaena: false, pulse: false }, { sex: "male", st: { melaena: "present" }, vitals: { hr: 105, sbp: 120 } }).total, 2);
  assert.equal(valuesOk("gbs", { urea: "5" }), false);
  for (const [id, bad] of [["crb65", { confusion: 1 }], ["crb65", { nosuch: true }], ["gcs", { eye: 5 }], ["phq9", { q1: 4 }], ["nosuch", {}]]) assert.equal(valuesOk(id, bad), false, `${id} ${JSON.stringify(bad)}`);
  // recorded with the encounter, refused when out of bounds, validated whole
  const rec = consultOf();
  assert.ok(setScore(rec, "crb65", "confusion", true, T0));
  assert.equal(setScore(rec, "gcs", "eye", 7, T0), false);
  assert.equal(setScore(rec, "nosuch", "x", true, T0), false);
  assert.deepEqual(validate(rec), []);
  const bad = structuredClone(rec);
  bad.consult.scores.crb65.values.confusion = "yes";
  assert.ok(validate(bad).includes("consult scores"));
});

test("a specialty's own rules in the screen: its findings asked as its rules need them (only the universal ones must all be answered); one met at 'soon' asks who refers without stopping the plan", () => {
  const pack = { flags: ["zz_lump"], rules: [{ id: "zz_refer", level: /** @type {const} */ ("soon"), when: (f) => f.is("zz_lump") }, { id: "zz_now", level: /** @type {const} */ ("emergency"), when: (f) => f.is("zz_lump") && f.is("fever") }] };
  const st = Object.fromEntries(U.FLAG_IDS.map((id) => [id, "absent"]));
  let t = triage(st, null, { age: 50 }, pack);
  assert.deepEqual([t.screened, t.unscreened, t.soon, t.met], [true, [], [], []]);
  t = triage({ ...st, zz_lump: "present" }, null, { age: 50 }, pack);
  assert.deepEqual([t.soon, t.met, t.screened], [[{ id: "zz_refer" }], [], true]);
  t = triage({ ...st, zz_lump: "present", fever: "present" }, null, { age: 50 }, pack);
  assert.deepEqual(t.met.map((m) => m.id), ["zz_now"]);
});

test("the backup: every encounter in one file, restored under its own id; one this browser holds left as it is; a damaged or identifying one refused", () => {
  const a = consultOf(), b = walkthrough();
  b.id = "cl_bk000002";
  const { text, left } = backupJSON([a, b], T0);
  assert.deepEqual(left, []);
  let r = readBackup(text, new Set([a.id]), T0 + MIN);
  assert.deepEqual([r.restored.map((x) => x.id), r.kept, r.refused, r.problem], [[b.id], 1, 0, ""]);
  assert.ok(r.restored[0].audit.at(-1).what === "restored");
  const data = JSON.parse(text);
  data.encounters[1].consult = { specialty: "nosuch" };
  data.encounters.push({ ...structuredClone(a), id: "cl_bk000003", patient: "P1", goalNote: "电话 13812345678" });
  r = readBackup(JSON.stringify(data), new Set(), T0 + MIN);
  assert.deepEqual([r.restored.map((x) => x.id), r.refused], [[a.id], 2]);
  assert.equal(readBackup("{}", new Set(), T0).problem, "format");
  // an identifier in one: that one left out of the file, and said so
  const leak = structuredClone(a);
  leak.id = "cl_bk000004";
  leak.goalNote = "电话 13812345678";
  assert.deepEqual(backupJSON([a, leak], T0).left, ["cl_bk000004"]);
});

test("a consultation's decision records the versions of the tables it was made under", () => {
  const rec = consultOf();
  freeze(rec, T0 + MIN);
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", T0 + MIN);
  signGeneral(rec, { role: "physician", reviewOn: "", diagnosis: "紧张型头痛" }, T0 + 2 * MIN);
  assert.equal(rec.decision.tables, `${U.UNIVERSAL_VERSION} · ${SP.SPECIALTY_VERSION}`);
  assert.deepEqual(validate(rec), []);
});


test("every specialty's every rule: met at its level when all it reads is present, never when all is absent, asking what it waits on when part is", () => {
  const universalAbsent = Object.fromEntries(U.FLAG_IDS.map((id) => [id, "absent"]));
  for (const [name, pk] of Object.entries(SP.SPECIALTY_PACKS)) {
    const own = { flags: pk.flags.map((f) => f.id), rules: pk.rules };
    for (const r of pk.rules) {
      const read = new Set(SP.ruleReads(r)), negated = new Set(SP.ruleNegates(r));
      // "all it reads present": what it reads as absent (male: not female) is absent then, and present when the rest is absent
      const flip = { present: "absent", absent: "present" };
      const all = (state) => ({ ...universalAbsent, ...Object.fromEntries([...read].map((id) => [id, negated.has(id) ? flip[state] : state])) });
      const on = triage(all("present"), null, { age: 40 }, own);
      const where = r.level === "soon" ? on.soon : r.level === "block" ? on.blocks : r.level === "caution" ? on.cautions : on.met;
      assert.ok(where.some((x) => x.id === r.id), `${name}: ${r.id} not met with all it reads present`);
      const off = triage(all("absent"), null, { age: 40 }, own);
      assert.ok(![...off.met, ...off.soon, ...off.blocks, ...off.cautions, ...off.pending].some((x) => x.id === r.id), `${name}: ${r.id} met or pending with all absent`);
      // one finding present, the others unknown: not met yet, and what it waits on is asked
      const ages = [...read].filter((id) => /^age_\d+$/.test(id));
      const first = [...read].find((id) => !ages.includes(id) && !negated.has(id) && !K.DERIVED.includes(id)); // a finding reported, not a measure
      if (first) {
        // what the rule reads unknown (the universal screen's among them), the rest of the screen answered
        const rest = Object.fromEntries(Object.entries(universalAbsent).filter(([id]) => !read.has(id)));
        const part = triage({ ...rest, [first]: "present" }, null, { age: 40 }, own);
        const met = [...part.met, ...part.soon, ...part.blocks, ...part.cautions].some((x) => x.id === r.id);
        if (!met) assert.ok(part.pending.some((x) => x.id === r.id && x.waits.length), `${name}: ${r.id} neither met nor asking with ${first} present`);
      }
      // an age reached asks nothing by itself: a finding must be reported first
      for (const a of ages) {
        const old = triage({ ...universalAbsent, ...SP.ageStates(Number(a.slice(4)) + 10) }, null, { age: 40 }, own);
        assert.ok(!old.pending.some((x) => x.id === r.id), `${name}: ${r.id} asks at ${a} with nothing reported`);
      }
    }
  }
});

test("clinical vignettes, one or more in every specialty: the alert its source calls for, and no other that does not belong", () => {
  /**
   * A consultation in `specialty`: the age and sex recorded, what is named present, the rest of the universal screen
   * answered absent; what the screen then shows, by level.
   */
  const seen = (specialty, age, sex, present, absent = []) => {
    const rec = newEncounter({ id: "cl_vign0001", now: T0, synthetic: true, consult: { specialty, complaint: "vignette", pack: "" } });
    setMeasure(rec, "age", age, T0);
    setMeasure(rec, "sex", sex, T0);
    for (const id of U.FLAG_IDS) if (!present.includes(id)) setFinding(rec, id, "absent", T0);
    for (const id of present) assert.ok(setFinding(rec, id, "present", T0), `${specialty}: ${id} is no finding the record takes`);
    for (const id of absent) setFinding(rec, id, "absent", T0);
    const { tri } = generalSupport(rec, T0);
    const ids = (xs) => xs.map((x) => x.id);
    return { met: ids(tri.met), soon: ids(tri.soon), blocks: ids(tri.blocks), cautions: ids(tri.cautions), pending: ids(tri.pending), any: [...ids(tri.met), ...ids(tri.soon), ...ids(tri.blocks), ...ids(tri.cautions)] };
  };
  const V = [
    // [specialty, age, sex, present, where it shows, the rule, rules it must not show]
    ["oncology", 62, "male", ["cancer_history", "mscc_limb_weakness"], "met", "onco_mscc", ["u_stroke"]], // both legs weak: not a stroke
    ["neurology", 58, "female", ["cancer_history", "mscc_gait"], "met", "neur_mscc", ["u_stroke"]],
    ["urology", 72, "male", ["urol_acute_retention"], "met", "urol_acute_retention", []],
    ["obstetrics", 29, "female", ["pregnancy", "obgy_24w", "vaginal_bleeding"], "met", "obgy_aph", ["u_early_bleed"]], // painless: not the early rule
    ["obstetrics", 31, "female", ["pregnancy", "obgy_24w", "obgy_rfm"], "met", "obgy_rfm", []],
    ["obstetrics", 60, "female", ["obgy_pmb"], "soon", "obgy_pmb", []],
    ["paediatrics", 0.2, "female", ["fever", "paed_under_3m"], "met", "paed_fever_red", []],
    ["paediatrics", 1, "male", ["paed_bronchiolitis", "paed_apnoea"], "met", "paed_bronchiolitis_emergency", []],
    ["psychiatry", 78, "female", ["psyc_change_cognition"], "met", "psyc_delirium", []],
    ["psychiatry", 19, "male", ["psyc_psychotic_symptoms", "psyc_first_episode"], "met", "psyc_first_episode_psychosis", []],
    ["dermatology", 45, "male", ["derm_cellulitis", "derm_necrotising"], "met", "derm_cellulitis_serious", []],
    ["dermatology", 40, "female", ["derm_sjs_ten"], "met", "derm_sjs_ten", []],
    ["ophthalmology", 33, "male", ["opht_chemical_injury"], "met", "opht_eye_trauma_severe", []],
    ["ophthalmology", 70, "female", ["opht_visual_loss_or_diplopia", "opht_jaw_claudication"], "met", "opht_gca_visual", []],
    ["ent", 50, "male", ["ent_hl_sudden_3d", "ent_hl_within_30d", "ent_hl_not_ear_cause"], "met", "ent_sudden_hearing_loss", []],
    ["stomatology", 35, "female", ["stom_oral_swelling", "stom_breathing_difficulty"], "met", "stom_airway_compromise", []],
    ["stomatology", 9, "male", ["stom_permanent_tooth_avulsed"], "met", "stom_avulsed_permanent_tooth", []],
    ["surgery", 71, "male", ["surg_new_abdo_back_pain", "surg_smoker"], "met", "surg_ruptured_aaa", []],
    ["surgery", 55, "female", ["surg_groin_hernia", "surg_hernia_strangulation"], "met", "surg_strangulated_hernia", []],
    ["infectious", 30, "male", ["infe_malaria_area_travel", "fever"], "met", "infe_malaria", []],
    ["infectious", 66, "female", ["infe_suspected_infection", "infe_rr_25_plus"], "met", "infe_sepsis_high_risk", []],
    ["gastroenterology", 61, "male", ["gast_dysphagia"], "soon", "gast_upper_gi_cancer", []],
    ["gastroenterology", 70, "female", ["gast_lgib", "gast_shock_index_over_1"], "met", "gast_lgib_unstable", []],
    ["emergency", 24, "male", ["emer_seizure_5min"], "met", "emer_status_epilepticus", []],
    ["rheumatology", 74, "female", ["rheu_new_headache", "rheu_jaw_claudication"], "met", "rheu_gca", []],
    ["rheumatology", 46, "female", ["rheu_persistent_synovitis", "rheu_small_joints"], "soon", "rheu_persistent_synovitis", []],
    ["orthopaedics", 52, "male", ["orth_red_swollen_joint"], "met", "orth_septic_joint", []],
    ["orthopaedics", 23, "male", ["orth_open_fracture"], "met", "orth_open_fracture", []],
    ["rehabilitation", 41, "male", ["rehb_sci_t6", "rehb_sbp_rise_20"], "met", "rehb_autonomic_dysreflexia", []],
    ["general", 64, "female", ["gp_appetite_loss"], "soon", "gp_weight_appetite_loss", []],
    ["general", 47, "male", ["gp_haemoptysis"], "soon", "gp_lung", []],
    ["cardiology", 67, "male", ["card_af_new_onset", "haemo_unstable"], "met", "card_af_haemodynamic_instability", []],
    ["cardiology", 70, "female", ["card_tloc", "card_no_prodrome"], "met", "card_tloc_cardiac_red_flags", []],
    ["respiratory", 30, "female", ["resp_acute_asthma", "resp_pef_under_33"], "met", "resp_asthma_life_threatening", []],
    ["respiratory", 72, "male", ["resp_copd_exacerbation", "resp_copd_living_alone"], "cautions", "resp_copd_exacerbation_hospital", []],
    ["nephrology", 66, "male", ["neph_aki", "neph_hyperkalaemia_refractory"], "met", "neph_aki_rrt_referral", []],
    ["endocrinology", 24, "female", ["endo_glucose_over_11_or_known_dm", "endo_ketones_over_3", "endo_acidosis"], "met", "endo_dka", []],
    ["endocrinology", 58, "male", ["endo_diabetes", "endo_foot_gangrene"], "met", "endo_foot_limb_or_life_threatening", []],
    ["haematology", 45, "female", ["haem_anticancer_treatment", "fever"], "met", "haem_neutropenic_sepsis", []],
    ["haematology", 35, "male", ["haem_pallor"], "soon", "haem_leukaemia_very_urgent_fbc", []],
    ["haematology", 65, "female", ["haem_persistent_bone_pain"], "soon", "haem_myeloma", []],
    ["tcm", 55, "male", ["tcm_aconite_taken", "tcm_numbness"], "met", "tcm_aconite_poisoning", []],
    ["tcm", 30, "female", ["pregnancy", "tcm_tropane_rx"], "blocks", "tcm_pregnancy_contraindicated_herb", []],
    ["tcm", 68, "male", ["tcm_on_warfarin", "tcm_warfarin_herb"], "cautions", "tcm_warfarin_interaction", []],
  ];
  for (const [specialty, age, sex, present, where, rule, never] of V) {
    const s = seen(specialty, age, sex, present);
    assert.ok(s[where].includes(rule), `${specialty}, ${age} ${sex}, ${present.join(" + ")}: ${rule} not in ${where} (${s.any.join(", ") || "nothing"})`);
    for (const id of never) assert.ok(!s.any.includes(id), `${specialty}: ${id} shown with ${present.join(" + ")}`);
  }
  // the thresholds the sources set, from the recorded age: below them, the same findings ask or show nothing of the rule
  assert.ok(!seen("general", 35, "male", ["gp_haemoptysis"], ["gp_cxr_lung"]).any.includes("gp_lung")); // NG12: 40 and over
  assert.ok(!seen("psychiatry", 40, "male", ["psyc_change_cognition"], ["psyc_cognitive_impairment", "psyc_hip_fracture", "psyc_severe_illness"]).any.includes("psyc_delirium"));
  assert.ok(!seen("urology", 72, "female", ["urol_acute_retention"]).any.includes("urol_acute_retention")); // CG97: men
  assert.ok(!seen("haematology", 55, "female", ["haem_persistent_bone_pain"], ["haem_unexplained_fracture", "haem_bloods_suggest_myeloma"]).any.includes("haem_myeloma")); // NG12: 60 and over
  // a finding reported, its rule's other conditions unknown: asked, not shown
  assert.ok(seen("psychiatry", 40, "male", ["psyc_change_cognition"]).pending.includes("psyc_delirium"));
  // nothing reported: no specialty asks anything of a well person, whatever the age
  for (const sp of SPECIALTIES) {
    const s = seen(sp.id, 80, "female", []);
    assert.deepEqual([s.any, s.pending], [[], []], `${sp.id}: ${[...s.any, ...s.pending].join(", ")}`);
  }
});

test("a rule asks for what it needs as soon as any finding it names is reported, wherever that finding sits in its logic", () => {
  // the review's sweep: every rule, every reported finding it names alone, at ages either side of every threshold
  const universalAbsent = Object.fromEntries(U.FLAG_IDS.map((id) => [id, "absent"]));
  let tried = 0;
  for (const [name, pk] of Object.entries(SP.SPECIALTY_PACKS)) {
    const own = { flags: pk.flags.map((f) => f.id), rules: pk.rules };
    for (const r of pk.rules) {
      const reads = SP.ruleReads(r), negated = SP.ruleNegates(r);
      const rest = Object.fromEntries(Object.entries(universalAbsent).filter(([id]) => !reads.includes(id)));
      for (const id of reads.filter((x) => !/^age_\d+$/.test(x) && !negated.includes(x) && !K.DERIVED.includes(x))) {
        for (const age of [null, 10, 35, 47, 52, 57, 62, 70]) {
          const st = { ...rest, ...SP.ageStates(age), [id]: "present" };
          const t = triage(st, null, { age }, own);
          const shown = [...t.met, ...t.soon, ...t.blocks, ...t.cautions].some((x) => x.id === r.id);
          const p = t.pending.find((x) => x.id === r.id);
          // held: shown; not decided: asked, with what would settle it; ruled out: neither
          const could = tri(r.when, st, new Set());
          if (could === "yes") assert.ok(shown, `${name}: ${r.id} not shown with ${id} present at ${age ?? "no age"}`);
          else if (could === "maybe") assert.ok(p && p.waits.length, `${name}: ${r.id} not asked with ${id} present at ${age ?? "no age"}`);
          else assert.ok(!shown && !p, `${name}: ${r.id} shown or asked when ruled out`);
          tried++;
        }
      }
    }
  }
  assert.ok(tried > 3000, `${tried}`);
  // the review's cases
  const onco = triage({ ...universalAbsent, ...SP.ageStates(60), mscc_limb_weakness: "present" }, null, { age: 60 },
    { flags: SP.SPECIALTY_PACKS.oncology.flags.map((f) => f.id), rules: SP.SPECIALTY_PACKS.oncology.rules });
  assert.deepEqual(onco.pending.find((x) => x.id === "onco_mscc")?.waits, ["cancer_history"]);
  const gp = (st, age) => triage({ ...universalAbsent, ...SP.ageStates(age), ...st }, null, { age },
    { flags: SP.SPECIALTY_PACKS.general.flags.map((f) => f.id), rules: SP.SPECIALTY_PACKS.general.rules });
  const reflux = gp({ gp_reflux: "present" }, 60).pending.find((x) => x.id === "gp_upper_gi");
  assert.ok(reflux && ["gp_dysphagia", "weight_loss"].every((id) => reflux.waits.includes(id)), JSON.stringify(reflux));
  // the age unknown: asked for where it is entered
  assert.ok(gp({ gp_haemoptysis: "present" }, null).pending.find((x) => x.id === "gp_lung")?.waits.includes("age_40"));
});

test("the assistant names a specialty's own findings by id, and a fact it reads about one is recorded as that finding", () => {
  const rec = newEncounter({ id: "cl_ctxs0001", now: T0, synthetic: true, consult: { specialty: "general", complaint: "乳房肿块", pack: "" } });
  setMeasure(rec, "age", 45, T0);
  setMeasure(rec, "sex", "female", T0);
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", T0);
  const g = generalSupport(rec, T0);
  const ctx = consultContext(rec, g.st, g.tri, { mode: "next", search: false });
  assert.ok(ctx.redFlags.specialtyUnasked.some((x) => x.id === "gp_breast_lump" && x.name.includes("乳房肿块")));
  const got = parseConsult(JSON.stringify({ action: "ask", say: "", facts: [{ text: "左乳肿块两周", state: "present", flag: "gp_breast_lump" },
    { text: "年过四十", state: "present", flag: "age_40" }, { text: "女性", state: "present", flag: "female" }, { text: "胡编", state: "present", flag: "no_such" }] }), ctx);
  assert.deepEqual(got?.facts.map((f) => f.flag), ["gp_breast_lump", "", "", ""]);
});

test("scores read the recorded age and sex; a points score untouched has no total; one age band at a time; PHQ-9's ninth item asks again", () => {
  const sc = (id, values, who) => scoreOf(SCORES[id], values, who);
  // CHA₂DS₂-VASc of a recorded woman of 70 with hypertension: her sex and age count from the record — 3, not 1
  const w70 = sc("chads_vasc", { htn: true, chf: false, dm: false, stroke: false, vascular: false }, { sex: "female", age: 70 });
  assert.deepEqual([w70.total, w70.complete, w70.derived], [3, true, { age75: false, age65: true, female: true }]);
  assert.ok(w70.band.startsWith("≥ 2 分"));
  // the record's age outranks a box ticked before it was recorded
  assert.equal(sc("chads_vasc", { htn: true, age75: true }, { sex: "male", age: 66 }).total, 2);
  assert.equal(sc("crb65", { rr30: true }, { sex: "male", age: 80 }).total, 2);
  assert.equal(sc("orbit", { bleed: true }, { sex: null, age: 75 }).total, 3);
  // untouched: no total, no band; every item answered (the age from the record): complete
  assert.deepEqual([sc("crb65", {}, { sex: "male", age: 80 }).complete, sc("crb65", {}, { sex: "male", age: 80 }).band], [false, ""]);
  assert.equal(sc("crb65", { confusion: false }, { sex: "male", age: 80 }).complete, false);
  assert.deepEqual([sc("crb65", { confusion: false, rr30: false, bp: false }, { sex: "male", age: 80 }).total, sc("crb65", { confusion: false, rr30: false, bp: false }, { sex: "male", age: 80 }).complete], [1, true]);
  // the two age bands exclusive when ticked by hand
  const rec = consultOf("心悸两周", "cardiology");
  setMeasure(rec, "age", null, T0);
  setScore(rec, "chads_vasc", "age65", true, T0);
  setScore(rec, "chads_vasc", "age75", true, T0 + MIN);
  assert.deepEqual(rec.consult.scores.chads_vasc.values, { age65: false, age75: true });
  // PHQ-9 item 9 above "not at all": the self-harm questions, answered "no" before, are asked again before signing
  const p = consultOf("情绪低落一月", "psychiatry");
  for (const id of U.FLAG_IDS) setFinding(p, id, "absent", T0);
  assert.ok(generalSupport(p, T0).tri.screened);
  setScore(p, "phq9", "q9", 2, T0 + MIN);
  const g = generalSupport(p, T0 + MIN);
  assert.deepEqual(g.tri.unscreened.filter((id) => ["suicidal_intent", "self_harm"].includes(id)).sort(), ["self_harm", "suicidal_intent"]);
  assert.ok(generalProblems(p, { diagnosis: "抑郁发作" }, T0 + MIN).some((x) => x.zh.startsWith("危险信号尚未筛查完")));
  const ctx = consultContext(p, g.st, g.tri, { mode: "next", search: false });
  assert.deepEqual(ctx.scores[0].asksAgain.map((x) => x.id), ["suicidal_intent", "self_harm"]);
  assert.equal(ctx.scores[0].answers.q9, 2);
  // a present answer is never undone
  const q = consultOf("情绪低落一月", "psychiatry");
  setFinding(q, "self_harm", "present", T0);
  setScore(q, "phq9", "q9", 3, T0 + MIN);
  assert.equal(q.findings.self_harm.state, "present");
});

test("a score's id is one of its own; a restore puts nothing of the file's text in the audit but a date, keeps a duplicate's newest copy, never overfills the audit", () => {
  assert.equal(SCORES.constructor, undefined);
  assert.equal(valuesOk("constructor", {}), false);
  const rec = consultOf();
  rec.consult.scores = { constructor: { values: {}, known: T0 } };
  assert.ok(validate(rec).includes("consult scores") || validate(rec).some((x) => x.includes("score")), validate(rec).join(", "));
  // the file's "exported" is a mobile number: not carried into the restored record
  const a = consultOf();
  const b = structuredClone(a); b.updated = a.updated + DAY;
  const file = (exported, encounters) => JSON.stringify({ format: "taoclin-backup", schema: 1, exported, encounters });
  const r = readBackup(file("13812345678", [a, b]), new Set(), T0 + 2 * DAY);
  assert.equal(r.restored.length, 1);
  assert.equal(r.restored[0].updated, b.updated); // the newest copy of the two
  assert.ok(!JSON.stringify(r.restored).includes("13812345678"));
  assert.equal(r.restored[0].audit.at(-1).detail, "backup");
  const dated = readBackup(file("2026-12-10T08:00:00.000Z", [consultOf()]), new Set(), T0);
  assert.equal(dated.restored[0].audit.at(-1).detail, "backup 2026-12-10T08:00:00.000Z");
  // an audit at its limit is not made invalid by the restore's entry
  const full = consultOf();
  full.audit = Array.from({ length: 20000 }, (_, i) => ({ at: T0 + i, what: "finding", detail: "x" }));
  const back = readBackup(file("2026-12-10T08:00:00.000Z", [full]), new Set(), T0);
  assert.equal(back.restored.length, 1);
  assert.deepEqual(validate(back.restored[0]), []);
});

test("a new visit asks every specialty finding again; every finding id ever released stays valid; the decision's table versions are checked", () => {
  const rec = consultOf("腿肿一周", "rehabilitation");
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", T0);
  setFinding(rec, "calf_swelling", "present", T0);
  setFinding(rec, "rehb_leg_swollen_painful", "present", T0);
  assert.ok(generalSupport(rec, T0).tri.met.some((m) => m.id === "rehb_suspected_dvt"));
  freeze(rec, T0 + MIN);
  signGeneral(rec, { role: "physician", reviewOn: "2026-12-11", handoff: "康复科医师——今日超声", diagnosis: "下肢肿胀待查" }, T0 + 2 * MIN);
  const next = nextVisit(rec, "cl_cons0002", T0 + DAY);
  assert.equal(next.findings.calf_swelling, undefined); // shared with the knee tables, and still asked again
  assert.ok(!generalSupport(next, T0 + DAY).tri.met.some((m) => m.id === "rehb_suspected_dvt"));
  const released = JSON.parse(fs.readFileSync(new URL("tests/clinic/released-finding-ids.json", ROOT), "utf8")).ids;
  const fresh = consultOf();
  for (const id of released) assert.ok(setFinding(fresh, id, "present", T0), `${id}: released, no longer valid`);
  const signed = consultOf();
  for (const id of U.FLAG_IDS) setFinding(signed, id, "absent", T0);
  freeze(signed, T0 + MIN);
  signGeneral(signed, { role: "physician", reviewOn: "2026-12-11", diagnosis: "x" }, T0 + 2 * MIN);
  delete signed.decision.diagnosis;
  delete signed.decision.items;
  signed.decision.tables = 42;
  assert.ok(validate(signed).includes("decision items"));
});

test("a specialty's findings shown under the rule that asks for them, each once", () => {
  for (const [name, pk] of Object.entries(SP.SPECIALTY_PACKS)) {
    const shown = SP.flagGroups(pk).flatMap((g) => g.ids);
    assert.deepEqual([...shown].sort(), pk.flags.map((f) => f.id).sort(), name);
    for (const g of SP.flagGroups(pk)) if (g.rule) for (const id of g.ids) assert.ok(SP.ruleReads(g.rule).includes(id), `${name}: ${id} under ${g.rule.id}`);
  }
  const onco = SP.flagGroups(SP.SPECIALTY_PACKS.oncology).find((g) => g.rule?.id === "onco_mscc");
  assert.ok(onco && ["mscc_limb_weakness", "mscc_gait", "mscc_sensory", "mscc_radicular", "mscc_cord_signs"].every((id) => onco.ids.includes(id)));
});

test("the assistant is told a specialty's contraindications and cautions, as it is its referrals", () => {
  const rec = newEncounter({ id: "cl_ctxb0001", now: T0, synthetic: true, consult: { specialty: "tcm", complaint: "胃脘冷痛", pack: "" } });
  setMeasure(rec, "age", 30, T0);
  setMeasure(rec, "sex", "female", T0);
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", T0);
  for (const id of ["pregnancy", "tcm_aconite_rx", "tcm_on_warfarin", "tcm_warfarin_herb"]) setFinding(rec, id, "present", T0);
  const g = generalSupport(rec, T0);
  const ctx = consultContext(rec, g.st, g.tri, { mode: "plan", search: false });
  assert.deepEqual(ctx.redFlags.contraindicated.map((x) => x.id), ["tcm_pregnancy_contraindicated_herb"]);
  assert.deepEqual(ctx.redFlags.cautions.map((x) => x.id), ["tcm_warfarin_interaction"]);
  assert.ok(ctx.redFlags.contraindicated[0].act.includes("孕妇禁用"));
  const sys = consultMessages(ctx).system;
  assert.ok(sys.includes("redFlags.contraindicated") && sys.includes("never propose what they name"));
});

// ---- TaoClin 2.0 (ADR 0052): the patient's words, the historical approaches, the follow-up ----

/** What the words state, as id → state (with "?" when uncertain). */
const said = (text) => Object.fromEntries(capture(text).reads.map((r) => [r.id, r.state + (r.uncertain ? "?" : "")]));

test("the patient's words: each finding with the clause it rests on — present or denied, the uncertain flagged, nothing read from silence", () => {
  const story = "两个膝盖疼了半年多了，遇冷加重，热敷能好一点。下雨天腿发沉，下楼梯的时候疼。";
  const r = capture(story);
  assert.deepEqual(r.conflicts, []);
  const want = ["bilateral", "chronic", "worse_cold", "worse_damp", "heaviness", "activity_pain", "stairs_difficulty"];
  assert.deepEqual(r.reads.map((x) => x.id).sort(), [...want].sort());
  for (const x of r.reads) {
    assert.equal(x.state, "present", x.id);
    assert.ok(story.includes(x.words), `${x.id}: ${x.words}`);
  }
  assert.equal(r.reads.find((x) => x.id === "worse_cold").words, "遇冷加重");
  // nothing unsaid: the hot joint, the weakness, the fever stay unasked
  for (const id of ["hot_joint", "knee_weakness", "fever", "morning_stiff_long"]) assert.equal(said(story)[id], undefined, id);
  // the same story in English
  const english = said("Both knees have hurt for six months, worse in the cold, warm compresses help. Legs feel heavy on rainy days. Stairs hurt going down.");
  for (const id of want) assert.equal(english[id], "present", id);
  // denials govern the word they precede, a list denied whole, a factor denied after it
  assert.deepEqual(said("不红不肿，没有发烧"), { swelling: "absent", fever: "absent" }); // red denied, heat not: the hot joint stays unasked
  assert.deepEqual(said("否认胸痛、发热"), { chest_pain_long: "absent", chest_pain_with: "absent", fever: "absent" });
  assert.deepEqual(said("上下楼不疼，走路多了疼"), { stairs_difficulty: "absent", activity_pain: "present" }); // one activity denied is not all
  assert.deepEqual(said("下雨天也不加重"), { worse_damp: "absent" });
  assert.deepEqual(said("腿不软，腰不疼"), { knee_weakness: "absent", back_weak: "absent" });
  assert.deepEqual(said("I don't have a fever. My knee is not swollen."), { fever: "absent", swelling: "absent" });
  assert.deepEqual(said("Cold weather doesn't make it worse"), { worse_cold: "absent" });
  // 不久, 不停 are no denials; a word that only looks like the sign is none
  assert.equal(said("不久前摔了一跤")["recent_trauma"], "present");
  assert.deepEqual(said("用了红花油，一天三次，一天到晚都疼"), {});
  assert.deepEqual(said("舌淡红，苔薄白"), {});
  assert.deepEqual(said("有口腔溃疡"), {});
  // weakness after the pain eases is not giving way, and no neurological deficit is read from it
  assert.deepEqual(said("疼痛缓解时腿还是觉得无力，有时候打软"), { knee_weakness: "present", giving_way: "present" });
  // the uncertain: present, flagged
  assert.equal(said("膝盖好像有点红")["hot_joint"], "present?");
  assert.deepEqual(said("好像有点红"), {}); // red, of what? not said: nothing read
  assert.equal(said("可能怀孕了")["pregnancy"], "present?");
  assert.equal(said("摔了一跤")["recent_trauma"], "present?"); // when? not said
  assert.equal(said("三年前摔过")["recent_trauma"], undefined);
  // a question states nothing — read only with the bare answer after it (a transcript of questions and answers)
  for (const q of ["有没有发烧", "是不是肿了", "膝盖疼不疼？", "我不知道有没有发烧", "Do you have a fever?"]) assert.deepEqual(said(q), {}, q);
  assert.deepEqual(said("有没有发烧？没有。膝盖肿不肿？肿。"), { fever: "absent", swelling: "present" });
  assert.deepEqual(capture("Any fever? No.").reads.map((r) => [r.id, r.state, r.words]), [["fever", "absent", "Any fever? No"]]);
});

test("how long and how stiff: a span said as one sets the course, a dose or 'all day' does not; morning stiffness by its minutes", () => {
  assert.equal(said("疼了两周")["chronic"], "absent");
  assert.equal(said("膝盖疼三年了")["chronic"], "present");
  assert.equal(said("左膝疼两年")["chronic"], "present");
  assert.equal(said("半年前开始疼")["chronic"], "present");
  assert.equal(said("Both knees have hurt for six months")["chronic"], "present");
  assert.equal(said("膝盖一天到晚都疼")["chronic"], undefined);
  assert.equal(said("膝盖疼，布洛芬一天三次")["chronic"], undefined);
  assert.equal(said("晨僵几分钟就好")["morning_stiff_long"], "absent");
  assert.equal(said("早上起来膝盖发僵，大概一个小时")["morning_stiff_long"], "present");
  assert.equal(said("早上起来膝盖发僵")["morning_stiff_long"], "present?"); // how long: to be asked
  assert.equal(said("只有左膝疼")["bilateral"], "absent");
  assert.equal(said("左膝疼，右膝不疼")["bilateral"], "absent");
});

test("contradictions kept for the clinician: within the words, and against the record", () => {
  const r = capture("膝盖不肿。昨天又肿了");
  assert.deepEqual(r.reads, []);
  assert.deepEqual(r.conflicts, [{ id: "swelling", present: "昨天又肿了", absent: "膝盖不肿" }]);
  const rec = patient();
  setFinding(rec, "worse_cold", "absent", T0);
  const { fresh, same, differs } = againstRecord(capture("遇冷加重，膝盖疼了半年，活动时疼").reads, rec.findings);
  assert.deepEqual(differs.map((x) => [x.id, x.was, x.state]), [["worse_cold", "absent", "present"]]);
  assert.deepEqual(same.map((x) => x.id), ["activity_pain"]);
  assert.deepEqual(fresh.map((x) => x.id), ["chronic"]);
  // only the record's own findings, when asked
  assert.deepEqual(capture("遇冷加重，发烧", { ids: new Set(["fever"]) }).reads.map((x) => x.id), ["fever"]);
  // every finding the words may state is one a record holds
  const known = new Set([...K.FINDINGS.map((f) => f.id), ...U.FLAG_IDS]);
  for (const id of CAPTURED) assert.ok(known.has(id), id);
});

test("the record keeps the words: a finding with the words it came from, the narrative, the first judgment before any suggestion, what was done with a reading", () => {
  const rec = patient();
  assert.equal(fromWords(rec, "worse_cold", "present", "遇冷加重", T0), true);
  assert.equal(rec.findings.worse_cold.words, "遇冷加重");
  assert.equal(fromWords(rec, "worse_cold", "present", "天冷就疼  得厉害", T0), false); // the state unchanged, the words updated
  assert.equal(rec.findings.worse_cold.words, "天冷就疼 得厉害");
  assert.equal(fromWords(rec, "no_such_finding", "present", "x", T0), false);
  assert.equal(addNarrative(rec, "  两个膝盖疼了半年多了  ", T0), true);
  assert.equal(addNarrative(rec, "   ", T0), false);
  assert.deepEqual(rec.narrative, [{ text: "两个膝盖疼了半年多了", at: T0 }]);
  assert.equal(setJudgment(rec, "cold", T0), true);
  assert.equal(setJudgment(rec, "cold", T0), false);
  assert.equal(rec.plan.tcm, "cold");
  noteReading(rec, "qianjin_duhuo", "saved", "", T0);
  noteReading(rec, "jinkui_baihu", "rejected", "无发热，关节不红", T0);
  assert.deepEqual(rec.readings.map((x) => x.action), ["saved", "rejected"]);
  assert.equal(noteReading(rec, "jinkui_baihu", "rejected", "无发热，关节不红", T0), false); // the same act again: once
  assert.ok(rec.audit.some((a) => a.what === "initial judgment"));
  const md = encounterMarkdown(rec, null, T0);
  for (const x of ["历代思路与初步判断", "初步判断（参考之前）: 痛痹（寒气胜）", "独活寄生汤: 已保存出处", "白虎加桂枝汤: 不采用 — 无发热，关节不红"]) assert.ok(md.includes(x), `${x}\n${md}`);
  assert.deepEqual(validate(rec), []);
  freeze(rec, T0 + MIN);
  assert.equal(setJudgment(rec, "damp", T0 + 2 * MIN), false); // after the freeze it would not be one's own
  assert.equal(rec.plan.tcm, "cold");
  const bad = structuredClone(rec);
  bad.readings[0].action = "liked";
  bad.findings.worse_cold.words = "x".repeat(121);
  bad.narrative = [{ text: 5, at: T0 }];
  bad.plan.tcm = "x".repeat(41);
  const problems = validate(bad);
  for (const p of ["readings", "finding worse_cold", "narrative", "plan"]) assert.ok(problems.some((x) => x.startsWith(p)), `${p}: ${problems}`);
});

/** The design's synthetic knee case (outpatient workflow, page 1): bilateral, over six months, worse with cold and damp, heavy legs, stairs. */
function designCase(now = T0) {
  const rec = patient(now);
  setMeasure(rec, "age", 62, now);
  setMeasure(rec, "sex", "female", now);
  for (const id of ["bilateral", "chronic", "worse_cold", "worse_damp", "heaviness", "stairs_difficulty"]) setFinding(rec, id, "present", now);
  return rec;
}
const readingsOf = (rec, now = T0, o = {}) => AP.approaches(rec, support(rec, { now }), { now, ...o });

test("the rerank reproduces the worked example: 0.40 before the weakness is asked, 0.70 confirmed, −0.05 denied", () => {
  const d = AP.READING.qianjin_duhuo;
  const at = (st) => AP.rerank(d, st);
  // knee or leg pain (the pathway's complaint, 2) and heaviness (2) present, weakness (3) and back symptoms (3) unknown
  assert.deepEqual([at({ heaviness: "present" }).S, at({ heaviness: "present" }).M, at({ heaviness: "present" }).U], [0.4, 4, 6]);
  assert.deepEqual([at({ heaviness: "present", knee_weakness: "present" }).S, at({ heaviness: "present", knee_weakness: "present" }).U], [0.7, 3]);
  const denied = at({ heaviness: "present", knee_weakness: "absent" });
  assert.deepEqual([denied.S, denied.M, denied.X, denied.U], [-0.05, 4, 3, 3]);
  // a denial of a feature that tells nothing apart is not deducted — and never raises the score either
  assert.equal(at({ heaviness: "absent" }).S, 0.2);
  assert.ok(at({ heaviness: "absent" }).S <= at({}).S);
  // denials of what tells nothing apart never lift a reading into the ranking: 六味地黄丸's case on 双膝 alone stays to read
  const liuwei = AP.rerank(AP.READING.gujin_liuwei, { bilateral: "present", swelling: "absent", fatigue_poor_appetite: "absent", chronic: "absent" });
  assert.equal(liuwei.sparse, true);
  // too sparse to rank: the complaint alone; a passage that states too little (乌头汤: its pain alone)
  assert.equal(at({}).sparse, true);
  assert.equal(AP.rerank(AP.READING.jinkui_wutou, { worse_cold: "present" }).sparse, true);
  assert.equal(at({ heaviness: "present" }).sparse, false);
});

test("approaches before formulas: four routes fused by rank, each source cluster once; safety first; a contradiction compared, not ranked", () => {
  const rec = designCase();
  const a = readingsOf(rec);
  assert.equal(a.closed, "");
  // each route ranks clusters, once each
  const r = AP.routes(rec, statesOf(rec), [], T0);
  for (const [name, list] of Object.entries(r)) assert.equal(new Set(list).size, list.length, name);
  assert.ok(r.passages.includes("juanbi_yan") && !r.passages.includes("jisheng_juanbi"));
  // grouped by approach, each led by its strongest reading; the Song origin before its Ming copy on a tie
  assert.ok(a.groups.length >= 3);
  const approaches = a.groups.map((g) => g.approach);
  assert.equal(new Set(approaches).size, approaches.length);
  const sanhan = a.groups.find((g) => g.approach === "sanhan");
  assert.equal(sanhan.lead.id, "jisheng_juanbi");
  assert.ok(!a.ranked.some((v) => v.id === "mingyi_juanbi")); // the copy counts once
  for (const v of a.ranked) assert.ok(v.S > 0 && !v.sparse && !v.against.length, v.id);
  // the design's walkthrough: cold-damp in 明医指掌 first; the alternative 千金's weakness, told apart by asking about it
  assert.equal(a.groups[0].lead.id, "mingyi_yiyiren");
  const alt = a.compare.find((x) => x.kind === "contrast");
  assert.deepEqual([alt.a, alt.b, alt.ask], ["mingyi_yiyiren", "qianjin_duhuo", "knee_weakness"]);
  // the swelling denied contradicts 茯苓川芎汤's distinguishing feature: compared, never ranked
  setFinding(rec, "swelling", "absent", T0);
  const b = readingsOf(rec);
  assert.ok(b.compare.some((c) => c.kind === "contradiction" && c.a === "mingyi_fuling" && c.findings.includes("swelling")));
  assert.ok(!b.ranked.some((v) => v.id === "mingyi_fuling"));
  // the two leading approaches told apart by an open finding
  const contrast = b.compare.find((c) => c.kind === "contrast");
  assert.ok(contrast && contrast.ask && rec.findings[contrast.ask] === undefined, JSON.stringify(contrast));
  // a hot, swollen joint: routine care closed — nothing but why
  setFinding(rec, "hot_joint", "present", T0);
  setFinding(rec, "swelling", "present", T0);
  const c = readingsOf(rec);
  assert.equal(c.closed, "urgent");
  assert.deepEqual([c.groups, c.ranked, c.questions], [[], [], []]);
  // the red flags not yet asked: closed as well (an urgent rule pending)
  const unscreened = newEncounter({ id: "cl_test00002", now: T0, synthetic: true, patient: "T2" });
  setMeasure(unscreened, "age", 60, T0);
  setFinding(unscreened, "worse_cold", "present", T0);
  assert.equal(readingsOf(unscreened).closed, "pending");
});

test("the next question: medicines first when unreconciled, then the weakness (its answer may change urgency), then what tells the approaches apart; one answer reorders", () => {
  const rec = designCase();
  let a = readingsOf(rec);
  assert.deepEqual(a.questions.map((q) => q.id), ["q_meds", "q_weak"]);
  assert.equal(a.questions[1].urgency, true);
  setFinding(rec, "meds_reconciled", "present", T0);
  a = readingsOf(rec);
  assert.equal(a.questions[0].id, "q_weak");
  assert.ok(a.questions.length <= 2 && a.questions.every((q) => q.value > 0 || q.kind !== "distinguish"));
  const before = a.groups.find((g) => g.approach === "fuzheng");
  assert.equal(before.lead.S, 0.4);
  // weakness confirmed: the screen's answer predates it — asked again first, whether new or progressive
  setFinding(rec, "knee_weakness", "present", T0 + MIN);
  a = readingsOf(rec, T0 + MIN);
  assert.equal(a.questions[0].id, "q_weak_new");
  assert.equal(a.questions[0].findings[0], "bilateral_leg_deficit");
  const fuzheng = a.groups.find((g) => g.approach === "fuzheng");
  assert.ok(fuzheng.lead.S > before.lead.S);
  assert.deepEqual([...[fuzheng.lead, ...fuzheng.more].map((v) => [v.id, v.S])].sort(), [["mingyi_sanbi", 1], ["qianjin_duhuo", 0.7]]);
  // asked again and still absent: not asked a third time; the back now tells 独活寄生汤 from 三痹汤
  assert.equal(reconfirm(rec, "bilateral_leg_deficit", T0 + 2 * MIN), true);
  a = readingsOf(rec, T0 + 2 * MIN);
  assert.ok(!a.questions.some((q) => q.id === "q_weak_new"));
  assert.equal(a.questions[0].id, "q_back");
  // weakness denied instead: the readings that depend on it leave the ranking for the comparison; the others stay
  const denied = designCase();
  setFinding(denied, "meds_reconciled", "present", T0);
  setFinding(denied, "knee_weakness", "absent", T0);
  const d = readingsOf(denied);
  assert.ok(!d.ranked.some((v) => v.id === "qianjin_duhuo" || v.id === "mingyi_sanbi"));
  assert.ok(d.compare.some((c) => c.kind === "contradiction" && c.a === "qianjin_duhuo"));
  assert.ok(d.ranked.some((v) => v.approach === "sanhan") && d.ranked.some((v) => v.approach === "chushi"));
  // no goal yet: asked last, once the rest is settled
  const settled = designCase();
  settled.goals = [];
  for (const id of ["meds_reconciled", "knee_weakness", "back_weak", "migratory", "walk_difficulty", "pulse_tight", "deficiency_heat", "fatigue_poor_appetite", "phlegm_signs"]) setFinding(settled, id, "absent", T0);
  assert.equal(readingsOf(settled).questions.at(-1)?.id, "q_goal");
});

test("a practitioner preference reorders only within a tier, the neutral order kept; a score never lifts a prohibition", () => {
  const rec = designCase();
  setFinding(rec, "meds_reconciled", "present", T0);
  const neutral = readingsOf(rec);
  const pref = readingsOf(rec, T0, { prefer: ["xue_ji"], preferOn: true });
  assert.deepEqual(pref.neutral, neutral.neutral);
  const tierOf = (v) => v.tier;
  // within each tier the preferred come first; no reading crosses a tier
  assert.deepEqual(pref.ranked.map(tierOf), [...pref.ranked.map(tierOf)].sort((a, b) => (a === "strong" ? 0 : 1) - (b === "strong" ? 0 : 1)));
  const partial = pref.ranked.filter((v) => v.tier === "partial");
  const firstOther = partial.findIndex((v) => !v.preferred);
  assert.ok(firstOther === -1 || partial.slice(firstOther).every((v) => !v.preferred));
  // pregnant: 乌头汤 (aconite) prohibited, however it reads; its check says so
  setFinding(rec, "pregnancy", "present", T0);
  const s = support(rec, { now: T0 });
  const c = AP.checkFormula(rec, s, "jinkui_wutou", { now: T0 });
  assert.equal(c.review.standing, "prohibited");
});

test("check my formula: the version first — same name, a copy, a modification — then support, conflicts, what is missing, the alternatives", () => {
  assert.deepEqual(AP.versionsOf("蠲痹汤"), { readings: ["jisheng_juanbi", "mingyi_juanbi"], verify: ["xinwu_juanbi"], products: [] });
  // a product of the tables with no reading to compare is still named, to be checked for today (小活络丸: aconite)
  assert.deepEqual(AP.versionsOf("小活络丸").products, ["xiao_huoluo"]);
  assert.deepEqual(AP.versionsOf("獨活寄生湯").readings, ["qianjin_duhuo"]);
  assert.deepEqual(AP.versionsOf("duhuo jisheng tang").readings, ["qianjin_duhuo"]);
  assert.deepEqual(AP.versionsOf("三痹").verify, ["furen_sanbi"]);
  assert.deepEqual(AP.versionsOf("不存在的方"), { readings: [], verify: [], products: [] });
  const rel = AP.relationsOf("qianjin_duhuo");
  assert.deepEqual(rel.map((x) => [x.other, x.kind, x.onlyHere, x.onlyThere]), [["mingyi_sanbi", "modified", ["桑寄生"], ["续断", "黄芪"]]]);
  const juanbi = AP.relationsOf("jisheng_juanbi");
  assert.deepEqual(juanbi.map((x) => [x.other, x.kind, x.verify]), [["mingyi_juanbi", "copy", false], ["xinwu_juanbi", "same_name", true]]);
  assert.deepEqual(juanbi[0].onlyHere.concat(juanbi[0].onlyThere), []); // the same medicinals
  const rec = designCase();
  setFinding(rec, "meds_reconciled", "present", T0);
  setFinding(rec, "knee_weakness", "present", T0);
  const s = support(rec, { now: T0 });
  const c = AP.checkFormula(rec, s, "qianjin_duhuo", { now: T0 });
  assert.equal(c.S, 0.7);
  assert.deepEqual(c.support.map((f) => f.id), ["complaint", "heaviness", "knee_weakness"]);
  assert.deepEqual(c.missing, ["back_weak"]);
  assert.deepEqual(c.against, []);
  assert.ok(c.others.length && c.others.every((o) => o.approach !== "fuzheng"));
  assert.equal(c.review.standing, "optional");
  assert.equal(AP.checkFormula(rec, s, "no_such", { now: T0 }), null);
  // a pattern's own contradiction counts against its formula: a red, hot joint argues against the cold reading
  setFinding(rec, "tongue_red_yellow", "present", T0);
  const s2 = support(rec, { now: T0 });
  assert.ok(AP.checkFormula(rec, s2, "jisheng_juanbi", { now: T0 }).against.includes("tongue_red_yellow"));
  // the chronology: every reading and every source to verify, by year — a reading list, not a ranking
  const ch = AP.chronology();
  assert.deepEqual(ch.map((x) => x.year), [...ch.map((x) => x.year)].sort((a, b) => a - b));
  assert.ok(ch.some((x) => x.verify && x.id === "xinwu_juanbi") && ch.some((x) => x.id === "qianjin_duhuo"));
});

const line = (parts) => parts.map((x) => x.zh.replace(/\{(\d)\}/g, (_, i) => x.args[i])).join("；");

test("the follow-up: what was actually taken, a product bought in the patient's words kept and flagged, and a four-line note that never credits the formula", () => {
  // the GI follow-up scenario: bloating after meals better, a stomach medicine bought this week
  const rec = consultOf("餐后腹胀", "gastroenterology");
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", T0);
  setFinding(rec, "meds_reconciled", "present", T0);
  rec.meds.push(Object.assign(medFrom("liuwei_dihuang", "m1", T0), { status: "proposed" }));
  freeze(rec, T0 + MIN);
  signGeneral(rec, { role: "physician", reviewOn: "2026-12-18", diagnosis: "功能性消化不良", handoff: "主治医师复核" }, T0 + 2 * MIN);
  assert.equal(FU.followState(rec, T0 + 3 * MIN), "due");
  assert.equal(FU.followState(rec, Date.UTC(2026, 11, 19, 2)), "missing"); // missing — which says nothing of benefit
  const words = "餐后腹胀好多了，但这周自己买了一种胃药";
  const bought = FU.boughtIn(words);
  assert.deepEqual(bought, [{ words: "这周自己买了一种胃药", product: "", use: "" }]);
  assert.deepEqual(FU.boughtIn("最近在吃布洛芬"), [{ words: "最近在吃布洛芬", product: "ibuprofen", use: "" }]);
  // a medicine named as not taken or stopped is how a signed one was taken, never one the patient added
  for (const [t, use] of [["没有吃布洛芬", "not_started"], ["医生开的布洛芬我没吃", "not_started"], ["I didn't take the ibuprofen", "not_started"], ["I stopped taking ibuprofen", "stopped"]]) {
    assert.deepEqual(FU.boughtIn(t).map((b) => [b.product, b.use]), [["ibuprofen", use]], t);
  }
  assert.deepEqual(FU.boughtIn("I never started the tablets"), []);
  assert.deepEqual(FU.boughtIn("布洛芬吃了胃疼，就停了").map((b) => [b.product, b.use]), [["ibuprofen", "stopped"]]); // stopped, said after it
  assert.deepEqual(FU.boughtIn("没有吃别的"), []);
  const m = FU.addBought(rec, bought[0], "m2", T0 + 10 * DAY);
  assert.deepEqual([m.product, m.name, m.source, m.status], ["custom", "这周自己买了一种胃药", "self", "current"]);
  assert.deepEqual(FU.toAsk(rec).map((x) => x.id), ["m1"]); // what the decision was signed with
  const fu = { outcome: "better", goal: "餐后腹胀（天/周）", before: 5, after: 2, meds: [{ id: "m1", use: "as_planned" }], screened: true, next: "2026-12-28", owner: "主治医师" };
  const lines = FU.fourLines(rec, fu).map(line);
  assert.equal(lines.length, 4);
  assert.equal(lines[0], "目标：餐后腹胀（天/周）；上次 5，本次 2；好转；同期有自行用药或用法改变：好转不能归因于上次方药");
  assert.equal(lines[1], "六味地黄丸：按计划使用；自行加用：「这周自己买了一种胃药」（待核实）");
  assert.equal(lines[2], "未诉不适；红旗征象已复查，未见；自行加用的品种待核实：联合用药是否安全暂不判断");
  assert.equal(lines[3], "下次复诊：2026-12-28；负责人：主治医师");
  assert.equal(FU.confirmable(fu), true);
  assert.equal(FU.confirmable({ ...fu, screened: false }), false);
  assert.equal(FU.confirmable({ ...fu, owner: "" }), false);
  addFollowUp(rec, { on: "2026-12-14", walk: null, pain: null, used: [], done: [], note: "", ...fu, summary: lines }, T0 + 10 * DAY);
  assert.deepEqual(validate(rec), []);
  const md = consultMarkdown(rec, generalSupport(rec, T0 + 10 * DAY), T0 + 10 * DAY);
  for (const l of lines) assert.ok(md.includes(`  - ${l}`), l);
  assert.equal(FU.followState(rec, Date.UTC(2026, 11, 19, 2)), "done");
  // a red flag found again, an unknown id, a negative measure: refused
  for (const [k, v] of [["flags", ["no_such_flag"]], ["before", -1], ["screened", "yes"]]) {
    const bad = structuredClone(rec);
    bad.followups[0][k] = v;
    assert.ok(validate(bad).includes("followups"), k);
  }
  // the GI pathway's own urgent rules are asked again with the universal screen
  const ids = FU.recheckIds(rec);
  assert.ok(U.FLAG_IDS.every((id) => ids.includes(id)) && ids.includes("gast_lgib"), ids.join());
  // never a derived fact as a red flag: the age is the measures' (cardiology's rules read age_65)
  const cardio = consultOf("胸闷一周", "cardiology");
  assert.ok(!FU.recheckIds(cardio).some((id) => /^age_\d+$/.test(id) || id === "female"), FU.recheckIds(cardio).join());
  // a long note still reads back: the record takes each line up to 400 characters, and refuses more
  const long = structuredClone(rec);
  long.followups[0].summary = ["x".repeat(400), "y", "z", "w"];
  assert.deepEqual(validate(long), []);
  long.followups[0].summary = ["x".repeat(401), "y", "z", "w"];
  assert.ok(validate(long).includes("followups"));
  // one visit, one entry: the detailed measures of the same day taken further
  const before = rec.followups.length;
  assert.equal(amendFollowUp(rec, 0, { walk: 800, pain: 3, done: ["exercise"] }, T0 + 11 * DAY), true);
  assert.deepEqual([rec.followups.length, rec.followups[0].walk, rec.followups[0].summary.length], [before, 800, 4]);
  assert.ok(rec.completed.includes("exercise"));
});

test("no benefit is never read from a follow-up not done or a medicine not taken; an improvement as planned is observed, not credited", () => {
  const rec = walkthrough();
  rec.meds.push(Object.assign(medFrom("duhuo_jisheng", "m1", T0), { status: "proposed" }));
  screened(rec, T0 + 2 * MIN);
  setFinding(rec, "meds_reconciled", "present", T0 + 2 * MIN);
  const d = { final: rec.plan.actions, verdicts: {}, role: "physician", reviewOn: "2026-12-20", handoff: "医师复核" };
  sign(rec, d, T0 + 3 * MIN);
  const others = FU.toAsk(rec).filter((m) => m.id !== "m1").map((m) => ({ id: m.id, use: "as_planned" }));
  const notTaken = FU.fourLines(rec, { outcome: "same", meds: [{ id: "m1", use: "not_started" }, ...others] }).map(line);
  assert.match(notTaken[0], /未按计划使用：不能据此判断无效/);
  assert.match(notTaken[1], /独活寄生汤：未开始使用/);
  assert.match(notTaken[2], /红旗征象尚未复查/);
  assert.equal(notTaken[3], "下次复诊与负责人未定");
  const asPlanned = FU.fourLines(rec, { outcome: "better", meds: [{ id: "m1", use: "as_planned" }, ...others], screened: true, flags: [] }).map(line);
  assert.match(asPlanned[0], /好转与上次方药的关系未定/);
  assert.doesNotMatch(asPlanned.join(""), /有效|起效|归功/);
  const unknownUse = FU.fourLines(rec, { outcome: "better", meds: [], screened: true }).map(line);
  assert.match(unknownUse[0], /用药情况不全：好转不能归因于上次方药/);
  const noOutcome = FU.fourLines(rec, { outcome: "" }).map(line);
  assert.match(noOutcome[0], /结局未记录：不能判断有无获益/);
  const flagged = FU.fourLines(rec, { outcome: "worse", screened: true, flags: ["hot_joint"] }, { flagName: findingNameOf }).map(line);
  assert.match(flagged[2], /新出现：关节发热或发红/);
  // the five records, and whether there is a baseline judgment to compare a decision with
  const five = FU.fiveRecords(rec);
  assert.deepEqual([five.baseline, five.final !== null, five.outcome], [false, true, null]);
});
const findingNameOf = (id) => K.FINDINGS.find((f) => f.id === id)?.zh || id;

test("the reader's misreadings an independent review found: a red flag or a contraindication is never read absent from words that say it is there", () => {
  // a denial opening a clause reaches only the list it opens; a denied cause denies no symptom
  for (const t of ["无明显诱因出现左膝红肿、发热2天", "没有外伤突然左膝红肿、发烫", "No injury and my knee is hot and swollen", "No idea why my knee is so swollen and hot"]) {
    const r = said(t);
    assert.deepEqual([r.hot_joint, r.swelling], ["present", "present"], t);
  }
  assert.equal(said("没有外伤突然左膝红肿、发烫").recent_trauma, "absent");
  assert.deepEqual(said("否认胸痛、发热"), { chest_pain_long: "absent", chest_pain_with: "absent", fever: "absent" });
  assert.equal(said("否认膝关节外伤史").recent_trauma, "absent");
  // "never like this" is the worst headache of a life, never a denial; a chest pain is denied only explicitly
  for (const t of ["I've never had a headache like this before", "Never had a headache this bad, it came on suddenly", "从没这么头痛过", "这辈子没这么头疼过"]) assert.equal(said(t).thunderclap, "present", t);
  for (const t of ["I've never had chest pain like this before, I'm sweating", "从来没这样胸口痛过，还出汗"]) {
    assert.ok(said(t).chest_pain_long !== "absent" && said(t).chest_pain_with !== "absent", t);
  }
  assert.deepEqual(said("no chest pain"), { chest_pain_long: "absent", chest_pain_with: "absent" });
  // a negation governs the word after it, with no more between than a degree or an auxiliary
  for (const [t, id] of [["膝盖非常红非常烫", "hot_joint"], ["左膝非常肿", "swelling"], ["原因不明的发烧", "fever"], ["无缘无故发烧", "fever"], ["无诱因发热3天", "fever"],
    ["没多久发烧了", "fever"], ["并不是没有发烧", "fever"], ["也不是没发烧", "fever"], ["I can't stop vomiting blood", "haematemesis"], ["My knee won't stop swelling", "swelling"]]) {
    assert.equal(said(t)[id], "present", t);
  }
  assert.equal(said("没准是发烧了").fever, "present?");
  // a finding of two parts is denied only when both are; where a clause says nothing of where, the last place said holds
  for (const t of ["膝盖不怎么红，就是摸着很烫", "膝盖不红但是很热", "My knee isn't red but it feels hot to touch"]) assert.equal(said(t).hot_joint, "present", t);
  for (const t of ["小腿不疼，就是有点肿", "左小腿不痛但是肿了", "My calf doesn't hurt but it's swollen"]) {
    assert.equal(said(t).calf_swelling, "present", t);
    assert.equal(said(t).swelling, undefined, t); // the calf's swelling is not the knee's
  }
  assert.equal(said("膝盖不红不热").hot_joint, "absent");
  assert.deepEqual(said("否认红肿热痛"), { swelling: "absent", hot_joint: "absent" });
  // the exception is affirmed, to confirm: an NSAID allergy is never read absent from "no allergies except aspirin"
  for (const t of ["No known allergies except aspirin", "Not allergic to anything except aspirin", "No drug allergies apart from ibuprofen"]) assert.equal(said(t).allergy_nsaid, "present?", t);
  // nothing read from words that only look like a sign; a temperature by its value
  assert.equal(said("量了体温36.8度，不烧").fever, "absent");
  assert.equal(said("体温38.6度").fever, "present");
  assert.equal(said("体温37.6").fever, "absent?");
  for (const t of ["尿是红的", "化验红细胞偏高", "热敷也不见好", "热敷没有好转"]) assert.deepEqual(said(t), {}, t);
  assert.equal(said("没有想过自杀").suicidal_intent, "absent");
  // a question that itself denies is answered either way by the same word: nothing read
  for (const t of ["膝盖不红吗？不是", "膝盖不红吗？对", "没有黑便吗？是的", "不发烧吗？是"]) assert.deepEqual(said(t), {}, t);
  // 不过 in 不过敏 is no "however"; 动不动就 and a final 呢 are no questions; a denial of the past says nothing of now
  assert.equal(said("除了阿司匹林都不过敏").allergy_nsaid, "present?");
  assert.deepEqual(said("以前没有胸痛，今天开始一直胸口痛"), { chest_pain_long: "present" });
  assert.equal(said("膝盖动不动就肿").swelling, "present");
  assert.equal(said("左膝还肿着呢").swelling, "present");
  assert.equal(said("两条腿越来越没劲").bilateral_leg_deficit, "present");
  // a yes to "A or B?" says one of them, not which: each to confirm; a no denies them all
  assert.deepEqual(said("有没有发烧或者膝盖红肿？有"), { fever: "present?", swelling: "present?", hot_joint: "present?" });
  assert.deepEqual(said("有没有发烧或者膝盖红肿？没有"), { fever: "absent", swelling: "absent", hot_joint: "absent" });
});

// ------------------------------------------------------------------ TaoClin Agent (ADR 0055): the conversation's reasoning

/** The knee agent's turn on a record as it is.  */
const turnOf = (rec, now = T0) => {
  const s = support(rec, { records: [], now });
  const ap = AP.approaches(rec, s, { records: [], now });
  return { step: CP.kneeStep(rec, s, ap), s, ap };
};

test("the agent's next turn: the urgent rules first, then the age, the screen, the facts; the clinician's judgment before any comparison; the plan only after the freeze", () => {
  const rec = newEncounter({ id: "cl_agent0001", now: T0, synthetic: true, patient: "A1" });
  let { step } = turnOf(rec);
  // nothing answered: the pathway's urgent rules are not yet ruled out — their questions first, three at a time, with the age
  assert.equal(step.stage, "pending");
  assert.ok(step.asks.length > 0 && step.asks.length <= 3 && step.asks.every((a) => a.why === "pending"));
  assert.ok(step.need.includes("basics"));
  assert.ok(!step.say.some((m) => m.args.some((a) => a.startsWith("p:"))));
  setMeasure(rec, "age", 62, T0);
  setMeasure(rec, "sex", "female", T0);
  ({ step } = turnOf(rec));
  assert.equal(step.stage, "pending");
  assert.ok(!step.need.includes("basics"));
  // every urgent question answered and the screen done: nothing told yet — the patient's words asked for
  screened(rec);
  ({ step } = turnOf(rec));
  assert.equal(step.stage, "facts");
  assert.deepEqual(step.need, []);
  // the case told: the clinician's own judgment is asked for, and nothing is compared before it
  setFinding(rec, "activity_pain", "present", T0);
  setFinding(rec, "chronic", "present", T0);
  ({ step } = turnOf(rec));
  assert.equal(step.stage, "judgment");
  assert.deepEqual(step.need, ["judgment"]);
  assert.ok(step.asks.every((a) => (rec.findings[a.id]?.state || "unknown") === "unknown"));
  // the pattern judged: the comparison opens beside the plan to write (the desk's rule); the plan's suggestions still wait
  setJudgment(rec, "undecided", T0);
  ({ step } = turnOf(rec));
  assert.equal(step.stage, "judgment");
  assert.ok(step.need.includes("compare") && !step.need.includes("plan"));
  // frozen: the recommended plan and the decision
  rec.plan.actions = ["education", "exercise", "review"];
  freeze(rec, T0 + MIN);
  ({ step } = turnOf(rec));
  assert.equal(step.stage, "decide");
  assert.deepEqual(step.need, ["compare", "plan", "decision"]);
  assert.ok(step.chips.includes("explain") && step.chips.includes("note"));
  // an urgent rule met after the freeze: the emergency first, the handoff to sign, the referral to write — no plan
  setFinding(rec, "hot_joint", "present", T0 + 2 * MIN);
  setFinding(rec, "fever", "present", T0 + 2 * MIN);
  ({ step } = turnOf(rec, T0 + 2 * MIN));
  assert.equal(step.stage, "urgent");
  assert.deepEqual(step.need, ["decision"]);
  assert.ok(step.chips.includes("referral"));
  assert.ok(step.say[0].args.some((a) => a.startsWith("r:")));
});

test("the agent on a consultation: the age, the universal screen three at a time, the specialty's own flags beside the impression; an emergency before all", () => {
  const rec = newEncounter({ id: "cl_agent0002", now: T0, synthetic: true, patient: "A2", consult: { specialty: "neurology", complaint: "反复头痛三天", pack: "" } });
  let step = CP.consultStep(rec, generalSupport(rec, T0));
  assert.equal(step.stage, "age");
  assert.deepEqual(step.need, ["basics"]);
  setMeasure(rec, "age", 35, T0);
  setMeasure(rec, "sex", "female", T0);
  step = CP.consultStep(rec, generalSupport(rec, T0));
  assert.equal(step.stage, "screen");
  assert.equal(step.asks.length, 3);
  assert.ok(step.asks.every((a) => U.FLAG_IDS.includes(a.id)));
  for (const id of U.FLAG_IDS) setFinding(rec, id, "absent", T0);
  step = CP.consultStep(rec, generalSupport(rec, T0));
  assert.equal(step.stage, "judgment");
  assert.ok(step.need.includes("impression") && step.need.includes("vitals") && step.need.includes("specialty"));
  assert.ok(step.asks.every((a) => a.why === "specialty" || a.why === "pending"));
  freeze(rec, T0 + MIN);
  step = CP.consultStep(rec, generalSupport(rec, T0 + MIN));
  assert.equal(step.stage, "decide");
  assert.ok(step.need.includes("plan") && step.need.includes("decision"));
  // a thunderclap headache: the emergency, its handoff, and no routine step
  setFinding(rec, "thunderclap", "present", T0 + 2 * MIN);
  step = CP.consultStep(rec, generalSupport(rec, T0 + 2 * MIN));
  assert.equal(step.stage, "urgent");
  assert.deepEqual(step.need, ["decision"]);
});

test("what a message asks for: a short command is one; a longer message is the case, whatever it mentions", () => {
  const cases = [["写转诊信", "referral"], ["写一份病历", "note"], ["给患者的宣教", "handout"], ["写随访记录", "followup"], ["下一步问什么？", "next"],
    ["为什么推荐运动？", "explain"], ["write a referral letter", "referral"], ["SOAP note please", "note"], ["patient handout", "handout"], ["what next?", "next"],
    ["why the walking aid?", "explain"], ["", "next"],
    ["膝盖疼两年，上下楼更疼，不发烧", "words"], ["上次随访后好转", "words"], ["既往病历显示高血压", "words"],
    ["patient was referred by GP for knee pain, no fever, worse on stairs for two years", "words"]];
  for (const [text, want] of cases) assert.equal(CP.intentOf(text), want, text);
});

test("the agent's model: given the support's own state, never a suggestion before the judgment; a fact kept only on the physician's own words", () => {
  const rec = newEncounter({ id: "cl_agent0003", now: T0, synthetic: true, patient: "A3" });
  setMeasure(rec, "age", 62, T0);
  setMeasure(rec, "sex", "female", T0);
  screened(rec);
  setFinding(rec, "activity_pain", "present", T0);
  setFinding(rec, "chronic", "present", T0);
  let { step, s, ap } = turnOf(rec);
  const said = "62岁女性，下楼梯的时候疼，没有发烧，晨僵十分钟";
  const before = CP.kneeContext(rec, s, { step, ap, history: [] });
  // before the judgment: no comparison, no plan, no sources; the questions it may name are the support's own
  assert.equal(before.judgment, null);
  assert.equal(before.approaches, null);
  assert.equal(before.support, null);
  assert.deepEqual(before.sources, {});
  assert.deepEqual(before.nextQuestions.map((q) => q.id), step.asks.map((a) => a.id));
  const msg = CP.kneeMessages(before, said);
  assert.ok(msg.system.includes("conversational agent of TaoClin") && msg.system.includes("Never write a dose"));
  assert.ok(msg.text.includes(said));
  assert.deepEqual(identifiers(msg.system), []);
  // its facts: an id it may read, a state, and the words — found in what the physician wrote — or nothing
  const answer = `先排除急症。\n\`\`\`json\n${JSON.stringify({ facts: [
    { id: "stairs_difficulty", state: "present", words: "下楼梯的时候疼" }, { id: "fever", state: "absent", words: "没有发烧" },
    { id: "night_pain", state: "present", words: "晚上疼得睡不着" }, { id: "nosuch", state: "present", words: "下楼梯" }, { id: "age_45", state: "present", words: "62岁" },
    { id: "swelling", state: "maybe", words: "没有发烧" }, { id: "fever", state: "present", words: "没有发烧" }],
    asks: [step.asks[0]?.id, "q_made_up"].filter(Boolean), cites: ["ng226"] })}\n\`\`\``;
  let got = CP.parseKnee(answer, before, said);
  assert.equal(got.text, "先排除急症。");
  assert.deepEqual(got.facts.map((f) => `${f.id}:${f.state}`), ["stairs_difficulty:present", "fever:absent"]);
  assert.deepEqual(got.asks, step.asks.slice(0, 1).map((a) => a.id));
  assert.deepEqual(got.cites, []); // no source was given before the freeze
  assert.deepEqual(got.withheld, []);
  // kept as a turn the record validates
  addChat(rec, clinicianTurn(said), T0 + MIN);
  addChat(rec, CP.kneeTurn(got, "Hospital · clin-1"), T0 + MIN);
  assert.deepEqual(validate(rec), []);
  // before the freeze, a formula, a medicine or a pattern the clinician was not shown withholds the whole answer — but the
  // urgent rules the support itself shows may be named
  for (const early of ["可以考虑独活寄生汤。", "外用双氯芬酸凝胶即可。", "像是痛痹。", "建议关节腔注射糖皮质激素。"]) {
    got = CP.parseKnee(early, before, said);
    assert.equal(got.text, "", early);
    assert.deepEqual(got.withheld, ["early"], early);
  }
  const pending = newEncounter({ id: "cl_agent0004", now: T0, synthetic: true, patient: "A4" });
  const sp = support(pending, { records: [], now: T0 });
  const cp = CP.kneeContext(pending, sp, { step: CP.kneeStep(pending, sp, null), ap: null, history: [] });
  assert.deepEqual(CP.parseKnee("先排除化脓性关节炎：有没有发热、关节红肿？", cp, "膝痛").withheld, []);
  // what the physician wrote may be echoed: it is theirs, not a suggestion
  assert.deepEqual(CP.parseKnee("你提到的布洛芬已记录为正在用。", before, "她在吃布洛芬").withheld, []);
  // a dose or a regimen, an identifier: withheld whole, citations too
  for (const [text, why] of [["布洛芬 400mg 每日三次。", "dose"], ["每日三次外用。", "dose"], ["患者电话 13812345678。", "identifier"]]) {
    got = CP.parseKnee(text, before, said);
    assert.equal(got.text, "", text);
    assert.ok(got.withheld.includes(why), text);
  }
  // after the freeze the context holds the recommended plan with its sources; a medicine it did not show is named back
  setJudgment(rec, "undecided", T0);
  rec.plan.actions = ["education", "exercise", "review"];
  freeze(rec, T0 + 2 * MIN);
  ({ step, s, ap } = turnOf(rec, T0 + 2 * MIN));
  const rx = recommend(rec, s);
  const after = CP.kneeContext(rec, s, { step, ap, rx, draft: draftPlan(rec, s, rx), history: rec.chat });
  assert.ok(after.judgment.plan.length === 3 && after.support && Object.keys(after.sources).length > 0);
  assert.equal(after.history.length, 2);
  const cite = Object.keys(after.sources)[0];
  got = CP.parseKnee(`运动是核心治疗。也有人用曲马多。\n\`\`\`json\n{"facts":[],"asks":[],"cites":["${cite}","made_up"]}\n\`\`\``, after, "为什么推荐运动？");
  assert.equal(got.text, "运动是核心治疗。也有人用曲马多。");
  assert.deepEqual(got.cites, [cite]);
  assert.deepEqual(got.withheld, []);
  assert.deepEqual(got.offList, ["p:tramadol"]);
  // in the silent mode nothing is shown after the freeze either: a medicine it was not given is withheld, not named back
  rec.plan.silent = true;
  const quiet = CP.kneeContext(rec, s, { step, ap, rx: null, history: [] });
  assert.equal(quiet.support, null);
  assert.deepEqual(CP.parseKnee("也有人用曲马多。", quiet, "为什么推荐运动？").withheld, ["closed"]);
  rec.plan.silent = false;
  // an answer that is only an object, its words in "say"; one that is unreadable
  assert.equal(CP.parseKnee('{"say":"好的。","facts":[],"asks":[],"cites":[]}', before, said).text, "好的。");
  assert.equal(CP.splitAnswer("先排除急症。{\"facts\":[]}").prose, "先排除急症。");
});

test("the agent's answer as it arrives: whole clauses only, nothing of its JSON, and nothing more once a clause fails its checks", () => {
  const ok = (t) => !CP.withheldFrom(t, {}, "").length;
  assert.deepEqual(CP.streamable("先排除危险信号。请问有没有发热？然后", ok), { text: "先排除危险信号。请问有没有发热？", stop: false });
  assert.deepEqual(CP.streamable("先排除危险信号", ok), { text: "", stop: false });
  assert.deepEqual(CP.streamable("好的。\n```json\n{\"facts\":[]}", ok), { text: "好的。", stop: false });
  assert.deepEqual(CP.streamable("{\"say\":\"好的。\"", ok), { text: "", stop: false });
  assert.deepEqual(CP.streamable("The score is 1.5 today", ok), { text: "", stop: false }); // 1.5 is no clause end
  assert.deepEqual(CP.streamable("Rest first. Then", ok), { text: "Rest first.", stop: false });
  assert.deepEqual(CP.streamable("可用布洛芬 400 mg 每日三次。", ok), { text: "", stop: true });
  assert.deepEqual(CP.streamable("患者电话 13812345678，", ok), { text: "", stop: false }); // not yet a whole clause
  assert.deepEqual(CP.streamable("患者电话 13812345678。", ok), { text: "", stop: true });
});

test("the agent's documents: drafted from the record alone — the note, the patient's handout with its safety net, the referral, the follow-up — and a model's rewrite kept only as its checks pass", () => {
  const rec = walkthrough();
  const s0 = support(rec, { records: [], now: T0 + 3 * MIN });
  screened(rec, T0 + 3 * MIN);
  const s = support(rec, { records: [], now: T0 + 3 * MIN });
  assert.ok(s.gate.routine, s0.gate.why);
  decide(rec, { final: ["education", "exercise", "review"], verdicts: {}, role: "physician", reviewOn: "2027-01-04", handoff: "", note: "" }, T0 + 4 * MIN);
  const f = DOC.kneeFacts(support(rec, { records: [], now: T0 + 4 * MIN }));
  const note = DOC.toText(DOC.draft("note", rec, f));
  for (const x of ["# 门诊记录", "## 危险信号筛查", "## 计划", "复诊：2027-01-04", "签署：", "个体化治疗性运动"]) assert.ok(note.includes(x), x);
  assert.ok(!note.includes("physician"), "the role by its name");
  assert.deepEqual(doses(note, {}), []);
  const handout = DOC.draft("handout", rec, f);
  const text = DOC.toText(handout);
  for (const x of ["膝关节突然红、肿、发热，或伴有发烧", "受伤后膝关节不能负重", "症状明显加重，或出现新的、让你担心的症状", "复诊日期：2027-01-04"]) assert.ok(text.includes(x), x);
  assert.ok(!handout.sections.find((x) => x.h === "出现以下情况请立即就医").edit);
  assert.ok(!text.includes("胸痛"), "the knee pathway's own safety net");
  // a consultation's handout carries the universal one
  const cons = newEncounter({ id: "cl_agent0005", now: T0, synthetic: true, patient: "A5", consult: { specialty: "neurology", complaint: "反复头痛三天", pack: "" } });
  const ch = DOC.toText(DOC.draft("handout", cons, DOC.consultFacts(generalSupport(cons, T0))));
  assert.ok(ch.includes("胸痛、胸闷或呼吸困难") && ch.includes("反复头痛三天") && !ch.includes("膝关节"));
  // the referral: why — the urgent rule and what it asks —, the case in brief, the background and medicines as recorded
  const urgent = newEncounter({ id: "cl_agent0006", now: T0, synthetic: true, patient: "A6" });
  setMeasure(urgent, "age", 50, T0);
  setFinding(urgent, "hot_joint", "present", T0);
  setFinding(urgent, "fever", "present", T0);
  const uf = DOC.kneeFacts(support(urgent, { records: [], now: T0 }));
  const ref = DOC.toText(DOC.draft("referral", urgent, uf));
  assert.ok(ref.includes(ruleOf("septic").zh) && ref.includes("## 背景与用药"), ref);
  assert.ok(DOC.toText(DOC.draft("handout", urgent, uf)).includes("医生已建议你今天就去急诊或专科"));
  // the follow-up note: none yet, then its four lines
  assert.ok(DOC.toText(DOC.draft("followup", rec, f)).includes("尚无随访记录"));
  assert.equal(DOC.rewritable(DOC.draft("followup", rec, f)), false);
  addFollowUp(rec, { at: T0 + DAY, on: "2027-01-04", outcome: "better", walk: null, pain: null, used: [], done: [], note: "", screened: true, next: "2027-02-01", owner: "主治医师" }, T0 + DAY);
  const fu = DOC.toText(DOC.draft("followup", rec, f));
  assert.ok(fu.includes("目标：") && fu.includes("下一步：") && fu.includes("2027-02-01"), fu);
  // the model is given the narrative parts only; what it writes is kept with the fixed parts as drafted — or refused whole
  const m = DOC.docMessages(handout);
  assert.ok(!m.text.includes("出现以下情况请立即就医") && m.text.includes("今天的情况"));
  assert.ok(m.system.includes("Never write a dose"));
  const good = DOC.parseDoc("```markdown\n# 给患者的说明\n\n## 今天的情况\n今天我们一起看了你的膝盖。\n```", handout);
  assert.deepEqual(good.problems, []);
  assert.ok(good.text.startsWith("# 给患者的说明") && good.text.includes("## 出现以下情况请立即就医") && good.text.includes("受伤后膝关节不能负重"));
  for (const [answer, why] of [["今天看了膝盖，可以吃布洛芬。", "unlisted"], ["每次两片。", "dose"], ["联系电话 13812345678", "identifier"], ["", "empty"],
    ["考虑独活寄生汤。", "unlisted"]]) {
    const got = DOC.parseDoc(answer, handout);
    assert.equal(got.text, "", answer);
    assert.ok(got.problems.includes(why), `${answer}: ${got.problems}`);
  }
});

test("the agent's record: the conversation and the documents kept, bounded, validated, scanned for identifiers, exported, and not carried to the next visit", () => {
  const rec = walkthrough();
  for (let i = 0; i < 305; i++) addChat(rec, clinicianTurn(`第${i}句`), T0 + i);
  assert.equal(rec.chat.length, 300);
  assert.equal(rec.chat[0].text, "第5句");
  assert.deepEqual(validate(rec), []);
  assert.equal(keepDocument(rec, { kind: "nosuch", text: "x", by: "rules", lang: "zh" }, T0), null);
  assert.equal(keepDocument(rec, { kind: "note", text: "   ", by: "rules", lang: "zh" }, T0), null);
  const d = keepDocument(rec, { kind: "note", text: "# 门诊记录\r\n\r\n## 计划\n- 运动", by: "rules", lang: "zh" }, T0 + 5 * MIN);
  assert.ok(d && d.text === "# 门诊记录\n\n## 计划\n- 运动" && DOC_KINDS.includes(d.kind));
  assert.ok(rec.audit.some((a) => a.what === "document" && a.detail.startsWith("note · rules")));
  keepDocument(rec, { kind: "handout", text: "x".repeat(9000), by: "Hospital · clin-1", lang: "zh" }, T0 + 6 * MIN);
  assert.equal(rec.documents[1].text.length, 8000);
  assert.ok(rec.audit.at(-1).detail.includes("model"));
  assert.deepEqual(validate(rec), []);
  // a damaged or hostile file is refused whole
  for (const bad of [{ ...rec, chat: [{ role: "x" }] }, { ...rec, documents: [{ id: "", kind: "note", at: 1, text: "x", by: "rules", lang: "zh" }] },
    { ...rec, documents: [{ id: "d1", kind: "poem", at: 1, text: "x", by: "rules", lang: "zh" }] },
    { ...rec, chat: [{ ...clinicianTurn("x"), at: 1, withheld: ["because"] }] }]) assert.ok(validate(bad).length > 0);
  // an identifier in a document is found like anywhere else
  const leaky = structuredClone(rec);
  leaky.documents[0].text = "患者电话 13812345678";
  assert.ok(recordIdentifiers(leaky).some((x) => x.field.startsWith("documents")));
  // the summary carries the documents kept, their headings one level below its own
  const md = encounterMarkdown(rec, support(rec, { records: [], now: T0 + 7 * MIN }), T0 + 7 * MIN);
  assert.ok(md.includes("## 文书") && md.includes("#### 门诊记录") && md.includes("##### 计划") && md.includes("规则起草"));
  // the next visit starts its own conversation
  const next = nextVisit(rec, "cl_agent0007", T0 + DAY);
  assert.equal(next.chat, undefined);
  assert.equal(next.documents, undefined);
});

test("the independent review of the agent: no treatment while routine care is closed, an emergency before the freeze or after a signature, what a message asks, names however spelt", () => {
  // routine care closed after the freeze (an emergency): a treatment the agent was not given is withheld, not named back
  const rec = newEncounter({ id: "cl_agrev0001", now: T0, synthetic: true, patient: "R1" });
  setMeasure(rec, "age", 62, T0);
  setMeasure(rec, "sex", "female", T0);
  screened(rec);
  setFinding(rec, "activity_pain", "present", T0);
  setJudgment(rec, "undecided", T0);
  rec.plan.actions = ["education", "exercise", "review"];
  freeze(rec, T0 + MIN);
  setFinding(rec, "hot_joint", "present", T0 + 2 * MIN);
  setFinding(rec, "fever", "present", T0 + 2 * MIN);
  let { step, s, ap } = turnOf(rec, T0 + 2 * MIN);
  assert.equal(step.stage, "urgent");
  const closed = CP.kneeContext(rec, s, { step, ap, history: [] });
  assert.equal(closed.routine, false);
  for (const text of ["先口服 NSAID 止痛，观察几天再说。", "可以先用独活寄生汤。", "关节腔注射激素可以缓解。"]) {
    const got = CP.parseKnee(text, closed, "怎么处理");
    assert.deepEqual(got.withheld, ["closed"], text);
    assert.equal(got.text, "");
  }
  assert.deepEqual(CP.parseKnee("先排除化脓性关节炎，今天转急诊。", closed, "怎么处理").withheld, []);
  // an emergency before the freeze: the facts frozen first (the decision rests on them); a consultation's with its impression
  const early = newEncounter({ id: "cl_agrev0002", now: T0, synthetic: true, patient: "R2" });
  setMeasure(early, "age", 50, T0);
  setMeasure(early, "sex", "male", T0);
  setFinding(early, "hot_joint", "present", T0);
  setFinding(early, "fever", "present", T0);
  ({ step } = turnOf(early));
  assert.equal(step.stage, "urgent");
  assert.deepEqual(step.need, ["freeze"]);
  assert.ok(step.say.some((m) => m.zh.startsWith("先冻结此刻的事实")));
  freeze(early, T0 + MIN);
  ({ step } = turnOf(early, T0 + MIN));
  assert.deepEqual(step.need, ["decision"]);
  const child = newEncounter({ id: "cl_agrev0003", now: T0, synthetic: true, patient: "R3" });
  setMeasure(child, "age", 12, T0);
  setMeasure(child, "sex", "female", T0);
  screened(child);
  ({ step } = turnOf(child));
  assert.equal(step.stage, "child");
  assert.deepEqual(step.need, ["freeze"]);
  const cons = newEncounter({ id: "cl_agrev0004", now: T0, synthetic: true, patient: "R4", consult: { specialty: "neurology", complaint: "突发剧烈头痛", pack: "" } });
  setMeasure(cons, "age", 40, T0);
  setMeasure(cons, "sex", "male", T0);
  setFinding(cons, "thunderclap", "present", T0);
  assert.deepEqual(CP.consultStep(cons, generalSupport(cons, T0)).need, ["impression"]);
  // an emergency after a decision signed without a handoff: the emergency again, the decision to revise, no handout
  const signed = newEncounter({ id: "cl_agrev0005", now: T0, synthetic: true, patient: "R5" });
  setMeasure(signed, "age", 62, T0);
  setMeasure(signed, "sex", "female", T0);
  screened(signed);
  setFinding(signed, "activity_pain", "present", T0);
  setFinding(signed, "morning_stiff_long", "absent", T0);
  signed.plan.actions = ["education", "exercise", "review"];
  freeze(signed, T0 + MIN);
  decide(signed, { final: ["education", "exercise", "review"], verdicts: {}, role: "physician", reviewOn: "", handoff: "", note: "" }, T0 + 2 * MIN);
  ({ step } = turnOf(signed, T0 + 2 * MIN));
  assert.equal(step.stage, "follow");
  assert.ok(step.chips.includes("handout"));
  setFinding(signed, "hot_joint", "present", T0 + 3 * MIN);
  setFinding(signed, "fever", "present", T0 + 3 * MIN);
  ({ step } = turnOf(signed, T0 + 3 * MIN));
  assert.equal(step.stage, "urgent");
  assert.deepEqual(step.need, ["decision"]);
  assert.ok(!step.chips.includes("handout"));
  // what a message asks: the case, whatever words it holds
  for (const [text, want] of [["不知道为什么左膝突然又红又肿，还发烧38.6度", "words"], ["给患者的止痛药没效果，昨晚开始发烧", "words"], ["外院骨科看过，建议转诊", "words"],
    ["患者自述出处不明的黑便两次", "words"], ["为什么推荐助行器？", "explain"], ["写转诊信。", "referral"], ["给患者的宣教", "handout"], ["下一步？", "next"]]) {
    assert.equal(CP.intentOf(text), want, text);
  }
  // names however spelt: no space, in English on any page, in everyday Chinese
  const before = CP.kneeContext(early, support(early, { records: [], now: T0 }), { step: CP.kneeStep(early, support(early, { records: [], now: T0 }), null), ap: null, history: [] });
  for (const text of ["建议外用NSAID。", "Consider knee osteoarthritis and exercise therapy.", "考虑骨关节炎。", "建议关节腔注射激素。"]) {
    assert.ok(CP.unshownNames(text, before, "膝痛").length > 0, text);
  }
  // an amount the physician once wrote excuses none the model gives
  const said = "她自己吃布洛芬，每次2片，每日三次";
  const withHistory = { ...closed, history: [{ by: "physician", text: said }] };
  assert.ok(CP.withheldFrom("可以继续每次2片，每日三次。", withHistory, "还要继续吗").includes("dose"));
});

test("the independent review of the agent's documents: the safety lines kept as drafted, medicines told only once approved, no pseudonym or date sent, no added reassurance or finding", () => {
  const rec = newEncounter({ id: "cl_agrev0006", now: T0, synthetic: true, patient: "P-0042" });
  setMeasure(rec, "age", 50, T0);
  setMeasure(rec, "sex", "male", T0);
  setFinding(rec, "hot_joint", "present", T0);
  setFinding(rec, "fever", "present", T0);
  rec.meds.push(Object.assign(medFrom("ibuprofen", "m1", T0), { status: "proposed" }));
  addChat(rec, { ...clinicianTurn("她自己吃布洛芬，每次2片，每日三次"), kind: "said" }, T0);
  addChat(rec, { ...clinicianTurn("写病历"), kind: "ask" }, T0);
  const f = DOC.kneeFacts(support(rec, { records: [], now: T0 }));
  assert.equal(f.routine, false);
  // the handout in an emergency: the urgent instruction leads, kept; no medicine told — none was approved
  const handout = DOC.draft("handout", rec, f);
  assert.ok(handout.sections[0].lead && handout.sections[0].lines[0].includes("今天就去急诊"));
  assert.ok(!handout.sections.some((x) => x.h === "用药"));
  // a rewrite that reassures, or adds a finding, is refused; one that keeps to the draft keeps the urgent line first
  for (const [answer, why] of [["## 今天的情况\n问题不大，回家休息观察即可。", "reassure"], ["## 今天的情况\n今天看了膝盖，没有发热。", "reassure"],
    ["## 今天的情况\n今天看了膝盖，有点腰痛。", "unlisted"]]) {
    const got = DOC.parseDoc(answer, handout);
    assert.ok(got.problems.includes(why) || (why === "reassure" && got.problems.length > 0), `${answer}: ${got.problems}`);
  }
  const ok = DOC.parseDoc("## 今天的情况\n今天我们一起看了你的膝盖。", handout);
  assert.deepEqual(ok.problems, []);
  assert.ok(ok.text.indexOf("今天就去急诊") < ok.text.indexOf("今天我们一起看了你的膝盖"), ok.text);
  // the referral is never rewritten; the note gains a summary, every part of it as drafted, nothing private sent
  assert.equal(DOC.rewritable(DOC.draft("referral", rec, f)), false);
  const note = DOC.draft("note", rec, f);
  const sent = DOC.docMessages(note).text;
  assert.ok(!sent.includes("P-0042") && !/\d{4}年\d{1,2}月\d{1,2}日/.test(sent), sent);
  const summary = DOC.parseDoc("50岁男性，膝关节红热伴发热，疑似化脓性关节炎，须急诊评估。", note);
  assert.deepEqual(summary.problems, []);
  for (const x of DOC.toText(note).split("\n").filter((l) => l.startsWith("- "))) assert.ok(summary.text.includes(x), x);
  assert.ok(summary.text.includes("## 小结"));
  // the clinician's own amount is theirs: a summary that repeats it as advice is refused; the history line shows it as written
  assert.ok(DOC.parseDoc("建议布洛芬每次2片、每日三次继续服用。", note).problems.includes("dose"));
  assert.ok(DOC.toText(note).includes("病史（医生记录）：她自己吃布洛芬，每次2片，每日三次"));
  assert.ok(!DOC.toText(note).includes("写病历"), "a request is not history");
  // once a decision signed with routine care open approves it, the medicine is told — never one the decision paused
  const open = walkthrough();
  screened(open, T0 + 3 * MIN);
  open.meds.push(Object.assign(medFrom("diclofenac_gel", "m9", T0), { status: "proposed" }));
  decide(open, { final: ["education", "exercise", "review"], verdicts: {}, role: "physician", reviewOn: "", handoff: "", note: "" }, T0 + 4 * MIN);
  const of = DOC.kneeFacts(support(open, { records: [], now: T0 + 4 * MIN }));
  assert.ok(of.routine);
  const told = DOC.toText(DOC.draft("handout", open, of));
  assert.ok(told.includes("## 用药") && told.includes("按医生的嘱咐或药品说明书使用"), told);
  open.decision.paused = ["m:m9"];
  const paused = DOC.toText(DOC.draft("handout", open, of));
  assert.ok(!paused.includes(medName({ product: "diclofenac_gel", name: "" })), paused);
  assert.ok(DOC.toText(DOC.draft("note", open, of)).includes(`${medName({ product: "diclofenac_gel", name: "" })}（暂缓）`));
});
