// @ts-check
// The agent's documents (docs/clinic.md, the agent; ADR 0053): the visit note, the patient's handout, the referral or
// handoff letter and the follow-up note, drafted from the record alone — every line a fact recorded, a judgment the
// clinician wrote, a decision signed or a rule's own words, in the page's language — for the clinician to edit and
// keep (record.js keepDocument).  With an approved model the narrative parts may be rewritten (docMessages): the model
// is given the draft and nothing else; the parts marked fixed — the medicines, the safety net, the next review, the
// decision — are appended to its text unchanged; and its text is refused whole when it gives a dose or a regimen, names
// a medicine, medicinal, treatment, pattern or diagnosis the draft does not, or carries an identifier.  Nothing here
// decides, and nothing is sent from here (../clinic-model.js sends).

import { T, LANGUAGE } from "../i18n.js";
import { ACTION, DERIVED, FINDINGS, PATTERNS } from "./knowledge.js";
import { FLAG_IDS } from "./universal.js";
import { WHY } from "./gate.js";
import { frozen } from "./record.js";
import { actionName, day, fill, findingName, goalName, joined, medName, num, ruleOf, specialtyName } from "./labels.js";
import { fourLines } from "./followup.js";
import { doses, regimen } from "./agent.js";
import { intentOf, unshownNames } from "./copilot.js";
import { identifiers } from "./privacy.js";
import { isGeneral } from "./specialties.js";
import { roleName } from "./exports.js";

/** @typedef {import("./record.js").Encounter} Encounter */
/** @typedef {import("./record.js").DocKind} DocKind */
/** @typedef {{ h: string, lines: string[], fixed?: boolean }} Section  `fixed`: kept as drafted when a model rewrites the rest */
/** @typedef {{ kind: DocKind, title: string, sections: Section[] }} Draft */
/**
 * What a document reads of the decision support, the same for both pathways: the findings' states, the urgent rules met
 * and those not yet ruled out, the referrals a source asks for, the red flags still unasked, NEWS2, and whether routine
 * care is closed for the age.
 * @typedef {{ states: Record<string, string>, met: string[], pending: string[], soon: string[], unscreened: string[], news2: any, why: string }} Facts
 */

/** What a document reads of the knee pathway's support (engine.js).  @param {any} s @returns {Facts} */
export const kneeFacts = (s) => ({ states: s.states, met: s.urgent.met.map((/** @type {any} */ u) => u.id), pending: s.urgent.pending.map((/** @type {any} */ p) => p.id),
  soon: s.gate.tri.soon.map((/** @type {any} */ x) => x.id), unscreened: s.gate.tri.unscreened, news2: s.gate.tri.news2, why: s.gate.why || "" });
/** …and of a consultation's (general.js).  @param {any} g @returns {Facts} */
export const consultFacts = (g) => ({ states: g.st, met: g.tri.met.map((/** @type {any} */ m) => m.id), pending: g.tri.pending.map((/** @type {any} */ p) => p.id),
  soon: g.tri.soon.map((/** @type {any} */ x) => x.id), unscreened: g.tri.unscreened, news2: g.tri.news2, why: g.gate?.why || "" });

