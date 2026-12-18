// TaoClin 2.0 · the outpatient desk (docs/clinic.md; ADR 0052): three tasks on one screen.
//   ① Confirm the facts — the patient's own words read into findings, each with the words it rests on; explicit
//      negatives, the uncertain and the contradictory apart, nothing read from silence; the red-flag screen and the
//      medicines beside them.
//   ② Compare approaches — once the screen is complete and the clinician has written a preliminary judgment: the
//      best-supported approach, a contrasting one and the question that tells them apart (one or two at a time, answers
//      allowed to be uncertain or deferred); evidence cards that answer the five questions; "check my formula"; the
//      readings by era.  Empty when the evidence is too thin.
//   ③ Record today's decision — passages saved, questions added, options declined with a reason; the initial plan, the
//      recommended plan (historical formulas never ticked for the clinician), the signature; then the follow-up.
// The same record, engine and checks as the steps and the form (kit: view/clinic.js; parts: view/clinic-guide.js).

import { h, icon } from "../util.js";
import { T } from "../i18n.js";
import { FINDINGS, GOALS, PATTERNS, QUESTIONS, SECTIONS, DERIVED } from "../clinic/knowledge.js";
import { FLAG_IDS } from "../clinic/universal.js";
import { WHY } from "../clinic/gate.js";
import { addNarrative, amendFollowUp, frozen, fromWords, log, noteFinding, noteReading, reconfirm, setFinding, setJudgment, addFollowUp, validate } from "../clinic/record.js";
import { againstRecord, capture } from "../clinic/capture.js";
import * as AP from "../clinic/approaches.js";
import * as FU from "../clinic/followup.js";
import { recommend, trial } from "../clinic/recommend.js";
import { draftPlan } from "../clinic/plan.js";
import { bookName, fill, findingName, goalName, joined, medName, message, num, personName, ruleOf, when } from "../clinic/labels.js";

const nowMs = () => Date.now();
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const quote = (text) => h("q.clinic-quote", { lang: "zh-Hant" }, text);
const STANDING = () => ({ optional: T("可选用"), pending: T("暂缓"), prohibited: T("禁用") });
const SEV = () => ({ block: T("禁止"), hold: T("暂缓"), caution: T("注意"), info: T("提示") });
const ROUTE = () => ({ passages: T("原文特征"), network: T("方证网络"), cases: T("历代初诊"), records: T("本人病例") });
const ACT = () => ({ saved: T("已保存出处"), asked: T("已加入问题"), rejected: T("不采用"), checked: T("已核对") });
const OUTCOME = () => ({ better: T("好转"), same: T("无变化"), worse: T("加重"), adverse: T("不良反应") });
const name = (id) => (id === AP.COMPLAINT ? T(AP.COMPLAINT_ZH) : findingName(id));
const formulaName = (r) => medName({ product: r.formula, name: "" });
const problemList = (list) => (list.length ? h("ul.small.cg-problems", ...list.map((p) => h("li", { class: `sev-${p.sev}` }, h("span.sev", SEV()[p.sev]), " ", message(p.zh, p.args)))) : null);
/** A part of the follow-up note, as the page shows it.  */
const said = (parts) => parts.map((p) => fill(T(p.zh), ...p.args.map((a) => (typeof a === "string" ? a : num(a, Number.isInteger(a) ? 0 : 1))))).join(T("；"));

/**
 * A fold-out whose state is kept when its summary is clicked — synchronously: a redraw between the click and the
 * browser's toggle event would otherwise render it closed again.  @param {Record<string, boolean>} open @param {string} key
 */
const fold = (cls, open, key, dflt, summary, ...content) =>
  h(`details${cls}`, { open: open[key] ?? dflt }, h("summary", { "data-k": `dk-fold:${key}`, on: { click: (e) => { open[key] = !e.currentTarget.parentElement.open; } } }, summary), ...content);

/** Findings whose absence is never settled in bulk: what a medicine or the urgent rules wait on. */
const CONTRA = new Set(["pregnancy", "allergy_nsaid", "gi_bleed_history", "ckd", "cv_disease", "hypertension", "immunosuppressed", "cancer_history", "prosthesis", "gout_history"]);
const SECTION = Object.fromEntries(FINDINGS.map((f) => [f.id, f.section]));
/** A reading that says a red flag or a contraindication is absent.  @param {{ id: string, state: string }} r */
export const safetyDenial = (r) => r.state === "absent" && (FLAG_IDS.includes(r.id) || SECTION[r.id] === "redflag" || CONTRA.has(r.id));

/** The desk for an encounter of the knee pathway.  @param {any} c S.clinic @param {any} s its support @param {any} ctx @param {any} kit @param {any} parts view/clinic-guide.js */
/** The desk's own state of an encounter in this page (the agent's comparison shares it).  @param {any} c @param {any} rec */
export const deskUi = (c, rec) => ((c.desk ||= {})[rec.id] ||= { text: "", reads: null, defer: {}, formula: "", version: "", reject: {}, open: {} });

export function deskView(c, s, ctx, kit, parts) {
  const rec = c.rec;
  const ui = deskUi(c, rec);
  const ap = AP.approaches(rec, s, { records: c.list, now: nowMs(), prefer: rec.settings.prefer, preferOn: rec.settings.preferOn });
  return h("div.clinic-desk",
    h("section.desk-col.desk-facts", { "aria-label": T("① 核对事实") }, ...factsPanel(c, s, ctx, kit, parts, ui, ap)),
    h("section.desk-col.desk-compare", { "aria-label": T("② 比较思路") }, ...comparePanel(c, s, ctx, kit, ui, ap)),
    h("section.desk-col.desk-record", { "aria-label": T("③ 记录今日决定") }, ...recordPanel(c, s, ctx, kit, parts, ui)));
}

// ------------------------------------------------------------------ ① confirm the facts

