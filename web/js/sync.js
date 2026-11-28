// @ts-check
// 云端同步 — a signed-in person's conversations and settings, kept in their account as well as in this browser
// (docs/adr/0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md; the site's /api/me/…, cloud/site/src/
// account.js).  This browser keeps its own copy (store.js: the person's own database) and works from it; what changes
// here is sent, what changed elsewhere is fetched — at sign-in, when the page comes back into view, and every few
// minutes while it is open.
//
// Of each conversation the newest copy wins (its `updated`); a conversation deleted anywhere is deleted everywhere (a
// tombstone).  What is never sent:
//   * a conversation that touches the person's own data (我的资料) or their health, or a diet conversation: the page
//     has always kept those to this browser alone, and still does — one that comes to touch them is taken out of the
//     account, so that its copy there goes;
//   * the model keys, the server's token, a custom provider's headers: settings are sent without them, and the site
//     drops what looks like a key besides.
// Too large a conversation (the account takes 8 MiB each) stays here and is said to.

/** @typedef {{ id: string, updated: number, ephemeral?: boolean, [k: string]: any }} Conversation */
/** @typedef {{ cursor: number, sent: Record<string, number>, settingsAt: number, big: Record<string, number>, sig: string }} Kept
 * what this browser keeps of the exchanges, per person: how far it has read the account's changes (cursor), which
 * conversations it has sent as they are now (sent: their `updated`), when its settings last changed here (settingsAt) and
 * what they were when last sent or taken (sig), the conversations too large for the account (big) */

/** The settings that follow the person from browser to browser: their choices, not this device's (its server, its
 * runtime) nor anything secret. */
export const SYNCED_SETTINGS = ["models", "temperature", "maxTokens", "thinking", "toolMode", "maxSteps", "resultChars", "contextTokens",
  "instructions", "theme", "verifyQuotes", "customProviders"];

/** The settings as they are sent: the synced fields alone, and no custom provider's headers or key.
 * @param {Record<string, any>} settings */
export function shareable(settings) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const k of SYNCED_SETTINGS) if (settings[k] !== undefined) out[k] = settings[k];
  if (Array.isArray(out.customProviders)) {
    out.customProviders = out.customProviders.map((/** @type {any} */ p) => {
      if (!p || typeof p !== "object") return p;
      const { headers: _h, apiKey: _k, key: _key, ...rest } = p;
      return rest;
    });
  }
  return out;
}

/**
 * @typedef {{
 *   store: { listConversations(): Promise<Conversation[]>, getConversation(id: string): Promise<Conversation | null | undefined>,
 *     putConversation(c: Conversation): Promise<void>, deleteConversation(id: string): Promise<void> },
 *   localOnly(c: Conversation): boolean,
 *   busy?(c: Conversation): boolean,
 *   settings(): Record<string, any>,
 *   ownSettings(): boolean,
 *   applySettings(s: Record<string, any>): void,
 *   changed(changed: Conversation[], deleted: string[]): void,
 *   told(what: string): void,
 *   fetch?: typeof fetch,
 * }} Hooks
 */

export const sync = {
  /** @type {string | null} */
  user: null,
  /** idle, busy, quota (the account is full), limited (asked too often: tried again when the site says), offline, error */
  status: "idle",
  last: 0,
};

/** @type {Hooks | null} */
let hooks = null;
/** @type {Kept} */
let kept = { cursor: 0, sent: {}, settingsAt: 0, big: {}, sig: "" };
/** @type {Promise<void> | null} */
let running = null;
let again = false;
/** when the site asked to be left alone until (429: its Retry-After) */
let wait = 0;
/** @type {ReturnType<typeof setTimeout> | null} */
let soon = null;
/** @type {ReturnType<typeof setInterval> | null} */
let every = null;

const KEY = (/** @type {string} */ user) => `tc.sync.${user}`;

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY(/** @type {string} */ (sync.user))) || "null");
    kept = { cursor: 0, sent: {}, settingsAt: 0, big: {}, sig: "" };
    if (v && typeof v === "object") {
      kept = { cursor: Number(v.cursor) || 0, sent: v.sent || {}, settingsAt: Number(v.settingsAt) || 0, big: v.big || {}, sig: String(v.sig || "") };
    }
  } catch { /* none kept: everything is compared */ }
}

function save() {
  try { localStorage.setItem(KEY(/** @type {string} */ (sync.user)), JSON.stringify(kept)); } catch { /* storage full: compared again next time */ }
}

