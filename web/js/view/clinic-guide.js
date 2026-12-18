// TaoClin · 临床决策支持 as a conversation (docs/clinic.md, the guided mode): one column in which the workspace asks and
// the clinician answers by clicking — the patient's age, sex and BMI; the symptoms and signs, clicked to select (or, with
// an approved assistant, told in their own words and confirmed item by item); the urgent questions first, then the one
// or two that would most change care; the goals and medicines; then the clinician's own plan, frozen before anything is
// suggested.  After the freeze: what needs attention now, what might have been missed, the prescriptions and formulas a
// physician may click to select (never a prescription, never an amount), the cases worth reading, whether everything can
// be used together, and the decision to sign.  The same record, the same engine and the same checks as the form
// (view/clinic.js passes its parts as `kit`); the form stays one click away.

import { screenBody, vitals } from "./clinic-consult.js";
import { deskView } from "./clinic-desk.js";
import { kneeAgent } from "./clinic-agent.js";
import { WHY } from "../clinic/gate.js";
import { h, icon, storage, uid } from "../util.js";
import { T } from "../i18n.js";
import { ACTION, ACTIONS, CAUTIONS, DERIVED, DO_NOT, FINDINGS, FLAGS, GOALS, INGREDIENTS, PATTERNS, PRODUCT, PRODUCTS, QUESTIONS, REVIEW_BY, SECTIONS, URGENT } from "../clinic/knowledge.js";
import { changedSince, checkMed, freeze, frozen, log, setFinding, setMeasure } from "../clinic/record.js";
import { ROLES, roleName } from "../clinic/exports.js";
import { foodHerbs, medFrom } from "../clinic/medication.js";
import { recommend } from "../clinic/recommend.js";
import { draftPlan } from "../clinic/plan.js";
import { explainContext, explainMessages, intakeMessages, offListName, parseExplain, parseIntake } from "../clinic/agent.js";
import { ClinicModelError, approvable, approve, approvedProvider, askClinicalModel, clinicalProvider, prepare, revoke, siteModel, siteModelOff, useSiteModel } from "../clinic-model.js";
import { actionName, bookName, coverageText, fill, findingName, goalName, historicalName, ingredientName, joined, medName, message, num, personName,
  refsText, ruleOf, when } from "../clinic/labels.js";

const nowMs = () => Date.now();
export const bot = (...children) => h("div.cg-msg.bot", h("div.cg-bubble", ...children));
export const me = (...children) => h("div.cg-msg.me", h("div.cg-bubble", ...children));
const STANDING = () => ({ optional: T("可选用"), pending: T("暂缓"), prohibited: T("禁用") });
const TIER = () => ({ required: T("必需"), optional: T("可选"), pending: T("暂缓"), prohibited: T("禁用"), suppressed: T("已暂停") });
const SEV = () => ({ block: T("禁止"), hold: T("暂缓"), caution: T("注意"), info: T("提示") });
const UNRESOLVED = () => ({ urgent: T("急症优先：暂不列出方剂与病例。"), few: T("四诊信息太少，暂不判断。"), clash: T("寒热证据并存，暂不判断。"),
  none: T("没有得到支持的证型。"), pending: T(WHY.pending), screen: T(WHY.screen), child: T(WHY.child), age: T(WHY.age) });
const CASE_OUTCOME = () => ({ recovered: T("记载痊愈"), died: T("记载死亡"), unknown: T("结局未记载") });
const MODEL_ERROR = () => ({ not_approved: T("AI 助手未启用：登录后自动使用 Tao-R1，或启用机构批准的模型。"), relay: T("道乃久默认服务只以 Tao-R1 用于病例。"),
  insecure: T("模型地址不安全：只接受 HTTPS 或本机上的模型。"), identifiers: T("含有身份信息：未发送。") });

/** The conversation for an encounter.  @param {any} c S.clinic @param {any} s its support @param {any} ctx @param {any} kit view/clinic.js */
export function guideView(c, s, ctx, kit) {
  const rec = c.rec;
  const g = (c.guide ||= {})[rec.id] ||= { basics: false, symptoms: false, goals: false, meds: false };
  const isFrozen = frozen(rec);
  // the agent by default (ADR 0055): the encounter led as one conversation; the outpatient desk (TaoClin 2.0), the steps
  // and the quick mode one click away
  c.gmode ||= ((m) => (["agent", "desk", "step", "quick"].includes(m) ? m : "agent"))(storage.get(GMODE_KEY, "agent"));
  const quick = c.gmode === "quick";
  const desk = c.gmode === "desk";
  const agent = c.gmode === "agent";
  const out = [
    h("div.cg-modes", kit.seg([["agent", T("TaoClin 智能体")], ["desk", T("门诊工作台")], ["step", T("逐步")], ["quick", T("快速")]], c.gmode, (v) => { c.gmode = v; storage.set(GMODE_KEY, v); ctx.redraw(); }, "gm", T("视图"))),
    desk || agent ? null : isFrozen || !quick ? bot(T("我按顺序问几件事；你写下自己的计划并冻结之后，再列出可以点选的候选处方与病例。随时可以切换到完整表单。")) : null,
    desk ? null : assistant(c, ctx, kit),
    s.knowledge.expired ? h("div.cg-msg.bot.urgent", h("div.cg-bubble", { role: "alert" }, icon("warn"), h("b", fill(T("知识表已过复核期（{0}）"), s.knowledge.lapsed?.[0]?.by || REVIEW_BY)),
      h("p", T("所有建议暂缓，须重新核对来源后再用。")), h("p", T("签署前须记录人工复核（由谁、依据哪些现行来源）；交接不受影响。")))) : null,
    ...s.urgent.met.map((u) => {
      const x = ruleOf(u.id);
      return h("div.cg-msg.bot.urgent", h("div.cg-bubble", { role: "alert" }, icon("warn"), h("b", T(x.zh)), h("p", T(x.act)),
        h("p.muted", T("常规建议已暂停。请在「决策」中记录交接。"))));
    }),
    ...kit.gateNotes(s),
  ];
  if (agent) return wrap([...out, kneeAgent(c, s, ctx, kit, { basicsRow, screenBody, plan, planCard, decisionStep })]);
  if (desk) return wrap([...out, deskView(c, s, ctx, kit, { basicsRow, screenStep, medsEditor, plan, planCard, ask, decisionStep })]);
  // the quick mode: the basics and the symptoms on one screen, then a recommended plan
  if (quick && !isFrozen) return wrap([...out, ...quickScreen(c, s, ctx, kit)]);
  out.push(...basics(c, ctx, kit, g));
  if (!g.basics && !isFrozen) return wrap(out);
  out.push(...screenStep(c, s, ctx, kit));
  out.push(...symptoms(c, s, ctx, kit, g));
  if (!g.symptoms && !isFrozen) return wrap(out);
  if (!isFrozen) out.push(...questions(c, s, ctx, kit));
  // after a quick freeze, the steps it skipped are not shown empty
  const skipped = isFrozen && rec.audit.some((a) => a.what === "quick");
  if (!(skipped && !rec.goals.length)) out.push(...goals(c, ctx, kit, g));
  if (!g.goals && !isFrozen) return wrap(out);
  if (!(skipped && !rec.meds.some((m) => m.status !== "stopped"))) out.push(...medicines(c, ctx, kit, g));
  if (!g.meds && !isFrozen) return wrap(out);
  if (!isFrozen) { out.push(plan(c, ctx, kit)); return wrap(out); }

  // the plan as frozen (or none, in the quick mode), then the recommended plan and what the support says
  const wasQuick = rec.audit.some((a) => a.what === "quick");
  out.push(wasQuick ? me(T("快速模式：未先写初始计划"), h("small.muted", ` · ${fill(T("冻结于 {0}"), when(rec.plan.frozen))}`))
    : me(h("span.lb", T("我的初始计划：")), joined(rec.plan.actions.map(actionName)) || T("（空）"), h("small.muted", ` · ${fill(T("冻结于 {0}"), when(rec.plan.frozen))}`)));
  if (rec.plan.silent) out.push(bot(T("静默模式：本次的建议已计算并记录，但不显示。")));
  else {
    if (kit.recordShown(rec, s, nowMs())) kit.persist(c, ctx, false);
    const rx = recommend(rec, s);
    const draft = draftPlan(rec, s, rx);
    out.push(planCard(c, s, ctx, kit, draft, rx), ...ask(c, s, ctx, kit, rx, draft));
    const details = [attention(s), ...questions(c, s, ctx, kit), missed(c, s, ctx, kit), bot(prescriptionsPanel(c, s, ctx, kit, rx)), bot(casesPick(c, ctx, rx)), bot(together(c, s))];
    // after the quick mode, the grounds stay folded; the questions an urgent rule still asks do not
    out.push(...(wasQuick ? [...questions(c, s, ctx, kit).filter((x) => x.classList.contains("pending")),
      h("details.cg-details", { open: Boolean(c.detailsOpen?.[rec.id]), on: { toggle: (e) => { (c.detailsOpen ||= {})[rec.id] = e.target.open; } } },
        h("summary", T("详细依据")), ...details)] : details));
  }
  out.push(...decisionStep(c, s, ctx, kit));
  return wrap(out);
}

