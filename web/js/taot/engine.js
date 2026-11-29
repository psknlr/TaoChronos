// @ts-check
// 小道 · Taot in the page — the persistent personal memory of 道乃久 (docs/taot.md, docs/adr/0041-taot-personal-memory.md).
//
// Everything that decides is here, in the person's browser, and nothing waits for a server: before a turn, what their
// message asks of the memory outright (extract.js: 记住…, 以后…, 忘掉…) is done, and what it shows of their preferences
// is counted (preferences.js); for the turn, the memories that bear on its question are chosen within a budget and
// written into its instructions as data (retrieval.js); during it, the model may keep, find or forget a memory through
// three tools that run in this page — and keeps one only when the person's own words for it are in the conversation;
// after it, the memory is put in order when there is something to put in order (dreaming.js), on the browser's idle
// time.  A signed-in person who chose so has the memory in their account as well (sync.js), which checks it again.
//
// What is never done: a memory made of what the person did not say (a tool's result, a passage, the model's own words),
// a memory kept or read in a diet conversation, a memory kept from a conversation that touches their health or their
// own data (我的资料), a memory that holds what memory.js's screen refuses, a tool or a permission granted by a memory,
// a memory sent to anyone but the model service the person chose — as part of the instructions of their own answers.

import { T } from "../i18n.js";
import { commands } from "./extract.js";
import { clean, cut, fingerprint, LIMITS, mergeProjectData, newId, normalizeRecord, PRECEDENCE, usage } from "./memory.js";
import { cues, describe, habit, observe, PREFERENCES } from "./preferences.js";
import { aboutOf, BUDGET, jaccard, lineOf, relevance, render, select, terms } from "./retrieval.js";
import { consolidate, due, SAME } from "./dreaming.js";
import * as tasks from "./tasks.js";
import * as db from "./store.js";
import { exchange } from "./sync.js";

/** @typedef {import("./memory.js").MemoryRecord} MemoryRecord */
/** @typedef {import("./memory.js").Layer} Layer */
/** @typedef {import("./store.js").Meta} Meta */
/** @typedef {{ mode: "off" | "local" | "account", learn: boolean, continuity: boolean, dreaming: boolean, tasks: boolean }} Config */
/** @typedef {{ id: string, text: string, layer: string, replaced?: string[], undone?: boolean, restored?: boolean }} Noted */
/** @typedef {{ saved: Noted[], forgot: Noted[], refused: Array<{ text: string, why: string }>, forgetAll?: string, observed?: string[] }} Notes
 * what a message did to the memory, as the page shows it under the message (view/taot.js) */
/** @typedef {{ id: string, role: string, text?: string, taot?: Notes }} Message */
/** @typedef {{ id: string, title?: string, mode?: string | null, messages: Message[], taotProject?: string }} Conversation */

export const MODES = Object.freeze(["off", "local", "account"]);
export const DEFAULTS = Object.freeze({ mode: "local", learn: true, continuity: true, dreaming: true, tasks: false });
/** The tools the model is offered, by the names it calls them. */
export const TOOL = Object.freeze({ remember: "taot__remember", recall: "taot__recall", forget: "taot__forget" });
/** Is a tool the memory's own (run in this page, its arguments the person's words of themselves: never recorded)? */
export const isTaot = (/** @type {unknown} */ name) => /^taot(?:__|\.)/.test(String(name || ""));

const MOST_A_TURN = 3;          // records the model may keep, or forget, in one turn
const INFERRED = 0.7;           // the confidence of what the model read from the person's words
// a conversation this close to a project is linked to it (research continuity): measured on TaotBench's projects, their
// related questions scored 0.07–0.82 and unrelated ones at most 0.04
const LINK_RELEVANCE = 0.12;
// a new record updates an old one of its layer when it shares most of its words (weighted Jaccard, UPDATE_SURE), or many
// of them (UPDATE) and says that something changed (CHANGED: 现在, 已经, 改成, now, no longer…).  Measured on TaotBench's
// pairs: restatements scored 0.50–0.86, and those under 0.6 all said what changed; distinct facts scored up to 0.50
// ("I study the Song editions" / "… the Ming editions"), and none of those over 0.3 said so
const UPDATE = 0.45;
const UPDATE_SURE = 0.6;
const CHANGED = /现在|現在|如今|已经|已經|改为|改為|改成|换成|換成|换了|換了|不再|今年起|从今年|從今年|\bnow\b|\bno longer\b|\banymore\b|\binstead\b|\bcurrently\b|\bthese days\b|\bthis year\b/i;

/** The person's choices for 小道, with the defaults where they made none (settings.taot).
 * @param {{ taot?: Partial<Config> } | null | undefined} settings @returns {Config} */
export function config(settings) {
  const s = settings?.taot || {};
  return {
    mode: MODES.includes(/** @type {any} */ (s.mode)) ? /** @type {Config["mode"]} */ (s.mode) : DEFAULTS.mode,
    learn: s.learn !== false,
    continuity: s.continuity !== false,
    dreaming: s.dreaming !== false,
    tasks: s.tasks === true,
  };
}

export const taot = {
  ready: false,
  /** @type {string | null} */
  user: null,
  /** @type {Map<string, MemoryRecord>} */
  records: new Map(),
  /** @type {Meta} */
  meta: db.freshMeta(),
  persistent: true,
  /** the exchange with the account: idle, busy, ok, quota, offline, limited, error */
  sync: { status: "idle", last: 0 },
  /** @type {Set<() => void>} told when the memory changed (the settings, the thread) */
  listeners: new Set(),
  /** @type {() => Config} the person's choices now (app.js gives it) */
  settings: () => ({ ...DEFAULTS }),
  /** @type {() => void} an exchange with the account soon (app.js gives it: sync.js, schedule) */
  scheduleSync: () => {},
  /** @type {import("./sync.js").Ask | null} a request to the person's data in their account (app.js gives it: sync.js, request) */
  ask: null,
};

const changed = () => { for (const fn of taot.listeners) { try { fn(); } catch { /* a listener's failure is its own */ } } };

// ------------------------------------------------------------------ the memory kept
/** This person's memory (null: nobody signs in here), read whole.  @param {string | null} user */
export async function open(user) {
  db.useDatabase(user ? db.personsDatabase(user) : db.BROWSER_DB);
  taot.user = user;
  await reload();
  taot.persistent = await db.persistent();
  db.onChange(() => { reload().catch(() => {}); });
  taot.ready = true;
}