function factsPanel(c, s, ctx, kit, parts, ui, ap) {
  const rec = c.rec, st = s.states;
  const ids = new Set([...FINDINGS.filter((f) => !DERIVED.includes(f.id)).map((f) => f.id), ...FLAG_IDS]);
  const read = () => {
    const text = ui.text.trim();
    if (!text || !kit.admit(ctx, text)) return;
    ui.reads = capture(text, { ids });
    ui.text = "";
    kit.change(c, ctx, () => addNarrative(rec, text, nowMs())); // kept, and the page drawn once with what was read
  };
  const settle = (id) => {
    if (!ui.reads) return;
    ui.reads = { reads: ui.reads.reads.filter((r) => r.id !== id), conflicts: ui.reads.conflicts.filter((x) => x.id !== id) };
    if (!ui.reads.reads.length && !ui.reads.conflicts.length) ui.reads = null;
  };
  const take = (id, state, words) => { kit.change(c, ctx, () => fromWords(rec, id, state, words, nowMs())); settle(id); ctx.redraw(); };
  let against = ui.reads ? againstRecord(ui.reads.reads, rec.findings) : null;
  // all settled (what is left only agrees with the record): the proposals close
  if (ui.reads && against && !ui.reads.conflicts.length && !against.fresh.length && !against.differs.length) { ui.reads = null; against = null; }
  // the sure readings confirmed together — never a red flag's or a contraindication's absence, each confirmed on its own
  const bulk = (against?.fresh || []).filter((r) => !r.uncertain && !safetyDenial(r));
  const stateTag = (state) => h("span.tag", { class: state === "present" ? "ok" : "" }, state === "present" ? T("有") : T("无"));
  const present = FINDINGS.filter((f) => st[f.id] === "present" && !DERIVED.includes(f.id));
  const absent = FINDINGS.filter((f) => st[f.id] === "absent" && f.section !== "redflag" && !DERIVED.includes(f.id));
  const chipOf = (f) => h("button.chip", { type: "button", class: st[f.id] === "present" ? "on" : st[f.id] === "absent" ? "no" : "", "aria-pressed": String(st[f.id] === "present"),
    title: rec.findings[f.id]?.words ? `「${rec.findings[f.id].words}」` : null, "data-k": `dk-sym:${f.id}`,
    on: { click: () => kit.change(c, ctx, () => setFinding(rec, f.id, st[f.id] === "present" ? "absent" : st[f.id] === "absent" ? "unknown" : "present", nowMs())) } }, findingName(f.id));
  // what is still unknown that matters: what the questions and the comparison wait on, and the clinical diagnosis
  const unknown = [...new Set([...ap.questions.flatMap((q) => q.findings), ...ap.compare.flatMap((x) => x.findings), ...(s.oa.criteria === "maybe" ? s.oa.criteriaWaits : [])])]
    .filter((id) => id !== "meds_reconciled" && (st[id] || "unknown") === "unknown").slice(0, 8);
  const pending = s.urgent.met.length ? [] : s.urgent.pending;
  // a repeat visit: last visit's symptoms and signs, to confirm in one click once asked — never a red flag, a finding an
  // urgent rule reads, the pregnancy or the medicines' reconciliation, which are asked afresh (the review's E01)
  const prev = rec.visit > 1 ? (c.list || []).find((r) => r.patient === rec.patient && r.episode === rec.episode && r.visit === rec.visit - 1) : null;
  const fresh = new Set([...FU.recheckIds(rec), "meds_reconciled"]);
  const carry = prev ? FINDINGS.filter((f) => f.section !== "redflag" && !fresh.has(f.id) && !DERIVED.includes(f.id)
    && (prev.findings[f.id]?.state === "present" || prev.findings[f.id]?.state === "absent") && (st[f.id] || "unknown") === "unknown") : [];
  return [
    h("h3", T("① 核对事实")),
    parts.basicsRow(c, ctx, kit),
    carry.length ? h("div.desk-prev",
      h("p.small", h("span.lb", T("上次就诊所见：")), joined(carry.map((f) => `${findingName(f.id)}（${prev.findings[f.id].state === "present" ? T("有") : T("无")}）`))),
      h("p.small.muted", T("问过、仍然如此再确认；危险信号须重新筛查。")),
      h("button.btn.secondary.small", { type: "button", "data-k": "dk-carry", on: { click: () => kit.change(c, ctx, () => {
        const now = nowMs();
        for (const f of carry) setFinding(rec, f.id, prev.findings[f.id].state, now);
      }) } }, T("确认仍然如此"))) : null,
    h("div.desk-words",
      h("label.lb", { for: "dk-words" }, T("患者原话")),
      h("textarea#dk-words", { rows: 3, maxlength: 4000, value: ui.text, placeholder: T("粘贴或输入患者的原话（中文或英文）；只读出明说的内容，没说的仍是“未知”"), "data-k": "dk-words",
        on: { input: (e) => { ui.text = e.target.value; } } }, ui.text),
      h("div.row", h("button.btn.secondary", { type: "button", "data-k": "dk-read", on: { click: read } }, icon("sparkle", "sm"), T("读取")),
        h("small.muted", T("在本页内按规则读取，不发送")))),
    ui.reads ? h("div.desk-reads",
      h("p.small.muted", T("逐项确认；与原话对应的词保存在记录里。")),
      ...ui.reads.conflicts.map((x) => h("div.desk-read.conflict", h("b", name(x.id)), h("span.tag.warn", T("原话矛盾")),
        h("p.small", "「", x.present, "」 ↔ 「", x.absent, "」"),
        h("div.row", h("button.btn.secondary.small", { type: "button", "data-k": `dk-cx:${x.id}:present`, on: { click: () => take(x.id, "present", x.present) } }, T("有")),
          h("button.btn.secondary.small", { type: "button", "data-k": `dk-cx:${x.id}:absent`, on: { click: () => take(x.id, "absent", x.absent) } }, T("无")),
          h("button.linkish.small", { type: "button", "data-k": `dk-cx:${x.id}:later`, on: { click: () => { settle(x.id); ctx.redraw(); } } }, T("稍后再问"))))),
      ...(against?.differs || []).map((r) => h("div.desk-read.differs", h("b", name(r.id)), " ", h("span.tag.warn", fill(T("与记录不同：已记录{0}"), r.was === "present" ? T("有") : T("无"))),
        h("p.small", stateTag(r.state), " 「", r.words, "」"),
        h("div.row", h("button.btn.secondary.small", { type: "button", "data-k": `dk-df:${r.id}`, on: { click: () => take(r.id, r.state, r.words) } }, r.state === "present" ? T("改为有") : T("改为无")),
          h("button.linkish.small", { type: "button", "data-k": `dk-keep:${r.id}`, on: { click: () => { settle(r.id); ctx.redraw(); } } }, T("保持原记录"))))),
      ...(against?.fresh || []).map((r) => h("div.desk-read", { class: r.uncertain ? "uncertain" : "" }, h("b", name(r.id)), " ", stateTag(r.state),
        r.uncertain ? h("span.tag.warn", T("不确定")) : null, h("p.small", "「", r.words, "」"),
        h("div.row", h("button.btn.secondary.small", { type: "button", "data-k": `dk-ok:${r.id}`, on: { click: () => take(r.id, r.state, r.words) } }, T("确认")),
          h("button.linkish.small", { type: "button", "data-k": `dk-flip:${r.id}`, on: { click: () => take(r.id, r.state === "present" ? "absent" : "present", r.words) } },
            r.state === "present" ? T("改为无") : T("改为有")),
          h("button.linkish.small", { type: "button", "data-k": `dk-skip:${r.id}`, on: { click: () => { settle(r.id); ctx.redraw(); } } }, T("忽略"))))),
      bulk.length ? h("button.btn.small", { type: "button", "data-k": "dk-all", on: { click: () => {
        kit.change(c, ctx, () => { const now = nowMs(); for (const r of bulk) fromWords(rec, r.id, r.state, r.words, now); });
        for (const r of bulk) settle(r.id);
        ctx.redraw();
      } } }, T("确认全部（不含不确定与矛盾）")) : null,
      (against?.fresh || []).some((r) => !r.uncertain && safetyDenial(r)) ? h("p.small.muted", T("危险信号与禁忌的“无”须逐项确认。")) : null,
      (against?.same || []).length ? h("p.small.muted", fill(T("与记录一致：{0}"), joined(against.same.map((r) => name(r.id))))) : null) : null,
    h("div.desk-known",
      h("p.small", h("span.lb", T("当前所见：")), present.length ? null : T("（尚无）")), present.length ? h("div.chips", ...present.map(chipOf)) : null,
      absent.length ? [h("p.small", h("span.lb", T("明确否认："))), h("div.chips", ...absent.map(chipOf))] : null,
      unknown.length ? h("p.small", h("span.lb", T("仍未知：")), joined(unknown.map(name))) : null,
      st.heaviness === "present" && (st.knee_weakness || "unknown") === "unknown" ? h("p.small.muted", T("沉重不等于无力：无力须单独问。")) : null,
      fold(".desk-more", ui.open, "chips", false, T("点选补充（再点：有 → 无 → 未知）"),
        ...SECTIONS.map(([sec, zh]) => {
          const list = FINDINGS.filter((f) => f.section === sec && !DERIVED.includes(f.id));
          return list.length ? h("div.cg-sec", h("span.lb", T(zh)), h("div.chips", ...list.map(chipOf))) : null;
        }))),
    fold(".desk-screen", ui.open, s.gate.tri.screened ? "screen" : "screen-open", !s.gate.tri.screened,
      s.gate.tri.screened ? h("span", icon("check", "sm"), " ", T("危险信号已筛查")) : h("span.warn", icon("warn", "sm"), " ", T("危险信号筛查未完成：常规方案暂停")),
      ...parts.screenStep(c, s, ctx, kit)),
    ...pending.map((u) => h("div.desk-pending", icon("warn", "sm"), h("b", fill(T("尚未排除：{0}"), T(ruleOf(u.id).zh))), ...u.waits.map((id) => kit.answer(c, ctx, id)))),
    fold(".desk-meds", ui.open, "meds", false, fill(T("用药（含自购药、中成药、保健品）：{0}"), rec.meds.filter((m) => m.status !== "stopped").length),
      ...parts.medsEditor(c, ctx, kit)),
  ];
}

