// TaoClin · 临床决策支持 as a conversation (docs/clinic.md, the guided mode): one column in which the workspace asks and
// the clinician answers by clicking — the patient's age, sex and BMI; the symptoms and signs, clicked to select (or, with
// an approved assistant, told in their own words and confirmed item by item); the urgent questions first, then the one
// or two that would most change care; the goals and medicines; then the clinician's own plan, frozen before anything is
// suggested.  After the freeze: what needs attention now, what might have been missed, the prescriptions and formulas a
// physician may click to select (never a prescription, never an amount), the cases worth reading, whether everything can
// be used together, and the decision to sign.  The same record, the same engine and the same checks as the form
// (view/clinic.js passes its parts as `kit`); the form stays one click away.

import { h, icon } from "../util.js";
import { T } from "../i18n.js";
import { ACTION, ACTIONS, CAUTIONS, DERIVED, DO_NOT, FINDINGS, FLAGS, GOALS, PATTERNS, PRODUCT, PRODUCTS, QUESTIONS, REVIEW_BY, SECTIONS, URGENT } from "../clinic/knowledge.js";
import { freeze, frozen, log, setFinding, setMeasure } from "../clinic/record.js";
import { foodHerbs, medFrom } from "../clinic/medication.js";
import { recommend } from "../clinic/recommend.js";
import { explainContext, explainMessages, intakeMessages, offListName, parseExplain, parseIntake } from "../clinic/agent.js";
import { ClinicModelError, approvable, approve, approvedProvider, askClinicalModel, prepare, revoke } from "../clinic-model.js";
import { actionName, bookName, fill, findingName, goalName, historicalName, ingredientName, joined, medName, message, num, personName,
  refsText, when } from "../clinic/labels.js";

const nowMs = () => Date.now();
const bot = (...children) => h("div.cg-msg.bot", h("div.cg-bubble", ...children));
const me = (...children) => h("div.cg-msg.me", h("div.cg-bubble", ...children));
const STANDING = () => ({ optional: T("可选用"), pending: T("暂缓"), prohibited: T("禁用") });
const TIER = () => ({ required: T("必需"), optional: T("可选"), pending: T("暂缓"), prohibited: T("禁用"), suppressed: T("已暂停") });
const SEV = () => ({ block: T("禁止"), hold: T("暂缓"), caution: T("注意"), info: T("提示") });
const UNRESOLVED = () => ({ urgent: T("急症优先：暂不列出方剂与病例。"), few: T("四诊信息太少，暂不判断。"), clash: T("寒热证据并存，暂不判断。"),
  none: T("没有得到支持的证型。") });
const CASE_OUTCOME = () => ({ recovered: T("记载痊愈"), died: T("记载死亡"), unknown: T("结局未记载") });
const MODEL_ERROR = () => ({ not_approved: T("AI 助手未启用：需要一个已批准的模型。"), relay: T("道乃久默认服务不能用于病例。"),
  insecure: T("模型地址不安全：只接受 HTTPS 或本机上的模型。"), identifiers: T("含有身份信息：未发送。") });

/** The conversation for an encounter.  @param {any} c S.clinic @param {any} s its support @param {any} ctx @param {any} kit view/clinic.js */
export function guideView(c, s, ctx, kit) {
  const rec = c.rec;
  const g = (c.guide ||= {})[rec.id] ||= { basics: false, symptoms: false, goals: false, meds: false };
  const isFrozen = frozen(rec);
  const out = [
    bot(T("我按顺序问几件事；你写下自己的计划并冻结之后，再列出可以点选的候选处方与病例。随时可以切换到完整表单。")),
    assistant(c, ctx),
    s.knowledge.expired ? h("div.cg-msg.bot.urgent", h("div.cg-bubble", { role: "alert" }, icon("warn"), h("b", fill(T("知识表已过复核期（{0}）"), REVIEW_BY)),
      h("p", T("所有建议暂缓，须重新核对来源后再用。")))) : null,
    ...s.urgent.met.map((u) => {
      const x = URGENT.find((y) => y.id === u.id);
      return h("div.cg-msg.bot.urgent", h("div.cg-bubble", { role: "alert" }, icon("warn"), h("b", T(x.zh)), h("p", T(x.act)),
        h("p.muted", T("常规建议已暂停。请在「决策」中记录交接。"))));
    }),
    ...basics(c, ctx, kit, g),
  ];
  if (!g.basics && !isFrozen) return wrap(out);
  out.push(...symptoms(c, s, ctx, kit, g));
  if (!g.symptoms && !isFrozen) return wrap(out);
  if (!isFrozen) out.push(...questions(c, s, ctx, kit));
  out.push(...goals(c, ctx, kit, g));
  if (!g.goals && !isFrozen) return wrap(out);
  out.push(...medicines(c, ctx, kit, g));
  if (!g.meds && !isFrozen) return wrap(out);
  if (!isFrozen) { out.push(plan(c, ctx, kit)); return wrap(out); }

  // the plan as frozen, then what the support says of it
  out.push(me(h("span.lb", T("我的初始计划：")), joined(rec.plan.actions.map(actionName)) || T("（空）"),
    h("small.muted", ` · ${fill(T("冻结于 {0}"), when(rec.plan.frozen))}`)));
  if (rec.plan.silent) out.push(bot(T("静默模式：本次的建议已计算并记录，但不显示。")));
  else {
    if (kit.recordShown(rec, s, nowMs())) kit.persist(c, ctx, false);
    const rx = recommend(rec, s);
    out.push(attention(s), ...questions(c, s, ctx, kit), missed(c, s, ctx, kit), bot(prescriptionsPanel(c, s, ctx, kit, rx)), bot(casesPick(c, ctx, rx)),
      bot(together(c, s)), ...ask(c, s, ctx, kit, rx));
  }
  out.push(...decisionStep(c, s, ctx, kit));
  return wrap(out);
}

