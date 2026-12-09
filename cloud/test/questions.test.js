// The site's /api/questions and /api/questions/claim (cloud/site/src/questions.js) over the relay's question book
// (relay/src/questions.js), a console that knows two sessions, and the site's own handler:
// docs/adr/0049-questions-a-day-and-invitations.md.
import assert from "node:assert/strict";
import test from "node:test";

import { QuestionBookCore, questionsApi, questionsConfig } from "../../relay/src/questions.js";
import { sqlStore } from "../../security/test/fakes.js";
import { handle } from "../site/src/site.js";

const PAGE = "https://chat.impf.ai";
const T0 = Date.UTC(2026, 11, 9, 8, 0, 0);
const DAY = 86_400_000;
const ALICE = "usr_" + "a".repeat(26);
const BOB = "usr_" + "b".repeat(26);
const CAROL = "usr_" + "c".repeat(26);
const TOKENS = { [ALICE]: "A".repeat(43), [BOB]: "B".repeat(43), [CAROL]: "C".repeat(43) };
const PAGE_FETCH = { "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors", "CF-Connecting-IP": "203.0.113.9", "User-Agent": "Chrome" };

/** The console, as far as the site asks it: who a session is (with their tier), and the person's overview. */
function consoleWorker({ created = {}, tiers = {}, down = false } = {}) {
  const byToken = new Map(Object.entries(TOKENS).map(([user, token]) => [token, user]));
  const seen = [];
  return {
    seen,
    fetch: async (request) => {
      const url = new URL(request.url);
      seen.push(url.pathname);
      if (down) throw new Error("the console is down");
      const user = byToken.get(/(?:^|; )__Host-tcs=([^;]*)/.exec(request.headers.get("Cookie") || "")?.[1]);
      if (!user) return Response.json({ error: "session" }, { status: 401 });
      if (url.pathname === "/auth/me") return Response.json({ user, address: `${user}@example.org`, tier: tiers[user] || "standard" });
      if (url.pathname === "/account") return Response.json({ user: { id: user, address: "x@example.org", created: created[user] ?? T0 - 30 * DAY } });
      return Response.json({ error: "not_found" }, { status: 404 });
    },
  };
}

function site({ bound = true, accounts, ...opts } = {}) {
  const console_ = consoleWorker(opts);
  const book = new QuestionBookCore(sqlStore());
  let t = T0;
  const env = { ASSETS: { fetch: async () => new Response("<!doctype html>") }, CONSOLE: console_, ...(accounts ? { ACCOUNTS: accounts } : {}) };
  const deps = {
    now: () => t,
    sessions: new Map(),
    // the relay's object, bound by its class: its fetch, as index.js QuestionBook answers it
    ...(bound ? { questions: () => ({ fetch: (url, init) => questionsApi(new Request(url, init), book, questionsConfig({}), t) }) } : {}),
  };
  const call = (user, path, init = {}) => handle(new Request(`${PAGE}${path}`, { ...init, headers: { ...PAGE_FETCH,
    ...(user ? { Cookie: `__Host-tcs=${TOKENS[user]}; other=1` } : {}), ...(init.headers || {}) } }), env, deps);
  const status = async (user) => {
    const res = await call(user, "/api/questions");
    return [res.status, await res.json()];
  };
  const claim = async (user, code, headers = { Origin: PAGE }) => {
    const res = await call(user, "/api/questions/claim", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify({ code }) });
    return [res.status, await res.json()];
  };
  return { call, status, claim, book, console: console_, advance: (ms) => { t += ms; } };
}

