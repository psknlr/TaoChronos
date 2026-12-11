// A signed-in person's questions a day and their invitations (relay/src/questions.js), on an in-memory SQLite
// (node:sqlite): docs/adr/0049-questions-a-day-and-invitations.md, docs/adr/0050-lasting-invitation-questions-and-qr.md.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { CODE, newCode, nextDay, personKey, QuestionBookCore, questionsApi, questionsConfig } from "../src/questions.js";

/** The Durable Object SQL API's shape over node:sqlite. */
function sqlStore() {
  const db = new DatabaseSync(":memory:");
  return {
    exec(query, ...params) {
      const stmt = db.prepare(query);
      const rows = /^\s*select|returning/i.test(query) ? stmt.all(...params) : (stmt.run(...params), []);
      return { toArray: () => rows, one: () => rows[0] };
    },
  };
}

const CFG = questionsConfig({});
const DAY = 86_400_000;
const A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"; // people as the book knows them (personKey)
const B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const C = "cccccccccccccccccccccccccccccccc";
const D = "dddddddddddddddddddddddddddddddd";
const Q = (n) => `t${String(n).padStart(24, "0")}`;

test("the rules as the deploy sets them; odd numbers keep their defaults", () => {
  assert.deepEqual(questionsConfig({}), { perDay: 3, perInvite: 10, welcome: 10, newDays: 7 });
  assert.deepEqual(questionsConfig({ QUESTIONS_PER_DAY: "10", INVITE_QUESTIONS: "2", WELCOME_QUESTIONS: "4", INVITE_NEW_DAYS: "30" }),
    { perDay: 10, perInvite: 2, welcome: 4, newDays: 30 });
  assert.deepEqual(questionsConfig({ QUESTIONS_PER_DAY: "0", WELCOME_QUESTIONS: "0" }), { perDay: 0, perInvite: 10, welcome: 0, newDays: 7 });
  assert.deepEqual(questionsConfig({ QUESTIONS_PER_DAY: "-1", INVITE_QUESTIONS: "x", WELCOME_QUESTIONS: "", INVITE_NEW_DAYS: "1.5" }),
    { perDay: 3, perInvite: 10, welcome: 10, newDays: 7 });
  assert.equal(nextDay(Date.UTC(2026, 11, 31, 23, 59)), Date.UTC(2027, 0, 1));
});

test("codes: eight letters that cannot be mistaken, evenly drawn; a person keeps theirs", () => {
  for (let i = 0; i < 200; i++) assert.match(newCode(), CODE);
  const book = new QuestionBookCore(sqlStore());
  const now = Date.UTC(2026, 11, 9);
  const a = book.code(A, now);
  assert.match(a, CODE);
  assert.equal(book.code(A, now + DAY), a);
  assert.notEqual(book.code(B, now), a);
  // a code drawn that is already someone's is drawn again
  let n = 0;
  const fixed = [new Uint8Array(16).fill(0), new Uint8Array(16).fill(0), new Uint8Array(16).fill(1)];
  const again = new QuestionBookCore(sqlStore(), { random: () => fixed[Math.min(n++, 2)] });
  assert.equal(again.code(A, now), "22222222");
  assert.equal(again.code(B, now), "33333333");
});

test("three free questions a day; the same question is counted once; a refund gives one back; a new day has three again", () => {
  const book = new QuestionBookCore(sqlStore());
  let now = Date.UTC(2026, 11, 9, 8);
  for (let i = 1; i <= 3; i++) {
    const got = book.admit(A, Q(i), now, CFG);
    assert.deepEqual([got.ok, got.counted, got.view.left], [true, true, 3 - i]);
    assert.equal(book.admit(A, Q(i), now, CFG).counted, false, "a later call of the same question");
  }
  const refused = book.admit(A, Q(4), now, CFG);
  assert.deepEqual([refused.ok, refused.view.left, refused.retry], [false, 0, 16 * 3600]);
  book.refund(A, "2026-12-09", Q(3));
  assert.equal(book.view(A, now, CFG).left, 1);
  assert.equal(book.admit(A, Q(4), now, CFG).ok, true);
  now = Date.UTC(2026, 11, 10, 0, 0, 1);
  const view = book.view(A, now, CFG);
  assert.deepEqual([view.left, view.free_left, view.used, view.day], [3, 3, 0, "2026-12-10"]);
  // a question asked yesterday and again today is today's question too
  assert.equal(book.admit(A, Q(1), now, CFG).counted, true);
});

