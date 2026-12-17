// @ts-check
// An encounter as a clinician takes it away (docs/clinic.md): the record itself (JSON, with the knowledge version it was
// decided under; read back by the workspace in another browser, nothing synced) and a summary for the clinician's own
// notes (Markdown, in the page's language): the facts with their two clocks, the medicines and their review, the initial
// plan as frozen, what was shown, the decision with its reasons and signer, and what happened next.  Made in the page;
// an encounter that carries an identifier is refused here as in the store.

import { T } from "../i18n.js";
import { ACTION, DONOT, FINDINGS, NOT_CHECKED, PATTERNS, REVIEW_BY, SECTIONS, URGENT, VERSION } from "./knowledge.js";
import { assertDeidentified } from "./privacy.js";
import { changedSince, conflicts, derived, statesOf, validate } from "./record.js";
import { actionName, coverageText, fill, findingName, goalName, medName, message, refsText, ruleOf, specialtyName, when } from "./labels.js";
import { FLAG_IDS, UNIVERSAL, UNIVERSAL_REVIEW_BY, UNIVERSAL_VERSION, VITALS } from "./universal.js";
import { NEWS2_RULES } from "./triage.js";
import { specialtyRule } from "./specialty.js";
import { SCORES, scoreOf, whoOf } from "./scores.js";
import { WHY } from "./gate.js";
import { pausedArg } from "./general.js";
import { READING } from "./approaches.js";

/** @typedef {import("./record.js").Encounter} Encounter */

export const FORMAT = "taoclin.encounter";

/** The record, as JSON.  @param {Encounter} rec @param {number} now */
export function encounterJSON(rec, now) {
  assertDeidentified(rec);
  return JSON.stringify({ format: FORMAT, schema: rec.schema, knowledge: VERSION, exported: new Date(now).toISOString(), encounter: rec }, null, 2);
}

/**
 * An exported record read back: the encounter, under a new id (the audit says from which), or what is wrong with it.
 * @param {string} text @param {string} id @param {number} now @returns {{ rec: Encounter | null, problems: string[] }}
 */
export function readEncounter(text, id, now) {
  let data;
  try { data = JSON.parse(text); } catch { return { rec: null, problems: ["json"] }; }
  if (!data || data.format !== FORMAT) return { rec: null, problems: ["format"] };
  const rec = data.encounter;
  const problems = validate(rec);
  if (problems.length) return { rec: null, problems };
  try { assertDeidentified(rec); } catch { return { rec: null, problems: ["identifiers"] }; }
  const was = rec.id;
  const version = typeof data.knowledge === "string" && /^[A-Za-z0-9._/-]{1,60}$/.test(data.knowledge) ? data.knowledge : "?"; // the file's word, checked
  rec.id = id;
  rec.updated = now;
  rec.audit.push({ at: now, what: "imported", detail: `${was} (${version})` });
  return { rec, problems: [] };
}

export const BACKUP = "taoclin-backup";

/**
 * Every encounter of this browser in one file, to keep elsewhere and restore from: each checked for identifiers as a
 * single export is, and none left out silently (one that fails is named instead).
 * @param {Encounter[]} list @param {number} now @returns {{ text: string, left: string[] }}
 */
export function backupJSON(list, now) {
  /** @type {Encounter[]} */
  const encounters = [];
  /** @type {string[]} */
  const left = [];
  for (const rec of list) {
    try { assertDeidentified(rec); encounters.push(rec); } catch { left.push(rec.id); }
  }
  return { text: JSON.stringify({ format: BACKUP, schema: 1, exported: new Date(now).toISOString(), count: encounters.length, encounters }, null, 1), left };
}

/**
 * A backup read back: each encounter validated whole and checked for identifiers; one whose id this browser already holds
 * is left as it is here (counted, not overwritten); the others restored under their own ids, the audit saying so.
 * @param {string} text @param {Set<string>} held the ids this browser holds @param {number} now
 * @returns {{ restored: Encounter[], kept: number, refused: number, problem: string }}
 */