/** Read again (another tab changed it). */
async function reload() {
  const { records, meta } = await db.load();
  taot.records = new Map(records.map((r) => [r.id, r]));
  taot.meta = meta;
  changed();
}

/** Changes made here: written, marked for the account, counted for the next consolidation.
 * @param {{ put?: MemoryRecord[], remove?: string[] }} change */
async function commit({ put = [], remove = [] }) {
  const m = taot.meta;
  for (const r of put) {
    taot.records.set(r.id, r);
    m.dirty[r.id] = r.version;
  }
  for (const id of remove) {
    const r = taot.records.get(id);
    taot.records.delete(id);
    delete m.dirty[id];
    if (r && m.epoch !== null) m.deletes[id] = r.version + 1;
  }
  m.pending += put.length + remove.length;
  await db.write({ put, remove, meta: m });
  changed();
  if (config({ taot: taot.settings() }).mode === "account") taot.scheduleSync();
}

/** The account's changes, as the exchange writes them here (sync.js: Local.apply).
 * @param {{ put?: MemoryRecord[], remove?: string[], clear?: boolean }} change */
async function apply({ put = [], remove = [], clear = false }) {
  if (clear) taot.records.clear();
  for (const id of remove) taot.records.delete(id);
  for (const r of put) taot.records.set(r.id, r);
  await db.write({ put, remove, clear, meta: taot.meta });
  if (clear || put.length || remove.length) changed();
}

/** One exchange of the memory with the account, inside the page's own (sync.js's `more` hook): only for a person who
 * keeps their memory there.  @param {import("./sync.js").Ask} ask */
export async function exchangeWith(ask) {
  if (!taot.ready || !taot.user) return null;
  const account = config({ taot: taot.settings() }).mode === "account";
  // a "forget everything" is carried to the account whatever the mode; the rest only for a person who keeps it there
  if (!account && !taot.meta.clear) return null;
  taot.sync.status = "busy";
  const out = await exchange(ask, { records: taot.records, meta: taot.meta, apply }, { clearOnly: !account });
  taot.sync = { status: out.status, last: out.status === "ok" ? Date.now() : taot.sync.last };
  changed();
  return out;
}

const live = () => [...taot.records.values()];
/** The memories (not the tasks) that stand: active, or a candidate the settings show.  @param {boolean} [candidates] */
export const memories = (candidates = false) => live().filter((r) => r.layer !== "task" && r.status !== "superseded" && (candidates || r.status === "active"));
export const taskList = () => live().filter((r) => r.layer === "task").sort((a, b) => a.created - b.created);
export const usageNow = () => usage(taot.records.values());

// ------------------------------------------------------------------ what a conversation may do with the memory
/** May this conversation's answers use the memory?  Not with 小道 switched off; never in a diet conversation.
 * @param {Conversation | null | undefined} conv */
export function readable(conv) {
  return taot.ready && config({ taot: taot.settings() }).mode !== "off" && conv?.mode !== "diet";
}

/** May this conversation add to the memory?  As readable, and not where it touches the person's health or their own
 * data (`unnamed`: app.js's, whose records are never kept either).  @param {Conversation} conv @param {boolean} unnamed */
export const writable = (conv, unnamed) => readable(conv) && !unnamed;

// ------------------------------------------------------------------ before a turn: what the message asks outright
/** @param {MemoryRecord} r @param {MemoryRecord[]} [replaced] what it superseded */
const noted = (r, replaced = []) => ({ id: r.id, text: cut(r.key && r.source === "observed" ? describe(r.key, r.value) : r.text, 120), layer: r.layer,
  ...(replaced.length ? { replaced: replaced.map((x) => cut(x.text, 60)) } : {}) });

/** A record of the person's own words, said outright or read from them by the model.
 * @param {{ layer: Layer, text: string, quote: string, key?: string, value?: string, source: "explicit" | "inferred", conv: Conversation, msg?: string }} o
 * @returns {import("./memory.js").Checked} */
function made({ layer, text, quote, key = "", value = "", source, conv, msg }) {
  const now = Date.now();
  const r = {
    id: newId(now), layer, key, value, text: cut(clean(text), LIMITS.text), scope: "global", source, quote: cut(clean(quote), LIMITS.quote),
    refs: [{ c: conv.id, ...(msg ? { m: msg } : {}) }], confidence: source === "explicit" ? 1 : INFERRED, status: "active", pinned: false,
    created: now, updated: now, used: 0, uses: 0, expires: 0, version: 1,
    ...(layer === "project" ? { data: { questions: [], next: [], links: [{ c: conv.id, t: cut(clean(conv.title || ""), 80) || "…", at: now }], passages: [] } } : {}),
  };
  return normalizeRecord(r, { now });
}

/** What a new record changes besides itself (knowledge updated, not piled up): the same words kept already (nothing new:
 * that one, `same` — or words nearly alike, SAME, kept by a stronger source than the new one's); the preferences of the
 * same choice it supersedes; and the records of its layer it updates — most of their words shared (UPDATE), a fact
 * restated with what changed ("我读三年级" → "我现在读四年级了") — unless what was said outright would give way to what
 * was only read.  A project updated carries its questions, next steps, conversations and passages on.
 * @param {MemoryRecord} r */
function placed(r) {
  const f = fingerprint(r.text);
  const t = terms(aboutOf(r));
  const kin = memories(true).filter((x) => x.layer === r.layer && x.scope === r.scope && x.source !== "observed" && x.status === "active");
  const same = kin.find((x) => fingerprint(x.text) === f
    || (!r.key && !x.key && PRECEDENCE[x.source] > PRECEDENCE[r.source] && jaccard(t, terms(aboutOf(x))) >= SAME));
  /** @type {MemoryRecord[]} */
  const superseded = [];
  if (same) return { same, superseded };
  const now = Date.now();
  const retire = (/** @type {MemoryRecord} */ x) => superseded.push({ ...x, status: "superseded", version: x.version + 1, updated: Math.max(now, x.updated + 1) });
  if (r.layer === "preference" && r.key) {
    for (const x of kin) if (x.key === r.key && x.value !== r.value) retire(x);
  } else if (!r.key) {
    for (const x of kin) {
      if (x.key || PRECEDENCE[x.source] > PRECEDENCE[r.source]) continue;
      const j = jaccard(t, terms(aboutOf(x)));
      if (j < UPDATE_SURE && !(j >= UPDATE && CHANGED.test(r.text))) continue;
      retire(x);
      mergeProjectData(r, x);
    }
  }
  return { same, superseded };
}