test("each invitation accepted gives the inviter ten extra questions and the new friend ten; used after the free ones; they never expire", () => {
  const book = new QuestionBookCore(sqlStore());
  const now = Date.UTC(2026, 11, 9, 8);
  const code = book.code(A, now);
  assert.deepEqual(book.claim(B, code, now - DAY, now, CFG), { ok: true, welcome: 10, per_invite: 10 });
  assert.deepEqual(book.claim(C, code.toUpperCase().toLowerCase(), now - 6 * DAY, now, CFG), { ok: true, welcome: 10, per_invite: 10 });
  let v = book.view(A, now, CFG);
  assert.deepEqual([v.invited, v.welcomed, v.bonus, v.bonus_left, v.left, v.per_invite, v.welcome], [2, false, 20, 20, 23, 10, 10]);
  assert.equal("month_ends" in v, false, "nothing ends with the month");
  for (let i = 1; i <= 23; i++) assert.equal(book.admit(A, Q(i), now, CFG).ok, true, `question ${i}`);
  const refused = book.admit(A, Q(24), now, CFG);
  assert.deepEqual([refused.ok, refused.retry], [false, 16 * 3600]);
  v = book.view(A, now, CFG);
  assert.deepEqual([v.free_left, v.bonus_left, v.used], [0, 0, 23]);
  // the next day: the three free again, nothing left of the twenty
  assert.deepEqual(Object.values((({ free_left, bonus_left, left }) => ({ free_left, bonus_left, left }))(book.view(A, now + DAY, CFG))), [3, 0, 3]);

  // the new friend: ten extra of their own, after their three free
  const b = book.view(B, now, CFG);
  assert.deepEqual([b.welcomed, b.invited, b.bonus, b.bonus_left, b.left], [true, 0, 10, 10, 13]);

  // what is not used is kept: the next month, the next year, after the book's daily clean-up
  const book2 = new QuestionBookCore(sqlStore());
  const code2 = book2.code(A, now);
  book2.claim(B, code2, now, now, CFG);
  for (let i = 1; i <= 5; i++) book2.admit(A, Q(i), now, CFG); // three free, two extra
  for (let i = 1; i <= 4; i++) book2.admit(B, Q(i), now, CFG); // three free, one extra
  const later = Date.UTC(2027, 6, 1, 0, 1);
  book2.admit(D, Q(1), later, CFG); // the clean-up runs
  assert.equal(book2.count("SELECT COUNT(*) AS n FROM asked WHERE extra = 0"), 1, "the free questions of days past go");
  assert.deepEqual([book2.view(A, later, CFG).bonus_left, book2.view(A, later, CFG).left], [8, 11]);
  assert.deepEqual([book2.view(B, later, CFG).bonus_left, book2.view(B, later, CFG).left], [9, 12]);
  assert.equal(book2.view(A, later, CFG).invited, 1);
  // an extra question given back (no answer came) is there again
  book2.refund(A, "2026-12-09", Q(5));
  assert.equal(book2.view(A, later, CFG).bonus_left, 9);
  // the rules as they stand now count: an invitation accepted before is worth what one is worth today
  assert.equal(book2.view(B, later, { ...CFG, welcome: 0 }).bonus, 0);
});

test("an invitation is refused: an unknown code, your own, a second one, an account older than a week", () => {
  const book = new QuestionBookCore(sqlStore());
  const now = Date.UTC(2026, 11, 9, 8);
  const code = book.code(A, now);
  assert.deepEqual(book.claim(B, "zzzzzzzz", now, now, CFG), { ok: false, error: "unknown_code" });
  assert.deepEqual(book.claim(B, "not-a-code", now, now, CFG), { ok: false, error: "unknown_code" });
  assert.deepEqual(book.claim(A, code, now, now, CFG), { ok: false, error: "self" });
  assert.deepEqual(book.claim(B, code, now - 7 * DAY - 1, now, CFG), { ok: false, error: "not_new" });
  assert.deepEqual(book.claim(B, code, Number.NaN, now, CFG), { ok: false, error: "not_new" });
  assert.deepEqual(book.claim(B, code, now - 7 * DAY, now, CFG).ok, true);
  assert.deepEqual(book.claim(B, code, now, now, CFG), { ok: false, error: "already" });
  assert.deepEqual(book.claim(B, book.code(C, now), now, now, CFG), { ok: false, error: "already" }, "one invitation an account, ever");
  assert.equal(book.view(A, now, CFG).invited, 1);
  assert.equal(book.view(C, now, CFG).invited, 0);
});

