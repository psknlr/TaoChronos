# ADR 0045 — A guest's first question, then sign in or register

**Status:** accepted · 2026-11-30 · amends [ADR 0040](0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md)
(chat.impf.ai was for signed-in people only)

## Context

The owner asked, on 2026-11-30, that a visitor may ask the **first question** on chat.impf.ai **without registering**,
and must register and sign in before asking a **second**.  They chose the bounds: **one guest question a network a
day, two hundred guests' questions a day in all**.

As the site stood (ADR 0040): the page showed the sign-in screen before anything else; the site's corpus (`/api/*`)
answered a signed-in person only (401 `sign_in`); the relay's model calls needed a person's pass (`X-Tao-Account`, which
the console signs with Ed25519 and the relay checks with its public key), and counted each person's day by their
account.  A guest's question spends the default model — the owner's quota — so what bounds it must hold on the
servers, not in the page.

## Decision

1. **A guest's pass**, signed by the console with the key that signs a person's pass, over words of its own
   (`tg1.<gst_…>.<until>.<signature>` over `taochronos-guest-pass/v1|<guest>|<until>`; `rust/platform/core/src/pass.rs`):
   a guest's pass is never read as a person's, nor a person's as a guest's.  It names nobody — a random `gst_` id — and
   lives half an hour, the length of one question's turn; it is never renewed.  The relay's Worker and the site's read
   both kinds of pass with one module (`security/passes.js`), with the console's public key they keep five minutes.
2. **The console gives it behind Turnstile** (`POST /auth/guest`, action `guest`; a token is good once): the check is
   invisible to most visitors (`appearance: interaction-only`) and stands against scripts asking for passes.  The
   console's per-address limit on every POST stands before it.  `/auth/config` says whether guests may ask (`guest`).
3. **The relay lets one question through for it** — a question being a turn (`X-Tao-Turn`), all its tool rounds one
   question (as for the second model's questions):
   * one a guest's pass (`gst_` id, a day);
   * `GUEST_QUESTIONS_PER_NETWORK` (1) a network — an IPv4 address, an IPv6 /64 — a day, whoever asks from it, so that a
     visitor who clears their browser does not ask again the same day from the same network;
   * `GUEST_QUESTIONS_PER_DAY` (200) all guests together, a bound on the guests' cost;
   * and that one question's model calls and tokens at most (`GUEST_CALLS_PER_QUESTION` 40, `GUEST_TOKENS_PER_QUESTION`
     800,000): a person's day of calls is not a guest's question.
   Only the default model, only `/v1/chat/completions`: a record, feedback and a sponsorship stay a person's.  What
   goes past any of these is answered **401 `sign_in`**, with a guest's words — the page asks them to register.
4. **The site's corpus answers the question**: a guest's pass opens the corpus's reads and calls and the research of
   that question (`/api/info`, `catalog`, `passage`, `call`, `research…`, `session…`), never a person's data
   (`/api/me/…`).  Where guests may ask, the corpus's description (`GET /api/info`) answers anyone: a guest's page starts
   with it, before it has a pass.  The site's per-address limits and the sentinel stand as for anyone.
5. **The page** (`web/js/account.js`, `app.js`): where the site takes guests and nobody is signed in, the page is the
   visitor's as a guest's — this browser's own database and settings, as before anyone signed in on it — with a note
   that they may ask one question.  The question passes Turnstile's check, takes a guest's pass, and carries it to the
   relay (`X-Tao-Guest`) and the corpus; the browser keeps that its question was asked (`tc.guest`).  The next question —
   sent, edited, regenerated — opens the sign-in screen, what was typed kept; "not now" closes it and the visitor reads
   on.  Taking up the same question again ("continue answering") goes while its pass lasts.  Registering or signing in
   starts the page again as theirs, and the guest's conversation is offered into their account (ADR 0040's offer of what
   a browser kept before anyone signed in).  A guest's question is not recorded, rated or sponsored; 小道's tasks and
   the scientific review are a person's.
6. **Switches**: `GUESTS` on the console (`cloud/console/wrangler.toml`), the relay and the site — "off" on any of them
   closes the guest's question there; on the relay, any of its bounds 0 does too.

## Consequences

* chat.impf.ai can be tried before registering: one question, with the full corpus and the default model.
* The owner's cost of guests is bounded: at most two hundred questions a day, each at most forty model calls and
  800,000 tokens.  Behind one network address only one guest asks a day — a family or an office shares it; a second
  visitor there registers.
* What the servers count is not what the browser keeps: clearing the browser gives a new note, not a new question from
  the same network the same day.  A visitor on many networks can ask once from each, each time solving Turnstile's check,
  within the day's two hundred.
* A guest's conversation lives in their browser until they register; it is never sent to an account they do not have.

## Tests

The core (`pass.rs`): a guest's pass names its guest until its time; neither kind passes for the other; the guest's
vector both sides read.  The relay (`relay/test/relay.test.js`): one question through a guest's pass — all its rounds —
and the next a sign-in; one guest question a network a day (an IPv6 /64 as one), the day's guests' total, a new day;
a guest's calls bounded; the second model, records, feedback and sponsorships a person's; passes past their time, of
another key, or of the other kind refused; guests off, or a bound of 0, none; the Rust-signed guest's vector read.  The
site (`cloud/test/account.test.js`): a guest's pass opens the corpus's reads, calls and research, never a person's data;
the description anyone's where guests may ask, nobody's where they may not; the console's key not to be had a 503.
The page, in Chromium (`tests/test_web_client.py`): a guest asks one question, its calls carrying their pass to the
relay and the corpus; the next opens the sign-in screen and is not sent; "not now" keeps what was typed; registering
brings the page back as theirs, the guest's conversation into their account, and their next question carries their
own pass.