export function readBackup(text, held, now) {
  let data;
  try { data = JSON.parse(text); } catch { return { restored: [], kept: 0, refused: 0, problem: "json" }; }
  if (!data || data.format !== BACKUP || !Array.isArray(data.encounters)) return { restored: [], kept: 0, refused: 0, problem: "format" };
  /** @type {Encounter[]} */
  const restored = [];
  let kept = 0, refused = 0;
  // the file's own date, only if it is one: nothing else of the file's text goes into the audit
  const date = typeof data.exported === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(data.exported) ? data.exported : "";
  for (const rec of data.encounters.slice(0, 5000)) {
    if (validate(rec).length) { refused++; continue; }
    try { assertDeidentified(rec); } catch { refused++; continue; }
    if (held.has(rec.id)) { kept++; continue; }
    // one id twice in the file: its newest copy
    const twin = restored.findIndex((r) => r.id === rec.id);
    if (twin >= 0) { kept++; if (rec.updated <= restored[twin].updated) continue; restored.splice(twin, 1); }
    if (rec.audit.length < 20000) rec.audit.push({ at: now, what: "restored", detail: date ? `backup ${date}` : "backup" });
    restored.push(rec);
  }
  return { restored, kept, refused, problem: "" };
}

/** A file name: the pseudonym, the visit and the day.  @param {Encounter} rec @param {string} ext */
export const fileName = (rec, ext) => `taoclin-${rec.patient}-v${rec.visit}-${new Date(rec.updated).toISOString().slice(0, 10)}.${ext}`;

const STATE = () => ({ present: T("有"), absent: T("无"), conflicting: T("记录矛盾"), unknown: T("未知") });

/**
 * The summary for the clinician's notes, in the page's language.
 * @param {Encounter} rec @param {any} s the support (engine.js) shown with it, or null @param {number} now
 */
