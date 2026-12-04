# ADR 0040 — Sign-in on chat.impf.ai, passwords, and each account's own data

**Status:** accepted · 2026-11-28 · amends [ADR 0038](0038-accounts-keys-and-credits.md) (a password beside the
passkey and the email code; the console's sessions used by a second origin), [ADR 0039](0039-model-relay-and-daily-allowance.md)
(the site's relay counts a signed-in person, not an address), [ADR 0011](0011-web-client.md) (the page asks its reader
to sign in where the site has accounts; the conversations kept in the account as well as in the browser),
[ADR 0022](0022-the-users-own-data.md) (我的资料 stays in the browser, now per person on a shared one) and
[ADR 0023](0023-workers-paid.md) (what the site's Worker answers before the corpus); amended by
[ADR 0045](0045-a-guests-first-question.md) (a visitor's first question before they register)

## Context

The owner asked, on 2026-11-28, for the research assistant at **chat.impf.ai** to have registration and verification
codes *as the console has them*, to be used **only by people who have signed in**, to let a person **set a password**,
and to keep **their data in the cloud**.

As the repository stood:

* The accounts are the console's (ADR 0038): an `Identity` Durable Object in the console Worker, sign-in by an email
  code or a passkey, a session as an HttpOnly `__Host-tcs` cookie of console.impf.ai, Turnstile before every step that
  sends mail.  No password: a mailbox, or a passkey, opened an account.
* chat.impf.ai is the site Worker (`cloud/site`): the page, the full corpus behind `/api/*` (the corpus Worker, or the
  D1 backup), the sentinel.  Anyone could use it; the relay (`relay/`, chat-api.impf.ai) counted its free questions by
  network address.  The page kept everything in the browser: the conversations in IndexedDB (`taochronos`), the
  settings and the model keys in `localStorage` (`tc.settings`), 我的资料 in the browser runtime's IndexedDB.
* Cookies of `__Host-` are host-only: console.impf.ai's session cannot be read, or sent, by chat.impf.ai.  A second
  identity system for the site would be a second set of codes, mails, limits and mistakes.

## Decision

### One account, two origins

1. **The site's Worker passes `/auth/*` and `/account/*` to the console's Worker** over a service binding (`CONSOLE`),
   with only what the console needs: the request's own headers on an allowlist (`Content-Type`, `Accept`, `Origin`,
   `Sec-Fetch-*`, `User-Agent`, `Accept-Language`, `CF-Connecting-IP`, `CF-IPCountry`), of its cookies only the
   session's and the browser binding's (`__Host-tcs`, `__Host-tcb`), and back only those cookies, `Content-Type` and
   `Retry-After`.  The session is then a host-only cookie **of chat.impf.ai** that the console's Worker issued and
   checks: the same people, codes, passwords, passkeys, limits and mails, never a second copy.  (The console sees the
   reader's own address, `CF-Connecting-IP`, for its limits.)
2. **The console accepts both origins** (`CONSOLE_ORIGIN = "https://console.impf.ai,https://chat.impf.ai"`): its own
   origin check, its WebAuthn origins, and Turnstile's hostname (the token's hostname must be the request's).  The
   Turnstile widget must list `chat.impf.ai` among its hostnames before the site is deployed with sign-in — a dashboard
   setting the deploy token has no permission for (docs/platform.md).
3. **Where the site has the console bound (and `ACCOUNTS` is not `off`), the corpus answers a signed-in person only**:
   `/api/*` asks the console `GET /auth/me` with the request's session (an answer kept a minute per instance, a
   sign-out or a password change forgetting it), and answers `401 {sign_in: true}` without one, `503 {accounts:
   "unavailable"}` when the console cannot be asked (the site's failure, not a person signed out).  The address's own
   limit is counted first: a made-up session costs the console nothing once its address is over it.  One thing
   passes the gate without an account: the repository's own check of a deploy (`cloud/site/deploy.sh`), which asks
   `GET /api/info` and makes one `POST /api/call` with the owner's collector token (`LOG_EXPORT_TOKEN`, the token the
   workflows already read the records with) — those two paths only, that token only.  Without the
   binding the site is as it was — a copy of it elsewhere, `taochronos serve`.

### Passwords

4. **A password is optional, and an account's own**: set at registration (after the code proves the address) or later,
   changed, removed.  It is **15 to 128 characters** (NIST SP 800-63B-4's length for a password that is the only
   factor), any script, compared as the page sends it (NFKC); no composition rules, no expiry.  Refused: control
   characters, one character repeated, the address or its name part, and **any password in a public breach** — asked of
   Have I Been Pwned's range API by the first five hex digits of its SHA-1, with `Add-Padding`, within three seconds;
   if it cannot be asked, the password is taken (a breach list that is down is no reason to lock a person out).
5. **Argon2id** (RFC 9106; OWASP's m = 19 MiB, t = 2, p = 1) in PHC string form, hashed and checked **in the console's
   Worker**, never in the `Identity` object (one global object must not spend its CPU on hashes).  The object keeps
   the hash and counts: ten wrong passwords an address an hour; thirty tries a network (an IPv4 address, an IPv6 /64)
   and a hundred and fifty a wider one (its /24, its /48) an hour, before any hash is computed.  **An attempt is
   counted as it begins**, as a wrong one, and the count cleared by a right one: the object answers one request at a
   time, so attempts sent all at once cannot pass the limit together (the current password typed before a change is
   counted the same way).  A registration's password is hashed only after its grant is known to be good, and checked
   against the grant's own address.  An address with no password is checked against a decoy hash
   of the same cost, and answered as a wrong password: the answer says nothing of who has an account.  A hash of older
   parameters is replaced at the next sign-in.
6. **A passkey still guards what it guarded**: an account with a passkey that signs in with a password (or a code) is
   asked for a recovery code, as after a code; changing or removing its password needs a passkey's touch.  Without a
   passkey, a change needs the current password, or a session signed in by the mailbox within ten minutes.  A change
   ends the other sessions and the owner is told by mail (`password_changed`, `password_removed`).
   **A password proves no mailbox**: a session it opens is not "fresh", so it can neither give a passkey-less account
   its first passkey (which would then ask the owner's own code sign-in for a recovery code they never saw) nor move
   the account to another address, nor set a password without the current one.  Whoever learns a password can use the
   account, but cannot take it from the person whose mailbox it is; those steps ask for a code first.

### The relay counts a person

7. **The relay serves signed-in people** (`ACCOUNTS = "required"` with the console bound): what spends it —
   `/v1/chat/completions`, `/v1/logs`, `/v1/feedback`, `/v1/sponsor` — carries `X-Tao-Account`, a **pass the console
   signs** for the session: `tp1.<user>.<until>.<Ed25519 signature>` over `taochronos-account-pass/v1|<user>|<until>`,
   ten minutes long, its key derived from the console's keyring.  The relay checks it with the public key it asks of
   the console (`GET /auth/pass-key`, kept five minutes) — no session, no cookie, no call to the console per question.
   A person's free questions are counted **by their account** (`sha256("account:" + user + "|" + day)`), whatever
   network they ask from.  The page asks for the next pass two minutes before one ends, and a long turn's later rounds
   carry the pass current then.

### Each account's own data

8. **A Durable Object per person** (`UserData`, `user-data:<user>`, SQLite) in the site's Worker keeps their
   conversations and their settings: each item with when it was last changed, a tombstone when deleted (kept 180 days),
   and a sequence number the page reads changes after (`GET /api/me/sync?since=`): the object's own count, so that no
   browser's clock decides what is new.  Of two copies **the newer wins** (`updated`); an older one is refused and
   told what is kept.  At most 8 MiB a conversation, 256 MiB and 5000 items a person, 64 KiB of settings; values
   cut in pieces under SQLite's limit, never between a character's two halves.  `DELETE /api/me/conversations` is
   every conversation at once (删除全部对话).  **Every request names the person it is for** (`X-Tao-User`): a browser
   whose session has become someone else's — signed in again as another person, in another tab or on the sign-in
   screen — is refused (`409 {error: "user"}`), and the page stops every exchange with the account until it knows whose
   the session is; two people's data are never mixed.  A change made here is newer than the copy it changed, whatever
   this device's clock says.
9. **What never goes to the account**: a conversation that touches the person's own data (我的资料) or their health,
   and a diet conversation — the page has always kept those to the browser (ADR 0022, ADR 0029); one that comes to
   touch them is taken out of the account.  **No key**: the model keys stay in the browser; an endpoint set by hand is
   sent without its headers or the secret-looking fields of its extra body (`api_key`, `accessToken`, …), and the site
   drops anything that looks like a key besides.  An endpoint whose address the account has changed (or that is new to
   this browser) gets none of this browser's headers, and **this browser's key for it is forgotten** — it was for the
   old address, and is never sent to the new one; the page says so.  The provider chosen is the device's (its keys
   are), the rest of the choices follow the person.
10. **The browser keeps each person apart**: a database of their own (`taochronos-u-<user>`), their settings and keys
    under their own name (`tc.settings.<user>`).  What a browser kept before anyone signed in on it (`taochronos`,
    `tc.settings`) is offered, once, to each person who signs in there, and moved into the first one's who takes it —
    then it is gone from the browser's, so that the next person does not find it.  Signing out can delete this
    browser's copy (the conversations, the settings and keys, 我的资料), for a shared computer.

### The page

11. **The page asks first**: where `/auth/me` is the console's (401 `session`, or a person), nothing of the person's is
    read and the site's server is not asked until they have signed in — the sign-in screen over an inert page: sign
    in with the address and the password, or by a code, or with a passkey; register with the address, its code and a
    password; a forgotten password by a code and then a new one; a recovery code where a passkey guards the account.
    Where `/auth/me` is anything else (a static host's 404, `taochronos serve`), there are no accounts and the page is
    what it was.  A session that ends while the page is open (401 from the site or the relay) stops the exchanges with
    the account and brings the screen back; the same person carries on where they were, another starts the page again
    as theirs.
12. **Settings → 账户**: who is signed in, when the account was last brought level, how many conversations stay in the
    browser alone, the password (set, changed — the current one asked for), the console for passkeys and recovery
    codes, signing out.  The console page has the same password steps (registration, sign-in, the security page).

## Consequences

* chat.impf.ai cannot be used signed out — the owner's requirement.  A visitor who will not register can still run the
  page elsewhere (`taochronos serve`, or the published files on a host of their own) with their own model keys.
* The console is now on chat.impf.ai's path: when it is down, nobody signs in and the corpus answers 503.  A session
  check is cached a minute per instance; the relay needs the console only for its public key, every five minutes.
* Passwords add a secret to guard: Argon2id in the console's Worker costs ~20 ms of CPU a check; the limits above keep
  a guesser to ten tries an address an hour, a network to thirty.
* Conversations now leave the browser — to the person's own object in IMPF-AI's Cloudflare account — unless they touch
  the person's own data or health.  docs/web.md and the page's data notices say so.
* The Turnstile widget needs `chat.impf.ai` among its hostnames before this is deployed; otherwise every sign-in on the
  site is refused (`turnstile`).
* An independent security review of the change (2026-11-28) found five things, all fixed before release and tested:
  a password session counted as a proof of the mailbox; password attempts sent at once passing the per-address
  limit; an endpoint's new address receiving this browser's key; a session switched to another person while the page
  was open mixing two people's data; and unauthenticated requests reaching the console before any limit.