// ------------------------------------------------------------------ ② compare approaches

export function comparePanel(c, s, ctx, kit, ui, ap) {
  const rec = c.rec;
  const out = [h("h3", T("② 比较思路"))];
  if (ap.closed) return [...out, h("p.warn", icon("warn", "sm"), " ", ap.closed === "urgent" ? T("急症优先：常规方案暂停") : T(WHY[ap.closed] || WHY.screen)),
    h("p.small.muted", T("先处理安全问题；历代思路与方剂此时不显示。"))];
  // the clinician's own preliminary judgment first: the readings open after it (the baseline of every decision change)
  if (!rec.plan.tcm && !frozen(rec)) {
    return [...out, h("div.desk-judge", h("p.cg-q", T("先写下你的初步判断，再看历代思路")),
      h("p.small.muted", T("记录在先，才能看出参考之后改变了什么。")),
      h("div.chips", ...PATTERNS.map((p) => kit.chip(T(p.zh), false, () => kit.change(c, ctx, () => setJudgment(rec, p.id, nowMs())), `dk-judge:${p.id}`)),
        kit.chip(T("暂不判断"), false, () => kit.change(c, ctx, () => setJudgment(rec, "undecided", nowMs())), "dk-judge:undecided")))];
  }
  const judged = rec.plan.tcm ? (rec.plan.tcm === "undecided" ? T("暂不判断") : T(PATTERNS.find((p) => p.id === rec.plan.tcm)?.zh || rec.plan.tcm)) : T("（冻结前未记录）");
  out.push(h("p.small", h("span.lb", T("你的初步判断：")), judged));
  if (ap.lapsed) out.push(h("p.warn.small", icon("warn", "sm"), " ", T("知识表已过复核期：可阅读，不可采用。")));
  out.push(nextQuestion(c, ctx, kit, ui, ap));
  const contrast = ap.compare.find((x) => x.kind === "contrast");
  if (!ap.groups.length) {
    out.push(h("p.muted", T("证据不足，暂不比较：再问一两个问题。")));
  } else {
    const first = ap.groups[0].lead;
    // what was shown, in its order — once each time it changes (one of the five records an evaluation keeps)
    const shownKey = [first.id, contrast?.b || "", ...ap.ranked.map((v) => v.id)].join(",");
    if (ui.shown !== shownKey) {
      ui.shown = shownKey;
      log(rec, nowMs(), "readings shown", shownKey.slice(0, 300));
      kit.persist(c, ctx, false);
    }
    out.push(h("h4", T("首要比较")), readingCard(c, ctx, kit, ui, ap, first));
    if (contrast) {
      const other = ap.ranked.find((v) => v.id === contrast.b);
      out.push(h("h4", T("另一种解释")), other ? readingCard(c, ctx, kit, ui, ap, other) : null,
        contrast.ask ? h("p.small", h("span.lb", T("区分它们：")), askText({ id: askIdOf(contrast.ask), findings: [contrast.ask] })) : null);
    }
    const shown = new Set([first.id, contrast?.b]);
    const rest = [...ap.groups.flatMap((g) => [g.lead, ...g.more])].filter((v) => !shown.has(v.id));
    const contradicted = ap.compare.filter((x) => x.kind === "contradiction");
    if (rest.length || ap.sparse.length || contradicted.length) {
      out.push(fold(".desk-rest", ui.open, "rest", false, fill(T("更多思路（{0}）"), rest.length + ap.sparse.length + contradicted.length),
        ...rest.map((v) => readingCard(c, ctx, kit, ui, ap, v)),
        contradicted.length ? [h("h5", T("与本例矛盾（不排序）")), ...contradicted.map((x) => h("p.small", h("b", formulaName(AP.READING[x.a])), " · ",
          fill(T("已否认其要点：{0}"), joined(x.findings.map(name)))))] : null,
        ap.sparse.length ? [h("h5", T("原文可比特征太少（仅供阅读，不排序）")), ...ap.sparse.map((v) => sourceLine(ctx, AP.READING[v.id]))] : null));
    }
  }
  if (ap.tooSparse) out.push(h("p.small.muted", T("可比特征太少：不排序，仅列出供阅读。")));
  out.push(checkCard(c, s, ctx, kit, ui), chronologyTable(ctx, ui));
  out.push(h("p.small.muted", T("思路是检索用的归纳，分数是与原文的相关程度，不是疗效的概率；历代用量不进入今日计划。")));
  return out;
}

