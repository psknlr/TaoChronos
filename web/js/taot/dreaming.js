// @ts-check
// 小道 · the Dreaming Engine: the memory put in order, away from any answer — and only when there is something to put in
// order (due).  No timer per person, no scan of everyone: the page asks after a turn whether its own person's memory
// is due, and runs this when the browser is idle (engine.js).  Pure: records in, the changes out.
//
// In order, each step on what the step before left:
//   1. what has expired goes; so does what the rules no longer let a record's words hold (memory.js: screen) — a rule
//      made stricter applies to what was kept before it — but never a record for its times or its version, which a
//      clock set wrong, here or on another device, can make look wrong;
//   2. (no step: a conversation deleted is unnamed by the memories that came from it when it is deleted, by its id —
//      engine.js, forgetConversations — never here against the list of conversations a page holds, which may not be
//      whole: a new browser, an exchange cut short, conversations kept to another browser);
//   3. superseded records older than 30 days go, and observed candidates that never became a habit in 90;
//   4. of two preferences of one choice and scope said or read, the one said outright wins, then the newer: the other
//      is superseded;
//   5. observed preferences become active when they are the person's habit, and candidates again when it fades
//      (preferences.js: habit) — but never beside a preference of the same choice the person said or that was read
//      from their words: counted then, not used, and when the habit has come to disagree the person is asked
//      (`conflicts`);
//   6. two records of a layer that say the same (one text, or their terms' Jaccard ≥ SAME) are one: the stronger kept
//      (said outright before read, pinned, newer), with the other's conversations, uses and pin — and, two projects, both
//      projects' questions, next steps, conversations and passages;
//   7. over LIMITS.targetBytes, the least useful of what was read or observed goes first —
//        V(m) = 0.30·I + 0.30·C + 0.20·R + 0.20·F − 0.20·D
//      (importance, confidence, recency, uses, redundancy with the rest of its layer; the blueprint's starting weights) —
//      never a pinned record, never one the person said outright: those only the person deletes.

import { bytesOf, fingerprint, LIMITS, mergeProjectData, PRECEDENCE, screen } from "./memory.js";
import { habit } from "./preferences.js";
import { jaccard, aboutOf, terms } from "./retrieval.js";

/** @typedef {import("./memory.js").MemoryRecord} MemoryRecord */
/** @typedef {{ key: string, explicit: string, observed: string, p: number }} Conflict */
/** @typedef {{ expired: number, refused: number, forgotten: number, superseded: number, promoted: number,
 *   demoted: number, merged: number, evicted: number, conflicts: Conflict[], bytes: number, records: number }} Report */

export const DREAM = Object.freeze({ pending: 5, idleHours: 24, supersededDays: 30, candidateDays: 90 });
export const SAME = 0.85;
const DAY = 86_400_000;

/** Is a person's memory due to be put in order: enough changed since the last time (or a day has passed with any), or
 * it has outgrown its target?  @param {{ pending: number, last: number, bytes: number }} state @param {number} now */
export function due({ pending, last, bytes }, now) {
  if (bytes > LIMITS.targetBytes) return true;
  if (pending >= DREAM.pending) return true;
  return pending > 0 && now - last >= DREAM.idleHours * 3_600_000;
}

/** Do a record's words still pass what no record may hold (memory.js: screen) — its text, its quote, its value, its
 * data's words?  @param {MemoryRecord} r */
function allowed(r) {
  const d = r.data || {};
  const words = [r.text, r.quote, r.value, ...(d.questions || []), ...(d.next || []), ...(d.links || []).map((/** @type {{ t: string }} */ l) => l.t),
    ...(typeof d.prompt === "string" ? [d.prompt] : [])];
  return words.every((w) => screen(w).ok);
}

