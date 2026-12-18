// TaoClin Agent (docs/clinic.md, the agent; ADR 0055): the encounter led as one conversation.  The clinician writes —
// the patient's words, what they found, a question, a request —; the agent reads the facts the words state (in this page,
// by rule: capture.js) and offers them to confirm, asks what is still worth asking (the urgent rules first), asks for the
// clinician's own judgment before it suggests anything, then brings the comparison, the recommended plan, the decision
// and the follow-up into the same thread, and drafts the documents of the visit.  Its current turn is computed from the
// record each time the page is drawn (copilot.js), so it never says what the record no longer holds; what the clinician
// wrote and what a model answered are kept as the conversation.  With a model the clinician approved, each message also
// goes to it (only through ../clinic-model.js), its answer shown clause by clause as its checks pass.  The same record,
// engine and checks as the steps, the desk and the form (kit: view/clinic.js; parts: the caller's).

import { download, h, icon, uid } from "../util.js";
import { LANG, T } from "../i18n.js";
import { ACTION, FINDINGS, DERIVED, PATTERNS } from "../clinic/knowledge.js";
import { FLAG_IDS } from "../clinic/universal.js";
import { CONSULT_LIMITS, addChat, addTurn, DOC_KINDS, frozen, fromWords, keepDocument, log, setJudgment } from "../clinic/record.js";
import { againstRecord, capture } from "../clinic/capture.js";
import * as CP from "../clinic/copilot.js";
import * as DOC from "../clinic/documents.js";
import * as AP from "../clinic/approaches.js";
import { support } from "../clinic/engine.js";
import { generalSupport } from "../clinic/general.js";
import { recommend } from "../clinic/recommend.js";
import { draftPlan } from "../clinic/plan.js";
import { clinicianTurn } from "../clinic/consult.js";
import { actionName, fill, findingName, joined, medName, message, refsText, when } from "../clinic/labels.js";
import { ClinicModelError, askClinicalModel, clinicalProvider, prepare } from "../clinic-model.js";
import { comparePanel, deskUi, followupCard, safetyDenial } from "./clinic-desk.js";

const nowMs = () => Date.now();
const bot = (...children) => h("div.cg-msg.bot", h("div.cg-bubble", ...children));
const me = (...children) => h("div.cg-msg.me", h("div.cg-bubble", ...children));
const DOC_NAME = () => ({ note: T("门诊记录"), handout: T("给患者的说明"), referral: T("转诊与交接"), followup: T("随访记录") });
const STAGE = () => ({ urgent: T("急症优先"), pending: T("尚未排除"), age: T("基本信息"), screen: T("危险信号筛查"), child: T("儿童"), facts: T("采集事实"),
  judgment: T("你的判断"), decide: T("今日决定"), follow: T("随访"), done: T("已完成") });
const WITHHELD = () => ({ dose: T("含有剂量或用法"), identifier: T("疑似含身份信息"), early: T("在你冻结计划之前提到了治疗、方剂或诊断"),
  closed: T("在常规方案暂停或不显示时提到了治疗、方剂或诊断"), unread: T("无法读取") });
const DOC_PROBLEM = () => ({ empty: T("没有内容"), dose: T("含有剂量或用法"), identifier: T("疑似含身份信息"), unlisted: T("提到了草稿中没有的所见、药物、治疗或诊断"),
  reassure: T("加入了草稿中没有的排除或安慰") });
const MODEL_ERROR = () => ({ not_approved: T("AI 助手未启用：登录后自动使用 Tao-R1，或启用机构批准的模型。"), relay: T("道乃久默认服务只以 Tao-R1 用于病例。"),
  insecure: T("模型地址不安全：只接受 HTTPS 或本机上的模型。"), identifiers: T("含有身份信息：未发送。") });
/** The patient's background the screen asks on every pathway (a consultation reads them from words too). */
const BACKGROUND = FINDINGS.filter((f) => f.section === "background" && !DERIVED.includes(f.id)).map((f) => f.id);

/** The agent's state of an encounter in this page (never stored: what is kept goes to the record).  @param {any} c @param {any} rec */
function state(c, rec) {
  return ((c.agent ||= {})[rec.id] ||= { text: "", reads: null, stream: "", stop: false, doc: null, local: null, open: {} });
}
const modelOf = (ctx) => {
  const settings = ctx.settings?.();
  return settings ? clinicalProvider(settings, ctx.user?.() ?? null) : null;
};

// ------------------------------------------------------------------ the knee pathway

/**
 * The agent on an encounter of the knee pathway.  @param {any} c S.clinic @param {any} s its support @param {any} ctx @param {any} kit
 * @param {any} parts view/clinic-guide.js: basicsRow, plan, planCard, decisionStep, screenBody
 */
