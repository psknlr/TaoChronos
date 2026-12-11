// The questions a signed-in person may ask the default service a day, and the invitations that add to them
// (docs/adr/0049-questions-a-day-and-invitations.md, docs/adr/0050-lasting-invitation-questions-and-qr.md).
//
//  - A free person (any tier but super_vip) asks QUESTIONS_PER_DAY questions a UTC day (3).  A question is a turn of
//    the page (X-Tao-Turn): its tool rounds, and a call asked again after a failure, are the same question that day.
//  - A person has an invitation code of their own, made the first time they ask for it (the page shows it as a link and
//    as a QR code of the link).  Each person new to the site (their account made at most INVITE_NEW_DAYS days before)
//    who accepts it gives the one who invited them INVITE_QUESTIONS extra questions (10), and themselves
//    WELCOME_QUESTIONS (10).  Extra questions never expire: they are asked once the day's free questions are spent, on
//    any day, and add up with each invitation.  An account accepts one invitation, ever, and never its own.
//  - A super VIP (the console's tier, told by the site's Worker when the page reads its state) asks without a limit.
//  - A question the model service never answered (refused, unreachable, timed out before its first byte) is given back.
//
// One object holds it all (index.js: QuestionBook, named "questions"), so that a code, an invitation and the day's
// count each change in one transaction.  A person is kept by a digest of their account id (personKey), never by the id
// itself, as the relay's other counters are; the codes are random and say nothing of whose they are.  Plain class
// over a `sql` object with the Durable Object SQL API's shape (state.js), so that it runs under Node in tests.

import { day } from "./state.js";

/** A code: 8 letters and digits that cannot be mistaken for each other (no 0/o, 1/l/i). */
const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
export const CODE = /^[2-9a-hjkmnp-z]{8}$/;
export const USER = /^usr_[0-9a-z]{26}$/;
/** A question's id, as the relay names it (relay.js: questionOf): t… for a turn the page named, q… for one it did not. */
export const QUESTION = /^[tq][0-9a-f]{8,40}$/;
const DAY_MS = 86_400_000;
// a free question counts only on its day: a week of them is kept (a question begun before midnight and given back
// after it still finds its row).  A question an extra one paid for is kept as long as the book: what is left of the
// extra questions, which never expire, is what was given less what was asked
const KEEP_DAYS = 7;

export const month = (now) => new Date(now).toISOString().slice(0, 7);
/** The next UTC midnight, when the day's free questions are there again (ms). */
export const nextDay = (now) => {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
};

/** The rules as the deploy sets them (wrangler.toml [vars]); a missing or odd number keeps its default.  perDay 0: off. */
export function questionsConfig(env = {}) {
  const num = (name, fallback, most) => {
    const v = Number(String(env[name] ?? "").trim());
    return String(env[name] ?? "").trim() !== "" && Number.isInteger(v) && v >= 0 && v <= most ? v : fallback;
  };
  return {
    perDay: num("QUESTIONS_PER_DAY", 3, 10000),
    perInvite: num("INVITE_QUESTIONS", 10, 10000),
    welcome: num("WELCOME_QUESTIONS", 10, 10000),
    newDays: num("INVITE_NEW_DAYS", 7, 365),
  };
}

