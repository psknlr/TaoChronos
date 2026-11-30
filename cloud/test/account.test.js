// The website's sign-in and a person's own data (cloud/site/src/account.js), through the site's handler (site.js):
// the console Worker a plain object that answers as the console does, a person's object a core over node:sqlite.
// Run: node --test cloud/test/

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { sqlStore } from "../../security/test/fakes.js";
import { accountCookies, cleanSettings, DATA_LIMITS, pieces, UserDataCore } from "../site/src/account.js";
import { handle } from "../site/src/site.js";

const PAGE = "https://chat.impf.ai";
const T0 = Date.UTC(2026, 10, 28, 8, 0, 0);
const ALICE = "usr_" + "a".repeat(26);
const BOB = "usr_" + "b".repeat(26);
const TOKEN_A = "A".repeat(43);
const TOKEN_B = "B".repeat(43);
const PAGE_FETCH = { Origin: PAGE, "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors", "CF-Connecting-IP": "203.0.113.9", "User-Agent": "Chrome" };

/** The console Worker, as far as the site asks it: who a session is, and the sign-in's answers with their cookies. */
function consoleWorker({ down = false } = {}) {
  const sessions = new Map([[TOKEN_A, ALICE], [TOKEN_B, BOB]]);
  const seen = [];
  return {
    seen,
    sessions,
    fetch: async (request) => {
      seen.push({ url: request.url, method: request.method, headers: Object.fromEntries(request.headers), body: request.method === "POST" ? await request.text() : null });
      if (down) throw new Error("the console is down");
      const url = new URL(request.url);
      const token = /(?:^|; )__Host-tcs=([^;]*)/.exec(request.headers.get("Cookie") || "")?.[1];
      if (url.pathname === "/auth/me") {
        const user = sessions.get(token);
        return user ? Response.json({ user, address: "a@example.org" }) : Response.json({ error: "session" }, { status: 401 });
      }
      if (url.pathname === "/auth/signout") {
        sessions.delete(token);
        return new Response("{}", { headers: [["Content-Type", "application/json"], ["Set-Cookie", "__Host-tcs=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax"],
          ["Set-Cookie", "tracker=1; Path=/"]] });
      }
      return new Response(JSON.stringify({ next: "session", path: url.pathname }), { status: 200, headers: [["Content-Type", "application/json"],
        ["Set-Cookie", "__Host-tcs=" + "N".repeat(43) + "; Path=/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax"], ["Retry-After", "3"], ["X-Internal", "secret"]] });
    },
  };
}

/** The site with the console bound (or not), the corpus a plain object, each person's data a core of their own. */
function site({ consoleBound = true, down = false, accounts, limits, limit, ownerToken, passKey, guests } = {}) {
  const corpus = [];
  const console_ = consoleWorker({ down });
  const env = {
    ASSETS: { fetch: async () => new Response("<!doctype html>", { headers: { "Content-Type": "text/html; charset=utf-8" } }) },
    CORPUS: { fetch: async (request) => { corpus.push({ url: request.url, headers: Object.fromEntries(request.headers) }); return Response.json({ name: "TaoChronos" }); } },
    ...(consoleBound ? { CONSOLE: console_ } : {}),
    ...(accounts ? { ACCOUNTS: accounts } : {}),
    ...(ownerToken ? { LOG_EXPORT_TOKEN: ownerToken } : {}),
    ...(guests ? { GUESTS: guests } : {}),
  };
  const stores = new Map();
  let t = T0;
  const deps = {
    now: () => t,
    sessions: new Map(),
    ...(limit ? { limit } : {}),
    ...(passKey ? { passKey } : {}),
    userData: (user) => {
      if (!stores.has(user)) stores.set(user, new UserDataCore(sqlStore(), limits || DATA_LIMITS));
      return stores.get(user);
    },
  };
  const call = (path, init = {}) => handle(new Request(`${PAGE}${path}`, init), env, deps);
  return { call, console: console_, corpus, stores, deps, advance: (ms) => { t += ms; } };
}

// the page names the person whose data it asks for (web/js/sync.js): the session's own, here
const NAMED = new Map([[TOKEN_A, ALICE], [TOKEN_B, BOB]]);
const as = (token, extra = {}) => ({ headers: { ...PAGE_FETCH, Cookie: `__Host-tcs=${token}; __Host-tcv=visitor`,
  ...(NAMED.has(token) ? { "X-Tao-User": NAMED.get(token) } : {}), ...extra } });