const wrap = (items) => h("div.clinic-guide", ...items.filter(Boolean));
/** What the medication review says of a candidate, each with its severity.  */
export const problemList = (list) => (list.length ? h("ul.small.cg-problems", ...list.map((p) => h("li", { class: `sev-${p.sev}` }, h("span.sev", SEV()[p.sev]), " ", message(p.zh, p.args)))) : null);
/** A formula's cautions, less what the review already reports for this patient (said once, by the review).  */
const cautionsOf = (f) => f.cautions.filter((k) => !f.problems.some((q) => q.id === k || q.id.startsWith(`${k}_`))).map((k) => h("p.warn.small", icon("warn", "sm"), " ", T(CAUTIONS[k])));
/** Reasons run together in the page's punctuation.  @param {string[]} xs */
const semi = (xs) => (xs.length ? xs.reduce((a, b) => fill(T("{0}；{1}"), a, b)) : "");
const GMODE_KEY = "tc.clinic.gmode";
const quote = (text) => h("q.clinic-quote", { lang: "zh-Hant" }, text);
const tidy = (/** @type {string} */ t) => t.replace(/[\s\u3000]+/g, " ").trim();

/** The amounts a formula's source records: history in old units, never a modern dose; a click opens the passage.  */
function dosage(ctx, f) {
  if (!f.dosage?.length) return null;
  return h("div.cg-dose",
    h("p.small", h("span.lb", T("原书用量（历史记录；古今度量不同，不可直接换算为现代剂量）："))),
    h("p.small", h("button.linkish", { type: "button", "data-k": `dose:${f.id}`, on: { click: () => ctx.openPassage(f.dosage[0][0], null) } },
      quote(f.dosage.map(([, t]) => tidy(t)).join(" ")))));
}

/** The treatment a historical case records, with its amounts, as the passage has it.  */
const regimen = (x) => (x.regimen ? h("p.small", h("span.lb", T("原书所载治法与用量：")), quote(x.regimen)) : null);

/** The findings the quick mode offers first, by section; the rest on request. */
const QUICK = [
  ["症状与部位", ["activity_pain", "swelling", "bilateral", "night_pain", "giving_way", "locking"]],
  ["病程与诱因", ["chronic", "recurrent", "sudden_onset", "recent_trauma", "morning_stiff_long", "worse_cold", "worse_damp", "migratory"]],
  ["功能", ["walk_difficulty", "stairs_difficulty", "falls"]],
  ["中医四诊（单独判断）", ["fixed_pain", "heaviness", "fatigue_poor_appetite", "deficiency_heat", "tongue_pale", "tongue_red_yellow", "tongue_greasy",
    "pulse_tight", "pulse_slippery", "pulse_rapid"]],
  ["危险信号", ["hot_joint", "fever", "cannot_bear_weight", "calf_swelling", "weight_loss"]],
  ["合并症与背景", ["oa_established", "hypertension", "ckd", "gi_bleed_history", "cv_disease", "allergy_nsaid", "pregnancy", "meds_reconciled"]],
];

/**
 * The quick mode before the plan is frozen: the basics and the symptoms on one screen (the most telling first, all on
 * request), an urgent rule not yet ruled out answered in place, then the recommended plan — the initial plan frozen empty,
 * and the audit saying so.
 */
function quickScreen(c, s, ctx, kit) {
  const rec = c.rec, st = s.states;
  const q = (c.qs ||= {})[rec.id] ||= { more: false };
  const toggle = (id) => kit.change(c, ctx, () => setFinding(rec, id, st[id] === "present" ? "unknown" : "present", nowMs()));
  const chipFor = (id) => h("button.chip", { type: "button", class: st[id] === "present" ? "on" : st[id] === "absent" ? "no" : "", "aria-pressed": String(st[id] === "present"),
    "data-k": `sym:${id}`, on: { click: () => toggle(id) } }, findingName(id));
  const first = new Set(QUICK.flatMap(([, ids]) => ids));
  const rest = SECTIONS.map(([sec, zh]) => [zh, FINDINGS.filter((f) => f.section === sec && !first.has(f.id) && !DERIVED.includes(f.id)).map((f) => f.id)]).filter(([, ids]) => ids.length);
  const pending = s.urgent.met.length ? [] : s.urgent.pending;
  return [
    bot(h("p.cg-q", T("快速模式：填写基本信息、点选症状，然后生成推荐方案。")),
      basicsRow(c, ctx, kit),
      ...QUICK.map(([label, ids]) => h("div.cg-sec", h("span.lb", T(label)), h("div.chips", ...ids.map(chipFor)))),
      h("button.linkish.small", { type: "button", "data-k": "q-more", on: { click: () => { q.more = !q.more; ctx.redraw(); } } }, q.more ? T("收起") : T("更多症状")),
      ...(q.more ? rest.map(([label, ids]) => h("div.cg-sec", h("span.lb", T(label)), h("div.chips", ...ids.map(chipFor)))) : []),
      h("div.cg-sec", h("span.lb", T("正在用或拟用哪些药物（含中成药、外用药、保健品与药膳）？")), ...medsEditor(c, ctx, kit)),
      intake(c, ctx, kit)),
    ...screenStep(c, s, ctx, kit),
    ...pending.map((u) => {
      const x = ruleOf(u.id);
      return h("div.cg-msg.bot.pending", h("div.cg-bubble", icon("warn", "sm"), h("b", fill(T("尚未排除：{0}"), T(x.zh))), h("p.muted", T("请先回答：")),
        ...u.waits.map((id) => kit.answer(c, ctx, id))));
    }),
    // the questions worth most, and what the clinical diagnosis waits on: not required, but the plan is fuller for them
    (() => {
      const ids = [...new Set([...(s.oa.criteria === "maybe" ? s.oa.criteriaWaits : []), ...s.questions.filter((x) => !x.urgent).flatMap((x) => x.findings)])].slice(0, 4);
      return ids.length && !pending.length ? bot(h("p.small", h("b", T("关键问题（回答后方案更完整）"))), ...ids.map((id) => kit.answer(c, ctx, id))) : null;
    })(),
    // a plan written before (in the steps or the form) is frozen as it is: the quick mode records "no plan" only when there was none
    rec.plan.actions.length ? me(h("span.lb", T("我的初始计划：")), joined(rec.plan.actions.map(actionName))) : null,
    bot(pending.length ? h("p.warn.small", T("请先回答急症问题。")) : null,
      h("button.btn", { type: "button", "data-k": "q-generate", disabled: pending.length > 0, on: { click: () => kit.freezeQuick(c, ctx) } },
        icon("sparkle", "sm"), T("生成推荐方案"))),
  ];
}

/**
 * The recommended plan (clinic/plan.js) as a card: each part ticked to keep — as already decided where it was (a verdict
 * given, or an adoption), ticked otherwise — and adopted in one click into the decision's draft (its reminders accepted or
 * not by the ticks, a verdict already given kept, its medicine and formula proposed, what is unticked taken back), then
 * signed below.  It says when the draft and the decision agree; when a new fact changes the plan, the change shows, to
 * adopt again.  Nothing routine while an urgent rule is met, or not yet ruled out.
 */
