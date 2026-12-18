// TaoClin · 临床决策支持 as a clinician sees it (docs/clinic.md): its own place, below 科研综述 — the encounters kept in
// this browser, and an encounter in five steps.  The facts, each present, absent, unknown or conflicting, with when it
// happened and when it was learnt; the clinician's own initial plan, frozen with what was known at that moment before
// any suggestion is shown (only the urgent rules speak before it); the support, as four questions — what needs
// attention now, what might have been missed, whose cases are worth reading, whether the plan can be used together —
// with every action of the pathway in its tier and, apart, the traditional reading; the decision, each suggestion taken
// or not and why, signed by a role, with a review date and a hand-off; and what happened next.  Everything runs in this
// page (web/js/clinic); nothing of a case leaves it but what the clinician sends the assistant, and only to a model their
// institution approved (web/js/clinic-model.js) — the page's notice says which, or that none is.

import { download, h, icon, storage, uid } from "../util.js";
import { T } from "../i18n.js";
import { ACTION, ACTIONS, ATYPICAL_SRC, CASES, DERIVED, DIFFERENTIALS, DONOT, DO_NOT, FINDINGS, FLAGS, GOALS, INGREDIENTS, PRODUCTS,
  QUESTIONS, REVIEWED, REVIEW_BY, SECTIONS, URGENT, VERSION } from "../clinic/knowledge.js";
import { addFollowUp, amendFollowUp, cleanPseudonym, derived, freeze, frozen, log, newEncounter, nextVisit, noteFinding, noteShown, reactivated, setFinding, setMeasure, stage } from "../clinic/record.js";
import { followupCard } from "./clinic-desk.js";
import { foodHerbs, medFrom } from "../clinic/medication.js";
import { shownItems, sign, signProblems, support } from "../clinic/engine.js";
import { ACTION_PRODUCTS } from "../clinic/knowledge.js";
import { SELECTED } from "../clinic/recommend.js";
import { changesSince, guideView, manualField, medCheck, prescriptionsPanel, revisionsList } from "./clinic-guide.js";
import { consultView, screenBody, vitals } from "./clinic-consult.js";
import { WHY } from "../clinic/gate.js";
import { backupCard, readyCard } from "./clinic-ready.js";
import { PACKS, SPECIALTIES, isGeneral, suggestPack } from "../clinic/specialties.js";
import { generalSupport, pausedArg } from "../clinic/general.js";
import { generalDemo } from "../clinic/demo.js";
import { identifiers } from "../clinic/privacy.js";
import { clinicalProvider } from "../clinic-model.js";
import { demoEncounter } from "../clinic/demo.js";
import * as store from "../clinic/store.js";
import { REASONS, ROLES, consultMarkdown, encounterJSON, encounterMarkdown, fileName, itemName, readEncounter, reasonName, roleName } from "../clinic/exports.js";
import { HAN, actionName, approachName, bookName, day, eraName, fill, findingName, goalName, historicalName, ingredientName, joined, medName,
  message, num, personName, refText, refUrl, refsText, ruleOf, when } from "../clinic/labels.js";

const STATE = () => ({ present: T("有"), absent: T("无"), unknown: T("未知"), conflicting: T("记录矛盾") });
const STEPS = () => [["facts", T("事实")], ["plan", T("初始计划")], ["support", T("决策支持")], ["decision", T("决策")], ["followup", T("随访")]];
const STAGE_OF = () => ({ facts: T("记录事实"), support: T("计划已冻结"), decided: T("已决策"), followed: T("已随访") });
const TIER = () => ({ required: T("必需"), optional: T("可选"), pending: T("暂缓"), prohibited: T("禁用"), suppressed: T("已暂停") });
const TIER_HELP = () => ({ required: T("路径中符合条件的患者都应有"), optional: T("可以考虑，由医师按患者权衡"), pending: T("缺少事实、存在风险或冲突：解决前不作建议"),
  prohibited: T("对此患者禁忌"), suppressed: T("急症优先：常规方案暂停") });
const SEV = () => ({ block: T("禁止"), hold: T("暂缓"), caution: T("注意"), info: T("提示") });
const RISK = () => ({ low: T("低"), moderate: T("中"), high: T("高") });
const KIND = () => ({ resident_id: T("身份证号"), mobile: T("手机号"), landline: T("固定电话"), email: T("电子邮箱"), record_number: T("病历号等编号"), name_label: T("姓名") });
const MED_STATUS = () => ({ current: T("正在用"), proposed: T("拟用"), stopped: T("已停用") });
const MED_SOURCE = () => ({ prescription: T("处方"), self: T("自行购买"), herbal: T("中药方剂或中成药"), food: T("药膳或食物"), supplement: T("保健品") });
const ROUTE = () => ({ oral: T("口服"), topical: T("外用") });
const OUTCOME = () => ({ better: T("好转"), same: T("无变化"), worse: T("加重"), adverse: T("不良反应") });
const CASE_OUTCOME = () => ({ recovered: T("记载痊愈"), died: T("记载死亡"), unknown: T("结局未记载") });
const PATTERN_STATUS = () => ({ supported: T("支持"), possible: T("可能"), against: T("不支持") });
const UNRESOLVED = () => ({ few: T("四诊信息太少，暂不判断。"), clash: T("寒热证据并存，暂不判断。"), none: T("没有得到支持的证型。"),
  pending: T(WHY.pending), screen: T(WHY.screen), child: T(WHY.child), age: T(WHY.age) });
const PROMPT_WHY = () => ({ urgent: T("急症优先：不提示其他项目。"), none: T("没有符合条件的候选：须有此患者特有的触发、风险低、计划中没有。"),
  B: T("最接近的候选获益分 B 不足 0.65。"), G: T("最接近的候选对患者目标的增益 G 不足 0.50。"), D: T("最接近的候选与计划太相似（D 不足 0.40）。"),
  T: T("最接近的候选总分 T 不足 0.68。"), sparse: T("记录太少（符合条件的机会不足 50 次），无法判断是否少见：不提示。"),
  unreliable: T("记录不完整（超过一成未决策），频率不可靠：不提示。"), frequent: T("该项在记录中并不少见：不提示。"),
  combination: T("加入后会使其他项目暂缓或禁用：不提示。") });
const FAIL = () => ({ B: "B < 0.65", G: "G < 0.50", D: "D < 0.40", T: "T < 0.68", sparse: T("记录太少"), unreliable: T("记录不可靠"), frequent: T("并不少见"),
  combination: T("组合冲突") });
const DENOMINATOR = () => ({ synthetic: T("合成记录（120 例）"), sparse: T("稀疏记录（8 例）"), incomplete: T("不完整记录") });
const FREQ_SOURCE = () => ({ synthetic: T("合成记录"), sparse: T("稀疏记录"), incomplete: T("不完整记录"), local: T("本浏览器中近12个月的去标识病例") });
const AUDIT = () => ({ created: T("建立"), finding: T("事实"), "finding after freeze": T("冻结后修改事实"), "finding detail": T("事实的时间或备注"),
  "finding detail after freeze": T("冻结后修改事实的时间或备注"), measure: T("年龄、性别或 BMI"), "measure after freeze": T("冻结后修改年龄、性别或 BMI"),
  medicine: T("用药"), "medicine after freeze": T("冻结后修改用药"), plan: T("初始计划"), "plan note": T("计划说明"), silent: T("静默模式"),
  "plan frozen": T("冻结初始计划"), shown: T("显示建议"), decision: T("决策"), "follow-up": T("随访"), "next visit": T("下一次就诊"), settings: T("设置"),
  goals: T("患者的目标"), "goal note": T("患者自己的话"), patient: T("代号"), demo: T("合成示例"), imported: T("导入"),
  selected: T("点选候选"), assistant: T("AI 助手请求"), "assistant intake": T("AI 助手提取（已确认）"), quick: T("快速模式：未先写初始计划"),
  adopted: T("采用推荐方案"), vital: T("生命体征"), "vital after freeze": T("冻结后修改生命体征"), note: T("病史与查体要点"),
  "note after freeze": T("冻结后修改病史与查体要点"), screen: T("危险信号：其余均无"), "corpus search": T("古籍检索（本浏览器）"),
  "adopted items": T("采用助手的方案项目"), "no impression": T("未先写初步判断"), score: T("评分"), "score after freeze": T("冻结后修改评分"),
  restored: T("从备份恢复"), narrative: T("患者原话"), "narrative after freeze": T("冻结后补充患者原话"), "initial judgment": T("初步判断（参考之前）"),
  reading: T("历代思路的处理"), "readings shown": T("显示历代思路"), "finding reconfirmed": T("复核事实"), "finding reconfirmed after freeze": T("冻结后复核事实"),
  document: T("保存文书"), "document rewrite refused": T("AI 润色未采用") });
const MODE_KEY = "tc.clinic.mode";

const nowMs = () => Date.now();
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const sep = () => (HAN ? "；" : "; ");

// ------------------------------------------------------------------ small parts

const field = (label, ...children) => h("label.field", h("span.lb", label), ...children);
const group = (label, ...children) => h("div.field", { role: "group", "aria-label": label }, h("span.lb", label), ...children);
const panel = (id, title, ...children) => h("section.clinic-panel", { class: `p-${id}`, "aria-label": title }, h("h3", title), ...children);
const src = (refs) => h("span.src", refsText(refs));

/** A row of exclusive choices.  @param {[string, string][]} options */
function seg(options, current, onPick, key, label = "") {
  return h("span.seg", { role: "group", "aria-label": label || null }, ...options.map(([v, text]) =>
    h("button", { type: "button", class: current === v ? "on" : "", "aria-pressed": String(current === v), "data-k": `${key}:${v}`,
      on: { click: () => { if (current !== v) onPick(v); } } }, text)));
}

/** A select of [value, label] pairs.  @param {[string, string][]} options */
function sel(options, current, onPick, key, label) {
  return h("select", { "aria-label": label, "data-k": key, on: { change: (e) => onPick(e.target.value) } },
    ...options.map(([v, text]) => h("option", { value: v, selected: v === current }, text)));
}

const chip = (text, on, click, key) => h("button.chip", { type: "button", class: on ? "on" : "", "aria-pressed": String(on), "data-k": key, on: { click } }, text);
const quote = (text) => h("q.clinic-quote", { lang: "zh-Hant" }, text);

// ------------------------------------------------------------------ the workspace

