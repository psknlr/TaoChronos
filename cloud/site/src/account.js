// 道乃久 · 账户 — the website's sign-in, and the person's own data in the cloud
// (docs/adr/0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md).
//
// The accounts are the console's (console.impf.ai: its Worker and its one identity object, rust/platform/console): the
// same people, the same codes, passwords and passkeys.  The page signs in on its own origin, through the console's own
// API — /auth/… and /account/… are passed on to the console Worker (the service binding CONSOLE) with the browser's
// origin, its fetch metadata, its account cookies (__Host-tcs, the session; __Host-tcb, the browser's binding to a code
// it asked for), its agent and its address, nothing else; what comes back is passed on with the account's cookies
// alone, which are this origin's own (`__Host-`: no Domain, so a session made here is the site's and nobody else's).
//
// When the site has the console, its corpus and the person's data are for a signed-in person only (`ACCOUNTS`,
// "required" unless "off"): a session is asked of the console (GET /auth/me), and this instance remembers the answer
// for a minute — a session ended stops within that minute, and at once on the instance its sign-out passed.  Without
// the binding — a site deployed apart from the platform — nobody signs in, and the site is what it was.
//
// The person's data (/api/me/…): their conversations and their settings, kept in an object of their own (UserData,
// named `user-data:<user>`), which the page synchronises (web/js/sync.js): of each conversation the newest wins
// (`updated`, the page's clock, at most a day ahead of the Worker's), and a deletion leaves a tombstone the person's
// other browsers follow.  What changed is read by the object's own count of changes (`seq`), not by anyone's clock: a
// browser whose clock is behind still has its changes seen.  Their model keys never come here: the page leaves them out, and what looks like one is
// dropped here too.

/** The console's paths the page may use: its sign-in and the person's account — not its page, not /console/. */
export const ACCOUNT_PATH = /^\/(?:auth\/[a-z][a-z/-]{0,60}|account(?:\/[a-z][a-z/-]{0,60})?)$/;
const ME = /^\/api\/me\/(?:(sync)|(settings)|conversations(?:\/([A-Za-z0-9_-]{1,80}))?)$/;
const SESSION = "__Host-tcs";
const KEPT_COOKIES = new Set([SESSION, "__Host-tcb"]);
const FORWARD = ["Content-Type", "Accept", "Origin", "Sec-Fetch-Site", "Sec-Fetch-Mode", "Sec-Fetch-Dest", "User-Agent", "Accept-Language"];
const BACK = ["Content-Type", "Retry-After"];
const MOST_AUTH_BODY = 64 * 1024;
const MINUTE = 60_000;
const DAY = 86_400_000;

export const DATA_LIMITS = {
  // a conversation (its text, its tool results, its pictures) at the most; all of a person's at the most; how many
  maxItem: 8 * 1024 * 1024,
  maxTotal: 256 * 1024 * 1024,
  maxItems: 5000,
  maxSettings: 64 * 1024,
  // a stored value is cut in pieces of this many UTF-16 units (a Durable Object's SQLite takes 2 MB a value)
  chunk: 256 * 1024,
  // a tombstone is kept this long: a browser away longer gets the conversation's absence, not its deletion
  tombstoneDays: 180,
};

/** Sign-in on, for this site: the console bound, and not switched off. */
export function accountsOn(env) {
  return Boolean(env.CONSOLE) && String(env.ACCOUNTS ?? "required").trim().toLowerCase() !== "off";
}

/** The account's own cookies of a Cookie header, and nothing else of it. */
export function accountCookies(header) {
  return String(header || "")
    .split(";")
    .map((p) => p.trim())
    .filter((p) => KEPT_COOKIES.has(p.split("=")[0]))
    .join("; ");
}