const askIdOf = (finding) => QUESTIONS.find((q) => q.findings.includes(finding))?.id || finding;
/** A question as the page asks it. */
function askText(a) {
  if (AP.ASKS[a.id]) return T(AP.ASKS[a.id]);
  const q = QUESTIONS.find((x) => x.id === a.id);
  return q ? T(q.zh) : fill(T("是否：{0}"), name(a.findings[0] || a.id));
}

/** The next one or two questions, each answerable as yes, no, unsure or later.  */
function nextQuestion(c, ctx, kit, ui, ap) {
  const rec = c.rec;
  const asks = ap.questions.filter((q) => !ui.defer[q.id]).slice(0, 2);
  if (!asks.length) return null;
  const defer = (id) => { ui.defer[id] = true; ctx.redraw(); };
  const set = (id, state) => kit.change(c, ctx, () => setFinding(rec, id, state, nowMs()));
  const row = (q) => {
    const id = q.findings[0];
    let answers;
    if (q.kind === "weakness") {
      answers = [h("button.btn.secondary.small", { type: "button", "data-k": "dk-weak:no", on: { click: () => kit.change(c, ctx, () => {
        if (rec.findings.bilateral_leg_deficit?.state === "absent") reconfirm(rec, "bilateral_leg_deficit", nowMs());
        else setFinding(rec, "bilateral_leg_deficit", "absent", nowMs());
      }) } }, T("不是：非新发、未加重")),
        h("button.btn.secondary.small.danger", { type: "button", "data-k": "dk-weak:yes", on: { click: () => set("bilateral_leg_deficit", "present") } }, T("是：新发或在加重"))];
    } else if (q.kind === "goal") {
      answers = [h("div.chips", ...GOALS.slice(0, 4).map(([g, zh]) => kit.chip(T(zh), false, () => kit.change(c, ctx, () => { rec.goals = [g]; log(rec, nowMs(), "goals", g); }), `dk-goal:${g}`)))];
    } else if (q.kind === "medication") {
      answers = [h("button.btn.secondary.small", { type: "button", "data-k": "dk-meds:ok", on: { click: () => set("meds_reconciled", "present") } }, T("已核对全部用药")),
        h("button.linkish.small", { type: "button", "data-k": "dk-meds:open", on: { click: () => { ui.open.meds = true; ctx.redraw(); } } }, T("去填写用药"))];
    } else if ((QUESTIONS.find((x) => x.id === q.id)?.findings.length || 1) > 1) {
      // one question, two findings (膝关节最近是否突然发热或肿胀？): each answered on its own, as in the steps
      answers = /** @type {any[]} */ (QUESTIONS.find((x) => x.id === q.id)?.findings || []).map((fid) => kit.answer(c, ctx, fid));
    } else {
      answers = [h("button.btn.secondary.small", { type: "button", "data-k": `dk-q:${id}:present`, on: { click: () => set(id, "present") } }, T("有")),
        h("button.btn.secondary.small", { type: "button", "data-k": `dk-q:${id}:absent`, on: { click: () => set(id, "absent") } }, T("无")),
        h("button.linkish.small", { type: "button", "data-k": `dk-q:${id}:unsure`, on: { click: () => { kit.change(c, ctx, () => noteFinding(rec, id, { note: "患者不确定" }, nowMs())); defer(q.id); } } }, T("不确定"))];
    }
    return h("div.desk-ask", { class: q.kind },
      h("p.cg-q", askText(q), q.urgency || q.kind === "weakness" ? h("span.tag.urgent", T("可能影响急缓")) : null),
      h("p.small.muted", T(q.why)),
      h("div.row", ...answers, h("button.linkish.small", { type: "button", "data-k": `dk-later:${q.id}`, on: { click: () => defer(q.id) } }, T("稍后"))));
  };
  return h("div.desk-next", h("h4", T("下一问")), ...asks.map(row));
}

