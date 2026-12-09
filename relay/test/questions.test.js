// A signed-in person's questions a day and their invitations (relay/src/questions.js), on an in-memory SQLite
// (node:sqlite): docs/adr/0049-questions-a-day-and-invitations.md.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { CODE, monthEnd, newCode, nextDay, personKey, QuestionBookCore, questionsApi, questionsConfig } from "../src/questions.js";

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
  assert.deepEqual(questionsConfig({}), { perDay: 3, perInvite: 5, newDays: 7 });
  assert.deepEqual(questionsConfig({ QUESTIONS_PER_DAY: "10", INVITE_QUESTIONS: "2", INVITE_NEW_DAYS: "30" }), { perDay: 10, perInvite: 2, newDays: 30 });
  assert.deepEqual(questionsConfig({ QUESTIONS_PER_DAY: "0" }).perDay, 0);
  assert.deepEqual(questionsConfig({ QUESTIONS_PER_DAY: "-1", INVITE_QUESTIONS: "x", INVITE_NEW_DAYS: "1.5" }), { perDay: 3, perInvite: 5, newDays: 7 });
  assert.equal(nextDay(Date.UTC(2026, 11, 31, 23, 59)), Date.UTC(2027, 0, 1));
  assert.equal(monthEnd(Date.UTC(2026, 11, 9)), Date.UTC(2027, 0, 1));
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

test("each invitation accepted adds five questions for its month, adding up; used after the free ones; gone when the month ends", () => {
  const book = new QuestionBookCore(sqlStore());
  const now = Date.UTC(2026, 11, 9, 8);
  const code = book.code(A, now);
  assert.deepEqual(book.claim(B, code, now - DAY, now, CFG), { ok: true, month: "2026-12" });
  assert.deepEqual(book.claim(C, code.toUpperCase().toLowerCase(), now - 6 * DAY, now, CFG), { ok: true, month: "2026-12" });
  let v = book.view(A, now, CFG);
  assert.deepEqual([v.invited, v.invited_total, v.bonus, v.bonus_left, v.left], [2, 2, 10, 10, 13]);
  for (let i = 1; i <= 13; i++) assert.equal(book.admit(A, Q(i), now, CFG).ok, true, `question ${i}`);
  assert.equal(book.admit(A, Q(14), now, CFG).ok, false);
  v = book.view(A, now, CFG);
  assert.deepEqual([v.free_left, v.bonus_left, v.used], [0, 0, 13]);
  // the next day: the three free again, nothing left of the month's ten
  const next = book.view(A, now + DAY, CFG);
  assert.deepEqual([next.free_left, next.bonus_left, next.left], [3, 0, 3]);
  // what was not used carries over to the month's other days, not to the next month
  const book2 = new QuestionBookCore(sqlStore());
  const code2 = book2.code(A, now);
  book2.claim(B, code2, now, now, CFG);
  book2.admit(A, Q(1), now, CFG);
  assert.deepEqual([book2.view(A, Date.UTC(2026, 11, 31, 23), CFG).left, book2.view(A, Date.UTC(2027, 0, 1, 0, 1), CFG).left], [8, 3]);
  assert.equal(book2.view(A, Date.UTC(2027, 0, 1, 0, 1), CFG).invited, 0);
  assert.equal(book2.view(A, Date.UTC(2027, 0, 1, 0, 1), CFG).invited_total, 1);
  // the invited person gets nothing more themselves
  assert.equal(book2.view(B, now, CFG).left, 3);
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
  assert.equal(book.view(A, now, CFG).left, 8);
  book.setTier(D, "anything else", now);
  assert.equal(book.view(D, now, CFG).unlimited, false);
  // QUESTIONS_PER_DAY 0: nobody is counted
  assert.equal(book.view(D, now, { ...CFG, perDay: 0 }).unlimited, true);
});

test("the questions of months past go, once a day", () => {
  const book = new QuestionBookCore(sqlStore());
  const then = Date.UTC(2026, 8, 1, 8);
  book.admit(A, Q(1), then, CFG);
  const later = then + 71 * DAY;
  book.admit(B, Q(1), later, CFG);
  assert.equal(book.count("SELECT COUNT(*) AS n FROM asked"), 1);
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
  assert.deepEqual([mine.left, mine.per_day, mine.per_invite, mine.new_days, mine.unlimited], [3, 3, 5, 7, false]);
  assert.deepEqual(await call("/claim", { user: BOB, code: mine.code.toUpperCase(), created: now - DAY }), [200, { ok: true, month: "2026-12" }]);
  assert.equal((await call("/status", { user: ALICE }))[1].left, 8);
  assert.equal((await call("/status", { user: ALICE, tier: "super_vip" }))[1].unlimited, true);
  // the person is kept by a digest of their id, never by it
  assert.equal(book.count("SELECT COUNT(*) AS n FROM codes WHERE person = ?", ALICE), 0);
  assert.equal(book.count("SELECT COUNT(*) AS n FROM codes WHERE person = ?", await personKey(ALICE)), 1);
  assert.deepEqual(await call("/status", { user: "someone" }), [400, { error: "user" }]);
  assert.deepEqual(await call("/admit", { user: ALICE }), [404, { error: "not_found" }]);
  assert.equal((await call("/status", null, "GET"))[0], 405);
});