export function kneeAgent(c, s, ctx, kit, parts) {
  const rec = c.rec;
  const ui = state(c, rec);
  const now = nowMs();
  const ap = AP.approaches(rec, s, { records: c.list, now, prefer: rec.settings.prefer, preferOn: rec.settings.preferOn });
  const step = CP.kneeStep(rec, s, ap);
  const ids = new Set(CP.READABLE);
  const facts = DOC.kneeFacts(s);
  const model = modelOf(ctx);
  const send = (text) => sendKnee(c, ctx, kit, text);
  return shell(c, ctx, kit, ui, {
    thread: thread(c, ctx, kit, rec.chat || [], ids, (t, latest) => kneeBubble(c, ctx, kit, t, latest)),
    live: live(c, ctx, kit, ui, step, ids, {
      widgets: kneeWidgets(c, s, ctx, kit, parts, ui, step, ap),
      local: localReply(c, s, ui),
      chip: (k) => (k === "explain" ? (model ? sendKnee(c, ctx, kit, T("请说明推荐方案：每一项为何推荐、依据什么、还有哪些不确定。"), "explain") : explainLocally(c, ui, ctx)) : openDoc(c, ctx, ui, k, facts)),
      model, knee: true,
    }),
    send, facts, model, step,
  });
}

/** What the agent's turn needs completed now, on the knee pathway: the parts of the steps, in place.  */
function kneeWidgets(c, s, ctx, kit, parts, ui, step, ap) {
  const rec = c.rec;
  const out = [];
  const held = (ui.reads?.reads || []).filter((r) => r.state === "present").map((r) => r.id);
  for (const need of step.need) {
    if (need === "basics") out.push(parts.basicsRow(c, ctx, kit));
    else if (need === "screen") out.push(fold(ui, "screen", false, T("一次答完：危险信号筛查"), ...parts.screenBody(c, ctx, kit, s.gate.tri, s.gate.pack, held)));
    else if (need === "freeze") {
      // an emergency before the freeze: the facts frozen as they are (the decision rests on them), the plan as written
      out.push(h("div.row", h("button.btn", { type: "button", "data-k": "ag-freeze", on: { click: () => kit.freezeNow(c, ctx) } }, icon("check", "sm"), T("冻结并交接"))));
    }
    else if (need === "judgment") {
      if (!rec.plan.tcm) {
        out.push(h("div.ag-judge", h("p.small", h("b", T("你的初步判断（中医）：")), " ", T("记录在先，才能看出参考之后改变了什么。")),
          h("div.chips", ...PATTERNS.map((p) => kit.chip(T(p.zh), false, () => kit.change(c, ctx, () => setJudgment(rec, p.id, nowMs())), `ag-judge:${p.id}`)),
            kit.chip(T("暂不判断"), false, () => kit.change(c, ctx, () => setJudgment(rec, "undecided", nowMs())), "ag-judge:undecided"))));
      }
      out.push(parts.plan(c, ctx, kit));
    } else if (need === "compare" && ap && !ap.closed && (rec.plan.tcm || frozen(rec))) {
      out.push(fold(ui, "compare", false, T("历代思路的比较"), h("div.ag-compare", ...comparePanel(c, s, ctx, kit, deskUi(c, rec), ap).slice(1))));
    } else if (need === "plan") {
      if (rec.plan.silent) { out.push(h("p.muted.small", T("静默模式：本次的建议已计算并记录，但不显示。"))); continue; }
      if (kit.recordShown(rec, s, nowMs())) kit.persist(c, ctx, false);
      const rx = recommend(rec, s);
      out.push(parts.planCard(c, s, ctx, kit, draftPlan(rec, s, rx), rx));
    } else if (need === "decision") out.push(...parts.decisionStep(c, s, ctx, kit).filter(Boolean));
    else if (need === "followup") out.push(followupCard(c, ctx, kit));
  }
  return out;
}

/** A turn of the conversation on the knee pathway: what the clinician wrote, or the model's answer as kept.  */
function kneeBubble(c, ctx, kit, t, latest) {
  const rec = c.rec;
  const parts = [h("p.small.muted", icon("sparkle", "sm"), " ", fill(T("AI 助手（{0}）：供参考，由医师判断"), t.model))];
  if (t.text) parts.push(h("p.cg-answer", t.text));
  if (t.withheld?.length) parts.push(h("p.small.warn", icon("warn", "sm"), " ", fill(T("回答未显示：{0}。"), joined(t.withheld.map((w) => WITHHELD()[w] || w)))));
  for (const a of t.asks) parts.push(h("div.cg-askq", kit.answer(c, ctx, a.flag)));
  if (t.cites.length) parts.push(h("p.small", h("span.lb", T("来源：")), refsText(t.cites.map((id) => [id, ""]))));
  // what it read, while it is the latest turn: offered with the local reading (live), never recorded here
  if (latest && t.facts.length) {
    const open = t.facts.filter((f) => (rec.findings[f.flag]?.state || "unknown") === "unknown");
    if (open.length) parts.push(h("p.small.muted", fill(T("AI 读出 {0} 项，见下方待确认。"), open.length)));
  }
  return h("div.cg-msg.bot.ai", h("div.cg-bubble", ...parts));
}

/**
 * A message on the knee pathway: kept in the conversation; read here for its facts; a document or an explanation when
 * that is what it asks; and, with an approved model, sent to it.  @param {any} c @param {any} ctx @param {any} kit @param {string} text
 */
