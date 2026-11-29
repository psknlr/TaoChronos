// @ts-check
// 小道 · 科研综述 in this browser: a review's whole workspace — its configuration, its evidence, its drafts, its
// verification, its manuscript — in a database of the person's own (taot-review-u-<user>; taot-review where nobody signs
// in), apart from the conversations' and the memory's.  A review is saved after each of its steps (pipeline.js), so a
// page closed mid-review takes it up where it was.  Nothing here leaves the browser: the site holds only its admission
// and what it spent (cloud/site/src/review.js).  Without IndexedDB (some private windows) the reviews live in the page.

/** @typedef {import("./pipeline.js").ReviewState} ReviewState */

const STORE = "reviews";
let name = "taot-review";
/** @type {Promise<IDBDatabase | null> | null} */
let opening = null;
/** @type {Map<string, ReviewState>} */
const inPage = new Map();

/** Whose reviews: the person signed in (null: the browser's own).  @param {string | null} user */
export function useReviewsOf(user) {
  const next = user ? `taot-review-u-${user}` : "taot-review";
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

/** Every review kept here, newest first.  @returns {Promise<ReviewState[]>} */
export async function listReviews() {
  const db = await open();
  const all = db ? /** @type {ReviewState[]} */ (await tx(db, "readonly", (s) => s.getAll()).catch(() => [])) : [...inPage.values()];
  return all.sort((a, b) => b.created - a.created);
}

/** @param {string} id @returns {Promise<ReviewState | null>} */
export async function loadReview(id) {
  const db = await open();
  if (!db) return inPage.get(id) || null;
  return /** @type {ReviewState | undefined} */ (await tx(db, "readonly", (s) => s.get(id)).catch(() => undefined)) || null;
}

/** @param {ReviewState} state */
export async function saveReview(state) {
  const copy = structuredClone(state);
  const db = await open();
  if (!db) { inPage.set(state.id, copy); return; }
  await tx(db, "readwrite", (s) => s.put(copy));
}

/** @param {string} id */
export async function deleteReview(id) {
  inPage.delete(id);
  const db = await open();
  if (db) await tx(db, "readwrite", (s) => s.delete(id)).catch(() => {});
}

/** A person's reviews deleted from this browser (signing out with its copy deleted).  @param {string} user */
export function dropReviews(user) {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(undefined);
    const req = indexedDB.deleteDatabase(`taot-review-u-${user}`);
    req.onsuccess = req.onerror = req.onblocked = () => resolve(undefined);
  });
}

/** Whether the reviews outlive the page here.  */
export const lasting = async () => Boolean(await open());
