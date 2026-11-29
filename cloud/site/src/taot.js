// 小道 · Taot in the account: a signed-in person's memory, kept in their own object (UserData, beside their conversations
// and settings: ./account.js) — docs/adr/0041-taot-personal-memory.md.
//
//   GET    /api/me/taot?since=<cursor>          what changed after the cursor: records whole (each at most 2 KiB) and
//                                               the ids deleted, with the account's epoch
//   PUT    /api/me/taot                         {epoch, records}: each record kept when it is newer than the account's
//                                               copy (memory.js: newer) and may be kept at all
//   DELETE /api/me/taot/<id>?epoch=&version=    a record deleted: a tombstone, final for its id
//   DELETE /api/me/taot?epoch=                  everything deleted, and the epoch moved on
//
// The site computes nothing for an answer: which memories an answer gets is decided in the page (web/js/taot/
// retrieval.js), and no model is asked here.  A record is only checked — by the page's own functions (web/js/taot/
// memory.js), so that a page that was changed cannot keep in the account what the page itself would refuse: a secret,
// an identifier, anyone's health, words aimed at the instructions — and kept: at most 2 KiB a record, 256 KiB and 512
// records a person, 64 records a write.
//
// Two rules keep a deleted memory deleted.  A tombstone is final for its id: no write brings that id back, whatever
// version it says (a memory restored by the person is a new record, with an id of its own).  And "forget everything"
// moves the account's epoch on: a write that names an older epoch is refused whole (409 {error: "epoch", epoch}), and
// the browser that sent it deletes what it holds before it asks again (web/js/taot/sync.js) — a browser that kept
// memories through a deletion made elsewhere puts none of them back.

import { bytesOf, ID, LIMITS, newer, normalizeRecord } from "../../../web/js/taot/memory.js";

const PATH = /^\/api\/me\/taot(?:\/(tm_[a-z0-9]{8,32}))?$/;
const PAGE = 200;            // records a read returns at most (each at most 2 KiB)
const MOST_BODY = 160 * 1024; // a write's body, at most
const DAY = 86_400_000;

const json = (data, status, cors) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

/**
 * One person's memory over their object's SQLite (the UserData class; node:sqlite in the tests): a record a row (its
 * id, version, when it last changed, whether it is a tombstone, its size, the change's number, its JSON), and two
 * numbers of the person's (taot_meta): the epoch and the last change's number.  Every method is one synchronous step.
 */
export class TaotCore {
  constructor(sql, limits = LIMITS) {
    this.sql = sql;
    this.limits = limits;
    sql.exec("CREATE TABLE IF NOT EXISTS taot_meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS taot_items (id TEXT PRIMARY KEY, version INTEGER NOT NULL, updated INTEGER NOT NULL, "
      + "deleted INTEGER NOT NULL DEFAULT 0, size INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL, body TEXT NOT NULL DEFAULT '')");
    sql.exec("CREATE INDEX IF NOT EXISTS taot_items_seq ON taot_items (seq)");
  }

  meta(k) {
    return Number(this.sql.exec("SELECT v FROM taot_meta WHERE k = ?", k).toArray()[0]?.v ?? 0);
  }