/** @param {string} method @param {string} path @param {any} [body] */
async function ask(method, path, body) {
  const f = hooks?.fetch || fetch;
  try {
    const res = await f(path, { method, credentials: "same-origin", cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) window.dispatchEvent(new CustomEvent("tc:sign-in"));
    if (res.status === 429) wait = Date.now() + 1000 * Math.min(Math.max(Number(res.headers.get("Retry-After")) || 60, 5), 600);
    return { status: res.status, ok: res.ok, data };
  } catch {
    return { status: 0, ok: false, data: {} };
  }
}

/** A failed exchange's state: the site asked to wait (429), the network is down, or something else. @param {number} status */
const failed = (status) => (status === 429 ? "limited" : status === 0 ? "offline" : "error");

/** Begin keeping this person's data in their account, from this browser: what is kept of the last time read, the
 * first exchange made (its promise), and the page coming back into view and every five minutes after.
 * @param {string} user @param {Hooks} h */
export function begin(user, h) {
  sync.user = user;
  hooks = h;
  load();
  if (!every) {
    every = setInterval(() => schedule(0), 5 * 60_000);
    addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") schedule(0); });
    addEventListener("online", () => schedule(0));
  }
  return run();
}

/** Stop (signed out): nothing more is sent or fetched. */
export function end() {
  if (every) clearInterval(every);
  every = null;
  if (soon) clearTimeout(soon);
  sync.user = null;
  hooks = null;
}

/** An exchange soon: after a change here (a turn, a rename), a few seconds later, with the others of those seconds. */
export function schedule(ms = 3000) {
  if (!sync.user) return;
  if (soon) clearTimeout(soon);
  soon = setTimeout(() => { soon = null; run(); }, ms);
}

/** One exchange, or the one running and then another. */
function run() {
  if (!sync.user || !hooks) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    sync.status = "busy";
    try {
      const pulled = await pull();
      if (pulled) await push();
      await settings();
      sync.last = Date.now();
      if (sync.status === "busy") sync.status = "idle";
    } finally {
      save();
      running = null;
      // asked too often (the first exchange of a browser with many conversations): the rest when the site says
      if (sync.status === "limited") schedule(Math.max(wait - Date.now(), 1000));
      else if (again) {
        again = false;
        schedule(500);
      }
    }
  })();
  return running;
}

/** What changed in the account since this browser last asked: newer copies kept here, tombstones followed. */
async function pull() {
  const h = /** @type {Hooks} */ (hooks);
  /** @type {Conversation[]} */
  const changed = [];
  /** @type {string[]} */
  const deleted = [];
  for (let page = 0; page < 50; page++) {
    const r = await ask("GET", `/api/me/sync?since=${kept.cursor}`);
    if (!r.ok) {
      sync.status = failed(r.status);
      if (changed.length || deleted.length) h.changed(changed, deleted);
      return false;
    }
    for (const it of r.data.items || []) {
      if (it.kind === "conversation") {
        const local = await h.store.getConversation(it.id);
        if (it.deleted) {
          if (local && Number(local.updated) <= it.updated && !h.localOnly(local)) {
            await h.store.deleteConversation(it.id);
            deleted.push(it.id);
          }
          delete kept.sent[it.id];
        } else if (!local || Number(local.updated) < it.updated) {
          const got = await ask("GET", `/api/me/conversations/${encodeURIComponent(it.id)}`);
          // not fetched (asked too often, the network): read from here again next time — the cursor stays before it.
          // Gone meanwhile (404): its tombstone comes later in the list
          if (!got.ok && got.status !== 404) {
            sync.status = failed(got.status);
            if (changed.length || deleted.length) h.changed(changed, deleted);
            return false;
          }
          const c = got.ok ? got.data.conversation : null;
          if (c && c.id === it.id && Array.isArray(c.messages)) {
            await h.store.putConversation(c);
            kept.sent[it.id] = Number(c.updated);
            changed.push(c);
          }
        } else if (Number(local.updated) === it.updated) {
          kept.sent[it.id] = it.updated;
        }
      }
      // read up to here: an exchange cut short goes on from the next
      if (Number(it.seq) > kept.cursor) kept.cursor = Number(it.seq);
    }
    kept.cursor = Math.max(kept.cursor, Number(r.data.cursor) || 0);
    if (!r.data.more) break;
  }
  if (changed.length || deleted.length) h.changed(changed, deleted);
  return true;
}

