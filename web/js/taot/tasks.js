// @ts-check
// 小道 · the person's tasks: a question they set to be asked again — daily, weekly, monthly, or when they say — within
// limits the page enforces, not the model (docs/adr/0041-taot-personal-memory.md: bounded autonomy).  Pure.
//
// A task is a record (memory.js, layer "task"): its question (data.prompt), how often it comes due (data.every, in days;
// 0: only when the person runs it), the tool families it may use (data.families), its budget — rounds of tools
// (data.steps, at most 20) and tokens (data.tokens, at most 30 000) — whether it may run by itself when due (data.auto),
// whether it is active or paused, when its schedule began (data.anchor), its last runs and the run a device claimed.
//
// What bounds it is where it runs: in the page, as a turn of the agent loop like any other, while the person has the
// page open — nothing waits for it anywhere, and no server holds a model's key for it.  The page gives the model only
// the tools the task's families allow (allowTool: never the memory's own tools, Code Mode, the person's data, the diet
// tools, nor the meta-tools that reach every other tool), refuses any other call the model makes all the same, stops
// the turn at its rounds and its tokens (overBudget), and records the run.  A slot — one period of the schedule — runs
// once: not again when a run is recorded for it, nor while another device's claim on it is younger than CLAIM_MS; a
// slot missed while no page was open is not run late — only the current one is, once.

import { clean, cut, DAY, LIMITS, newId, TASK_BOUNDS } from "./memory.js";

/** @typedef {import("./memory.js").MemoryRecord} MemoryRecord */
/** @typedef {{ slot: number, at: number, status: "running" | "done" | "stopped" | "error" | "budget", conv?: string, rounds?: number, tokens?: number }} Run */

export const CLAIM_MS = 30 * 60_000;
/** The tool families a task may be given (src/taochronos/chat/catalog.py, FAMILIES), in the settings' order. */
export const FAMILIES = Object.freeze(["retrieval", "study", "knowledge", "analytics", "philology", "validation", "bridge", "literature", "engine"]);
// what no task is given, whatever its families say: the memory's own tools (a task writes no memory), Code Mode, the
// person's data and the diet tools (theirs to run, in a conversation of their own), and the two meta-tools that reach
// every tool by name
// never a task's: the memory's, the person's data, the diet tools, Code Mode, the meta-tools — and anything of a scientific
// review's (a review is admitted by the person's own click, once a UTC day: web/js/review, never by a task)
const NEVER = /^(?:taot__|taot_review|review__|mydata__|diet__|research__run_code$|taochronos_call$|taochronos_catalog$)/;

/** A new task, as the person set it (the settings, view/taot.js): its title, its question and its limits, within
 * TASK_BOUNDS.  @param {{ title?: string, prompt: string, every?: number, families?: string[], steps?: number, tokens?: number, auto?: boolean, quote?: string }} t
 * @param {number} now @returns {MemoryRecord} */
export function newTask({ title = "", prompt, every = 7, families = ["retrieval", "study"], steps = 8, tokens = 20000, auto = false }, now) {
  const words = clean(prompt);
  /** @param {unknown} x @param {readonly number[]} bounds */
  const clamp = (x, [lo, hi]) => Math.min(hi, Math.max(lo, Math.round(Number(x) || lo)));
  const name = cut(clean(title) || words, LIMITS.title);
  return {
    id: newId(now), layer: "task", key: "", value: "", text: name, scope: "global", source: "explicit",
    quote: name, refs: [], confidence: 1, status: "active", pinned: false, created: now, updated: now, used: 0, uses: 0, expires: 0,
    version: 1,
    data: { prompt: cut(words, LIMITS.prompt), every: [0, 1, 7, 30].includes(Number(every)) ? Number(every) : 7,
      families: [...new Set(families.filter((f) => FAMILIES.includes(f)))].sort(), steps: clamp(steps, TASK_BOUNDS.steps),
      tokens: clamp(tokens, TASK_BOUNDS.tokens), auto: auto === true, state: "active", anchor: now, runs: [] },
  };
}

/** A task's period, in milliseconds (0: run by the person only).  @param {MemoryRecord} task */
export const periodOf = (task) => (Number(task.data?.every) || 0) * DAY;

/** The slot of the schedule `now` falls in (−1 for a task run by the person only).  @param {MemoryRecord} task @param {number} now */
export function slotOf(task, now) {
  const p = periodOf(task);
  return p ? Math.floor((now - task.data?.anchor) / p) : -1;
}

/** The latest slot a run is recorded for (−1: none).  @param {MemoryRecord} task */
export const lastSlot = (task) => Math.max(-1, ...(task.data?.runs || []).map((/** @type {Run} */ r) => r.slot));

/** Is the task due now: active, on a schedule, its current slot not yet run, and not claimed by a device a moment ago?
 * @param {MemoryRecord} task @param {number} now */
export function isDue(task, now) {
  if (task.layer !== "task" || task.status !== "active" || task.data?.state !== "active" || !periodOf(task)) return false;
  const slot = slotOf(task, now);
  if (slot < 0 || lastSlot(task) >= slot) return false;
  const c = task.data.claim;
  return !(c && c.slot >= slot && now - c.at < CLAIM_MS);
}

/** When the task next comes due (0: when the person runs it; `now` when it is due).  @param {MemoryRecord} task @param {number} now */
export function nextDue(task, now) {
  const p = periodOf(task);
  if (!p || task.data?.state !== "active") return 0;
  if (isDue(task, now)) return now;
  return task.data.anchor + Math.max(lastSlot(task) + 1, slotOf(task, now) + 1, 0) * p;
}

/** The slot a run begun now is for: the current one (a run the person starts in a period stands for that period), or,
 * for a task run by the person only, the one after the last.  @param {MemoryRecord} task @param {number} now */
export const runSlot = (task, now) => (periodOf(task) ? Math.max(0, slotOf(task, now)) : lastSlot(task) + 1);

/** The task with a device's claim on a slot: one version more.  @param {MemoryRecord} task @param {number} slot
 * @param {string} by @param {number} now @returns {MemoryRecord} */
export function claim(task, slot, by, now) {
  const t = structuredClone(task);
  t.data = { ...t.data, claim: { slot, at: now, by } };
  t.version += 1;
  t.updated = Math.max(now, task.updated + 1);
  return t;
}

/** The task with a run recorded (the last TASK_BOUNDS.runs kept) and its claim let go: one version more.
 * @param {MemoryRecord} task @param {Run} run @param {number} now @returns {MemoryRecord} */
export function recordRun(task, run, now) {
  const t = structuredClone(task);
  const { claim: _claim, ...data } = t.data || {};
  const runs = [...(data.runs || []).filter((/** @type {Run} */ r) => r.slot !== run.slot), run].slice(-TASK_BOUNDS.runs);
  t.data = { ...data, runs };
  t.version += 1;
  t.updated = Math.max(now, task.updated + 1);
  return t;
}

/** May a task's run call this tool (of this family)?  @param {MemoryRecord} task @param {string} name @param {string} family */
export function allowTool(task, name, family) {
  return !NEVER.test(String(name)) && Array.isArray(task.data?.families) && task.data.families.includes(String(family));
}

/** Has a run spent its budget: "steps" (its rounds of tools), "tokens", or "" while it has not.
 * @param {MemoryRecord} task @param {{ rounds: number, tokens: number }} spent */
export function overBudget(task, { rounds, tokens }) {
  if (tokens >= Number(task.data?.tokens || 0)) return "tokens";
  if (rounds >= Number(task.data?.steps || 0)) return "steps";
  return "";
}
