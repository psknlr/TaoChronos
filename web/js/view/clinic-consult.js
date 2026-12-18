// TaoClin's consultation, in any specialty (docs/clinic.md, the consultation agent): one column for a complaint with no
// rule pack.  The red flags and NEWS2 first, and always (triage.js: what is met comes before everything, and stops the
// routine plan); the patient's background and medicines, reviewed together; the facts in the clinician's words; and the
// assistant — an approved model only — leading the history: it asks, it reads the clinician's words into facts the
// clinician confirms, it searches the classical corpus in this browser.  Then the clinician's own impression, frozen;
// only after it the assistant assesses (the diagnoses to compare, the traditional pattern apart) and drafts a plan — no
// dose, its medicines checked by the review once adopted —; the clinician adopts what they will, adds their own, and
// signs (general.js).  Without a model it is the same record, written by hand.

import { h, icon, storage, uid } from "../util.js";
import { T } from "../i18n.js";
import { DERIVED, FINDINGS, INGREDIENTS, PRODUCT } from "../clinic/knowledge.js";
import { FLAG_GROUPS, RED_FLAGS, UNIVERSAL, VITALS } from "../clinic/universal.js";
import { NEWS2_RULES } from "../clinic/triage.js";
import { addNote, addTurn, conflicts, freeze, frozen, log, reactivated, removeNote, resolveConflict, setFinding, setScore, setVital } from "../clinic/record.js";
import { followupCard } from "./clinic-desk.js";
import { consultAgent } from "./clinic-agent.js";
import { capture } from "../clinic/capture.js";
import { flagGroups, specialtyRule } from "../clinic/specialty.js";
import { SCORES, scoreOf, whoOf } from "../clinic/scores.js";
import { generalProblems, generalSupport, pausedArg, routineItem, signGeneral } from "../clinic/general.js";
import { SEARCH_ROUNDS, agentTurn, avoids, clinicianTurn, consultContext, consultMessages, parseConsult, passagesOf, productsIn } from "../clinic/consult.js";
import { identifiers } from "../clinic/privacy.js";
import { medFrom } from "../clinic/medication.js";
import { SELECTED } from "../clinic/recommend.js";
import { clinicalProvider } from "../clinic-model.js";
import { fill, findingName, joined, medName, message, refsText, ruleOf, specialtyName, when } from "../clinic/labels.js";
import { assistant, basicsRow, bot, callModel, changesSince, manualField, me, medsEditor, problemList, revisionsList } from "./clinic-guide.js";
import { WHY } from "../clinic/gate.js";

const nowMs = () => Date.now();
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const LEVEL = () => ({ high: T("高"), moderate: T("中"), low: T("低") });
const NEWS_LEVEL = () => ({ low: T("低风险"), "low-medium": T("单项 3 分：须紧急评估"), medium: T("中风险：须紧急评估"), high: T("高风险：紧急或急救处理") });
const ITEM_KIND = () => ({ investigation: T("检查"), nondrug: T("非药物处理"), medicine: T("药物"), formula: T("方剂"), referral: T("转诊"), followup: T("随访"),
  safety: T("安全提示") });

/** A rule's basis: its sources, and the source's own words where the table keeps them.  @param {any} u */
const basis = (u) => [h("p.muted.small", refsText(u.src)), u.quote ? h("details.small.cg-quote", h("summary", T("出处原文")), h("q", { lang: /[㐀-鿿]/.test(u.quote) ? "zh" : "en" }, u.quote)) : null];
// the background that matters in any specialty: not what age, sex and BMI give (derived), not pregnancy (a red flag
// here), not the knee's own (a prosthesis)
const BACKGROUND = FINDINGS.filter((f) => f.section === "background" && !DERIVED.includes(f.id) && !["pregnancy", "prosthesis"].includes(f.id)).map((f) => f.id);

/** The consultation of `c.rec`.  @param {any} c S.clinic @param {any} ctx @param {any} kit view/clinic.js */
export function consultView(c, ctx, kit) {
  const rec = c.rec, cs = rec.consult;
  const now = nowMs();
  const g = generalSupport(rec, now);
  const tri = g.tri;
  // the agent by default (ADR 0055): the consultation led as one conversation; the whole consultation one click away
  c.cmode ||= storage.get(CMODE_KEY, "agent") === "full" ? "full" : "agent";
  const modes = h("div.cg-modes", kit.seg([["agent", T("TaoClin 智能体")], ["full", T("完整问诊")]], c.cmode, (v) => { c.cmode = v; storage.set(CMODE_KEY, v); ctx.redraw(); }, "cm", T("视图")));
  return h("div.clinic-guide.consult",
    modes,
    h("div.cg-msg.bot", h("div.cg-bubble", h("b", specialtyName(cs.specialty), " · ", cs.complaint || T("（未填写主诉）")),
      h("p.small.muted", T("通用问诊：没有该病的规则路径；危险信号与 NEWS2、用药核查对所有专科适用，诊断与方案由医师判断。")))),
    tri.child ? h("p.warn", icon("warn", "sm"), " ", T("儿童：这里的危险信号与 NEWS2 针对成人；请按儿科标准评估。")) : null,
    g.expired ? h("p.warn", icon("warn", "sm"), " ", fill(T("规则表已过复核期（{0}）：助手的方案与常规建议暂停；签署前须记录人工复核（由谁、依据哪些现行来源），交接不受影响。"), g.lapsed[0].by)) : null,
    ...tri.met.map((m) => {
      const u = ruleOf(m.id);
      return h("div.cg-msg.bot.urgent", h("div.cg-bubble", { role: "alert" }, icon("warn"), h("b", T(u.zh)), h("p", T(u.act)),
        ...basis(u), h("p.muted", T("常规建议已暂停。请在「决策」中记录交接。"))));
    }),
    // a contraindication: the signing waits until the facts change (the prescription revised)
    ...tri.blocks.map((m) => {
      const u = ruleOf(m.id);
      return h("div.cg-msg.bot.urgent", h("div.cg-bubble", { role: "alert" }, icon("warn"), h("b", T(u.zh)), h("p", T(u.act)), ...basis(u)));
    }),
    ...tri.cautions.map((m) => {
      const u = ruleOf(m.id);
      return h("div.cg-msg.bot.pending", h("div.cg-bubble", icon("warn", "sm"), " ", h("b", T(u.zh)), h("p", T(u.act)), ...basis(u)));
    }),
    // a referral a source requires within weeks: said, and the decision must say who refers; the plan goes on
    ...tri.soon.map((m) => {
      const u = ruleOf(m.id);
      return h("div.cg-msg.bot.refer", h("div.cg-bubble", icon("info"), " ", h("b", T(u.zh)), h("p", T(u.act)), ...basis(u),
        h("p.muted.small", T("须转诊或尽快检查：在交接中写明由谁、何时完成"))));
    }),
    conflictCard(c, ctx, kit),
    assistant(c, ctx, kit),
    ...(c.cmode === "agent" ? [consultAgent(c, g, ctx, kit, { basicsRow, screenBody, vitals, impression, plan, decision, followUp, agentBubble, step })] : full(c, ctx, kit, g)));
}