const wrap = (items) => h("div.clinic-guide", ...items.filter(Boolean));
const next = (ctx, g, key) => h("button.btn", { type: "button", "data-k": `g-next:${key}`, on: { click: () => { g[key] = true; ctx.redraw(); } } }, T("继续"));
const edit = (ctx, g, key) => h("button.linkish.small", { type: "button", "data-k": `g-edit:${key}`, on: { click: () => { g[key] = false; ctx.redraw(); } } }, T("修改"));

// ------------------------------------------------------------------ the assistant (step 2): an approved model only

function assistant(c, ctx) {
  const settings = ctx.settings?.();
  if (!settings) return null;
  const user = ctx.user?.() ?? null;
  const p = approvedProvider(settings, user);
  if (p) {
    return h("div.cg-assistant.on", icon("sparkle", "sm"),
      h("span", fill(T("AI 助手：{0}（已批准；只用于去标识病例，不替你决策）"), `${p.label} · ${p.model}`)),
      h("button.linkish.small", { type: "button", "data-k": "ai-revoke", on: { click: () => { revoke(user); ctx.toast(T("已撤销批准")); ctx.redraw(); } } }, T("撤销批准")));
  }
  const ui = (c.ai ||= { pick: "", attest: false, open: false });
  const list = approvable(settings);
  return h("details.cg-assistant", { open: ui.open, on: { toggle: (e) => { ui.open = e.target.open; } } }, h("summary", icon("sparkle", "sm"), T("AI 助手（可选）：未启用")),
    h("p.small.muted", T("只能使用你的机构批准处理去标识临床数据的模型。道乃久默认服务不会收到任何病例内容。启用后，你让助手处理的内容会发送到该模型，每次都记入变更记录。")),
    list.length
      ? h("div.cg-models", ...list.map((x) => h("label.check", h("input", { type: "radio", name: "ai-model", checked: ui.pick === x.id, "data-k": `ai-pick:${x.id}`,
        on: { change: () => { ui.pick = x.id; ctx.redraw(); } } }), h("span", `${x.label} · ${x.model}`, h("small.muted", ` (${new URL(x.baseUrl).host})`)))))
      : h("p.small", T("还没有可选的模型：请先在“设置 → 模型”填写机构提供的接口地址、模型与密钥。"), " ",
        h("button.linkish.small", { type: "button", on: { click: () => ctx.openSettings?.() } }, T("打开设置"))),
    list.length ? h("label.check", h("input", { type: "checkbox", checked: ui.attest, "data-k": "ai-attest", on: { change: (e) => { ui.attest = e.target.checked; ctx.redraw(); } } }),
      h("span", T("我确认：我的机构已批准此模型处理去标识的临床病例数据。"))) : null,
    list.length ? h("button.btn.secondary", { type: "button", "data-k": "ai-approve", disabled: !(ui.pick && ui.attest),
      on: { click: () => {
        const x = list.find((y) => y.id === ui.pick);
        if (!x) return;
        try { approve(user, x, nowMs(), settings); ctx.toast(T("已批准：只用于去标识病例")); } catch (err) { ctx.toast(MODEL_ERROR()[err.code] || String(err.message), "err", 5000); }
        ctx.redraw();
      } } }, T("批准此模型")) : null);
}