export function encounterMarkdown(rec, s, now) {
  assertDeidentified(rec);
  const st = statesOf(rec), names = STATE();
  const out = [`# TaoClin · ${T("临床决策支持")} — ${rec.patient} · ${fill(T("第{0}次就诊"), rec.visit)}`, ""];
  out.push(`> ${T("临床决策支持，不是处方：由医师本人判断、开具并负责。")} ${rec.synthetic ? T("本病例为合成示例。") : T("本病例已去标识。")}`);
  out.push(`> ${fill(T("知识版本 {0}，复核期至 {1}；导出于 {2}。"), rec.knowledge || VERSION, REVIEW_BY, when(now))}`, "");

  out.push(`## ${T("事实")}`, "");
  const d = derived(rec);
  out.push(`- ${T("年龄")}: ${rec.age ?? "?"} · ${T("性别")}: ${rec.sex === "female" ? T("女") : rec.sex === "male" ? T("男") : "?"} · BMI: ${rec.bmi ?? "?"}${d.overweight === "present" ? ` (${findingName("overweight")})` : ""}`);
  if (rec.goals.length) out.push(`- ${T("患者的目标")}: ${rec.goals.map(goalName).join("; ")}${rec.goalNote ? ` — ${rec.goalNote}` : ""}`);
  for (const [sec, zh] of SECTIONS) {
    const rows = FINDINGS.filter((f) => f.section === sec && rec.findings[f.id]);
    if (!rows.length) continue;
    out.push("", `### ${T(zh)}`);
    for (const f of rows) {
      const x = rec.findings[f.id];
      const extra = [x.at && fill(T("发生：{0}"), x.at), fill(T("获知：{0}"), when(x.known)), x.note].filter(Boolean).join("; ");
      out.push(`- ${findingName(f.id)}: **${names[x.state]}** (${extra})`);
    }
  }
  if (rec.meds.length) {
    out.push("", `### ${T("用药（含自行用药、中成药、保健品与药膳）")}`);
    for (const m of rec.meds) out.push(medLine(m));
  }

  out.push("", `## ${T("初始计划")}`, "");
  if (rec.plan.frozen) out.push(fill(T("冻结于 {0}，此前未显示任何建议。"), when(rec.plan.frozen)));
  else out.push(T("尚未冻结。"));
  out.push("", ...(rec.plan.actions.length ? rec.plan.actions.map((a) => `- ${actionName(a)}`) : [`- ${T("（空）")}`]));
  if (rec.plan.note) out.push("", rec.plan.note);

  if (s) {
    out.push("", `## ${T("决策支持（冻结后显示）")}`, "");
    for (const u of s.urgent.met) {
      const x = ruleOf(u.id);
      if (x) out.push(`- **${T("急症")}**: ${T(x.zh)} — ${T(x.act)} (${refsText(x.src)})`);
    }
    const TIER = { required: T("必需"), optional: T("可选"), pending: T("暂缓"), prohibited: T("禁用"), suppressed: T("已暂停") };
    for (const tier of ["required", "optional", "pending", "prohibited", "suppressed"]) {
      const cs = s.candidates.filter((/** @type {any} */ c) => c.tier === tier);
      if (!cs.length) continue;
      out.push(`- **${/** @type {Record<string, string>} */ (TIER)[tier]}**: ${cs.map((/** @type {any} */ c) => `${actionName(c.id)}${c.inPlan ? " ✓" : ""}${c.reasons.length ? ` (${c.reasons.map((/** @type {any} */ r) => message(r.zh, r.args)).join("; ")})` : ""}`).join("; ")}`);
    }
    const p = s.prompt.pick;
    out.push(`- **${T("可能遗漏")}**: ${p ? `${actionName(p.id)} — B ${p.B}, G ${p.G}, D ${p.D}, R ${p.R}, T ${p.T}` : T("没有")}`);
    if (s.meds.problems.length) out.push(`- **${T("用药核查")}**: ${s.meds.problems.map((/** @type {any} */ x) => message(x.zh, x.args)).join("; ")}`);
    out.push(`- ${T(NOT_CHECKED)}`);
  }

  if (rec.decision) {
    const dcs = rec.decision;
    out.push("", `## ${T("决策")}`, "", fill(T("{0} 于 {1} 签署；复核日期 {2}。"), roleName(dcs.role) || "?", when(dcs.at), dcs.reviewOn || "—"), "");
    out.push(...dcs.final.map((a) => `- ${actionName(a)}`));
    if (dcs.added.length) out.push("", `${T("较初始计划增加")}: ${dcs.added.map(actionName).join("; ")}`);
    if (dcs.removed.length) out.push(`${T("较初始计划删除")}: ${dcs.removed.map(actionName).join("; ")}`);
    const verdicts = Object.entries(dcs.verdicts);
    if (verdicts.length) {
      out.push("", `### ${T("对所示建议的判断")}`);
      for (const [item, v] of verdicts) out.push(`- ${itemName(item)}: ${v.verdict === "accept" ? T("采纳") : T("不采纳")}${v.reason ? ` — ${reasonName(v.reason)}` : ""}`);
    }
    if (dcs.handoff) out.push("", `${T("交接")}: ${dcs.handoff}`);
    if (dcs.note) out.push("", dcs.note);
    out.push(...afterSigning(rec, s ? !s.gate.routine && dcs.final.length > 0 : false, s?.gate.why || ""));
  }
  out.push(...readingsPart(rec));
  if (rec.followups.length) {
    out.push("", `## ${T("随访")}`, "");
    const OUT = { better: T("好转"), same: T("无变化"), worse: T("加重"), adverse: T("不良反应") };
    for (const f of rec.followups) {
      out.push(`- ${f.on || when(f.at)}: ${OUT[f.outcome]}${f.walk !== null ? ` · ${fill(T("步行 {0} 米"), f.walk)}` : ""}${f.pain !== null ? ` · ${fill(T("疼痛 {0}/10"), f.pain)}` : ""}${f.done.length ? ` · ${T("已完成")}: ${f.done.map(actionName).join(", ")}` : ""}${f.note ? ` · ${f.note}` : ""}`);
      for (const line of f.summary || []) out.push(`  - ${line}`);
    }
  }
  out.push(...documentsPart(rec));
  out.push("", `---`, `${T("变更记录")}: ${rec.audit.length} · ${Object.keys(st).length} ${T("项事实")}`);
  return out.join("\n") + "\n";
}

/**
 * The summary of a consultation in any specialty (no rule pack), in the page's language: the complaint, the red flags and
 * NEWS2, the facts in the clinician's words, the medicines and their review, the clinician's impression as frozen, what
 * the assistant assessed and drafted, the decision and the follow-up.
 * @param {Encounter} rec @param {ReturnType<typeof import("./general.js").generalSupport>} g @param {number} now
 */