/** The whole consultation, part by part (what the agent brings in as it is needed).  */
function full(c, ctx, kit, g) {
  const rec = c.rec, cs = rec.consult, tri = g.tri;
  const isFrozen = frozen(rec), signed = Boolean(rec.decision);
  return [
    bot(h("p.cg-q", T("患者的年龄与性别？")), basicsRow(c, ctx, kit)),
    screen(c, ctx, kit, tri, g.pack),
    vitals(c, ctx, kit, tri),
    g.pack.history.length ? bot(h("p.cg-q", fill(T("问诊提纲：{0}"), specialtyName(cs.specialty))), h("p.small.muted", T("提纲供逐项询问，不是决策规则。")),
      h("ol.cg-prompts", ...g.pack.history.map((q) => h("li", T(q)))),
      // a list the specialty's rules refer to, as its source gives it (proper nouns, not translated)
      ...g.pack.refs.map((r) => h("details.small.cg-quote", h("summary", T(r.title)), h("p", { lang: "zh-Hant" }, r.items.join("、")), h("p.muted.small", refsText([[r.source, ""]]))))) : null,
    scores(c, ctx, kit, g.pack, g.st),
    bot(h("p.cg-q", T("合并症与背景")), h("div.chips", ...BACKGROUND.map((id) => flagChip(c, ctx, kit, id)))),
    medicines(c, ctx, kit, g),
    notes(c, ctx, kit),
    ...conversation(c, ctx, kit, g),
    impression(c, ctx, kit, tri),
    isFrozen ? plan(c, ctx, kit, g) : null,
    isFrozen ? decision(c, ctx, kit, g) : null,
    signed ? followUp(c, ctx, kit) : null];
}
const CMODE_KEY = "tc.clinic.cmode";

/**
 * What the assistant read that the record says otherwise (the review's V02): both statements with their times, and the
 * clinician's choice — the record kept, or the reading taken; until then the signing waits (general.js).
 */
function conflictCard(c, ctx, kit) {
  const rec = c.rec;
  const cx = conflicts(rec);
  if (!cx.length) return null;
  const said = (s) => (s === "present" ? T("有") : T("无"));
  return h("div.cg-msg.bot.pending", h("div.cg-bubble", { role: "alert" }, icon("warn", "sm"), " ", h("b", T("与记录不一致：请核对")),
    h("ul.small", ...cx.map((x, i) => h("li",
      h("b", x.flag ? findingName(x.flag) : x.text), " — ",
      fill(T("记录为「{0}」（{1}）；助手读出「{2}」（{3}）"), said(x.was), when(x.known), said(x.state), when(x.read)), " ",
      h("button.btn.secondary.small", { type: "button", "data-k": `cx-take:${i}`, on: { click: () => kit.change(c, ctx, () => resolveConflict(rec, x, true, nowMs())) } },
        fill(T("改为「{0}」"), said(x.state))),
      " ",
      h("button.btn.secondary.small", { type: "button", "data-k": `cx-keep:${i}`, on: { click: () => kit.change(c, ctx, () => resolveConflict(rec, x, false, nowMs())) } },
        fill(T("保持「{0}」"), said(x.was)))))),
    h("p.muted.small", T("助手不修改记录：两种说法与时间都保留在记录中，由你决定。核对之前不能签署。"))));
}

// ------------------------------------------------------------------ the screen

/** A finding clicked: present, then absent, then unknown.  */
function flagChip(c, ctx, kit, id) {
  const st = c.rec.findings[id]?.state || "unknown";
  const next = st === "present" ? "absent" : st === "absent" ? "unknown" : "present";
  return h("button.chip", { type: "button", class: st === "present" ? "on" : st === "absent" ? "no" : "", "aria-pressed": String(st === "present"),
    "data-k": `rf:${id}`, title: st === "absent" ? T("已记录为无；再点一次改为未知") : null,
    on: { click: () => kit.change(c, ctx, () => setFinding(c.rec, id, next, nowMs())) } }, findingName(id));
}

/** The red flags, by system: clicked present (again: absent, again: unknown); the rest marked absent in one click.  */
function screen(c, ctx, kit, tri, pack) {
  return bot(h("p.cg-q", T("危险信号筛查（所有专科）")), ...screenBody(c, ctx, kit, tri, pack));
}

/**
 * The screen's body, for every pathway (gate.js: triage first): the universal red flags by system, the specialty's own
 * findings under the rule that asks for each, what a rule not yet ruled out waits on, and the rest in one click.
 * @param {any} c @param {any} ctx @param {any} kit @param {any} tri triage.js @param {any} pack specialty.js
 */
export function screenBody(c, ctx, kit, tri, pack, unsettled = []) {
  const rec = c.rec;
  const left = tri.unscreened;
  return [
    h("p.small.muted", T("点一次为“有”，再点为“无”，再点为未知。逐项询问后，其余可一次记为“无”。")),
    ...FLAG_GROUPS.map(([group, zh]) => h("div.cg-sec", h("span.lb", T(zh)), h("div.chips", ...RED_FLAGS.filter((f) => f.group === group).map((f) => flagChip(c, ctx, kit, f.id))))),
    // the specialty's own findings, under the rule that asks for each: asked as the rules need them
    pack.flags.length ? h("div.cg-sec.own", h("span.lb", fill(T("本专科：{0}"), specialtyName(c.rec.consult.specialty))),
      ...flagGroups(pack).map((g) => h("div.cg-own-rule", g.rule ? h("span.small.muted", T(g.rule.zh)) : null,
        h("div.chips", ...g.ids.map((id) => flagChip(c, ctx, kit, id)))))) : null,
    ...tri.pending.map((p) => h("p.warn.small", icon("warn", "sm"), " ", fill(T("尚未排除：{0}"), T(ruleOf(p.id).zh)), " — ", T("请先回答："),
      ...p.waits.map((id) => kit.answer(c, ctx, id)))),
    // a red flag the assistant read as present in the clinician's words, not yet confirmed, is never recorded absent by
    // the one click for the rest: it is answered on its own (the independent review: the click silently overrode it)
    ...(() => {
      // …and so is one the agent read so: a model's turns, the page's own reading not yet settled, and what any message the
      // clinician wrote or the patient's words state (capture.js, read again here: a later message never lifts it)
      const read = new Set([...(rec.consult?.turns || []), ...(rec.chat || [])].filter((t) => t.role === "agent").flatMap((t) => t.facts).filter((f) => f.flag && f.state === "present").map((f) => f.flag));
      for (const id of unsettled) read.add(id);
      const words = [...[...(rec.consult?.turns || []), ...(rec.chat || [])].filter((t) => t.role === "clinician").map((t) => t.text), ...(rec.narrative || []).map((n) => n.text)];
      for (const id of presentIn(words, left)) read.add(id);
      const held = left.filter((id) => read.has(id));
      const rest = left.filter((id) => !read.has(id));
      return [held.length ? h("p.small.warn", icon("warn", "sm"), " ", fill(T("助手读出“有”、尚未确认：{0}——请逐项回答"), joined(held.map(findingName)))) : null,
        rest.length
          ? h("div.row", h("button.btn.secondary", { type: "button", "data-k": "rf-none", on: { click: () => kit.change(c, ctx, () => {
            const now = nowMs();
            for (const id of rest) setFinding(rec, id, "absent", now);
            log(rec, now, "screen", `${rest.length} absent`);
          }) } }, fill(T("其余 {0} 项均无（已逐项询问）"), rest.length)))
          : left.length ? null : h("p.small", icon("check", "sm"), " ", T("危险信号已筛查完。"))];
    })()];
}