async function sendKnee(c, ctx, kit, text, asked = "") {
  const rec = c.rec;
  const ui = state(c, rec);
  const t = String(text || "").trim();
  if (!t || c.busy?.[rec.id]) return;
  if (!kit.admit(ctx, t)) return;
  const intent = asked || CP.intentOf(t);
  ui.text = "";
  ui.local = null;
  // a request (a document, the next step, an explanation) is kept as one, never as the case's history
  kit.change(c, ctx, () => addChat(rec, { ...clinicianTurn(t), kind: intent === "words" ? "said" : "ask" }, nowMs()));
  const s = support(rec, { records: c.list, now: nowMs() });
  // every message read for its facts, whatever else it asks: a request may carry the case too
  readWords(c, ui, t, new Set(CP.READABLE));
  if (DOC_KINDS.includes(intent)) { openDoc(c, ctx, ui, intent, DOC.kneeFacts(s)); return; }
  const model = modelOf(ctx);
  if (!model) {
    if (intent === "explain") explainLocally(c, ui, ctx);
    ctx.redraw();
    reveal();
    return;
  }
  reveal();
  await kneeModelTurn(c, ctx, kit, t);
}

/** The model's turn on the knee pathway: the support's state as it is now, the answer streamed as its checks pass, kept as parsed.  */
async function kneeModelTurn(c, ctx, kit, said) {
  const rec = c.rec;
  const ui = state(c, rec);
  const now = nowMs();
  const s = support(rec, { records: c.list, now });
  const ap = AP.approaches(rec, s, { records: c.list, now, prefer: rec.settings.prefer, preferOn: rec.settings.preferOn });
  const step = CP.kneeStep(rec, s, ap);
  const open = frozen(rec) && s.gate.routine && !s.urgent.met.length && !s.knowledge.expired && !rec.plan.silent;
  const rx = open ? recommend(rec, s) : null;
  const context = CP.kneeContext(rec, s, { step, ap, rx, draft: rx ? draftPlan(rec, s, rx) : null, history: (rec.chat || []).slice(0, -1) });
  const r = await ask(c, ctx, kit, "agent", CP.kneeMessages(context, said), rec, (sofar) => {
    const v = CP.streamable(sofar, (x) => !CP.withheldFrom(x, context, said).length);
    if (v.stop) ui.stop = true;
    showStream(c, rec, ui, ui.stop ? "" : v.text);
  });
  ui.stream = ""; ui.stop = false;
  if (!r) { ctx.redraw(); return; }
  const got = CP.parseKnee(r.text, context, said);
  if (!got.read) { ctx.toast(T("AI 助手的回答无法读取，未记录任何内容。"), "err", 5000); ctx.redraw(); return; }
  if (!c.list.some((x) => x.id === rec.id)) return; // deleted meanwhile
  // kept on the encounter it was asked on, whichever is open by now
  addChat(rec, CP.kneeTurn(got, `${r.label} · ${r.model}`), nowMs());
  kit.keep(c, ctx, rec);
  if (got.withheld.includes("dose")) ctx.toast(T("助手的回答含有剂量，相关内容未显示：剂量由医师按说明书与药典确定。"), "err", 6000);
  if (got.offList.length) ctx.toast(T("助手提到了决策支持没有列出的药物：请以决策支持与来源为准。"), "err", 6000);
  ctx.redraw();
}

/** An explanation asked without a model: kept as asked, and worked out each time the page is drawn (localReply).  */
function explainLocally(c, ui, ctx) {
  ui.local = { explain: true, lines: [] };
  ctx.redraw();
}

/** The reasons the support gives for its recommended plan as the record is now: each item, why, and its sources — none while routine care is closed.  */
function explainLines(c, s) {
  const rec = c.rec;
  if (!frozen(rec)) return [T("先写下并冻结你自己的计划；之后我再说明推荐方案的依据。")];
  if (!s.gate.routine || s.urgent.met.length || rec.plan.silent || s.knowledge.expired) return [T("常规方案此时不显示，所以没有可说明的推荐。")];
  {
    // each item the recommended plan shows: its own rationale, what holds it for this patient, and its sources
    const TIER = { required: T("必需"), optional: T("可选"), pending: T("暂缓") };
    const items = s.candidates.filter((x) => Object.hasOwn(TIER, x.tier));
    return items.slice(0, 10).map((x) => {
      const a = ACTION[x.id];
      const why = [a?.why ? T(a.why) : "", ...x.reasons.map((r) => message(r.zh, r.args))].filter(Boolean).join(T("；"));
      return `${actionName(x.id)}（${TIER[x.tier]}）${why ? ` — ${why}` : ""}${a?.src?.length ? ` · ${refsText(a.src)}` : ""}`;
    });
  }
}

// ------------------------------------------------------------------ a consultation

/**
 * The agent on a consultation (any specialty).  @param {any} c @param {any} g its support (general.js) @param {any} ctx @param {any} kit
 * @param {any} parts view/clinic-consult.js: basicsRow, screenBody, vitals, impression, plan, decision, followUp, agentBubble, step
 */