function planCard(c, s, ctx, kit, draft, rx) {
  const rec = c.rec;
  const ui = (c.plans ||= {})[rec.id] ||= { tick: {} };
  const card = (...xs) => h("div.cg-msg.bot.plan", h("div.cg-bubble", ...xs));
  if (draft.urgent) return card(h("b", T("推荐方案")), h("p.warn", T("急症：先按急症路径处理，不生成常规方案。")));
  if (draft.why && !draft.waiting.length) return card(h("b", T("推荐方案")), h("p.warn", T(WHY[draft.why])));
  if (draft.waiting.length) {
    return card(h("b", T("推荐方案")), h("p.warn", T("请先回答急症问题。")),
      h("ul.small", ...draft.waiting.map((id) => h("li", fill(T("尚未排除：{0}"), T(ruleOf(id).zh))))));
  }
  const d = kit.decisionModel(c, s).d;
  const locked = Boolean(rec.decision && c.amend !== rec.id); // signed: nothing more is adopted
  const f = draft.formula;
  const items = [...draft.actions.map((id) => ({ key: `a:${id}`, id, product: "" })),
    ...draft.products.map((p) => ({ key: `p:${p.product}`, id: p.action, product: p.product })),
    ...(f ? [{ key: `f:${f.id}`, id: f.id, product: f.product }] : [])];
  const applied = (x) => (x.product ? rec.meds.some((m) => m.product === x.product && m.status !== "stopped") : d.final.has(x.id));
  // a medicine or a formula is never ticked by default: the clinician ticks it, or it is not proposed
  const ticked = (x) => ui.tick[x.key] ?? (!x.product && d.verdicts[x.id] ? d.verdicts[x.id].verdict === "accept" : d.adopted ? applied(x) : !x.product);
  const done = locked || (d.adopted && items.every((x) => ticked(x) === applied(x)));
  const box = (x, label, ...extra) => h("label.check", h("input", { type: "checkbox", checked: ticked(x), disabled: locked, "data-k": `pl:${x.key}`,
    on: { change: (e) => { ui.tick[x.key] = e.target.checked; ctx.redraw(); } } }), h("span", label), ...extra);
  const item = (key) => items.find((x) => x.key === key);
  const product = (p) => rx.drugs.find((x) => x.id === p.action)?.products.find((x) => x.id === p.product);
  return card(
    h("b", icon("sparkle", "sm"), " ", T("推荐方案（草案，由你审阅、修改与签署）")),
    h("p.small.muted", T("由规则引擎依指南路径、证型方剂与相似病例检索匹配生成；不是处方，不含现代剂量。")),
    h("h5", T("处理项目")),
    ...draft.actions.map((id) => box(item(`a:${id}`), actionName(id), id === draft.prompt ? h("span.tag", T("可能遗漏的一项")) : null)),
    draft.products.length ? [h("h5", T("首选药物")), ...draft.products.map((p) => [box(item(`p:${p.product}`), medName({ product: p.product, name: "" }), h("small.muted", ` — ${actionName(p.action)}`)),
      problemList(product(p)?.problems || [])])] : null,
    f ? [h("h5", T("方剂（依证型）")), box(item(`f:${f.id}`), medName({ product: f.product, name: "" }), h("span.tag", T(PATTERNS.find((p) => p.id === f.pattern)?.zh || f.pattern))),
      h("p.small", h("span.lb", T("组成：")), joined((PRODUCT[f.product]?.items || []).map(ingredientName))), dosage(ctx, f), ...cautionsOf(f), problemList(f.problems)] : null,
    draft.verify.length ? [h("h5", T("须先核实")), h("ul.small", ...draft.verify.map((v) => h("li", fill(T("{0}：{1}"), actionName(v.id), semi(v.reasons.map((r) => message(r.zh, r.args))))))),
      locked ? null : h("div.cg-ask", ...draft.ask.slice(0, 6).map((id) => kit.answer(c, ctx, id)))] : null,
    draft.cases.length ? [h("h5", T("参考病例")), ...draft.cases.map((x) => h("div.cg-ref", h("p.small", h("b", personName(x.card.who)), " · ", bookName(x.card.book), " · ",
      h("button.linkish", { type: "button", on: { click: () => ctx.openPassage(x.card.pid, x.card.quote) } }, quote(x.card.quote))), regimen(x.card),
      ...x.card.flags.map((fl) => h("p.warn.small", icon("warn", "sm"), " ", T(FLAGS[fl])))))] : null,
    draft.outcomes?.n ? h("p.small.muted", fill(T("相似病例 {0} 例：痊愈或好转 {1}，死亡或未愈 {2}，结局不明 {3}。参考病例只取痊愈且无伤害、无毒剧药者；其余（含失败与不良结局）见病例面板。"),
      draft.outcomes.n, draft.outcomes.recovered, draft.outcomes.other, draft.outcomes.unknown)) : null,
    f || draft.cases.length ? h("p.small.muted", T("以上为古籍原文所载，仅供学术参考；现代用量须依药典与医师判断。")) : null,
    done ? h("p.small", icon("check", "sm"), " ", T("已采用推荐方案：可在下方修改后签署。"))
      : h("button.btn", { type: "button", "data-k": "pl-adopt", on: { click: () => {
        const tick = Object.fromEntries(items.map((x) => [x.key, ticked(x)]));
        kit.adoptPlan(c, ctx, s, draft, tick);
        ui.tick = {};
        ctx.redraw();
      } } }, T("采用此方案")));
}
const next = (ctx, g, key) => h("button.btn", { type: "button", "data-k": `g-next:${key}`, on: { click: () => { g[key] = true; ctx.redraw(); } } }, T("继续"));
const edit = (ctx, g, key) => h("button.linkish.small", { type: "button", "data-k": `g-edit:${key}`, on: { click: () => { g[key] = false; ctx.redraw(); } } }, T("修改"));

// ------------------------------------------------------------------ the assistant (step 2): an approved model only

export function assistant(c, ctx, kit) {
  const settings = ctx.settings?.();
  if (!settings) return null;
  const user = ctx.user?.() ?? null;
  const p = approvedProvider(settings, user);
  if (p) {
    return h("div.cg-assistant.on", icon("sparkle", "sm"),
      h("span", fill(T("AI 助手：{0}（已批准；只用于去标识病例，不替你决策）"), `${p.label} · ${p.model}`)),
      h("button.linkish.small", { type: "button", "data-k": "ai-revoke", on: { click: () => { revoke(user); ctx.toast(T("已撤销批准")); ctx.redraw(); } } }, T("撤销批准")));
  }
  // the site's own Tao-R1 (ADR 0056): on with nothing to set up, one click off and on again; what it is sent, said here
  const site = siteModel(settings, user, { evenOff: true });
  if (site && !siteModelOff(user)) {
    return h("div.cg-assistant.on", icon("sparkle", "sm"),
      h("span", fill(T("AI 助手：{0}（道乃久默认服务，已自动启用）：只有你发送时，去标识的内容才发送给它，不保存为对话记录；不替你决策。"), site.model)),
      h("button.linkish.small", { type: "button", "data-k": "ai-site-off", on: { click: () => { useSiteModel(user, false); ctx.toast(T("AI 助手已关闭：只用本地规则。")); ctx.redraw(); } } }, T("关闭")));
  }
  if (site) {
    return h("div.cg-assistant", icon("sparkle", "sm"), h("span", T("AI 助手已关闭：只用本地规则。")),
      h("button.btn.secondary.sm", { type: "button", "data-k": "ai-site-on", on: { click: () => { useSiteModel(user, true); ctx.redraw(); } } }, fill(T("启用 {0}"), site.model)));
  }
  // one click: the model named, the confirmation in the button's words (the relay is never among them; the approval is
  // bound to the endpoint's address and model, and can be withdrawn)
  const ui = (c.ai ||= { pick: "" });
  const list = approvable(settings);
  const state = ctx.siteModel?.() || "none";
  if (!list.length) {
    // the site's own model waits on a sign-in, or is down for now; else a model of one's own institution, in the settings
    if (state === "signin") {
      return h("div.cg-assistant", icon("sparkle", "sm"), h("span", T("登录后自动使用 Tao-R1，无需设置。")), " ",
        h("button.linkish.small", { type: "button", "data-k": "ai-sign-in", on: { click: () => ctx.signIn?.() } }, T("登录")));
    }
    return h("div.cg-assistant", icon("sparkle", "sm"),
      h("span", state === "down" ? T("Tao-R1 暂时连不上：先用本地规则，稍后自动恢复。") : T("AI 助手需要机构批准的模型：请在设置中添加。")), " ",
      state === "down" ? null : h("button.linkish.small", { type: "button", on: { click: () => ctx.openSettings?.() } }, T("打开设置")));
  }
  // each named with its address; among several, which one is the clinician's to pick — never the active one by default
  const name = (y) => `${y.label} · ${y.model} · ${hostOf(y.baseUrl)}`;
  const x = list.length > 1 ? list.find((y) => y.id === ui.pick) || null : list[0];
  return h("div.cg-assistant", icon("sparkle", "sm"), h("span", T("AI 助手（可选）")),
    list.length > 1 ? kit.sel([["", T("选择模型")], ...list.map((y) => [y.id, name(y)])], x?.id || "", (v) => { ui.pick = v; ctx.redraw(); }, "ai-model", T("选择模型"))
      : h("span.muted", name(x)),
    h("button.btn.secondary.sm", { type: "button", "data-k": "ai-enable", disabled: !x, title: T("只能使用你的机构批准处理去标识临床数据的模型。启用后，你让助手处理的内容会发送到该模型，而不是 Tao-R1，每次都记入变更记录。"),
      on: { click: () => {
        if (!x) return;
        try { approve(user, x, nowMs(), settings); ctx.toast(T("已批准：只用于去标识病例")); } catch (err) { ctx.toast(MODEL_ERROR()[err.code] || String(err.message), "err", 5000); }
        ctx.redraw();
      } } }, T("启用（我确认机构已批准此模型处理去标识病例）")));
}