  setMeta(k, v) {
    this.sql.exec("INSERT INTO taot_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, v);
  }

  /** The next change's number. */
  next() {
    const n = this.meta("seq") + 1;
    this.setMeta("seq", n);
    return n;
  }

  item(id) {
    return this.sql.exec("SELECT id, version, updated, deleted, size FROM taot_items WHERE id = ?", id).toArray()[0] || null;
  }

  usage() {
    const r = this.sql.exec("SELECT COALESCE(SUM(size), 0) AS bytes, COUNT(*) AS n FROM taot_items WHERE deleted = 0").toArray()[0];
    return { bytes: Number(r.bytes), records: Number(r.n), most_bytes: this.limits.maxBytes, most_records: this.limits.maxRecords };
  }

  /** What changed after change number `since`, oldest first, at most PAGE: {epoch, cursor (the next since), items:
   * [{id, version, updated, deleted, record?}], more, usage}. */
  list(since = 0) {
    const rows = this.sql.exec("SELECT id, version, updated, deleted, seq, body FROM taot_items WHERE seq > ? ORDER BY seq LIMIT ?", since, PAGE + 1).toArray();
    const more = rows.length > PAGE;
    const items = rows.slice(0, PAGE).map((r) => (Number(r.deleted) === 1
      ? { id: r.id, version: Number(r.version), updated: Number(r.updated), deleted: true }
      : { id: r.id, version: Number(r.version), updated: Number(r.updated), deleted: false, record: JSON.parse(r.body) }));
    const cursor = rows.length ? Number(rows[Math.min(rows.length, PAGE) - 1].seq) : since;
    return { epoch: this.meta("epoch"), cursor, items, more, usage: this.usage() };
  }

  /** Records written, each kept if it may be and is newer than the account's: {epoch, results: [{id, stored, why?,
   * version, updated}], usage} — or {error: "epoch", epoch} when the write names an older epoch than the account's. */
  put(epoch, records, now) {
    const current = this.meta("epoch");
    if (epoch !== current) return { error: "epoch", epoch: current };
    const results = [];
    for (const input of records) {
      const checked = normalizeRecord(input, { now });
      const id = typeof input?.id === "string" ? input.id : "";
      if (!checked.ok) {
        results.push({ id, stored: false, why: checked.why });
        continue;
      }
      const r = checked.record;
      const kept = this.item(r.id);
      if (kept && Number(kept.deleted) === 1) {
        results.push({ id: r.id, stored: false, why: "deleted", version: Number(kept.version), updated: Number(kept.updated) });
        continue;
      }
      if (kept && !newer(r, { version: Number(kept.version), updated: Number(kept.updated) })) {
        results.push({ id: r.id, stored: false, why: "older", version: Number(kept.version), updated: Number(kept.updated) });
        continue;
      }
      const body = JSON.stringify(r);
      const size = bytesOf(r);
      const use = this.usage();
      const had = kept ? Number(kept.size) : 0;
      if (use.bytes - had + size > this.limits.maxBytes || (!kept && use.records >= this.limits.maxRecords)) {
        results.push({ id: r.id, stored: false, why: "quota" });
        continue;
      }
      this.sql.exec("INSERT INTO taot_items (id, version, updated, deleted, size, seq, body) VALUES (?, ?, ?, 0, ?, ?, ?) "
        + "ON CONFLICT(id) DO UPDATE SET version = excluded.version, updated = excluded.updated, deleted = 0, size = excluded.size, "
        + "seq = excluded.seq, body = excluded.body", r.id, r.version, r.updated, size, this.next(), body);
      results.push({ id: r.id, stored: true, version: r.version, updated: r.updated });
    }
    return { epoch: current, results, usage: this.usage() };
  }

  /** A record deleted: a tombstone of the version given (final for its id), unless the epoch is older. */
  remove(epoch, id, version, now) {
    const current = this.meta("epoch");
    if (epoch !== current) return { error: "epoch", epoch: current };
    const kept = this.item(id);
    if (kept && Number(kept.deleted) === 1) return { epoch: current, stored: false, deleted: true };
    // the version a tombstone is kept at: the one named (within a record's own bound), and past what was kept
    const named = Number.isSafeInteger(Number(version)) ? Math.min(Math.max(Number(version), 1), 1e9) : 1;
    const v = Math.max(named, kept ? Number(kept.version) + 1 : 1);
    this.sql.exec("INSERT INTO taot_items (id, version, updated, deleted, size, seq, body) VALUES (?, ?, ?, 1, 0, ?, '') "
      + "ON CONFLICT(id) DO UPDATE SET version = excluded.version, updated = excluded.updated, deleted = 1, size = 0, seq = excluded.seq, body = ''",
    id, v, now, this.next());
    return { epoch: current, stored: true, deleted: true, version: v };
  }

  /** Everything deleted and the epoch moved on (a "forget everything"): {epoch} — its new value.  No tombstone is
   * needed: every browser compares the epoch before it reads or writes anything else. */
  clear(epoch, now) {
    const current = this.meta("epoch");
    if (epoch !== current) return { error: "epoch", epoch: current };
    this.sql.exec("DELETE FROM taot_items");
    this.setMeta("epoch", current + 1);
    this.setMeta("cleared", now);
    this.next();
    return { epoch: current + 1, cleared: now };
  }

  /** Tombstones past their time. */
  prune(now) {
    this.sql.exec("DELETE FROM taot_items WHERE deleted = 1 AND updated < ?", now - this.limits.tombstoneDays * DAY);
  }
}

async function bodyText(request, most) {
  if (Number(request.headers.get("Content-Length") || "0") > most) return null;
  const buf = await request.arrayBuffer();
  if (buf.byteLength > most) return null;
  return new TextDecoder("utf-8", { fatal: true }).decode(buf);
}

const epochOf = (url) => {
  const e = Number(url.searchParams.get("epoch"));
  return Number.isSafeInteger(e) && e >= 0 ? e : null;
};

/** Is this a path of the memory's?  (site.js asks before it passes /api/me/… to ./account.js.) */
export const isTaotPath = (pathname) => PATH.test(pathname);

/** /api/me/taot…: a signed-in person's memory (see the module's comment).  `store`: their object (UserData), whose
 * taot* methods are TaotCore's. */
export async function taot(request, url, store, cors, now) {
  const m = url.pathname.match(PATH);
  if (!m) return json({ error: `no such endpoint ${request.method} ${url.pathname}` }, 404, cors);
  const id = m[1];
  const method = request.method;
  if (!id && (method === "GET" || method === "HEAD")) {
    const since = Number(url.searchParams.get("since") || "0");
    return json(await store.taotList(Number.isSafeInteger(since) && since > 0 ? since : 0), 200, cors);
  }
  if (!id && method === "PUT") {
    let text;
    try {
      text = await bodyText(request, MOST_BODY);
    } catch {
      return json({ error: "not UTF-8" }, 400, cors);
    }
    if (text === null) return json({ error: "too_large", most: MOST_BODY }, 413, cors);
    let v;
    try {
      v = JSON.parse(text);
    } catch {
      return json({ error: "json" }, 400, cors);
    }
    const epoch = Number(v?.epoch);
    if (!Number.isSafeInteger(epoch) || epoch < 0) return json({ error: "epoch" }, 400, cors);
    if (!Array.isArray(v.records) || !v.records.length || v.records.length > LIMITS.batch) return json({ error: "records", most: LIMITS.batch }, 400, cors);
    const out = await store.taotPut(epoch, v.records, now);
    return json(out, out.error === "epoch" ? 409 : 200, cors);
  }
  if (method === "DELETE") {
    const epoch = epochOf(url);
    if (epoch === null) return json({ error: "epoch" }, 400, cors);
    if (id) {
      if (!ID.test(id)) return json({ error: "id" }, 400, cors);
      const out = await store.taotRemove(epoch, id, Number(url.searchParams.get("version")) || 1, now);
      return json(out, out.error === "epoch" ? 409 : 200, cors);
    }
    const out = await store.taotClear(epoch, now);
    return json(out, out.error === "epoch" ? 409 : 200, cors);
  }
  return json({ error: `no such endpoint ${method} ${url.pathname}` }, 405, cors);
}
