// @ts-check
// 小道 · the memory in the person's account as well as in this browser, when they chose so (设置 → 小道: "跨设备") — one
// exchange inside the page's own with the account (sync.js: its `more` hook), so that the memory is brought level with
// the conversations: at sign-in, when the page comes back into view, every few minutes, a moment after a change.  The
// account is the site's (cloud/site/src/taot.js), which checks every record with the page's own rules and keeps it.
//
// An exchange: first what was done here and not yet there — a "forget everything" (the account's epoch moves on), the
// records deleted here (their tombstones) —, then what changed there since this browser last read (the newer copy of
// each wins: memory.js, newer; a tombstone is final), then what changed here (64 records a write).  Two rules keep a
// deletion: a record the account holds a tombstone for is deleted here, whatever this browser's copy says; and when the
// account's epoch is not the one this browser's copy belongs to — the person forgot everything from another browser —
// this browser forgets everything too, before it reads or writes anything else.  A browser that keeps its memory to
// itself (mode "local") takes part in no exchange; it keeps the epoch it last had, so that coming back to the account
// after a "forget everything" there forgets here too.

import { LIMITS, newer } from "./memory.js";

/** @typedef {import("./memory.js").MemoryRecord} MemoryRecord */
/** @typedef {import("./store.js").Meta} Meta */
/** @typedef {(method: string, path: string, body?: any) => Promise<{ status: number, ok: boolean, data: any }>} Ask */
/**
 * @typedef {object} Local  this browser's memory as the exchange reads and changes it (engine.js)
 * @property {Map<string, MemoryRecord>} records
 * @property {Meta} meta
 * @property {(change: { put?: MemoryRecord[], remove?: string[], clear?: boolean }) => Promise<void>} apply
 *   the account's changes written here (and the page told); what is kept besides (meta) is written with them
 */
/** @typedef {{ status: "ok" | "quota" | "offline" | "limited" | "error", reset: boolean, pulled: number, pushed: number }} Outcome */

const PAGES = 10;
const failed = (/** @type {number} */ status) => (status === 429 ? "limited" : status === 0 ? "offline" : "error");

/** One exchange of the memory with the account (see the module's comment).  @param {Ask} ask @param {Local} local
 * @returns {Promise<Outcome>} */
export async function exchange(ask, local) {
  /** @type {Outcome} */
  const out = { status: "ok", reset: false, pulled: 0, pushed: 0 };
  // an epoch moved on in the middle of an exchange (a "forget everything" elsewhere, just then): forgotten here, and
  // the exchange begun again — once
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await once(ask, local, out);
    if (r !== "again") return out;
  }
  return out;
}

/** Forget everything here: the account's epoch is `epoch` now.  @param {Local} local @param {number} epoch */
async function forget(local, epoch) {
  const m = local.meta;
  m.epoch = epoch;
  m.cursor = 0;
  m.dirty = {};
  m.deletes = {};
  m.refused = {};
  m.clear = false;
  await local.apply({ clear: true });
}

/** @param {Ask} ask @param {Local} local @param {Outcome} out @returns {Promise<"done" | "again">} */
async function once(ask, local, out) {
  const m = local.meta;
  /** @param {{ status: number }} r @returns {"done"} */
  const fail = (r) => {
    out.status = failed(r.status);
    return "done";
  };
  // 1. "forget everything", done here: in the account too (its epoch, once known)
  if (m.clear) {
    if (m.epoch === null) {
      const r = await ask("GET", "/api/me/taot?since=0");
      if (!r.ok) return fail(r);
      m.epoch = Number(r.data.epoch) || 0;
    }
    let r = await ask("DELETE", `/api/me/taot?epoch=${m.epoch}`);
    if (r.status === 409 && Number.isSafeInteger(r.data?.epoch)) r = await ask("DELETE", `/api/me/taot?epoch=${r.data.epoch}`);
    if (!r.ok) return fail(r);
    await forget(local, Number(r.data.epoch));
  }
  // 2. what changed there
  for (let page = 0; page < PAGES; page++) {
    const first = m.epoch === null;
    const r = await ask("GET", `/api/me/taot?since=${first ? 0 : m.cursor}`);
    if (!r.ok) return fail(r);
    const epoch = Number(r.data.epoch) || 0;
    if (!first && epoch !== m.epoch) {
      await forget(local, epoch);
      out.reset = true;
      continue; // and read the account from its start
    }
    if (first) {
      // the first exchange of this browser's memory: all of it is to be sent, beside what the account has
      m.epoch = epoch;
      m.cursor = 0;
      for (const rec of local.records.values()) m.dirty[rec.id] = rec.version;
    }
    /** @type {MemoryRecord[]} */
    const put = [];
    /** @type {string[]} */
    const remove = [];
    for (const it of Array.isArray(r.data.items) ? r.data.items : []) {
      const mine = local.records.get(it.id);
      if (it.deleted) {
        if (mine) remove.push(it.id);
        delete m.dirty[it.id];
        delete m.deletes[it.id];
        continue;
      }
      if (m.deletes[it.id] !== undefined || !it.record || it.record.id !== it.id) continue; // deleted here: its tombstone goes next
      if (!mine || newer(it.record, mine)) {
        put.push(it.record);
        delete m.dirty[it.id];
      } else if (mine.version === it.record.version && mine.updated === it.record.updated) {
        delete m.dirty[it.id];
      }
    }
    m.cursor = Math.max(m.cursor, Number(r.data.cursor) || 0);
    out.pulled += put.length + remove.length;
    await local.apply({ put, remove });
    if (!r.data.more) break;
  }
  // 3. what was deleted here
  for (const [id, version] of Object.entries(m.deletes)) {
    const r = await ask("DELETE", `/api/me/taot/${encodeURIComponent(id)}?epoch=${m.epoch}&version=${version}`);
    if (r.status === 409 && Number.isSafeInteger(r.data?.epoch)) {
      await forget(local, r.data.epoch);
      out.reset = true;
      return "again";
    }
    if (!r.ok) return fail(r);
    delete m.deletes[id];
  }
  // 4. what changed here
  const changed = Object.keys(m.dirty).map((id) => local.records.get(id))
    .filter((/** @type {MemoryRecord | undefined} */ rec) => rec !== undefined && m.refused[rec.id] !== rec.version);
  for (let i = 0; i < changed.length; i += LIMITS.batch) {
    const batch = /** @type {MemoryRecord[]} */ (changed.slice(i, i + LIMITS.batch));
    const r = await ask("PUT", "/api/me/taot", { epoch: m.epoch, records: batch });
    if (r.status === 409 && Number.isSafeInteger(r.data?.epoch)) {
      await forget(local, r.data.epoch);
      out.reset = true;
      return "again";
    }
    if (!r.ok) return fail(r);
    /** @type {string[]} */
    const gone = [];
    for (const x of Array.isArray(r.data.results) ? r.data.results : []) {
      const rec = local.records.get(x.id);
      if (x.stored) {
        out.pushed += 1;
        delete m.dirty[x.id];
      } else if (x.why === "older") {
        delete m.dirty[x.id]; // the account's copy is newer: the next exchange reads it
      } else if (x.why === "deleted") {
        gone.push(x.id);
        delete m.dirty[x.id];
      } else if (x.why === "quota") {
        out.status = "quota";
      } else if (rec) {
        // refused as it is (a rule of the account's this page did not apply): not sent again until it changes
        m.refused[x.id] = rec.version;
        delete m.dirty[x.id];
      }
    }
    if (gone.length) await local.apply({ remove: gone });
  }
  await local.apply({});
  return "done";
}
