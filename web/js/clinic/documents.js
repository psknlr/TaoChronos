// @ts-check
// The agent's documents (docs/clinic.md, the agent; ADR 0053): the visit note, the patient's handout, the referral or
// handoff letter and the follow-up note, drafted from the record alone — every line a fact recorded, a judgment the
// clinician wrote, a decision signed or a rule's own words, in the page's language — for the clinician to edit and
// keep (record.js keepDocument).  A medicine is told to the patient only once a decision signed with routine care open
// approved it, never one it paused.  With an approved model (docMessages), the handout's plain-words parts may be
// rewritten, and a visit note gains a summary; everything else — the safety lines, the screen, the medicines, the safety
// net, the next review, the decision, the facts — stays as drafted, in its place; the pseudonym and the date are never
// sent.  A model's text is refused whole when it gives a dose or a regimen (an amount the clinician once wrote excuses
// none), carries an identifier, names a finding, medicine, medicinal, treatment, pattern or diagnosis the draft does
// not, or reassures where the draft does not.  Nothing here decides, and nothing is sent from here (../clinic-model.js).

import { T, LANGUAGE } from "../i18n.js";
import { ACTION, DERIVED, FINDINGS, PATTERNS } from "./knowledge.js";
import { FLAG_IDS, RED_FLAGS } from "./universal.js";
import { WHY } from "./gate.js";
import { frozen } from "./record.js";
import { actionName, day, fill, findingName, goalName, joined, medName, message, num, ruleOf, specialtyName } from "./labels.js";
import { fourLines } from "./followup.js";
import { doses, regimen } from "./agent.js";
import { intentOf, unshownNames } from "./copilot.js";
import { identifiers } from "./privacy.js";
import { isGeneral } from "./specialties.js";
import { roleName } from "./exports.js";
import { pausedArg } from "./general.js";
import { capture } from "./capture.js";

/** @typedef {import("./record.js").Encounter} Encounter */
/** @typedef {import("./record.js").DocKind} DocKind */
/**
 * @typedef {{ h: string, lines: string[], edit?: boolean, lead?: boolean, private?: boolean }} Section
 *   `edit`: a part a model may rewrite (the handout's plain words); every other part is kept as drafted, in its place;
 *   `lead`: placed before a model's text; `private`: never sent to a model (the pseudonym, the date)
 */
/**
 * @typedef {{ kind: DocKind, title: string, sections: Section[], summary: boolean, quotes: string[], states: Record<string, string> }} Draft
 *   `summary`: a model may add a summary of it (the visit note); `quotes`: the clinician's and the patient's own words it
 *   holds (an amount in them is theirs, never one a model may give); `states`: the findings as recorded when it was drafted
 *   (what a model's text states of a finding must agree with them)
 */
/**
 * What a document reads of the decision support, the same for both pathways: the findings' states, the urgent rules met
 * and those not yet ruled out, the referrals a source asks for, the red flags still unasked, NEWS2, why routine care is
 * closed, and whether it is open.
 * @typedef {{ states: Record<string, string>, met: string[], pending: string[], soon: string[], unscreened: string[], news2: any, why: string, routine: boolean }} Facts
 */

/** What a document reads of the knee pathway's support (engine.js).  @param {any} s @returns {Facts} */
export const kneeFacts = (s) => ({ states: s.states, met: s.urgent.met.map((/** @type {any} */ u) => u.id), pending: s.urgent.pending.map((/** @type {any} */ p) => p.id),
  soon: s.gate.tri.soon.map((/** @type {any} */ x) => x.id), unscreened: s.gate.tri.unscreened, news2: s.gate.tri.news2, why: s.gate.why || "",
  routine: Boolean(s.gate.routine && !s.urgent.met.length) });