/** The workspace, into `root`: an encounter (S.clinic.rec), or the way to start one.  @param {HTMLElement} root @param {any} S @param {any} ctx */
export function renderClinic(root, S, ctx) {
  const c = S.clinic;
  const focus = document.activeElement?.getAttribute?.("data-k");
  let main;
  try {
    main = !c.rec ? start(c, ctx) : isGeneral(c.rec) ? consultation(c, ctx) : encounter(c, support(c.rec, { records: c.list, now: nowMs() }), ctx);
  } catch (err) { // never the whole page for one encounter: it can still be deleted
    console.error("TaoClin", err);
    main = h("div.clinic-broken", h("p.warn", T("此病例无法显示（记录不完整或已损坏）；可以删除它。")),
      h("button.btn.secondary.danger", { type: "button", on: { click: () => remove(c, ctx) } }, icon("trash", "sm"), T("删除")));
  }
  root.replaceChildren(h("section.clinic-ws", { "aria-label": T("TaoClin · 临床决策支持") },
    header(), limits(ctx),
    h("div.clinic-body", list(c, ctx), h("div.clinic-main", main))));
  if (focus) root.querySelector(`[data-k="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  if (c.jump) { root.querySelector(".clinic-steps")?.scrollIntoView({ block: "start" }); c.jump = false; } // a step changed: from its top
}

function header() {
  return h("header.clinic-head",
    h("div.clinic-brand", icon("stethoscope"), h("div", h("h1", T("TaoClin · 临床决策支持")),
      h("p.muted", T("所有专科的问诊：危险信号优先，AI 助手（Tao-R1 或机构批准的模型）协助问诊与起草，由你判断与签署；成人膝痛另有规则路径")))),
    h("div.clinic-version", { title: fill(T("知识表最后核对于 {0}，须于 {1} 前重新核对；过期后所有建议暂缓。"), REVIEWED, REVIEW_BY) },
      icon("shield", "sm"), h("span", fill(T("知识 {0} · 复核期至 {1}"), VERSION.replace(/^taoclin-/, ""), REVIEW_BY))));
}

/**
 * The page's limits — and what it does with models, as it is (the review's G01): with the assistant off, nothing goes to
 * any model; on, only what the clinician sends, to the model their institution approved, named with its address.
 */
function limits(ctx) {
  const settings = ctx.settings?.();
  const p = settings ? clinicalProvider(settings, ctx.user?.() ?? null) : null;
  return h("p.clinic-limits", icon("info", "sm"),
    h("span", T("供医师使用的决策支持：不是处方，也不替代医师本人诊疗（互联网诊疗监管细则（试行）第十三条、第二十一条）。只用于合成或已去标识的病例；病例只保存在本浏览器，不上传，不同步。"), " ",
      p?.site ? h("span.clinic-model-on", { "data-k": "model-on" }, fill(T("AI 助手已启用（{0}，道乃久默认服务）：只有你发送时，去标识的内容才发送到 {1}，不保存为对话记录。"), p.model, p.baseUrl))
        : p ? h("span.clinic-model-on", { "data-k": "model-on" }, fill(T("AI 助手已启用：只有你点击发送时，去标识的内容才发送到机构批准的模型 {0}（{1}）。"), `${p.label} · ${p.model}`, p.baseUrl))
        : h("span.clinic-model-off", { "data-k": "model-off" }, T("AI 助手未启用：没有任何内容发送给模型。"))));
}

function list(c, ctx) {
  return h("nav.clinic-list", { "aria-label": T("病例") },
    h("button.btn.secondary.new", { type: "button", class: c.rec ? "" : "on", on: { click: () => ctx.open(null) } }, icon("plus", "sm"), T("新病例")),
    c.list.length ? h("div.clinic-list-label", T("本浏览器中的病例")) : null,
    ...c.list.map((r) => h("button.clinic-item", { type: "button", class: c.rec?.id === r.id ? "on" : "", "aria-current": c.rec?.id === r.id ? "page" : null,
      on: { click: () => ctx.open(r.id) } },
      h("span.t", r.patient, " · ", fill(T("第{0}次就诊"), r.visit), r.synthetic ? h("span.tag", T("合成")) : null),
      r.consult?.complaint ? h("span.m", r.consult.complaint) : null,
      h("span.m", STAGE_OF()[stage(r)], " · ", when(r.updated)))),
    c.lasting === false ? h("p.muted.small", T("此浏览器无法长期保存（隐私模式？）：关闭页面后病例将丢失。")) : null);
}

// ------------------------------------------------------------------ keeping an encounter

/** The encounter kept in this browser and the list in step; a store that refuses it (an identifier) says so. */
function persist(c, ctx, redraw = true) {
  const rec = c.rec;
  if (!rec) return;
  const i = c.list.findIndex((r) => r.id === rec.id);
  if (i >= 0) c.list[i] = rec; else c.list.unshift(rec);
  c.list.sort((a, b) => b.updated - a.updated);
  store.saveEncounter(rec).catch((err) => ctx.toast(err?.name === "IdentifierError" ? T("含有身份信息：未保存") : T("未能保存到本浏览器"), "err", 5000));
  if (redraw) ctx.redraw();
}

/** A change, made (record.js logs it), kept and shown.  @param {() => any} fn */
function change(c, ctx, fn) {
  fn();
  persist(c, ctx);
}

/** Free text, refused — and the field shown as it was — if it seems to carry an identifier.  @param {string} value */
function admit(ctx, value) {
  const kinds = identifiers(value);
  if (!kinds.length) return true;
  ctx.toast(fill(T("未记录：疑似含有{0}。这里只接受合成或已去标识的病例。"), joined(kinds.map((k) => KIND()[k]))), "err", 6000);
  ctx.redraw();
  return false;
}

/** A free-text field of the encounter: on change, admitted, applied.  */
function textInput(c, ctx, value, apply, key, o = {}) {
  return h("input", { type: "text", value: value || "", maxlength: o.max || 200, placeholder: o.placeholder || null, "aria-label": o.label || null, "data-k": key,
    size: o.size || null, class: o.cls || null,
    on: { change: (e) => { const v = e.target.value.trim(); if (admit(ctx, v)) change(c, ctx, () => apply(v)); } } });
}

function openNew(c, ctx, rec) {
  // the browser asked to keep this site's data under storage pressure (a case is about to be kept; the readiness check says
  // whether it was granted)
  navigator.storage?.persist?.().catch(() => {});
  c.rec = rec;
  c.draft = null;
  persist(c, ctx, false);
  ctx.open(rec.id);
}

// ------------------------------------------------------------------ the start

function start(c, ctx) {
  const d = c.draft ||= { patient: "", confirmed: false, synthetic: false, specialty: "general", complaint: "", pack: "", packSet: false };
  // the pack a complaint suggests, until the clinician picks one
  const pack = d.packSet ? d.pack : suggestPack(d.specialty, d.complaint);
  const packs = PACKS.filter((p) => p.specialties.includes(d.specialty));
  return h("div.clinic-start",
    h("div.clinic-cards",
      h("article.clinic-card",
        h("h2", icon("play", "sm"), T("合成示例")),
        h("p", T("62岁女性，膝骨关节炎六个月，想自己走到附近的市场；在服降压药和对乙酰氨基酚，还想加一种感冒药。内容全部虚构，用来走一遍完整流程。")),
        h("button.btn", { type: "button", "data-k": "demo", on: { click: () => openNew(c, ctx, demoEncounter(uid("cl_"), nowMs(), T)) } }, T("打开示例")),
        h("p", T("通用问诊示例：35岁女性，反复头痛三天（神经内科）。内容全部虚构，用来试一遍危险信号、生命体征与 AI 助手。")),
        h("button.btn.secondary", { type: "button", "data-k": "demo-general", on: { click: () => openNew(c, ctx, generalDemo(uid("cl_"), nowMs())) } }, T("打开通用问诊示例"))),
      h("article.clinic-card",
        h("h2", icon("plus", "sm"), T("新建去标识病例")),
        field(T("代号（字母、数字、- 或 _）"), h("input", { type: "text", value: d.patient, maxlength: 24, placeholder: "P-0001", autocomplete: "off", "data-k": "new-patient",
          on: { input: (e) => { d.patient = cleanPseudonym(e.target.value); } } })),
        field(T("科室"), sel(SPECIALTIES.map((x) => [x.id, T(x.zh)]), d.specialty, (v) => { d.specialty = v; d.packSet = false; ctx.redraw(); }, "new-specialty", T("科室"))),
        field(T("主诉"), h("input", { type: "text", value: d.complaint, maxlength: 200, placeholder: T("例如：反复头痛三天"), "data-k": "new-complaint",
          // redrawn only when the pack it suggests changes (a redraw while typing would move the caret, or lose a click)
          on: { input: (e) => { const was = suggestPack(d.specialty, d.complaint); d.complaint = e.target.value; if (!d.packSet && suggestPack(d.specialty, d.complaint) !== was) ctx.redraw(); } } })),
        packs.length ? field(T("规则路径"), sel([["", T("通用问诊（无规则路径）")], ...packs.map((p) => [p.id, T(p.zh)])], pack,
          (v) => { d.pack = v; d.packSet = true; ctx.redraw(); }, "new-pack", T("规则路径"))) : null,
        h("label.check", h("input", { type: "checkbox", checked: d.confirmed, "data-k": "new-confirmed", on: { change: (e) => { d.confirmed = e.target.checked; ctx.redraw(); } } }),
          h("span", T("我确认此病例已去标识：不含姓名、身份证号、电话、住址、病历号或照片。"))),
        h("label.check", h("input", { type: "checkbox", checked: d.synthetic, "data-k": "new-synthetic", on: { change: (e) => { d.synthetic = e.target.checked; ctx.redraw(); } } }),
          h("span", T("这是虚构的练习病例（合成）"))),
        h("button.btn", { type: "button", disabled: !d.confirmed, "data-k": "new-go",
          on: { click: () => {
            const complaint = d.complaint.trim();
            if (!admit(ctx, d.patient) || (complaint && !admit(ctx, complaint))) return;
            const chosen = packs.some((p) => p.id === pack) ? pack : "";
            openNew(c, ctx, newEncounter({ id: uid("cl_"), now: nowMs(), synthetic: d.synthetic, patient: d.patient, consult: { specialty: d.specialty, complaint, pack: chosen } }));
          } } }, T("新建病例"))),
      h("article.clinic-card",
        h("h2", icon("upload", "sm"), T("导入")),
        h("p", T("读入从本工作区导出的病例（JSON），同样检查身份信息。")),
        h("label.btn.secondary.file", icon("upload", "sm"), h("span", T("选择文件")),
          h("input", { type: "file", accept: ".json,application/json", on: { change: (e) => importFile(c, ctx, e.target.files?.[0]) } }))),
      readyCard(c, ctx),
      backupCard(c, ctx, async (restored) => {
        // only what this browser kept is restored (an identifier, or no room: refused)
        let saved = 0;
        for (const rec of restored) {
          try { await store.saveEncounter(rec); } catch { continue; }
          saved++;
          if (!c.list.some((r) => r.id === rec.id)) c.list.push(rec);
        }
        c.list.sort((a, b) => b.updated - a.updated);
        ctx.redraw();
        return saved;
      })),
    h("section.clinic-about",
      h("h2", T("它做什么，不做什么")),
      h("ul", ...[
        T("先记录事实与你自己的初始计划；计划冻结后才显示建议。急症规则不受此限，始终即时提示。"),
        T("路径中的每个项目分为必需、可选、暂缓、禁用；计划中没有的项目最多提示一项，附此患者特有的理由、撤回条件与复评时间。"),
        T("下一步只问一两个最能改变处理的问题。"),
        T("古籍病例只用于对照与提问，不能单独作为治疗依据；其中所载的方药与用量是历史记录，不会进入计划。"),
        T("一起核对处方药、自行用药、中成药、保健品与药膳能否合用；它不生成处方，也不给剂量。"),
        T("病例只保存在本浏览器：不上传，不同步，不进入记忆；只有你让 AI 助手处理的去标识内容才发送到它的模型：登录后自动使用的 Tao-R1（道乃久默认服务），或你启用的机构批准的模型。它拒收身份证号、手机号、电话、邮箱与病历号，但认不出自由文本中的姓名——请勿填写。"),
      ].map((x) => h("li", x)))));
}

async function importFile(c, ctx, file) {
  if (!file) return;
  const { rec, problems } = readEncounter(await file.text(), uid("cl_"), nowMs());
  if (!rec) return ctx.toast(problems.includes("identifiers") ? T("文件含有身份信息：未导入") : T("不是本工作区导出的病例文件"), "err", 5000);
  openNew(c, ctx, rec);
}

// ------------------------------------------------------------------ a consultation (any specialty, no rule pack)

function consultation(c, ctx) {
  const rec = c.rec;
  const title = h("div.clinic-title",
    h("div", h("h2", rec.patient, " · ", fill(T("第{0}次就诊"), rec.visit), rec.synthetic ? h("span.tag.synthetic", T("合成示例")) : null),
      h("p.muted", fill(T("建立于 {0} · 最后修改 {1}"), when(rec.created), when(rec.updated)))),
    h("div.clinic-actions",
      h("button.btn.secondary", { type: "button", on: { click: () => exportJSON(c, ctx) } }, icon("download", "sm"), T("导出 JSON")),
      h("button.btn.secondary", { type: "button", on: { click: () => {
        try { download(fileName(rec, "md"), consultMarkdown(rec, generalSupport(rec, nowMs()), nowMs()), "text/markdown"); }
        catch { ctx.toast(T("含有身份信息：不能导出"), "err", 5000); }
      } } }, icon("file", "sm"), T("导出摘要")),
      h("button.btn.secondary.danger", { type: "button", on: { click: () => remove(c, ctx) } }, icon("trash", "sm"), T("删除"))));
  const wide = (c.cmode || storage.get("tc.clinic.cmode", "agent")) === "agent";
  return h("div.clinic-enc.guided", { class: [rec.synthetic ? "synthetic" : "", wide ? "desk-wide" : ""].filter(Boolean).join(" ") }, title, consultView(c, ctx, kit), audit(rec));
}

// ------------------------------------------------------------------ an encounter

const FIRST_TAB = { facts: "facts", support: "support", decided: "decision", followed: "followup" };

function encounter(c, s, ctx) {
  const rec = c.rec;
  c.mode ||= storage.get(MODE_KEY, "guide") === "form" ? "form" : "guide";
  const title = h("div.clinic-title",
    h("div", h("h2", rec.patient, " · ", fill(T("第{0}次就诊"), rec.visit), rec.synthetic ? h("span.tag.synthetic", T("合成示例")) : null),
      h("p.muted", fill(T("建立于 {0} · 最后修改 {1}"), when(rec.created), when(rec.updated)))),
    h("div.clinic-actions",
      seg([["guide", T("对话引导")], ["form", T("完整表单")]], c.mode, (v) => { c.mode = v; storage.set(MODE_KEY, v); ctx.redraw(); }, "mode", T("视图")),
      h("button.btn.secondary", { type: "button", on: { click: () => exportJSON(c, ctx) } }, icon("download", "sm"), T("导出 JSON")),
      h("button.btn.secondary", { type: "button", on: { click: () => exportMarkdown(c, s, ctx) } }, icon("file", "sm"), T("导出摘要")),
      h("button.btn.secondary.danger", { type: "button", on: { click: () => remove(c, ctx) } }, icon("trash", "sm"), T("删除"))));
  if (c.mode === "guide") {
    const wide = ["desk", "agent"].includes(c.gmode || storage.get("tc.clinic.gmode", "agent"));
    return h("div.clinic-enc.guided", { class: [rec.synthetic ? "synthetic" : "", wide ? "desk-wide" : ""].filter(Boolean).join(" ") }, title, guideView(c, s, ctx, kit), audit(rec));
  }
  if (c.tabFor !== rec.id) { c.tab = FIRST_TAB[stage(rec)]; c.tabFor = rec.id; }
  const isFrozen = frozen(rec);
  const enabled = { facts: true, plan: true, support: isFrozen, decision: isFrozen, followup: Boolean(rec.decision) };
  if (!enabled[c.tab]) c.tab = "facts";
  const done = { facts: isFrozen, plan: isFrozen, support: Boolean(rec.decision), decision: Boolean(rec.decision), followup: rec.followups.length > 0 };
  const body = { facts, plan, support: supportView, decision, followup }[c.tab];
  return h("div.clinic-enc", { class: rec.synthetic ? "synthetic" : "" },
    title,
    banners(c, s, ctx),
    h("div.clinic-steps", { role: "tablist", "aria-label": T("步骤") }, ...STEPS().map(([id, label], i) =>
      h("button", { type: "button", role: "tab", class: [c.tab === id ? "on" : "", done[id] ? "done" : ""].join(" "), disabled: !enabled[id],
        "aria-selected": String(c.tab === id), "data-k": `tab:${id}`, on: { click: () => { c.tab = id; c.jump = true; ctx.redraw(); } } },
        h("span.n", done[id] ? "✓" : String(i + 1)), h("span", label)))),
    h("div.clinic-tab", { role: "tabpanel" }, body(c, s, ctx)),
    audit(rec));
}

/** What cannot wait, on every step: an urgent rule met, or not yet ruled out (its questions), and lapsed tables. */
function banners(c, s, ctx) {
  const out = [];
  for (const u of s.urgent.met) {
    const x = ruleOf(u.id);
    out.push(h("div.clinic-urgent", { role: "alert" }, icon("warn"),
      h("div", h("b", T(x.zh)), h("p", T(x.act)),
        u.raise.length ? h("p", fill(T("风险更高：{0}"), joined(u.raise.map(findingName)))) : null,
        h("p", src(x.src)),
        h("p.muted", T("常规建议已暂停。请在「决策」中记录交接。")))));
  }
  if (!s.urgent.met.length) for (const u of s.urgent.pending) {
    const x = ruleOf(u.id);
    out.push(h("div.clinic-pending", icon("warn"),
      h("div", h("b", fill(T("尚未排除：{0}"), T(x.zh))), h("p.muted", T("请先回答：")), ...u.waits.map((id) => answer(c, ctx, id)))));
  }
  if (s.knowledge.expired) {
    out.push(h("div.clinic-urgent", icon("warn"), h("div", h("b", fill(T("知识表已过复核期（{0}）"), s.knowledge.lapsed?.[0]?.by || REVIEW_BY)), h("p", T("所有建议暂缓，须重新核对来源后再用。")),
      h("p", T("签署前须记录人工复核（由谁、依据哪些现行来源）；交接不受影响。")))));
  }
  out.push(...gateNotes(s));
  return out;
}

/**
 * Why routine care waits, when it is not for an emergency (gate.js): the screen not complete, a patient the pathway is
 * not for; and the specialty's own contraindications, cautions and referrals.  For the knee pathway's modes alike.
 * @param {any} s the support (engine.js)
 */
export function gateNotes(s) {
  const out = [];
  const g = s.gate;
  if (g.why === "screen") out.push(h("div.clinic-pending", icon("info"), h("div", h("b", T(WHY.screen)), h("p.muted", T("先完成危险信号筛查（所有专科）。")))));
  if (g.why === "child" || g.why === "age") out.push(h("div.clinic-urgent", icon("warn"), h("div", h("b", T(WHY[g.why])))));
  for (const b of g.tri.blocks) { const u = ruleOf(b.id); out.push(h("div.clinic-urgent", icon("warn"), h("div", h("b", T(u.zh)), h("p", T(u.act)), h("p", src(u.src))))); }
  for (const x of g.tri.cautions) { const u = ruleOf(x.id); out.push(h("div.clinic-pending", icon("warn"), h("div", h("b", T(u.zh)), h("p", T(u.act)), h("p", src(u.src))))); }
  for (const x of g.tri.soon) { const u = ruleOf(x.id); out.push(h("div.clinic-pending", icon("info"), h("div", h("b", T(u.zh)), h("p", T(u.act)), h("p", src(u.src)), h("p.muted.small", T("须转诊或尽快检查：在交接中写明由谁、何时完成"))))); }
  return out;
}

/** A finding answered in place: present or absent.  */
function answer(c, ctx, id) {
  // what the measures give comes from them: the age, sex or BMI is asked where it is entered, not as a finding of its own
  const from = /^age_\d+$/.test(id) ? T("请先填写年龄") : id === "female" ? T("请先填写性别") : id === "overweight" ? T("请先填写 BMI") : "";
  if (from) return h("div.clinic-answer", h("span", findingName(id)), h("span.muted.small", from));
  const st = c.rec.findings[id]?.state || "unknown";
  return h("div.clinic-answer", h("span", findingName(id)),
    seg([["present", STATE().present], ["absent", STATE().absent]], st, (v) => change(c, ctx, () => setFinding(c.rec, id, v, nowMs())), `ans:${id}`, findingName(id)));
}

// ------------------------------------------------------------------ 1 · the facts

function facts(c, s, ctx) {
  const rec = c.rec;
  const d = derived(rec);
  return h("div.clinic-facts",
    frozen(rec) ? h("p.clinic-note", icon("info", "sm"), h("span", fill(T("初始计划已于 {0} 冻结：此后的修改记入变更记录，不改变冻结时的快照。"), when(rec.plan.frozen)))) : null,
    // the red-flag screen of every pathway first (gate.js), and the vital signs where the case is a consultation
    h("section.clinic-box.screen", h("h3", T("危险信号筛查（所有专科）")), ...screenBody(c, ctx, kit, s.gate.tri, s.gate.pack)),
    rec.consult ? vitals(c, ctx, kit, s.gate.tri) : null,
    h("section.clinic-box",
      h("h3", T("患者")),
      h("div.clinic-grid",
        field(T("代号"), h("input", { type: "text", value: rec.patient, maxlength: 24, "data-k": "patient",
          on: { change: (e) => {
            const p = cleanPseudonym(e.target.value);
            if (!p || p === rec.patient || !admit(ctx, p)) { ctx.redraw(); return; }
            change(c, ctx, () => { log(rec, nowMs(), "patient"); rec.patient = p; }); // the audit says it changed, not to what
          } } })),
        field(T("年龄"), h("input", { type: "number", min: 1, max: 119, value: rec.age ?? "", "data-k": "age",
          on: { change: (e) => change(c, ctx, () => setMeasure(rec, "age", e.target.value, nowMs())) } })),
        group(T("性别"), seg([["female", T("女")], ["male", T("男")], ["", T("未知")]], rec.sex || "", (v) => change(c, ctx, () => setMeasure(rec, "sex", v, nowMs())), "sex", T("性别"))),
        field(T("BMI（kg/m²）"), h("input", { type: "number", min: 10, max: 79, step: 0.1, value: rec.bmi ?? "", "data-k": "bmi",
          on: { change: (e) => change(c, ctx, () => setMeasure(rec, "bmi", e.target.value, nowMs())) } }),
          h("small.help", T("中国成人：≥24 超重，≥28 肥胖（WS/T 428—2013）"))))),
    h("section.clinic-box",
      h("h3", T("患者的目标")),
      h("div.chips", ...GOALS.map(([id, zh]) => chip(T(zh), rec.goals.includes(id), () => change(c, ctx, () => {
        rec.goals = rec.goals.includes(id) ? rec.goals.filter((g) => g !== id) : [...rec.goals, id];
        log(rec, nowMs(), "goals", rec.goals.join(","));
      }), `goal:${id}`))),
      field(T("患者自己的话"), textInput(c, ctx, rec.goalNote, (v) => { rec.goalNote = v; log(rec, nowMs(), "goal note"); }, "goalNote"))),
    ...SECTIONS.map(([sec, zh]) => findingsBox(c, ctx, s.states, d, sec, zh)),
    meds(c, s, ctx));
}

function findingsBox(c, ctx, st, d, sec, zh) {
  const rec = c.rec;
  const rows = FINDINGS.filter((f) => f.section === sec);
  const answered = rows.filter((f) => st[f.id] === "present" || st[f.id] === "absent").length;
  c.closed ||= new Set();
  return h("details.clinic-box.findings", { class: `sec-${sec}`, open: !c.closed.has(sec),
    on: { toggle: (e) => { if (e.target.open) c.closed.delete(sec); else c.closed.add(sec); } } },
    h("summary", h("h3", T(zh)), h("span.muted", fill(T("已答 {0}/{1}"), answered, rows.length))),
    sec === "tcm" ? h("p.muted.small", T("中医四诊与生物医学评估分开判断；未记录的不作推断。")) : null,
    ...rows.map((f) => {
      const x = rec.findings[f.id];
      const state = st[f.id] || "unknown";
      const isDerived = DERIVED.includes(f.id) && d[f.id];
      const noteOpen = c.notes?.has(f.id);
      return h("div.clinic-finding", { class: `s-${state}` },
        h("span.nm", findingName(f.id), f.decisive ? h("span.dec", { title: T("关键鉴别点：与历史病例不一致时，该病例进入对照") }, " ◆") : null),
        isDerived ? h("span.derived", h("b", STATE()[state]), " · ", h("span.muted", T("由年龄、性别或 BMI 得出")))
          : seg([["present", STATE().present], ["absent", STATE().absent], ["unknown", STATE().unknown], ["conflicting", STATE().conflicting]], state,
            (v) => change(c, ctx, () => setFinding(rec, f.id, v, nowMs())), `f:${f.id}`, findingName(f.id)),
        isDerived ? null : h("button.icon-btn.more", { type: "button", class: x?.at || x?.note ? "on" : "", "aria-expanded": String(Boolean(noteOpen)),
          title: T("发生时间与备注"), "aria-label": T("发生时间与备注"), "data-k": `fn:${f.id}`,
          on: { click: () => { c.notes ||= new Set(); if (noteOpen) c.notes.delete(f.id); else c.notes.add(f.id); ctx.redraw(); } } }, icon("edit", "sm")),
        x && (x.at || x.note) && !noteOpen ? h("small.meta.muted", [x.at && fill(T("发生：{0}"), x.at), x.note].filter(Boolean).join(" · ")) : null,
        noteOpen ? h("div.clinic-finding-note",
          field(T("发生时间（如 2026-06 或 6个月）"), textInput(c, ctx, x?.at, (v) => noteFinding(rec, f.id, { at: v }, nowMs()), `fa:${f.id}`, { max: 40 })),
          field(T("备注"), textInput(c, ctx, x?.note, (v) => noteFinding(rec, f.id, { note: v }, nowMs()), `fo:${f.id}`)),
          x ? h("small.muted", fill(T("获知：{0}"), when(x.known))) : null) : null);
    }));
}

function meds(c, s, ctx) {
  const rec = c.rec;
  const review = s.meds;
  const shown = frozen(rec) && !rec.plan.silent; // the review is decision support: not before the plan is frozen
  const held = new Set(shown ? review.held : []);
  return h("section.clinic-box.meds",
    h("h3", T("用药（含自行用药、中成药、保健品与药膳）")),
    h("p.muted.small", T("按手中产品的说明书填写每日总量；不填写即含量不明。本工作区不建议药物，也不给剂量。")),
    rec.meds.length ? h("div.table-wrap", h("table.clinic-meds",
      h("thead", h("tr", ...[T("产品名称"), T("状态"), T("来源"), T("途径"), T("成分与每日量"), T("备选组"), T("备注"), ""].map((x) => h("th", x)))),
      h("tbody", ...rec.meds.map((m) => medRow(c, ctx, m, held.has(m.id), shown ? review.problems.filter((p) => p.meds.includes(m.id)).map((p) => p.sev) : [])))))
      : h("p.muted", T("尚无记录。")),
    h("div.clinic-add",
      h("select", { "aria-label": T("添加用药"), "data-k": "add-med", on: { change: (e) => { if (e.target.value) addMed(c, ctx, e.target.value); } } },
        h("option", { value: "" }, T("添加用药…")),
        h("optgroup", { label: T("西药与外用药") }, ...PRODUCTS.filter((p) => !p.formula).map((p) => h("option", { value: p.id }, T(p.zh)))),
        h("optgroup", { label: T("中药方剂与中成药") }, ...PRODUCTS.filter((p) => p.formula).map((p) => h("option", { value: p.id }, medName({ product: p.id, name: "" })))),
        h("optgroup", { label: T("药食同源（饮食中的）") }, ...foodHerbs().map((f) => h("option", { value: `food:${f.key}` }, medName({ product: `food:${f.key}`, name: f.zh })))),
        h("option", { value: "custom" }, T("其他（填写名称与成分）")))));
}

/** An entry added: proposed by default (the form's), or as the status given (the guided view's medicines: taken now).  */
function addMed(c, ctx, product, status = "") {
  const rec = c.rec, now = nowMs();
  const m = medFrom(product === "custom" ? "custom" : product, uid("m"), now);
  if (product === "custom") Object.assign(m, { product: "custom", name: "", source: "self" });
  if (status === "current" || status === "proposed") m.status = status;
  rec.meds.push(m);
  log(rec, now, frozen(rec) ? "medicine after freeze" : "medicine", `+${product} (${m.status})`);
  persist(c, ctx);
}

function medRow(c, ctx, m, isHeld, sevs) {
  const rec = c.rec;
  const upd = (what, fn) => change(c, ctx, () => { fn(); log(rec, nowMs(), frozen(rec) ? "medicine after freeze" : "medicine", `${m.id} ${what}`); });
  const worst = ["block", "hold", "caution"].find((x) => sevs.includes(x));
  return h("tr", { class: [isHeld ? "held" : "", worst ? `sev-${worst}` : "", m.status === "stopped" ? "stopped" : ""].join(" ") },
    h("td.nm", m.product === "custom"
      ? textInput(c, ctx, m.name, (v) => { m.name = v; log(rec, nowMs(), "medicine", `${m.id} name`); }, `mn:${m.id}`, { max: 60, placeholder: T("产品名称"), label: T("产品名称") })
      : medName(m),
      isHeld ? h("span.tag.held", T("暂缓")) : null,
      medCheck(c, ctx, kit, m)),
    h("td", sel(Object.entries(MED_STATUS()), m.status, (v) => upd(`status ${v}`, () => { m.status = v; }), `ms:${m.id}`, T("状态"))),
    h("td", sel(Object.entries(MED_SOURCE()), m.source, (v) => upd(`source ${v}`, () => { m.source = v; }), `mo:${m.id}`, T("来源"))),
    h("td", sel(Object.entries(ROUTE()), m.route, (v) => upd(`route ${v}`, () => { m.route = v; }), `mr:${m.id}`, T("途径"))),
    h("td.items", ...m.items.map((x, i) => h("span.item", ingredientName(x.ingredient),
      INGREDIENTS[x.ingredient]?.herb ? null : h("input", { type: "number", min: 0, step: "any", value: x.mg ?? "", placeholder: "mg/d",
        "aria-label": fill(T("{0}每日 mg"), ingredientName(x.ingredient)), "data-k": `mg:${m.id}:${i}`,
        on: { change: (e) => upd(`dose ${x.ingredient}`, () => { const n = Number(e.target.value); x.mg = e.target.value === "" || !Number.isFinite(n) || n < 0 ? null : n; }) } }))),
      m.product === "custom" ? sel([["", T("加成分…")], ...Object.keys(INGREDIENTS).map((k) => [k, ingredientName(k)])], "",
        (v) => { if (v) upd(`ingredient ${v}`, () => { m.items.push({ ingredient: v, mg: null }); }); }, `mi:${m.id}`, T("加成分")) : null),
    h("td", h("input.alt", { type: "text", value: m.alt, maxlength: 8, size: 3, "aria-label": T("备选组"), title: T("互为备选的用药填同一组名（如 A）：每种组合分别核对"),
      "data-k": `ma:${m.id}`, on: { change: (e) => upd("alt", () => { m.alt = e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 8); }) } })),
    h("td", textInput(c, ctx, m.note, (v) => { m.note = v; log(rec, nowMs(), "medicine", `${m.id} note`); }, `mt:${m.id}`, { max: 120, label: T("备注") }),
      // the product's strength, from its package, and when it was actually started and stopped (the review's C02)
      h("details.small.med-more", { open: c.mopen?.[m.id] ?? Boolean(m.strength || m.start || m.stop) },
        h("summary", { on: { click: (e) => { (c.mopen ||= {})[m.id] = !e.currentTarget.parentElement.open; } } }, T("规格与起止")),
        h("label", h("span", T("规格（按包装）")),
          textInput(c, ctx, m.strength, (v) => { m.strength = v; log(rec, nowMs(), "medicine", `${m.id} strength`); }, `mst:${m.id}`, { max: 40, label: T("规格（按包装）") })),
        h("label", h("span", T("实际开始")),
          textInput(c, ctx, m.start, (v) => { m.start = v; log(rec, nowMs(), "medicine", `${m.id} start`); }, `msa:${m.id}`, { max: 20, placeholder: "2026-06-01", label: T("开始（如 2026-06-01）") })),
        h("label", h("span", T("实际停止")),
          textInput(c, ctx, m.stop, (v) => { m.stop = v; log(rec, nowMs(), "medicine", `${m.id} stop`); }, `mso:${m.id}`, { max: 20, placeholder: "2026-06-10", label: T("停止（如 2026-06-10）") })))),
    h("td", h("button.icon-btn", { type: "button", title: T("删除此条"), "aria-label": T("删除此条"),
      on: { click: () => upd("removed", () => { rec.meds = rec.meds.filter((y) => y.id !== m.id); }) } }, icon("x", "sm"))));
}

// ------------------------------------------------------------------ 2 · the initial plan

function plan(c, s, ctx) {
  const rec = c.rec;
  if (frozen(rec)) {
    const snap = rec.plan.snapshot;
    return h("div.clinic-plan",
      h("p.clinic-note", icon("check", "sm"), h("span", fill(T("初始计划已于 {0} 冻结，此前没有显示任何建议。快照含 {1} 项事实、{2} 种用药。"),
        when(rec.plan.frozen), Object.keys(snap?.findings || {}).length, snap?.meds.length || 0))),
      rec.plan.actions.length ? h("ul.clinic-planlist", ...rec.plan.actions.map((a) => h("li", actionName(a)))) : h("p.muted", T("（空）")),
      rec.plan.note ? h("p.clinic-plannote", rec.plan.note) : null,
      rec.plan.silent ? h("p.muted", T("静默模式：建议只记录，不显示。")) : null);
  }
  const has = new Set(rec.plan.actions);
  const toggle = (id) => change(c, ctx, () => {
    rec.plan.actions = has.has(id) ? rec.plan.actions.filter((x) => x !== id) : [...rec.plan.actions, id];
    log(rec, nowMs(), "plan", rec.plan.actions.join(","));
  });
  const box = (id) => h("label.check", h("input", { type: "checkbox", checked: has.has(id), "data-k": `p:${id}`, on: { change: () => toggle(id) } }), h("span", actionName(id)));
  return h("div.clinic-plan",
    h("p.clinic-note", icon("info", "sm"), h("span", T("先写下你自己的计划。冻结之后才显示建议——这样记下的改变才有意义。急症规则不受此限，始终即时提示。"))),
    ...[["required", T("基础处理")], ["optional", T("可选处理")], ["check", T("检查与核对")]].map(([kind, label]) =>
      h("fieldset.clinic-box", h("legend", label), ...ACTIONS.filter((a) => a.kind === kind).map((a) => box(a.id)))),
    h("details.clinic-box", { open: rec.plan.actions.some((a) => DONOT[a]) },
      h("summary", T("路径不推荐的项目（计划中若有，也请勾选）")), ...DO_NOT.map((d) => box(d.id))),
    field(T("计划说明"), h("textarea", { rows: 3, maxlength: 600, "data-k": "plan-note",
      on: { change: (e) => { const v = e.target.value.trim(); if (admit(ctx, v)) change(c, ctx, () => { rec.plan.note = v; log(rec, nowMs(), "plan note"); }); } } }, rec.plan.note)),
    h("label.check", h("input", { type: "checkbox", checked: rec.plan.silent, "data-k": "silent",
      on: { change: (e) => change(c, ctx, () => { rec.plan.silent = e.target.checked; log(rec, nowMs(), "silent", String(rec.plan.silent)); }) } }),
      h("span", T("静默模式：冻结后建议只记录、不显示（评估时作对照）"))),
    h("div.clinic-go",
      h("button.btn.big", { type: "button", "data-k": "freeze", on: { click: () => freezeNow(c, ctx) } },
        icon("check", "sm"), T("冻结初始计划，查看决策支持")),
      h("small.muted", T("冻结时保存此刻已知的全部事实与用药；之后的修改另行记录。"))));
}

// ------------------------------------------------------------------ 3 · the support

/** The plan frozen, and what the support computes at that moment recorded (in silent mode it is never shown, so here).  */
function freezeNow(c, ctx) {
  const rec = c.rec;
  change(c, ctx, () => {
    const now = nowMs();
    freeze(rec, now);
    recordShown(rec, support(rec, { records: c.list, now }), now);
    c.tab = rec.plan.silent ? "decision" : "support";
    c.jump = true;
  });
}

/** The quick mode's freeze: no initial plan of the clinician's own, and the audit saying so.  */
function freezeQuick(c, ctx) {
  const rec = c.rec;
  change(c, ctx, () => {
    const now = nowMs();
    // a plan written before (in the steps or the form) is frozen as it is; "no initial plan" only when there was none
    const none = !rec.plan.actions.length && !rec.plan.note.trim();
    freeze(rec, now);
    if (none) log(rec, now, "quick", "no initial plan");
    recordShown(rec, support(rec, { records: c.list, now }), now);
  });
}

/**
 * The recommended plan adopted into the decision's draft, as ticked (`tick`: each part's key → kept or not): its items
 * added or removed, a reminder accepted or not by its tick — a verdict already given the same way kept, with its reason —;
 * its medicine and formula proposed (entries of their own, sel_…) or, unticked, taken back where a click or an adoption
 * added them (never the patient's or the clinician's own entry).  May be repeated: what it changes each time is
 * written to the audit.  Nothing is signed until the clinician signs.
 */
function adoptPlan(c, ctx, s, draft, tick) {
  const rec = c.rec;
  const m = decisionModel(c, s);
  const d = m.d;
  const asked = new Set([m.prompt, ...m.reminders.map((x) => x.id)].filter(Boolean));
  const verdict = (id, keep) => {
    if (asked.has(id) && d.verdicts[id]?.verdict !== (keep ? "accept" : "reject")) d.verdicts[id] = keep ? { verdict: "accept", reason: "" } : { verdict: "reject", reason: "other" };
  };
  change(c, ctx, () => {
    const now = nowMs();
    const kept = [], dropped = [], added = [], withdrawn = [];
    for (const id of draft.actions) {
      const keep = tick[`a:${id}`] !== false;
      (keep ? kept : dropped).push(id);
      if (keep) d.final.add(id); else d.final.delete(id);
      verdict(id, keep);
    }
    const meds = [...draft.products.map((p) => [`p:${p.product}`, p.product, p.action]), ...(draft.formula ? [[`f:${draft.formula.id}`, draft.formula.product, ""]] : [])];
    for (const [key, product, action] of meds) {
      if (tick[key] !== false) {
        if (!rec.meds.some((x) => x.product === product && x.status !== "stopped")) { rec.meds.push(medFrom(product, uid(SELECTED), now)); added.push(product); }
        if (action) { d.final.add(action); verdict(action, true); }
      } else {
        const n = rec.meds.length;
        rec.meds = rec.meds.filter((x) => !(x.product === product && x.status === "proposed" && x.id.startsWith(SELECTED)));
        if (rec.meds.length < n) withdrawn.push(product);
        // the action goes too, unless the initial plan had it or another of its products is still there
        const others = (ACTION_PRODUCTS[action] || []).some((p) => rec.meds.some((x) => x.product === p && x.status !== "stopped"));
        if (action && !rec.plan.actions.includes(action) && !others) d.final.delete(action);
      }
    }
    d.adopted = true;
    log(rec, now, "adopted", [`+${kept.join(",")}`, dropped.length ? `-${dropped.join(",")}` : "", added.length ? `proposed +${added.join(",")}` : "",
      withdrawn.length ? `proposed -${withdrawn.join(",")}` : ""].filter((x) => x && x !== "+").join("; "));
  });
}

/** What the support says, recorded with the encounter (marked silent: computed, not shown).  @param {any} rec @param {any} s @param {number} now */
function recordShown(rec, s, now) {
  const items = shownItems(s);
  return noteShown(rec, rec.plan.silent ? items.map((x) => `silent:${x}`) : items, now);
}

function supportView(c, s, ctx) {
  const rec = c.rec;
  if (recordShown(rec, s, nowMs())) persist(c, ctx, false);
  if (rec.plan.silent) {
    return h("div.clinic-silent", h("p", T("静默模式：本次的建议已计算并记录，但不显示。")),
      h("button.btn.secondary", { type: "button", on: { click: () => change(c, ctx, () => { rec.plan.silent = false; log(rec, nowMs(), "silent", "false"); }) } }, T("结束静默，显示建议")));
  }
  const hidden = new Set(s.invalid);
  return h("div.clinic-support",
    s.invalid.length ? h("p.clinic-note.warn", icon("warn", "sm"), h("span", fill(T("以下项目未通过显示前的核查，已隐藏：{0}"), joined(s.invalid.map(actionName))))) : null,
    h("div.clinic-q4", attention(c, s, ctx), missed(c, s, ctx), together(c, s), casesPanel(c, s, ctx)),
    h("section.clinic-panel.p-rx", prescriptionsPanel(c, s, ctx, kit)),
    tiers(c, s, ctx, hidden),
    tcm(s, ctx));
}

/** What needs attention now: the working assessment, the alternatives with what supports and argues against each, the next questions. */
function attention(c, s, ctx) {
  const oa = s.oa;
  const crit = oa.criteria === "yes" ? h("p", h("b", T("工作判断：膝骨关节炎（临床诊断，通常无需影像）")), " ", src([["ng226", "1.1.1"]]))
    : oa.criteria === "maybe" ? h("p", h("b", T("骨关节炎的临床诊断尚不能确定")), " — ", fill(T("缺少：{0}"), joined(oa.criteriaWaits.map(findingName))))
      : h("p", h("b", T("不符合骨关节炎的临床诊断标准")));
  const atypical = oa.atypical === "yes"
    ? h("p.warn", fill(T("存在非典型特征：{0}。考虑其他或附加诊断，影像可能有帮助。"), joined(oa.atypicalPresent.map(findingName))), " ", src(ATYPICAL_SRC))
    : oa.atypical === "maybe" ? h("p.muted.small", T("非典型特征尚未全部排除。")) : null;
  return panel("attention", T("现在需要注意什么？"), crit, atypical,
    s.diffs.length ? h("div.table-wrap", h("table.clinic-table",
      h("thead", h("tr", ...[T("考虑"), T("支持"), T("不支持"), T("鉴别要点"), T("检查（仅当结果会改变处理）")].map((x) => h("th", x)))),
      h("tbody", ...s.diffs.map((d) => {
        const x = DIFFERENTIALS.find((y) => y.id === d.id);
        return h("tr", h("td", T(x.zh)), h("td", joined(d.support.map(findingName)) || "—"), h("td", joined(d.against.map(findingName)) || "—"),
          h("td", findingName(d.key), h("small.muted", ` · ${STATE()[d.keyState] || STATE().unknown}`)), h("td", x.test ? T(x.test) : "—", " ", src(d.src)));
      })))) : null,
    h("h4", T("下一步问什么")),
    s.questions.length ? h("ol.clinic-questions", ...s.questions.map((q) => {
      const x = QUESTIONS.find((y) => y.id === q.id);
      return h("li", { class: q.urgent ? "urgent" : "" },
        h("p", h("b", T(x.zh)), q.urgent ? h("span.tag.urgent", T("可能是急症")) : null),
        h("small.muted", fill(T("价值 {0}：对处理的预期改变 × 重要性 − 询问负担"), num(q.value, 2))),
        ...q.findings.map((id) => answer(c, ctx, id)));
    })) : h("p.muted", T("目前没有会改变处理的问题。")));
}

/** What might have been missed: the one reminder, or an empty slot and why. */
function missed(c, s, ctx) {
  const rec = c.rec;
  const p = s.prompt.pick;
  let body;
  if (p) {
    const a = ACTION[p.id];
    const cand = s.candidates.find((x) => x.id === p.id);
    body = h("article.clinic-prompt",
      h("h4", icon("sparkle", "sm"), actionName(p.id)),
      h("p", fill(T("为何考虑：{0}"), T(a.why))),
      cand?.triggeredBy.length ? h("p", fill(T("此患者的触发：{0}"), joined(cand.triggeredBy.map(findingName)))) : null,
      rec.goals.some((g) => a.goals[g]) ? h("p", fill(T("关系到的目标：{0}"), joined(rec.goals.filter((g) => a.goals[g]).map(goalName)))) : null,
      h("p", fill(T("撤回条件：{0}"), T(a.withdraw))),
      h("p", fill(T("复评：{0}"), T(a.review))),
      h("p", src(a.src)),
      scores(p, rec.settings.rarity),
      h("p.muted.small", T("在「决策」中采纳或不采纳，理由会被记录。")));
  } else {
    body = h("div.clinic-empty", h("p", T("这一栏留空。")), h("p.muted", PROMPT_WHY()[s.prompt.why] || ""));
  }
  return panel("missed", T("可能遗漏了什么？"), body,
    s.prompt.considered.length ? h("details.clinic-considered", h("summary", fill(T("考虑过的候选（{0}）"), s.prompt.considered.length)),
      h("div.table-wrap", h("table.clinic-table.compact",
        h("thead", h("tr", ...["", "B", "G", "D", "R", "T", T("未通过")].map((x) => h("th", x)))),
        h("tbody", ...s.prompt.considered.map((x) => h("tr", h("td", actionName(x.id)), ...[x.B, x.G, x.D, x.R, x.T].map((v) => h("td.num", num(v, 2))),
          h("td", x.fails.map((f) => FAIL()[f] || f).join(sep()) || "—"))))))) : null,
    promptSettings(c, ctx));
}

function scores(p, rarity) {
  const f = p.freq;
  const rows = [
    ["B", p.B, T("获益分：0.35E + 0.30F + 0.20P + 0.15A − 0.25U")],
    ["G", p.G, T("对患者目标的增益（计划尚未覆盖的部分）")],
    ["D", p.D, T("与计划中项目的差异（1 − 最大 Jaccard 相似度）")],
    ["R", p.R, rarity ? fill(T("少见度：{0}中记录 {1}/{2}，单侧 95% Wilson 上界 {3}"), FREQ_SOURCE()[f.source], f.k, f.n, num(f.H, 3)) : T("少见度项已关闭")],
    ["T", p.T, rarity ? T("0.45B + 0.25G + 0.20D + 0.10R；须 B ≥ 0.65、G ≥ 0.50、D ≥ 0.40、T ≥ 0.68") : T("(0.45B + 0.25G + 0.20D) / 0.90；不要求少见")],
  ];
  return h("table.clinic-table.compact.scores", h("tbody", ...rows.map(([k, v, text]) => h("tr", { class: k === "T" ? "total" : "" }, h("th", k), h("td.num", num(v, 3)), h("td", text)))));
}

function promptSettings(c, ctx) {
  const rec = c.rec;
  const set = (what, fn) => change(c, ctx, () => { fn(); log(rec, nowMs(), "settings", what); });
  return h("details.clinic-settings", h("summary", T("提示的设置")),
    h("label.check", h("input", { type: "checkbox", checked: rec.settings.rarity, "data-k": "rarity",
      on: { change: (e) => set(`rarity ${e.target.checked}`, () => { rec.settings.rarity = e.target.checked; }) } }),
      h("span", T("计入少见度 R（关闭时 T 按其余三项重新加权，也不要求少见：作消融比较）"))),
    rec.synthetic ? group(T("演示用的记录"), seg(Object.entries(DENOMINATOR()), rec.settings.denominator,
      (v) => set(`denominator ${v}`, () => { rec.settings.denominator = v; }), "denominator", T("演示用的记录")))
      : h("p.muted.small", T("去标识病例的分母来自本浏览器中近12个月已决策的去标识病例。")));
}

/** Whose cases are worth reading: similar ones, those to compare, the physicians, the clinician's own. */
function casesPanel(c, s, ctx) {
  const k = s.cases;
  if (!k) return panel("cases", T("哪些病例值得读？"), h("p.muted", T("急症优先：暂不检索病例。")));
  const rec = c.rec;
  const tab = c.caseTab || "similar";
  const tabs = [["similar", fill(T("相似（{0}）"), k.similar.length)], ["compare", fill(T("对照（{0}）"), k.compare.length)], ["people", T("医家")],
    ["mine", fill(T("我的病例（{0}）"), k.mine.length)]];
  const shown = rec.settings.preferOn && c.neutral ? k.neutral : k.similar;
  const content = {
    similar: () => [
      rec.settings.preferOn ? h("label.check.small", h("input", { type: "checkbox", checked: Boolean(c.neutral), on: { change: (e) => { c.neutral = e.target.checked; ctx.redraw(); } } }),
        h("span", T("显示不含偏好的中立排序"))) : null,
      shown.length ? h("div.clinic-cases", ...shown.map((x) => caseCard(ctx, x))) : h("p.muted", T("没有足够相似的历史病例。")),
      h("p.muted.small", [k.weak ? fill(T("另有 {0} 例相似度低于 0.10，未列出。"), k.weak) : "",
        k.abstained.length ? fill(T("{0} 例没有可比较的记录，不评分。"), k.abstained.length) : ""].filter(Boolean).join(" "))],
    compare: () => (k.compare.length ? k.compare.map((x) => compareCard(c, ctx, x)) : [h("p.muted", T("没有需要对照的病例；原文未说明时留空。"))]),
    people: () => [people(c, ctx, k)],
    mine: () => (k.mine.length ? [h("ul.clinic-mine", ...k.mine.map((m) => h("li",
      h("button.linkish", { type: "button", on: { click: () => ctx.open(m.id) } }, m.patient), " · ", day(m.at), " · ",
      joined(m.final.map(actionName)) || "—", m.followed ? ` · ${OUTCOME()[m.followed]}` : "", ` · S ${num(m.match.S, 2)}`)))]
      : [h("p.muted", T("本浏览器中还没有你已决策的相似病例。"))]),
  }[tab]();
  return panel("cases", T("哪些病例值得读？"),
    h("div.clinic-subtabs", { role: "tablist" }, ...tabs.map(([id, label]) => h("button", { type: "button", role: "tab", class: tab === id ? "on" : "",
      "aria-selected": String(tab === id), "data-k": `ct:${id}`, on: { click: () => { c.caseTab = id; ctx.redraw(); } } }, label))),
    ...content,
    h("p.muted.small", T("历史病例只能提示该问什么，不能单独作为治疗依据；其中所载的方药与用量是历史记录，不会进入计划。")),
    scholarly(s));
}

const where = (x) => [bookName(x.book), T(x.volume), T(x.section), fill(T("第 {0} 页"), x.page)].join(" · ");
const caseLabel = (id) => { const x = CASES.find((y) => y.id === id); return x ? `${personName(x.who)} · ${T(x.section)}` : id; };

function caseCard(ctx, x) {
  const m = x.match;
  return h("article.clinic-case",
    h("header", h("b", personName(x.who)), h("span.muted", ` ${eraName(x.who)} · ${where(x)}`)),
    h("p", quote(x.quote)),
    h("p.small", h("span.lb", T("原书的解释：")), T(x.reading), " ", quote(x.readingQuote), x.approach ? h("span.muted", ` (${approachName(x.approach)})`) : null),
    h("p.small", h("span.lb", T("共有：")), joined(m.shared.map(findingName)) || "—"),
    m.divergent.length ? h("p.small", h("span.lb", T("不同：")), joined(m.divergent.map(findingName))) : null,
    m.missing.length ? h("p.small", h("span.lb", T("病例记载、此患者未知（可问）：")), joined(m.missing.map(findingName))) : null,
    x.regimen ? h("p.small", h("span.lb", T("原书所载治法与用量：")), quote(x.regimen)) : null,
    h("p.small", h("span.lb", T("后来：")), T(x.course), " · ", CASE_OUTCOME()[x.outcome]),
    ...x.flags.map((f) => h("p.warn.small", icon("warn", "sm"), " ", T(FLAGS[f]))),
    h("p.small.muted", fill(T("相似度 S {0} · 覆盖 {1} · 冲突 {2}"), num(m.S, 2), num(m.coverage, 2), num(m.conflict, 2)), x.bonus ? fill(T(" · 偏好加分 {0}"), num(x.bonus, 2)) : ""),
    h("div.row",
      h("button.btn.secondary.sm", { type: "button", on: { click: () => ctx.openPassage(x.pid, x.quote) } }, icon("book", "sm"), T("原文")),
      x.comment ? h("button.btn.secondary.sm", { type: "button", on: { click: () => ctx.openPassage(x.comment, null) } }, T("按语")) : null,
      ...x.cluster.map((pid) => h("button.btn-ghost.sm", { type: "button", title: T("同一病例的另一处记载"), on: { click: () => ctx.openPassage(pid, null) } },
        bookName(pid.split(".")[0])))));
}

function compareCard(c, ctx, x) {
  const k = x.card;
  if (x.kind === "contradiction") {
    return h("article.clinic-case.contra",
      h("header", h("span.tag.warn", T("关键不一致")), " ", h("b", personName(k.who)), h("span.muted", ` · ${where(k)}`)),
      h("p", quote(k.quote)),
      h("p.small", fill(T("此病例与患者在{0}上相反，不算作相似病例。"), joined(x.findings.map(findingName)))),
      x.ask ? h("div", h("p.small", fill(T("可问：{0}"), findingName(x.ask))), answer(c, ctx, x.ask)) : null,
      h("div.row", h("button.btn.secondary.sm", { type: "button", on: { click: () => ctx.openPassage(k.pid, k.quote) } }, icon("book", "sm"), T("原文"))));
  }
  if (x.kind === "commentary") {
    return h("article.clinic-case.comment",
      h("header", h("span.tag", T("后世评论")), " ", h("b", personName(k.disagree.who)), h("span.muted", ` → ${personName(k.who)}`)),
      h("p", quote(k.disagree.quote)),
      h("div.row", h("button.btn.secondary.sm", { type: "button", on: { click: () => ctx.openPassage(k.disagree.pid, k.disagree.quote) } }, icon("book", "sm"), T("原文"))));
  }
  const o = x.other;
  return h("article.clinic-case.readings",
    h("header", h("span.tag", T("两种解释"))),
    h("p.small", h("b", personName(k.who)), ": ", T(k.reading), h("span.muted", ` (${approachName(k.approach)})`)),
    h("p.small", h("b", personName(o.who)), ": ", T(o.reading), h("span.muted", ` (${approachName(o.approach)})`)),
    x.ask ? h("div", h("p.small", fill(T("能区分两者的观察：{0}"), findingName(x.ask))), answer(c, ctx, x.ask))
      : h("p.muted.small", T("原文没有说明差异从何而来：留作未解决。")));
}

function people(c, ctx, k) {
  const rec = c.rec;
  const set = (what, fn) => change(c, ctx, () => { fn(); log(rec, nowMs(), "settings", what); });
  return h("div",
    h("p.muted.small", fill(T("先隐去姓名匹配病例，再按医家汇总：M = (n·m + κ·m₀)/(n + κ)，κ = 5，m₀ = {0}；A = 0.65M + 0.20Q + 0.15P。"), num(k.m0, 3))),
    h("div.table-wrap", h("table.clinic-table.compact",
      h("thead", h("tr", ...[T("医家"), "n", "m", "M", "Q", "P", "A", T("偏好")].map((x) => h("th", x)))),
      h("tbody", ...k.practitioners.map((p) => h("tr",
        h("td", personName(p.who), h("small.muted", ` ${eraName(p.who)}`)), h("td.num", p.n), ...[p.m, p.M, p.Q, p.P, p.A].map((v) => h("td.num", num(v, 2))),
        h("td", h("input", { type: "checkbox", checked: rec.settings.prefer.includes(p.who), "aria-label": fill(T("偏好：{0}"), personName(p.who)), "data-k": `pref:${p.who}`,
          on: { change: (e) => set(`prefer ${p.who} ${e.target.checked}`, () => {
            rec.settings.prefer = e.target.checked ? [...rec.settings.prefer, p.who] : rec.settings.prefer.filter((w) => w !== p.who);
          }) } }))))))),
    h("label.check", h("input", { type: "checkbox", checked: rec.settings.preferOn, "data-k": "prefer-on",
      on: { change: (e) => set(`prefer on ${e.target.checked}`, () => { rec.settings.preferOn = e.target.checked; }) } }),
      h("span", T("使用偏好（仅当 S ≥ 0.55 且无关键不一致时，最多加 0.06 分；急症与禁忌不受影响）"))),
    h("p.muted.small", T("n：独立病例数（每位最多 10 例）；m：平均相似度；Q：记载完整性与归属可信度；P：偏好。")));
}

function scholarly(s) {
  if (!s.scholarly.length) return null;
  return h("details.clinic-scholarly", h("summary", fill(T("学术视图：历史记载的方法（{0}）"), s.scholarly.length)),
    h("p.muted.small", T("这些方法只见于历史记载，仅供学术比较：不是临床建议，不会进入计划。")),
    h("ul", ...s.scholarly.map((x) => h("li", historicalName(x.id), h("small.muted", ` — ${caseLabel(x.from)}`),
      ...x.flags.map((f) => h("span.tag.warn", T(FLAGS[f])))))));
}

/** Whether the plan can be used together: the medication review. */
function together(c, s) {
  const r = s.meds;
  const rec = c.rec;
  const name = (id) => { const m = rec.meds.find((x) => x.id === id); return m ? medName(m) || id : id; };
  const multi = r.sums.filter((x) => x.meds.length > 1);
  return panel("together", T("计划能否一起用？"),
    r.problems.length ? h("ul.clinic-problems", ...r.problems.map((p) => h("li", { class: `sev-${p.sev}` },
      h("span.sev", SEV()[p.sev]), " ", message(p.zh, p.args),
      h("small.muted", ` — ${joined(p.meds.map(name))}`),
      p.when.length ? h("small.muted", ` · ${fill(T("仅在备选组合 {0} 时"), p.when.map((w) => w.split("+").map(name).join(" + ")).join(" / "))}`) : null,
      " ", src(p.src))))
      : h("p", icon("check", "sm"), " ", T("在下列核对范围内没有发现问题。")),
    r.held.length ? h("p.warn", fill(T("暂缓：{0}。须由医师或药师解决后再用。"), joined(r.held.map(name)))) : null,
    multi.length ? h("div.table-wrap", h("table.clinic-table.compact",
      h("thead", h("tr", ...[T("成分"), T("途径"), T("每日合计"), T("来自")].map((x) => h("th", x)))),
      h("tbody", ...multi.map((x) => h("tr", h("td", ingredientName(x.ingredient)), h("td", ROUTE()[x.route] || x.route),
        h("td.num", x.total === null ? T("含量不明") : `${num(x.total)} mg`), h("td", joined(x.meds.map(name)))))))) : null,
    r.scenarios > 1 ? h("p.muted.small", fill(T("按备选分别核对了 {0} 种组合。"), r.scenarios)) : null,
    r.together ? h("p.warn.small", fill(T("备选组合过多（{0} 种）：已把所有备选放在一起核对，结果可能偏严。"), r.together)) : null,
    h("details", h("summary", T("核对了什么")), h("ul.small", ...r.checked.map((x) => h("li", T(x))))),
    h("p.muted.small", T(r.notChecked)),
    h("p.muted.small", T("未解决的问题交给谁、何时复核，在「决策」中填写。")));
}

/** Every action of the pathway in its tier, and what the plan has that the pathway does not offer. */
function tiers(c, s, ctx, hidden) {
  const shown = s.candidates.filter((x) => x.tier !== "none" && !hidden.has(x.id));
  const doNot = s.doNot.filter((d) => d.inPlan);
  return h("section.clinic-box.tiers",
    h("h3", T("路径中的全部项目")),
    ...["required", "optional", "pending", "prohibited", "suppressed"].map((t) => {
      const cs = shown.filter((x) => x.tier === t).sort((a, b) => (b.B ?? 0) - (a.B ?? 0));
      return cs.length ? h("div.clinic-tier", { class: `t-${t}` }, h("h4", h("span.tier", TIER()[t]), h("small.muted", ` ${TIER_HELP()[t]}`)),
        h("ul", ...cs.map((x) => candidateRow(c, ctx, x)))) : null;
    }),
    doNot.length ? h("div.clinic-tier.t-donot", h("h4", h("span.tier", T("计划中有、路径不推荐")), h("small.muted", ` ${T("列出理由，由医师决定")}`)),
      h("ul", ...doNot.map((d) => h("li",
        h("b", actionName(d.id)), d.lifted ? h("span.tag.ok", T("此患者不在此列")) : null,
        DONOT[d.id].except ? h("small.muted", ` (${T(DONOT[d.id].except)})`) : null,
        d.differs ? h("small.muted", ` ${T("其他地区的指南可能不同。")}`) : null, " ", src(d.src))))) : null);
}

function candidateRow(c, ctx, x) {
  const isOpen = Boolean(c.expanded?.has(x.id));
  const pair = (dt, dd) => [h("dt", dt), h("dd", dd)];
  return h("li.clinic-cand", { class: x.inPlan ? "in-plan" : "" },
    h("button.cand-head", { type: "button", "aria-expanded": String(isOpen), "data-k": `cand:${x.id}`,
      on: { click: () => { c.expanded ||= new Set(); if (isOpen) c.expanded.delete(x.id); else c.expanded.add(x.id); ctx.redraw(); } } },
      icon(isOpen ? "chevdown" : "chev", "sm"), h("span.nm", actionName(x.id)),
      x.inPlan ? h("span.tag.ok", T("计划中")) : x.tier === "required" ? h("span.tag.warn", T("计划中没有")) : null,
      x.B !== null ? h("span.b", `B ${num(x.B, 2)}`) : null),
    x.reasons.length ? h("p.small.reasons", x.reasons.map((r) => message(r.zh, r.args)).join(sep())) : null,
    isOpen ? h("dl.cand-detail",
      pair(T("为何考虑"), T(x.why)),
      x.eligibleOn.length ? pair(T("此患者的依据"), joined(x.eligibleOn.map(findingName))) : null,
      x.contrary.length ? pair(T("不利的发现"), joined(x.contrary.map(findingName))) : null,
      x.missing.length ? pair(T("缺少的事实"), joined(x.missing.map(findingName))) : null,
      pair(T("风险"), RISK()[x.risk]),
      pair(T("撤回条件"), T(x.withdraw)),
      pair(T("复评"), T(x.review)),
      pair(T("来源"), h("span", ...x.evidence.flatMap((r, i) => {
        const u = refUrl(r);
        return [i ? "; " : "", u ? h("a", { href: u, target: "_blank", rel: "noopener noreferrer" }, refText(r)) : refText(r)];
      }))),
      x.parts ? pair(T("获益分的组成"), `E ${num(x.parts.E, 2)} · F ${num(x.parts.F, 2)} · P ${num(x.parts.P, 2)} · A ${num(x.parts.A, 2)} · U ${num(x.parts.U, 2)}`) : null) : null);
}

/** The traditional reading, judged apart: each pattern with what supports and argues against it, and its passage. */
function tcm(s, ctx) {
  const t = s.tcm;
  return h("section.clinic-box.tcm",
    h("h3", T("中医辨证（单独判断）")),
    h("p.muted.small", T("与生物医学评估分开呈现；只依据记录的四诊信息与原文，不生成处方。")),
    t.unresolved ? h("p.warn", UNRESOLVED()[t.why]) : null,
    t.list.length ? h("ul.clinic-patterns", ...t.list.map((p) => h("li", { class: `ps-${p.status}` },
      h("b", T(p.zh)), " ", h("span.tag", PATTERN_STATUS()[p.status]),
      p.support.length ? h("p.small", h("span.lb", T("支持：")), joined(p.support.map(findingName))) : null,
      p.against.length ? h("p.small", h("span.lb", T("不支持：")), joined(p.against.map(findingName))) : null,
      p.missing.length ? h("p.small.muted", h("span.lb", T("尚未记录：")), joined(p.missing.map(findingName))) : null,
      h("p.small", h("button.linkish", { type: "button", on: { click: () => ctx.openPassage(p.pid, p.quote) } }, quote(p.quote)),
        h("span.muted", ` — ${bookName(p.pid.split(".")[0])}`)))))
      : h("p.muted", T("没有可判断的证型。")));
}

// ------------------------------------------------------------------ 4 · the decision

function draftFrom(rec) {
  const x = rec.decision;
  return { id: rec.id, final: new Set(x ? x.final : rec.plan.actions), verdicts: structuredClone(x?.verdicts || {}), role: x?.role || "physician",
    reviewOn: x?.reviewOn || "", handoff: x?.handoff || "", note: x?.note || "", manual: x?.manual || "" };
}

/**
 * What the decision asks, for the form and the guided view alike: its draft (one per encounter), the reminder and the
 * required items the plan lacks (each needs a verdict), what else may be added, and what stops the signing.
 */
function decisionModel(c, s) {
  const rec = c.rec;
  const d = (c.dds ||= {})[rec.id] ||= draftFrom(rec); // a draft per encounter, kept while another is open
  const visible = !rec.plan.silent;
  const hidden = new Set(s.invalid);
  const notInPlan = s.candidates.filter((x) => !x.inPlan && x.tier !== "none" && x.tier !== "suppressed" && !hidden.has(x.id));
  const prompt = visible ? s.prompt.pick?.id || "" : "";
  const reminders = visible ? notInPlan.filter((x) => x.tier === "required" && x.id !== prompt) : [];
  const others = visible ? notInPlan.filter((x) => (x.tier === "optional" || x.tier === "pending") && x.id !== prompt) : [];
  const prohibited = visible ? notInPlan.filter((x) => x.tier === "prohibited") : [];
  const open = [prompt, ...reminders.map((x) => x.id)].filter(Boolean).filter((id) => !d.verdicts[id]);
  // what stops signing: a verdict not given; an item of the final plan contraindicated, or on hold without a handoff; an
  // urgent finding without one (engine.js, signProblems: the same check the signing makes)
  // routine care closed (gate.js): nothing routine to judge or sign — the handoff alone, the plan's items paused
  const closed = !s.gate.routine;
  const problems = [...open.length && !closed ? [fill(T("尚未判断：{0}"), joined(open.map(actionName)))] : [],
    ...signProblems(rec, { final: closed ? [] : [...d.final], handoff: d.handoff, manual: d.manual, resume: Boolean(d.resume) }, nowMs()).map((p) => message(p.zh, p.args))];
  return { d, prompt: closed ? "" : prompt, reminders: closed ? [] : reminders, others: closed ? [] : others, prohibited, problems, closed };
}

/** Accepted or not, with the reason when not.  */
function verdictWidget(c, ctx, d, id) {
  const v = d.verdicts[id];
  return h("div.clinic-verdict",
    seg([["accept", T("采纳")], ["reject", T("不采纳")]], v?.verdict || "", (val) => {
      d.verdicts[id] = { verdict: val, reason: val === "reject" ? v?.reason || "other" : "" };
      if (val === "accept") d.final.add(id); else d.final.delete(id);
      ctx.redraw();
    }, `v:${id}`, actionName(id)),
    v?.verdict === "reject" ? sel(Object.entries(REASONS()), v.reason, (r) => { v.reason = r; ctx.redraw(); }, `vr:${id}`, T("理由")) : null);
}

const roleSelect = (d) => sel(Object.entries(ROLES()), d.role, (v) => { d.role = v; }, "role", T("签署人角色（不填姓名）"));

/** The decision signed: what the support said recorded with it, then the engine's own check (sign).  */
function signNow(c, s, ctx) {
  const rec = c.rec;
  const d = decisionModel(c, s).d;
  archive(c, ctx, () => {
    const now = nowMs();
    recordShown(rec, s, now);
    // routine care closed (gate.js): the handoff alone — the plan's items stay in the record, paused
    sign(rec, { final: s.gate.routine ? [...d.final] : [], verdicts: d.verdicts, role: d.role, reviewOn: d.reviewOn, handoff: d.handoff, note: d.note,
      manual: d.manual, resume: Boolean(d.resume) }, now);
  }).then((ok) => {
    if (!ok) return;
    c.amend = null;
    delete c.dds[rec.id];
    ctx.redraw();
  });
}

/**
 * A signature — the formal record — made only where it lasts (the review's G02): refused while this browser keeps the
 * cases in the page alone (a private window: gone when it closes), and taken back if it could not be written.
 * @param {() => void} fn the signature @returns {Promise<boolean>} whether it was signed and kept
 */
async function archive(c, ctx, fn) {
  if (!(await store.durable())) {
    ctx.toast(T("本浏览器只能把病例暂存在页面中（如隐私窗口），关闭即丢失：不能正式签署。请在能保存病例的浏览器窗口中签署，或先导出备份。"), "err", 9000);
    return false;
  }
  const rec = c.rec;
  const before = structuredClone(rec);
  try { fn(); } catch (err) { ctx.toast(String(/** @type {any} */ (err)?.message || err), "err", 5000); return false; }
  try {
    await store.saveEncounter(rec);
  } catch (err) {
    // not written: the signature taken back, the record as it was
    c.rec = before;
    const i = c.list.findIndex((r) => r.id === before.id);
    if (i >= 0) c.list[i] = before;
    ctx.toast(/** @type {any} */ (err)?.name === "IdentifierError" ? T("含有身份信息：未保存，未签署") : T("未能保存到本浏览器：未签署"), "err", 9000);
    ctx.redraw();
    return false;
  }
  persist(c, ctx);
  return true;
}

/**
 * A candidate clicked: a product proposed (added to the medicines as 拟用, and its pathway action to the decision's draft)
 * or taken back; nothing is prescribed, and the medication review checks it with everything else.
 */
function selectProduct(c, ctx, product, action, on) {
  const rec = c.rec;
  const d = (c.dds ||= {})[rec.id] ||= draftFrom(rec);
  change(c, ctx, () => {
    const now = nowMs();
    if (on) {
      // an entry of its own (sel_…): a click takes back only what a click added, never the patient's or the clinician's entry
      if (!rec.meds.some((m) => m.product === product && m.status !== "stopped")) rec.meds.push(medFrom(product, uid(SELECTED), now));
      if (action) d.final.add(action);
      log(rec, now, "selected", `+${product}${action ? ` (${action})` : ""}`);
    } else {
      rec.meds = rec.meds.filter((m) => !(m.product === product && m.status === "proposed" && m.id.startsWith(SELECTED)));
      // the action goes too, unless the initial plan had it or another of its products is still proposed
      const others = (ACTION_PRODUCTS[action] || []).some((p) => rec.meds.some((m) => m.product === p && m.status !== "stopped"));
      if (action && !rec.plan.actions.includes(action) && !others) d.final.delete(action);
      log(rec, now, "selected", `-${product}`);
    }
  });
}

/** An action with no product (an injection) clicked into the decision's draft, or out of it.  */
function selectAction(c, ctx, action, on) {
  const rec = c.rec;
  const d = (c.dds ||= {})[rec.id] ||= draftFrom(rec);
  if (on) d.final.add(action); else d.final.delete(action);
  change(c, ctx, () => log(rec, nowMs(), "selected", `${on ? "+" : "-"}${action}`));
}

/** A record kept as it is — the one given, not whichever is open now (a request that outlives a switch of encounter). */
function keep(c, ctx, rec) {
  const i = c.list.findIndex((r) => r.id === rec.id);
  if (i >= 0) c.list[i] = rec; else c.list.unshift(rec);
  store.saveEncounter(rec).catch((err) => ctx.toast(err?.name === "IdentifierError" ? T("含有身份信息：未保存") : T("未能保存到本浏览器"), "err", 5000));
}

/** A medicine's status changed (the guided view's medicines: taken now, or proposed).  */
function setMedStatus(c, ctx, m, status) {
  change(c, ctx, () => { m.status = status; log(c.rec, nowMs(), frozen(c.rec) ? "medicine after freeze" : "medicine", `${m.id} status ${status}`); });
}

/** The form, at one of its steps.  */
function toForm(c, ctx, tab) {
  c.mode = "form";
  storage.set(MODE_KEY, "form");
  c.tab = tab;
  c.tabFor = c.rec.id;
  c.jump = true;
  ctx.redraw();
}

function decision(c, s, ctx) {
  const rec = c.rec;
  if (rec.decision && c.amend !== rec.id) return decided(c, s, ctx);
  const { d, prompt, reminders, others, prohibited, problems, closed } = decisionModel(c, s);
  const redraw = () => ctx.redraw();
  const verdict = (id) => verdictWidget(c, ctx, d, id);
  return h("div.clinic-decision",
    c.amend === rec.id ? h("p.clinic-note", icon("edit", "sm"), h("span", T("修订决策：新签署的决策成为当前决策；原决策完整保留在修订历史中。"))) : null,
    closed ? h("p.clinic-note.warn", icon("warn", "sm"), h("span", T(WHY[s.gate.why]), " — ", T("只签交接；初始计划中的项目与拟用药物保留在记录中，暂停，风险排除后重新评估。"))) : null,
    h("section.clinic-box",
      h("h3", T("初始计划中的项目")),
      rec.plan.actions.length ? h("ul.clinic-checks", ...rec.plan.actions.map((id) => {
        const cand = s.candidates.find((x) => x.id === id);
        return h("li", h("label.check", h("input", { type: "checkbox", checked: !closed && d.final.has(id), disabled: closed, "data-k": `keep:${id}`,
          on: { change: (e) => { if (e.target.checked) d.final.add(id); else d.final.delete(id); redraw(); } } }), h("span", actionName(id))),
          cand && (cand.tier === "pending" || cand.tier === "prohibited") ? h("small.warn", ` ${TIER()[cand.tier]}: ${cand.reasons.map((r) => message(r.zh, r.args)).join(sep())}`) : null,
          DONOT[id] ? h("small.warn", ` ${T("路径不推荐")}`) : null);
      })) : h("p.muted", T("（空）"))),
    prompt ? h("section.clinic-box.prompt", h("h3", T("可能遗漏的一项")), h("div.clinic-decide-row", h("b", actionName(prompt)), verdict(prompt))) : null,
    reminders.length ? h("section.clinic-box", h("h3", T("提醒：计划中没有的必需项目")),
      ...reminders.map((x) => h("div.clinic-decide-row", h("span", actionName(x.id)), verdict(x.id)))) : null,
    others.length ? h("details.clinic-box", { open: others.some((x) => d.final.has(x.id)) }, h("summary", fill(T("其他可加入的项目（{0}）"), others.length)),
      h("ul.clinic-checks", ...others.map((x) => h("li", h("label.check", h("input", { type: "checkbox", checked: d.final.has(x.id), "data-k": `add:${x.id}`,
        on: { change: (e) => { if (e.target.checked) d.final.add(x.id); else d.final.delete(x.id); redraw(); } } }), h("span", actionName(x.id))),
        x.tier === "pending" ? h("small.warn", ` ${TIER().pending}: ${x.reasons.map((r) => message(r.zh, r.args)).join(sep())}`) : null)))) : null,
    prohibited.length ? h("p.muted.small", fill(T("禁用、不能在此采纳：{0}。若禁忌的依据有误，请先修改事实。"), joined(prohibited.map((x) => actionName(x.id))))) : null,
    h("section.clinic-box",
      h("h3", T("签署")),
      h("div.clinic-grid",
        field(T("签署人角色（不填姓名）"), roleSelect(d)),
        field(T("复核日期"), h("input", { type: "date", value: d.reviewOn, "data-k": "reviewOn", on: { change: (e) => { d.reviewOn = e.target.value; } } }))),
      field(T("交接：交给哪个角色、什么事项"), h("input", { type: "text", value: d.handoff, maxlength: 200, placeholder: T("如：药师——核对感冒药的成分与含量"), "data-k": "handoff",
        on: { change: (e) => { if (admit(ctx, e.target.value)) { d.handoff = e.target.value.trim(); redraw(); } } } })),
      field(T("说明"), h("textarea", { rows: 2, maxlength: 600, "data-k": "dnote", on: { change: (e) => { if (admit(ctx, e.target.value)) d.note = e.target.value.trim(); } } }, d.note)),
      manualField(ctx, kit, d, s.knowledge.lapsed || [], "manual"),
      resumeBox(c, ctx, d, closed ? [] : [...d.final], "resume")),
    problems.length ? h("ul.clinic-blockers", ...problems.map((p) => h("li", p))) : null,
    h("div.clinic-go",
      h("button.btn.big", { type: "button", disabled: problems.length > 0, "data-k": "decide", on: { click: () => signNow(c, s, ctx) } }, icon("check", "sm"), T("签署决策")),
      c.amend === rec.id ? h("button.btn.secondary", { type: "button", on: { click: () => { c.amend = null; delete c.dds[rec.id]; redraw(); } } }, T("取消")) : null,
      h("small.muted", T("签署的是你的决策；本工作区不开具处方。"))));
}

/**
 * What a closed gate paused with a decision, and what a later one took up again once reviewed (the review's A03).
 * @param {any} rec @param {any} d
 */
export function pausedLines(rec, d) {
  return [d.paused?.length ? h("p", h("span.lb", T("暂停的项目（风险排除后重新评估）：")), joined(d.paused.map((/** @type {string} */ y) => message("{0}", [pausedArg(rec, y)])))) : null,
    d.resumed?.length ? h("p.small", h("span.lb", T("已恢复（复核后）：")), joined(d.resumed.map((/** @type {string} */ y) => message("{0}", [pausedArg(rec, y)])))) : null];
}

/**
 * The confirmation a decision needs to take up again what the one before it paused (record.js reactivated): shown only
 * then.  @param {any} d the draft @param {string[]} final what it would sign @param {string} key
 */
function resumeBox(c, ctx, d, final, key) {
  if (!reactivated(c.rec, { final }).length) return null;
  return h("label.check", h("input", { type: "checkbox", checked: Boolean(d.resume), "data-k": key, on: { change: (e) => { d.resume = e.target.checked; ctx.redraw(); } } }),
    h("span", T("我已重新评估此前暂停的项目，风险已排除")));
}

function decided(c, s, ctx) {
  const rec = c.rec;
  const d = rec.decision;
  return h("div.clinic-decision",
    h("p.clinic-note", icon("check", "sm"), h("span", fill(T("{0} 于 {1} 签署；复核日期 {2}。"), roleName(d.role), when(d.at), d.reviewOn || "—"))),
    h("section.clinic-box", h("h3", T("最终计划")),
      d.final.length ? h("ul.clinic-planlist", ...d.final.map((a) => h("li", { class: d.added.includes(a) ? "added" : "" }, actionName(a),
        d.added.includes(a) ? h("span.tag.ok", T("新增")) : null))) : h("p.muted", T("（空）")),
      d.removed.length ? h("p.small", h("span.lb", T("较初始计划删除：")), joined(d.removed.map(actionName))) : null),
    Object.keys(d.verdicts).length ? h("section.clinic-box", h("h3", T("对所示建议的判断")),
      h("ul", ...Object.entries(d.verdicts).map(([id, v]) => h("li", itemName(id), ": ", h("b", v.verdict === "accept" ? T("采纳") : T("不采纳")),
        v.reason ? ` — ${reasonName(v.reason)}` : "")))) : null,
    d.handoff ? h("p", h("span.lb", T("交接：")), d.handoff) : null,
    d.note ? h("p", d.note) : null,
    d.manual ? h("p", h("span.lb", T("人工复核：")), d.manual) : null,
    ...pausedLines(rec, d),
    changesSince(c, ctx, () => { c.amend = rec.id; if (c.dds) delete c.dds[rec.id]; ctx.redraw(); }),
    revisionsList(rec, (x) => joined(x.final.map(actionName)) || T("（空）")),
    h("div.clinic-go",
      h("button.btn", { type: "button", on: { click: () => { c.tab = "followup"; c.jump = true; ctx.redraw(); } } }, T("记录随访")),
      h("button.btn.secondary", { type: "button", "data-k": "amend", on: { click: () => { c.amend = rec.id; if (c.dds) delete c.dds[rec.id]; ctx.redraw(); } } }, icon("edit", "sm"), T("修订决策")),
      h("button.btn.secondary", { type: "button", on: { click: () => openNew(c, ctx, nextVisit(rec, uid("cl_"), nowMs())) } }, icon("plus", "sm"), T("下一次就诊"))));
}

// ------------------------------------------------------------------ 5 · what happened next

function followup(c, s, ctx) {
  const rec = c.rec;
  if (!rec.decision) return h("p.muted", T("先签署决策。"));
  const f = (c.fus ||= {})[rec.id] ||= { on: today(), outcome: "", walk: "", pain: "", used: new Set(), done: new Set(), note: "" };
  const finalPlan = rec.decision.final;
  const checks = (set, key) => h("div.chips", ...finalPlan.map((a) => chip(actionName(a), set.has(a), () => { if (set.has(a)) set.delete(a); else set.add(a); ctx.redraw(); }, `${key}:${a}`)));
  const number = (key, label, max) => field(label, h("input", { type: "number", min: 0, max, value: f[key], "data-k": `fu-${key}`, on: { change: (e) => { f[key] = e.target.value; } } }));
  return h("div.clinic-followup",
    rec.followups.length ? h("section.clinic-box", h("h3", T("已记录的随访")),
      h("div.table-wrap", h("table.clinic-table.compact",
        h("thead", h("tr", ...[T("日期"), T("结局"), T("步行（米）"), T("疼痛（0–10）"), T("实际执行"), T("已完成"), T("备注")].map((x) => h("th", x)))),
        h("tbody", ...rec.followups.map((x) => h("tr", h("td", x.on || day(x.at)), h("td", OUTCOME()[x.outcome]), h("td.num", x.walk ?? "—"), h("td.num", x.pain ?? "—"),
          h("td", joined(x.used.map(actionName)) || "—"), h("td", joined(x.done.map(actionName)) || "—"), h("td", x.note))))))) : null,
    h("section.clinic-box", followupCard(c, ctx, kit)),
    h("details.clinic-box", { open: Boolean(c.fuOpen?.[rec.id]), on: { toggle: (e) => { (c.fuOpen ||= {})[rec.id] = e.target.open; } } },
      h("summary", { "data-k": "fu-detail" }, T("步行、疼痛与已完成项目（详细记录）")),
      h("p.muted.small", T("与决策时约定的结局比较：步行距离、疼痛、实际使用与耐受。标为「已完成」的项目以后不再提示。")),
      h("div.clinic-grid",
        field(T("日期"), h("input", { type: "date", value: f.on, "data-k": "fu-on", on: { change: (e) => { f.on = e.target.value; } } })),
        group(T("结局"), seg(Object.entries(OUTCOME()), f.outcome, (v) => { f.outcome = v; ctx.redraw(); }, "fu-outcome", T("结局"))),
        number("walk", T("步行距离（米）"), 100000),
        number("pain", T("疼痛（0–10）"), 10)),
      group(T("实际执行"), checks(f.used, "fu-used")),
      group(T("已完成（不再提示）"), checks(f.done, "fu-done")),
      field(T("备注"), h("input", { type: "text", value: f.note, maxlength: 200, "data-k": "fu-note", on: { change: (e) => { if (admit(ctx, e.target.value)) f.note = e.target.value.trim(); } } })),
      h("div.clinic-go",
        h("button.btn", { type: "button", disabled: !f.outcome, "data-k": "fu-save", on: { click: () => change(c, ctx, () => {
          const n = (v, max) => { const x = Number(v); return v === "" || !Number.isFinite(x) || x < 0 || x > max ? null : x; };
          // one visit, one entry: the card's note of the same day is taken further with the measures (its outcome kept)
          const same = rec.followups.findIndex((x) => x.at >= rec.decision.at && x.on === f.on);
          const measures = { walk: n(f.walk, 100000), pain: n(f.pain, 10), used: [...f.used], done: [...f.done], ...(f.note ? { note: f.note } : {}) };
          if (same >= 0) amendFollowUp(rec, same, rec.followups[same].summary ? measures : { outcome: f.outcome, ...measures }, nowMs());
          else addFollowUp(rec, { on: f.on, outcome: f.outcome, walk: measures.walk, pain: measures.pain, used: measures.used, done: measures.done, note: f.note }, nowMs());
          delete c.fus[rec.id];
        }) } }, T("记录随访")),
        h("button.btn.secondary", { type: "button", on: { click: () => openNew(c, ctx, nextVisit(rec, uid("cl_"), nowMs())) } }, icon("plus", "sm"), T("下一次就诊")))));
}

// ------------------------------------------------------------------ the audit, exports, deletion

function audit(rec) {
  const names = AUDIT();
  return h("details.clinic-audit", h("summary", fill(T("变更记录（{0}）"), rec.audit.length)),
    h("div.table-wrap", h("table.clinic-table.compact", h("tbody", ...[...rec.audit].reverse().slice(0, 300).map((a) =>
      h("tr", h("td.nowrap", when(a.at)), h("td", names[a.what] || a.what), h("td.muted", a.detail)))))),
    rec.shown.length ? h("p.muted.small", fill(T("显示过 {0} 次建议；最近一次 {1}。"), rec.shown.length, when(rec.shown.at(-1).at))) : null);
}

function exportJSON(c, ctx) {
  try { download(fileName(c.rec, "json"), encounterJSON(c.rec, nowMs()), "application/json"); }
  catch { ctx.toast(T("含有身份信息：不能导出"), "err", 5000); }
}

function exportMarkdown(c, s, ctx) {
  try { download(fileName(c.rec, "md"), encounterMarkdown(c.rec, frozen(c.rec) && !c.rec.plan.silent ? s : null, nowMs()), "text/markdown"); }
  catch { ctx.toast(T("含有身份信息：不能导出"), "err", 5000); }
}

async function remove(c, ctx) {
  const rec = c.rec;
  if (!confirm(fill(T("删除病例 {0}（第{1}次就诊）？只从本浏览器删除，不可撤销。"), rec.patient, rec.visit))) return;
  await store.deleteEncounter(rec.id);
  c.list = c.list.filter((r) => r.id !== rec.id);
  c.rec = null;
  ctx.open(null);
}

/** The parts of the form the guided view (view/clinic-guide.js) shares, so both keep one record the same way. */
const kit = { change, persist, keep, admit, seg, sel, chip, field, group, answer, addMed, setMedStatus, recordShown, freezeNow, freezeQuick, adoptPlan, gateNotes, archive,
  decisionModel, verdictWidget, roleSelect, signNow, selectProduct, selectAction, toForm, pausedLines, resumeBox,
  openNext: (/** @type {any} */ c, /** @type {any} */ ctx) => openNew(c, ctx, nextVisit(c.rec, uid("cl_"), nowMs())) };