/** The host of an endpoint's address, as the approval names it.  @param {string} url */
function hostOf(url) {
  try { return new URL(url).host; } catch { return String(url || ""); }
}

/**
 * A request to the clinic's model, written to the audit (what for, to which host and model) once it is sent.  `turn`:
 * the clinic message it belongs to (a step's rounds share it: one message, one question of the site's own model).
 */
export async function callModel(c, ctx, kit, purpose, msg, rec = c.rec, turn = uid("ct")) {
  const settings = ctx.settings(), user = ctx.user?.() ?? null;
  const busy = (c.busy ||= {});
  const had = busy[rec.id]; // a step's own busy state outlives its requests
  busy[rec.id] = had || purpose;
  ctx.redraw();
  try {
    // once every check has passed, written to this record before anything is sent — and kept, whatever the reply and
    // whichever encounter is open by then
    const p = prepare({ settings, user, system: msg.system, text: msg.text });
    log(rec, nowMs(), "assistant", `${purpose} → ${new URL(p.baseUrl).host} · ${p.model}`);
    kit.keep(c, ctx, rec);
    const headers = p.site ? await ctx.relayHeaders?.(turn) : undefined;
    return await askClinicalModel({ settings, user, system: msg.system, text: msg.text, headers });
  } catch (err) {
    if (err instanceof ClinicModelError) ctx.toast(MODEL_ERROR()[err.code] || err.code, "err", 6000);
    else ctx.toast(fill(T("AI 助手没有回答：{0}"), String(err?.message || err).slice(0, 200)), "err", 6000);
    return null;
  } finally {
    if (!had) delete busy[rec.id];
    ctx.redraw();
  }
}

/** The case told in the clinician's words: the assistant proposes facts, the clinician confirms each.  */
function intake(c, ctx, kit) {
  const rec = c.rec;
  const settings = ctx.settings?.();
  if (!settings || !clinicalProvider(settings, ctx.user?.() ?? null)) return null;
  const st = (c.intake ||= {})[rec.id] ||= { text: "", got: null, keep: {}, resolve: {}, at: 0 };
  const busy = c.busy?.[rec.id];
  // only what is not yet recorded is offered as new; a fact the clinician recorded is never replaced unasked: what the
  // assistant says differently is shown beside the record, both statements with their times, and the clinician chooses
  // (the review's V02) — the record kept unless they take the reading
  const known = (id) => Boolean(rec.findings[id]) && rec.findings[id].state !== "unknown";
  const said = (s) => (s === "present" ? T("有") : T("无"));
  const conflicting = st.got ? st.got.findings.filter((f) => known(f.id) && rec.findings[f.id].state !== f.state) : [];
  const differs = st.got ? ["age", "sex", "bmi"].filter((k) => st.got[k] !== null && rec[k] !== null && rec[k] !== st.got[k]).map((k) => ({ age: T("年龄"), sex: T("性别"), bmi: "BMI" })[k]) : [];
  const items = st.got ? [
    ...st.got.findings.filter((f) => !known(f.id)).map((f) => [`f:${f.id}`, `${findingName(f.id)}：${f.state === "present" ? T("有") : T("无")}`]),
    ...(st.got.age !== null && rec.age === null ? [["age", fill(T("年龄 {0}"), st.got.age)]] : []),
    ...(st.got.sex && rec.sex === null ? [["sex", st.got.sex === "female" ? T("女") : T("男")]] : []),
    ...(st.got.bmi !== null && rec.bmi === null ? [["bmi", `BMI ${st.got.bmi}`]] : []),
    ...st.got.goals.filter((id) => !rec.goals.includes(id)).map((id) => [`g:${id}`, goalName(id)]),
    ...st.got.meds.filter((m) => !rec.meds.some((x) => x.product === m.product && x.status !== "stopped")).map((m) => [`m:${m.product}`, `${medName({ product: m.product, name: "" })}（${T("正在用")}）`]),
  ] : [];
  return h("div.cg-intake",
    h("p.small", icon("sparkle", "sm"), " ", T("也可以用自己的话描述，由 AI 助手提取为事实；你逐项确认后才记录。请勿写姓名、电话、证件号。")),
    h("textarea", { rows: 3, maxlength: 4000, value: st.text, "data-k": "ai-text", on: { input: (e) => { st.text = e.target.value; } } }, st.text),
    h("button.btn.secondary", { type: "button", "data-k": "ai-extract", disabled: Boolean(busy), on: { click: async () => {
      const text = st.text.trim();
      if (!text || !kit.admit(ctx, text)) return;
      const r = await callModel(c, ctx, kit, "intake", intakeMessages(text));
      if (!r) return;
      st.got = parseIntake(r.text);
      if (!st.got) { ctx.toast(T("AI 助手的回答无法读取，未记录任何内容。"), "err", 5000); return; }
      st.keep = {};
      st.resolve = {};
      st.at = nowMs();
      ctx.redraw();
    } } }, busy === "intake" ? T("助手正在处理…") : T("让助手提取")),
    st.got ? h("div.cg-confirm",
      h("p.small", h("b", T("助手提取的事实（未记录）：")), " ", T("请核对，取消不对的项目。")),
      items.length ? h("div.chips", ...items.map(([k, label]) => h("button.chip", { type: "button", class: st.keep[k] ? "on" : "", "aria-pressed": String(Boolean(st.keep[k])),
        "data-k": `ai-keep:${k}`, on: { click: () => { st.keep[k] = !st.keep[k]; ctx.redraw(); } } }, label))) : h("p.muted.small", T("没有提取到表单中的事实。")),
      conflicting.length ? h("div.cg-conflicts", h("p.small.warn", icon("warn", "sm"), " ", h("b", T("与记录不一致：请核对"))),
        ...conflicting.map((f) => h("div.cg-row.small", h("span", h("b", findingName(f.id)), " — ",
          fill(T("记录为「{0}」（{1}）；助手读出「{2}」（{3}）"), said(rec.findings[f.id].state), when(rec.findings[f.id].known), said(f.state), when(st.at || 0))),
          kit.seg([["keep", fill(T("保持「{0}」"), said(rec.findings[f.id].state))], ["take", fill(T("改为「{0}」"), said(f.state))]], st.resolve?.[f.id] || "",
            (v) => { (st.resolve ||= {})[f.id] = v; ctx.redraw(); }, `ai-cx:${f.id}`, findingName(f.id))))) : null,
      differs.length ? h("p.small.warn", fill(T("与已记录的不同，未采用：{0}"), joined(differs))) : null,
      st.got.unmatched.length ? h("p.small.muted", fill(T("没有对应项目的内容：{0}"), joined(st.got.unmatched))) : null,
      h("div.row",
        h("button.btn", { type: "button", "data-k": "ai-confirm",
          disabled: !(items.some(([k]) => st.keep[k]) || conflicting.length) || conflicting.some((f) => !st.resolve?.[f.id]),
          title: conflicting.some((f) => !st.resolve?.[f.id]) ? T("先核对与记录不一致的事实") : null, on: { click: () => kit.change(c, ctx, () => {
          // only what the clinician clicked, and only what is not yet recorded; each conflict as the clinician resolved it
          const now = nowMs(), got = st.got, keep = (k) => st.keep[k] === true && items.some(([x]) => x === k);
          let n = 0;
          for (const f of conflicting) {
            const take = st.resolve?.[f.id] === "take";
            log(rec, now, frozen(rec) ? "conflict after freeze" : "conflict",
              `${f.id}: recorded ${rec.findings[f.id].state}, the assistant read ${f.state} — ${take ? "the reading confirmed" : "the record kept"}`);
            if (take && setFinding(rec, f.id, f.state, now)) n++;
          }
          for (const f of got.findings) if (keep(`f:${f.id}`) && setFinding(rec, f.id, f.state, now)) n++;
          for (const k of ["age", "sex", "bmi"]) if (got[k] !== null && keep(k) && setMeasure(rec, k, got[k], now)) n++;
          for (const id of got.goals) if (keep(`g:${id}`) && !rec.goals.includes(id)) { rec.goals = [...rec.goals, id]; n++; }
          for (const m of got.meds) if (keep(`m:${m.product}`) && !rec.meds.some((x) => x.product === m.product && x.status !== "stopped")) {
            const med = medFrom(m.product, `m${(now + n).toString(36)}`, now);
            med.status = "current";
            rec.meds.push(med);
            n++;
          }
          log(rec, now, "assistant intake", String(n));
          c.intake[rec.id] = { text: "", got: null, keep: {}, resolve: {}, at: 0 };
        }) } }, T("记录所选")),
        h("button.btn.secondary", { type: "button", on: { click: () => { st.got = null; ctx.redraw(); } } }, T("放弃")))) : null);
}