/** What words state present, of these findings (capture.js; each text read once and remembered).  @param {string[]} texts @param {string[]} ids */
function presentIn(texts, ids) {
  if (!ids.length) return [];
  const want = new Set(ids);
  const out = new Set();
  for (const t of texts) {
    if (!READ.has(t)) { if (READ.size > 2000) READ.clear(); READ.set(t, capture(t).reads.filter((r) => r.state === "present").map((r) => r.id)); }
    for (const id of READ.get(t)) if (want.has(id)) out.add(id);
  }
  return [...out];
}
const READ = new Map();

/** The vital signs, and NEWS2 on them (a consultation's; every pathway's that is one).  */
export function vitals(c, ctx, kit, tri) {
  const rec = c.rec;
  const v = rec.consult.vitals || {};
  const set = (k, val) => kit.change(c, ctx, () => { if (!setVital(rec, k, val, nowMs()) && val !== "" && val !== null) ctx.toast(T("超出合理范围：未记录"), "err", 4000); });
  const n = tri.news2;
  return bot(h("p.cg-q", T("生命体征（NEWS2）")),
    h("div.cg-row", ...Object.entries(VITALS).map(([k, x]) => kit.field(T(x.zh), h("input", { type: "number", step: k === "temp" ? 0.1 : 1, min: x.min, max: x.max,
      value: v[k] ?? "", "data-k": `v-${k}`, on: { change: (e) => set(k, e.target.value) } })))),
    h("div.cg-row",
      kit.group(T("吸氧"), kit.seg([["false", T("否")], ["true", T("是")]], v.o2 === null || v.o2 === undefined ? "" : String(v.o2), (x) => set("o2", x === "true"), "v-o2", T("吸氧"))),
      kit.group(T("意识（ACVPU）"), kit.seg([["A", T("清醒")], ["C", T("新发意识模糊")], ["V", T("对声音有反应")], ["P", T("对疼痛有反应")], ["U", T("无反应")]],
        v.acvpu || "", (x) => set("acvpu", x), "v-acvpu", T("意识（ACVPU）")))),
    !n.applicable ? h("p.small.muted", n.why === "child" ? T("NEWS2 不适用于16岁以下。") : T("妊娠：NEWS2 不适用（妊娠20周后须用产科预警评分）。"))
      : h("p", { class: n.level && n.level !== "low" ? "warn" : "" },
        h("b", fill(T("NEWS2：{0} 分"), n.complete ? n.score : `≥ ${n.score}`)), n.level ? ` · ${NEWS_LEVEL()[n.level]}` : "",
        n.complete ? null : h("small.muted", ` · ${fill(T("还缺 {0} 项"), n.missing.length)}`)),
    h("p.small.muted", refsText([["news2", ""]])));
}

// ------------------------------------------------------------------ scores

/**
 * The validated scores of the specialty, and any other added here: each item answered (ticked, a level chosen, 0–3),
 * the total and what the source says it means, with the source.  A score decides nothing.
 */
function scores(c, ctx, kit, pack, st) {
  const rec = c.rec;
  const recorded = Object.keys(rec.consult.scores || {}).filter((id) => SCORES[id]);
  const ui = (c.cscore ||= {})[rec.id] ||= { extra: [] };
  const shown = [...new Set([...pack.scores, ...recorded, ...ui.extra])].filter((id) => SCORES[id]);
  const others = Object.keys(SCORES).filter((id) => !shown.includes(id));
  const set = (id, item, v) => kit.change(c, ctx, () => setScore(rec, id, item, v, nowMs()));
  return bot(h("p.cg-q", T("评分工具")),
    ...shown.map((id) => {
      const sc = SCORES[id];
      const values = rec.consult.scores?.[id]?.values || {};
      const r = scoreOf(sc, values, whoOf(rec, st));
      const items = sc.kind === "tables"
        ? sc.items.map((it) => ("unit" in it
          ? kit.field(T(it.zh), h("input", { type: "number", min: 0, step: 0.1, value: typeof r.derived[it.id] === "number" ? r.derived[it.id] : typeof values[it.id] === "number" ? values[it.id] : "",
            disabled: typeof r.derived[it.id] === "number", title: typeof r.derived[it.id] === "number" ? T("由记录得出") : null, "data-k": `sc:${id}:${it.id}`,
            on: { change: (e) => set(id, it.id, e.target.value === "" ? null : Number(e.target.value)) } }))
          : h("label.check", h("input", { type: "checkbox", checked: r.derived[it.id] ?? values[it.id] === true, disabled: r.derived[it.id] !== undefined,
            "data-k": `sc:${id}:${it.id}`, on: { change: (e) => set(id, it.id, e.target.checked) } }),
            h("span", T(it.zh), h("small.muted", ` (+${/** @type {any} */ (it).points})`), r.derived[it.id] !== undefined ? h("small.muted", ` · ${T("由记录得出")}`) : null))))
        : sc.kind === "points"
        // an item the record gives (the age, the sex) is taken from it, not ticked
        ? sc.items.map((it) => h("label.check", h("input", { type: "checkbox", checked: r.derived[it.id] ?? values[it.id] === true, disabled: r.derived[it.id] !== undefined,
          "data-k": `sc:${id}:${it.id}`, on: { change: (e) => set(id, it.id, e.target.checked) } }),
          h("span", T(it.zh), h("small.muted", ` (${/** @type {any} */ (it).points > 0 ? "+" : ""}${/** @type {any} */ (it).points})`),
            r.derived[it.id] !== undefined ? h("small.muted", ` · ${T("由记录得出")}`) : null)))
        : sc.items.map((it) => h("div.clinic-answer", h("span", T(it.zh)), kit.seg((sc.kind === "likert" ? sc.scale : /** @type {any} */ (it).levels).map(([p, zh]) => [String(p), `${T(zh)} (${p})`]),
          typeof values[it.id] === "number" ? String(values[it.id]) : "", (v) => set(id, it.id, Number(v)), `sc:${id}:${it.id}`, T(it.zh))));
      return h("details.cg-score", { open: Boolean(ui[id]), on: { toggle: (e) => { ui[id] = e.target.open; } } },
        h("summary", h("b", T(sc.zh)), r.complete && Object.keys(values).length ? h("span.tag", `${r.total} · ${T(r.band)}`) : r.answered ? h("span.tag", fill(T("已答 {0}/{1}"), r.answered, sc.items.length)) : null),
        ...items,
        // a points score's total once it is answered: the items not ticked recorded as absent, in one click
        (sc.kind === "points" || sc.kind === "tables") && sc.items.some((it) => !("unit" in it) && r.derived[it.id] === undefined && typeof values[it.id] !== "boolean")
          ? h("button.linkish.small", { type: "button", "data-k": `sc-none:${id}`, on: { click: () => kit.change(c, ctx, () => {
            for (const it of sc.items) if (!("unit" in it) && r.derived[it.id] === undefined && typeof values[it.id] !== "boolean") setScore(rec, id, it.id, false, nowMs());
          }) } }, T("其余各项均无")) : null,
        // complete: the total and its source's reading; not yet: a subtotal, its range, no category (the review's B01–B03)
        r.complete ? h("p", h("b", fill(T("总分：{0}"), r.total)), " · ", T(r.band))
          : r.answered ? h("p.small.muted", fill(T("未完成：已答 {0}/{1}，小计 {2}，总分可能为 {3}–{4}"), r.answered, sc.items.length, r.total, r.low, r.high)) : null,
        r.ask.length ? h("p.warn.small", icon("warn", "sm"), " ", T("第9题不是“完全不会”：请即询问自伤与自杀（危险信号）。")) : null,
        sc.note ? h("p.small", icon("info", "sm"), " ", T(sc.note)) : null,
        h("p.muted.small", refsText(sc.src)),
        sc.quote ? h("details.small.cg-quote", h("summary", T("出处原文")), h("q", { lang: "en" }, sc.quote)) : null);
    }),
    others.length ? h("select", { "aria-label": T("其他评分…"), "data-k": "sc-add", on: { change: (e) => { if (e.target.value) { ui.extra.push(e.target.value); ui[e.target.value] = true; ctx.redraw(); } } } },
      h("option", { value: "" }, T("其他评分…")), ...others.map((id) => h("option", { value: id }, T(SCORES[id].zh)))) : null);
}