/** …and of a consultation's (general.js).  @param {any} g @returns {Facts} */
export const consultFacts = (g) => ({ states: g.st, met: g.tri.met.map((/** @type {any} */ m) => m.id), pending: g.tri.pending.map((/** @type {any} */ p) => p.id),
  soon: g.tri.soon.map((/** @type {any} */ x) => x.id), unscreened: g.tri.unscreened, news2: g.tri.news2, why: g.gate?.why || "",
  routine: Boolean(g.gate?.routine && !g.tri.met.length) });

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
/** The medicines current or proposed.  @param {Encounter} rec */
const medicines = (rec) => rec.meds.filter((m) => m.status !== "stopped");
/** What the decision paused (a closed gate kept it out): its medicines' and items' ids.  @param {Encounter} rec */
const pausedOf = (rec) => new Set(rec.decision?.paused || []);
/** A medicine by name and status: taken now, proposed, or proposed and paused by the decision.  @param {Encounter} rec @param {any} m */
const medLine = (rec, m) => fill(T("{0}（{1}）"), m.product === "custom" ? m.name : medName(m),
  pausedOf(rec).has(`m:${m.id}`) ? T("暂缓") : m.status === "current" ? T("正在用") : T("拟用"));
/**
 * The medicines the patient is told to use as directed: only once a decision is signed and routine care is open, and
 * none the decision paused — never a proposal no one approved.  @param {Encounter} rec @param {Facts} f
 */
const toldMedicines = (rec, f) => (rec.decision && f.routine ? medicines(rec).filter((m) => !pausedOf(rec).has(`m:${m.id}`)) : []);
/** The vital signs a consultation recorded, as one line.  @param {Encounter} rec */
function vitalsLine(rec) {
  const v = rec.consult?.vitals;
  if (!v) return "";
  const parts = [v.rr !== null ? `RR ${num(v.rr)}` : "", v.spo2 !== null ? `SpO₂ ${num(v.spo2)}%` : "", v.sbp !== null ? `SBP ${num(v.sbp)}` : "",
    v.hr !== null ? `HR ${num(v.hr)}` : "", v.temp !== null ? `T ${num(v.temp, 1)}℃` : "", v.acvpu ? `ACVPU ${v.acvpu}` : "", v.o2 ? T("吸氧") : ""].filter(Boolean);
  return parts.length ? fill(T("生命体征：{0}"), parts.join(" · ")) : "";
}
/** What the decision says it is: a consultation's items, the knee pathway's final plan; never what it paused.  @param {Encounter} rec */
function decided(rec) {
  const d = rec.decision;
  if (!d) return [];
  if (d.items?.length) return d.items.filter((i) => !pausedOf(rec).has(`i:${i.id}`)).map((i) => fill(T("{0}：{1}"), ITEM()[i.kind] || i.kind, i.text));
  return d.final.filter((id) => !pausedOf(rec).has(`a:${id}`)).map((id) => short(actionName(id)));
}
/** What the decision paused, as a line (once the risk is ruled out, assessed again).  @param {Encounter} rec */
const pausedLine = (rec) => (rec.decision?.paused?.length ? `${T("暂停的项目（风险排除后重新评估）：")}${joined(rec.decision.paused.map((y) => message("{0}", [pausedArg(rec, y)])))}` : "");
const ITEM = () => /** @type {Record<string, string>} */ ({ investigation: T("检查"), nondrug: T("非药物处理"), medicine: T("药物"), formula: T("方剂"), referral: T("转诊"),
  followup: T("随访"), safety: T("安全提示") });
/** The urgent rules, each with what it asks to be done.  @param {string[]} ids */
const rules = (ids) => ids.map((id) => { const r = ruleOf(id); return r.act ? `${T(r.zh)} — ${T(r.act)}` : T(r.zh); });
/** The history as the clinician wrote it in the conversation: their case words, not a request (record.js: kind "said").  @param {Encounter} rec */
const told = (rec) => (rec.consult && isGeneral(rec) ? rec.consult.turns : rec.chat || [])
  .filter((t) => t.role === "clinician" && t.kind === "said" && intentOf(t.text) === "words").slice(-5).map((t) => t.text.replace(/\s+/g, " ").slice(0, 300));

/**
 * A document drafted from the record.  @param {DocKind} kind @param {Encounter} rec @param {Facts} f
 * @param {{ flagName?: (id: string) => string }} [o]
 * @returns {Draft}
 */
export function draft(kind, rec, f, o = {}) {
  const d = kind === "handout" ? handout(rec, f) : kind === "referral" ? referral(rec, f) : kind === "followup" ? followupNote(rec, o) : note(rec, f);
  return { ...d, states: { ...f.states } };
}

