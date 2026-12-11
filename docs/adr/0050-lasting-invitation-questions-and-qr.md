# ADR 0050 — Ten extra questions for each side of an invitation, never expiring; the link as a QR code

**Status:** accepted · 2026-12-09 · amends [ADR 0049](0049-questions-a-day-and-invitations.md) (points 2, 4, 7 and 8:
what an invitation gives, to whom, for how long, and how the link is handed on).

## Context

A day after ADR 0049 the owner asked: *"add a QR code to make it easier for users to scan and register TaoChronos; add
one new user account; and grant 10 additional questions (which should not reset)."*  Asked how to read it, they chose:
**each new account that comes through a link or its QR code gives the one who invited them 10 extra questions and
itself 10, neither ever expiring** — in place of "5 more for that month" for the inviter alone.  The three free
questions of a UTC day stay as they are.

## Decision

1. **What an invitation gives.**  When a new account (made at most `INVITE_NEW_DAYS` days before, 7) accepts an
   invitation, the inviter is given `INVITE_QUESTIONS` extra questions (10, was 5) and the new account
   `WELCOME_QUESTIONS` (10, new).  An account accepts one invitation, ever, and never its own, as before.
2. **Extra questions never expire.**  A person's extra questions are what they were given — `INVITE_QUESTIONS` for each
   invitation accepted from them, and `WELCOME_QUESTIONS` if they came by one — less those they have asked.  They are
   asked only once the day's free questions are spent, on any day, and add up with each invitation.  Nothing ends with
   the month.  The rules as the relay's `wrangler.toml` sets them count: an invitation accepted under ADR 0049 is worth
   what one is worth now, to both sides (a newcomer of the last day gets their ten too).
3. **What the book keeps.**  A question an extra one paid for (`asked.extra = 1`) is kept as long as the book — it is
   how what is left is known; their number is bounded by the questions given.  The free questions of past days go after
   a week (were 70 days): they count only on their day, and a week leaves a question begun before midnight and given
   back after it its row.  No migration: the extra questions asked under ADR 0049 are this month's, and still there.
4. **The person's state** (`GET /api/questions`, and the relay's 429): `invited` is now every invitation accepted from
   the person (was this month's; `invited_total` goes), `welcomed` says whether they came by one, `welcome` is the
   newcomer's number beside `per_invite`; `bonus`/`bonus_left` are the lasting extra questions; `month_ends` goes.  The
   claim answers `{ok, welcome, per_invite}` (was `{ok, month}`).  `GET /v1/health`'s `limits.daily_questions` adds
   `welcome`.
5. **The QR code.**  The invitation dialog shows the link's QR code beside the link, made in the page
   (`web/js/qr.js`, over the vendored qrcode-generator 2.0.4, MIT: `web/js/vendor/README.md`) — no service is asked,
   and the code (which names the person's invitation) goes nowhere.  Error correction M, the smallest version that
   holds the link (3 for chat.impf.ai's), dark on white with a four-module quiet zone whatever the theme.  What is
   saved (**保存二维码**) or shared (**分享图片**, where the browser can share a picture: phones, mostly) is a card for
   promotion, asked for by the owner ("the images to be shared should include a slogan"): the logo and name, the
   slogan **溯古，知新** (*Trace the Old. Know the New.*, after 温故知新; chosen by the owner when ZiXi's card took
   知己，悦活, so that the two cards speak alike) over what the site does — 中医古籍溯源与释义, *Tracing the Origins and
   Interpreting the Meanings of Ancient Traditional Chinese Medicine Texts* —, the QR code, what scanning it brings
   (*扫码注册，即得 10 次额外提问，永不过期*) and the address; drawn on a canvas in the page's language and direction, on
   the light theme's paper inside a double rule (as round the page of an old printed book), the name and the slogan in
   the language's serif — letter-spaced where they are Chinese, Japanese or Korean characters alone, a sentence to a
   line where a slogan does not fit on one —, 1080 pixels wide, the code on whole pixels so that a camera finds clean
   edges between its modules.  The share text keeps the site's own line, *每一条引文都可逐字核对*.  A friend's phone camera opens the link; the page keeps the code, opens the
   sign-in screen on **注册** (the human check, Turnstile, as ever) with a word on what registering brings (10 extra
   questions for them, 10 for the friend), and accepts the invitation once they have signed in.  Where the encoder cannot load, the dialog is the link alone.
6. **What people are told** (all sixteen languages): the line under the input ("今日免费 n 次 + 额外提问 m 次"), the
   notice when none are left, the daily rule, the dialog (the rule, the QR code, the count, what is left "永不过期"),
   the share card, the newcomer's word on the sign-in screen, and the toast once their invitation is accepted ("你得到 10 次额外提问，
   邀请你的朋友也多得 10 次").

## Consequences

* An invitation is worth twice what it was to the inviter, and something to the newcomer; it no longer runs out.  The
  call limits (`PER_DAY`, tokens) still bound what a question may cost.
* A page still open from before the deploy reads the new state as no state (it asked for `month_ends`) and shows no
  line until it is reloaded; it claims nothing meanwhile.  Nothing is lost: the counts are the book's.
* ZiXi's own rules (zixi.impf.ai: 2 more a day for the month per invitation, Beijing time) are unchanged: the two
  sites' allowances and invitations are separate (ADR 0049, point 6).

## Tests

`relay/test/questions.test.js` (the rules and their defaults; ten for each side, used after the free ones, kept the
next month and after the clean-up, given back on a refund; the free questions of past days going after a week; the
site's API with `welcome` and `welcomed`); `relay/test/relay.test.js` (the 429's words and `limits.daily_questions`);
`cloud/test/questions.test.js` (a claim's answer, both sides' counts, nothing gone a month on);
`tests/test_web_client.py::test_questions_a_day_and_invitations_under_node` (the page's words, an old state read, the
newcomer's word, the QR code's size, finder and timing patterns, its refusal of what is not a web address, and the
card's line breaking).  The card itself was checked in a browser in six languages (Chinese, English, Arabic, Thai,
German, Japanese): each saved PNG decodes, with an independent decoder, to the invitation link.