/** A reading as an evidence card: the five questions — why retrieved, who and where, what differs, may it enter today's plan, what the clinician did.  */
function readingCard(c, ctx, kit, ui, ap, v) {
  const rec = c.rec;
  const r = AP.READING[v.id];
  const st = ap.standing[v.id];
  const acts = (rec.readings || []).filter((x) => x.id === r.id);
  const act = (action, reason = "") => kit.change(c, ctx, () => noteReading(rec, r.id, action, reason, nowMs()));
  const rel = AP.relationsOf(r.id);
  const words = (id) => rec.findings[id]?.words;
  const rejecting = ui.reject[r.id];
  return h("article.desk-card", { "data-k": `dk-card:${r.id}` },
    h("header", h("b", formulaName(r)), " ", h("span.tag", T(AP.APPROACHES[r.approach])),
      h("span.tag.muted", r.principle === "recorded" ? T("原书所载治则") : T("归纳（非原文）")),
      h("span.desk-score", { title: T("S = (M − 1.5X) / (M + X + U + D)：支持、被否认的要点、未知、其余否认，按原文标注的权重") },
        v.sparse ? T("证据太少，不排序") : fill(T("匹配 {0}"), num(v.S ?? 0, 2)))),
    sourceLine(ctx, r),
    // 1 · why it was retrieved
    h("p.small", h("span.lb", T("为何检索到：")), joined(v.via.map((x) => ROUTE()[x]))),
    v.support.length ? h("ul.small.desk-why", ...v.support.map((f) => h("li", name(f.id), words(f.id) ? [" · ", T("患者"), "「", words(f.id), "」"] : null,
      " ↔ ", T("原文"), "「", f.words, "」"))) : null,
    v.unknown.some((f) => f.key) ? h("p.small", h("span.lb", T("待问（要点）：")), joined(v.unknown.filter((f) => f.key).map((f) => name(f.id)))) : null,
    v.denied.length ? h("p.small.muted", fill(T("已否认（非要点，不扣分）：{0}"), joined(v.denied.map((f) => name(f.id))))) : null,
    // 3 · what differs: versions the source records, a copy, a same-name formula, a modification
    (r.notes || []).length || rel.length ? fold(".small", ui.open, `v:${r.id}`, false, T("比较版本"),
      ...(r.notes || []).map((n) => h("p", T("原书所记异文："), quote(n))),
      ...rel.map((x) => h("p", h("b", x.verify ? T("待核材料") : formulaName(AP.READING[x.other])), " · ", x.verify ? sourceVerify(x.other) : sourceText(AP.READING[x.other]), " — ", T(x.zh),
        x.onlyHere.length || x.onlyThere.length ? h("span", h("br"), fill(T("本方独有：{0}；彼方独有：{1}"), joined(x.onlyHere) || "—", joined(x.onlyThere) || "—")) : null))) : null,
    // 2 · who, and in what setting — the case's later course on request only (never an input)
    r.outcome ? fold(".small", ui.open, `o:${r.id}`, false, T("后续（医案所载结局，不参与排序）"), quote(r.outcome)) : null,
    // 4 · may it enter today's plan
    st ? h("p.small", h("span.lb", T("今日可否用：")), h("span.tag", { class: st.standing === "optional" ? "ok" : "warn" }, STANDING()[st.standing]), " ",
      T("相关度不能解除任何禁用或暂缓。")) : null,
    st ? problemList(st.problems.filter((p) => p.sev !== "info")) : null,
    // 5 · what the clinician did with it
    acts.length ? h("p.small", h("span.lb", T("你的处理：")), joined(acts.map((a) => `${ACT()[a.action]}${a.reason ? `（${a.reason}）` : ""}`))) : null,
    h("div.row.desk-acts",
      h("button.linkish.small", { type: "button", "data-k": `dk-read:${r.id}`, on: { click: () => ctx.openPassage(r.pid, r.quote) } }, T("读原文")),
      h("button.linkish.small", { type: "button", "data-k": `dk-save:${r.id}`, on: { click: () => act("saved") } }, T("保存出处")),
      v.unknown.some((f) => f.key) ? h("button.linkish.small", { type: "button", "data-k": `dk-askit:${r.id}`, on: { click: () => act("asked", v.unknown.filter((f) => f.key).map((f) => f.id).join(",")) } }, T("加入问题")) : null,
      h("button.linkish.small", { type: "button", "data-k": `dk-no:${r.id}`, on: { click: () => { ui.reject[r.id] = rejecting === undefined ? "" : undefined; ctx.redraw(); } } }, T("不采用…"))),
    rejecting !== undefined ? h("div.row", h("input", { type: "text", maxlength: 200, value: rejecting, placeholder: T("为什么不采用（必填）"), "aria-label": T("为什么不采用（必填）"),
      "data-k": `dk-why:${r.id}`, on: { input: (e) => { ui.reject[r.id] = e.target.value; } } }),
      h("button.btn.secondary.small", { type: "button", "data-k": `dk-reject:${r.id}`, on: { click: () => {
        const why = String(ui.reject[r.id] || "").trim();
        if (!why) return ctx.toast(T("请写明理由"), "err", 3000);
        if (!kit.admit(ctx, why)) return;
        delete ui.reject[r.id];
        act("rejected", why);
      } } }, T("记录"))) : null);
}