/** What changed here since it was last sent: sent; what may not be in the account, taken out of it. */
async function push() {
  const h = /** @type {Hooks} */ (hooks);
  for (const c of await h.store.listConversations()) {
    if (c.ephemeral) continue;
    if (h.localOnly(c)) {
      if (kept.sent[c.id] !== undefined) {
        const r = await ask("DELETE", `/api/me/conversations/${encodeURIComponent(c.id)}?updated=${Date.now()}`);
        if (r.ok) delete kept.sent[c.id];
      }
      continue;
    }
    // as it was sent, or too large for the account as it is; or a turn still running in it (sent when it is done)
    if (kept.sent[c.id] === Number(c.updated) || kept.big[c.id] === Number(c.updated) || h.busy?.(c)) continue;
    const r = await ask("PUT", `/api/me/conversations/${encodeURIComponent(c.id)}`, { updated: Number(c.updated), conversation: c });
    if (r.ok) {
      // the account had a newer copy (changed elsewhere since this browser last looked): not this one's — the next
      // exchange fetches it
      if (r.data.stored === false && Number(r.data.updated) > Number(c.updated)) delete kept.sent[c.id];
      else kept.sent[c.id] = Number(c.updated);
      delete kept.big[c.id];
    } else if (r.status === 413) {
      kept.big[c.id] = Number(c.updated);
      h.told("too_large");
    } else if (r.status === 507) {
      sync.status = "quota";
      h.told("quota");
      return;
    } else {
      sync.status = failed(r.status);
      return;
    }
  }
}

/** The settings: the account's when they are newer than this browser's last change, else this browser's sent.  The
 * account has none yet: this browser's, if its person ever set any here. */
async function settings() {
  const h = /** @type {Hooks} */ (hooks);
  const r = await ask("GET", "/api/me/settings");
  if (!r.ok && r.status !== 404) return;
  const theirs = r.ok && r.data.settings ? Number(r.data.updated) || 0 : 0;
  if (theirs > kept.settingsAt) {
    h.applySettings(r.data.settings);
    kept.settingsAt = theirs;
    kept.sig = signature(h.settings());
    return;
  }
  if (!theirs && !kept.settingsAt && h.ownSettings()) kept.settingsAt = Date.now();
  if (kept.settingsAt > theirs) {
    const sent = await ask("PUT", "/api/me/settings", { updated: kept.settingsAt, settings: shareable(h.settings()) });
    if (sent.ok) kept.sig = signature(h.settings());
  }
}

/** The settings as the account would have them, to tell a change of what it keeps from one of this device's own.
 * @param {Record<string, any>} s */
const signature = (s) => JSON.stringify(shareable(s));

/** The settings changed here: sent soon — when what changed is what the account keeps.  @param {Record<string, any>} now */
export function settingsChanged(now) {
  if (!sync.user || signature(now) === kept.sig) return;
  // newer than the account's copy this browser last had, whatever its clock says (another's, ahead of it, made that one)
  kept.settingsAt = Math.max(Date.now(), kept.settingsAt + 1);
  save();
  schedule(1500);
}

/** An exchange now (the person asked for one): its promise. */
export const now = () => run();

/** A conversation deleted here: deleted in the account (a tombstone the person's other browsers follow).
 * @param {string} id */
export async function removed(id) {
  if (!sync.user) return;
  delete kept.big[id];
  if (kept.sent[id] === undefined) return save();
  const r = await ask("DELETE", `/api/me/conversations/${encodeURIComponent(id)}?updated=${Date.now()}`);
  if (r.ok) delete kept.sent[id];
  save();
}

/** Every conversation deleted, here and in the account (a tombstone for each, which the person's other browsers follow):
 * true when the account has done so.  @param {number} at */
export async function removedAll(at) {
  if (!sync.user) return true;
  const r = await ask("DELETE", `/api/me/conversations?updated=${at}`);
  if (r.ok) {
    kept.sent = {};
    kept.big = {};
    save();
  }
  return r.ok;
}

/** Is this conversation in the account (sent, as it is now)?  @param {Conversation} c */
export const inAccount = (c) => kept.sent[c.id] === Number(c.updated);
/** Was it too large for the account?  @param {Conversation} c */
export const tooLarge = (c) => kept.big[c.id] === Number(c.updated);