// ------------------------------------------------------------------ medicines and facts

function medicines(c, ctx, kit, g) {
  const rec = c.rec;
  const st = (c.cmed ||= {})[rec.id] ||= { name: "" };
  return bot(h("p.cg-q", T("正在用或拟用哪些药物（含中成药、外用药、保健品与药膳）？")),
    ...medsEditor(c, ctx, kit),
    h("div.row", h("input", { type: "text", maxlength: 60, value: st.name, placeholder: T("表中没有的药物：写名称"), "aria-label": T("表中没有的药物：写名称"),
      "data-k": "c-med-name", on: { input: (e) => { st.name = e.target.value; } } }),
      h("button.btn.secondary", { type: "button", "data-k": "c-med-add", on: { click: () => {
        const name = st.name.trim();
        if (!name || !kit.admit(ctx, name)) return;
        st.name = "";
        addNamed(c, ctx, kit, name, "current");
      } } }, T("添加"))),
    problemList(g.meds.problems.filter((p) => p.sev !== "info")),
    g.unchecked.length ? h("p.small.warn", icon("warn", "sm"), " ", fill(T("不在药物表中，用药核查未覆盖：{0}"), joined(g.unchecked.map(medName)))) : null);
}

/** A medicine the tables do not hold, by its name (the review cannot check it, and says so).  */
function addNamed(c, ctx, kit, name, status, id = uid("m")) {
  kit.change(c, ctx, () => {
    const now = nowMs();
    const m = medFrom("custom", id, now);
    Object.assign(m, { product: "custom", name: name.slice(0, 60), status, source: "self" });
    c.rec.meds.push(m);
    log(c.rec, now, frozen(c.rec) ? "medicine after freeze" : "medicine", `+custom (${status})`);
  });
}

/** The facts in the clinician's words: each present or absent, changed or withdrawn; a new one written.  */
function notes(c, ctx, kit) {
  const rec = c.rec;
  const st = (c.cnote ||= {})[rec.id] ||= { text: "" };
  const add = (state) => {
    const t = st.text.trim();
    if (!t || !kit.admit(ctx, t)) return;
    st.text = "";
    kit.change(c, ctx, () => addNote(rec, t, state, "clinician", nowMs()));
  };
  return bot(h("p.cg-q", T("病史与查体要点（用你的话）")),
    rec.consult.notes.length ? h("ul.cg-notes", ...rec.consult.notes.map((n) => h("li",
      h("span", n.text), " ",
      kit.seg([["present", T("有")], ["absent", T("无")]], n.state, (v) => kit.change(c, ctx, () => addNote(rec, n.text, v, n.by, nowMs())), `note:${n.id}`, n.text),
      n.by === "assistant" ? h("span.tag", T("助手读出，已确认")) : null,
      h("button.linkish.small", { type: "button", "data-k": `note-x:${n.id}`, on: { click: () => kit.change(c, ctx, () => removeNote(rec, n.id, nowMs())) } }, T("删除"))))) : h("p.muted.small", T("尚无记录。")),
    h("div.row", h("input", { type: "text", maxlength: 200, value: st.text, placeholder: T("例如：头痛以前额为主，午后加重"), "aria-label": T("病史与查体要点（用你的话）"),
      "data-k": "c-note", on: { input: (e) => { st.text = e.target.value; } } }),
      h("button.btn.secondary", { type: "button", "data-k": "c-note-yes", on: { click: () => add("present") } }, T("记为有")),
      h("button.btn.secondary", { type: "button", "data-k": "c-note-no", on: { click: () => add("absent") } }, T("记为无"))));
}

// ------------------------------------------------------------------ the conversation with the assistant