const sourceText = (r) => [T(r.era), bookName(r.book), r.place ? T(r.place) : "", r.page || "", T(r.edition), r.who ? personName(r.who) : ""].filter(Boolean).join(" · ");
const sourceVerify = (id) => { const v = AP.TO_VERIFY.find((x) => x.id === id); return v ? [T(v.era), bookName(v.book)].join(" · ") : id; };
function sourceLine(ctx, r) {
  return h("p.small.desk-src", h("span.muted", sourceText(r), " "),
    h("button.linkish", { type: "button", "data-k": `dk-q-src:${r.id}`, on: { click: () => ctx.openPassage(r.pid, r.quote) } }, quote(r.quote)));
}

/** "Check my proposed formula": the version first, then support, conflicts, what is missing, the alternatives, today's review.  */
function checkCard(c, s, ctx, kit, ui) {
  const rec = c.rec;
  const versions = ui.formula ? AP.versionsOf(ui.formula) : null;
  const pick = ui.version || (versions && versions.readings.length === 1 && !versions.verify.length ? versions.readings[0] : "");
  const res = pick ? AP.checkFormula(rec, s, pick, { records: c.list, now: nowMs() }) : null;
  return fold(".desk-check", ui.open, "check", false, T("核对我的拟用方"),
    h("div.row", h("input", { type: "text", maxlength: 40, value: ui.formula, placeholder: T("方名，如：独活寄生汤"), "aria-label": T("方名"), "data-k": "dk-formula",
      on: { change: (e) => { ui.formula = e.target.value.trim(); ui.version = ""; ctx.redraw(); } } })),
    versions && !versions.readings.length && !versions.products.length
      ? h("p.small.muted", versions.verify.length ? T("只有待核材料：本地语料未见原文，不能核对。") : T("表中没有此方：请按机构流程核对。")) : null,
    ...(versions?.products || []).map((product) => {
      const r = trial(rec, s.states, product, s.knowledge?.expired ? s.knowledge.lapsed?.[0]?.by || "lapsed" : "");
      return h("div.desk-checked", h("p.small", h("b", medName({ product, name: "" })), " · ", T("没有可比的历代原文：只核对今日能否用")),
        h("p.small", h("span.lb", T("今日可否用：")), h("span.tag", { class: r.standing === "optional" ? "ok" : "warn" }, STANDING()[r.standing])),
        problemList(r.problems.filter((x) => x.sev !== "info")));
    }),
    versions && (versions.readings.length > 1 || versions.verify.length) ? h("div", h("p.small", T("先确定版本：")),
      h("div.chips", ...versions.readings.map((id) => kit.chip(sourceText(AP.READING[id]), pick === id, () => { ui.version = id; ctx.redraw(); }, `dk-ver:${id}`)),
        ...versions.verify.map((id) => h("button.chip", { type: "button", disabled: true, title: T(AP.TO_VERIFY.find((x) => x.id === id)?.note || "") }, sourceVerify(id), " · ", T("待核材料"))))) : null,
    res ? h("div.desk-checked",
      res.closed ? h("p.warn.small", T("常规方案暂停：先处理安全问题。")) : null,
      h("p.small", h("span.lb", T("与本例相合：")), joined(res.support.map((f) => name(f.id))) || "—"),
      res.against.length ? h("p.small.warn", h("span.lb", T("与本例相悖：")), joined(res.against.map(name))) : null,
      res.missing.length ? h("p.small", h("span.lb", T("关键缺失：")), joined(res.missing.map(name))) : null,
      h("p.small", h("span.lb", T("匹配：")), res.sparse ? T("证据太少，不排序") : num(res.S ?? 0, 2)),
      res.others.length ? h("p.small", h("span.lb", T("其他思路：")), joined(res.others.map((o) => `${T(AP.APPROACHES[o.approach])}（${formulaName(AP.READING[o.id])} ${num(o.S ?? 0, 2)}）`))) : null,
      h("p.small", h("span.lb", T("今日可否用：")), h("span.tag", { class: res.review.standing === "optional" ? "ok" : "warn" }, STANDING()[res.review.standing])),
      problemList(res.review.problems.filter((p) => p.sev !== "info")),
      h("button.linkish.small", { type: "button", "data-k": "dk-checked", on: { click: () => kit.change(c, ctx, () => noteReading(rec, res.id, "checked", "", nowMs())) } }, T("记入：已核对"))) : null);
}

/** The readings by era: a reading list, never a ranking.  */
function chronologyTable(ctx, ui) {
  const note = (x) => (x.verify ? T(AP.TO_VERIFY.find((v) => v.id === x.id)?.note || "") : T(AP.READING[x.id].kind === "case" ? "医案（初诊所见）" : "方书"));
  const open = (x) => h("button.linkish", { type: "button", "data-k": `dk-ch:${x.id}`, on: { click: () => ctx.openPassage(AP.READING[x.id].pid, AP.READING[x.id].quote) } }, x.formula);
  const rows = AP.chronology().map((x) => h("tr", h("td", T(x.era)), h("td", bookName(x.book)), h("td", x.verify ? x.formula : open(x)), h("td.small", note(x))));
  return fold(".desk-chrono", ui.open, "chrono", false, T("按朝代阅读（顺序不代表疗效高低）"),
    h("div.table-wrap", h("table.clinic-table.compact",
      h("thead", h("tr", ...[T("朝代"), T("出处"), T("方"), T("说明")].map((x) => h("th", x)))),
      h("tbody", ...rows))));
}

// ------------------------------------------------------------------ ③ record today's decision