export function consultMarkdown(rec, g, now) {
  assertDeidentified(rec);
  const cs = rec.consult;
  if (!cs) throw new Error("not a consultation");
  const STATE = { present: T("有"), absent: T("无") };
  const rule = (/** @type {string} */ id) => /** @type {any} */ (UNIVERSAL.find((u) => u.id === id) || /** @type {any} */ (NEWS2_RULES)[id] || specialtyRule(id));
  const out = [`# TaoClin · ${T("临床决策支持")} — ${rec.patient} · ${fill(T("第{0}次就诊"), rec.visit)}`, ""];
  out.push(`> ${T("临床决策支持，不是处方：由医师本人判断、开具并负责。")} ${rec.synthetic ? T("本病例为合成示例。") : T("本病例已去标识。")}`);
  out.push(`> ${fill(T("知识版本 {0}，复核期至 {1}；导出于 {2}。"), UNIVERSAL_VERSION, UNIVERSAL_REVIEW_BY, when(now))}`, "");
  out.push(`## ${specialtyName(cs.specialty)} · ${cs.complaint || "—"}`, "");
  out.push(`- ${T("年龄")}: ${rec.age ?? "?"} · ${T("性别")}: ${rec.sex === "female" ? T("女") : rec.sex === "male" ? T("男") : "?"}`);
  for (const m of g.tri.met) { const u = rule(m.id); out.push(`- **${T("急症")}**: ${T(u.zh)} — ${T(u.act)} (${refsText(u.src)})`); }
  for (const m of g.tri.soon) { const u = rule(m.id); out.push(`- **${T("转诊")}**: ${T(u.zh)} — ${T(u.act)} (${refsText(u.src)})`); }
  for (const m of g.tri.blocks) { const u = rule(m.id); out.push(`- **${T("禁用")}**: ${T(u.zh)} — ${T(u.act)} (${refsText(u.src)})`); }
  for (const m of g.tri.cautions) { const u = rule(m.id); out.push(`- **${T("注意")}**: ${T(u.zh)} — ${T(u.act)} (${refsText(u.src)})`); }
  for (const p of g.tri.pending) out.push(`- ${fill(T("尚未排除：{0}"), T(rule(p.id)?.zh || p.id))} — ${p.waits.map(findingName).join("; ")}`);
  const present = FLAG_IDS.filter((id) => g.st[id] === "present");
  out.push("", `### ${T("危险信号筛查（所有专科）")}`, "");
  out.push(`- ${T("有")}: ${present.map(findingName).join("; ") || "—"}`);
  out.push(g.tri.screened ? `- ${T("危险信号已筛查完。")}` : `- ${fill(T("危险信号尚未筛查完：{0}"), g.tri.unscreened.map(findingName).join("; "))}`);
  // the specialty's own findings, as answered
  const own = g.pack.flags.map((/** @type {{ id: string }} */ f) => f.id).filter((/** @type {string} */ id) => g.st[id] === "present" || g.st[id] === "absent");
  if (own.length) {
    out.push(`- ${fill(T("本专科：{0}"), specialtyName(cs.specialty))}: ${own.map((/** @type {string} */ id) => `${findingName(id)} ${STATE[/** @type {"present" | "absent"} */ (g.st[id])]}`).join("; ")}`);
  }
  const v = cs.vitals;
  if (v) {
    out.push("", `### ${T("生命体征（NEWS2）")}`, "");
    out.push(`- ${Object.entries(VITALS).map(([k, x]) => `${T(x.zh)}: ${/** @type {any} */ (v)[k] ?? "?"}`).join(" · ")} · ${T("吸氧")}: ${v.o2 === null ? "?" : v.o2 ? T("是") : T("否")} · ACVPU: ${v.acvpu ?? "?"}`);
    if (g.tri.news2.applicable) out.push(`- ${fill(T("NEWS2：{0} 分"), g.tri.news2.complete ? g.tri.news2.score : `≥ ${g.tri.news2.score}`)}`);
  }
  const answered = Object.entries(cs.scores || {}).filter(([id]) => SCORES[id]);
  if (answered.length) {
    out.push("", `### ${T("评分工具")}`, "");
    for (const [id, e] of answered) {
      const r = scoreOf(SCORES[id], e.values, whoOf(rec, g.st));
      out.push(`- ${T(SCORES[id].zh)}: ${r.complete ? `${r.total} — ${T(r.band)}` : fill(T("未完成：已答 {0}/{1}，小计 {2}，总分可能为 {3}–{4}"), r.answered, SCORES[id].items.length, r.total, r.low, r.high)} (${refsText(SCORES[id].src)})`);
      if (r.ask.length) out.push(`  - **${T("第9题不是“完全不会”：请即询问自伤与自杀（危险信号）。")}**`);
    }
  }
  if (cs.notes.length) {
    out.push("", `### ${T("病史与查体要点")}`, "");
    for (const n of cs.notes) out.push(`- ${n.text}: **${STATE[n.state]}**${n.by === "assistant" ? ` (${T("助手读出，已确认")})` : ""}`);
  }
  // what the assistant read that the record says otherwise, not yet resolved: both statements, with their times (V02)
  const cx = conflicts(rec);
  if (cx.length) {
    out.push("", `### ${T("与记录不一致：请核对")}`, "");
    for (const x of cx) {
      out.push(`- ${x.flag ? findingName(x.flag) : x.text}: ${fill(T("记录为「{0}」（{1}）；助手读出「{2}」（{3}）"),
        STATE[/** @type {"present" | "absent"} */ (x.was)], when(x.known), STATE[x.state], when(x.read))}`);
    }
  }
  if (rec.meds.length) {
    out.push("", `### ${T("用药（含自行用药、中成药、保健品与药膳）")}`, "");
    for (const m of rec.meds) out.push(medLine(m));
    if (g.meds.problems.length) out.push(`- **${T("用药核查")}**: ${g.meds.problems.map((x) => message(x.zh, x.args)).join("; ")}`);
    if (g.unchecked.length) out.push(`- ${fill(T("不在药物表中，用药核查未覆盖：{0}"), g.unchecked.map(medName).join("; "))}`);
  }
  out.push("", `## ${T("我的初步判断：")}`, "");
  out.push(rec.plan.frozen ? `${rec.plan.note || T("（未先写）")} — ${fill(T("冻结于 {0}"), when(rec.plan.frozen))}` : T("尚未冻结。"));
  const agent = cs.turns.filter((t) => t.role === "agent");
  const assess = [...agent].reverse().find((t) => t.diff.length || t.tcm);
  if (assess) {
    out.push("", `## ${T("鉴别诊断（AI，供参考）")}`, "", `${fill(T("AI 助手（{0}）：供参考，由医师判断"), assess.model)}`, "");
    for (const d of assess.diff) out.push(`- ${d.name} (${d.likelihood})${d.for.length ? ` — ${d.for.join("; ")}` : ""}${d.against.length ? ` / ${d.against.join("; ")}` : ""}`);
    if (assess.tcm) out.push(`- ${T("中医辨证（AI，单独判断）：")} ${assess.tcm.pattern}${assess.tcm.cites.length ? ` (${assess.tcm.cites.join(", ")})` : ""}`);
  }
  // the assistant's draft, only while it can still be adopted (the review's F05): nothing signed yet, routine care open,
  // the tables current — otherwise it is history, kept in the record, not exported as a plan
  const plan = [...agent].reverse().find((t) => t.kind === "plan" && t.items.length);
  if (plan && !rec.decision && g.gate.routine && !g.expired) {
    out.push("", `## ${T("助手的方案（草案，由你审阅、修改与签署）")}`, "");
    for (const i of plan.items) {
      out.push(`- ${i.dosed ? T("含剂量，未显示") : i.text}${i.why ? ` — ${i.why}` : ""}${i.cites.length ? ` (${i.cites.join(", ")})` : ""}${i.unverified ? ` — ${T("出处未核实：仅供讨论，不能采用")}` : ""}`);
    }
  } else if (plan) {
    out.push("", `## ${T("助手的方案")}`, "", rec.decision ? T("已签署：助手的草案不再是待采用的方案，保留在记录中，未列出。")
      : !g.gate.routine ? `${T(WHY[g.gate.why])}：${T("助手的草案保留在记录中，未列出。")}` : T("规则表已过复核期：助手的草案保留在记录中，未列出。"));
  }
  if (rec.decision) {
    const dcs = rec.decision;
    out.push("", `## ${T("决策")}`, "", fill(T("{0} 于 {1} 签署；复核日期 {2}。"), roleName(dcs.role) || "?", when(dcs.at), dcs.reviewOn || "—"), "");
    if (dcs.tables) out.push(`> ${dcs.tables}`, "");
    out.push(`${T("诊断：")} ${dcs.diagnosis || "—"}`, "");
    for (const i of dcs.items || []) out.push(`- ${i.text}${i.by === "assistant" ? ` (${T("来自助手")})` : ""}`);
    if (dcs.handoff) out.push("", `${T("交接")}: ${dcs.handoff}`);
    if (dcs.note) out.push("", dcs.note);
    const routineItems = (dcs.items || []).some((i) => ["medicine", "formula", "nondrug"].includes(i.kind));
    out.push(...afterSigning(rec, !g.gate.routine && routineItems, g.gate.why));
  }
  if (rec.followups.length) {
    out.push("", `## ${T("随访")}`, "");
    const OUT = { better: T("好转"), same: T("无变化"), worse: T("加重"), adverse: T("不良反应") };
    for (const f of rec.followups) {
      out.push(`- ${f.on || when(f.at)}: ${OUT[f.outcome]}${f.note ? ` · ${f.note}` : ""}`);
      for (const line of f.summary || []) out.push(`  - ${line}`); // the four-line note, as the clinician confirmed it
    }
  }
  out.push(...documentsPart(rec));
  out.push("", `---`, `${T("变更记录")}: ${rec.audit.length} · ${fill(T("与 AI 助手的对话：{0} 轮"), cs.turns.length)}`);
  return out.join("\n") + "\n";
}