/** Asking the assistant about what the support shows: an explanation with its sources, never a recommendation.  */
function ask(c, s, ctx, kit, rx, draft = null) {
  const rec = c.rec;
  const settings = ctx.settings?.();
  if (!settings || !clinicalProvider(settings, ctx.user?.() ?? null)) return [];
  const st = (c.asked ||= {})[rec.id] ||= { q: "", answers: [] };
  const busy = c.busy?.[rec.id];
  return [
    ...st.answers.map((a) => [me(a.q), h("div.cg-msg.bot.ai", h("div.cg-bubble",
      h("p.small.muted", icon("sparkle", "sm"), " ", fill(T("AI 解释（{0}），不是建议；以决策支持与来源为准。"), a.model)),
      a.dosed ? h("p.warn", icon("warn", "sm"), " ", T("助手的回答含有剂量，未显示：剂量由医师按说明书与药典确定。")) : h("p.cg-answer", a.text),
      a.cites.length ? h("p.small", h("span.lb", T("来源：")), a.cites.map((id) => a.sources[id] || id).join("; ")) : null,
      a.offList.length ? h("p.warn.small", icon("warn", "sm"), " ", fill(T("助手提到了决策支持没有列出的：{0}。请以决策支持与来源为准。"), joined(a.offList.map(offListName)))) : null))]).flat(),
    draft && !draft.urgent ? bot(h("button.btn.secondary", { type: "button", "data-k": "ai-plan", disabled: Boolean(busy), on: { click: async () => {
      const q = T("请说明这个推荐方案：每一项为何推荐、依据什么、还有哪些不确定。");
      const context = explainContext(rec, s, rx, draft);
      const r = await callModel(c, ctx, kit, "explain plan", explainMessages(q, context));
      if (!r) return;
      const got = parseExplain(r.text, context, rec, rx);
      if (!got.text) { ctx.toast(T("AI 助手的回答无法读取。"), "err", 5000); return; }
      st.answers.push(got.doses.length ? { q, text: "", cites: [], offList: [], dosed: true, model: `${r.label} · ${r.model}`, sources: {} }
        : { q, ...got, model: `${r.label} · ${r.model}`, sources: context.sources });
      ctx.redraw();
    } } }, icon("sparkle", "sm"), busy === "explain plan" ? T("助手正在处理…") : T("AI 说明此方案"))) : null,
    bot(h("p.small", T("可以问助手：为什么提示这一项？指南或原书怎么说？哪些还不确定？")),
      h("div.row", h("input", { type: "text", maxlength: 500, value: st.q, placeholder: T("例如：为什么提示助行器评估？"), "data-k": "ai-q", on: { input: (e) => { st.q = e.target.value; } } }),
        h("button.btn.secondary", { type: "button", "data-k": "ai-ask", disabled: Boolean(busy), on: { click: async () => {
          const q = st.q.trim();
          if (!q || !kit.admit(ctx, q)) return;
          const context = explainContext(rec, s, rx);
          const r = await callModel(c, ctx, kit, "explain", explainMessages(q, context));
          if (!r) return;
          const got = parseExplain(r.text, context, rec, rx);
          if (!got.text) { ctx.toast(T("AI 助手的回答无法读取。"), "err", 5000); return; }
          if (got.doses.length) { st.answers.push({ q, text: "", cites: [], offList: [], dosed: true, model: `${r.label} · ${r.model}`, sources: {} }); st.q = ""; ctx.redraw(); return; }
          st.answers.push({ q, ...got, model: `${r.label} · ${r.model}`, sources: context.sources });
          st.q = "";
          ctx.redraw();
        } } }, busy === "explain" ? T("助手正在处理…") : T("问助手")))),
  ];
}

// ------------------------------------------------------------------ the intake, click by click

/** Age, sex and BMI as one row of inputs.  */
export function basicsRow(c, ctx, kit) {
  const rec = c.rec;
  const set = (k, v) => kit.change(c, ctx, () => setMeasure(rec, k, v, nowMs()));
  return h("div.cg-row",
    kit.field(T("年龄"), h("input", { type: "number", min: 1, max: 119, value: rec.age ?? "", "data-k": "g-age", on: { change: (e) => set("age", e.target.value) } })),
    kit.group(T("性别"), kit.seg([["female", T("女")], ["male", T("男")]], rec.sex || "", (v) => set("sex", v), "g-sex", T("性别"))),
    kit.field(T("BMI（kg/m²）"), h("input", { type: "number", min: 10, max: 79, step: 0.1, value: rec.bmi ?? "", "data-k": "g-bmi", on: { change: (e) => set("bmi", e.target.value) } })));
}

function basics(c, ctx, kit, g) {
  const rec = c.rec;
  const q = bot(h("p.cg-q", T("患者的年龄、性别与 BMI？")));
  const summary = [rec.age !== null ? fill(T("{0}岁"), rec.age) : "", rec.sex ? (rec.sex === "female" ? T("女") : T("男")) : "",
    rec.bmi !== null ? `BMI ${num(rec.bmi, 1)}` : ""].filter(Boolean).join(" · ");
  if (g.basics || frozen(rec)) return [q, me(summary || T("未填写"), frozen(rec) ? null : edit(ctx, g, "basics"))];
  return [bot(h("p.cg-q", T("患者的年龄、性别与 BMI？")), basicsRow(c, ctx, kit), next(ctx, g, "basics"))];
}

function symptoms(c, s, ctx, kit, g) {
  const rec = c.rec, st = s.states;
  const q = T("有哪些症状与体征？");
  const shown = FINDINGS.filter((f) => !DERIVED.includes(f.id));
  if (g.symptoms || frozen(rec)) {
    const yes = shown.filter((f) => st[f.id] === "present").map((f) => findingName(f.id));
    const no = shown.filter((f) => st[f.id] === "absent").map((f) => findingName(f.id));
    return [bot(h("p.cg-q", q)), me(h("span.lb", T("有：")), joined(yes) || "—", no.length ? h("span", h("br"), h("span.lb", T("没有：")), joined(no)) : null,
      frozen(rec) ? null : edit(ctx, g, "symptoms"))];
  }
  const toggle = (id) => kit.change(c, ctx, () => setFinding(rec, id, st[id] === "present" ? "unknown" : "present", nowMs()));
  return [bot(h("p.cg-q", q),
    h("p.small.muted", T("点选存在的（再点一次取消）；没有点选的是“未知”，不会被当作没有。")),
    ...SECTIONS.map(([sec, zh]) => {
      const list = shown.filter((f) => f.section === sec);
      return list.length ? h("div.cg-sec", h("span.lb", T(zh)), h("div.chips", ...list.map((f) => h("button.chip", { type: "button",
        class: st[f.id] === "present" ? "on" : st[f.id] === "absent" ? "no" : "", "aria-pressed": String(st[f.id] === "present"), "data-k": `sym:${f.id}`,
        title: st[f.id] === "absent" ? T("已记录为无；点选改为有") : null, on: { click: () => toggle(f.id) } }, findingName(f.id))))) : null;
    }),
    intake(c, ctx, kit),
    next(ctx, g, "symptoms"))];
}

/**
 * The red-flag screen of every pathway (gate.js: triage first), and the vital signs (NEWS2) where the case is a
 * consultation: before anything routine.
 */
function screenStep(c, s, ctx, kit) {
  const out = [bot(h("p.cg-q", T("危险信号筛查（所有专科）")), ...screenBody(c, ctx, kit, s.gate.tri, s.gate.pack))];
  if (c.rec.consult) out.push(vitals(c, ctx, kit, s.gate.tri));
  return out;
}