export function consultAgent(c, g, ctx, kit, parts) {
  const rec = c.rec;
  const ui = state(c, rec);
  const step = CP.consultStep(rec, g);
  const pack = g.pack;
  const ids = new Set([...FLAG_IDS, ...pack.flags.map((f) => f.id), ...BACKGROUND]);
  const facts = DOC.consultFacts(g);
  const model = modelOf(ctx);
  const send = (text) => sendConsult(c, ctx, kit, text, parts);
  const held = (ui.reads?.reads || []).filter((r) => r.state === "present").map((r) => r.id);
  const widgets = [];
  for (const need of step.need) {
    if (need === "basics") widgets.push(parts.basicsRow(c, ctx, kit));
    else if (need === "screen" || need === "specialty") {
      if (!widgets.some((w) => w?.dataset?.k === "ag-screen")) widgets.push(fold(ui, "screen", false, need === "screen" ? T("一次答完：危险信号筛查") : T("本专科的危险信号"), ...parts.screenBody(c, ctx, kit, g.tri, pack, held)));
    } else if (need === "vitals") widgets.push(fold(ui, "vitals", false, T("生命体征（NEWS2）"), parts.vitals(c, ctx, kit, g.tri)));
    else if (need === "impression") widgets.push(parts.impression(c, ctx, kit, g.tri));
    else if (need === "plan") widgets.push(parts.plan(c, ctx, kit, g));
    else if (need === "decision") widgets.push(parts.decision(c, ctx, kit, g));
    else if (need === "followup") widgets.push(parts.followUp(c, ctx, kit));
  }
  const turns = rec.consult.turns;
  const last = [...turns].reverse().find((t) => t.role === "agent");
  return shell(c, ctx, kit, ui, {
    thread: thread(c, ctx, kit, turns, ids, (t) => parts.agentBubble(c, ctx, kit, t, t === last)),
    live: live(c, ctx, kit, ui, step, ids, { widgets: widgets.filter(Boolean), local: ui.local ? h("div.ag-local", ...ui.local.lines.map((l) => h("p.small", l))) : null,
      chip: (k) => {
        if (k === "assess" || k === "draft") { if (model) parts.step(c, ctx, kit, k === "assess" ? "assess" : "plan"); else { ui.local = { lines: [T("评估与起草方案需要 AI 助手（登录后自动使用 Tao-R1，或机构批准的模型）；规则的提示与来源见上方。")] }; ctx.redraw(); } return; }
        if (k === "explain") return;
        openDoc(c, ctx, ui, k, facts);
      }, model, ready: g.gate.routine && !g.expired, urgent: g.tri.met.length > 0 }),
    send, facts, model, step,
  });
}

/** A message on a consultation: kept as the clinician's turn (the assistant's step keeps it when a model answers), read for its facts.  */
async function sendConsult(c, ctx, kit, text, parts) {
  const rec = c.rec;
  const ui = state(c, rec);
  const t = String(text || "").trim();
  if (!t || c.busy?.[rec.id]) return;
  if (!kit.admit(ctx, t)) return;
  const intent = CP.intentOf(t);
  ui.text = "";
  ui.local = null;
  const g = generalSupport(rec, nowMs());
  readWords(c, ui, t, new Set([...FLAG_IDS, ...g.pack.flags.map((f) => f.id), ...BACKGROUND]));
  const model = modelOf(ctx);
  if (DOC_KINDS.includes(intent) || !model) {
    kit.change(c, ctx, () => addTurn(rec, { ...clinicianTurn(t), kind: intent === "words" ? "said" : "ask" }, nowMs()));
    if (DOC_KINDS.includes(intent)) openDoc(c, ctx, ui, intent, DOC.consultFacts(generalSupport(rec, nowMs())));
    else if (intent === "explain") { ui.local = { lines: [T("解释需要 AI 助手（登录后自动使用 Tao-R1，或机构批准的模型）；规则的提示与来源见上方。")] }; ctx.redraw(); }
    if (!DOC_KINDS.includes(intent)) reveal();
    return;
  }
  // the consultation's assistant (view/clinic-consult.js): keeps the clinician's turn, asks, searches the corpus, keeps its answer
  reveal();
  await parts.step(c, ctx, kit, "next", t);
}

// ------------------------------------------------------------------ the shell: the thread, the agent's turn, the composer, the rail

function shell(c, ctx, kit, ui, o) {
  return h("div.ag",
    h("div.ag-main",
      h("div.ag-thread", ...o.thread),
      ui.stream || ["agent", "consult"].includes(c.busy?.[c.rec.id]) ? h("div.cg-msg.bot.ai.ag-streaming", h("div.cg-bubble", { "data-k": "ag-stream" },
        h("p.small.muted", icon("sparkle", "sm"), " ", T("智能体正在回答…")), h("p.cg-answer.ag-stream-text", ui.stop ? T("正在核对…") : ui.stream))) : null,
      o.live,
      composer(c, ctx, kit, ui, o)),
    h("aside.ag-rail", { "aria-label": T("病例概览") }, ...rail(c, ctx, kit, ui, o)));
}