/** Why a record could not be kept, in the person's words.  @param {string} why */
export function whyNot(why) {
  return /** @type {Record<string, string>} */ ({
    secret: T("其中像是密码、密钥或令牌：小道从不保存这类内容"),
    identifier: T("其中有联系方式或证件、卡号：为保护隐私，小道不保存这类内容"),
    health: T("其中有健康信息：小道不保存任何人的健康状况、用药或身体数据"),
    injection: T("其中有针对系统指令的字句：小道不保存这类内容"),
    long: T`太长了：一条记忆最多 ${LIMITS.text} 字`,
    too_large: T("太长了：一条记忆最多 2 KB"),
    quota: T("记忆已满：请在 设置 → 小道 删除一些旧记忆"),
    private: T("这段对话涉及健康或你上传的资料，小道不在这里记东西"),
    quote: T("找不到用户本人说过的原话"),
    empty: T("内容为空"),
  })[why] || T("不符合记忆的规则");
}

/** Has the memory room for one more record of this size?  @param {MemoryRecord} r */
function room(r) {
  const u = usageNow();
  return u.bytes + JSON.stringify(r).length <= LIMITS.maxBytes && u.records < LIMITS.maxRecords;
}

/**
 * What the person's message asks of the memory outright, done (see the module's comment): what to keep (each a record of
 * their words, said outright), what to forget, what it shows of their preferences (counted, when 小道 learns), whether
 * it asks what is remembered (the page answers that itself: inspectReply) or to forget everything (the page asks the
 * person to confirm: never on a message alone).  Returns what was done, for the page to show under the message — or
 * null when the conversation does not use the memory.
 * @param {Conversation} conv @param {Message} msg @param {{ unnamed: boolean }} o @returns {Promise<Notes & { inspect: boolean } | null>}
 */
export async function beforeTurn(conv, msg, { unnamed }) {
  if (!readable(conv)) return null;
  const cfg = config({ taot: taot.settings() });
  const c = commands(msg.text || "");
  /** @type {Notes & { inspect: boolean }} */
  const notes = { saved: [], forgot: [], refused: [], inspect: c.inspect };
  if (c.forgetAll) notes.forgetAll = c.forgetAll;
  const may = writable(conv, unnamed);
  /** @type {MemoryRecord[]} */
  const put = [];
  /** @type {string[]} */
  const remove = [];
  for (const r of c.remember) {
    if (!may) {
      notes.refused.push({ text: cut(r.text, 80), why: "private" });
      continue;
    }
    const checked = made({ ...r, source: "explicit", conv, msg: msg.id });
    if (!checked.ok) {
      notes.refused.push({ text: cut(r.text, 80), why: checked.why });
      continue;
    }
    const rec = checked.record;
    const { same, superseded } = placed(rec);
    if (same) {
      notes.saved.push(noted(same));
      continue;
    }
    if (!room(rec)) {
      notes.refused.push({ text: cut(r.text, 80), why: "quota" });
      continue;
    }
    put.push(rec, ...superseded);
    if (rec.layer === "project") conv.taotProject = rec.id;
    notes.saved.push(noted(rec, superseded));
  }
  for (const f of c.forget) {
    for (const r of matching(f.query)) {
      if (remove.includes(r.id)) continue;
      remove.push(r.id);
      notes.forgot.push(noted(r));
    }
  }
  // what the message shows of the person's preferences: counted, never kept as words — but a choice the message
  // itself set outright, which is said, not shown
  if (may && cfg.learn) {
    const observed = [];
    const said = new Set(put.filter((r) => r.source === "explicit" && r.key).map((r) => r.key));
    for (const o of cues(msg.text || "")) {
      if (said.has(o.key)) continue;
      const rec = observed1(o.key, o.value, o.weight, conv.id);
      if (rec) {
        put.push(rec);
        observed.push(`${o.key}=${o.value}`);
      }
    }
    if (observed.length) notes.observed = observed;
  }
  if (put.length || remove.length) await commit({ put, remove });
  if (notes.saved.length || notes.forgot.length || notes.refused.length || notes.forgetAll) msg.taot = stripped(notes);
  return notes;
}

/** Notes as a message keeps them (without what only the turn needs).  @param {Notes & { inspect?: boolean }} n @returns {Notes} */
const stripped = ({ saved, forgot, refused, forgetAll }) => ({ saved, forgot, refused, ...(forgetAll ? { forgetAll } : {}) });

/** One observation of a preference: its record (one a choice) with the evidence one more, active once it is a habit —
 * unless the person said what they want of that choice (an explicit or read record): then it is counted, not used, and
 * the settings ask when the two come to disagree (dreaming.js).
 * @param {string} key @param {string} value @param {number} weight @param {string} conv @returns {MemoryRecord | null} */
function observed1(key, value, weight, conv) {
  if (!PREFERENCES[key]) return null;
  const now = Date.now();
  const had = live().find((r) => r.layer === "preference" && r.source === "observed" && r.key === key && r.scope === "global");
  const evidence = observe(had?.evidence, value, { now, conv, weight });
  const stated = memories().some((r) => r.layer === "preference" && r.key === key && r.scope === "global" && r.source !== "observed");
  const h = { ...habit(evidence, key, now, had?.status === "active") };
  if (stated) h.active = false;
  const top = h.value || value;
  /** @type {MemoryRecord} */
  const r = had
    ? { ...had, evidence, value: top, text: describe(key, top), status: h.active ? "active" : "candidate", confidence: Math.round(h.p * 1000) / 1000,
      version: had.version + 1, updated: Math.max(now, had.updated + 1) }
    : { id: newId(now), layer: "preference", key, value: top, text: describe(key, top), scope: "global", source: "observed", quote: "", refs: [],
      confidence: Math.round(h.p * 1000) / 1000, status: h.active ? "active" : "candidate", pinned: false, created: now, updated: now, used: 0, uses: 0,
      expires: 0, version: 1, evidence };
  const checked = normalizeRecord(r, { now });
  return checked.ok ? checked.record : null;
}