function recordPanel(c, s, ctx, kit, parts, ui) {
  const rec = c.rec;
  const out = [h("h3", T("③ 记录今日决定"))];
  const acts = rec.readings || [];
  out.push(acts.length ? h("ul.small.desk-acts-list", ...acts.slice(-12).map((a) => h("li", h("b", formulaName(AP.READING[a.id] || { formula: a.id })), " · ", ACT()[a.action],
    a.action === "asked" ? `：${joined(a.reason.split(",").filter(Boolean).map(name))}` : a.reason ? `：${a.reason}` : ""))) : h("p.small.muted", T("保存的出处、加入的问题、不采用的理由记在这里。")));
  // the questions added from the cards, still unanswered
  const asked = [...new Set(acts.filter((a) => a.action === "asked").flatMap((a) => a.reason.split(",").filter(Boolean)))].filter((id) => (s.states[id] || "unknown") === "unknown");
  if (asked.length) out.push(h("div.desk-asked", h("p.small", h("span.lb", T("加入的问题："))), ...asked.map((id) => kit.answer(c, ctx, id))));
  if (!frozen(rec)) {
    out.push(h("p.small.muted", T("历代方剂不会预先勾选；历史用量不进入计划。")), parts.plan(c, ctx, kit));
    return out;
  }
  if (rec.plan.silent) { out.push(h("p.muted", T("静默模式：本次的建议已计算并记录，但不显示。"))); return [...out, ...parts.decisionStep(c, s, ctx, kit).filter(Boolean)]; }
  if (kit.recordShown(rec, s, nowMs())) kit.persist(c, ctx, false);
  const rx = recommend(rec, s);
  const draft = draftPlan(rec, s, rx);
  out.push(parts.planCard(c, s, ctx, kit, draft, rx), ...parts.ask(c, s, ctx, kit, rx, draft), ...parts.decisionStep(c, s, ctx, kit).filter(Boolean));
  if (rec.decision) out.push(followupCard(c, ctx, kit));
  return out;
}

// ------------------------------------------------------------------ the follow-up (the desk, the form and a consultation alike)

/**
 * The follow-up as a card: the red flags asked again (one click when none), what the patient says they took or bought
 * (a product the tables cannot name kept in their words, to verify), each signed medicine's actual use, the goal and its
 * measure, then the four-line note to confirm.  @param {any} c @param {any} ctx @param {any} kit
 */
