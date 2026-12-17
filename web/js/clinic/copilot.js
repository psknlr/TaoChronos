// @ts-check
// TaoClin Agent (docs/clinic.md, the agent; ADR 0053): the conversation's own reasoning.  What the agent says next is
// computed from the record and the decision support each time the page is drawn — the urgent rules and the gate first,
// then the questions still worth asking, then the clinician's own judgment, and only after it the comparison, the
// recommended plan and the decision —, so it never says what the record no longer holds.  What a message asks for: a
// document, the next step, an explanation, or else it is the case itself, read for its facts (capture.js).  And, with a
// model the clinician approved, what the model is given — the support's own state, the physician's message, never the
// patient's identity — and what is kept of its answer: a fact only with the physician's own words it rests on, a
// question only of those the support asks, a citation only of the sources it was given; its words withheld whole when
// they give a dose or a regimen, carry an identifier, or name a treatment before the clinician has frozen a plan.
// The agent decides nothing; this module sends nothing (../clinic-model.js does).

import { ACTIONS, DERIVED, DIFFERENTIALS, DO_NOT, FINDING, FINDINGS, GOALS, PATTERNS, PRODUCT, PRODUCTS, QUESTIONS } from "./knowledge.js";
import { FLAG_IDS, RED_FLAGS } from "./universal.js";
import { packFor } from "./specialty.js";
import { WHY } from "./gate.js";
import { frozen, isFinding } from "./record.js";
import { doses, explainContext, jsonIn, namesOf, regimen } from "./agent.js";
import { identifiers } from "./privacy.js";
import { ruleOf } from "./labels.js";
import { APPROACHES as APPROACH_ZH } from "./approaches.js";
import { LANGUAGE, T } from "../i18n.js";

/** @typedef {import("./record.js").Encounter} Encounter */
/** @typedef {import("./record.js").Turn} Turn */
/** @typedef {import("./record.js").DocKind} DocKind */
/** @typedef {{ zh: string, args: string[] }} Msg  a message of the page, its arguments typed as labels.js argText reads them */
/** @typedef {"pending" | "screen" | "specialty" | "voi" | "criteria" | "contrast"} AskWhy */
/** @typedef {{ id: string, why: AskWhy }} AskItem  a finding to ask, answered where the agent asks it */
/** @typedef {"urgent" | "pending" | "age" | "screen" | "child" | "facts" | "judgment" | "decide" | "follow" | "done"} Stage */
/** @typedef {"basics" | "screen" | "specialty" | "vitals" | "judgment" | "impression" | "compare" | "plan" | "decision" | "followup"} Need */
/** @typedef {"explain" | "assess" | "draft" | DocKind} Chip */
/** @typedef {{ stage: Stage, say: Msg[], asks: AskItem[], need: Need[], chips: Chip[] }} Step */