/**
 * The visit note: the encounter, what was said and found, the screen, the clinician's judgment; the plan as decided.
 * Every part kept as drafted; a model may add a summary (docMessages).  @param {Encounter} rec @param {Facts} f
 * @returns {Omit<Draft, "states">}
 */
function note(rec, f) {
  const cs = rec.consult, knee = !isGeneral(rec);
  const said = [...inSections(f, ["presentation", "course", "function", "response"], "present")];
  const denied = [...inSections(f, ["presentation", "course", "function", "response"], "absent")];
  const history = told(rec);
  const narrative = rec.narrative?.length ? rec.narrative[rec.narrative.length - 1].text.slice(0, 300) : "";
  const subjective = [
    ...history.map((t) => fill(T("病史（医生记录）：{0}"), t)),
    said.length ? fill(T("所述：{0}"), listOf(said)) : "",
    denied.length ? fill(T("否认：{0}"), listOf(denied)) : "",
    ...(cs ? cs.notes.map((n) => (n.state === "present" ? fill(T("所述：{0}"), n.text) : fill(T("否认：{0}"), n.text))) : []),
    narrative ? fill(T("患者原话：「{0}」"), narrative) : "",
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
    pausedLine(rec),
    ...medicines(rec).map((m) => medLine(rec, m)),
    f.states[RECONCILED] === "present" ? T("已核对全部用药（含中成药、外用药、保健品与药膳）") : "",
    d.handoff ? fill(T("交接：{0}"), d.handoff) : "",
    d.reviewOn ? fill(T("复诊：{0}"), d.reviewOn) : "",
    fill(T("签署：{0} · {1}"), d.role ? roleName(d.role) : "—", day(d.at)),
  ].filter(Boolean) : [T("今日决定尚未签署。"), ...medicines(rec).map((m) => medLine(rec, m))];
  if (medicines(rec).length) plan.push(T("剂量与用法由医师按说明书与药典确定。"));
  const fu = rec.followups.at(-1);
  return { kind: "note", title: fill(T("门诊记录 · 第{0}次就诊"), rec.visit), summary: true, quotes: [...history, ...(narrative ? [narrative] : [])], sections: [
    { h: T("就诊"), lines: [fill(T("代号 {0} · {1}"), rec.patient, day(rec.updated))], lead: true, private: true },
    { h: T("患者"), lines: [knee ? T("路径：成人膝痛") : fill(T("专科：{0}"), specialtyName(cs?.specialty || "general")),
      cs?.complaint ? fill(T("主诉：{0}"), cs.complaint) : "", fill(T("患者：{0}"), basics(rec))].filter(Boolean), lead: true },
    { h: T("主诉与病史"), lines: subjective.length ? subjective : [T("（未记录）")] },
    { h: T("查体与检查"), lines: objective.length ? objective : [T("（未记录）")] },
    { h: T("危险信号筛查"), lines: screen },
    { h: T("评估"), lines: assessment.length ? assessment : [T("（未记录）")] },
    { h: T("计划"), lines: plan },
    ...(fu ? [{ h: T("随访"), lines: followLines(rec, fu, {}) }] : []),
  ] };
}

/**
 * The patient's handout: what was decided, in plain words; the medicines a signed decision approved, as the label says;
 * when to seek help at once.  An emergency leads it, as drafted.  @param {Encounter} rec @param {Facts} f @returns {Omit<Draft, "states">}
 */