function conversation(c, ctx, kit, g) {
  const rec = c.rec;
  const settings = ctx.settings?.();
  const on = Boolean(settings && clinicalProvider(settings, ctx.user?.() ?? null));
  const turns = rec.consult.turns;
  const last = [...turns].reverse().find((t) => t.role === "agent");
  const out = turns.slice(-30).map((t) => (t.role === "clinician" ? me(t.text) : agentBubble(c, ctx, kit, t, t === last)));
  if (!on) {
    if (turns.length) out.push(bot(h("p.small.muted", T("AI 助手未启用：以上对话保留在记录中。"))));
    return out;
  }
  const st = (c.csay ||= {})[rec.id] ||= { text: "" };
  const busy = c.busy?.[rec.id];
  const isFrozen = frozen(rec);
  // a draft only while routine care is open and the tables current (gate.js; the review's A02, F01)
  const ready = g.gate.routine && !g.expired;
  const tri = g.tri;
  out.push(h("div.cg-msg.bot.composer", h("div.cg-bubble",
    h("p.small", icon("sparkle", "sm"), " ", T("告诉助手患者所述、查体或检查结果；它提出下一步该问什么，并把你的话读成事实，由你确认。请勿写姓名、电话、证件号。")),
    h("textarea", { rows: 3, maxlength: 2000, value: st.text, "data-k": "c-say", on: { input: (e) => { st.text = e.target.value; } } }, st.text),
    h("div.row",
      h("button.btn", { type: "button", "data-k": "c-send", disabled: Boolean(busy), on: { click: () => {
        const t = st.text.trim();
        if (t && !kit.admit(ctx, t)) return;
        st.text = "";
        step(c, ctx, kit, "next", t);
      } } },
        icon("sparkle", "sm"), busy ? T("助手正在处理…") : T("发送并问下一步")),
      isFrozen && !rec.decision ? [
        h("button.btn.secondary", { type: "button", "data-k": "c-assess", disabled: Boolean(busy) || tri.met.length > 0, on: { click: () => step(c, ctx, kit, "assess") } }, T("请助手评估")),
        h("button.btn.secondary", { type: "button", "data-k": "c-plan", disabled: Boolean(busy) || !ready,
          title: ready ? null : g.expired ? T("规则表已过复核期：助手的方案暂停") : T("先完成危险信号筛查；急症时不起草常规方案"), on: { click: () => step(c, ctx, kit, "plan") } }, T("请助手起草方案")),
      ] : null),
    isFrozen ? null : h("p.small.muted", T("写下并冻结你的初步判断之后，助手才评估并起草方案。")))));
  return out;
}

/** One of the assistant's turns: what it said, its questions (answered here), the facts it read (confirmed here), its assessment.  */
function agentBubble(c, ctx, kit, t, latest) {
  const rec = c.rec;
  const ev = new Map(rec.consult.evidence.map((e) => [e.id, e]));
  const cite = (id) => h("button.linkish.small", { type: "button", on: { click: () => ctx.openPassage(id, null) } }, ev.get(id)?.title || ev.get(id)?.book || id);
  const parts = [h("p.small.muted", icon("sparkle", "sm"), " ", fill(T("AI 助手（{0}）：供参考，由医师判断"), t.model))];
  if (t.text) parts.push(h("p.cg-answer", t.text));
  for (const a of t.asks) {
    if (a.flag) parts.push(h("div.cg-askq", h("span", a.text), kit.answer(c, ctx, a.flag)));
    else {
      const n = rec.consult.notes.find((x) => x.text === a.finding);
      parts.push(h("div.cg-askq", h("span", a.text), h("div.clinic-answer", h("span", a.finding),
        kit.seg([["present", T("有")], ["absent", T("无")]], n?.state || "", (v) => kit.change(c, ctx, () => addNote(rec, a.finding, v, "clinician", nowMs())), `qa:${t.at}:${a.finding}`, a.finding))));
    }
  }
  // the facts it read in the clinician's words: recorded only as confirmed, and only what is not recorded yet; what the
  // record says otherwise is a conflict, resolved above (conflictCard), never replaced here
  const open = t.facts.filter((f) => (f.flag ? (rec.findings[f.flag]?.state || "unknown") === "unknown" : !rec.consult.notes.some((n) => n.text === f.text)));
  const differs = conflicts(rec).filter((x) => x.read === t.at);
  if (differs.length) parts.push(h("p.small.warn", icon("warn", "sm"), " ", fill(T("与记录不一致：{0}（请在上方核对）"), joined(differs.map((x) => (x.flag ? findingName(x.flag) : x.text))))));
  if (latest && open.length) {
    const pick = (c.cpick ||= {})[`${rec.id}:${t.at}`] ||= {};
    const key = (f) => `${f.flag}|${f.text}|${f.state}`;
    parts.push(h("p.small", h("b", T("助手读出的事实（未记录）：")), " ", T("请核对，选中对的项目。")),
      h("div.chips", ...open.map((f, i) => h("button.chip", { type: "button", class: pick[key(f)] ? "on" : "", "aria-pressed": String(Boolean(pick[key(f)])), "data-k": `cf:${i}`,
        on: { click: () => { pick[key(f)] = !pick[key(f)]; ctx.redraw(); } } }, `${f.flag ? findingName(f.flag) : f.text}：${f.state === "present" ? T("有") : T("无")}`))),
      h("button.btn.secondary", { type: "button", "data-k": "cf-keep", disabled: !open.some((f) => pick[key(f)]), on: { click: () => kit.change(c, ctx, () => {
        const now = nowMs();
        const chosen = open.filter((f) => pick[key(f)]);
        for (const f of chosen) {
          if (f.flag) setFinding(rec, f.flag, f.state, now);
          else addNote(rec, f.text, f.state, "assistant", now);
          delete pick[key(f)];
        }
        log(rec, now, "assistant intake", String(chosen.length));
      }) } }, T("记录所选")));
  }
  if (t.diff.length) {
    parts.push(h("p.small", h("b", T("鉴别诊断（AI，供参考）"))),
      h("table.clinic-table.compact", h("thead", h("tr", h("th", T("诊断")), h("th", T("可能性")), h("th", T("支持")), h("th", T("不支持")), h("th", T("如何区分")))),
        h("tbody", ...t.diff.map((d) => h("tr", h("td", d.name), h("td", LEVEL()[d.likelihood]), h("td", d.for.join("；")), h("td", d.against.join("；")), h("td", d.next))))));
  }
  if (t.tcm) {
    parts.push(h("p.small", h("b", T("中医辨证（AI，单独判断）：")), " ", t.tcm.pattern, t.tcm.basis.length ? ` — ${t.tcm.basis.join("；")}` : "", " ",
      ...t.tcm.cites.map(cite)));
  }
  if (t.kind === "plan") parts.push(h("p.small.muted", T("方案草案见下方「助手的方案」。")));
  return h("div.cg-msg.bot.ai", h("div.cg-bubble", ...parts));
}

/**
 * One step of the assistant: what the clinician said (kept as a turn), then the model asked — and, when it asks for the
 * classical corpus, the corpus searched in this browser and the model asked again, at most SEARCH_ROUNDS times — and
 * its answer kept as a turn.  Bound to the encounter it began on, whichever is open by the time it ends (and dropped if
 * that one was deleted); busy from its first request to its last.  Before the clinician's impression is frozen it may
 * only ask and search; a plan is kept only once the screen is complete and nothing urgent is met.
 */