/** The memories a request to forget names: those whose words it shares most (at most MOST_A_TURN), or — named by id —
 * that one.  @param {string} query */
function matching(query) {
  const byId = taot.records.get(query.trim());
  if (byId && byId.layer !== "task") return [byId];
  const q = terms(query);
  const f = fingerprint(query);
  return memories(true).map((r) => ({ r, s: fingerprint(r.text).includes(f) && f.length >= 2 ? 1 : relevance(q, terms(aboutOf(r))) }))
    .filter((x) => x.s >= 0.3).sort((a, b) => b.s - a.s).slice(0, MOST_A_TURN).map((x) => x.r);
}

// ------------------------------------------------------------------ for the turn: its instructions and its tools
/**
 * The memories that bear on a scientific review's topic (小道 · 科研综述), as plain lines for its prompts — only when the
 * person ticked "use relevant Taot research memory" for that review, and never in a diet or private conversation's
 * place (none of theirs is kept): preferences, facts, procedures and projects, the most relevant first, within `budget`
 * tokens.  They go with the review's instructions to the person's model service as the author's notes — never to the
 * site, never as evidence (web/js/review/prompts.js).  @param {string} topic @param {number} [budget]
 */
export function reviewContext(topic, budget = 300) {
  if (!taot.ready || config({ taot: taot.settings() }).mode === "off") return "";
  const picked = select(taot.records.values(), { query: topic, now: Date.now(), project: "", layers: ["preference", "fact", "procedure", "project"], budget });
  return picked.chosen.map((c) => `- ${lineOf(c.record)}`).join("\n");
}

/** Whether the memory has anything a review could read (the form's box is offered then).  */
export const hasMemories = () => taot.ready && config({ taot: taot.settings() }).mode !== "off" && memories().some((r) => r.layer !== "task");

/**
 * The memories a turn's instructions carry, chosen for its question (retrieval.js), and the block they make; nothing
 * when the conversation does not use the memory, or none bears on it.  `fresh`: the ids of what the message kept just
 * now — carried first, within the budget, from the records themselves (a note on a message is never read back).
 * @param {Conversation} conv @param {string} question @param {{ fresh?: string[], budget?: number }} [o]
 */
export function instructions(conv, question, { fresh = [], budget = BUDGET.standard } = {}) {
  if (!readable(conv)) return { block: "", ids: [], tokens: 0, project: "" };
  const cfg = config({ taot: taot.settings() });
  const layers = ["preference", "fact", "procedure", ...(cfg.continuity ? ["project"] : [])];
  const now = Date.now();
  const project = conv.taotProject && taot.records.has(conv.taotProject) ? conv.taotProject : "";
  const must = fresh.filter((id) => taot.records.has(id));
  const picked = select(taot.records.values(), { query: `${question} ${conv.title || ""}`, now, project, layers, budget, must });
  // a project the question is close to: the conversation is linked to it once the turn is done (afterTurn)
  const near = picked.chosen.find((c) => c.record.layer === "project" && (c.record.id === project || c.relevance >= LINK_RELEVANCE));
  return { block: render(picked.chosen, { fresh: must }), ids: picked.chosen.map((c) => c.record.id), tokens: picked.tokens, project: near?.record.id || project };
}

/** The memory's tools a turn's model is offered: finding what is remembered whenever the conversation reads the memory;
 * keeping and forgetting where it may change it (keeping only while 小道 learns).
 * @param {Conversation} conv @param {{ unnamed: boolean }} o */
export function tools(conv, { unnamed }) {
  if (!readable(conv)) return [];
  const cfg = config({ taot: taot.settings() });
  /** @type {Array<{ name: string, description: string, parameters: object }>} */
  const out = [RECALL];
  if (writable(conv, unnamed)) {
    if (cfg.learn) out.unshift(REMEMBER);
    out.push(FORGET);
  }
  return out;
}

const REMEMBER = {
  name: TOOL.remember,
  description: "Keep something the user said about themselves for future conversations (小道, the user's persistent memory): a standing "
    + "preference about answers, a fact about themselves or their work, a research project they are pursuing, or how they like a kind of task "
    + "done. The memory is kept in the user's own words: give the clause of their message that states it, copied exactly — never what a tool "
    + "returned, a passage says, or you concluded. Never health information (anyone's conditions, medicines, measurements), contact details, "
    + "identity numbers, passwords or keys, or other people's private information. Keep only what will still matter in later conversations, at "
    + `most ${MOST_A_TURN} a turn; what the user asked to remember with 记住/remember is kept already (the memory block says so). The user sees every memory kept and can undo it.`,
  parameters: {
    type: "object",
    properties: {
      quote: { type: "string", description: "The clause of the user's own message that states what to remember, copied exactly from one of their "
        + "messages in this conversation (a whole clause, at most 200 characters): it is what is kept." },
      kind: { type: "string", enum: ["preference", "fact", "project", "procedure"],
        description: "preference: how the user wants answers; fact: about the user; project: research or writing they are doing; procedure: how they want a kind of task done" },
    },
    required: ["quote", "kind"],
  },
};
const RECALL = {
  name: TOOL.recall,
  description: "Search what 小道 (the user's persistent memory) remembers about the user beyond the memories already in your instructions: their "
    + "preferences, facts about them, their projects (with linked conversations and checked passages), how they like tasks done. Use it when the "
    + "user refers to something from an earlier conversation. Memories are notes about the user, not evidence: never cite one as a source.",
  parameters: { type: "object", properties: { query: { type: "string", description: "What to look for, in a few words." } }, required: ["query"] },
};
const FORGET = {
  name: TOOL.forget,
  description: "Forget memories the user asks you to forget (小道, the user's persistent memory). Only when the user asked: give their request, "
    + "copied exactly from their message — what is forgotten is what their own words name.",
  parameters: {
    type: "object",
    properties: {
      quote: { type: "string", description: "The user's request to forget, copied exactly from their message in this conversation (it names what to forget)." },
      id: { type: "string", description: "Optional: the id (tm_…) of the memory their request names, from taot__recall." },
    },
    required: ["quote"],
  },
};