function questions(c, s, ctx, kit) {
  const out = [];
  // an urgent rule not yet ruled out asks first
  if (!s.urgent.met.length) for (const u of s.urgent.pending) {
    const x = ruleOf(u.id);
    out.push(h("div.cg-msg.bot.pending", h("div.cg-bubble", icon("warn", "sm"), h("b", fill(T("尚未排除：{0}"), T(x.zh))), h("p.muted", T("请先回答：")),
      ...u.waits.map((id) => kit.answer(c, ctx, id)))));
  }
  for (const q of s.questions) {
    const x = QUESTIONS.find((y) => y.id === q.id);
    out.push(bot(h("p.cg-q", T(x.zh), q.urgent ? h("span.tag.urgent", T("可能是急症")) : null), ...q.findings.map((id) => kit.answer(c, ctx, id)),
      h("small.muted", fill(T("价值 {0}：对处理的预期改变 × 重要性 − 询问负担"), num(q.value, 2)))));
  }
  return out;
}

function goals(c, ctx, kit, g) {
  const rec = c.rec;
  const q = bot(h("p.cg-q", T("患者最想达到什么？")));
  if (g.goals || frozen(rec)) return [q, me(joined(rec.goals.map(goalName)) || T("未选"), frozen(rec) ? null : edit(ctx, g, "goals"))];
  return [bot(h("p.cg-q", T("患者最想达到什么？")), h("div.chips", ...GOALS.map(([id, zh]) => kit.chip(T(zh), rec.goals.includes(id), () => kit.change(c, ctx, () => {
    rec.goals = rec.goals.includes(id) ? rec.goals.filter((x) => x !== id) : [...rec.goals, id];
    log(rec, nowMs(), "goals", rec.goals.join(","));
  }), `goal:${id}`))), next(ctx, g, "goals"))];
}

function medicines(c, ctx, kit, g) {
  const rec = c.rec;
  const q = T("正在用或拟用哪些药物（含中成药、外用药、保健品与药膳）？");
  const live = rec.meds.filter((m) => m.status !== "stopped");
  const list = live.map((m) => `${medName(m)}（${m.status === "current" ? T("正在用") : T("拟用")}）`);
  if (g.meds || frozen(rec)) return [bot(h("p.cg-q", q)), me(joined(list) || T("尚无记录。"), frozen(rec) ? null : edit(ctx, g, "meds"))];
  return [bot(h("p.cg-q", q), ...medsEditor(c, ctx, kit), h("p.small.muted", T("用法、用量、备选组在完整表单中填写。")), next(ctx, g, "meds"))];
}

/**
 * What the review checked of an entry (its coverage: complete, partial with each gap, or none), apart from any
 * prohibition; and its check by a role — a pharmacist's, say — recorded, shown and withdrawable (the review's C02).
 */
export function medCheck(c, ctx, kit, m) {
  const cov = coverageText(m);
  const ui = ((c.mcheck ||= {})[m.id] ||= { role: "pharmacist", note: "" });
  const tag = h("span.tag", { class: { full: "ok", partial: "", none: "warn" }[cov.level] }, cov.label);
  return h("span.med-check",
    cov.gaps.length ? h("details.small.med-gaps", h("summary", tag), h("ul", ...cov.gaps.map((g) => h("li", g)))) : tag,
    m.review
      ? h("small.med-checked", icon("check", "sm"), " ", fill(T("{0}已核对：{1}"), roleName(m.review.role), when(m.review.at)), m.review.note ? ` · ${m.review.note}` : "", " ",
        h("button.linkish.small", { type: "button", "data-k": `mc-x:${m.id}`, on: { click: () => kit.change(c, ctx, () => checkMed(c.rec, m.id, { role: "", note: "" }, nowMs())) } }, T("撤销")))
      : cov.level === "full" ? null
        : h("details.small.med-check-add", h("summary", T("记录核对")),
          kit.sel(Object.entries(ROLES()), ui.role, (v) => { ui.role = v; }, `mc-r:${m.id}`, T("核对人角色（不填姓名）")),
          h("input", { type: "text", maxlength: 200, value: ui.note, placeholder: T("核对了什么（如：成分、相互作用）"), "aria-label": T("核对了什么"), "data-k": `mc-n:${m.id}`,
            on: { input: (e) => { ui.note = e.target.value; } } }),
          h("button.btn.secondary.small", { type: "button", "data-k": `mc-ok:${m.id}`, on: { click: () => {
            const note = ui.note.trim();
            if (note && !kit.admit(ctx, note)) return;
            ui.note = "";
            kit.change(c, ctx, () => checkMed(c.rec, m.id, { role: ui.role, note }, nowMs()));
          } } }, T("记录"))));
}

/**
 * What has changed since the decision was signed (record.js changedSince; the review's F04): each finding, medicine and
 * fact in words not as it was, the vital signs, the scores — and the way to revise it, the signed decision kept whole.
 * @param {() => void} revise
 */
export function changesSince(c, ctx, revise) {
  const x = changedSince(c.rec);
  const items = [...x.findings.map(findingName), ...x.meds.map((a) => message("{0}", [a])), ...x.notes, ...(x.vitals ? [T("生命体征")] : []), ...(x.scores ? [T("评分工具")] : [])];
  if (!items.length) return null;
  return h("div.clinic-note.warn", { role: "alert", "data-k": "changed" }, icon("warn", "sm"),
    h("span", fill(T("签署后记录有变化：{0}。请核对决策是否仍然适用；需要时修订（原决策完整保留在记录中）。"), joined(items)), " ",
      h("button.btn.secondary.small", { type: "button", "data-k": "revise", on: { click: revise } }, icon("edit", "sm"), T("修订决策"))));
}

/** The decisions signed before the current one (the review's F04): each kept whole, listed.  @param {(x: any) => string} what */
export function revisionsList(rec, what) {
  const all = rec.revisions || [];
  if (!all.length) return null;
  return h("details.small.clinic-revisions", h("summary", fill(T("修订历史：此前签署的决策 {0} 份"), all.length)),
    h("ol", ...all.map((x) => h("li", fill(T("{0} 于 {1} 签署"), roleName(x.role), when(x.at)), " — ", what(x)))));
}

/**
 * The manual review a decision needs while the tables have lapsed (gate.js lapsed; the review's F01): who reviewed it,
 * against which current sources.  None while they are current.
 * @param {{ manual?: string }} d @param {{ tables: string, by: string }[]} lapses @param {string} key
 */
export function manualField(ctx, kit, d, lapses, key) {
  if (!lapses.length) return null;
  return kit.field(fill(T("人工复核记录（规则已过复核期 {0}）：由谁、依据哪些现行来源"), lapses[0].by),
    h("textarea", { rows: 2, maxlength: 300, "data-k": key, placeholder: T("如：药师按现行版说明书与指南核对了禁忌与相互作用（写明来源与版本）"),
      on: { change: (e) => { const v = e.target.value.trim(); if (!v || kit.admit(ctx, v)) { d.manual = v; ctx.redraw(); } } } }, d.manual || ""));
}

/**
 * An entry's details, where the list is the only editor (a consultation; the guided steps): its route, its strength, the
 * dates it was actually started and stopped and — an entry by its name — its ingredients, so the review can read it
 * (the review's C02).
 */
export function medDetails(c, ctx, kit, m) {
  const rec = c.rec;
  const set = (/** @type {string} */ what, /** @type {() => void} */ fn) => kit.change(c, ctx, () => { fn(); log(rec, nowMs(), frozen(rec) ? "medicine after freeze" : "medicine", `${m.id} ${what}`); });
  const text = (/** @type {string} */ key, /** @type {string} */ value, /** @type {(v: string) => void} */ apply, /** @type {number} */ max, /** @type {string} */ label, placeholder = "") =>
    h("label", h("span", label), h("input", { type: "text", value: value || "", maxlength: max, placeholder: placeholder || null, "aria-label": label, "data-k": key,
      on: { change: (e) => { const v = e.target.value.trim(); if (!v || kit.admit(ctx, v)) set(key.split(":")[0], () => apply(v)); } } }));
  const routes = /** @type {[string, string][]} */ ([["oral", T("口服")], ["topical", T("外用")]]);
  return h("details.small.med-more", { open: c.mopen?.[m.id] ?? Boolean(m.strength || m.start || m.stop) },
    h("summary", { on: { click: (e) => { (c.mopen ||= {})[m.id] = !e.currentTarget.parentElement.open; } } }, T("规格与起止")),
    h("label", h("span", T("途径")), kit.sel(routes, m.route, (v) => set(`route ${v}`, () => { m.route = v; }), `g-mr:${m.id}`, T("途径"))),
    text(`g-mst:${m.id}`, m.strength, (v) => { m.strength = v; }, 40, T("规格（按包装）")),
    text(`g-msa:${m.id}`, m.start, (v) => { m.start = v; }, 20, T("实际开始"), "2026-06-01"),
    text(`g-mso:${m.id}`, m.stop, (v) => { m.stop = v; }, 20, T("实际停止"), "2026-06-10"),
    m.product === "custom" ? h("label", h("span", T("成分与每日量")), h("span.small", m.items.map((/** @type {any} */ x) => ingredientName(x.ingredient)).join("、") || "—"),
      kit.sel([["", T("加成分…")], ...Object.keys(INGREDIENTS).map((k) => [k, ingredientName(k)])], "", (v) => { if (v) set(`ingredient ${v}`, () => { m.items.push({ ingredient: v, mg: null }); }); },
        `g-mi:${m.id}`, T("加成分"))) : null);
}