/** A request to the approved model, written to the audit (what for, to which host and model) once it is sent.  */
async function callModel(c, ctx, kit, purpose, msg) {
  const rec = c.rec;
  const settings = ctx.settings(), user = ctx.user?.() ?? null;
  const busy = (c.busy ||= {});
  busy[rec.id] = purpose;
  ctx.redraw();
  try {
    // once every check has passed, written to this record before anything is sent — and kept, whatever the reply and
    // whichever encounter is open by then
    const p = prepare({ settings, user, system: msg.system, text: msg.text });
    log(rec, nowMs(), "assistant", `${purpose} → ${new URL(p.baseUrl).host} · ${p.model}`);
    kit.keep(c, ctx, rec);
    return await askClinicalModel({ settings, user, system: msg.system, text: msg.text });
  } catch (err) {
    if (err instanceof ClinicModelError) ctx.toast(MODEL_ERROR()[err.code] || err.code, "err", 6000);
    else ctx.toast(fill(T("AI 助手没有回答：{0}"), String(err?.message || err).slice(0, 200)), "err", 6000);
    return null;
  } finally {
    delete busy[rec.id];
    ctx.redraw();
  }
}

/** The case told in the clinician's words: the assistant proposes facts, the clinician confirms each.  */
function intake(c, ctx, kit) {
  const rec = c.rec;
  const settings = ctx.settings?.();
  if (!settings || !approvedProvider(settings, ctx.user?.() ?? null)) return null;
  const st = (c.intake ||= {})[rec.id] ||= { text: "", got: null, keep: {} };
  const busy = c.busy?.[rec.id];
  // only what is not yet recorded is offered: a fact the clinician recorded is never replaced (a red flag never cleared);
  // what the assistant says differently is named, and left
  const known = (id) => Boolean(rec.findings[id]) && rec.findings[id].state !== "unknown"; // conflicting too: the clinician's to resolve
  const differs = st.got ? [
    ...st.got.findings.filter((f) => known(f.id) && rec.findings[f.id].state !== f.state).map((f) => findingName(f.id)),
    ...["age", "sex", "bmi"].filter((k) => st.got[k] !== null && rec[k] !== null && rec[k] !== st.got[k]).map((k) => ({ age: T("年龄"), sex: T("性别"), bmi: "BMI" })[k]),
  ] : [];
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
      ctx.redraw();
    } } }, busy === "intake" ? T("助手正在处理…") : T("让助手提取")),
    st.got ? h("div.cg-confirm",
      h("p.small", h("b", T("助手提取的事实（未记录）：")), " ", T("请核对，取消不对的项目。")),
      items.length ? h("div.chips", ...items.map(([k, label]) => h("button.chip", { type: "button", class: st.keep[k] ? "on" : "", "aria-pressed": String(Boolean(st.keep[k])),
        "data-k": `ai-keep:${k}`, on: { click: () => { st.keep[k] = !st.keep[k]; ctx.redraw(); } } }, label))) : h("p.muted.small", T("没有提取到表单中的事实。")),
      differs.length ? h("p.small.warn", fill(T("与已记录的不同，未采用：{0}"), joined(differs))) : null,
      st.got.unmatched.length ? h("p.small.muted", fill(T("没有对应项目的内容：{0}"), joined(st.got.unmatched))) : null,
      h("div.row",
        h("button.btn", { type: "button", "data-k": "ai-confirm", disabled: !items.some(([k]) => st.keep[k]), on: { click: () => kit.change(c, ctx, () => {
          // only what the clinician clicked, and only what is not yet recorded
          const now = nowMs(), got = st.got, keep = (k) => st.keep[k] === true && items.some(([x]) => x === k);
          let n = 0;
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
          c.intake[rec.id] = { text: "", got: null, keep: {} };
        }) } }, T("记录所选")),
        h("button.btn.secondary", { type: "button", on: { click: () => { st.got = null; ctx.redraw(); } } }, T("放弃")))) : null);
}