async function step(c, ctx, kit, mode, said = "") {
  const rec = c.rec;
  if (!rec || c.busy?.[rec.id]) return;
  const alive = () => c.list.some((r) => r.id === rec.id);
  const save = () => { if (alive()) { kit.keep(c, ctx, rec); ctx.redraw(); } };
  const busy = (c.busy ||= {});
  busy[rec.id] = "consult";
  ctx.redraw();
  try {
    if (said) { addTurn(rec, clinicianTurn(said), nowMs()); save(); }
    // one message of the clinician, one question of the site's own model, however many rounds it takes
    const asked = uid("ct");
    /** @type {any[]} */
    let fresh = [];
    let searchable = typeof ctx.corpus === "function";
    for (let round = 0; round <= SEARCH_ROUNDS; round++) {
      if (!alive()) return;
      const g = generalSupport(rec, nowMs());
      const search = searchable && round < SEARCH_ROUNDS;
      const context = consultContext(rec, g.st, g.tri, { mode, search, fresh });
      const r = await callModel(c, ctx, kit, `consult ${context.mode}`, consultMessages(context), rec, asked);
      if (!r || !alive()) return;
      const got = parseConsult(r.text, context);
      if (!got) { ctx.toast(T("AI 助手的回答无法读取，未记录任何内容。"), "err", 5000); return; }
      if (got.action === "search") {
        if (!search || !got.queries.length) { searchable = false; continue; }
        const found = await searchCorpus(ctx, got.queries);
        if (found === null) searchable = false;
        else fresh = [...fresh, ...found.filter((x) => !fresh.some((y) => y.id === x.id))];
        log(rec, nowMs(), "corpus search", `${got.queries.join(" | ")} → ${found === null ? "unavailable" : found.length}`);
        save();
        continue;
      }
      // a plan only on a complete screen with nothing urgent or not yet ruled out: else not even its words
      const ready = g.tri.screened && !g.tri.pending.length && !g.tri.met.length;
      const kept = got.action === "plan" && !ready ? { ...got, say: "", items: [] } : got;
      const { turn, withheld } = withoutIdentifiers(agentTurn(kept, `${r.label} · ${r.model}`));
      addTurn(rec, turn, nowMs(), fresh);
      save();
      if (got.dosed) ctx.toast(T("助手的回答含有剂量，相关内容未显示：剂量由医师按说明书与药典确定。"), "err", 6000);
      if (withheld) ctx.toast(T("助手的回答中疑似含身份信息的部分未记录。"), "err", 6000);
      return;
    }
    ctx.toast(T("AI 助手没有给出下一步。"), "err", 4000);
  } finally {
    delete busy[rec.id];
    ctx.redraw();
  }
}

/**
 * A turn with every text in which privacy.js finds what looks like an identifier left out — a name label the model
 * wrote ("名字是…") would otherwise make the whole encounter unsaveable, and every later request refused.
 * @param {any} t
 */
function withoutIdentifiers(t) {
  let withheld = 0;
  const ok = (/** @type {string} */ x) => { if (x && identifiers(x).length) { withheld++; return ""; } return x; };
  const turn = { ...t, text: ok(t.text),
    asks: t.asks.map((a) => ({ ...a, text: ok(a.text), finding: ok(a.finding) })).filter((a) => a.text && a.finding),
    facts: t.facts.map((f) => ({ ...f, text: ok(f.text) })).filter((f) => f.text),
    diff: t.diff.map((d) => ({ ...d, name: ok(d.name), for: d.for.map(ok).filter(Boolean), against: d.against.map(ok).filter(Boolean), next: ok(d.next) })).filter((d) => d.name),
    tcm: t.tcm ? { ...t.tcm, pattern: ok(t.tcm.pattern), basis: t.tcm.basis.map(ok).filter(Boolean) } : null,
    items: t.items.map((i) => ({ ...i, text: ok(i.text), why: ok(i.why) })).filter((i) => i.text || i.dosed) };
  if (turn.tcm && !turn.tcm.pattern) turn.tcm = null;
  return { turn, withheld };
}

/** The classical corpus searched in this browser (never a server elsewhere); null when it cannot be.  */
async function searchCorpus(ctx, queries) {
  const out = [];
  try {
    for (const q of queries) {
      const r = await Promise.race([ctx.corpus("classics.search", { query: q, k: 5 }), new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 60000))]);
      out.push(...passagesOf(r));
    }
    return out;
  } catch {
    ctx.toast(T("古籍检索不可用（需要本浏览器中的运行环境）：助手将不引用古籍。"), "", 5000);
    return out.length ? out : null;
  }
}

// ------------------------------------------------------------------ the impression, the plan, the decision

/** The clinician's own impression and plan, written and frozen before the assistant assesses or plans.  */
function impression(c, ctx, kit, tri) {
  const rec = c.rec;
  if (frozen(rec)) {
    return me(h("span.lb", T("我的初步判断：")), rec.plan.note || T("（未先写）"), h("small.muted", ` · ${fill(T("冻结于 {0}"), when(rec.plan.frozen))}`));
  }
  const st = (c.cimp ||= {})[rec.id] ||= { text: rec.plan.note || "" };
  return bot(h("p.cg-q", T("先写下你的初步判断与计划，再看助手的评估与方案。")),
    h("textarea", { rows: 3, maxlength: 600, value: st.text, "data-k": "c-impression", on: { input: (e) => { st.text = e.target.value; } } }, st.text),
    h("div.row",
      h("button.btn", { type: "button", "data-k": "c-freeze", on: { click: () => {
        const t = st.text.trim();
        if (t && !kit.admit(ctx, t)) return;
        kit.change(c, ctx, () => {
          const now = nowMs();
          rec.plan.note = t;
          freeze(rec, now);
          if (!t) log(rec, now, "no impression", "");
        });
      } } }, icon("check", "sm"), T("冻结初步判断"))),
    h("small.muted", T("冻结时保存此刻已知的全部事实与用药；之后的修改另行记录。")),
    tri.met.length ? h("p.small.warn", T("急症优先：先处理急症，记录交接。")) : null);
}