function handout(rec, f) {
  const cs = rec.consult, d = rec.decision, knee = !isGeneral(rec);
  const today = [
    cs?.complaint ? fill(T("今天我们讨论了：{0}。"), cs.complaint) : knee ? T("今天我们讨论了你的膝痛。") : fill(T("今天我们讨论了：{0}。"), specialtyName(cs?.specialty || "general")),
    d?.diagnosis ? fill(T("医生的判断：{0}"), d.diagnosis) : "",
  ].filter(Boolean);
  // what the patient does: only what a decision signed with routine care open holds, never what it paused
  const open = Boolean(d && f.routine);
  /** @type {string[]} */
  const todo = [];
  if (open && d?.items?.length) {
    for (const i of d.items) if ((i.kind === "nondrug" || i.kind === "followup" || i.kind === "safety") && !pausedOf(rec).has(`i:${i.id}`)) todo.push(i.text);
  } else if (open && d) {
    const self = new Set(["exercise", "weight", "self_management", "information", "device", "falls", "physical_therapy", "mobility"]);
    for (const id of d.final) if (!pausedOf(rec).has(`a:${id}`) && (ACTION[id]?.tags || []).some((t) => self.has(t))) todo.push(short(actionName(id)));
  }
  const other = !open ? [] : d?.items?.length ? d.items.filter((i) => (i.kind === "investigation" || i.kind === "referral") && !pausedOf(rec).has(`i:${i.id}`)).map((i) => i.text)
    : (d?.final || []).filter((id) => !pausedOf(rec).has(`a:${id}`) && (ACTION[id]?.tags || []).some((t) => ["injection", "referral", "test", "examination", "diagnosis"].includes(t))).map((id) => short(actionName(id)));
  const given = toldMedicines(rec, f);
  const drugActions = open && d && !d.items?.length ? d.final.filter((id) => !pausedOf(rec).has(`a:${id}`) && (ACTION[id]?.tags || []).includes("drug")) : [];
  const meds = [...given.map((m) => fill(T("{0}：按医生的嘱咐或药品说明书使用。"), m.product === "custom" ? m.name : medName(m))),
    ...drugActions.filter(() => !given.length).map((id) => fill(T("{0}：按医生的嘱咐或药品说明书使用。"), short(actionName(id))))];
  if (meds.length) meds.push(T("不要自行加量或同时用多种止痛药；有疑问请问医生或药师。"));
  const net = knee ? KNEE_NET() : GENERAL_NET();
  return { kind: "handout", title: T("给患者的说明"), summary: false, quotes: [], sections: [
    ...(f.met.length ? [{ h: T("请注意"), lines: [T("医生已建议你今天就去急诊或专科：请不要延误。")], lead: true }] : []),
    { h: T("今天的情况"), lines: today, edit: true },
    ...(todo.length ? [{ h: T("你可以做的"), lines: todo, edit: true }] : []),
    ...(other.length ? [{ h: T("其他安排"), lines: other, edit: true }] : []),
    ...(meds.length ? [{ h: T("用药"), lines: meds }] : []),
    { h: T("出现以下情况请立即就医"), lines: [...net, T("症状明显加重，或出现新的、让你担心的症状")] },
    { h: T("复诊"), lines: [d?.reviewOn ? fill(T("复诊日期：{0}"), d.reviewOn) : T("请按医生约定的时间复诊。"), d?.handoff ? T("请按医生的安排，到指定的科室或医院就诊。") : ""].filter(Boolean) },
  ] };
}
/** The knee pathway's safety net, in the patient's words (its urgent rules: septic arthritis, fracture, DVT, malignancy; a neurological deficit). */
const KNEE_NET = () => [T("膝关节突然红、肿、发热，或伴有发烧"), T("受伤后膝关节不能负重"), T("一侧小腿肿胀、发热或疼痛"), T("夜间痛越来越重，或体重不明原因下降"),
  T("双腿无力、麻木，或大小便控制出现问题")];
/** The universal screen's, in the patient's words. */
const GENERAL_NET = () => [T("胸痛、胸闷或呼吸困难"), T("突然一侧肢体无力、口角歪斜或说话不清"), T("剧烈头痛、颈部僵硬，或发烧伴皮疹"), T("呕血或黑便"), T("意识模糊或晕倒"),
  T("有伤害自己的想法")];