/** The medicines taken or proposed, each current or proposed, and one more added from the tables.  */
export function medsEditor(c, ctx, kit) {
  const live = c.rec.meds.filter((m) => m.status !== "stopped");
  return [live.length ? h("div.cg-meds", ...live.map((m) => h("div.cg-row", h("span", medName(m)), medCheck(c, ctx, kit, m), medDetails(c, ctx, kit, m),
      kit.seg([["current", T("正在用")], ["proposed", T("拟用")]], m.status, (v) => kit.setMedStatus(c, ctx, m, v), `g-ms:${m.id}`, T("状态")),
      // a proposal a click or an adoption made (sel_…) can be taken back; the patient's or the clinician's own entry is stopped in the form
      m.status === "proposed" && m.id.startsWith("sel_") ? h("button.linkish.small", { type: "button", "data-k": `g-mx:${m.id}`, on: { click: () => kit.change(c, ctx, () => {
        c.rec.meds = c.rec.meds.filter((x) => x !== m);
        // what named it in the consultation's plan goes with it: never a plan item whose medicine is gone
        const gd = c.gdraft?.[c.rec.id];
        if (gd) gd.items = gd.items.filter((/** @type {any} */ i) => !(i.med === m.id || (i.meds || []).includes(m.id)));
        log(c.rec, nowMs(), frozen(c.rec) ? "medicine after freeze" : "medicine", `-${m.id}`);
      }) } }, T("删除")) : null))) : h("p.muted", T("尚无记录。")),
    h("select", { "aria-label": T("添加用药"), "data-k": "g-add-med", on: { change: (e) => { if (e.target.value) kit.addMed(c, ctx, e.target.value, "current"); } } },
      h("option", { value: "" }, T("添加用药…")),
      h("optgroup", { label: T("西药与外用药") }, ...PRODUCTS.filter((p) => !p.formula).map((p) => h("option", { value: p.id }, T(p.zh)))),
      h("optgroup", { label: T("中药方剂与中成药") }, ...PRODUCTS.filter((p) => p.formula).map((p) => h("option", { value: p.id }, medName({ product: p.id, name: "" })))),
      h("optgroup", { label: T("药食同源（饮食中的）") }, ...foodHerbs().map((f) => h("option", { value: `food:${f.key}` }, medName({ product: `food:${f.key}`, name: f.zh })))))];
}

function plan(c, ctx, kit) {
  const rec = c.rec;
  const has = new Set(rec.plan.actions);
  const toggle = (id) => kit.change(c, ctx, () => {
    rec.plan.actions = has.has(id) ? rec.plan.actions.filter((x) => x !== id) : [...rec.plan.actions, id];
    log(rec, nowMs(), "plan", rec.plan.actions.join(","));
  });
  const chips = (list) => h("div.chips", ...list.map((a) => kit.chip(actionName(a.id), has.has(a.id), () => toggle(a.id), `gp:${a.id}`)));
  return bot(h("p.cg-q", T("先写下你自己的初始计划（点选），冻结之后才显示建议。")),
    h("div.cg-sec", h("span.lb", T("基础处理")), chips(ACTIONS.filter((a) => a.kind === "required"))),
    h("div.cg-sec", h("span.lb", T("可选处理")), chips(ACTIONS.filter((a) => a.kind === "optional"))),
    h("div.cg-sec", h("span.lb", T("检查与核对")), chips(ACTIONS.filter((a) => a.kind === "check"))),
    h("details.cg-sec", h("summary", T("路径不推荐的项目（计划中若有，也请勾选）")), chips(DO_NOT)),
    h("div.row",
      h("button.btn", { type: "button", "data-k": "g-freeze", disabled: !rec.plan.actions.length, on: { click: () => kit.freezeNow(c, ctx) } }, icon("check", "sm"), T("冻结计划，查看建议")),
      rec.plan.actions.length ? null : h("button.btn.secondary", { type: "button", "data-k": "g-freeze-empty", on: { click: () => kit.freezeNow(c, ctx) } }, T("还没有计划，直接看建议"))),
    h("small.muted", T("冻结时保存此刻已知的全部事实与用药；之后的修改另行记录。")));
}

// ------------------------------------------------------------------ after the freeze

function attention(s) {
  const oa = s.oa;
  return bot(h("b", T("现在需要注意什么？")),
    oa.criteria === "yes" ? h("p", T("工作判断：膝骨关节炎（临床诊断，通常无需影像）"))
      : oa.criteria === "maybe" ? h("p", T("骨关节炎的临床诊断尚不能确定"), " — ", fill(T("缺少：{0}"), joined(oa.criteriaWaits.map(findingName))))
        : h("p", T("不符合骨关节炎的临床诊断标准")),
    oa.atypical === "yes" ? h("p.warn", fill(T("存在非典型特征：{0}。考虑其他或附加诊断，影像可能有帮助。"), joined(oa.atypicalPresent.map(findingName)))) : null);
}

function missed(c, s, ctx, kit) {
  const rec = c.rec;
  const p = s.prompt.pick;
  if (!p) return bot(h("b", T("可能遗漏了什么？")), h("p.muted", T("这一栏留空。")));
  const a = ACTION[p.id];
  const cand = s.candidates.find((x) => x.id === p.id);
  const d = kit.decisionModel(c, s).d;
  return bot(h("b", T("可能遗漏了什么？")),
    h("p.cg-pick", icon("sparkle", "sm"), " ", h("b", actionName(p.id))),
    h("p.small", fill(T("为何考虑：{0}"), T(a.why))),
    cand?.triggeredBy.length ? h("p.small", fill(T("此患者的触发：{0}"), joined(cand.triggeredBy.map(findingName)))) : null,
    h("p.small", fill(T("撤回条件：{0}"), T(a.withdraw))),
    h("p.small.muted", `B ${num(p.B, 3)} · G ${num(p.G, 3)} · D ${num(p.D, 3)} · R ${num(p.R, 3)} · T ${num(p.T, 3)} — ${refsText(a.src)}`),
    kit.verdictWidget(c, ctx, d, p.id));
}

/**
 * The candidates a physician may click to select (shared with the form's support): the pathway's medicines with their
 * products, the formulas for the supported patterns — each with why, its source, its cautions and what the medication
 * review would say — never an amount, and a selection is a proposal the review checks and the decision signs.
 */