/** The conversation as kept: the last turns, each clinician's message with what the agent read in it against the record now.  */
function thread(c, ctx, kit, turns, ids, bubble) {
  const rec = c.rec;
  const shown = turns.slice(-30);
  const lastAgent = [...shown].reverse().find((t) => t.role === "agent");
  const out = turns.length > shown.length ? [h("p.small.muted.ag-earlier", fill(T("更早的 {0} 条对话保存在记录中。"), turns.length - shown.length))] : [];
  if (!turns.length) {
    out.push(bot(h("p", h("b", T("TaoClin 智能体"))), h("p.small", T("把患者的原话、你的所见或问题写给我。我按规则读出明说的事实请你确认，先问危险信号，再请你写下自己的判断；之后给出比较、推荐方案与文书。决定由你作出。"))));
  }
  for (const t of shown) {
    if (t.role === "clinician") out.push(h("div.cg-msg.me", h("div.cg-bubble", h("p", t.text), readLine(c, rec, t.text, ids))));
    else out.push(bubble(t, t === lastAgent));
  }
  return out;
}

/** What the agent read in a message, against the record as it is now: recorded, differing, or not recorded.  */
function readLine(c, rec, text, ids) {
  const cache = (c.agentReads ||= new Map());
  const k = `${[...ids].length}:${text}`;
  if (!cache.has(k)) { if (cache.size > 500) cache.clear(); cache.set(k, capture(text, { ids }).reads); }
  const reads = cache.get(k);
  if (!reads.length) return null;
  const said = (s) => (s === "present" ? T("有") : T("无"));
  return h("p.small.ag-readline", h("span.lb", T("读出：")), ...reads.map((r, i) => {
    const was = rec.findings[r.id]?.state || "unknown";
    const mark = was === "unknown" ? "·" : was === r.state ? "✓" : "≠";
    return h("span.ag-read", { class: was === "unknown" ? "open" : was === r.state ? "ok" : "differs", title: `「${r.words}」` },
      i ? "，" : "", `${findingName(r.id)}：${said(r.state)} ${mark}`);
  }));
}

/** The agent's turn now: where the encounter is, what it says, the facts to confirm, the questions, what to complete, what it offers.  */
function live(c, ctx, kit, ui, step, ids, o) {
  const rec = c.rec;
  const lastAgent = o.knee ? [...(rec.chat || [])].reverse().find((t) => t.role === "agent") : null;
  // the model's reads of the latest turn on the knee pathway, beside the page's own (a consultation's are confirmed in its bubble)
  const modelReads = lastAgent ? lastAgent.facts.filter((f) => !(ui.reads?.reads || []).some((r) => r.id === f.flag)).map((f) => ({ id: f.flag, state: f.state, words: f.text, uncertain: false, ai: true })) : [];
  return h("div.cg-msg.bot.ag-live", { "aria-live": "polite" }, h("div.cg-bubble",
    h("div.ag-live-head", icon("sparkle", "sm"), h("b", T("TaoClin 智能体")), h("span.tag", STAGE()[step.stage] || step.stage),
      h("span.small.muted", o.model ? fill(T("AI：{0}"), `${o.model.label} · ${o.model.model}`) : T("本地规则，不发送"))),
    ...step.say.map((m) => h("p", message(m.zh, m.args))),
    o.local,
    proposals(c, ctx, kit, ui, modelReads),
    step.asks.length ? h("div.ag-asks", ...step.asks.map((a) => kit.answer(c, ctx, a.id))) : null,
    ...o.widgets,
    step.chips.length ? h("div.chips.ag-chips", ...step.chips.filter((k) => (k === "assess" ? o.model && !o.urgent : k === "draft" ? o.model && o.ready : true)).map((k) => h("button.chip", { type: "button", "data-k": `ag-chip:${k}`,
      disabled: Boolean(c.busy?.[rec.id]) && (k === "explain" || k === "assess" || k === "draft"),
      on: { click: () => o.chip(k) } }, CHIP()[k] || k))) : null));
}
const CHIP = () => ({ note: T("写门诊记录"), handout: T("写患者说明"), referral: T("写转诊或交接"), followup: T("写随访记录"), explain: T("说明推荐方案"),
  assess: T("请助手评估"), draft: T("请助手起草方案") });