/**
 * The referral or handoff letter: why, the case in brief, what was done, the background and medicines as recorded —
 * every part as drafted (a letter to another clinician is never rewritten).  @param {Encounter} rec @param {Facts} f @returns {Omit<Draft, "states">}
 */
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
    pausedLine(rec),
  ].filter(Boolean);
  const background = inSections(f, ["background"], "present");
  return { kind: "referral", title: T("转诊与交接"), summary: false, quotes: [], sections: [
    { h: T("转诊原因"), lines: reason.length ? reason : [T("请评估并给出处理意见。")] },
    { h: T("病情摘要"), lines: summary, private: true },
    ...(done.length ? [{ h: T("已做处理"), lines: done }] : []),
    { h: T("背景与用药"), lines: [background.length ? fill(T("合并症与背景：{0}"), listOf(background)) : T("合并症与背景：未记录"),
      ...(medicines(rec).length ? medicines(rec).map((m) => medLine(rec, m)) : [T("用药：未记录")]), f.states[RECONCILED] === "present" ? T("已核对全部用药（含中成药、外用药、保健品与药膳）") : ""].filter(Boolean) },
    { h: T("转诊医师"), lines: [fill(T("签署：{0} · {1}"), d?.role ? roleName(d.role) : T("（签署后填写）"), day(d?.at || rec.updated))], private: true },
  ] };
}

/** The follow-up note: the four lines of the last follow-up, as written.  @param {Encounter} rec @param {{ flagName?: (id: string) => string }} o @returns {Omit<Draft, "states">} */
function followupNote(rec, o) {
  const fu = rec.followups.at(-1);
  if (!fu) return { kind: "followup", title: T("随访记录"), summary: false, quotes: [], sections: [{ h: T("随访"), lines: [T("尚无随访记录。")] }] };
  return { kind: "followup", title: fill(T("随访记录 · {0}"), fu.on || day(fu.at)), summary: false, quotes: [], sections: [{ h: T("随访"), lines: followLines(rec, fu, o) }] };
}
/** The four lines of a follow-up, as the page writes them.  @param {Encounter} rec @param {any} fu @param {{ flagName?: (id: string) => string }} o */
function followLines(rec, fu, o) {
  const lines = fu.summary?.length ? fu.summary : fourLines(rec, fu, { flagName: o.flagName || findingName, names: medName, goalName })
    .map((parts) => parts.map((p) => fill(T(p.zh), ...p.args.map((a) => (typeof a === "string" ? a : num(a, Number.isInteger(a) ? 0 : 1))))).join(T("；")));
  return [T("目标"), T("实际用药"), T("耐受与新风险"), T("下一步")].map((h, i) => (lines[i] ? fill(T("{0}：{1}"), h, lines[i]) : "")).filter(Boolean);
}

/** A draft as text (Markdown): its title, each part's heading and lines.  @param {Draft} d */
export function toText(d) {
  return [`# ${d.title}`, ...d.sections.map(sectionText)].join("\n\n");
}
/** @param {Section} x */
const sectionText = (x) => [`## ${x.h}`, ...x.lines.map((l) => `- ${l}`)].join("\n");
/** Whether a model may work on a draft: a note gains a summary, a handout its plain words rewritten; a letter and the follow-up's four lines stay as written.  @param {Draft} d */
export const rewritable = (d) => d.summary || d.sections.some((x) => x.edit);

const KIND_EN = { note: "clinical visit note", handout: "handout for the patient", referral: "referral or handoff letter to another clinician", followup: "follow-up note" };
/** What a model may be given of a draft: never its private parts (the pseudonym, the date).  @param {Draft} d */
const sendable = (d) => d.sections.filter((x) => !x.private);

/**
 * What the model is asked: for a visit note, a short summary of what it states (the note itself stays as drafted); for
 * the handout, its plain-words parts rewritten (the rest stays as drafted).  Never a private part.  @param {Draft} d
 */
export function docMessages(d) {
  const lang = LANGUAGE?.english || "English";
  const common = "Use only what the text states. Add no finding, diagnosis, medicine, formula, test, instruction or reassurance it does not contain; drop none of its warnings, and never say that something is ruled out, negative or not serious unless it says so. Never write a dose, an amount, or how often or for how long anything is taken.";
  if (d.summary) {
    const system = [`You write a short summary, one paragraph of two to four sentences in ${lang}, of a clinical visit note that a rule-based clinical decision support drafted from a de-identified record.`,
      common, "Write for clinicians: concise and professional. Answer with the paragraph only, without a heading or a preface."].join("\n");
    return { system, text: toText({ ...d, sections: sendable(d) }) };
  }
  const system = [`You rewrite parts of a ${KIND_EN[d.kind]}, which a rule-based clinical decision support drafted from a de-identified record, in ${lang}.`, common,
    d.kind === "handout" ? "Write for the patient: short sentences, plain words, no jargon; warm and practical; address the patient as \"you\"." : "Write for clinicians: concise, structured and professional.",
    "Keep its headings, in order. Answer with these parts only, in Markdown (## for each heading), with no title and no preface; the rest of the document is added unchanged."].join("\n");
  return { system, text: [`# ${d.title}`, ...d.sections.filter((x) => x.edit && !x.private).map(sectionText)].join("\n\n") };
}

