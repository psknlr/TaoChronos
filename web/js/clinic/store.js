// @ts-check
// TaoClin's encounters in this browser: a database of the person's own (taoclin-u-<user>; taoclin where nobody signs
// in), apart from the conversations', the memory's and the reviews'.  Nothing here leaves the browser — no sync, no
// relay, no server — and signing out with this browser's copy deleted deletes it (app.js).  An encounter that carries
// an identifier is refused (privacy.js).  Without IndexedDB (some private windows) the encounters live in the page.

import { assertDeidentified } from "./privacy.js";
import { validate } from "./record.js";

/** @typedef {import("./record.js").Encounter} Encounter */

const STORE = "encounters";
let name = "taoclin";
/** @type {Promise<IDBDatabase | null> | null} */
let opening = null;
/** @type {Map<string, Encounter>} */
const inPage = new Map();

/** Whose encounters: the person signed in (null: the browser's own).  @param {string | null} user */
export function useClinicOf(user) {
  const next = user ? `taoclin-u-${user}` : "taoclin";
  if (next === name) return;
  name = next;
  opening = null;
  inPage.clear();
}

/** @returns {Promise<IDBDatabase | null>} */
function open() {
  if (opening) return opening;
  opening = new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    let req;
    try { req = indexedDB.open(name, 1); } catch { return resolve(null); }
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: "id" }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return opening;
}

/** @param {IDBDatabase} db @param {IDBTransactionMode} mode @param {(s: IDBObjectStore) => IDBRequest | void} fn */
function tx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

/**
 * Whether the encounters kept here last — in this browser's database — or live in the page alone, gone when it closes
 * (some private windows): a signature is made only where it lasts (the review's G02).  @returns {Promise<boolean>}
 */
export const durable = () => open().then(Boolean);

/** Every encounter kept here, newest first.  @returns {Promise<Encounter[]>} */
export async function listEncounters() {
  const db = await open();
  const all = db ? /** @type {Encounter[]} */ (await tx(db, "readonly", (s) => s.getAll()).catch(() => [])) : [...inPage.values()];
  // a record the page cannot read whole is left out rather than failing the page (record.js, validate)
  return all.filter((r) => !validate(r).length).sort((a, b) => b.updated - a.updated);
}

/** @param {string} id @returns {Promise<Encounter | null>} */
export async function loadEncounter(id) {
  const db = await open();
  if (!db) return inPage.get(id) || null;
  return /** @type {Encounter | undefined} */ (await tx(db, "readonly", (s) => s.get(id)).catch(() => undefined)) || null;
}

/** Kept, unless it carries an identifier (then it throws, and nothing is written).  @param {Encounter} rec */
export async function saveEncounter(rec) {
  assertDeidentified(rec);
  const copy = structuredClone(rec);
  const db = await open();
  if (!db) { inPage.set(rec.id, copy); return; }
  await tx(db, "readwrite", (s) => s.put(copy));
}

/** @param {string} id */
export async function deleteEncounter(id) {
  inPage.delete(id);
  const db = await open();
  if (db) await tx(db, "readwrite", (s) => s.delete(id)).catch(() => {});
}

/** A person's encounters deleted from this browser (signing out with its copy deleted).  @param {string} user */
export function dropClinic(user) {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(undefined);
    const req = indexedDB.deleteDatabase(`taoclin-u-${user}`);
    req.onsuccess = req.onerror = req.onblocked = () => resolve(undefined);
  });
}

/** Whether the encounters outlive the page here.  */
export const lasting = async () => Boolean(await open());