test("a super VIP asks without a limit, and still invites; told standard again, they are counted", () => {
  const book = new QuestionBookCore(sqlStore());
  const now = Date.UTC(2026, 11, 9, 8);
  book.setTier(A, "super_vip", now);
  for (let i = 1; i <= 20; i++) assert.deepEqual([book.admit(A, Q(i), now, CFG).ok, book.admit(A, Q(i), now, CFG).counted], [true, false]);
  const v = book.view(A, now, CFG);
  assert.deepEqual([v.unlimited, v.left, v.per_day], [true, null, null]);
  book.claim(B, book.code(A, now), now, now, CFG);
  assert.equal(book.view(A, now, CFG).invited, 1);
  book.setTier(A, "standard", now);
  assert.equal(book.view(A, now, CFG).left, 13);
  book.setTier(D, "anything else", now);
  assert.equal(book.view(D, now, CFG).unlimited, false);
  // QUESTIONS_PER_DAY 0: nobody is counted
  assert.equal(book.view(D, now, { ...CFG, perDay: 0 }).unlimited, true);
});

test("the free questions of days past go after a week, once a day; a question given back after midnight still finds its row", () => {
  const book = new QuestionBookCore(sqlStore());
  const then = Date.UTC(2026, 8, 1, 23, 59);
  book.admit(A, Q(1), then, CFG);
  book.admit(B, Q(1), then + 2 * 60_000, CFG);
  book.refund(A, "2026-09-01", Q(1));
  assert.equal(book.count("SELECT COUNT(*) AS n FROM asked WHERE person = ?", A), 0);
  book.admit(A, Q(2), then, CFG);
  book.admit(C, Q(1), then + 7 * DAY, CFG);
  assert.equal(book.count("SELECT COUNT(*) AS n FROM asked"), 3, "not a week yet");
  book.admit(D, Q(1), then + 8 * DAY, CFG);
  assert.equal(book.count("SELECT COUNT(*) AS n FROM asked"), 2);
});

test("the site's Worker's API: a person's state with their code, an invitation accepted; nothing else", async () => {
  const book = new QuestionBookCore(sqlStore());
  const now = Date.UTC(2026, 11, 9, 8);
  const call = async (path, body, method = "POST") => {
    const res = await questionsApi(new Request(`https://do${path}`, { method, body: method === "POST" ? JSON.stringify(body) : undefined }), book, CFG, now);
    return [res.status, await res.json()];
  };
  const ALICE = "usr_" + "a".repeat(26);
  const BOB = "usr_" + "b".repeat(26);
  const [s1, mine] = await call("/status", { user: ALICE, tier: "standard" });
  assert.equal(s1, 200);
  assert.match(mine.code, CODE);
  assert.deepEqual([mine.left, mine.per_day, mine.per_invite, mine.welcome, mine.new_days, mine.unlimited], [3, 3, 10, 10, 7, false]);
  assert.deepEqual(await call("/claim", { user: BOB, code: mine.code.toUpperCase(), created: now - DAY }), [200, { ok: true, welcome: 10, per_invite: 10 }]);
  assert.equal((await call("/status", { user: ALICE }))[1].left, 13);
  assert.deepEqual(((s) => [s.left, s.welcomed])((await call("/status", { user: BOB }))[1]), [13, true]);
  assert.equal((await call("/status", { user: ALICE, tier: "super_vip" }))[1].unlimited, true);
  // the person is kept by a digest of their id, never by it
  assert.equal(book.count("SELECT COUNT(*) AS n FROM codes WHERE person = ?", ALICE), 0);
  assert.equal(book.count("SELECT COUNT(*) AS n FROM codes WHERE person = ?", await personKey(ALICE)), 1);
  assert.deepEqual(await call("/status", { user: "someone" }), [400, { error: "user" }]);
  assert.deepEqual(await call("/admit", { user: ALICE }), [404, { error: "not_found" }]);
  assert.equal((await call("/status", null, "GET"))[0], 405);
});
