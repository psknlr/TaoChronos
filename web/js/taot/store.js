// @ts-check
// 小道 · the memory in this browser: IndexedDB, a database of the person's own (taot-u-<user>), or the browser's own
// (`taot`) where nobody signs in — kept apart from the conversations' (store.js), so that neither waits on the other's
// upgrade and either can be deleted alone.  A person's memory is at most 256 KiB: the page reads it whole when it starts
// (engine.js) and chooses an answer's memories without waiting for a database; what changes is written through.  Where
// there is no IndexedDB (some private windows) the memory lives in the page and goes with it — and says so.  The other
// tabs of the same person are told of a change (BroadcastChannel) and read the memory again.  Nothing here leaves the
// browser: what goes to the account goes through taot/sync.js.

/** @typedef {import("./memory.js").MemoryRecord} MemoryRecord */
/**
 * @typedef {object} Meta  what this browser keeps of its memory besides the records
 * @property {number | null} epoch    the account's epoch this copy belongs to (null: never exchanged with an account)
 * @property {number} cursor          how far it has read the account's changes
 * @property {Record<string, number>} dirty    records changed here and not yet in the account: their versions
 * @property {Record<string, number>} deletes  records deleted here whose tombstones the account has not had yet
 * @property {Record<string, number>} refused  records the account refused as they are (their versions): not sent again
 * @property {number} clear           when "forget everything" was done here, not yet in the account (0: none owed)
 * @property {number} pending         changes since the memory was last put in order (dreaming.js)
 * @property {number} dreamt          when it was last put in order
 * @property {boolean} noticed        whether the person was told, once, that 小道 remembers and where to see it
 * @property {Array<{ key: string, explicit: string, observed: string, p: number }>} conflicts  explicit preferences the
 *   person's requests have come to disagree with (dreaming.js), for the settings to ask about
 * @property {string} device          this browser's name for a task it claims (tasks.js)
 */

export const BROWSER_DB = "taot";
/** A signed-in person's own database.  @param {string} user */
export const personsDatabase = (user) => `taot-u-${user}`;

const RECORDS = "records";
const META = "meta";
let DB = BROWSER_DB;
/** @type {Promise<IDBDatabase | null> | null} */
let opening = null;
/** @type {Map<string, MemoryRecord>} the page's own copy, where there is no IndexedDB */
const memory = new Map();
/** @type {Meta | null} */
let memoryMeta = null;

/** @returns {Meta} */
export function freshMeta() {
  const r = new Uint8Array(6);
  crypto.getRandomValues(r);
  return { epoch: null, cursor: 0, dirty: {}, deletes: {}, refused: {}, clear: 0, pending: 0, dreamt: 0, noticed: false, conflicts: [],
    device: Array.from(r, (b) => (b % 36).toString(36)).join("") };
}

/** The database, opened once (null: no IndexedDB here).  @returns {Promise<IDBDatabase | null>} */
function open() {
  if (opening) return opening;
  opening = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(RECORDS)) db.createObjectStore(RECORDS, { keyPath: "id" });
        if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
      };
      req.onsuccess = () => {
        const db = req.result;
        // closed by the browser, or another tab upgrading: forgotten, and opened again at the next use
        db.onclose = () => { opening = null; };
        db.onversionchange = () => { db.close(); opening = null; };
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

/** @template T @param {IDBRequest<T>} r @returns {Promise<T>} */
const done = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

/** `fn` over both stores in one transaction, once more on a new connection if the browser closed the one the page had.
 * @template T @param {IDBTransactionMode} mode @param {(records: IDBObjectStore, meta: IDBObjectStore) => Promise<T> | T} fn
 * @returns {Promise<{ db: false } | { db: true, value: T }>} */
async function run(mode, fn) {
  for (let attempt = 0; ; attempt++) {
    const db = await open();
    if (!db) return { db: false };
    try {
      const value = await new Promise((resolve, reject) => {
        const t = db.transaction([RECORDS, META], mode);
        /** @type {any} */
        let out;
        Promise.resolve(fn(t.objectStore(RECORDS), t.objectStore(META))).then((v) => { out = v; }, reject);
        t.oncomplete = () => resolve(out);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      });
      return { db: true, value: /** @type {T} */ (value) };
    } catch (err) {
      const gone = /** @type {any} */ (err)?.name === "InvalidStateError" || /clos|lost/i.test(String(/** @type {any} */ (err)?.message || ""));
      if (attempt === 0 && gone) {
        opening = null;
        continue;
      }
      throw err;
    }
  }
}

/** The memory from now on is this database's (a person's own, after sign-in).  @param {string} name */
export function useDatabase(name) {
  if (name === DB) return;
  opening = null;
  memory.clear();
  memoryMeta = null;
  DB = name;
}

/** Can this browser keep the memory (is there IndexedDB)? */
export const persistent = async () => Boolean(await open());

/** Everything: the records and what is kept besides.  @returns {Promise<{ records: MemoryRecord[], meta: Meta }>} */
export async function load() {
  const got = await run("readonly", async (records, meta) => {
    const [all, m] = await Promise.all([done(records.getAll()), done(meta.get("state"))]);
    return { records: /** @type {MemoryRecord[]} */ (all || []), meta: /** @type {Meta | undefined} */ (m) };
  });
  if (!got.db) return { records: [...memory.values()], meta: memoryMeta || (memoryMeta = freshMeta()) };
  return { records: got.value.records, meta: { ...freshMeta(), ...(got.value.meta || {}) } };
}

/** Records written (or replaced) and records deleted, and what is kept besides, in one transaction.
 * @param {{ put?: MemoryRecord[], remove?: string[], meta?: Meta, clear?: boolean }} change */
export async function write({ put = [], remove = [], meta, clear = false }) {
  const copies = put.map((r) => structuredClone(r));
  const got = await run("readwrite", (records, m) => {
    if (clear) records.clear();
    for (const id of remove) records.delete(id);
    for (const r of copies) records.put(r);
    if (meta) m.put(structuredClone(meta), "state");
  });
  if (!got.db) {
    if (clear) memory.clear();
    for (const id of remove) memory.delete(id);
    for (const r of copies) memory.set(r.id, r);
    if (meta) memoryMeta = structuredClone(meta);
  }
  tell();
}

/** A database of this browser's deleted (a person's memory, when they sign out and ask for it).  @param {string} name */
export function dropDatabase(name) {
  if (name === DB) {
    opening = null;
    memory.clear();
    memoryMeta = null;
  }
  return new Promise((resolve) => {
    try {
      const r = indexedDB.deleteDatabase(name);
      r.onsuccess = r.onerror = r.onblocked = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

// ------------------------------------------------------------------ the other tabs
/** @type {BroadcastChannel | null} */
let channel = null;
/** @type {((db: string) => void) | null} */
let heard = null;

function tell() {
  try { channel?.postMessage({ db: DB }); } catch { /* a channel closed: the other tabs read again when they next look */ }
}

/** `fn` is called when another tab of this browser changed this database's memory.  @param {() => void} fn */
export function onChange(fn) {
  heard = (db) => { if (db === DB) fn(); };
  if (channel || typeof BroadcastChannel === "undefined") return;
  try {
    channel = new BroadcastChannel("taot");
    channel.onmessage = (e) => heard?.(String(e.data?.db || ""));
    /** @type {any} */ (channel).unref?.(); // under Node (the tests) a channel would keep the process waiting
  } catch {
    channel = null;
  }
}