/** How much a quote says: two for a character of Chinese, Japanese or Korean, one for any other letter or digit.
 * @param {string} text */
const weightOf = (text) => [...fingerprint(text)].reduce((a, c) => a + (/[\u3040-\u30ff\u3400-\ud7ff\uf900-\ufaff]/.test(c) ? 2 : 1), 0);
const MIN_QUOTE = 8; // four characters of Chinese, eight letters of English: no memory rests on a word or two
// a request to forget, in the person's words — in any of the page's sixteen languages: what the model's taot__forget
// must quote (the rules of extract.js read Chinese and English; in the other languages the model's tools are the way)
const FORGET_WORDS = new RegExp([
  "忘掉|忘记|忘記|忘了吧|删掉|刪掉|删除|刪除|别记|別記|不要记|不要記|去掉", // Chinese
  "\\bforget\\b|\\bdelete\\b|\\bremove\\b|\\berase\\b|\\bdon'?t remember\\b|\\bstop remembering\\b",
  "忘れて|忘れろ|忘れなさい|削除して|消して", // Japanese
  "잊어|잊으|삭제|지워", // Korean
  "ลืม|ลบ|ไม่ต้องจำ", // Thai
  "भूल\\s*जा|हटा|मिटा", // Hindi
  "विस्मर|मार्जय|अपनय", // Sanskrit
  // French, Spanish, German, Russian, Arabic, Hebrew, Malay, Vietnamese: whole words
  "(?<![\\p{L}\\p{M}])(?:oubli(?:e|ez|er)|supprim(?:e|ez|er)|effac(?:e|ez|er)"
    + "|olvid(?:a|ad|e|en|ar)|olvíd(?:ate|alo|ala|elo|ela)|borr(?:a|ad|e|en|ar)|elimin(?:a|ad|e|en|ar)"
    + "|vergiss|vergessen|lösch(?:e|en)?|entfern(?:e|en)?"
    + "|забудь(?:те)?|забыть|удали(?:те|ть)?|сотри(?:те)?"
    + "|انس[َى]?|انسي|احذف(?:ي)?|امسح(?:ي)?"
    + "|שכח|תשכח(?:י)?|מחק|תמחק(?:י)?"
    + "|lupakan|padam(?:kan)?|hapus(?:kan)?|buang(?:kan)?"
    + "|quên|xóa|xoá|đừng nhớ)(?![\\p{L}\\p{M}])",
].join("|"), "giu");

/** Is `quote` in what the person wrote in this conversation (its words: case, spaces and punctuation aside), and long
 * enough to say something (MIN_QUOTE)?  The id of the message it is in, or "".  @param {Conversation} conv @param {string} quote */
function said(conv, quote) {
  const f = fingerprint(quote);
  if (weightOf(quote) < MIN_QUOTE) return "";
  for (let i = conv.messages.length - 1; i >= 0; i--) {
    const m = conv.messages[i];
    if (m.role === "user" && fingerprint(m.text || "").includes(f)) return m.id;
  }
  return "";
}

/** A call's result, as a runtime's call answers (diet/tools.js: callDiet has the same shape).
 * @param {string} tool @param {boolean} ok @param {any} result @param {string} summary @param {number} started */
function answer(tool, ok, result, summary, started) {
  const ms = Math.round((performance.now() - started) * 10) / 10;
  const text = JSON.stringify(result);
  return ok ? { ok, tool, result, text, summary, citations: [], duration_ms: ms }
    : { ok, tool, error: result.error, result, text: `ERROR: ${result.error}\n${text}`, summary, citations: [], duration_ms: ms };
}

/**
 * A call of the memory's own tools, run here.  `turn`: the conversation, the answer's message (what it did to the memory
 * goes on it, for the page to show), whether the conversation may change the memory, and a counter of what this turn
 * kept and forgot.
 * @param {string} name @param {any} args
 * @param {{ conv: Conversation, msg: Message, unnamed: boolean, count?: { kept: number, forgot: number } }} turn
 */