/** The facts read and not yet recorded: each confirmed on its own, or the sure ones together (never a red flag's or a contraindication's absence).  */
function proposals(c, ctx, kit, ui, modelReads) {
  const rec = c.rec;
  const reads = [...(ui.reads?.reads || []), ...modelReads];
  const conflicts = ui.reads?.conflicts || [];
  if (!reads.length && !conflicts.length) return null;
  const against = againstRecord(reads, rec.findings);
  if (!against.fresh.length && !against.differs.length && !conflicts.length) { ui.reads = null; return null; }
  const settle = (id) => {
    if (!ui.reads) return;
    ui.reads = { ...ui.reads, reads: ui.reads.reads.filter((r) => r.id !== id), conflicts: ui.reads.conflicts.filter((x) => x.id !== id) };
  };
  const take = (r) => { settle(r.id); kit.change(c, ctx, () => { fromWords(rec, r.id, r.state, r.words, nowMs()); if (r.ai) log(rec, nowMs(), "assistant intake", r.id); }); };
  const said = (s) => (s === "present" ? T("有") : T("无"));
  const bulk = against.fresh.filter((r) => !r.uncertain && !safetyDenial(r));
  return h("div.ag-reads",
    h("p.small", h("b", T("读出的事实（未记录）：")), " ", T("逐项确认；与原话对应的词保存在记录里。")),
    ...against.fresh.map((r) => h("div.ag-read-row", { class: r.uncertain ? "uncertain" : "" },
      h("span", h("b", findingName(r.id)), " ", h("span.tag", { class: r.state === "present" ? "ok" : "" }, said(r.state)), r.ai ? h("span.tag.ai", "AI") : null,
        r.uncertain ? h("span.tag.warn", T("不确定")) : null, " ", h("q.small.muted", r.words)),
      h("button.btn.secondary.small", { type: "button", "data-k": `ag-take:${r.id}`, on: { click: () => take(r) } }, T("记录")),
      h("button.linkish.small", { type: "button", "data-k": `ag-drop:${r.id}`, on: { click: () => { settle(r.id); dropModelRead(c, ctx, kit, r.id); ctx.redraw(); } } }, T("不对")))),
    ...against.differs.map((r) => h("div.ag-read-row.differs",
      h("span", icon("warn", "sm"), " ", h("b", findingName(r.id)), " — ", fill(T("记录为「{0}」；原话读出「{1}」"), said(r.was), said(r.state)), " ", h("q.small.muted", r.words)),
      h("button.btn.secondary.small", { type: "button", "data-k": `ag-take:${r.id}`, on: { click: () => take(r) } }, fill(T("改为「{0}」"), said(r.state))),
      h("button.linkish.small", { type: "button", "data-k": `ag-keep:${r.id}`, on: { click: () => { settle(r.id); dropModelRead(c, ctx, kit, r.id); ctx.redraw(); } } }, fill(T("保持「{0}」"), said(r.was))))),
    ...conflicts.map((x) => h("p.small.warn", icon("warn", "sm"), " ", fill(T("原话前后矛盾，未读出：{0}"), findingName(x.id)))),
    bulk.length > 1 ? h("button.btn.small", { type: "button", "data-k": "ag-take-all", on: { click: () => {
      for (const r of bulk) settle(r.id);
      kit.change(c, ctx, () => {
        const now = nowMs();
        for (const r of bulk) { fromWords(rec, r.id, r.state, r.words, now); if (r.ai) log(rec, now, "assistant intake", r.id); }
      });
    } } }, fill(T("记录这 {0} 项"), bulk.length)) : null);
}

/** A model's reading set aside: its turn kept, the fact no longer offered.  */
function dropModelRead(c, ctx, kit, id) {
  const rec = c.rec;
  const t = [...(rec.chat || [])].reverse().find((x) => x.role === "agent");
  if (t && t.facts.some((f) => f.flag === id)) { t.facts = t.facts.filter((f) => f.flag !== id); kit.persist(c, ctx, false); }
}

/**
 * The page's own reading of a message (capture.js), added to what is still unsettled — a later message never makes an
 * earlier reading disappear (a red flag read as present stays held until answered).
 */
function readWords(c, ui, text, ids) {
  const got = capture(text, { ids });
  const before = ui.reads || { reads: [], conflicts: [] };
  const reads = [...before.reads.filter((r) => !got.reads.some((x) => x.id === r.id) && !got.conflicts.some((x) => x.id === r.id)), ...got.reads];
  const conflicts = [...before.conflicts.filter((x) => !got.reads.some((r) => r.id === x.id) && !got.conflicts.some((y) => y.id === x.id)), ...got.conflicts];
  ui.reads = reads.length || conflicts.length ? { reads, conflicts } : null;
}

/** A local answer of the agent, until the next message: an explanation worked out as the record is now.  */
function localReply(c, s, ui) {
  if (!ui.local) return null;
  const lines = ui.local.explain ? explainLines(c, s) : ui.local.lines;
  return h("div.ag-local", ...lines.map((l) => h("p.small", l)));
}

/** The box the clinician writes in: Enter sends, Shift+Enter starts a line.  */
function composer(c, ctx, kit, ui, o) {
  const rec = c.rec;
  const busy = Boolean(c.busy?.[rec.id]);
  const go = () => { const t = ui.text; if (t.trim()) o.send(t); };
  return h("div.ag-composer",
    // as long as a turn of the conversation keeps (record.js CONSULT_LIMITS.text): nothing cut off unseen
    h("textarea", { rows: 3, maxlength: CONSULT_LIMITS.text, value: ui.text, "data-k": "ag-say", "aria-label": T("写给智能体"),
      placeholder: T("患者的原话、你的所见，或一个问题、一个请求（如“写转诊信”）……请勿写姓名、电话、证件号"),
      on: { input: (e) => { ui.text = e.target.value; }, keydown: (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); } } } }, ui.text),
    h("div.row",
      h("button.btn", { type: "button", "data-k": "ag-send", disabled: busy, on: { click: go } }, icon("up", "sm"), busy ? T("助手正在处理…") : T("发送")),
      h("small.muted", o.model ? fill(T("Enter 发送 · Shift+Enter 换行 · 发送后也交给 {0}"), o.model.model) : T("Enter 发送 · Shift+Enter 换行 · 在本页按规则读取，不发送"))));
}

