# ADR 0042 — Administrators and super VIPs, named by the repository's secrets

**Status:** accepted · 2026-11-29 · amends [ADR 0039](0039-model-relay-and-daily-allowance.md) (a person's daily
allowance has a tier) and [ADR 0038](0038-accounts-keys-and-credits.md) (the console has administrators beside the
owner's token); amended by [ADR 0044](0044-administrators-set-the-allowances.md) (the tiers' numbers, and a
person's own, set by an administrator)

## Context

The owner asked, on 2026-11-29, for GitHub secrets that set **super VIP** and **administrator** accounts for the API
service.

As the code stood: every registered person had the same allowance — `DAILY_REQUEST_LIMIT` (5) executions a UTC day and
`USER_EXECUTION_CONCURRENCY` (1) at once, kept in their own `UserQuota` object, which every execution asks (ADR 0039).
Everything an operator could do — credits, members, keys, a person's suspension — went through the owner's endpoints
on api.impf.ai, behind one token (`ADMIN_TOKEN_SHA256`) and `curl`.  The API knows people by their ids (`usr_…`); only
the console's identity object knows their addresses.

## Decision

1. **Two secrets, by address**: `PLATFORM_ADMIN_EMAILS` and `PLATFORM_SUPER_VIP_EMAILS` — repository secrets, put on the
   console's Worker by its deploy (`cloud/console/deploy.sh`, one `wrangler secret bulk`; a secret not set is put as
   `none`, so that deleting one takes away what it gave).  Addresses are separated by commas, semicolons or spaces and
   read as the identity object reads an address.  An address need not have an account.  Only the console reads them:
   it alone knows who has which address.
2. **A tier in the person's allowance object**: `standard` or `super_vip`, kept in `UserQuota`'s own table, read at
   each admission and in `GET /v1/limits` (`tier`, `limit`, `concurrency`), the quota headers following it.  A super VIP
   has `SUPER_VIP_DAILY_LIMIT` (1,000) a day and `SUPER_VIP_CONCURRENCY` (4) at once — the API Worker's variables.
   A tier changed mid-day changes the limit, not the count: a person made standard again past five has none left.
   Neither a role in an organisation nor a key widens it, as before.
3. **The console gives the tier** (`roles.rs`): an administrator and a super VIP alike are `super_vip`; anyone else
   `standard`.  It gives it (`set_tier`, through its `USER_QUOTA` binding) and keeps which tiers it gave (the identity
   object's `tiers`):
   * to the person a page asks about — `/auth/me` (the website's every page) and `/account` (the console's) — when the
     tier the lists give their address is not the one the console gave;
   * to everyone the lists name, and back to standard for everyone it made a super VIP whom they no longer name, once
     each instance of the Worker starts (`roles_plan`, then `roles_applied` for what was given — what failed is planned
     again).  The platform workflow's last step asks the console once, so that the sync runs right after a deploy: a
     super VIP who only calls the API is given the tier without opening the console.
   A super VIP's tier is recorded as being given before the allowance is told, and as given after; the standard tier's
   record goes only once the allowance has it — so that no tier the allowance holds is ever one the console's record
   does not know (a record left half-way is planned again).  The sync runs after the answer (the runtime's
   `waitUntil`), at most 25 accounts at a time, and a failure waits a minute: no request waits for it.  A tier the
   owner's token gave by a person's id (`POST /admin/users/{user}/tier`, new here) is not the console's and is left
   alone, unless the lists name, or named, the person.
4. **Administrators** are super VIPs, and the console shows them an **Admin** tab (`/console/admin/…`, refused 403
   `admin` to anyone else): the number of accounts and of new ones this week; each listed address, its account and the
   tier given; an account found by its address or id (never a secret of it: no key, password hash or code), with its
   allowance and latest requests; an organisation's credits, members and keys.  Their changes are what the owner's
   endpoints already do, through the same objects: stopping or restoring a person's executions, granting credits (a
   reference of their own each time), the model pilot (`model_access`), revoking a key.
5. **A change needs a strong session**: a passkey's touch within `STEPUP_MINUTES`, or — for an administrator without a
   passkey — a sign-in by an email code within `FRESH_MINUTES`; a password alone never suffices (ADR 0040: a password
   proves no mailbox).  **Each change is kept before it is taken** in the administrators' own record (the identity
   object's `admin_actions`: append-only, never pruned, shown to every administrator in the Admin tab, with who took
   the step), and a step that cannot be kept is not taken (503 `audit`); one that then fails is kept as failed.  It is
   kept among the administrator's account's events too (`admin`), and a person's tier change among theirs (`tier`).
   Reading — the accounts, a person, an organisation — needs a session, and is limited per address as the console's
   changes are.
6. **The owner's token stays** the way in without the console, and gains `POST /admin/users/{user}/tier`.

## Consequences

* The roles are exactly as safe as the repository's secrets and the administrators' accounts: whoever can edit the
  secrets can make anyone an administrator; an administrator's account should have a passkey.
* A change of the lists takes effect when the platform workflow next runs (a secret is put at deploy).
* The API Worker needs no secret, no address and no new call: an execution still asks the person's own object, which
  now knows its tier.
* A super VIP's allowance is still an allowance: it is counted, concurrency-bounded and suspended like anyone's.
* The developers' guide on the website (https://chat.impf.ai/developers) explains the tiers to the people who call the
  API.

## Review

An independent review of the change (2026-11-29) found no way for a person not listed to reach the Admin tab or its
endpoints, no change without the strong session, no CSRF (the console's same-origin and JSON checks), no secret shown,
and no unsafe rendering; and six things to tighten, all done before release: the administrators' steps were kept only
among their own capped events (now the append-only record, written first); a tier given and not recorded could stay
(now recorded first, item 3); the sync ran inside visitors' requests and retried at each one (now after the answer,
in batches, with a pause after a failure); an account's id was checked loosely and an address beginning `usr_` was read
as an id (now the API's own check, and an address is what has an `@`); a grant clicked twice could add twice (now the
page names each grant once, the button waits for the answer, and "granted" is said only when it added); reading was
not limited (now it is, per address).

## Tests

The core: a super VIP runs four at once and past five a day, then standard again keeps the day's count; the
configuration's bounds (`quota.rs`).  The identity object: the lists planned, applied, taken back; an administrator's
overview, an account found by address or id, a step kept (`identity_tests.rs`).  The API as built (`cloud/api/test`):
the owner's tier endpoint, a super VIP past five, `/v1/limits` and the service's description saying the tiers, a tier
that is not one refused.  The console in Chromium (`cloud/console/test`): an administrator (named by the test's
secret) is a super VIP with the Admin tab, finds an account, stops and restores its calls and grants credits within the
ten minutes of a registration's code; signed in later by a password, their change is refused until an email code; a
person not listed has no tab and is refused by the endpoints.