export function followupCard(c, ctx, kit) {
  const rec = c.rec;
  if (!rec.decision) return null;
  const f = (c.dfu ||= {})[rec.id] ||= { outcome: "", goal: "", before: "", after: "", uses: {}, adverse: "", next: "", owner: "", flags: [], screened: false, words: "", bought: null };
  const stateNow = FU.followState(rec, nowMs());
  const n = (v) => { const x = Number(v); return v === "" || v === null || !Number.isFinite(x) || x < 0 || x > 100000 ? null : x; };
  const fu = { outcome: f.outcome, goal: f.goal, before: n(f.before), after: n(f.after),
    meds: FU.toAsk(rec).map((m) => ({ id: m.id, use: f.uses[m.id] || "unknown" })), adverse: f.adverse.trim(), next: f.next, owner: f.owner.trim(), screened: f.screened, flags: [...f.flags] };
  const lines = FU.fourLines(rec, fu, { flagName: findingName, names: medName, goalName });
  const recorded = rec.followups.some((x) => x.at >= /** @type {any} */ (rec.decision).at);
  const ids = FU.recheckIds(rec);
  const flagChip = (id) => kit.chip(findingName(id), f.flags.includes(id), () => { f.flags = f.flags.includes(id) ? f.flags.filter((x) => x !== id) : [...f.flags, id]; f.screened = true; ctx.redraw(); }, `fc-flag:${id}`);
  return h("section.desk-fu",
    h("h4", T("随访")),
    stateNow === "missing" ? h("p.warn.small", icon("warn", "sm"), " ", T("随访缺失：已过复评日期而未随访——这不等于无效。")) : null,
    ...rec.followups.map((x) => h("div.desk-fu-done", h("p.small", h("b", x.on || when(x.at)), " · ", OUTCOME()[x.outcome]),
      ...(x.summary || []).map((l) => h("p.small", l)))),
    recorded && !f.again ? h("div.row", h("button.btn.secondary.small", { type: "button", "data-k": "fc-again", on: { click: () => { f.again = true; ctx.redraw(); } } }, T("再记录一次随访")),
      h("button.btn.secondary.small", { type: "button", "data-k": "fc-next-visit", on: { click: () => kit.openNext(c, ctx) } }, icon("plus", "sm"), T("下一次就诊"))) : h("div.desk-fu-new",
      h("p.small", h("span.lb", T("1 红旗征象复查（自上次就诊以来）"))),
      h("div.row", h("button.btn.secondary.small", { type: "button", "data-k": "fc-none", class: f.screened && !f.flags.length ? "on" : "", on: { click: () => { f.flags = []; f.screened = true; ctx.redraw(); } } }, T("以下均无")),
        h("button.linkish.small", { type: "button", "data-k": "fc-flags", on: { click: () => { f.more = !f.more; ctx.redraw(); } } }, f.more ? T("收起") : T("逐项"))),
      f.more || f.flags.length ? h("div.chips", ...ids.map(flagChip)) : null,
      f.flags.length ? h("div.row", h("p.warn.small", icon("warn", "sm"), " ", T("有新的危险信号：请开始下一次就诊，先按急症评估。")),
        h("button.btn.small", { type: "button", "data-k": "fc-urgent-visit", on: { click: () => kit.openNext(c, ctx) } }, icon("plus", "sm"), T("下一次就诊"))) : null,
      h("p.small", h("span.lb", T("2 患者怎么说（用药与自购药）"))),
      h("textarea", { rows: 2, maxlength: 2000, value: f.words, placeholder: T("如：腹胀好多了，这周自己买了一种胃药"), "aria-label": T("患者怎么说（用药与自购药）"), "data-k": "fc-words",
        on: { input: (e) => { f.words = e.target.value; } } }, f.words),
      h("div.row", h("button.btn.secondary.small", { type: "button", "data-k": "fc-read", on: { click: () => { if (!f.words.trim() || !kit.admit(ctx, f.words)) return; f.bought = FU.boughtIn(f.words); ctx.redraw(); } } }, T("读取"))),
      f.bought ? (f.bought.length ? h("ul.small", ...f.bought.map((b, i) => {
        const signed = b.use ? FU.toAsk(rec).find((m) => m.product === b.product) : null;
        return h("li", "「", b.words, "」 ", b.product ? medName({ product: b.product, name: "" }) : h("span.tag.warn", T("名称不明：保留原话，待核实")), " ",
          b.use ? (signed ? h("button.linkish.small", { type: "button", "data-k": `fc-use-as:${i}`, on: { click: () => { f.uses[signed.id] = b.use; f.bought = f.bought.filter((x) => x !== b); ctx.redraw(); } } },
            fill(T("记为：{0}"), T(FU.USE_ZH[b.use]))) : h("span.muted", T("未在用：不加入用药")))
          : h("button.linkish.small", { type: "button", "data-k": `fc-add:${i}`, on: { click: () => { if (!f.bought?.includes(b)) return; f.bought = f.bought.filter((x) => x !== b); kit.change(c, ctx, () => FU.addBought(rec, b, `m${Date.now().toString(36)}${i}`, nowMs())); } } },
            T("加入用药（自行使用）")));
      })) : h("p.small.muted", T("没有读到自行用药。"))) : null,
      FU.toAsk(rec).length ? h("div", h("p.small", h("span.lb", T("3 实际使用"))), ...FU.toAsk(rec).map((m) => h("div.clinic-answer", h("span", medName(m)),
        kit.seg(Object.entries(FU.USE_ZH).map(([k, zh]) => [k, T(zh)]), f.uses[m.id] || "", (v) => { f.uses[m.id] = v; ctx.redraw(); }, `fc-use:${m.id}`, medName(m))))) : null,
      h("p.small", h("span.lb", T("4 目标与变化"))),
      h("div.cg-row",
        kit.field(T("目标（可写可比的指标）"), h("input", { type: "text", maxlength: 200, value: f.goal, placeholder: rec.consult ? T("如：餐后腹胀（天/周）") : T("如：步行距离（米）"), "data-k": "fc-goal",
          on: { change: (e) => { if (!e.target.value.trim() || kit.admit(ctx, e.target.value)) { f.goal = e.target.value.trim(); ctx.redraw(); } } } })),
        kit.field(T("上次"), h("input", { type: "number", min: 0, max: 100000, value: f.before, "data-k": "fc-before", on: { change: (e) => { f.before = e.target.value; ctx.redraw(); } } })),
        kit.field(T("本次"), h("input", { type: "number", min: 0, max: 100000, value: f.after, "data-k": "fc-after", on: { change: (e) => { f.after = e.target.value; ctx.redraw(); } } }))),
      kit.group(T("结局"), kit.seg(Object.entries(OUTCOME()), f.outcome, (v) => { f.outcome = v; ctx.redraw(); }, "fc-outcome", T("结局"))),
      kit.field(T("不适或不良反应"), h("input", { type: "text", maxlength: 200, value: f.adverse, "data-k": "fc-adverse", on: { change: (e) => { if (!e.target.value.trim() || kit.admit(ctx, e.target.value)) { f.adverse = e.target.value; ctx.redraw(); } } } })),
      h("div.cg-row",
        kit.field(T("下次复诊"), h("input", { type: "date", value: f.next, "data-k": "fc-next", on: { change: (e) => { f.next = e.target.value; ctx.redraw(); } } })),
        kit.field(T("负责人（角色，不填姓名）"), h("input", { type: "text", maxlength: 20, value: f.owner, placeholder: T("如：主治医师"), "data-k": "fc-owner",
          on: { change: (e) => { if (!e.target.value.trim() || kit.admit(ctx, e.target.value)) { f.owner = e.target.value; ctx.redraw(); } } } }))),
      h("div.desk-note", h("p.small", h("span.lb", T("四行随访记录（请核对后确认）"))), ...lines.map((l) => h("p.small", said(l)))),
      h("div.row", h("button.btn", { type: "button", "data-k": "fc-confirm", disabled: !FU.confirmable(fu), on: { click: () => {
        // recorded once, however quickly pressed again: only from the form this button was drawn with (a redraw makes a new one)
        if (c.dfu[rec.id] !== f || !FU.confirmable(fu)) return;
        const note = { outcome: /** @type {any} */ (fu.outcome), goal: fu.goal.slice(0, 200), before: fu.before, after: fu.after, meds: fu.meds, adverse: fu.adverse.slice(0, 200),
          next: fu.next, owner: fu.owner.slice(0, 20), screened: true, flags: fu.flags, summary: lines.map(said).map((l) => l.slice(0, 400)) };
        // one visit, one entry: the form's measures recorded today are taken further, not doubled
        const on = today();
        const same = rec.followups.findIndex((x) => x.at >= /** @type {any} */ (rec.decision).at && x.on === on && !x.summary);
        const trialRec = structuredClone(rec);
        if (same >= 0) Object.assign(trialRec.followups[same], note);
        else trialRec.followups.push({ on, walk: null, pain: null, used: [], done: [], note: "", ...note, at: nowMs() });
        if (validate(trialRec).length) return ctx.toast(T("随访记录超出可保存的范围：请缩短后再确认"), "err", 5000); // never a record the page cannot read back
        delete c.dfu[rec.id];
        kit.change(c, ctx, () => (same >= 0 ? amendFollowUp(rec, same, note, nowMs()) : addFollowUp(rec, { on, walk: null, pain: null, used: [], done: [], note: "", ...note }, nowMs())));
      } } }, icon("check", "sm"), T("确认并记录随访"))),
      FU.confirmable(fu) ? null : h("p.small.muted", T("需要：结局、红旗征象复查、下次复诊日期与负责人。"))));
}
