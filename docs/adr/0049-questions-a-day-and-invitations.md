# ADR 0049 — Three questions a day for a free person, and five more for each invitation

**Status:** accepted · 2026-12-09 · amends [ADR 0039](0039-model-relay-and-daily-allowance.md) (the website's relay
keeps its own limits) and [ADR 0040](0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md) (a signed-in
person is counted by their pass).  **Amended by [ADR 0050](0050-lasting-invitation-questions-and-qr.md):** an invitation
now gives the inviter 10 extra questions and the new account 10, never expiring, and the link has a QR code.

## Context

The owner asked, after ZiXi (zixi.impf.ai) had gained a daily number of questions and invitations: *"TaoChronos also
needed this mechanism. Free users are generally limited to 3 questions per day; each invitation grants an additional
5 questions for that month, and these allowances can accumulate."*, and that people be told so plainly.

As it stood:

* The website's relay (`relay/`, chat-api.impf.ai) counts a signed-in person by their pass (`X-Tao-Account`), per UTC
  day, in **calls** (`PER_DAY`, 600) and tokens, not in questions; only the second model was counted in questions
  (`OPENAI_QUESTIONS_PER_DAY`), per model.
* A person's tier (`standard`, `super_vip`) is the console's (`roles.rs`), told by `GET /auth/me`; the relay's pass does
  not carry it.  When an account was made is in the console's `GET /account` only.  Neither is reachable from the relay:
  the session cookie is chat.impf.ai's, and the page calls the relay cross-origin.
* ZiXi's Worker passes its people's questions to the same relay over a service binding, with the browser's `Origin`
  (`https://zixi.impf.ai`), after counting them by ZiXi's own rules (3 a day, 2 more a day for the month per
  invitation, Beijing time).

## Decision

1. **What is counted.**  A signed-in person's **questions** to the default service — Tao-R1 and the second model alike,
   one count — in a new Durable Object of the relay, `QuestionBook`, named `questions` (`relay/src/questions.js`).  A
   question is a turn of the page (`X-Tao-Turn`, which every page since ADR 0039 sends; without it, the last thing the
   person wrote, as the second model's count reads it): its tool rounds and a call asked again are the same question
   that day.  The call limits (`PER_DAY`, tokens, the second model's own questions) stay as they are, under it.
2. **The numbers** (relay `wrangler.toml`): `QUESTIONS_PER_DAY` 3 a **UTC** day, as every other allowance of the
   relay; `INVITE_QUESTIONS` 5 for each invitation accepted, for the **UTC month** it was accepted in;
   `INVITE_NEW_DAYS` 7.  "For that month" is read as five more questions to use on any day of that month, once the
   day's three are spent — not five more every day: the owner asked ZiXi for "+2 a day for the month" in those words,
   and here for "an additional 5 questions for that month".  "Accumulate": invitations add up (two are ten), and what
   is not used on one day is there on the next, until the month ends.  `QUESTIONS_PER_DAY = "0"` switches it off.
3. **Who is free.**  Everyone but a super VIP.  The site's Worker tells the book a person's tier each time the page
   reads its state (`GET /api/questions`, after sign-in and after each turn), from the console's `GET /auth/me`; the book
   keeps the last word.  A person made a super VIP is unlimited from the page's next read; one no longer listed is
   counted again from theirs.
4. **Invitations.**  A person's code is eight letters that cannot be mistaken for each other, random, made the first
   time it is asked for (as ZiXi's).  The page carries it in a link (`https://chat.impf.ai/?invite=<code>`), keeps it
   until the person who opened it has signed in, and sends it to `POST /api/questions/claim`.  The site's Worker asks the
   console when the account was made (`GET /account`, with the person's own session) and the book accepts it when the
   account is at most seven days old, has accepted no invitation before, and the code is not their own.  The invited
   person gets nothing more themselves; an invitation cannot be taken back.
5. **Where each part runs.**  The relay asks the book before the model service, after its own gate (a call refused
   for its rate is no question spent): admitted, it goes on, with `X-Tao-Questions-Left` and `-Reset`; spent, 429
   `question_limit`, its `questions` (the person's state) and `Retry-After` to midnight UTC.  A book that cannot be
   asked lets nothing through (503).  A call that ends without an answer begun — a refusal of the model service, a
   failure to reach it, a timeout before its first byte — gives back the question it counted.  The site's Worker binds
   the same class (`script_name = "taochronos-relay"`) for what only it can say: who the person is, their tier, when
   their account was made.  Its deploy binds it once the relay has the class, waiting up to ten minutes for the relay's
   own workflow when both run for one push.
6. **ZiXi is not counted twice.**  The relay exports a second entry, `Zixi` (a `WorkerEntrypoint`), which only a
   service binding can reach; ZiXi's deploy binds `RELAY` to it once the relay has the book.  Calls through it are the
   relay's as any other's (origin, sign-in, limits, sentinel) but for this count.  A call from the internet with
   `Origin: https://zixi.impf.ai` is counted like the site's own — an `Origin` header is not a way past it.  The two
   sites' allowances and invitations are separate.
7. **What the book keeps.**  A person by a digest of their account id (`personKey`), as the relay's other counters do;
   their code; the invitations accepted (by whom, whose, which month); the tier last told; each question counted (day,
   the relay's digest of its turn, whether an invitation paid for it), kept 70 days.
8. **What people are told** (`web/`): by the composer, how many questions are left today and how they are made up (the
   three of the day, what is left of this month's invitations), with the invitation one click away; when none are
   left, a notice above the input before they type, with when they come back and what an invitation gives; once a day
   after sign-in, the rule; and a dialog with their link, copy and share, the rule in full and this month's count.
   People asking with a key of their own, and super VIPs, see none of it.  In the page's sixteen languages.

## Consequences

* A free person who asks more than three questions a day must invite, wait for the next UTC day, or use a key of
  their own.  The call limits still bound what a question may cost.
* Deploy order: the relay first (its class and its entry), then the site (it waits for the class), then ZiXi (it binds
  the entry only once the class is there; before, it warns and binds the default entry as before).
* The developer API's own allowance (ADR 0039, five a day) is unchanged: it is a different product, counted in its own
  object.

## Tests

`relay/test/questions.test.js` (the book: the rules, codes, the day's three, the same question once, a refund, a new
day, invitations adding up and used after the free ones, the month's end, every refusal of an invitation, a super VIP,
pruning, the site's API); `relay/test/relay.test.js` (through the relay: headers, the 429 and its `Retry-After`, a
turn's rounds, a failure given back and an answer not, ZiXi's entry not counted and its `Origin` from the internet
counted, the book off or failing); `cloud/test/questions.test.js` (the site's endpoints: state and link, invitations
accepted and refused, the origin, the tier, unbound and down).