test("a signed-in person reads where they stand today, with their invitation link; signed out, they are told to sign in", async () => {
  const s = site();
  const [code, mine] = await s.status(ALICE);
  assert.equal(code, 200);
  assert.deepEqual([mine.unlimited, mine.per_day, mine.free_left, mine.left, mine.per_invite, mine.welcome, mine.new_days, mine.invited, mine.welcomed],
    [false, 3, 3, 3, 10, 10, 7, 0, false]);
  assert.match(mine.code, /^[2-9a-hjkmnp-z]{8}$/);
  assert.equal(mine.link, `${PAGE}/?invite=${mine.code}`);
  assert.equal(mine.resets, Date.UTC(2026, 11, 10));
  assert.equal((await s.status(ALICE))[1].code, mine.code, "the same code each time");
  assert.deepEqual(await s.status(null), [401, { error: "sign_in" }]);
});

test("a new account accepts an invitation once; the inviter has ten extra questions for each, the new friend ten; none expire", async () => {
  const s = site({ created: { [BOB]: T0 - 2 * DAY, [CAROL]: T0 - 6 * DAY } });
  const { code } = (await s.status(ALICE))[1];
  assert.deepEqual(await s.claim(BOB, code), [200, { ok: true, welcome: 10, per_invite: 10 }]);
  assert.deepEqual(await s.claim(BOB, code), [200, { ok: false, error: "already" }]);
  assert.deepEqual(await s.claim(CAROL, code.toUpperCase()), [200, { ok: true, welcome: 10, per_invite: 10 }]);
  const [, after] = await s.status(ALICE);
  assert.deepEqual([after.invited, after.bonus, after.bonus_left, after.left], [2, 20, 20, 23]);
  const [, bob] = await s.status(BOB);
  assert.deepEqual([bob.welcomed, bob.bonus, bob.left], [true, 10, 13]);
  // a month on, nothing has gone
  s.advance(40 * DAY);
  assert.deepEqual(((v) => [v.bonus_left, v.left])((await s.status(ALICE))[1]), [20, 23]);
  assert.ok(s.console.seen.includes("/account"), "when the account was made is the console's word");
});

test("an invitation refused: your own, an account older than a week, an unknown or malformed code", async () => {
  const s = site({ created: { [BOB]: T0 - 8 * DAY } });
  const { code } = (await s.status(ALICE))[1];
  assert.deepEqual(await s.claim(ALICE, code), [200, { ok: false, error: "self" }]);
  assert.deepEqual(await s.claim(BOB, code), [200, { ok: false, error: "not_new" }]);
  assert.deepEqual(await s.claim(CAROL, "zzzzzzzz"), [200, { ok: false, error: "unknown_code" }]);
  assert.deepEqual(await s.claim(CAROL, "<script>"), [200, { ok: false, error: "unknown_code" }]);
  assert.deepEqual(await s.claim(null, code), [401, { error: "sign_in" }]);
});

test("an invitation is accepted by this site's own page only, and by POST", async () => {
  const s = site();
  const { code } = (await s.status(ALICE))[1];
  assert.equal((await s.claim(BOB, code, { Origin: "https://psknlr.github.io" }))[0], 403);
  assert.deepEqual(await s.claim(BOB, code, {}), [403, { error: "origin" }]);
  assert.equal((await s.call(BOB, "/api/questions/claim")).status, 405);
  assert.equal((await s.call(BOB, "/api/questions", { method: "POST", headers: { Origin: PAGE }, body: "{}" })).status, 405);
  assert.equal((await s.status(ALICE))[1].invited, 0, "nothing accepted");
});

test("a super VIP reads no limit; the tier is the console's, told each time the page reads", async () => {
  const s = site({ tiers: { [ALICE]: "super_vip" } });
  const [, v] = await s.status(ALICE);
  assert.deepEqual([v.unlimited, v.left, v.per_day], [true, null, null]);
  assert.match(v.link, /\?invite=/);
});

test("without the relay's object bound, or with sign-in off, there are none; a console that cannot be asked is a 503", async () => {
  assert.deepEqual(await site({ bound: false }).status(ALICE), [404, { error: "questions_off" }]);
  assert.deepEqual(await site({ accounts: "off" }).status(ALICE), [404, { error: "questions_off" }]);
  const down = site({ down: true });
  const [code, body] = await down.status(ALICE);
  assert.deepEqual([code, body.error], [503, "unavailable"]);
});