export function prescriptionsPanel(c, s, ctx, kit, rx = recommend(c.rec, s)) {
  const rec = c.rec;
  const d = kit.decisionModel(c, s).d;
  const locked = rx.urgent || (rec.decision && c.amend !== rec.id); // signed: what is selected now would be signed by nobody
  const standing = (x) => (x.standing === "optional" ? null : h("span.tag", { class: x.standing === "prohibited" ? "warn" : "" }, STANDING()[x.standing]));
  const problems = (x) => problemList(x.problems);
  const pick = (selected, disabled, key, onClick) => h("button.btn.sm", { type: "button", class: selected ? "on" : "secondary", disabled: disabled || locked,
    "aria-pressed": String(selected), "data-k": key, on: { click: onClick } }, selected ? icon("check", "sm") : icon("plus", "sm"), selected ? T("已选用") : T("选用"));
  // an entry already there (taken now, or proposed by the clinician) is said so, and is not a click's to add or take back
  const own = (x) => (x.entered ? h("span.tag.ok", x.entered === "current" ? T("正在用") : T("拟用")) : null);
  return h("section.cg-rx", { "aria-label": T("候选处方") },
    h("h4", T("候选处方（点选加入，不是处方）")),
    h("p.small.muted", T("依据症状列出可以选用的药物与方剂；选用后作为“拟用”加入用药，由用药核查复核、由你签署。不生成剂量，处方须由医师本人开具。")),
    rx.drugs.length ? h("div.rx-group", h("h5", T("指南路径中的药物")), ...rx.drugs.map((x) => {
      // what the review says of every product of the action is said once; under a product, only what is its own
      const key = (q) => `${q.id}|${q.args.join(",")}`;
      const shared = x.products.length ? x.products[0].problems.filter((q) => x.products.every((p) => p.problems.some((r) => key(r) === key(q)))) : [];
      const mine = (p) => ({ ...p, problems: p.problems.filter((q) => !shared.some((r) => key(r) === key(q))) });
      return h("article.rx", { class: `tier-${x.tier}` },
        h("header", h("b", actionName(x.id)), " ", h("span.tag", TIER()[x.tier]), x.inPlan ? h("span.tag.ok", T("计划中")) : null),
        x.reasons.length ? h("p.small.muted", semi(x.reasons.map((r) => message(r.zh, r.args)))) : null,
        problems({ problems: shared }),
        x.products.length ? h("div.rx-products", ...x.products.map(mine).map((p) => h("div.rx-product", h("span", medName({ product: p.id, name: "" })), standing(p), own(p),
          p.entered ? null : pick(p.selected, x.tier === "prohibited" || p.standing === "prohibited", `rx-p:${p.id}`, () => kit.selectProduct(c, ctx, p.id, x.id, !p.selected)), problems(p))))
          : h("div.rx-products", pick(d.final.has(x.id), x.tier === "prohibited", `rx-a:${x.id}`, () => kit.selectAction(c, ctx, x.id, !d.final.has(x.id)))),
        h("p.small.muted", refsText(x.src)));
    })) : null,
    h("div.rx-group", h("h5", T("中医辨证的候选方剂")),
      rx.unresolved ? h("p.muted.small", UNRESOLVED()[rx.unresolved] || "") : !rx.formulas.length ? h("p.muted.small", T("所支持的证型没有收录候选方剂。")) : null,
      ...rx.formulas.map((f) => h("article.rx.formula", { class: `standing-${f.standing}` },
        h("header", h("b", medName({ product: f.product, name: "" })), " ", h("span.tag", T(PATTERNS.find((p) => p.id === f.pattern)?.zh || f.pattern)), standing(f), own(f)),
        h("p.small", h("span.lb", T("依据：")), joined([...f.support, ...f.fit.filter((id) => !f.support.includes(id))].map(findingName))),
        h("p.small", h("span.lb", T("出处：")), bookName(f.book), f.place ? ` · ${T(f.place)}` : "", " ",
          h("button.linkish", { type: "button", on: { click: () => ctx.openPassage(f.pid, f.quote) } }, h("q.clinic-quote", { lang: "zh-Hant" }, f.quote))),
        h("p.small.muted", h("span.lb", fill(T("组成（{0}）："), bookName(f.composition[0].split(".")[0]))), joined((PRODUCT[f.product]?.items || []).map(ingredientName))),
        dosage(ctx, f),
        ...cautionsOf(f),
        problems(f),
        f.entered ? null : pick(f.selected, f.standing === "prohibited", `rx:${f.id}`, () => kit.selectProduct(c, ctx, f.product, "", !f.selected)))),
      h("p.small.muted", T("方剂的依据是古籍方书与辨证用方；用于膝骨关节炎的现代临床证据有限、质量偏低。组成与用量按原书，用量只是历史记录；选用后不带用量。"))));
}

/** The cases worth reading, as cards that open their passage (shared with the form).  */
export function casesPick(c, ctx, rx) {
  if (!rx.cases.length) return h("section.cg-cases", h("h4", T("相似病例")), h("p.muted.small", rx.urgent ? T("急症优先：暂不检索病例。") : T("没有足够相似的历史病例。")));
  return h("section.cg-cases", { "aria-label": T("相似病例") },
    h("h4", T("相似病例（点开原文）")),
    ...rx.cases.map(({ card: x, kind, ask: q }) => h("article.clinic-case", { class: kind === "compare" ? "contra" : "" },
      h("header", kind === "compare" ? h("span.tag.warn", T("关键不一致")) : null, " ", h("b", personName(x.who)), h("span.muted", ` · ${bookName(x.book)} · ${T(x.section)}`)),
      h("p", h("button.linkish", { type: "button", "data-k": `case:${x.id}`, on: { click: () => ctx.openPassage(x.pid, x.quote) } }, h("q.clinic-quote", { lang: "zh-Hant" }, x.quote))),
      h("p.small", h("span.lb", T("原书的解释：")), T(x.reading)),
      x.options.length ? h("p.small", h("span.lb", T("当时所用：")), joined(x.options.map(historicalName))) : null,
      regimen(x),
      h("p.small", h("span.lb", T("共有：")), joined(x.match.shared.map(findingName)) || "—", " · ", h("span.muted", `S ${num(x.match.S, 2)}`)),
      kind === "compare" && q ? h("p.small", fill(T("可问：{0}"), findingName(q))) : null,
      ...x.flags.map((f) => h("p.warn.small", icon("warn", "sm"), " ", T(FLAGS[f]))),
      h("p.small.muted", T(x.course), " · ", CASE_OUTCOME()[x.outcome]))),
    h("p.small.muted", T("历史病例只能提示该问什么，不能单独作为治疗依据；其中的方药只供学术比较，不会自动进入计划。")));
}

function together(c, s) {
  const r = s.meds;
  const rec = c.rec;
  const name = (id) => { const m = rec.meds.find((x) => x.id === id); return m ? medName(m) || id : id; };
  return h("section.cg-together", h("h4", T("计划能否一起用？")),
    r.problems.length ? h("ul.clinic-problems", ...r.problems.map((p) => h("li", { class: `sev-${p.sev}` }, h("span.sev", SEV()[p.sev]), " ", message(p.zh, p.args),
      h("small.muted", ` — ${joined(p.meds.map(name))}`)))) : h("p", icon("check", "sm"), " ", T("在下列核对范围内没有发现问题。")),
    h("p.muted.small", T(r.notChecked)));
}

function decisionStep(c, s, ctx, kit) {
  const rec = c.rec;
  if (rec.decision) {
    const d = rec.decision;
    const proposed = rec.meds.filter((m) => m.status === "proposed").map(medName);
    return [me(h("span.lb", T("最终计划：")), joined(d.final.map(actionName)) || T("（空）"),
      proposed.length ? h("span", h("br"), h("span.lb", T("拟用药物：")), joined(proposed)) : null),
    d.paused?.length || d.resumed?.length ? bot(...kit.pausedLines(rec, d)) : null,
    bot(icon("check", "sm"), " ", fill(T("已签署（{0}）。随访时回来记录结局。"), when(d.at)), " ",
      h("button.linkish", { type: "button", "data-k": "g-followup", on: { click: () => kit.toForm(c, ctx, "followup") } }, T("记录随访")),
      changesSince(c, ctx, () => { c.amend = rec.id; if (c.dds) delete c.dds[rec.id]; kit.toForm(c, ctx, "decision"); }))];
  }
  const m = kit.decisionModel(c, s);
  const d = m.d;
  const proposed = rec.meds.filter((x) => x.status === "proposed").map(medName);
  return [bot(h("b", T("签署决策")),
    h("p", h("span.lb", T("最终计划：")), joined([...d.final].map(actionName)) || T("（空）")),
    proposed.length ? h("p", h("span.lb", T("拟用药物：")), joined(proposed)) : null,
    ...m.reminders.map((x) => h("div.clinic-decide-row", h("span", fill(T("计划中没有的必需项目：{0}"), actionName(x.id))), kit.verdictWidget(c, ctx, d, x.id))),
    h("div.cg-row",
      kit.field(T("签署人角色（不填姓名）"), kit.roleSelect(d)),
      kit.field(T("交接：交给哪个角色、什么事项"), h("input", { type: "text", value: d.handoff, maxlength: 200, placeholder: T("如：药师——核对感冒药的成分与含量"), "data-k": "g-handoff",
        on: { change: (e) => { if (kit.admit(ctx, e.target.value)) { d.handoff = e.target.value.trim(); ctx.redraw(); } } } }))),
    manualField(ctx, kit, d, s.knowledge.lapsed || [], "g-manual"),
    kit.resumeBox(c, ctx, d, m.closed ? [] : [...d.final], "g-resume"),
    m.problems.length ? h("ul.clinic-blockers", ...m.problems.map((p) => h("li", p))) : null,
    h("button.btn", { type: "button", "data-k": "g-sign", disabled: m.problems.length > 0, on: { click: () => kit.signNow(c, s, ctx) } }, icon("check", "sm"), T("签署决策")),
    h("small.muted", T("签署的是你的决策；本工作区不开具处方。")))];
}