/** How useful a memory is to keep (step 7).  @param {MemoryRecord} r @param {number} redundancy @param {number} now */
export function utility(r, redundancy, now) {
  const I = r.pinned ? 1 : r.source === "explicit" ? 0.8 : r.source === "inferred" ? 0.6 : 0.5;
  const R = 2 ** (-(Math.max(0, now - Math.max(r.updated, r.used || 0)) / DAY) / 180);
  const F = Math.min(1, (r.uses || 0) / 10);
  return 0.3 * I + 0.3 * r.confidence + 0.2 * R + 0.2 * F - 0.2 * redundancy;
}

/**
 * The memory put in order as of `now` (see the module's comment).  Returns the records changed (each one version
 * more), the ids of those that go, and what was done.
 * @param {MemoryRecord[]} records
 * @param {{ now: number }} o
 * @returns {{ upserts: MemoryRecord[], removes: string[], report: Report }}
 */
export function consolidate(records, { now }) {
  /** @type {Report} */
  const report = { expired: 0, refused: 0, forgotten: 0, superseded: 0, promoted: 0, demoted: 0, merged: 0, evicted: 0, conflicts: [],
    bytes: 0, records: 0 };
  /** @type {Map<string, MemoryRecord>} */
  const live = new Map(records.map((r) => [r.id, structuredClone(r)]));
  /** @type {Set<string>} */
  const removes = new Set();
  /** @type {Set<string>} */
  const changed = new Set();
  /** @param {string} id @param {"expired" | "refused" | "forgotten" | "merged" | "evicted"} why */
  const drop = (id, why) => {
    live.delete(id);
    changed.delete(id);
    removes.add(id);
    report[why] += 1;
  };
  /** @param {MemoryRecord} r */
  const touch = (r) => {
    if (!changed.has(r.id)) {
      r.version += 1;
      r.updated = Math.max(now, r.updated + 1);
      changed.add(r.id);
    }
  };

  // 1
  for (const r of [...live.values()]) {
    if (r.expires && r.expires <= now) drop(r.id, "expired");
    else if (!allowed(r)) drop(r.id, "refused");
  }
  // 3
  for (const r of [...live.values()]) {
    if (r.pinned) continue;
    if (r.status === "superseded" && now - r.updated > DREAM.supersededDays * DAY) drop(r.id, "forgotten");
    else if (r.status === "candidate" && r.source === "observed" && now - r.created > DREAM.candidateDays * DAY) drop(r.id, "forgotten");
  }
  // 5 before 4: what is observed is decided first; beside it, what was said or read of the same choice (the strongest)
  /** @type {Map<string, MemoryRecord>} */
  const stated = new Map();
  for (const r of live.values()) {
    if (r.layer !== "preference" || !r.key || r.status !== "active" || r.source === "observed") continue;
    const k = `${r.key}|${r.scope}`;
    const had = stated.get(k);
    if (!had || PRECEDENCE[r.source] > PRECEDENCE[had.source] || (PRECEDENCE[r.source] === PRECEDENCE[had.source] && r.updated > had.updated)) stated.set(k, r);
  }
  for (const r of live.values()) {
    if (r.source !== "observed" || !r.evidence || r.status === "superseded") continue;
    const h = habit(r.evidence, r.key, now, r.status === "active");
    const said = stated.get(`${r.key}|${r.scope}`);
    if (said) {
      // counted, never used beside what the person said: named to them once the habit has come to disagree
      if (h.active && h.value !== said.value) report.conflicts.push({ key: r.key, explicit: said.value, observed: h.value, p: Math.round(h.p * 1000) / 1000 });
      if (r.status === "active") {
        r.status = "candidate";
        touch(r);
      }
      continue;
    }
    if (h.active && (r.status !== "active" || r.value !== h.value || Math.abs(r.confidence - h.p) > 0.01)) {
      if (r.status !== "active") report.promoted += 1;
      r.status = "active";
      r.value = h.value;
      r.confidence = Math.round(h.p * 1000) / 1000;
      touch(r);
    } else if (!h.active && r.status === "active") {
      r.status = "candidate";
      r.confidence = Math.round(h.p * 1000) / 1000;
      touch(r);
      report.demoted += 1;
    }
  }
  // 4
  /** @type {Map<string, MemoryRecord[]>} */
  const choices = new Map();
  for (const r of live.values()) {
    if (r.layer !== "preference" || !r.key || r.status !== "active" || r.source === "observed") continue;
    const k = `${r.key}|${r.scope}`;
    choices.set(k, [...(choices.get(k) || []), r]);
  }
  for (const same of choices.values()) {
    same.sort((a, b) => PRECEDENCE[b.source] - PRECEDENCE[a.source] || b.updated - a.updated || (a.id < b.id ? -1 : 1));
    for (const r of same.slice(1)) {
      r.status = "superseded";
      report.superseded += 1;
      touch(r);
    }
  }
  // 6
  /** @type {Map<string, Array<{ r: MemoryRecord, f: string, t: Map<string, number> }>>} */
  const layers = new Map();
  for (const r of live.values()) {
    if (r.source === "observed" || r.status === "superseded" || r.layer === "task") continue;
    layers.set(r.layer, [...(layers.get(r.layer) || []), { r, f: fingerprint(r.text), t: terms(aboutOf(r)) }]);
  }
  const strength = (/** @type {MemoryRecord} */ r) => [PRECEDENCE[r.source], Number(r.pinned), r.updated];
  for (const list of layers.values()) {
    list.sort((a, b) => {
      const x = strength(a.r), y = strength(b.r);
      return y[0] - x[0] || y[1] - x[1] || y[2] - x[2] || (a.r.id < b.r.id ? -1 : 1);
    });
    for (let i = 0; i < list.length; i++) {
      const win = list[i];
      if (!live.has(win.r.id)) continue;
      for (let j = i + 1; j < list.length; j++) {
        const other = list[j];
        if (!live.has(other.r.id) || other.r.scope !== win.r.scope || ((other.r.key || win.r.key) && other.r.key !== win.r.key)) continue;
        if (other.f !== win.f && jaccard(win.t, other.t) < SAME) continue;
        const w = win.r, o = other.r;
        const refs = [...w.refs];
        for (const x of o.refs) if (!refs.some((y) => y.c === x.c && y.m === x.m)) refs.push(x);
        w.refs = refs.slice(-LIMITS.refs);
        w.pinned = w.pinned || o.pinned;
        w.uses += o.uses;
        w.used = Math.max(w.used, o.used);
        w.confidence = Math.max(w.confidence, o.confidence);
        mergeProjectData(w, o);
        touch(w);
        drop(o.id, "merged");
      }
    }
  }
  // 7
  let bytes = 0;
  for (const r of live.values()) bytes += bytesOf(r);
  if (bytes > LIMITS.targetBytes) {
    const all = [...live.values()];
    const termsOf = new Map(all.map((r) => [r.id, terms(aboutOf(r))]));
    const evictable = all.filter((r) => !r.pinned && r.source !== "explicit").map((r) => {
      let D = 0;
      for (const o of all) {
        if (o.id !== r.id && o.layer === r.layer) D = Math.max(D, jaccard(/** @type {Map<string, number>} */ (termsOf.get(r.id)), /** @type {Map<string, number>} */ (termsOf.get(o.id))));
      }
      return { r, v: utility(r, D, now) };
    }).sort((a, b) => a.v - b.v || (a.r.id < b.r.id ? -1 : 1));
    for (const { r } of evictable) {
      if (bytes <= LIMITS.targetBytes) break;
      bytes -= bytesOf(r);
      drop(r.id, "evicted");
    }
  }
  report.bytes = bytes;
  report.records = live.size;
  return { upserts: [...changed].map((id) => /** @type {MemoryRecord} */ (live.get(id))), removes: [...removes], report };
}