function cookie(header, name) {
  for (const part of String(header || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return "";
}

/** /auth/… and /account/…, passed on to the console as the browser asked them (see the module's comment). */
export async function proxy(request, env, url, deps = {}) {
  if (!accountsOn(env)) return json({ error: "accounts_off" }, 404);
  if (!["GET", "POST"].includes(request.method)) return json({ error: "method" }, 405);
  const headers = new Headers();
  for (const h of FORWARD) {
    const v = request.headers.get(h);
    if (v) headers.set(h, v);
  }
  const cookies = accountCookies(request.headers.get("Cookie"));
  if (cookies) headers.set("Cookie", cookies);
  for (const h of ["CF-Connecting-IP", "CF-IPCountry"]) {
    const v = request.headers.get(h);
    if (v) headers.set(h, v);
  }
  let body;
  if (request.method === "POST") {
    if (Number(request.headers.get("Content-Length") || "0") > MOST_AUTH_BODY) return json({ error: "too_large" }, 413);
    body = await request.arrayBuffer();
    if (body.byteLength > MOST_AUTH_BODY) return json({ error: "too_large" }, 413);
  }
  let res;
  try {
    res = await env.CONSOLE.fetch(new Request(`${url.origin}${url.pathname}${url.search}`, { method: request.method, headers, body, redirect: "manual" }));
  } catch (err) {
    console.error("accounts", err?.name || "Error");
    return json({ error: "unavailable" }, 503, { "Retry-After": "10" });
  }
  // a sign-out, or a session changed (a step-up, a password set): what this instance remembered of the session goes
  if (request.method === "POST") await forgetSession(request, deps);
  // The page gets only a display flag. The endpoint independently checks the live session for every operation.
  let responseBody = res.body;
  if (request.method === "GET" && url.pathname === "/auth/me" && res.status === 200) {
    const me = await res.json().catch(() => null);
    if (!me || typeof me !== "object" || Array.isArray(me)) return json({ error: "unavailable" }, 503);
    responseBody = JSON.stringify({ ...me, partnership_access: await partnershipOwner(me, env) });
  }
  const out = new Response(responseBody, { status: res.status });
  for (const h of BACK) if (res.headers.has(h)) out.headers.set(h, res.headers.get(h));
  const set = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [res.headers.get("Set-Cookie")].filter(Boolean);
  for (const c of set) if (/^__Host-tc[sb]=/.test(c)) out.headers.append("Set-Cookie", c);
  out.headers.set("Cache-Control", "no-store");
  return out;
}

async function digest(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Only the console's authenticated address can match. An absent configuration grants access to nobody. */
export async function partnershipOwner(me, env) {
  const address = typeof me?.address === "string" ? me.address.trim().toLowerCase() : "";
  return Boolean(address) && /^usr_[0-9a-z]{26}$/.test(me?.user || "") &&
    (await digest(address)) === env.PARTNERSHIP_OWNER_SHA256;
}

async function forgetSession(request, deps) {
  const token = cookie(request.headers.get("Cookie"), SESSION);
  if (token && deps.sessions) deps.sessions.delete(await digest(token));
}

/**
 * The signed-in person a request's session is: their id, or null (no session, or one the console does not know).
 * Throws when the console cannot be asked: that is the site's failure, not a person signed out.  `deps.sessions`: this
 * instance's memory of the sessions it asked about (digest → {user, tier, until}).
 */
export async function signedIn(request, env, deps = {}) {
  return (await personOf(request, env, deps))?.user ?? null;
}

/** The console's current answer, including admin and step-up status. Never cache privileges. */
export async function liveProfile(request, env) {
  const token = cookie(request.headers.get("Cookie"), SESSION);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const res = await env.CONSOLE.fetch(new Request("https://console.internal/auth/me", { headers: { Cookie: `${SESSION}=${token}`, Accept: "application/json" } }));
  if (res.status === 401) return null;
  if (res.status !== 200) throw new Error(`accounts ${res.status}`);
  const me = await res.json();
  return /^usr_[0-9a-z]{26}$/.test(String(me?.user || "")) ? me : null;
}

/** The same, with the tier the console gives the person (standard, super_vip): {user, tier}, or null. */
export async function personOf(request, env, deps = {}) {
  const token = cookie(request.headers.get("Cookie"), SESSION);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const now = deps.now ? deps.now() : Date.now();
  const key = await digest(token);
  const known = deps.sessions?.get(key);
  if (known && known.until > now) return { user: known.user, tier: known.tier || "standard" };
  const me = await liveProfile(request, env);
  if (!me) {
    deps.sessions?.delete(key);
    return null;
  }
  const tier = me.tier === "super_vip" ? "super_vip" : "standard";
  if (deps.sessions) {
    if (deps.sessions.size > 5000) deps.sessions.clear(); // a bound, not a cache policy: an instance lives minutes
    deps.sessions.set(key, { user: me.user, tier, until: now + MINUTE });
  }
  return { user: me.user, tier };
}

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { ...headers, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

// the words of a field's name that say it may hold a secret (web/js/sync.js has the same)
const SECRET_WORDS = new Set(["key", "apikey", "token", "secret", "auth", "authorization", "bearer", "password", "passwd", "pwd",
  "credential", "credentials", "cookie", "session", "signature"]);

/** May a field of this name hold a secret (api_key, apiKey, X-Api-Key, access_token…; not max_tokens)? */
export function secretish(name) {
  const words = String(name).replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return words.some((w) => SECRET_WORDS.has(w)) || /(api|access|secret|private)key/i.test(String(name));
}

/** A value without its secret-looking fields, at any depth.  @param {any} v */
export function withoutSecrets(v, depth = 0) {
  if (Array.isArray(v)) return depth > 8 ? [] : v.map((x) => withoutSecrets(x, depth + 1));
  if (!v || typeof v !== "object") return v;
  if (depth > 8) return {};
  const out = {};
  for (const [k, x] of Object.entries(v)) if (!secretish(k)) out[k] = withoutSecrets(x, depth + 1);
  return out;
}

/** Settings as they are kept: what the page sent, less anything that is a key (a model's, a server's token, a header,
 * a secret-looking field of an endpoint's extra body). */
export function cleanSettings(s) {
  if (!s || typeof s !== "object" || Array.isArray(s)) return null;
  const out = { ...s };
  for (const k of ["keys", "serverToken", "apiKey", "token"]) delete out[k];
  if (Array.isArray(out.customProviders)) {
    out.customProviders = out.customProviders.map((p) => (p && typeof p === "object"
      ? { ...p, headers: undefined, apiKey: undefined, key: undefined, extra_body: p.extra_body === undefined ? undefined : withoutSecrets(p.extra_body) }
      : p));
  }
  return out;
}

async function bodyText(request, most) {
  if (Number(request.headers.get("Content-Length") || "0") > most) return null;
  const buf = await request.arrayBuffer();
  if (buf.byteLength > most) return null;
  return new TextDecoder("utf-8", { fatal: true }).decode(buf);
}

/** /api/me/…: a signed-in person's own data (see the module's comment).  `store`: their object (UserData), or a core. */
export async function me(request, url, store, cors, now, limits = DATA_LIMITS) {
  const m = url.pathname.match(ME);
  if (!m) return json({ error: `no such endpoint ${request.method} ${url.pathname}` }, 404, cors);
  const [, sync, settings, id] = m;
  const method = request.method;
  if (sync) {
    if (method !== "GET") return json({ error: `no such endpoint ${method} ${url.pathname}` }, 405, cors);
    const since = Number(url.searchParams.get("since") || "0");
    return json(await store.list(Number.isFinite(since) && since > 0 ? since : 0), 200, cors);
  }
  const kind = settings ? "settings" : "conversation";
  const key = settings ? "settings" : id;
  if (!settings && !id) {
    // every conversation at once (删除全部对话): a tombstone each, followed by the person's other browsers
    if (method !== "DELETE") return json({ error: `no such endpoint ${method} ${url.pathname}` }, 405, cors);
    const updated = Number(url.searchParams.get("updated"));
    if (!Number.isSafeInteger(updated) || updated <= 0 || updated > now + DAY) return json({ error: "updated" }, 400, cors);
    return json(await store.removeAll(kind, updated), 200, cors);
  }
  if (method === "GET") {
    const got = await store.get(kind, key);
    if (!got) return json({ error: "not_found" }, 404, cors);
    return new Response(`{"updated":${got.updated},"${settings ? "settings" : "conversation"}":${got.body}}`, {
      status: 200, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  if (method === "PUT") {
    let text;
    try {
      text = await bodyText(request, settings ? limits.maxSettings * 2 : limits.maxItem + 4096);
    } catch {
      return json({ error: "not UTF-8" }, 400, cors);
    }
    if (text === null) return json({ error: "too_large", most: settings ? limits.maxSettings : limits.maxItem }, 413, cors);
    let v;
    try {
      v = JSON.parse(text);
    } catch {
      return json({ error: "json" }, 400, cors);
    }
    const updated = Number(v?.updated);
    if (!Number.isSafeInteger(updated) || updated <= 0 || updated > now + DAY) return json({ error: "updated" }, 400, cors);
    let value;
    if (settings) {
      value = cleanSettings(v.settings);
      if (!value) return json({ error: "settings" }, 400, cors);
    } else {
      value = v.conversation;
      if (!value || typeof value !== "object" || Array.isArray(value) || value.id !== id || !Array.isArray(value.messages)) {
        return json({ error: "conversation" }, 400, cors);
      }
    }
    const out = await store.put(kind, key, JSON.stringify(value), updated);
    if (out.error) return json(out, out.error === "quota" ? 507 : 413, cors);
    return json(out, 200, cors);
  }
  if (method === "DELETE" && !settings) {
    const updated = Number(url.searchParams.get("updated"));
    if (!Number.isSafeInteger(updated) || updated <= 0 || updated > now + DAY) return json({ error: "updated" }, 400, cors);
    return json(await store.remove(kind, key, updated), 200, cors);
  }
  return json({ error: `no such endpoint ${method} ${url.pathname}` }, 405, cors);
}

/** A string cut in pieces of at most `n` UTF-16 units, never between the two halves of a character. */
export function pieces(text, n) {
  const out = [];
  for (let i = 0; i < text.length;) {
    let end = Math.min(i + n, text.length);
    const c = text.charCodeAt(end - 1);
    // a piece that would end on a character's first half ends before it — or, a piece of one unit, after its second
    if (end < text.length && c >= 0xd800 && c <= 0xdbff) end = end - 1 > i ? end - 1 : end + 1;
    out.push(text.slice(i, end));
    i = end;
  }
  return out.length ? out : [""];
}

/**
 * One person's data, over a Durable Object's SQLite (the UserData class; node:sqlite in the tests): items (a kind and
 * an id: a conversation, the settings) with when they were last changed and whether they are deleted, and their
 * values in pieces.  Every method is one synchronous step.
 */
export class UserDataCore {
  constructor(sql, limits = DATA_LIMITS) {
    this.sql = sql;
    this.limits = limits;
    sql.exec("CREATE TABLE IF NOT EXISTS items (kind TEXT NOT NULL, id TEXT NOT NULL, updated INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, "
      + "size INTEGER NOT NULL DEFAULT 0, parts INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (kind, id))");
    sql.exec("CREATE TABLE IF NOT EXISTS parts (kind TEXT NOT NULL, id TEXT NOT NULL, n INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (kind, id, n))");
    sql.exec("CREATE INDEX IF NOT EXISTS items_seq ON items (seq)");
  }

  /** The next change's number: one more than any so far (a deleted tombstone's included). */
  next() {
    return Number(this.sql.exec("SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM items").toArray()[0].n);
  }

  item(kind, id) {
    return this.sql.exec("SELECT * FROM items WHERE kind = ? AND id = ?", kind, id).toArray()[0] || null;
  }

  usage() {
    const r = this.sql.exec("SELECT COALESCE(SUM(size), 0) AS bytes, COUNT(*) AS n FROM items WHERE deleted = 0").toArray()[0];
    return { bytes: Number(r.bytes), items: Number(r.n), most_bytes: this.limits.maxTotal, most_items: this.limits.maxItems };
  }

  /** What changed after change number `since`: at most 1000, in order; `cursor`, the last one's number (the next
   * `since`); `more` when there are others. */
  list(since = 0) {
    const rows = this.sql.exec("SELECT kind, id, updated, deleted, size, seq FROM items WHERE seq > ? ORDER BY seq LIMIT 1001", since).toArray();
    const more = rows.length > 1000;
    const items = rows.slice(0, 1000).map((r) => ({ kind: r.kind, id: r.id, updated: Number(r.updated), deleted: Number(r.deleted) === 1,
      size: Number(r.size), seq: Number(r.seq) }));
    return { items, cursor: items.length ? items[items.length - 1].seq : since, more, usage: this.usage() };
  }

  /** {updated, body} of a kept item, or null (none, or deleted). */
  get(kind, id) {
    const it = this.item(kind, id);
    if (!it || Number(it.deleted) === 1) return null;
    const parts = this.sql.exec("SELECT data FROM parts WHERE kind = ? AND id = ? ORDER BY n", kind, id).toArray();
    return { updated: Number(it.updated), body: parts.map((p) => p.data).join("") };
  }

  /** An item's value, if it is newer than the one kept: {stored, updated} — or {error: too_large | quota}. */
  put(kind, id, body, updated) {
    const it = this.item(kind, id);
    if (it && Number(it.updated) >= updated) return { stored: false, updated: Number(it.updated), deleted: Number(it.deleted) === 1 };
    const size = new TextEncoder().encode(body).length;
    if (size > this.limits.maxItem) return { error: "too_large", most: this.limits.maxItem };
    const use = this.usage();
    const had = it && Number(it.deleted) === 0 ? Number(it.size) : 0;
    if (use.bytes - had + size > this.limits.maxTotal || (!had && use.items >= this.limits.maxItems)) return { error: "quota", usage: use };
    const chunks = pieces(body, this.limits.chunk);
    this.sql.exec("DELETE FROM parts WHERE kind = ? AND id = ?", kind, id);
    chunks.forEach((data, n) => this.sql.exec("INSERT INTO parts (kind, id, n, data) VALUES (?, ?, ?, ?)", kind, id, n, data));
    const seq = this.next();
    this.sql.exec("INSERT INTO items (kind, id, updated, deleted, size, parts, seq) VALUES (?, ?, ?, 0, ?, ?, ?) "
      + "ON CONFLICT(kind, id) DO UPDATE SET updated = excluded.updated, deleted = 0, size = excluded.size, parts = excluded.parts, seq = excluded.seq",
    kind, id, updated, size, chunks.length, seq);
    return { stored: true, updated };
  }

  /** An item deleted, if the deletion is newer than what is kept: a tombstone stays (its id, its time). */
  remove(kind, id, updated) {
    const it = this.item(kind, id);
    if (it && Number(it.updated) >= updated) return { stored: false, updated: Number(it.updated), deleted: Number(it.deleted) === 1 };
    this.sql.exec("DELETE FROM parts WHERE kind = ? AND id = ?", kind, id);
    const seq = this.next();
    this.sql.exec("INSERT INTO items (kind, id, updated, deleted, size, parts, seq) VALUES (?, ?, ?, 1, 0, 0, ?) "
      + "ON CONFLICT(kind, id) DO UPDATE SET updated = excluded.updated, deleted = 1, size = 0, parts = 0, seq = excluded.seq", kind, id, updated, seq);
    return { stored: true, updated };
  }

  /** Every item of a kind deleted that was last changed before `updated` (a later change, made elsewhere since, stays). */
  removeAll(kind, updated) {
    const ids = this.sql.exec("SELECT id FROM items WHERE kind = ? AND deleted = 0 AND updated < ?", kind, updated).toArray().map((r) => String(r.id));
    for (const id of ids) this.remove(kind, id, updated);
    return { removed: ids.length, updated };
  }

  /** Tombstones past their time. */
  prune(now) {
    this.sql.exec("DELETE FROM items WHERE deleted = 1 AND updated < ?", now - this.limits.tombstoneDays * DAY);
  }
}