/** The assistant's latest plan: each item ticked to adopt into the decision (a medicine proposed, checked by the review).  */
function plan(c, ctx, kit, g) {
  const rec = c.rec;
  const t = [...rec.consult.turns].reverse().find((x) => x.role === "agent" && x.kind === "plan" && x.items.length);
  if (!t) return null;
  // the same gate as every pathway's (gate.js): nothing routine while it is closed, nor while the tables have lapsed
  if (g.tri.met.length) return bot(h("b", T("助手的方案")), h("p.warn", T("急症：先按急症路径处理，不生成常规方案。")));
  if (!g.gate.routine) return bot(h("b", T("助手的方案")), h("p.warn", T(WHY[g.gate.why])));
  if (g.expired) return bot(h("b", T("助手的方案")), h("p.warn", fill(T("规则表已过复核期（{0}）：助手的方案暂停，请人工记录计划。"), g.lapsed[0].by)));
  const d = draft(c);
  const ui = (c.cplan ||= {})[`${rec.id}:${t.at}`] ||= {};
  const locked = Boolean(rec.decision);
  const ev = new Map(rec.consult.evidence.map((e) => [e.id, e]));
  const adopted = new Set(d.items.filter((i) => i.by === "assistant").map((i) => i.text));
  // a medicine or a formula is ticked by the clinician, never by default (the review's D01, C03); the rest by default
  const ticked = (/** @type {any} */ it) => ui[it.id] ?? !(it.kind === "medicine" || it.kind === "formula" || it.product);
  return h("div.cg-msg.bot.plan", h("div.cg-bubble",
    h("b", icon("sparkle", "sm"), " ", T("助手的方案（草案，由你审阅、修改与签署）")),
    h("p.small.muted", fill(T("{0}；不是处方，不含剂量。药物采用后由用药核查复核。"), t.model)),
    ...t.items.map((it) => h("label.check",
      h("input", { type: "checkbox", checked: it.dosed || it.unverified ? false : adopted.has(it.text) || ticked(it),
        disabled: locked || it.dosed || it.unverified || adopted.has(it.text), "data-k": `cp:${it.id}`,
        on: { change: (e) => { ui[it.id] = e.target.checked; ctx.redraw(); } } }),
      h("span", h("span.tag", ITEM_KIND()[it.kind]), " ", it.dosed ? h("i.muted", T("含剂量，未显示")) : it.text,
        it.unverified ? h("span.tag.warn", { title: T("引用了未提供给助手的出处：仅供讨论，不能采用") }, T("出处未核实")) : null,
        it.why ? h("small.muted", ` — ${it.why}`) : null,
        ...it.cites.map((id) => [" ", h("button.linkish.small", { type: "button", on: { click: () => ctx.openPassage(id, null) } }, ev.get(id)?.title || id)]),
        adopted.has(it.text) ? h("span.tag.ok", T("已采用")) : null,
        (it.kind === "medicine" || it.kind === "formula") && !it.dosed ? h("small.muted", it.product ? ` · ${T("采用后由用药核查复核")}` : ` · ${T("不在药物表中：用药核查未覆盖")}`) : null))),
    t.items.some((it) => it.unverified) ? h("p.small.warn", icon("warn", "sm"), " ", T("引用了未提供给助手的出处的项目仅供讨论，不能采用。")) : null,
    locked ? null : h("button.btn", { type: "button", "data-k": "cp-adopt", disabled: !t.items.some((it) => !it.dosed && !it.unverified && !adopted.has(it.text) && ticked(it)),
      on: { click: () => adopt(c, ctx, kit, t, ui) } }, T("采用所选"))));
}

/** The ticked items into the decision's draft; a medicine or formula proposed (an entry of its own, sel_…).  */
function adopt(c, ctx, kit, t, ui) {
  const rec = c.rec;
  const d = draft(c);
  kit.change(c, ctx, () => {
    const now = nowMs();
    const taken = [];
    for (const it of t.items) {
      if (it.dosed || it.unverified || !(ui[it.id] ?? !(it.kind === "medicine" || it.kind === "formula" || it.product)) || d.items.some((x) => x.text === it.text)) continue;
      const item = { id: uid("di"), kind: it.kind, text: it.text, by: "assistant", med: "", meds: /** @type {string[]} */ ([]) };
      d.items.push(item);
      taken.push(it.kind);
      linkMedicines(rec, item, now);
    }
    log(rec, now, "adopted items", taken.join(","));
  });
}

/**
 * The medicines a plan item names, entered as proposed and linked to it (the review's C01, F02, V01): each product of the
 * tables it names (all of them, clause by clause), or — a medicine or a formula the tables do not hold — one entry by
 * its words, which the review says it cannot check.  A medicine already in the list is linked, not entered twice.
 * Nothing for what it says to avoid or stop.
 * @param {any} rec @param {{ kind: string, text: string, med: string, meds: string[] }} item @param {number} now
 */