/**
 * The documents the clinician kept (the agent's drafts as edited; ADR 0053): each with when it was kept and who drafted
 * it — the rules, or the model that rewrote it —, its text as kept, its headings one level down.  @param {Encounter} rec
 */
function documentsPart(rec) {
  const docs = rec.documents || [];
  if (!docs.length) return [];
  const KIND = { note: T("门诊记录"), handout: T("给患者的说明"), referral: T("转诊与交接"), followup: T("随访记录") };
  return ["", `## ${T("文书")}`, ...docs.flatMap((d) => ["", `### ${KIND[d.kind] || d.kind} · ${when(d.at)} · ${d.by === "rules" ? T("规则起草") : fill(T("AI 润色（{0}）"), d.by)}`, "",
    ...d.text.split("\n").map((l) => l.replace(/^(#{1,3})(?=\s)/, "###$1"))])];
}

/**
 * The clinician's preliminary judgment (written before any reading) and what they did with each classical reading:
 * saved, its questions added, checked, or declined with the reason (TaoClin 2.0; ADR 0052).  @param {Encounter} rec
 */
function readingsPart(rec) {
  const acts = rec.readings || [];
  if (!rec.plan.tcm && !acts.length) return [];
  const ACT = { saved: T("已保存出处"), asked: T("已加入问题"), rejected: T("不采用"), checked: T("已核对") };
  const judged = rec.plan.tcm === "undecided" ? T("暂不判断") : rec.plan.tcm ? T(PATTERNS.find((p) => p.id === rec.plan.tcm)?.zh || rec.plan.tcm) : "—";
  const name = (/** @type {string} */ id) => (READING[id] ? medName({ product: READING[id].formula, name: "" }) : id);
  return ["", `## ${T("历代思路与初步判断")}`, "", `${T("初步判断（参考之前）")}: ${judged}`,
    ...acts.map((a) => `- ${name(a.id)}: ${ACT[a.action]}${a.action === "asked" ? `（${a.reason.split(",").filter(Boolean).map(findingName).join(", ")}）` : a.reason ? ` — ${a.reason}` : ""}`)];
}

/**
 * What a summary says after a decision (the reviews' F01, F04, F05): its manual review while the tables had lapsed; what
 * has changed since it was signed; that its routine items no longer hold once routine care has closed (an emergency
 * since, say) — they are not current, the decision waits on a revision —; and the decisions signed before it.
 * @param {Encounter} rec @param {boolean} stale routine care closed now, the decision holding routine items @param {string} why
 */
function afterSigning(rec, stale, why) {
  const dcs = /** @type {NonNullable<Encounter["decision"]>} */ (rec.decision);
  const out = [];
  if (dcs.manual) out.push("", `${T("人工复核：")} ${dcs.manual}`);
  if (dcs.paused?.length) out.push("", `${T("暂停的项目（风险排除后重新评估）：")} ${dcs.paused.map((x) => message("{0}", [pausedArg(rec, x)])).join("; ")}`);
  if (dcs.resumed?.length) out.push("", `${T("已恢复（复核后）：")} ${dcs.resumed.map((x) => message("{0}", [pausedArg(rec, x)])).join("; ")}`);
  const x = changedSince(rec);
  const changed = [...x.findings.map(findingName), ...x.meds.map((a) => message("{0}", [a])), ...x.notes, ...(x.vitals ? [T("生命体征")] : []), ...(x.scores ? [T("评分工具")] : [])];
  if (changed.length) out.push("", `> **${fill(T("签署后记录有变化：{0}。请核对决策是否仍然适用；需要时修订（原决策完整保留在记录中）。"), changed.join("; "))}**`);
  if (stale) out.push("", `> **${T(WHY[/** @type {keyof typeof WHY} */ (why)] || "")}：${T("决策中的常规项目暂停，不再是当前有效的计划，须修订。")}**`);
  const revisions = rec.revisions || [];
  if (revisions.length) {
    out.push("", `### ${fill(T("修订历史：此前签署的决策 {0} 份"), revisions.length)}`, "");
    for (const r of revisions) {
      const what = r.items ? `${r.diagnosis || "—"} · ${fill(T("{0} 项计划"), r.items.length)}` : r.final.map(actionName).join("; ") || T("（空）");
      out.push(`- ${fill(T("{0} 于 {1} 签署"), roleName(r.role), when(r.at))} — ${what}${r.handoff ? ` · ${T("交接")}: ${r.handoff}` : ""}`);
    }
  }
  return out;
}

/** An item shown ("tier:action", "urgent:id", "prompt:action") or decided on (an action).  @param {string} item */
export function itemName(item) {
  const [kind, id = kind] = item.replace(/^silent:/, "").split(":");
  if (kind === "urgent") return T(ruleOf(id).zh);
  return ACTION[id] || DONOT[id] ? actionName(id) : id;
}

/**
 * An entry of the medication list in the summary: its status, alternative group, ingredients and daily amounts, strength,
 * the dates it was started and stopped, what the review checked of it (and what not), and its check by a role.
 * @param {import("./record.js").Med} m
 */
function medLine(m) {
  const STATUS = { current: T("正在用"), stopped: T("已停用"), proposed: T("拟用") };
  const items = m.items.map((x) => `${x.ingredient}${x.mg !== null ? ` ${x.mg} mg/d` : ""}`).join(", ");
  const cov = coverageText(m);
  return `- ${medName(m)} — ${[STATUS[m.status], m.alt && fill(T("备选组 {0}"), m.alt), items, m.strength && fill(T("规格：{0}"), m.strength),
    (m.start || m.stop) && fill(T("{0} 至 {1}"), m.start || "?", m.stop || "…"), m.note,
    `${cov.label}${cov.gaps.length ? `（${cov.gaps.join("；")}）` : ""}`,
    m.review && `${fill(T("{0}已核对：{1}"), roleName(m.review.role), when(m.review.at))}${m.review.note ? `（${m.review.note}）` : ""}`].filter(Boolean).join(" · ")}`;
}

/** Who signs a decision: a role, never a name.  */
export const ROLES = () => ({ physician: T("医师"), pharmacist: T("药师"), therapist: T("康复治疗师"), nurse: T("护士"), other: T("其他") });
/** @param {string} r */
export const roleName = (r) => /** @type {Record<string, string>} */ (ROLES())[r] || r;

/** The reasons a clinician may give for not taking a suggestion (or a free text).  */
export const REASONS = () => ({ declined: T("患者不愿意"), not_applicable: T("不适用于此患者"), done: T("已经做过"), later: T("以后再考虑"),
  disagree: T("不同意依据"), other: T("其他") });
/** @param {string} r */
export const reasonName = (r) => /** @type {Record<string, string>} */ (REASONS())[r] || r;