const encoder = new TextEncoder();
/** How the book knows a person: a digest of their account id, never the id. */
export async function personKey(user) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(`taochronos-questions/v1|${user}`)));
  return [...d.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function newCode(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  // 31 letters: a byte below 248 (8 × 31) is taken, so that every letter is as likely as any other
  let code = "";
  while (code.length < 8) {
    for (const b of random(16)) if (b < 248 && code.length < 8) code += ALPHABET[b % 31];
  }
  return code;
}

export class QuestionBookCore {
  /** `atomic(fn)`: runs fn as one transaction (the object's storage.transactionSync); `random(n)`: n random bytes. */
  constructor(sql, { atomic = (fn) => fn(), random } = {}) {
    this.sql = sql;
    this.atomic = atomic;
    this.random = random;
    // each question counted: whose, which UTC day, which question, and whether an extra question paid for it (1)
    sql.exec("CREATE TABLE IF NOT EXISTS asked (person TEXT NOT NULL, day TEXT NOT NULL, question TEXT NOT NULL, extra INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person, day, question))");
    sql.exec("CREATE TABLE IF NOT EXISTS codes (person TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, made INTEGER NOT NULL)");
    // each invitation accepted: by whom (one each, ever), whose it was, in which UTC month (kept for the record: the
    // extra questions it gave both of them never expire)
    sql.exec("CREATE TABLE IF NOT EXISTS accepted (person TEXT PRIMARY KEY, inviter TEXT NOT NULL, month TEXT NOT NULL, at INTEGER NOT NULL)");
    sql.exec("CREATE INDEX IF NOT EXISTS accepted_by ON accepted (inviter, month)");
    // the tier the site's Worker last told (super_vip asks without a limit; anything else is free)
    sql.exec("CREATE TABLE IF NOT EXISTS tiers (person TEXT PRIMARY KEY, tier TEXT NOT NULL, at INTEGER NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
  }

  count(query, ...args) {
    return Number(this.sql.exec(query, ...args).toArray()[0]?.n || 0);
  }

  unlimited(person) {
    return this.sql.exec("SELECT tier FROM tiers WHERE person = ?", person).toArray()[0]?.tier === "super_vip";
  }

  /** The tier the console gives the person, as the site's Worker read it (GET /auth/me). */
  setTier(person, tier, now) {
    const t = tier === "super_vip" ? "super_vip" : "standard";
    this.sql.exec("INSERT INTO tiers (person, tier, at) VALUES (?, ?, ?) ON CONFLICT(person) DO UPDATE SET tier = excluded.tier, at = excluded.at", person, t, now);
  }

  /** Where the person stands now: today's free questions, the extra questions their invitations gave and what is left. */
  view(person, now, cfg) {
    const today = day(now);
    const invited = this.count("SELECT COUNT(*) AS n FROM accepted WHERE inviter = ?", person);
    const welcomed = this.count("SELECT COUNT(*) AS n FROM accepted WHERE person = ?", person) > 0;
    const base = { per_invite: cfg.perInvite, welcome: cfg.welcome, new_days: cfg.newDays, day: today, invited, welcomed, resets: nextDay(now) };
    if (cfg.perDay <= 0 || this.unlimited(person)) {
      return { unlimited: true, per_day: null, used: null, free_left: null, bonus: null, bonus_left: null, left: null, ...base };
    }
    const freeUsed = this.count("SELECT COUNT(*) AS n FROM asked WHERE person = ? AND day = ? AND extra = 0", person, today);
    const used = this.count("SELECT COUNT(*) AS n FROM asked WHERE person = ? AND day = ?", person, today);
    // the extra questions: each invitation they gave, and the one they accepted; never expiring
    const bonus = invited * cfg.perInvite + (welcomed ? cfg.welcome : 0);
    const bonusUsed = this.count("SELECT COUNT(*) AS n FROM asked WHERE person = ? AND extra = 1", person);
    const freeLeft = Math.max(0, cfg.perDay - freeUsed);
    const bonusLeft = Math.max(0, bonus - bonusUsed);
    return { unlimited: false, per_day: cfg.perDay, used, free_left: freeLeft, bonus, bonus_left: bonusLeft, left: freeLeft + bonusLeft, ...base };
  }

  /**
   * A call of `question` asks to go through.  The question's first call today counts it — a free one while the day has
   * any, else an extra one — and a later call of it is let through without counting again.
   * → {ok, counted, day, view, retry (seconds, when refused)}
   */
  admit(person, question, now, cfg) {
    this.prune(now);
    return this.atomic(() => {
      const today = day(now);
      if (cfg.perDay <= 0 || this.unlimited(person)) return { ok: true, counted: false, day: today, view: this.view(person, now, cfg) };
      if (this.count("SELECT COUNT(*) AS n FROM asked WHERE person = ? AND day = ? AND question = ?", person, today, question)) {
        return { ok: true, counted: false, day: today, view: this.view(person, now, cfg) };
      }
      const before = this.view(person, now, cfg);
      if (before.free_left <= 0 && before.bonus_left <= 0) {
        return { ok: false, counted: false, day: today, view: before, retry: Math.max(1, Math.ceil((before.resets - now) / 1000)) };
      }
      this.sql.exec("INSERT INTO asked (person, day, question, extra, at) VALUES (?, ?, ?, ?, ?)", person, today, question, before.free_left > 0 ? 0 : 1, now);
      return { ok: true, counted: true, day: today, view: this.view(person, now, cfg) };
    });
  }

  /** A question counted on `day` that the model service never answered: given back. */
  refund(person, onDay, question) {
    this.sql.exec("DELETE FROM asked WHERE person = ? AND day = ? AND question = ?", person, onDay, question);
  }

  /** The person's invitation code, made the first time it is asked for. */
  code(person, now) {
    return this.atomic(() => {
      const known = this.sql.exec("SELECT code FROM codes WHERE person = ?", person).toArray()[0];
      if (known) return String(known.code);
      for (;;) {
        const code = newCode(this.random);
        if (this.count("SELECT COUNT(*) AS n FROM codes WHERE code = ?", code)) continue;
        this.sql.exec("INSERT INTO codes (person, code, made) VALUES (?, ?, ?)", person, code, now);
        return code;
      }
    });
  }

  /**
   * `person` accepts the invitation `code`.  `created`: when their account was made, by the console's record (ms).
   * → {ok: true, welcome, per_invite} (what each of them was given) or {ok: false, error: unknown_code | self | already |
   * not_new}
   */
  claim(person, code, created, now, cfg) {
    return this.atomic(() => {
      const owner = CODE.test(code) ? this.sql.exec("SELECT person FROM codes WHERE code = ?", code).toArray()[0] : null;
      if (!owner) return { ok: false, error: "unknown_code" };
      const inviter = String(owner.person);
      if (inviter === person) return { ok: false, error: "self" };
      if (this.count("SELECT COUNT(*) AS n FROM accepted WHERE person = ?", person)) return { ok: false, error: "already" };
      if (!Number.isFinite(created) || created <= 0 || now - created > cfg.newDays * DAY_MS) return { ok: false, error: "not_new" };
      this.sql.exec("INSERT INTO accepted (person, inviter, month, at) VALUES (?, ?, ?, ?)", person, inviter, month(now), now);
      return { ok: true, welcome: cfg.welcome, per_invite: cfg.perInvite };
    });
  }

  /** The free questions of days past go, once a day (the extra questions asked, the invitations and the codes are kept:
   * they are what is left of the extra questions, and an account accepts one invitation, ever). */
  prune(now) {
    const today = day(now);
    if (this.sql.exec("SELECT v FROM meta WHERE k = 'pruned'").toArray()[0]?.v === today) return;
    this.sql.exec("DELETE FROM asked WHERE extra = 0 AND at < ?", now - KEEP_DAYS * DAY_MS);
    this.sql.exec("INSERT INTO meta (k, v) VALUES ('pruned', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", today);
  }
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

/**
 * The book's API for the site's Worker (cloud/site/src/questions.js), which binds the object by its class
 * (script_name) and has already checked who is asking — nothing on the internet reaches an object:
 *
 *   POST /status  { user, tier }             → the person's view, with their code
 *   POST /claim   { user, code, created }    → {ok, welcome, per_invite} | {ok: false, error}
 */
export async function questionsApi(request, core, cfg, now) {
  if (request.method !== "POST") return json({ error: "method" }, 405);
  const body = await request.json().catch(() => null);
  const user = String(body?.user ?? "");
  if (!USER.test(user)) return json({ error: "user" }, 400);
  const person = await personKey(user);
  switch (new URL(request.url).pathname) {
    case "/status": {
      if (typeof body.tier === "string") core.setTier(person, body.tier, now);
      return json({ ...core.view(person, now, cfg), code: core.code(person, now) });
    }
    case "/claim": {
      const code = String(body.code ?? "").trim().toLowerCase();
      return json(core.claim(person, code, Number(body.created), now, cfg));
    }
    default:
      return json({ error: "not_found" }, 404);
  }
}