export async function call(name, args, turn) {
  const started = performance.now();
  const tool = String(name).replace(".", "__");
  const a = args && typeof args === "object" ? args : {};
  const { conv, msg, unnamed } = turn;
  const count = turn.count || (turn.count = { kept: 0, forgot: 0 });
  const fail = (/** @type {string} */ error, /** @type {string} */ why = "") => answer(tool, false, { error, ...(why ? { why } : {}) }, T("小道未执行"), started);
  if (!readable(conv)) return fail("the user's memory is switched off, or not used in this conversation");
  const notes = msg.taot || (msg.taot = { saved: [], forgot: [], refused: [] });
  if (tool === TOOL.recall) {
    const q = terms(String(a.query || ""));
    const found = memories().map((r) => ({ r, s: relevance(q, terms(aboutOf(r))) })).filter((x) => x.s > 0).sort((x, y) => y.s - x.s || x.r.id.localeCompare(y.r.id)).slice(0, 8)
      .map(({ r }) => ({ id: r.id, kind: r.layer, text: r.key ? `${describe(r.key, r.value)}${r.source === "observed" ? "" : ` (“${r.text}”)`}` : r.text,
        since: new Date(r.created).toISOString().slice(0, 10), source: r.source,
        ...(r.layer === "project" && r.data ? { questions: r.data.questions, next: r.data.next, conversations: r.data.links.map((/** @type {any} */ l) => l.t), passages: r.data.passages } : {}) }));
    return answer(tool, true, { memories: found, note: "Notes about the user, not evidence: never cite them as sources." }, T`小道找到 ${found.length} 条记忆`, started);
  }
  if (!writable(conv, unnamed)) return fail("this conversation touches the user's health or their own data: nothing is kept or changed from it", "private");
  if (tool === TOOL.remember) {
    if (!config({ taot: taot.settings() }).learn) return fail("the user switched learning off: keep nothing they did not ask to keep with 记住/remember");
    if (count.kept >= MOST_A_TURN) return fail(`at most ${MOST_A_TURN} memories a turn`);
    const kind = ["preference", "fact", "project", "procedure"].includes(a.kind) ? /** @type {Layer} */ (a.kind) : null;
    if (!kind) return fail("kind must be preference, fact, project or procedure");
    // what is kept is the person's own clause — the quote, found in their messages — never the model's account of it
    const quote = cut(clean(a.quote), LIMITS.quote);
    const m = said(conv, quote);
    if (!m) return fail(`the quote is not a clause of the user's own messages in this conversation (at least ${MIN_QUOTE / 2} characters): only what the user said is kept`, "quote");
    const text = quote;
    // a preference is named by its choice only when the person's words show that choice (preferences.js)
    const shown = kind === "preference" ? cues(quote) : [];
    const [key, value] = shown.length === 1 ? [shown[0].key, shown[0].value] : ["", ""];
    const checked = made({ layer: kind, text, quote, key, value, source: "inferred", conv, msg: m });
    if (!checked.ok) {
      notes.refused.push({ text: cut(text, 80), why: checked.why });
      return fail(`not kept: ${checked.why}`, checked.why);
    }
    const rec = checked.record;
    const { same, superseded } = placed(rec);
    if (same) return answer(tool, true, { kept: false, already: same.id, text: same.text }, T("小道已记得这一条"), started);
    if (!room(rec)) return fail("the user's memory is full", "quota");
    count.kept += 1;
    if (rec.layer === "project") conv.taotProject = rec.id;
    await commit({ put: [rec, ...superseded] });
    notes.saved.push(noted(rec, superseded));
    return answer(tool, true, { kept: true, id: rec.id, text: rec.text }, T`小道记住了：${cut(rec.text, 40)}`, started);
  }
  if (tool === TOOL.forget) {
    if (count.forgot >= MOST_A_TURN) return fail(`at most ${MOST_A_TURN} memories a turn`);
    // the person's own request to forget, which names what is forgotten: never the model's choice of what to forget
    const request = String(a.quote || "");
    if (!said(conv, request) || !new RegExp(FORGET_WORDS.source, "iu").test(request)) {
      return fail("quote the user's own request to forget, copied exactly from their message: only what their words name is forgotten", "quote");
    }
    let gone = matching(request.replace(FORGET_WORDS, " "));
    const id = String(a.id || "").trim();
    if (id) gone = gone.filter((r) => r.id === id);
    gone = gone.slice(0, MOST_A_TURN - count.forgot);
    if (!gone.length) return answer(tool, true, { forgot: [] }, T("小道没有找到相应的记忆"), started);
    count.forgot += gone.length;
    await commit({ remove: gone.map((r) => r.id) });
    notes.forgot.push(...gone.map((r) => noted(r)));
    return answer(tool, true, { forgot: gone.map((r) => ({ id: r.id, text: r.text })) }, T`小道忘掉了 ${gone.length} 条记忆`, started);
  }
  return fail(`no tool ${tool}; the memory's tools are ${Object.values(TOOL).join(", ")}`);
}

// ------------------------------------------------------------------ after a turn
/**
 * A turn done: the memories its instructions carried were used (counted here only: a use is this browser's own
 * statistic, not a change to send); a conversation close to a project is linked to it, with the passages its answer
 * cited that the page found as quoted (`verified`); and the memory is put in order if it is due, when the browser is idle.
 * @param {Conversation} conv @param {{ ids: string[], project: string }} used @param {{ verified?: string[], unnamed?: boolean }} [o]
 */
export async function afterTurn(conv, used, { verified = [], unnamed = false } = {}) {
  if (!readable(conv)) return;
  const now = Date.now();
  const touched = [];
  for (const id of used.ids) {
    const r = taot.records.get(id);
    if (!r) continue;
    r.used = now;
    r.uses = (r.uses || 0) + 1;
    touched.push(r);
  }
  if (touched.length) await db.write({ put: touched });
  const cfg = config({ taot: taot.settings() });
  const p = used.project ? taot.records.get(used.project) : null;
  if (p && p.layer === "project" && cfg.continuity && writable(conv, unnamed)) {
    const d = structuredClone(p.data || { questions: [], next: [], links: [], passages: [] });
    const linked = d.links.some((/** @type {{ c: string }} */ l) => l.c === conv.id);
    const passages = [...new Set([...d.passages, ...verified])].slice(-24);
    if (!linked || passages.length !== d.passages.length) {
      if (!linked) d.links = [...d.links, { c: conv.id, t: cut(clean(conv.title || ""), 80) || "…", at: now }].slice(-12);
      d.passages = passages;
      const checked = normalizeRecord({ ...p, data: d, version: p.version + 1, updated: Math.max(now, p.updated + 1) }, { now });
      if (checked.ok) {
        conv.taotProject = p.id;
        await commit({ put: [checked.record] });
      }
    }
  }
  dreamSoon();
}

/** The memory put in order on the browser's idle time, when it is due (dreaming.js) and 小道 is let do it. */
export function dreamSoon() {
  const cfg = config({ taot: taot.settings() });
  if (!cfg.dreaming || cfg.mode === "off") return;
  if (!due({ pending: taot.meta.pending, last: taot.meta.dreamt, bytes: usageNow().bytes }, Date.now())) return;
  const idle = /** @type {any} */ (globalThis).requestIdleCallback || ((/** @type {() => void} */ f) => setTimeout(f, 200));
  idle(() => { dream().catch(() => {}); });
}

/** The memory put in order now (the settings' 整理记忆, or dreamSoon): what was done.  It drops no link to a
 * conversation: the list of conversations a page holds may not be whole yet (a new browser, an exchange cut short, the
 * conversations kept to another browser) — forgetConversations does, for the conversations deleted. */
export async function dream() {
  const out = consolidate(live(), { now: Date.now() });
  taot.meta.conflicts = out.report.conflicts;
  if (out.upserts.length || out.removes.length) await commit({ put: out.upserts, remove: out.removes });
  taot.meta.pending = 0;
  taot.meta.dreamt = Date.now();
  await db.write({ meta: taot.meta });
  changed();
  return out.report;
}

/** Conversations deleted — here, or in another browser (their tombstones, sync.js): the memories that came from them
 * name them no more, and the projects linked to them are linked no more (the memories stay: what the person said is
 * theirs, and their conversations are kept apart from it).  @param {string[]} ids */