/** The rail: the case at a glance, how far it is, its documents.  */
function rail(c, ctx, kit, ui, o) {
  const rec = c.rec;
  const st = rec.findings;
  // what is present of the case (the medicines' reconciliation is a check done, not a finding of the patient's)
  const present = Object.entries(st).filter(([id, f]) => f.state === "present" && !DERIVED.includes(id) && id !== "meds_reconciled").map(([id]) => id);
  const asked = [...FLAG_IDS].filter((id) => st[id] && st[id].state !== "unknown").length;
  const order = ["facts", "judgment", "decide", "follow", "done"];
  const at = o.step.stage === "urgent" || o.step.stage === "child" ? 2 : Math.max(0, order.indexOf(["pending", "age", "screen"].includes(o.step.stage) ? "facts" : o.step.stage));
  const kept = rec.documents || [];
  return [
    h("div.ag-card",
      h("p.small", h("b", T("病例概览"))),
      h("ol.ag-progress", ...[T("事实与筛查"), T("你的判断"), T("今日决定"), T("随访"), T("完成")].map((label, i) => h("li", { class: i < at ? "done" : i === at ? "now" : "" }, label))),
      h("p.small", fill(T("危险信号已问 {0}/{1}"), asked, FLAG_IDS.length)),
      present.length ? h("div.ag-facts", ...present.slice(0, 14).map((id) => h("span.ag-fact", { title: st[id].words ? `「${st[id].words}」` : null }, findingName(id)))) : h("p.small.muted", T("尚无阳性所见。")),
      rec.meds.filter((m) => m.status !== "stopped").length ? h("p.small", h("span.lb", T("用药：")), joined(rec.meds.filter((m) => m.status !== "stopped").map(medName))) : null),
    h("div.ag-card",
      h("p.small", h("b", T("文书"))),
      h("div.chips", ...DOC_KINDS.map((k) => h("button.chip", { type: "button", "data-k": `ag-doc:${k}`, on: { click: () => openDoc(c, ctx, ui, k, o.facts) } }, DOC_NAME()[k]))),
      ui.doc ? docPanel(c, ctx, kit, ui, o) : null,
      kept.length ? h("ul.small.ag-kept", ...kept.slice(-8).reverse().map((d) => h("li",
        h("button.linkish.small", { type: "button", "data-k": `ag-kept:${d.id}`, on: { click: () => { ui.doc = { kind: d.kind, draft: null, text: d.text, by: d.by, kept: d.id }; ctx.redraw(); } } },
          `${DOC_NAME()[d.kind] || d.kind} · ${when(d.at)}`), " ", h("span.muted", d.by === "rules" ? T("规则起草") : fill(T("AI 润色（{0}）"), d.by))))) : null),
  ];
}

// ------------------------------------------------------------------ the documents

/** A document drafted from the record, to edit.  */
function openDoc(c, ctx, ui, kind, facts) {
  const d = DOC.draft(kind, c.rec, facts, { flagName: findingName });
  ui.doc = { kind, draft: d, text: DOC.toText(d), by: "rules", kept: "" };
  ctx.redraw();
}

function docPanel(c, ctx, kit, ui, o) {
  const rec = c.rec;
  const d = ui.doc;
  const busy = Boolean(c.busy?.[rec.id]);
  const name = `${DOC_NAME()[d.kind]}`;
  return h("div.ag-doc",
    h("p.small", h("b", name), " · ", d.kept ? T("已保存的版本") : d.by === "rules" ? T("由规则从记录起草，未保存") : fill(T("AI 润色（{0}）：已核对剂量、身份信息与草稿外的项目，未保存"), d.by)),
    h("textarea.ag-doc-text", { rows: 16, maxlength: 8000, value: d.text, "data-k": "ag-doc-text", "aria-label": name, on: { input: (e) => {
      d.text = e.target.value;
      // the rewrite works on the draft as drafted: offered again only while the text is that (set here — typing draws nothing)
      const b = /** @type {HTMLButtonElement | null} */ (document.querySelector('[data-k="ag-doc-ai"]'));
      if (b && d.draft) { const edited = d.text !== DOC.toText(d.draft); b.disabled = edited || busy; b.title = edited ? T("已修改的草稿不能 AI 润色：重新起草后再试。") : ""; }
    } } }, d.text),
    h("div.row",
      h("button.btn.small", { type: "button", "data-k": "ag-doc-keep", on: { click: () => {
        const text = d.text.trim();
        if (!text || !kit.admit(ctx, text)) return;
        kit.change(c, ctx, () => keepDocument(rec, { kind: d.kind, text, by: d.by, lang: LANG }, nowMs()));
        ctx.toast(T("已保存到病历"));
        ui.doc = null;
        ctx.redraw();
      } } }, icon("check", "sm"), T("保存到病历")),
      // the model works on the draft as drafted: once edited, it would undo the clinician's edits — drafted again first
      o.model && d.draft && DOC.rewritable(d.draft) ? h("button.btn.secondary.small", { type: "button", "data-k": "ag-doc-ai", disabled: busy || d.text !== DOC.toText(d.draft),
        title: d.text !== DOC.toText(d.draft) ? T("已修改的草稿不能 AI 润色：重新起草后再试。") : null, on: { click: () => rewrite(c, ctx, kit, ui) } },
        icon("sparkle", "sm"), busy ? T("助手正在处理…") : T("AI 润色")) : null,
      h("button.btn.secondary.small", { type: "button", "data-k": "ag-doc-copy", on: { click: () => { if (kit.admit(ctx, d.text)) navigator.clipboard?.writeText(d.text).then(() => ctx.toast(T("已复制")), () => {}); } } }, T("复制")),
      h("button.btn.secondary.small", { type: "button", "data-k": "ag-doc-download", on: { click: () => { if (kit.admit(ctx, d.text)) download(`${rec.patient}-${d.kind}-${rec.visit}.md`, d.text, "text/markdown"); } } }, icon("download", "sm"), T("下载")),
      h("button.linkish.small", { type: "button", "data-k": "ag-doc-close", on: { click: () => { ui.doc = null; ctx.redraw(); } } }, T("关闭"))),
    h("p.small.muted", T("草稿只含记录中的内容；剂量与用法由医师按说明书与药典确定。保存前请核对。")));
}