/** Words that reassure or rule out, which a model may not add where the draft has none. */
const REASSURE = /已排除|均已排除|排除了|均为阴性|均阴性|无危险信号|没有危险信号|无明显异常|问题不大|不要紧|不严重|无需就医|不用就医|不必就医|放心|ruled\s*out|all\s+negative|nothing\s+serious|not\s+serious|no\s+need\s+to|no\s+red\s+flags|reassur/i;
/** The findings' names a text holds, in the page's language and in Chinese (whatever the spacing).  @param {string} text */
function findingsIn(text) {
  const squash = (/** @type {string} */ x) => String(x).normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  const t = squash(text);
  const out = new Set();
  for (const f of [...FINDINGS.map((x) => [x.id, x.zh]), ...RED_FLAGS.filter((x) => x.zh).map((x) => [x.id, x.zh])]) {
    for (const n of [f[1], String(T(f[1]))].map((x) => squash(short(x))).filter((x) => x.length >= 2)) if (t.includes(n)) out.add(f[0]);
  }
  return out;
}

/**
 * What is kept of a model's work: the draft with the summary added (a note) or its plain-words parts replaced (the
 * handout), every other part as drafted and in its place — or nothing, and why, when the model's text gives a dose or a
 * regimen (an amount the clinician or the patient once said excuses none), carries an identifier, names an item or a
 * finding the draft does not, or reassures where the draft does not.
 * @param {string} answer @param {Draft} d @returns {{ text: string, problems: ("empty" | "dose" | "identifier" | "unlisted" | "reassure")[] }}
 */
export function parseDoc(answer, d) {
  let text = String(answer || "").trim();
  const fenced = /^```(?:markdown|md|text)?\s*\n?([\s\S]*?)```\s*$/i.exec(text);
  if (fenced) text = fenced[1].trim();
  text = text.replace(/^#\s[^\n]*\n*/, "").trim().slice(0, 6000); // the title is the draft's own
  const given = toText(d);
  // what the draft itself states, less the clinician's and the patient's own words (an amount in them is theirs)
  const own = d.quotes.reduce((x, q) => x.split(q).join(""), given);
  /** @type {("empty" | "dose" | "identifier" | "unlisted" | "reassure")[]} */
  const problems = [];
  if (!text) problems.push("empty");
  if (doses(text, { own }).length || regimen(text, { own }).length) problems.push("dose");
  if (identifiers(text).length) problems.push("identifier");
  const known = findingsIn(given);
  // what the text states of a finding, read as the page reads the patient's words, must be what the record holds: a
  // finding said present that is not recorded present is one the draft does not hold; one said absent that is not
  // recorded absent is a ruling-out it does not make (没有发热 of a patient with fever)
  // each clause read on its own (no subject carried from the one before: a check reads more, never less)
  const reads = text.split(/[，,。；;！!？?\n]/).filter((x) => x.trim()).flatMap((x) => capture(x).reads);
  if (unshownNames(text, {}, given).length || [...findingsIn(text)].some((id) => !known.has(id))
    || reads.some((r) => r.state === "present" && d.states[r.id] !== "present")) problems.push("unlisted");
  if ((REASSURE.test(text) && !REASSURE.test(given)) || reads.some((r) => r.state === "absent" && d.states[r.id] !== "absent")) problems.push("reassure");
  if (problems.length) return { text: "", problems };
  const lead = d.sections.filter((x) => x.lead).map(sectionText);
  const rest = d.sections.filter((x) => !x.lead && !x.edit).map(sectionText);
  const body = d.summary ? `## ${T("小结")}\n${text}` : text;
  return { text: [`# ${d.title}`, ...lead, body, ...rest].join("\n\n"), problems };
}