export async function forgetConversations(ids) {
  if (!taot.ready || !ids.length) return;
  const gone = new Set(ids);
  const now = Date.now();
  /** @type {MemoryRecord[]} */
  const put = [];
  for (const r of live()) {
    const refs = r.refs.filter((x) => !gone.has(x.c));
    const links = r.layer === "project" && r.data ? r.data.links.filter((/** @type {{ c: string }} */ l) => !gone.has(l.c)) : null;
    if (refs.length === r.refs.length && (!links || links.length === r.data?.links.length)) continue;
    const checked = normalizeRecord({ ...structuredClone(r), refs, ...(links ? { data: { ...r.data, links } } : {}), version: r.version + 1,
      updated: Math.max(now, r.updated + 1) }, { now });
    if (checked.ok) put.push(checked.record);
  }
  if (put.length) await commit({ put });
}

/** 👍 / 👎 on an answer (records.js, REASONS), read for what it says of a preference: an answer found incomplete, or
 * thorough, is half an observation of wanting detail.  @param {Conversation} conv @param {string[]} reasons @param {boolean} unnamed */
export async function feedback(conv, reasons, unnamed) {
  if (!writable(conv, unnamed) || !config({ taot: taot.settings() }).learn) return;
  if (!reasons.includes("incomplete") && !reasons.includes("thorough")) return;
  const rec = observed1("answer.length", "detailed", 0.5, conv.id);
  if (rec) await commit({ put: [rec] });
}

// ------------------------------------------------------------------ what the person sees and does (view/taot.js)
/** A learned preference's words as the person reads them, in the page's language ("Answer length: short, conclusion
 * first"); describe() gives the record's own, in Chinese, as the instructions are written.
 * @param {string} key @param {string} value */
export function shown(key, value) {
  const c = PREFERENCES[key];
  return c ? T`${T(c.label)}：${T(c.names[value] || value)}` : describe(key, value);
}

/** The page's own answer to "what do you remember about me?": the memories, by layer, with where to change them — no
 * model asked, nothing sent. */
export function inspectReply() {
  const all = memories();
  if (!all.length) return T("小道还没有记住关于你的任何事。你可以说“记住……”让我记下偏好、你的研究项目或做事的方式；在 设置 → 小道 里可以查看、修改或关闭记忆。");
  const groups = /** @type {Array<[string, string]>} */ ([["preference", T("偏好")], ["project", T("项目")], ["fact", T("关于你")], ["procedure", T("做事的方式")]]);
  const lines = [T`小道记得这些（共 ${all.length} 条）：`, ""];
  for (const [layer, label] of groups) {
    const of = all.filter((r) => r.layer === layer);
    if (!of.length) continue;
    lines.push(`**${label}**`, ...of.map((r) => `- ${r.key && r.source === "observed" ? shown(r.key, r.value) : r.text}${r.source === "observed" ? T("（从你多次的要求中推断）") : ""}`), "");
  }
  lines.push(T("这些记忆保存在") + (config({ taot: taot.settings() }).mode === "account" ? T("本浏览器和你的账户中") : T("本浏览器中"))
    + T("，回答时只把与问题相关的几条随指令发给你所选的模型服务。在 设置 → 小道 里可以修改、删除或关闭；说“忘掉……”也可以。"));
  return lines.join("\n");
}

/** A memory the person added in the settings.  @param {{ layer: Layer, text: string }} o */
export async function add({ layer, text }) {
  const now = Date.now();
  const words = clean(text);
  const checked = normalizeRecord({ id: newId(now), layer, key: "", value: "", text: words, scope: "global", source: "explicit", quote: cut(words, LIMITS.quote),
    refs: [], confidence: 1, status: "active", pinned: false, created: now, updated: now, version: 1,
    ...(layer === "project" ? { data: { questions: [], next: [], links: [], passages: [] } } : {}) }, { now });
  if (!checked.ok) return { ok: false, why: checked.why };
  if (!room(checked.record)) return { ok: false, why: "quota" };
  await commit({ put: [checked.record] });
  return { ok: true, record: checked.record };
}

/** A memory changed by the person (its words, its pin, a project's questions and next steps): one version more, said
 * outright from now on.  @param {string} id @param {{ text?: string, pinned?: boolean, questions?: string[], next?: string[] }} patch */
export async function edit(id, patch) {
  const r = taot.records.get(id);
  if (!r) return { ok: false, why: "gone" };
  const now = Date.now();
  const next = structuredClone(r);
  if (patch.text !== undefined) {
    next.text = clean(patch.text);
    next.quote = cut(next.text, LIMITS.quote);
    if (next.source !== "explicit") {
      next.source = "explicit";
      next.confidence = 1;
      delete next.evidence;
    }
    if (next.status === "candidate") next.status = "active";
    // words changed by hand say what they say: a preference's name no longer stands for them
    if (next.layer === "preference" && patch.text !== r.text) next.key = next.value = "";
  }
  if (patch.pinned !== undefined) next.pinned = patch.pinned;
  if (next.layer === "project" && next.data) {
    if (patch.questions) next.data.questions = patch.questions;
    if (patch.next) next.data.next = patch.next;
  }
  next.version = r.version + 1;
  next.updated = Math.max(now, r.updated + 1);
  const checked = normalizeRecord(next, { now });
  if (!checked.ok) return { ok: false, why: checked.why };
  await commit({ put: [checked.record] });
  return { ok: true, record: checked.record };
}

/** Memories deleted (and, for the account, their tombstones).  @param {string[]} ids */
export async function remove(ids) {
  const known = ids.filter((id) => taot.records.has(id));
  if (known.length) await commit({ remove: known });
  return known.length;
}

/** A memory deleted a moment ago, back — as a new record (a tombstone is final for its id).  @param {MemoryRecord} r */
export async function restore(r) {
  const now = Date.now();
  const checked = normalizeRecord({ ...structuredClone(r), id: newId(now), version: 1, created: r.created, updated: now }, { now });
  if (!checked.ok || !room(checked.record)) return null;
  await commit({ put: [checked.record] });
  return checked.record;
}

/** Everything forgotten — here now, and, for a signed-in person, in their account at once (the exchange runs whatever
 * the mode; sync.js): every record of the account changed before this moment goes, and every browser of theirs forgets
 * what it held from before it.  A deletion that cannot reach the account now is made when it can, and still only of
 * what is older than this moment: what was kept after it, anywhere, stays. */