const SECTION = Object.fromEntries(FINDINGS.map((f) => [f.id, f.section]));
/** The medicines' reconciliation is a check done, not a background condition: said on its own line. */
const RECONCILED = "meds_reconciled";
const short = (/** @type {string} */ name) => name.split(/[（(]/)[0].trim();
const listOf = (/** @type {string[]} */ ids) => joined(ids.map(findingName));
/** The findings of these sections in a state (a red flag of the screen counts as one of "redflag").  @param {Facts} f @param {string[]} sections @param {string} state */
const inSections = (f, sections, state) => Object.entries(f.states).filter(([id, v]) => v === state && id !== RECONCILED && !DERIVED.includes(id) && !/^age_\d+$/.test(id)
  && sections.includes(SECTION[id] || (FLAG_IDS.includes(id) ? "redflag" : "specialty"))).map(([id]) => id);

/** The patient as the record has them: an age, a sex, a BMI (never more).  @param {Encounter} rec */
function basics(rec) {
  return [rec.age !== null ? fill(T("{0}岁"), rec.age) : "", rec.sex === "female" ? T("女") : rec.sex === "male" ? T("男") : "", rec.bmi !== null ? `BMI ${num(rec.bmi, 1)}` : ""]
    .filter(Boolean).join(" · ") || T("（未填写）");
}
/** The medicines current or proposed, by name and status.  @param {Encounter} rec */
const medicines = (rec) => rec.meds.filter((m) => m.status !== "stopped");
const medLine = (/** @type {any} */ m) => fill(T("{0}（{1}）"), m.product === "custom" ? m.name : medName(m), m.status === "current" ? T("正在用") : T("拟用"));
/** The vital signs a consultation recorded, as one line.  @param {Encounter} rec */
function vitalsLine(rec) {
  const v = rec.consult?.vitals;
  if (!v) return "";
  const parts = [v.rr !== null ? `RR ${num(v.rr)}` : "", v.spo2 !== null ? `SpO₂ ${num(v.spo2)}%` : "", v.sbp !== null ? `SBP ${num(v.sbp)}` : "",
    v.hr !== null ? `HR ${num(v.hr)}` : "", v.temp !== null ? `T ${num(v.temp, 1)}℃` : "", v.acvpu ? `ACVPU ${v.acvpu}` : "", v.o2 ? T("吸氧") : ""].filter(Boolean);
  return parts.length ? fill(T("生命体征：{0}"), parts.join(" · ")) : "";
}
/** What the decision says it is: a consultation's items, the knee pathway's final plan.  @param {Encounter} rec */
function decided(rec) {
  const d = rec.decision;
  if (!d) return [];
  if (d.items?.length) return d.items.map((i) => fill(T("{0}：{1}"), ITEM()[i.kind] || i.kind, i.text));
  return d.final.map((id) => short(actionName(id)));
}
const ITEM = () => /** @type {Record<string, string>} */ ({ investigation: T("检查"), nondrug: T("非药物处理"), medicine: T("药物"), formula: T("方剂"), referral: T("转诊"),
  followup: T("随访"), safety: T("安全提示") });
/** The urgent rules, each with what it asks to be done.  @param {string[]} ids */
const rules = (ids) => ids.map((id) => { const r = ruleOf(id); return r.act ? `${T(r.zh)} — ${T(r.act)}` : T(r.zh); });

/**
 * A document drafted from the record.  @param {DocKind} kind @param {Encounter} rec @param {Facts} f
 * @param {{ flagName?: (id: string) => string }} [o]
 * @returns {Draft}
 */
export function draft(kind, rec, f, o = {}) {
  if (kind === "handout") return handout(rec, f);
  if (kind === "referral") return referral(rec, f);
  if (kind === "followup") return followupNote(rec, o);
  return note(rec, f);
}

/** The visit note: the encounter, what was said and found, the screen, the clinician's judgment; the plan as decided.  @param {Encounter} rec @param {Facts} f @returns {Draft} */
function note(rec, f) {
  const cs = rec.consult, knee = !isGeneral(rec);
  const said = [...inSections(f, ["presentation", "course", "function", "response"], "present")];
  const denied = [...inSections(f, ["presentation", "course", "function", "response"], "absent")];
  // the history as the clinician wrote it in the conversation (their messages that were the case, not a request)
  const told = (cs && isGeneral(rec) ? cs.turns : rec.chat || []).filter((t) => t.role === "clinician" && intentOf(t.text) === "words").slice(-5)
    .map((t) => fill(T("病史（医生记录）：{0}"), t.text.replace(/\s+/g, " ").slice(0, 300)));
  const subjective = [
    ...told,
    said.length ? fill(T("所述：{0}"), listOf(said)) : "",
    denied.length ? fill(T("否认：{0}"), listOf(denied)) : "",
    ...(cs ? cs.notes.map((n) => (n.state === "present" ? fill(T("所述：{0}"), n.text) : fill(T("否认：{0}"), n.text))) : []),
    rec.narrative?.length ? fill(T("患者原话：「{0}」"), rec.narrative[rec.narrative.length - 1].text.slice(0, 300)) : "",
    rec.goals.length ? fill(T("目标：{0}"), joined(rec.goals.map(goalName))) : "",
    inSections(f, ["background"], "present").length ? fill(T("合并症与背景：{0}"), listOf(inSections(f, ["background"], "present"))) : "",
  ].filter(Boolean);
  const exam = inSections(f, ["exam"], "present"), examNo = inSections(f, ["exam"], "absent"), tcm = inSections(f, ["tcm"], "present");
  const objective = [
    exam.length ? fill(T("查体：{0}"), listOf(exam)) : "",
    examNo.length ? fill(T("查体未见：{0}"), listOf(examNo)) : "",
    tcm.length ? fill(T("中医四诊：{0}"), listOf(tcm)) : "",
    vitalsLine(rec),
    f.news2?.applicable && f.news2?.complete ? fill(T("NEWS2：{0} 分"), num(f.news2.score)) : "",
  ].filter(Boolean);
  const flags = inSections(f, ["redflag", "specialty"], "present");
  const screen = [
    f.met.length ? fill(T("急症：{0}"), joined(f.met.map((id) => T(ruleOf(id).zh)))) : "",
    f.pending.length ? fill(T("尚未排除：{0}"), joined(f.pending.map((id) => T(ruleOf(id).zh)))) : "",
    flags.length ? fill(T("阳性：{0}"), listOf(flags)) : "",
    f.unscreened.length ? fill(T("危险信号尚未筛查：{0} 项"), num(f.unscreened.length)) : T("危险信号已逐项筛查"),
  ].filter(Boolean);
  const assessment = [
    !knee && rec.plan.note ? fill(T("初步判断：{0}"), rec.plan.note) : "",
    knee && rec.plan.tcm ? fill(T("初步判断（中医）：{0}"), rec.plan.tcm === "undecided" ? T("暂不判断") : T(PATTERNS.find((p) => p.id === rec.plan.tcm)?.zh || rec.plan.tcm)) : "",
    knee && frozen(rec) ? fill(T("初始计划：{0}"), joined(rec.plan.actions.map((id) => short(actionName(id)))) || T("（空）")) : "",
    rec.decision?.diagnosis ? fill(T("诊断：{0}"), rec.decision.diagnosis) : "",
  ].filter(Boolean);
  const d = rec.decision;
  const plan = d ? [
    fill(T("今日决定：{0}"), joined(decided(rec)) || T("（空）")),
    ...medicines(rec).map(medLine),
    f.states[RECONCILED] === "present" ? T("已核对全部用药（含中成药、外用药、保健品与药膳）") : "",
    d.handoff ? fill(T("交接：{0}"), d.handoff) : "",
    d.reviewOn ? fill(T("复诊：{0}"), d.reviewOn) : "",
    fill(T("签署：{0} · {1}"), d.role ? roleName(d.role) : "—", day(d.at)),
  ].filter(Boolean) : [T("今日决定尚未签署。"), ...medicines(rec).map(medLine)];
  if (medicines(rec).length) plan.push(T("剂量与用法由医师按说明书与药典确定。"));
  const fu = rec.followups.at(-1);
  return { kind: "note", title: fill(T("门诊记录 · 第{0}次就诊"), rec.visit), sections: [
    { h: T("就诊"), lines: [fill(T("代号 {0} · {1}"), rec.patient, day(rec.updated)), knee ? T("路径：成人膝痛") : fill(T("专科：{0}"), specialtyName(cs?.specialty || "general")),
      cs?.complaint ? fill(T("主诉：{0}"), cs.complaint) : "", fill(T("患者：{0}"), basics(rec))].filter(Boolean) },
    { h: T("主诉与病史"), lines: subjective.length ? subjective : [T("（未记录）")] },
    { h: T("查体与检查"), lines: objective.length ? objective : [T("（未记录）")] },
    { h: T("危险信号筛查"), lines: screen },
    { h: T("评估"), lines: assessment.length ? assessment : [T("（未记录）")] },
    { h: T("计划"), lines: plan, fixed: true },
    ...(fu ? [{ h: T("随访"), lines: followLines(rec, fu, {}), fixed: true }] : []),
  ] };
}

/** The patient's handout: what was decided, in plain words; the medicines as the label says; when to seek help at once.  @param {Encounter} rec @param {Facts} f @returns {Draft} */
function handout(rec, f) {
  const cs = rec.consult, d = rec.decision, knee = !isGeneral(rec);
  const today = [
    cs?.complaint ? fill(T("今天我们讨论了：{0}。"), cs.complaint) : knee ? T("今天我们讨论了你的膝痛。") : fill(T("今天我们讨论了：{0}。"), specialtyName(cs?.specialty || "general")),
    d?.diagnosis ? fill(T("医生的判断：{0}"), d.diagnosis) : "",
    f.met.length ? T("医生已建议你今天就去急诊或专科：请不要延误。") : "",
  ].filter(Boolean);
  /** @type {string[]} */
  const todo = [];
  if (d?.items?.length) {
    for (const i of d.items) if (i.kind === "nondrug" || i.kind === "followup" || i.kind === "safety") todo.push(i.text);
  } else if (d) {
    const self = new Set(["exercise", "weight", "self_management", "information", "device", "falls", "physical_therapy", "mobility"]);
    for (const id of d.final) if ((ACTION[id]?.tags || []).some((t) => self.has(t))) todo.push(short(actionName(id)));
  }
  const other = d?.items?.length ? d.items.filter((i) => i.kind === "investigation" || i.kind === "referral").map((i) => i.text)
    : (d?.final || []).filter((id) => (ACTION[id]?.tags || []).some((t) => ["injection", "referral", "test", "examination", "diagnosis"].includes(t))).map((id) => short(actionName(id)));
  const drugActions = d && !d.items?.length ? d.final.filter((id) => (ACTION[id]?.tags || []).includes("drug")) : [];
  const meds = [...medicines(rec).map((m) => fill(T("{0}：按医生的嘱咐或药品说明书使用。"), m.product === "custom" ? m.name : medName(m))),
    ...drugActions.filter(() => !medicines(rec).length).map((id) => fill(T("{0}：按医生的嘱咐或药品说明书使用。"), short(actionName(id))))];
  if (meds.length) meds.push(T("不要自行加量或同时用多种止痛药；有疑问请问医生或药师。"));
  const net = knee ? KNEE_NET() : GENERAL_NET();
  return { kind: "handout", title: T("给患者的说明"), sections: [
    { h: T("今天的情况"), lines: today },
    ...(todo.length ? [{ h: T("你可以做的"), lines: todo }] : []),
    ...(other.length ? [{ h: T("其他安排"), lines: other }] : []),
    ...(meds.length ? [{ h: T("用药"), lines: meds, fixed: true }] : []),
    { h: T("出现以下情况请立即就医"), lines: [...net, T("症状明显加重，或出现新的、让你担心的症状")], fixed: true },
    { h: T("复诊"), lines: [d?.reviewOn ? fill(T("复诊日期：{0}"), d.reviewOn) : T("请按医生约定的时间复诊。"), d?.handoff ? T("请按医生安排的转诊或交接就诊。") : ""].filter(Boolean), fixed: true },
  ] };
}
/** The knee pathway's safety net, in the patient's words (its urgent rules: septic arthritis, fracture, DVT, malignancy; a neurological deficit). */
const KNEE_NET = () => [T("膝关节突然红、肿、发热，或伴有发烧"), T("受伤后膝关节不能负重"), T("一侧小腿肿胀、发热或疼痛"), T("夜间痛越来越重，或体重不明原因下降"),
  T("双腿无力、麻木，或大小便控制出现问题")];
/** The universal screen's, in the patient's words. */
const GENERAL_NET = () => [T("胸痛、胸闷或呼吸困难"), T("突然一侧肢体无力、口角歪斜或说话不清"), T("剧烈头痛、颈部僵硬，或发烧伴皮疹"), T("呕血或黑便"), T("意识模糊或晕倒"),
  T("有伤害自己的想法")];

/** The referral or handoff letter: why, the case in brief, what was done; the background and medicines as recorded.  @param {Encounter} rec @param {Facts} f @returns {Draft} */
function referral(rec, f) {
  const cs = rec.consult, d = rec.decision, knee = !isGeneral(rec);
  const reason = [
    ...rules(f.met),
    f.pending.length ? fill(T("尚未排除：{0}"), joined(f.pending.map((id) => T(ruleOf(id).zh)))) : "",
    ...f.soon.map((id) => T(ruleOf(id).zh)),
    f.why === "child" ? T(WHY.child) : "",
    d?.handoff ? fill(T("交接：{0}"), d.handoff) : "",
  ].filter(Boolean);
  const present = inSections(f, ["presentation", "course", "function", "exam", "redflag", "specialty", "tcm"], "present");
  const deniedFlags = Object.entries(f.states).filter(([id, v]) => v === "absent" && (FLAG_IDS.includes(id) || SECTION[id] === "redflag")).length;
  const summary = [
    fill(T("代号 {0} · {1}"), rec.patient, basics(rec)),
    knee ? (cs?.complaint ? fill(T("成人膝痛 · 主诉：{0}"), cs.complaint) : T("成人膝痛")) : fill(T("{0} · 主诉：{1}"), specialtyName(cs?.specialty || "general"), cs?.complaint || T("（未填写）")),
    present.length ? fill(T("阳性所见：{0}"), listOf(present)) : "",
    ...(cs ? cs.notes.filter((n) => n.state === "present").map((n) => fill(T("所述：{0}"), n.text)) : []),
    deniedFlags ? fill(T("已否认的危险信号：{0} 项"), num(deniedFlags)) : "",
    f.unscreened.length ? fill(T("危险信号尚未筛查：{0} 项"), num(f.unscreened.length)) : "",
    vitalsLine(rec),
    f.news2?.applicable && f.news2?.complete ? fill(T("NEWS2：{0} 分"), num(f.news2.score)) : "",
  ].filter(Boolean);
  const done = [
    !knee && rec.plan.note ? fill(T("初步判断：{0}"), rec.plan.note) : "",
    d ? fill(T("今日决定：{0}"), joined(decided(rec)) || T("（空）")) : frozen(rec) && knee ? fill(T("初始计划：{0}"), joined(rec.plan.actions.map((id) => short(actionName(id)))) || T("（空）")) : "",
  ].filter(Boolean);
  const background = inSections(f, ["background"], "present");
  return { kind: "referral", title: T("转诊与交接"), sections: [
    { h: T("转诊原因"), lines: reason.length ? reason : [T("请评估并给出处理意见。")] },
    { h: T("病情摘要"), lines: summary },
    ...(done.length ? [{ h: T("已做处理"), lines: done }] : []),
    { h: T("背景与用药"), lines: [background.length ? fill(T("合并症与背景：{0}"), listOf(background)) : T("合并症与背景：未记录"),
      ...(medicines(rec).length ? medicines(rec).map(medLine) : [T("用药：未记录")]), f.states[RECONCILED] === "present" ? T("已核对全部用药（含中成药、外用药、保健品与药膳）") : ""].filter(Boolean), fixed: true },
    { h: T("转诊医师"), lines: [fill(T("签署：{0} · {1}"), d?.role ? roleName(d.role) : T("（签署后填写）"), day(d?.at || rec.updated))], fixed: true },
  ] };
}

/** The follow-up note: the four lines of the last follow-up.  @param {Encounter} rec @param {{ flagName?: (id: string) => string }} o @returns {Draft} */
function followupNote(rec, o) {
  const fu = rec.followups.at(-1);
  if (!fu) return { kind: "followup", title: T("随访记录"), sections: [{ h: T("随访"), lines: [T("尚无随访记录。")], fixed: true }] };
  return { kind: "followup", title: fill(T("随访记录 · {0}"), fu.on || day(fu.at)), sections: [{ h: T("随访"), lines: followLines(rec, fu, o), fixed: true }] };
}
/** The four lines of a follow-up, as the page writes them.  @param {Encounter} rec @param {any} fu @param {{ flagName?: (id: string) => string }} o */
function followLines(rec, fu, o) {
  const lines = fu.summary?.length ? fu.summary : fourLines(rec, fu, { flagName: o.flagName || findingName, names: medName, goalName })
    .map((parts) => parts.map((p) => fill(T(p.zh), ...p.args.map((a) => (typeof a === "string" ? a : num(a, Number.isInteger(a) ? 0 : 1))))).join(T("；")));
  return [T("目标"), T("实际用药"), T("耐受与新风险"), T("下一步")].map((h, i) => (lines[i] ? `${h}：${lines[i]}` : "")).filter(Boolean);
}

/** A draft as text (Markdown): its title, each part's heading and lines.  @param {Draft} d */
export function toText(d) {
  return [`# ${d.title}`, ...d.sections.map(sectionText)].join("\n\n");
}
/** @param {Section} x */
const sectionText = (x) => [`## ${x.h}`, ...x.lines.map((l) => `- ${l}`)].join("\n");
/** Whether a model may rewrite any of a draft (the follow-up note is the four lines, and stays as they are).  @param {Draft} d */
export const rewritable = (d) => d.sections.some((x) => !x.fixed);

const KIND_EN = { note: "clinical visit note", handout: "handout for the patient", referral: "referral or handoff letter to another clinician", followup: "follow-up note" };

/** What the model is asked to rewrite: the draft's narrative parts, never its fixed ones.  @param {Draft} d */
export function docMessages(d) {
  const system = [
    `You rewrite a draft, written by a rule-based clinical decision support from a de-identified record, into a clear, well-written ${KIND_EN[d.kind]} in ${LANGUAGE?.english || "English"}.`,
    "Use only what the draft states. Add no finding, diagnosis, medicine, formula, test, instruction or reassurance it does not contain, and drop none of its warnings. Never write a dose, an amount, or how often or for how long anything is taken.",
    d.kind === "handout" ? "Write for the patient: short sentences, plain words, no jargon; warm and practical; address the patient as \"you\"." : "Write for clinicians: concise, structured and professional.",
    "Keep the draft's title and headings, in order. Answer with the document only, in Markdown, with no preface. Other parts are added after your text: do not write them.",
  ].join("\n");
  return { system, text: toText({ ...d, sections: d.sections.filter((x) => !x.fixed) }) };
}

/**
 * What is kept of a rewrite: the model's text, then the draft's fixed parts as drafted — or nothing, and why, when it
 * gives a dose or a regimen the draft does not, carries an identifier, or names an item the draft does not.
 * @param {string} answer @param {Draft} d @returns {{ text: string, problems: ("empty" | "dose" | "identifier" | "unlisted")[] }}
 */
export function parseDoc(answer, d) {
  let text = String(answer || "").trim();
  const fenced = /^```(?:markdown|md|text)?\s*\n?([\s\S]*?)```\s*$/i.exec(text);
  if (fenced) text = fenced[1].trim();
  text = text.slice(0, 6000);
  const given = toText(d);
  /** @type {("empty" | "dose" | "identifier" | "unlisted")[]} */
  const problems = [];
  if (!text) problems.push("empty");
  if (doses(text, { given }).length || regimen(text, { given }).length) problems.push("dose");
  if (identifiers(text).length) problems.push("identifier");
  if (unshownNames(text, {}, given).length) problems.push("unlisted");
  if (problems.length) return { text: "", problems };
  const head = text.startsWith("#") ? text : `# ${d.title}\n\n${text}`;
  return { text: [head, ...d.sections.filter((x) => x.fixed).map(sectionText)].join("\n\n"), problems };
}