/** Asking the assistant about what the support shows: an explanation with its sources, never a recommendation.  */
function ask(c, s, ctx, kit, rx) {
  const rec = c.rec;
  const settings = ctx.settings?.();
  if (!settings || !approvedProvider(settings, ctx.user?.() ?? null)) return [];
  const st = (c.asked ||= {})[rec.id] ||= { q: "", answers: [] };
  const busy = c.busy?.[rec.id];
  return [
    ...st.answers.map((a) => [me(a.q), h("div.cg-msg.bot.ai", h("div.cg-bubble",
      h("p.small.muted", icon("sparkle", "sm"), " ", fill(T("AI 解释（{0}），不是建议；以决策支持与来源为准。"), a.model)),
      a.dosed ? h("p.warn", icon("warn", "sm"), " ", T("助手的回答含有剂量，未显示：剂量由医师按说明书与药典确定。")) : h("p.cg-answer", a.text),
      a.cites.length ? h("p.small", h("span.lb", T("来源：")), a.cites.map((id) => a.sources[id] || id).join("; ")) : null,
      a.offList.length ? h("p.warn.small", icon("warn", "sm"), " ", fill(T("助手提到了决策支持没有列出的：{0}。请以决策支持与来源为准。"), joined(a.offList.map(offListName)))) : null))]).flat(),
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

function basics(c, ctx, kit, g) {
  const rec = c.rec;
  const q = bot(h("p.cg-q", T("患者的年龄、性别与 BMI？")));
  const summary = [rec.age !== null ? fill(T("{0}岁"), rec.age) : "", rec.sex ? (rec.sex === "female" ? T("女") : T("男")) : "",
    rec.bmi !== null ? `BMI ${num(rec.bmi, 1)}` : ""].filter(Boolean).join(" · ");
  if (g.basics || frozen(rec)) return [q, me(summary || T("未填写"), frozen(rec) ? null : edit(ctx, g, "basics"))];
  const set = (k, v) => kit.change(c, ctx, () => setMeasure(rec, k, v, nowMs()));
  return [bot(h("p.cg-q", T("患者的年龄、性别与 BMI？")),
    h("div.cg-row",
      kit.field(T("年龄"), h("input", { type: "number", min: 1, max: 119, value: rec.age ?? "", "data-k": "g-age", on: { change: (e) => set("age", e.target.value) } })),
      kit.group(T("性别"), kit.seg([["female", T("女")], ["male", T("男")]], rec.sex || "", (v) => set("sex", v), "g-sex", T("性别"))),
      kit.field(T("BMI（kg/m²）"), h("input", { type: "number", min: 10, max: 79, step: 0.1, value: rec.bmi ?? "", "data-k": "g-bmi", on: { change: (e) => set("bmi", e.target.value) } }))),
    next(ctx, g, "basics"))];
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

function questions(c, s, ctx, kit) {
  const out = [];
  // an urgent rule not yet ruled out asks first
  if (!s.urgent.met.length) for (const u of s.urgent.pending) {
    const x = URGENT.find((y) => y.id === u.id);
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
  return [bot(h("p.cg-q", q),
    live.length ? h("div.cg-meds", ...live.map((m) => h("div.cg-row", h("span", medName(m)),
      kit.seg([["current", T("正在用")], ["proposed", T("拟用")]], m.status, (v) => kit.setMedStatus(c, ctx, m, v), `g-ms:${m.id}`, T("状态"))))) : h("p.muted", T("尚无记录。")),
    h("select", { "aria-label": T("添加用药"), "data-k": "g-add-med", on: { change: (e) => { if (e.target.value) kit.addMed(c, ctx, e.target.value, "current"); } } },
      h("option", { value: "" }, T("添加用药…")),
      h("optgroup", { label: T("西药与外用药") }, ...PRODUCTS.filter((p) => !p.formula).map((p) => h("option", { value: p.id }, T(p.zh)))),
      h("optgroup", { label: T("中药方剂与中成药") }, ...PRODUCTS.filter((p) => p.formula).map((p) => h("option", { value: p.id }, medName({ product: p.id, name: "" })))),
      h("optgroup", { label: T("药食同源（饮食中的）") }, ...foodHerbs().map((f) => h("option", { value: `food:${f.key}` }, medName({ product: `food:${f.key}`, name: f.zh }))))),
    h("p.small.muted", T("用法、用量、备选组在完整表单中填写。")),
    next(ctx, g, "meds"))];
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
  const problems = (x) => (x.problems.length ? h("ul.small.cg-problems", ...x.problems.map((p) => h("li", { class: `sev-${p.sev}` }, h("span.sev", SEV()[p.sev]), " ", message(p.zh, p.args)))) : null);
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
        x.reasons.length ? h("p.small.muted", x.reasons.map((r) => message(r.zh, r.args)).join("；")) : null,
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
        // a caution the review already reports for this patient is said once, by the review
        ...f.cautions.filter((k) => !f.problems.some((q) => q.id === k || q.id.startsWith(`${k}_`))).map((k) => h("p.warn.small", icon("warn", "sm"), " ", T(CAUTIONS[k]))),
        problems(f),
        f.entered ? null : pick(f.selected, f.standing === "prohibited", `rx:${f.id}`, () => kit.selectProduct(c, ctx, f.product, "", !f.selected)))),
      h("p.small.muted", T("方剂的依据是古籍方书与辨证用方；用于膝骨关节炎的现代临床证据有限、质量偏低。组成按原书，不含用量。"))));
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
    bot(icon("check", "sm"), " ", fill(T("已签署（{0}）。随访时回来记录结局。"), when(d.at)), " ",
      h("button.linkish", { type: "button", "data-k": "g-followup", on: { click: () => kit.toForm(c, ctx, "followup") } }, T("记录随访")))];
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
    m.problems.length ? h("ul.clinic-blockers", ...m.problems.map((p) => h("li", p))) : null,
    h("button.btn", { type: "button", "data-k": "g-sign", disabled: m.problems.length > 0, on: { click: () => kit.signNow(c, s, ctx) } }, icon("check", "sm"), T("签署决策")),
    h("small.muted", T("签署的是你的决策；本工作区不开具处方。")))];
}