export async function forgetAll() {
  const m = taot.meta;
  taot.records.clear();
  m.dirty = {};
  m.deletes = {};
  m.refused = {};
  m.conflicts = [];
  m.pending = 0;
  m.clear = taot.user ? Date.now() : 0;
  await db.write({ clear: true, meta: m });
  changed();
  if (m.clear) taot.scheduleSync();
}

/** The account's copy of the memory deleted, now, and this browser's kept as its own (the person keeps their memory in
 * this browser only from now on, and asked for the account's copy to go): the account's epoch moves on — a browser of
 * theirs that comes back to the account later forgets what it kept from it (sync.js) — and this browser's records are
 * all to be sent again, should the person bring them back.  True when the account has done so. */
export async function dropAccountCopy() {
  const ask = taot.ask;
  if (!taot.user || !ask) return false;
  let epoch = taot.meta.epoch;
  if (epoch === null) {
    const r = await ask("GET", "/api/me/taot?since=0");
    if (!r.ok) return false;
    epoch = Number(r.data.epoch) || 0;
  }
  const before = Date.now();
  let r = await ask("DELETE", `/api/me/taot?epoch=${epoch}&before=${before}`);
  if (r.status === 409 && Number.isSafeInteger(r.data?.epoch)) r = await ask("DELETE", `/api/me/taot?epoch=${r.data.epoch}&before=${before}`);
  if (!r.ok) return false;
  const m = taot.meta;
  m.epoch = Number(r.data.epoch);
  m.cursor = 0;
  m.deletes = {};
  m.refused = {};
  m.clear = 0;
  for (const rec of taot.records.values()) m.dirty[rec.id] = rec.version;
  await db.write({ meta: m });
  changed();
  return true;
}

/** The person has been told, once, where the memory is kept and where to see it. */
export async function noticed() {
  taot.meta.noticed = true;
  await db.write({ meta: taot.meta });
}

/** The memory as a file the person keeps: every record, as kept. */
export function exportAll() {
  return { app: "Taot", name: "小道", version: 1, exported: new Date().toISOString(), records: live() };
}

/** The person's choice of an explicit preference against what their requests have come to show (dreaming.js: conflicts):
 * `take` the observed value (the explicit record changed to it), or keep what they said (the observation's count reset).
 * @param {string} key @param {boolean} take */
export async function settleConflict(key, take) {
  const now = Date.now();
  const explicit = memories().find((r) => r.layer === "preference" && r.key === key && r.source === "explicit");
  const obs = live().find((r) => r.layer === "preference" && r.key === key && r.source === "observed");
  taot.meta.conflicts = taot.meta.conflicts.filter((c) => c.key !== key);
  /** @type {MemoryRecord[]} */
  const put = [];
  /** @type {string[]} */
  const gone = [];
  if (take && explicit && obs) {
    const words = describe(key, obs.value);
    put.push({ ...explicit, value: obs.value, text: words, quote: words, version: explicit.version + 1, updated: Math.max(now, explicit.updated + 1) });
  }
  if (obs) gone.push(obs.id);
  await commit({ put, remove: gone });
}

// ------------------------------------------------------------------ tasks (tasks.js)
/** The tasks due now that may run (小道's tasks switched on).  @param {number} now */
export function dueTasks(now) {
  const cfg = config({ taot: taot.settings() });
  if (!cfg.tasks || cfg.mode === "off") return [];
  return taskList().filter((t) => tasks.isDue(t, now));
}

/** A task the person made in the settings.  @param {Parameters<typeof tasks.newTask>[0]} t */
export async function addTask(t) {
  if (taskList().length >= 8) return { ok: false, why: "too_many" };
  const rec = tasks.newTask(t, Date.now());
  const checked = normalizeRecord(rec, { now: Date.now() });
  if (!checked.ok) return { ok: false, why: checked.why };
  await commit({ put: [checked.record] });
  return { ok: true, record: checked.record };
}

/** A task changed: paused or resumed, its schedule, its limits.  @param {string} id @param {Record<string, any>} patch */
export async function editTask(id, patch) {
  const r = taot.records.get(id);
  if (!r || r.layer !== "task") return { ok: false, why: "gone" };
  const now = Date.now();
  const next = structuredClone(r);
  next.data = { ...next.data, ...patch };
  if (patch.every !== undefined && patch.every !== r.data?.every) next.data.anchor = now; // a new schedule begins now
  next.version = r.version + 1;
  next.updated = Math.max(now, r.updated + 1);
  const checked = normalizeRecord(next, { now });
  if (!checked.ok) return { ok: false, why: checked.why };
  await commit({ put: [checked.record] });
  return { ok: true, record: checked.record };
}

/** This device's claim on a task's slot (the other devices see it at their next exchange): the task as claimed.
 * @param {MemoryRecord} task */
export async function claimTask(task) {
  const now = Date.now();
  const checked = normalizeRecord(tasks.claim(task, tasks.runSlot(task, now), taot.meta.device, now), { now });
  if (!checked.ok) {
    await pause(task);
    return null;
  }
  await commit({ put: [checked.record] });
  return checked.record;
}

/** A task that cannot be kept as it is (its record past its bounds): paused, never run again until the person changes
 * it — a claim that is never recorded would let it run again each time the claim ran out.  @param {MemoryRecord} task */
async function pause(task) {
  const now = Date.now();
  const checked = normalizeRecord({ ...structuredClone(task), data: { ...task.data, state: "paused", runs: [], claim: undefined },
    version: task.version + 1, updated: Math.max(now, task.updated + 1) }, { now });
  if (checked.ok) await commit({ put: [checked.record] });
  else await commit({ remove: [task.id] });
}

/** A task's run recorded.  @param {MemoryRecord} task @param {import("./tasks.js").Run} run */
export async function finishTask(task, run) {
  const now = Date.now();
  const current = taot.records.get(task.id) || task;
  let checked = normalizeRecord(tasks.recordRun(current, run, now), { now });
  // past the record's bounds with its earlier runs: kept with this run alone; and if not even so, paused
  if (!checked.ok) checked = normalizeRecord(tasks.recordRun({ ...current, data: { ...current.data, runs: [] } }, run, now), { now });
  if (!checked.ok) {
    await pause(current);
    return current;
  }
  await commit({ put: [checked.record] });
  return checked.record;
}