function linkMedicines(rec, item, now) {
  const live = rec.meds.filter((/** @type {any} */ m) => m.status !== "stopped");
  const { proposed, avoided, ingredients } = productsIn(item.text);
  for (const p of proposed) {
    let m = live.find((/** @type {any} */ x) => x.product === p);
    if (!m) { m = medFrom(p, uid(SELECTED), now); rec.meds.push(m); log(rec, now, frozen(rec) ? "medicine after freeze" : "medicine", `+${p} (named in a plan item)`); }
    item.meds.push(m.id);
  }
  // a drug the tables know only as an ingredient (萘普生): an entry holding it, so the review reads its class
  for (const ing of ingredients) {
    let m = live.find((/** @type {any} */ x) => x.items.some((/** @type {any} */ y) => y.ingredient === ing));
    if (!m) {
      m = medFrom("custom", uid(SELECTED), now);
      Object.assign(m, { product: "custom", name: String(T(INGREDIENTS[ing]?.zh || ing)).split(/[（(]/)[0].slice(0, 60), status: "proposed", source: "prescription", items: [{ ingredient: ing, mg: null }] });
      rec.meds.push(m);
      log(rec, now, frozen(rec) ? "medicine after freeze" : "medicine", `+custom ${ing} (named in a plan item)`);
    }
    item.meds.push(m.id);
  }
  if (!proposed.length && !avoided.length && !ingredients.length && !avoids(item.text) && (item.kind === "medicine" || item.kind === "formula")) {
    let m = live.find((/** @type {any} */ x) => x.product === "custom" && x.name === item.text.slice(0, 60));
    if (!m) {
      m = medFrom("custom", uid(SELECTED), now);
      Object.assign(m, { product: "custom", name: item.text.slice(0, 60), status: "proposed", source: item.kind === "formula" ? "herbal" : "prescription" });
      rec.meds.push(m);
      log(rec, now, frozen(rec) ? "medicine after freeze" : "medicine", "+custom (named in a plan item)");
    }
    item.meds.push(m.id);
  }
  item.med = item.meds[0] || "";
}

/** The decision's draft of a consultation, kept while the page is open.  */
function draft(c) {
  const rec = c.rec;
  return (c.gdraft ||= {})[rec.id] ||= { diagnosis: "", items: [], role: "physician", reviewOn: "", handoff: "", note: "", manual: "", own: "" };
}

function decision(c, ctx, kit, g) {
  const rec = c.rec;
  const revise = () => {
    // a revision (the review's F04): the decision's draft from the one signed, which stays whole in the history
    const x = /** @type {any} */ (rec.decision);
    c.camend = rec.id;
    (c.gdraft ||= {})[rec.id] = { diagnosis: x.diagnosis || "", items: (x.items || []).map((/** @type {any} */ i) => ({ ...i, med: "", meds: [] })), role: x.role, reviewOn: x.reviewOn,
      handoff: x.handoff, note: x.note, manual: x.manual || "", own: "", ownKind: "" };
    ctx.redraw();
  };
  if (rec.decision && c.camend !== rec.id) {
    const x = rec.decision;
    return [me(h("b", T("已签署")), " · ", when(x.at), h("p", h("span.lb", T("诊断：")), x.diagnosis || "—"),
      h("ul", ...(x.items || []).map((i) => h("li", h("span.tag", ITEM_KIND()[i.kind] || i.kind), " ", i.text, i.by === "assistant" ? h("small.muted", ` · ${T("来自助手")}`) : null))),
      x.handoff ? h("p", h("span.lb", T("交接：")), x.handoff) : null,
      x.manual ? h("p", h("span.lb", T("人工复核：")), x.manual) : null,
      x.paused?.length ? h("p", h("span.lb", T("暂停的项目（风险排除后重新评估）：")), joined(x.paused.map((y) => message("{0}", [pausedArg(rec, y)])))) : null,
      x.resumed?.length ? h("p.small", h("span.lb", T("已恢复（复核后）：")), joined(x.resumed.map((y) => message("{0}", [pausedArg(rec, y)])))) : null),
      bot(...(() => {
        // what changed since the signature, with its own way to revise; else the way to revise alone
        const changed = changesSince(c, ctx, revise);
        return [changed, revisionsList(rec, (r) => `${r.diagnosis || "—"} · ${fill(T("{0} 项计划"), (r.items || []).length)}`),
          changed ? null : h("button.btn.secondary.small", { type: "button", "data-k": "cd-revise", on: { click: revise } }, icon("edit", "sm"), T("修订决策"))];
      })())];
  }
  const d = draft(c);
  const problems = generalProblems(rec, d, nowMs()).map((p) => message(p.zh, p.args));
  const field = (key, label, max = 300, rows = 0) => kit.field(label, h(rows ? "textarea" : "input", { type: rows ? null : "text", rows: rows || null, maxlength: max, value: d[key],
    "data-k": `cd-${key}`, on: { change: (e) => { const v = e.target.value.trim(); if (!v || kit.admit(ctx, v)) { d[key] = v; ctx.redraw(); } } } }, rows ? d[key] : null));
  return bot(h("p.cg-q", T("决策：诊断与计划，由你签署")),
    field("diagnosis", T("诊断（医师）")),
    d.items.length ? h("ul.cg-notes", ...d.items.map((i) => h("li", h("span.tag", ITEM_KIND()[i.kind] || i.kind), " ", i.text,
      i.by === "assistant" ? h("small.muted", ` · ${T("来自助手")}`) : null,
      h("button.linkish.small", { type: "button", "data-k": `cd-x:${i.id}`, on: { click: () => kit.change(c, ctx, () => {
        d.items = d.items.filter((y) => y !== i);
        // the medicine its adoption proposed goes with it, while it is still that proposal
        const n = rec.meds.length;
        const linked = [...new Set([i.med, ...(i.meds || [])].filter(Boolean))];
        rec.meds = rec.meds.filter((m) => !(linked.includes(m.id) && m.status === "proposed"));
        if (rec.meds.length < n) log(rec, nowMs(), frozen(rec) ? "medicine after freeze" : "medicine", `-${linked.join(",")} (its item removed)`);
      }) } }, T("删除"))))) : null,
    h("div.row", h("input", { type: "text", maxlength: 200, value: d.own, placeholder: T("加一项你自己的计划"), "aria-label": T("加一项你自己的计划"), "data-k": "cd-own",
      on: { input: (e) => { d.own = e.target.value; } } }),
      // its kind, chosen (the review's C01: a medicine typed here is a medicine, checked as one)
      h("select", { "aria-label": T("类型"), "data-k": "cd-own-kind", on: { change: (e) => { d.ownKind = e.target.value; } } },
        h("option", { value: "", selected: !d.ownKind }, T("类型…")), ...Object.entries(ITEM_KIND()).map(([k, zh]) => h("option", { value: k, selected: d.ownKind === k }, zh))),
      h("button.btn.secondary", { type: "button", "data-k": "cd-own-add", on: { click: () => {
        const v = d.own.trim();
        if (!v || !kit.admit(ctx, v)) return;
        // a medicine it names makes it a medicine, whatever kind was chosen; otherwise a kind must be chosen
        const named = productsIn(v).proposed;
        const kind = named.length ? (named.every((p) => PRODUCT[p]?.formula) ? "formula" : "medicine") : d.ownKind;
        if (!kind) { ctx.toast(T("请先选择类型"), "err", 4000); return; }
        kit.change(c, ctx, () => {
          const item = { id: uid("di"), kind, text: v.slice(0, 200), by: "clinician", med: "", meds: /** @type {string[]} */ ([]) };
          d.items.push(item);
          linkMedicines(rec, item, nowMs());
          d.own = "";
          d.ownKind = "";
        });
      } } }, T("添加"))),
    h("div.cg-row", kit.roleSelect(d), kit.field(T("复评日期"), h("input", { type: "date", value: d.reviewOn, "data-k": "cd-review", on: { change: (e) => { d.reviewOn = e.target.value; } } }))),
    field("handoff", T("交接（急症、转诊或暂缓项目由谁、何时解决）"), 200, 2),
    field("note", T("说明"), 600, 2),
    manualField(ctx, kit, d, g.lapsed, "cd-manual"),
    // routine care closed: what will be paused with the handoff; open again: what was paused, reviewed before it is back
    !g.gate.routine && d.items.some(routineItem) ? h("p.small.warn", icon("warn", "sm"), " ", T("只签交接；初始计划中的项目与拟用药物保留在记录中，暂停，风险排除后重新评估。"), " ",
      joined(d.items.filter(routineItem).map((i) => i.text))) : null,
    g.gate.routine && reactivated(rec, { items: d.items }).length ? h("label.check", h("input", { type: "checkbox", checked: Boolean(d.resume), "data-k": "cd-resume",
      on: { change: (e) => { d.resume = e.target.checked; ctx.redraw(); } } }), h("span", T("我已重新评估此前暂停的项目，风险已排除"))) : null,
    c.camend === rec.id ? h("p.small.muted", icon("edit", "sm"), " ", T("修订决策：新签署的决策成为当前决策；原决策完整保留在修订历史中。"), " ",
      h("button.linkish.small", { type: "button", "data-k": "cd-revise-cancel", on: { click: () => { c.camend = null; delete c.gdraft[rec.id]; ctx.redraw(); } } }, T("取消"))) : null,
    problems.length ? h("ul.clinic-blockers", ...problems.map((p) => h("li", p))) : null,
    h("button.btn", { type: "button", "data-k": "cd-sign", disabled: problems.length > 0, on: { click: () => {
      kit.archive(c, ctx, () => signGeneral(rec, { role: d.role, reviewOn: d.reviewOn, handoff: d.handoff, note: d.note, diagnosis: d.diagnosis, manual: d.manual, resume: Boolean(d.resume),
        items: d.items.map(({ id, kind, text, by }) => ({ id: id.slice(0, 24), kind, text, by })) }, nowMs()))
        .then((ok) => { if (ok && c.camend === rec.id) { c.camend = null; ctx.redraw(); } });
    } } }, icon("check", "sm"), T("签署决策")));
}

function followUp(c, ctx, kit) {
  // the follow-up (view/clinic-desk.js): the red flags asked again, the actual use, what the patient bought in their own
  // words, the goal and its measure, and the four-line note confirmed — shared with the knee pathway
  return bot(h("p.cg-q", T("随访")), followupCard(c, ctx, kit));
}