/** The draft's narrative parts rewritten by the approved model: kept only as its checks pass, the fixed parts as drafted.  */
async function rewrite(c, ctx, kit, ui) {
  const rec = c.rec;
  const d = ui.doc;
  if (!d?.draft) return;
  if (d.text !== DOC.toText(d.draft)) { ctx.toast(T("已修改的草稿不能 AI 润色：重新起草后再试。"), "err", 6000); return; }
  const drafted = d.text;
  const r = await ask(c, ctx, kit, `document ${d.kind}`, DOC.docMessages(d.draft), rec);
  if (!r || ui.doc !== d) return;
  const got = DOC.parseDoc(r.text, d.draft);
  if (got.problems.length) {
    ctx.toast(fill(T("AI 润色未采用：{0}。保留规则起草的版本。"), joined(got.problems.map((p) => DOC_PROBLEM()[p] || p))), "err", 7000);
    log(rec, nowMs(), "document rewrite refused", `${d.kind}: ${got.problems.join(",")}`);
    kit.keep(c, ctx, rec); // on the encounter it was asked for, whichever is open by now
    ctx.redraw();
    return;
  }
  if (d.text !== drafted) { ctx.toast(T("已修改的草稿不能 AI 润色：重新起草后再试。"), "err", 6000); return; } // edited meanwhile: kept as edited
  d.text = got.text;
  d.by = `${r.label} · ${r.model}`;
  ctx.redraw();
}

// ------------------------------------------------------------------ the model

/**
 * A request to the approved model, written to the audit (what for, to which host and model) before it is sent; the
 * answer streamed to `onText` as it arrives.  Busy from its start to its end.  @returns {Promise<any>} null when not sent or failed
 */
async function ask(c, ctx, kit, purpose, msg, rec, onText, turn = uid("ct")) {
  const settings = ctx.settings(), user = ctx.user?.() ?? null;
  const busy = (c.busy ||= {});
  const had = busy[rec.id];
  busy[rec.id] = had || purpose;
  ctx.redraw();
  try {
    const p = prepare({ settings, user, system: msg.system, text: msg.text });
    log(rec, nowMs(), "assistant", `${purpose} → ${new URL(p.baseUrl).host} · ${p.model}`);
    kit.keep(c, ctx, rec);
    // the site's own Tao-R1: the person's pass, and the message's name (one clinic message, one question)
    const headers = p.site ? await ctx.relayHeaders?.(turn) : undefined;
    return await askClinicalModel({ settings, user, system: msg.system, text: msg.text, onText, headers });
  } catch (err) {
    if (err instanceof ClinicModelError) ctx.toast(MODEL_ERROR()[err.code] || err.code, "err", 6000);
    else ctx.toast(fill(T("AI 助手没有回答：{0}"), String(err?.message || err).slice(0, 200)), "err", 6000);
    return null;
  } finally {
    if (!had) delete busy[rec.id];
    ctx.redraw();
  }
}

/** The answer so far, in the streaming bubble of its own encounter, without drawing the page again (what is typed meanwhile stays as it is).  */
function showStream(c, rec, ui, text) {
  ui.stream = text;
  if (c.rec?.id !== rec.id) return; // another encounter is open now: its bubble is not this answer's
  const el = document.querySelector('[data-k="ag-stream"] .ag-stream-text');
  if (el) el.textContent = ui.stop ? T("正在核对…") : text;
}

/** The agent's answer brought into view once the page is drawn: the answer arriving, else its turn.  */
function reveal() {
  requestAnimationFrame(() => (document.querySelector(".ag-streaming") || document.querySelector(".ag-live"))?.scrollIntoView({ block: "start", behavior: "smooth" }));
}

/** A fold whose state is kept across redraws.  */
function fold(ui, key, dflt, summary, ...content) {
  return h("details.ag-fold", { open: ui.open[key] ?? dflt, "data-k": `ag-${key}` },
    h("summary", { "data-k": `ag-fold:${key}`, on: { click: (e) => { ui.open[key] = !e.currentTarget.parentElement.open; } } }, summary), ...content);
}