test("signing in is the console's: the page's own request passed on with what it needs, and the account's cookies alone back", async () => {
  const s = site();
  const res = await s.call("/auth/password/signin", { method: "POST", body: JSON.stringify({ email: "a@example.org", password: "x" }),
    headers: { ...PAGE_FETCH, "Content-Type": "application/json", Cookie: "__Host-tcb=bind; __Host-tcv=visitor; theme=dark", "CF-IPCountry": "SG",
      Authorization: "Bearer nothing-of-the-sites", "X-Forwarded-For": "198.51.100.1" } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { next: "session", path: "/auth/password/signin" });
  const sent = s.console.seen.at(-1);
  assert.equal(sent.url, `${PAGE}/auth/password/signin`); // the host the browser asked (Turnstile is checked against it)
  assert.equal(sent.headers.origin, PAGE);
  assert.equal(sent.headers["sec-fetch-site"], "same-origin");
  assert.equal(sent.headers.cookie, "__Host-tcb=bind"); // not the ledger's visitor, not the page's other cookies
  assert.equal(sent.headers["cf-connecting-ip"], "203.0.113.9");
  assert.equal(sent.headers["cf-ipcountry"], "SG");
  assert.equal(sent.headers.authorization, undefined);
  assert.equal(sent.headers["x-forwarded-for"], undefined);
  assert.match(sent.body, /"password":"x"/);
  // back: the session's cookie, Retry-After, the type — nothing of the console's own
  assert.match(res.headers.get("Set-Cookie"), /^__Host-tcs=N{43}; Path=\/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax$/);
  assert.equal(res.headers.get("Retry-After"), "3");
  assert.equal(res.headers.get("X-Internal"), null);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  // the console's page and organisation are not the site's to pass on (the sentinel, on, answers them as a scanner's)
  const before = s.console.seen.length;
  for (const path of ["/console/org", "/auth/../console/keys", "/", "/index.html", "/console.js", "/auth", "/accounts"]) await s.call(path, as(TOKEN_A));
  assert.equal(s.console.seen.length, before, "none of these reached the console");
  assert.equal(accountCookies("a=1; __Host-tcs=x; __Host-tcb=y; __Host-tcv=z"), "__Host-tcs=x; __Host-tcb=y");
});

test("with the console bound, the corpus is a signed-in person's: 401 to sign in, the session asked once a minute", async () => {
  const s = site({ guests: "off" });
  const none = await s.call("/api/info", { headers: PAGE_FETCH });
  assert.equal(none.status, 401);
  assert.deepEqual(await none.json(), { error: "请先登录", sign_in: true });
  assert.equal((await s.call("/api/info", as("C".repeat(43)))).status, 401, "a session the console does not know");
  assert.equal((await s.call("/api/info", as("short"))).status, 401, "not a session's token: not even asked");
  const asked = s.console.seen.length;
  assert.equal((await s.call("/api/info", as(TOKEN_A))).status, 200);
  assert.equal((await s.call("/api/call", { method: "POST", body: "{}", ...as(TOKEN_A, { "Content-Type": "application/json" }) })).status, 200);
  assert.equal(s.console.seen.length, asked + 1, "the second request within the minute: not asked again");
  assert.equal(s.corpus.at(-1).headers.cookie, undefined, "nothing of the person's reaches the corpus");
  // a sign-out through the site: this instance forgets the session at once
  await s.call("/auth/signout", { method: "POST", body: "{}", ...as(TOKEN_A, { "Content-Type": "application/json" }) });
  assert.equal((await s.call("/api/info", as(TOKEN_A))).status, 401);
  // a session ended elsewhere: within the minute here
  assert.equal((await s.call("/api/info", as(TOKEN_B))).status, 200);
  s.console.sessions.delete(TOKEN_B);
  assert.equal((await s.call("/api/info", as(TOKEN_B))).status, 200, "remembered for the minute");
  s.advance(60_001);
  assert.equal((await s.call("/api/info", as(TOKEN_B))).status, 401);
});

test("a console that cannot be asked is the site's failure (503), not a person signed out; without the console the site is open", async () => {
  const down = site({ down: true });
  const res = await down.call("/api/catalog", as(TOKEN_A));
  assert.equal(res.status, 503);
  assert.equal((await res.json()).accounts, "unavailable");
  assert.equal((await down.call("/auth/me", as(TOKEN_A))).status, 503);
  const open = site({ consoleBound: false });
  assert.equal((await open.call("/api/info", { headers: PAGE_FETCH })).status, 200);
  const me = await open.call("/auth/me", { headers: PAGE_FETCH });
  assert.equal(me.status, 404);
  assert.deepEqual(await me.json(), { error: "accounts_off" });
  assert.equal((await open.call("/api/me/sync", { headers: PAGE_FETCH })).status, 404);
  const off = site({ accounts: "off" });
  assert.equal((await off.call("/api/info", { headers: PAGE_FETCH })).status, 200);
  assert.equal((await off.call("/auth/me", { headers: PAGE_FETCH })).status, 404);
});

const conversation = (id, text, updated) => ({ id, title: text, created: T0, updated, messages: [{ id: "m_1", text, created: T0 }] });
const put = (s, token, id, c, updated = c.updated) => s.call(`/api/me/conversations/${id}`, { method: "PUT", body: JSON.stringify({ updated, conversation: c }),
  ...as(token, { "Content-Type": "application/json" }) });

test("a person's conversations: kept in their own object, the newest of each wins, a deletion a tombstone; nobody else's", async () => {
  const s = site();
  assert.equal((await s.call("/api/me/sync", { headers: PAGE_FETCH })).status, 401);
  const first = conversation("c_one", "桂枝汤主治何证？", T0 + 1000);
  let r = await put(s, TOKEN_A, "c_one", first);
  assert.deepEqual(await r.json(), { stored: true, updated: T0 + 1000 });
  r = await s.call("/api/me/conversations/c_one", as(TOKEN_A));
  assert.deepEqual(await r.json(), { updated: T0 + 1000, conversation: first });
  // an older copy (another browser, behind) changes nothing, and is told what is kept
  r = await put(s, TOKEN_A, "c_one", conversation("c_one", "old", T0 + 500));
  assert.deepEqual(await r.json(), { stored: false, updated: T0 + 1000, deleted: false });
  // the list of what changed after a change: by the object's own count, not by anyone's clock
  r = await s.call("/api/me/sync", as(TOKEN_A));
  const cursor = (await r.json()).cursor;
  assert.equal(cursor, 1);
  await put(s, TOKEN_A, "c_two", conversation("c_two", "second", T0 - 9_000_000)); // a browser whose clock is behind
  r = await s.call(`/api/me/sync?since=${cursor}`, as(TOKEN_A));
  const listed = await r.json();
  assert.deepEqual(listed.items.map((i) => [i.id, i.updated, i.deleted, i.seq]), [["c_two", T0 - 9_000_000, false, 2]]);
  assert.equal(listed.cursor, 2);
  assert.equal(listed.usage.items, 2);
  // deleted: a tombstone the other browsers follow; then nothing to read
  r = await s.call(`/api/me/conversations/c_one?updated=${T0 + 3000}`, { method: "DELETE", ...as(TOKEN_A) });
  assert.deepEqual(await r.json(), { stored: true, updated: T0 + 3000 });
  r = await s.call(`/api/me/sync?since=${listed.cursor}`, as(TOKEN_A));
  assert.deepEqual((await r.json()).items.map((i) => [i.id, i.deleted]), [["c_one", true]]);
  assert.equal((await s.call("/api/me/conversations/c_one", as(TOKEN_A))).status, 404);
  // …unless a newer copy comes after the deletion
  r = await put(s, TOKEN_A, "c_one", conversation("c_one", "again", T0 + 4000));
  assert.equal((await r.json()).stored, true);
  // another person sees none of it
  r = await s.call("/api/me/sync", as(TOKEN_B));
  assert.deepEqual((await r.json()).items, []);
  assert.equal((await s.call("/api/me/conversations/c_two", as(TOKEN_B))).status, 404);
  // every conversation at once (删除全部对话): a tombstone each — but for one changed elsewhere after the deletion's time;
  // the settings stay, and another person's things are not touched
  await put(s, TOKEN_B, "c_bee", conversation("c_bee", "B's", T0 + 1000));
  r = await s.call("/api/me/settings", { method: "PUT", ...as(TOKEN_A, { "Content-Type": "application/json" }),
    body: JSON.stringify({ updated: T0 + 1000, settings: { theme: "dark" } }) });
  assert.equal(r.status, 200);
  r = await s.call(`/api/me/conversations?updated=${T0 + 3500}`, { method: "DELETE", ...as(TOKEN_A) });
  assert.deepEqual(await r.json(), { removed: 1, updated: T0 + 3500 });
  r = await s.call("/api/me/sync", as(TOKEN_A));
  const after = Object.fromEntries((await r.json()).items.map((i) => [i.id, i.deleted]));
  assert.deepEqual(after, { c_one: false, c_two: true, settings: false });
  assert.equal((await s.call("/api/me/conversations/c_bee", as(TOKEN_B))).status, 200);
  for (const bad of ["", "?updated=0", `?updated=${T0 + 10 * 86_400_000}`]) {
    assert.equal((await s.call(`/api/me/conversations${bad}`, { method: "DELETE", ...as(TOKEN_A) })).status, 400, bad);
  }
  assert.equal((await s.call("/api/me/conversations", { method: "PUT", ...as(TOKEN_A) })).status, 405);
});

test("what a person's data may be: a conversation of its own id, a time not far ahead, within the sizes; settings without keys", async () => {
  const s = site({ limits: { ...DATA_LIMITS, maxItem: 2000, maxTotal: 3000, maxItems: 3, chunk: 64 } });
  const c = conversation("c_x", "x", T0);
  assert.equal((await put(s, TOKEN_A, "c_y", c)).status, 400, "another id than the path's");
  assert.equal((await put(s, TOKEN_A, "c_x", c, T0 + 2 * 86_400_000)).status, 400, "a time two days ahead: it would never be overwritten");
  assert.equal((await put(s, TOKEN_A, "c_x", { ...c, messages: "no" })).status, 400);
  assert.equal((await s.call("/api/me/conversations/c_x", { method: "PUT", body: "not json", ...as(TOKEN_A, { "Content-Type": "application/json" }) })).status, 400);
  assert.equal((await s.call("/api/me/conversations/a%2Fb", as(TOKEN_A))).status, 404);
  const big = conversation("c_big", "长".repeat(1000), T0); // 3000 bytes of text: past maxItem
  const r = await put(s, TOKEN_A, "c_big", big);
  assert.equal(r.status, 413);
  // the person's total: past it, 507
  assert.equal((await put(s, TOKEN_A, "c_1", conversation("c_1", "a".repeat(600), T0))).status, 200);
  assert.equal((await put(s, TOKEN_A, "c_2", conversation("c_2", "b".repeat(600), T0))).status, 200);
  assert.equal((await put(s, TOKEN_A, "c_3", conversation("c_3", "c".repeat(600), T0))).status, 507);
  // settings: kept without anything that is a key
  const settings = { provider: "impf", temperature: 0.3, keys: { openai: "sk-secret" }, serverToken: "tok",
    customProviders: [{ id: "x", headers: { "X-Key": "k" }, extra_body: { api_key: "secret-in-body", options: { accessToken: "secret-too", top_k: 2 }, max_tokens: 9 } }] };
  const sr = await s.call("/api/me/settings", { method: "PUT", body: JSON.stringify({ updated: T0, settings }), ...as(TOKEN_A, { "Content-Type": "application/json" }) });
  assert.equal(sr.status, 200);
  const kept = await (await s.call("/api/me/settings", as(TOKEN_A))).json();
  assert.deepEqual(kept, { updated: T0, settings: { provider: "impf", temperature: 0.3,
    customProviders: [{ id: "x", extra_body: { options: { top_k: 2 }, max_tokens: 9 } }] } });
  assert.doesNotMatch(JSON.stringify(kept), /secret|tok"|X-Key/);
  assert.deepEqual(cleanSettings({ apiKey: "k", token: "t", a: 1 }), { a: 1 });
});

test("a value cut in pieces is put back whole, a character's two halves never apart", () => {
  const text = "a😀".repeat(40) + "桂枝汤";
  for (const n of [1, 2, 3, 7, 64]) {
    const p = pieces(text, n);
    assert.equal(p.join(""), text, `pieces of ${n}`);
    for (const piece of p) {
      const first = piece.charCodeAt(0);
      const last = piece.charCodeAt(piece.length - 1);
      assert.ok(!(first >= 0xdc00 && first <= 0xdfff) && !(last >= 0xd800 && last <= 0xdbff), `a character cut in pieces of ${n}`);
    }
  }
  const core = new UserDataCore(sqlStore(), { ...DATA_LIMITS, chunk: 3 });
  core.put("conversation", "c_e", JSON.stringify({ t: text }), T0);
  assert.equal(JSON.parse(core.get("conversation", "c_e").body).t, text);
  // tombstones past their time go
  core.remove("conversation", "c_e", T0 + 1);
  core.prune(T0 + 181 * 86_400_000);
  assert.deepEqual(core.list(0).items, []);
});

test("the site's configuration: sign-in paths reach the Worker, the person's object is declared, Turnstile may load", () => {
  const toml = readFileSync(new URL("../site/wrangler.toml", import.meta.url), "utf-8");
  for (const p of ['"/auth/*"', '"/account"', '"/account/*"']) assert.ok(toml.includes(p), `run_worker_first lacks ${p}`);
  assert.match(toml, /name = "USER_DATA"\nclass_name = "UserData"/);
  assert.match(toml, /tag = "v2"\nnew_sqlite_classes = \["UserData"\]/);
  assert.match(toml, /^ACCOUNTS = "required"$/m);
  const csp = /^CSP = "(.*)"$/m.exec(toml)[1];
  const reported = /^CSP_REPORT_ONLY = "(.*)"$/m.exec(toml)[1];
  assert.match(csp, /script-src [^;]*https:\/\/challenges\.cloudflare\.com/);
  assert.match(reported, /frame-src https:\/\/challenges\.cloudflare\.com/);
  const deploy = readFileSync(new URL("../site/deploy.sh", import.meta.url), "utf-8");
  assert.match(deploy, /binding = \\"CONSOLE\\"|binding = "CONSOLE"/);
});

test("a person's data answers only the person the page names: a session that is now another's is refused (409), never mixed", async () => {
  const s = site();
  assert.equal((await put(s, TOKEN_A, "c_one", conversation("c_one", "Alice's", T0 + 1000))).status, 200);
  // the page still holds Alice's copy; the browser's session is now Bob's (signed in again as someone else)
  const mixed = await s.call("/api/me/conversations/c_one", { method: "PUT",
    body: JSON.stringify({ updated: T0 + 2000, conversation: conversation("c_one", "Alice's, sent with Bob's session", T0 + 2000) }),
    headers: { ...PAGE_FETCH, Cookie: `__Host-tcs=${TOKEN_B}`, "X-Tao-User": ALICE, "Content-Type": "application/json" } });
  assert.equal(mixed.status, 409);
  assert.deepEqual(await mixed.json(), { error: "user", sign_in: true });
  const read = await s.call("/api/me/sync", { headers: { ...PAGE_FETCH, Cookie: `__Host-tcs=${TOKEN_B}`, "X-Tao-User": ALICE } });
  assert.equal(read.status, 409, "nor is Bob's read into Alice's page");
  assert.equal((await s.call("/api/me/sync", { headers: { ...PAGE_FETCH, Cookie: `__Host-tcs=${TOKEN_A}` } })).status, 409, "a page that names nobody");
  // neither account took anything of the other's
  assert.deepEqual((await (await s.call("/api/me/sync", as(TOKEN_B))).json()).items, []);
  assert.equal((await (await s.call("/api/me/conversations/c_one", as(TOKEN_A))).json()).conversation.title, "Alice's");
  // the list of changes is read, never deleted through
  assert.equal((await s.call(`/api/me/sync?updated=${T0 + 5000}`, { method: "DELETE", ...as(TOKEN_A) })).status, 405);
  assert.equal((await s.call("/api/me/conversations/c_one", as(TOKEN_A))).status, 200);
});

test("an address's limit is counted before the console is asked whose a session is", async () => {
  const s = site({ limit: async () => false });
  const asked = s.console.seen.length;
  const r = await s.call("/api/info", as("C".repeat(43)));
  assert.equal(r.status, 429);
  assert.equal(s.console.seen.length, asked, "a made-up session costs the console nothing once the address is over its limit");
  const fine = site({ limit: async () => true });
  assert.equal((await fine.call("/api/info", as(TOKEN_A))).status, 200);
});

test("the owner's check of a deploy passes the sign-in gate with the collector's token — its two paths only", async () => {
  const token = "owner-collector-token-0123456789";
  // (guests off: where guests may ask, the corpus's description answers anyone)
  const s = site({ ownerToken: token, guests: "off" });
  const owner = (extra = {}) => ({ headers: { ...PAGE_FETCH, Authorization: `Bearer ${token}`, ...extra } });
  assert.equal((await s.call("/api/info", owner())).status, 200);
  assert.equal((await s.call("/api/call", { method: "POST", body: "{}", ...owner({ "Content-Type": "application/json" }) })).status, 200);
  // no other path, no other token, and not a person's data
  assert.equal((await s.call("/api/passage?id=x", owner())).status, 401);
  assert.equal((await s.call("/api/info", { headers: { ...PAGE_FETCH, Authorization: "Bearer not-the-owners-token-at-all" } })).status, 401);
  assert.equal((await s.call("/api/me/sync", owner())).status, 401);
  // a site with no collector's token: nothing passes without a session
  assert.equal((await site({ guests: "off" }).call("/api/info", owner())).status, 401);
});

// ------------------------------------------------------------------ a guest's one question (docs/adr/0045-a-guests-first-question.md)
const GUEST = "gst_" + "g".repeat(26);

/** The console's key pair, and a guest's pass (and a person's) as rust/platform/core/src/pass.rs signs them. */
async function passes() {
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const sign = async (words, version, who, until) => {
    const sig = await crypto.subtle.sign("Ed25519", pair.privateKey, new TextEncoder().encode(`${words}|${who}|${until}`));
    return `${version}.${who}.${until}.${Buffer.from(new Uint8Array(sig)).toString("base64url")}`;
  };
  return { key: pair.publicKey, guest: (who, until) => sign("taochronos-guest-pass/v1", "tg1", who, until), person: (who, until) => sign("taochronos-account-pass/v1", "tp1", who, until) };
}

test("a guest's pass opens the corpus for one question — its reads and calls — and nothing else", async () => {
  const p = await passes();
  const s = site({ passKey: async () => p.key });
  const until = Math.floor(T0 / 1000) + 1800;
  const pass = await p.guest(GUEST, until);
  const as_guest = (extra = {}) => ({ headers: { ...PAGE_FETCH, "X-Tao-Guest": pass, ...extra } });
  for (const path of ["/api/info", "/api/catalog", "/api/passage?id=x"]) assert.equal((await s.call(path, as_guest())).status, 200, path);
  assert.equal((await s.call("/api/call", { method: "POST", body: "{}", ...as_guest({ "Content-Type": "application/json" }) })).status, 200);
  assert.equal(s.console.seen.length, 0, "no session was asked of the console");
  assert.equal(s.corpus.at(-1).headers["x-tao-guest"], undefined, "the pass does not reach the corpus");
  // a research run (a queue all share) and a person's own data: never a guest's
  for (const path of ["/api/research", "/api/research/job_1/cancel"]) {
    assert.equal((await s.call(path, { method: "POST", body: "{}", ...as_guest({ "Content-Type": "application/json" }) })).status, 401, path);
  }
  for (const path of ["/api/research/job_1", "/api/session/s_1", "/api/me/sync"]) assert.equal((await s.call(path, as_guest())).status, 401, path);
  // the corpus's description answers anyone where guests may ask (a guest's page starts with it, before it has a pass);
  // nothing else does
  assert.equal((await s.call("/api/info", { headers: PAGE_FETCH })).status, 200);
  assert.equal((await s.call("/api/catalog", { headers: PAGE_FETCH })).status, 401);
  // no guest's pass: past its time, another key's, a person's shown as a guest's, made up
  const other = await passes();
  for (const bad of [await p.guest(GUEST, Math.floor(T0 / 1000) - 1), await other.guest(GUEST, until), await p.person(ALICE, until), "tg1.x.1.y"]) {
    const res = await s.call("/api/catalog", { headers: { ...PAGE_FETCH, "X-Tao-Guest": bad } });
    assert.equal(res.status, 401, bad);
    assert.deepEqual(await res.json(), { error: "请先登录", sign_in: true });
  }
  // guests off here: a guest's pass opens nothing, nor is the description anyone's; the console's key not to be had: the
  // site's failure, not a refusal
  const off = site({ passKey: async () => p.key, guests: "off" });
  assert.equal((await off.call("/api/catalog", as_guest())).status, 401);
  assert.equal((await off.call("/api/info", { headers: PAGE_FETCH })).status, 401);
  const keyless = await site({ passKey: async () => null }).call("/api/catalog", as_guest());
  assert.equal(keyless.status, 503);
  assert.equal((await keyless.json()).accounts, "unavailable");
  // a signed-in person is as before, whatever else the request carries
  assert.equal((await s.call("/api/info", as(TOKEN_A, { "X-Tao-Guest": "made up" }))).status, 200);
});