const uniq = (/** @type {string[]} */ xs) => [...new Set(xs)];
/** A name without its parenthesis or after its colon (扶正祛邪：补肝肾… is 扶正祛邪).  @param {string} x */
const short = (x) => x.split(/[（(：:]/)[0].trim();
/** A finding the agent may ask in place: one the record holds that no measure derives (an age threshold is asked as the age). */
const askable = (/** @type {string} */ id) => isFinding(id) && !DERIVED.includes(id) && !/^age_\d+$/.test(id);
const unknownIn = (/** @type {Record<string, string>} */ st, /** @type {string} */ id) => (st[id] || "unknown") === "unknown";

/**
 * The agent's next turn on an encounter of the knee pathway: where it is, what to say, the questions to answer in place,
 * the part of the record to complete now, and what to offer.
 * @param {Encounter} rec @param {any} s the support (engine.js) @param {any} ap the approaches (approaches.js), or null before the clinician's judgment
 * @returns {Step}
 */
export function kneeStep(rec, s, ap) {
  return withBasics(rec, kneeNext(rec, s, ap));
}

/** Until the age and the sex are entered, the turn asks for them too (the rules read both; an age threshold is asked as the age).  @param {Encounter} rec @param {Step} step @returns {Step} */
function withBasics(rec, step) {
  if ((rec.age !== null && rec.sex !== null) || step.need.includes("basics") || ["urgent", "decide", "follow", "done", "child"].includes(step.stage)) return step;
  return { ...step, need: ["basics", ...step.need] };
}

/** @param {Encounter} rec @param {any} s @param {any} ap @returns {Step} */
function kneeNext(rec, s, ap) {
  const st = s.states;
  const open = (/** @type {string} */ id) => unknownIn(st, id) && askable(id);
  const decided = Boolean(rec.decision);
  if (s.urgent.met.length && !decided) {
    return { stage: "urgent", say: [{ zh: "急症优先：{0}。常规方案已暂停；请记录交接（由谁、何时评估）并签署。", args: s.urgent.met.map((/** @type {any} */ u) => `r:${u.id}`) }],
      asks: [], need: ["decision"], chips: ["referral", "note"] };
  }
  if (decided) return afterDecision(rec, true);
  const why = s.gate.why;
  if (why === "pending") {
    const waits = uniq(s.urgent.pending.flatMap((/** @type {any} */ p) => p.waits));
    return { stage: "pending", say: [{ zh: "尚未排除：{0}。先回答这几个问题，常规方案在此之前暂停。", args: s.urgent.pending.map((/** @type {any} */ p) => `r:${p.id}`) }],
      asks: waits.filter(open).slice(0, 3).map((id) => ({ id, why: "pending" })), need: waits.some((id) => !askable(id)) ? ["basics"] : [], chips: ["note"] };
  }
  if (rec.age === null) return { stage: "age", say: [{ zh: "先填年龄与性别：本路径只用于16岁及以上，部分规则按年龄判断。", args: [] }], asks: [], need: ["basics"], chips: [] };
  if (why === "screen") {
    const left = s.gate.tri.unscreened.filter(open);
    return { stage: "screen", say: [{ zh: "危险信号还有 {0} 项未问：逐项回答，或在下方一次答完。", args: [`n:${left.length}`] }],
      asks: left.slice(0, 3).map((/** @type {string} */ id) => ({ id, why: "screen" })), need: ["screen"], chips: [] };
  }
  if (why === "child") return { stage: "child", say: [{ zh: WHY.child, args: [] }], asks: [], need: ["decision"], chips: ["referral", "note"] };
  const isFrozen = frozen(rec);
  // a referral, a contraindication or a caution not yet ruled out closes nothing, but is asked before the signature
  const pendingAsks = uniq(s.urgent.pending.flatMap((/** @type {any} */ p) => p.waits)).filter(open).map((id) => /** @type {AskItem} */ ({ id, why: "pending" }));
  if (!isFrozen) {
    // before the freeze: what is still worth asking — the pathway's questions by their value, then what the clinical
    // diagnosis waits on —, and the clinician's own judgment
    const asks = [...pendingAsks, ...uniq([...s.questions.flatMap((/** @type {any} */ q) => q.findings), ...(s.oa.criteria === "maybe" ? s.oa.criteriaWaits : [])]).filter(open)
      .filter((id) => !pendingAsks.some((a) => a.id === id))
      .map((id) => /** @type {AskItem} */ ({ id, why: s.questions.some((/** @type {any} */ q) => q.findings.includes(id)) ? "voi" : "criteria" }))].slice(0, 3);
    const known = FINDINGS.filter((f) => st[f.id] === "present" && !DERIVED.includes(f.id)).length;
    if (known < 2 && !(rec.narrative || []).length && !(rec.chat || []).some((t) => t.role === "clinician")) {
      return { stage: "facts", say: [{ zh: "请把患者的原话或你的所见告诉我（中文或英文）：我只读出明说的内容，由你逐项确认后记录。", args: [] }], asks, need: [], chips: [] };
    }
    const say = [{ zh: "已记录 {0} 项症状与体征。准备好时，写下你自己的初步判断与计划并冻结——之后我再给出历代思路的比较与推荐方案。", args: [`n:${known}`] }];
    // the comparison opens once the clinician's own pattern judgment is recorded (the desk's rule): its question first
    if (ap && !ap.closed && rec.plan.tcm) say.push(...compareSay(ap));
    return { stage: "judgment", say, asks: [...asks, ...contrastAsks(ap, open, asks)].slice(0, 3), need: ["judgment", ...(ap && !ap.closed && rec.plan.tcm ? /** @type {Need[]} */ (["compare"]) : [])], chips: ["note"] };
  }
  /** @type {Msg[]} */
  const say = [{ zh: "你的计划已冻结（{0}）。", args: [rec.plan.actions.length ? `n:${rec.plan.actions.length}` : "t:—"] }];
  if (s.knowledge.expired) say.push({ zh: "规则表已过复核期：建议暂缓；签署前须记录人工复核。", args: [] });
  else if (ap && !ap.closed) say.push(...compareSay(ap));
  // what holds the plan's items for this patient — the clinical diagnosis waiting on a fact — before what tells the
  // approaches apart
  /** @type {AskItem[]} */
  const criteria = (s.oa.criteria === "maybe" ? /** @type {string[]} */ (s.oa.criteriaWaits) : []).filter(open).filter((id) => !pendingAsks.some((a) => a.id === id))
    .map((id) => ({ id, why: "criteria" }));
  if (criteria.length) say.push({ zh: "推荐方案中的部分项目在等这些事实：{0}", args: criteria.map((a) => `f:${a.id}`) });
  say.push({ zh: "推荐方案在下面：核对后签署今日决定。", args: [] });
  const first = [...pendingAsks, ...criteria];
  return { stage: "decide", say, asks: [...first, ...contrastAsks(ap, open, first)].slice(0, 3), need: ["compare", "plan", "decision"], chips: ["explain", "note"] };
}

/** What the comparison says in a line or two: the best-supported approach, its contrast, and the question between them.  @param {any} ap */
function compareSay(ap) {
  /** @type {Msg[]} */
  const out = [];
  const best = ap.ranked[0];
  const contrast = ap.compare.find((/** @type {any} */ x) => x.kind === "contrast");
  if (!best) return [{ zh: "证据不足，暂不比较历代思路：再问一两个问题。", args: [] }];
  const other = contrast ? ap.ranked.find((/** @type {any} */ v) => v.id === contrast.b) || null : null;
  const name = (/** @type {string} */ id) => `t:${short(String(T(APPROACH_ZH[/** @type {keyof typeof APPROACH_ZH} */ (id)] || id)))}`;
  out.push(other ? { zh: "支持最多的是「{0}」（{1}）；与之对照的是「{2}」（{3}）。", args: [name(best.approach), `p:${best.formula}`, name(other.approach), `p:${other.formula}`] }
    : { zh: "支持最多的是「{0}」（{1}）。", args: [name(best.approach), `p:${best.formula}`] });
  const q = ap.questions[0];
  const asked = q ? q.findings.map((/** @type {string} */ id) => `f:${id}`) : [];
  if (q) out.push(q.kind === "distinguish" ? { zh: "能区分它们的问题：{0}", args: asked } : { zh: "下一个值得问的：{0}", args: asked });
  return out;
}

/** The comparison's own questions, after those already asked.  @param {any} ap @param {(id: string) => boolean} open @param {AskItem[]} already */
function contrastAsks(ap, open, already) {
  if (!ap || ap.closed) return [];
  return uniq(ap.questions.flatMap((/** @type {any} */ q) => q.findings)).filter((id) => open(id) && !already.some((a) => a.id === id)).map((id) => /** @type {AskItem} */ ({ id, why: "contrast" }));
}

/** After the decision: the follow-up, then the documents.  @param {Encounter} rec @param {boolean} handout */
function afterDecision(rec, handout) {
  const d = /** @type {NonNullable<Encounter["decision"]>} */ (rec.decision);
  const followed = rec.followups.some((f) => f.at >= d.at);
  if (!followed) {
    return { stage: /** @type {Stage} */ ("follow"), say: [{ zh: "今日决定已签署。复诊时在这里记录随访：实际用药、目标变化与危险信号复查。", args: [] }], asks: [],
      need: /** @type {Need[]} */ (["followup"]), chips: /** @type {Chip[]} */ ([...(handout ? ["handout"] : []), "note", ...(d.handoff ? ["referral"] : [])]) };
  }
  return { stage: /** @type {Stage} */ ("done"), say: [{ zh: "随访已记录。需要时生成文书，或开始下一次就诊。", args: [] }], asks: [],
    need: /** @type {Need[]} */ (["followup"]), chips: /** @type {Chip[]} */ (["followup", "note", ...(handout ? ["handout"] : [])]) };
}

/**
 * The agent's next turn on a consultation (any specialty; general.js): the emergency first, then what a rule not yet
 * ruled out waits on, the age, the universal screen, the specialty's own red flags, the vital signs and the clinician's
 * impression; after it the assistant's assessment and plan (with a model), the decision and the follow-up.
 * @param {Encounter} rec @param {ReturnType<typeof import("./general.js").generalSupport>} g
 * @returns {Step}
 */
export function consultStep(rec, g) {
  return withBasics(rec, consultNext(rec, g));
}

/** @param {Encounter} rec @param {ReturnType<typeof import("./general.js").generalSupport>} g @returns {Step} */
function consultNext(rec, g) {
  const tri = g.tri, st = g.st;
  const open = (/** @type {string} */ id) => unknownIn(st, id) && askable(id);
  const decided = Boolean(rec.decision);
  if (tri.met.length && !decided) {
    return { stage: "urgent", say: [{ zh: "急症优先：{0}。常规方案已暂停；请记录交接（由谁、何时评估）并签署。", args: tri.met.map((m) => `r:${m.id}`) }],
      asks: [], need: ["decision"], chips: ["referral", "note"] };
  }
  if (decided) return afterDecision(rec, !tri.met.length);
  // an emergency or urgent rule not yet ruled out closes routine care (gate.js); the others are asked before the signature
  const closing = tri.pending.filter((p) => p.level === "emergency" || p.level === "urgent");
  if (closing.length) {
    const waits = uniq(closing.flatMap((p) => p.waits));
    return { stage: "pending", say: [{ zh: "尚未排除：{0}。先回答这几个问题，常规方案在此之前暂停。", args: closing.map((p) => `r:${p.id}`) }],
      asks: waits.filter(open).slice(0, 3).map((id) => ({ id, why: "pending" })), need: waits.some((id) => !askable(id)) ? ["basics"] : [], chips: ["note"] };
  }
  const pendingAsks = uniq(tri.pending.flatMap((p) => p.waits)).filter(open).map((id) => /** @type {AskItem} */ ({ id, why: "pending" }));
  if (rec.age === null || rec.sex === null) return { stage: "age", say: [{ zh: "患者的年龄与性别？部分危险信号与评分按年龄、性别判断。", args: [] }], asks: [], need: ["basics"], chips: [] };
  if (!tri.screened) {
    const left = tri.unscreened.filter(open);
    return { stage: "screen", say: [{ zh: "危险信号还有 {0} 项未问：逐项回答，或在下方一次答完。", args: [`n:${left.length}`] }],
      asks: left.slice(0, 3).map((id) => ({ id, why: "screen" })), need: ["screen"], chips: [] };
  }
  const own = g.pack.flags.map((f) => f.id).filter(open);
  const isFrozen = frozen(rec);
  if (!isFrozen) {
    /** @type {Msg[]} */
    const say = [];
    if (own.length) say.push({ zh: "本专科的危险信号还有 {0} 项未问。", args: [`n:${own.length}`] });
    if (!rec.consult?.vitals) say.push({ zh: "如已测量，记录生命体征（NEWS2）。", args: [] });
    say.push({ zh: "写下你的初步判断与计划并冻结；之后助手才评估并起草方案。", args: [] });
    return { stage: "judgment", say, asks: [...pendingAsks, ...own.filter((id) => !pendingAsks.some((a) => a.id === id)).map((id) => /** @type {AskItem} */ ({ id, why: "specialty" }))].slice(0, 3),
      need: [...(own.length ? /** @type {Need[]} */ (["specialty"]) : []), ...(!rec.consult?.vitals ? /** @type {Need[]} */ (["vitals"]) : []), "impression"], chips: ["note"] };
  }
  return { stage: "decide", say: [{ zh: "初步判断已冻结。写下诊断与计划项目，经用药核查后签署；有已批准的模型时，可请助手评估、起草方案。", args: [] }],
    asks: [...pendingAsks, ...own.filter((id) => !pendingAsks.some((a) => a.id === id)).map((id) => /** @type {AskItem} */ ({ id, why: "specialty" }))].slice(0, 3),
    need: ["plan", "decision"], chips: ["assess", "draft", "note"] };
}

// ------------------------------------------------------------------ what a message asks for

/**
 * The commands a short message may be: a document, the next step, an explanation.  A message longer than a command is
 * the case itself, whatever it mentions (a referral the patient had is history, not a request).
 * @type {[Chip | "next", RegExp][]}
 */
const COMMANDS = [
  ["referral", /转诊(?:单|信|函|记录)?$|^(?:写|生成|起草|做|出)(?:一?份|个|一?封)?(?:转诊|转介|交接|会诊)|(?:referral|refer(?:ral)?\s+letter|hand-?off\s+(?:note|letter))\b/i],
  ["handout", /宣教|患者(?:须知|说明|材料|指导|手册)|健康教育|给患者(?:的|写)|(?:handout|leaflet|patient\s+(?:information|instructions|education|sheet))\b/i],
  ["followup", /^(?:写|生成|起草|做)(?:一?份|个)?随访|随访(?:记录|小结|笔记)$|follow-?up\s+(?:note|summary)\b/i],
  ["note", /^(?:写|生成|起草|做)(?:一?份|个)?(?:病历|门诊记录|就诊记录|病程记录|记录|小结|总结)|^(?:病历|门诊记录|就诊记录|小结|总结)$|(?:visit|clinic|progress|consultation)\s+note\b|\bSOAP\b|^(?:write|draft)\s+(?:it\s+)?(?:up|a\s+note|the\s+note)\b|^summari[sz]e\b/i],
  ["next", /^(?:下一步|接下来|然后呢|还(?:要|需要|该)问什么|问什么|下一个问题)|^what(?:'s|\s+is)?\s+next\b|\bnext\s+step\b|^what\s+(?:else\s+)?should\s+i\s+ask\b/i],
  ["explain", /为什么|为何|依据是?什么|有什么依据|出处|理由是|^why\b|\bwhy\s+(?:is|was|does|do|did|the|this|that|not)\b|^explain\b|\bwhat\s+is\s+the\s+evidence\b/i],
];
/** @typedef {Chip | "next" | "words"} Intent */

/** What a message asks the agent for.  @param {string} text @returns {Intent} */
export function intentOf(text) {
  const t = String(text || "").trim();
  if (!t) return "next";
  if (t.length > 60) return "words";
  for (const [k, re] of COMMANDS) if (re.test(t)) return k;
  return "words";
}

// ------------------------------------------------------------------ the model: what it is given, what is kept

/** The findings the agent may read on the knee pathway: every finding the form asks but the derived, and the screen's red flags. */
export const READABLE = uniq([...FINDINGS.filter((f) => !DERIVED.includes(f.id)).map((f) => f.id), ...FLAG_IDS]);
const READABLE_SET = new Set(READABLE);
/** @param {string} id */
const zhName = (id) => FINDING[id]?.zh || RED_FLAGS.find((f) => f.id === id)?.zh || id;
const goalZh = (/** @type {string} */ id) => GOALS.find(([g]) => g === id)?.[1] || id;
const actionZh = (/** @type {string} */ id) => ACTIONS.find((a) => a.id === id)?.zh || DO_NOT.find((d) => d.id === id)?.zh || id;
const patternZh = (/** @type {string} */ id) => (id === "undecided" ? "undecided" : PATTERNS.find((p) => p.id === id)?.zh || id);

/**
 * What the model is given for a turn of the knee pathway: the support's own state as the page shows it — the gate, the
 * questions it asks, the clinician's judgment once recorded, and only then the comparison and, once the plan is frozen,
 * the recommended plan with its sources —; the patient as recorded facts, never their identity; and the last turns.
 * @param {Encounter} rec @param {any} s the support @param {{ step: Step, ap: any, rx?: any, draft?: any, history?: Turn[] }} o
 */
export function kneeContext(rec, s, o) {
  const st = s.states;
  const routine = s.gate.routine && !s.urgent.met.length && !s.knowledge.expired;
  const isFrozen = frozen(rec);
  const judged = isFrozen || Boolean(rec.plan.tcm);
  const facts = (/** @type {string} */ v) => Object.entries(/** @type {Record<string, string>} */ (st)).filter(([id, x]) => x === v && READABLE_SET.has(id)).map(([id]) => zhName(id));
  const explained = isFrozen && routine && o.rx ? explainContext(rec, s, o.rx, o.draft || null) : null;
  const ap = judged && routine && o.ap && !o.ap.closed ? o.ap : null;
  return {
    pathway: "adult knee pain",
    stage: o.step.stage,
    patient: { age: rec.age, sex: rec.sex, bmi: rec.bmi },
    present: facts("present"),
    absent: facts("absent"),
    goals: rec.goals.map(goalZh),
    medicines: rec.meds.filter((m) => m.status !== "stopped").map((m) => ({ name: m.name || PRODUCT[m.product]?.zh || m.product, status: m.status })),
    urgent: s.urgent.met.map((/** @type {any} */ u) => ruleOf(u.id).zh),
    notRuledOut: s.urgent.met.length ? [] : s.urgent.pending.map((/** @type {any} */ p) => ({ rule: ruleOf(p.id).zh, waits: p.waits.map(zhName) })),
    gate: s.gate.why ? WHY[/** @type {keyof typeof WHY} */ (s.gate.why)] : "",
    tablesLapsed: Boolean(s.knowledge.expired),
    silent: Boolean(rec.plan.silent),
    nextQuestions: o.step.asks.map((a) => ({ id: a.id, name: zhName(a.id) })),
    judgment: judged ? { pattern: rec.plan.tcm ? patternZh(rec.plan.tcm) : null, plan: isFrozen ? rec.plan.actions.map(actionZh) : null } : null,
    approaches: ap ? ap.ranked.slice(0, 3).map((/** @type {any} */ v) => ({ formula: PRODUCT[v.formula]?.zh || v.formula, approach: v.approach,
      supportedBy: v.support.map((/** @type {any} */ f) => (f.id === "complaint" ? "knee pain" : zhName(f.id))), against: v.against.map((/** @type {any} */ f) => zhName(f.id)),
      historical: true })) : null,
    support: explained ? { items: explained.items, reminder: explained.reminder, medicines: explained.medicines, formulas: explained.formulas.map((f) => ({ name: f.name, standing: f.standing, note: f.note })),
      recommendedPlan: explained.recommendedPlan } : null,
    decision: rec.decision ? { final: rec.decision.final.map(actionZh), handoff: Boolean(rec.decision.handoff) } : null,
    sources: explained ? explained.sources : {},
    history: (o.history || []).slice(-6).map((t) => ({ by: t.role === "clinician" ? "physician" : "agent", text: String(t.text || "").slice(0, 400) })),
  };
}
/** @typedef {ReturnType<typeof kneeContext>} KneeContext */

/** What the model is asked for a turn of the knee pathway.  @param {KneeContext} context @param {string} said what the physician just wrote */
export function kneeMessages(context, said) {
  const system = [
    "You are the conversational agent of TaoClin, a clinical decision support, talking with a physician about a de-identified adult knee-pain encounter. The page's rules have already computed the state in the JSON of the message: the safety gate, the questions worth asking next and, only once the physician has recorded their own judgment, the comparison of historical approaches and the recommended plan.",
    `Answer what the physician just wrote, briefly (at most 120 words), in ${LANGUAGE?.english || "English"}.`,
    "Safety first: when \"urgent\" or \"notRuledOut\" is not empty, begin with what must be done or asked.",
    "You do not decide and you do not prescribe. Never write a dose, an amount, or how often or for how long anything is taken.",
    "While \"judgment\" is null the physician has not recorded their own judgment: name no diagnosis, pattern, formula, medicine or treatment; help gather the facts, and say which of \"nextQuestions\" to ask.",
    "Name only the items, formulas and approaches the JSON holds, as historical or rule-based where it says so; cite only the ids of \"sources\".",
    "Read the facts the physician's message states: a finding's id below, \"present\" or \"absent\", and the exact words of the message it rests on; nothing the message does not state.",
    "Write your reply as plain text first. Then end with one fenced JSON block and nothing after it: ```json {\"facts\": [{\"id\": \"<finding id>\", \"state\": \"present\" | \"absent\", \"words\": \"<the message's exact words>\"}], \"asks\": [\"<an id of nextQuestions>\"], \"cites\": [\"<an id of sources>\"]} ```",
    "Findings:", ...READABLE.map((id) => `${id}: ${zhName(id)}`),
  ].join("\n");
  return { system, text: `The physician wrote:\n${String(said || "").slice(0, 2000)}\n\nThe decision support's state (JSON):\n${JSON.stringify(context)}` };
}

/** An answer's words and its JSON: the text before its fenced block (or before a bare object), and the object.  @param {string} raw */
export function splitAnswer(raw) {
  const s = String(raw || "");
  const fence = s.indexOf("```");
  const j = jsonIn(s);
  let prose;
  if (fence >= 0) prose = s.slice(0, fence);
  else {
    const brace = s.indexOf("{");
    prose = brace >= 0 && j ? s.slice(0, brace) : s;
  }
  prose = prose.trim();
  // an answer that is only an object: its own words, if it gives them
  if (!prose && j && typeof j === "object") prose = typeof j.say === "string" ? j.say.trim() : typeof j.answer === "string" ? j.answer.trim() : "";
  return { prose, json: j && typeof j === "object" && !Array.isArray(j) ? j : null };
}

const fold = (/** @type {string} */ x) => String(x || "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * The names of treatments, formulas, medicinals, patterns and diagnoses a text gives that neither what the agent was
 * given nor what the physician wrote holds: before the freeze, a suggestion that would anchor the clinician's own
 * judgment; after it, an item the support did not show.  The longest names first, each masked once matched.
 * @param {string} text @param {object} context @param {string} said @returns {string[]}
 */
export function unshownNames(text, context, said) {
  const given = fold(`${JSON.stringify(context)}\n${said}`);
  const head = (/** @type {string} */ zh) => zh.split(/[（(]/)[0].trim();
  /** @type {[string, string][]} */
  const pairs = [];
  for (const [id, names] of namesOf()) for (const n of names) pairs.push([id, n]);
  for (const a of ACTIONS) for (const n of [head(a.zh), head(String(T(a.zh)))]) pairs.push([`a:${a.id}`, n]);
  for (const p of PATTERNS) for (const n of [head(p.zh), head(String(T(p.zh)))]) pairs.push([`t:${p.id}`, n]);
  for (const d of DIFFERENTIALS) for (const n of [head(d.zh), head(String(T(d.zh)))]) pairs.push([`x:${d.id}`, n]);
  const sorted = pairs.map(([id, n]) => /** @type {[string, string]} */ ([id, fold(n)])).filter(([, n]) => n.length >= 2).sort((a, b) => b[1].length - a[1].length);
  let rest = fold(text);
  const out = [];
  for (const [id, n] of sorted) {
    if (!rest.includes(n)) continue;
    if (!given.includes(n)) out.push(id);
    rest = rest.split(n).join("\u0000");
  }
  return uniq(out);
}

/**
 * Whether the clinician's plan was frozen when the agent was asked (its context names the plan) — and suggestions are
 * shown: in the silent mode nothing is, so the agent names no treatment it was not given then either.
 * @param {{ judgment?: any, silent?: boolean }} context
 */
const planFrozen = (context) => Array.isArray(context.judgment?.plan) && !context.silent;

/**
 * Why words of the agent may not be shown: a dose or a regimen the support did not give, an identifier, or — before the
 * plan is frozen — a treatment, a formula, a pattern or a diagnosis the clinician was not shown.  Empty when they may.
 * @param {string} text @param {{ judgment?: any, silent?: boolean }} context @param {string} said @returns {("dose" | "identifier" | "early")[]}
 */
export function withheldFrom(text, context, said) {
  /** @type {("dose" | "identifier" | "early")[]} */
  const out = [];
  if (!text) return out;
  if (doses(text, context).length || regimen(text, context).length) out.push("dose");
  if (identifiers(text).length) out.push("identifier");
  if (!planFrozen(context) && unshownNames(text, context, said).length) out.push("early");
  return out;
}

/**
 * What is kept of the model's answer on the knee pathway: its words unless withheld; each fact it read — a finding it
 * may read, a state, and the physician's own words it rests on, found in what they wrote —; the questions among those
 * the support asks; the citations among the sources it was given; and, once the plan is frozen, the items it named that
 * the support did not show (named back to the physician).
 * @param {string} answer @param {KneeContext} context @param {string} said
 */
export function parseKnee(answer, context, said) {
  const { prose, json } = splitAnswer(answer);
  const hay = fold(said);
  /** @type {{ id: string, state: "present" | "absent", words: string }[]} */
  const facts = [];
  for (const f of Array.isArray(json?.facts) ? json.facts : []) {
    if (!f || typeof f.id !== "string" || !READABLE_SET.has(f.id) || (f.state !== "present" && f.state !== "absent") || facts.some((x) => x.id === f.id)) continue;
    const words = typeof f.words === "string" ? f.words.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    // a fact rests on the physician's own words, or it is not one: the model's paraphrase or guess is no fact
    if (!words || !hay.includes(fold(words)) || identifiers(words).length) continue;
    facts.push({ id: f.id, state: f.state, words });
  }
  const asked = new Set(context.nextQuestions.map((q) => q.id));
  const asks = uniq((Array.isArray(json?.asks) ? json.asks : []).filter((/** @type {any} */ x) => typeof x === "string" && asked.has(x))).slice(0, 3);
  const cites = uniq((Array.isArray(json?.cites) ? json.cites : []).filter((/** @type {any} */ x) => typeof x === "string" && Object.hasOwn(context.sources, x))).slice(0, 12);
  const text = prose.slice(0, 2000);
  const withheld = withheldFrom(text, context, said);
  const offList = !withheld.length && planFrozen(context) ? unshownNames(text, context, said).filter((id) => /^[pid]:/.test(id)) : [];
  return { text: withheld.length ? "" : text, facts: facts.slice(0, 12), asks, cites: withheld.length ? [] : cites, withheld, offList, read: Boolean(prose || json) };
}

/**
 * A kept answer as a turn of the conversation (the shape of a consultation's turn: record.js turnOk).
 * @param {ReturnType<typeof parseKnee>} got @param {string} model "label · model"
 * @returns {Turn}
 */
export function kneeTurn(got, model) {
  /** @type {Turn} */
  const t = { at: 0, role: "agent", kind: "ask", text: got.text, asks: got.asks.map((id) => ({ text: "", finding: "", flag: id })),
    facts: got.facts.map((f) => ({ text: f.words, state: f.state, flag: f.id })), diff: [], tcm: null, items: [], cites: got.cites, model: String(model).slice(0, 120) };
  if (got.withheld.length) t.withheld = got.withheld;
  return t;
}

/**
 * What of a reply still arriving may be shown: its whole clauses before the fenced block, as long as they pass `ok`;
 * once a clause fails, nothing more (`stop`) — the reply is then judged whole when it has arrived.
 * @param {string} sofar the answer so far @param {(text: string) => boolean} ok
 * @returns {{ text: string, stop: boolean }}
 */
export function streamable(sofar, ok) {
  const s = String(sofar || "");
  const fence = s.indexOf("```");
  const body = fence >= 0 ? s.slice(0, fence) : s;
  if (/^\s*\{/.test(body)) return { text: "", stop: false }; // an answer that is only an object: nothing to show as it comes
  // the last clause end: a full stop, a question or exclamation mark, a semicolon, a line's end (an English full stop only
  // before a space — 1.5 is no clause end)
  let end = -1;
  for (const m of body.matchAll(/[。！？；!?;\n]|\.(?=\s)/g)) end = (m.index ?? -1) + m[0].length;
  if (fence >= 0) end = body.length;
  const whole = end > 0 ? body.slice(0, end).trim() : "";
  if (!whole) return { text: "", stop: false };
  return ok(whole) ? { text: whole, stop: false } : { text: "", stop: true };
}

/** The products of the list, by id: what a document or a reply may name of the patient's medicines.  @param {string} id */
export const productZh = (id) => PRODUCT[id]?.zh || id;
/** Every product of the tables (a test holds the names). */
export const PRODUCT_IDS = PRODUCTS.map((p) => p.id);
/** The questions of the pathway, by id (the agent names a question by the findings it asks). */
export const QUESTION_IDS = QUESTIONS.map((q) => q.id);
/** The specialty pack of a consultation (its own red flags).  @param {Encounter} rec */
export const packOfRec = (rec) => packFor(rec.consult?.specialty || "");
