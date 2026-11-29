# ADR 0043 — Administrators set the tiers' allowances, and a person's own

**Status:** accepted · 2026-11-29 · amends [ADR 0039](0039-model-relay-and-daily-allowance.md) (a person's daily
allowance) and [ADR 0042](0042-administrators-and-super-vips.md) (what the console's administrators may do)

## Context

The owner asked, on 2026-11-29, that the console's administrators may adjust by hand the number of uses a day and the
number at once of standard and of super VIP accounts.

As the code stood: a tier's two numbers were the API Worker's variables (`DAILY_REQUEST_LIMIT` and
`USER_EXECUTION_CONCURRENCY`, 5 and 1; `SUPER_VIP_DAILY_LIMIT` and `SUPER_VIP_CONCURRENCY`, 1,000 and 4), changed only
by a deploy; and every person of a tier had its numbers.  Each person's allowance is their own `UserQuota` object,
which every execution asks before it runs (ADR 0039), and which knows its tier (ADR 0042).

## Decision

1. **Each tier's two numbers may be set**, by an administrator in the console's Admin tab or by the owner's token
   (`GET`/`POST /admin/allowances`; `POST /admin/allowances/deployed` for the deploy's again): both tiers at once,
   each a day 0–1,000,000 (0: no calls) and at once 1–100.  Set, they take the place of the deploy's variables for
   everyone of the tier — the variables stay what a deployment starts from, and what is in force while nobody has set
   them.
2. **They are kept in one object**: the `UserQuota` class's object named `user-quota:@tiers` (no person's id begins
   with `@`), so that neither Worker needs a new binding, class or migration — the console reaches it through the
   binding it has (ADR 0042).  It keeps the numbers in one row, with who set them and when.
3. **Each person's object reads them** before a step that goes by the allowance (an admission, the limits, the
   console's view), at most once every `TIERS_REFRESH_SECONDS` (60): a change reaches everyone within a minute, and the
   one object is asked at most once a minute by each person's object at work, not at each call.  The reading is awaited
   before the step, so the step itself still awaits nothing (ADR 0039's one-step rule).  What a person's object read is
   kept, in its memory and in its own storage (one row, written only when it changed): when the tiers' object cannot be
   asked, the person goes by what was read last, else by the deploy's; a failed reading is not tried again for ten
   seconds.  `GET /v1` says the numbers in force (`daily_allowance.tiers`), read the same way.
4. **A person may be given numbers of their own**: a day, at once, or both, each in place of their tier's — whatever
   their tier, until it is taken back (each `null`: the tier's).  The administrator's Admin tab sets them on the
   account's card; the owner's token by the account's id (`POST /admin/users/{user}/allowance`).  They are kept in the
   person's own object (one row), so that an admission reads them with the rest.  `GET /v1/limits` says them
   (`user_quota.own`; `limit` and `concurrency` are already the numbers in force), and the console's overview tells the
   person that an administrator set them.
5. **As a tier's change, a change of numbers takes effect from the next admission**, and what the day has counted stays
   counted: a day's number lowered below what was used leaves none for the day.  Numbers the bounds refuse (a fraction,
   a string, out of bounds) are refused (400 `allowance`) by the console and by the object alike.
6. **An administrator's change of numbers is a change like the others** (ADR 0042): it needs a passkey's touch, or for
   an administrator without a passkey an email-code sign-in within ten minutes; it is kept, before it is taken, in the
   administrators' append-only record (`allowance_tiers`, `allowance_person`, with the numbers) and among the
   administrator's events; one that cannot be kept is not made.

## Consequences

* The numbers are an administrator's to change at once, without a deploy; a deploy no longer changes the numbers in
  force while an administrator's are set (going back to the deploy's is one step).
* A person's calls at once are still bounded by each key's (`KEY_CONCURRENCY`, 2) and each organisation's
  (`ORG_CONCURRENCY`, 4): a person's number above those runs only through several keys and organisations.  The Admin
  tab says so beside the numbers.
* One more object is asked, about once a minute per person at work; its failing changes nothing for a minute and then
  leaves each person on the numbers last read.
* The developers' guide (https://chat.impf.ai/developers) says the numbers it gives are the defaults, and where to read
  the numbers in force.

## Tests

The core (`quota.rs`): the tiers' object as the deploy's, set and taken back; a standard person under an
administrator's numbers, two at once and two a day; a person's own numbers over their tier's, kept across a tier
change and taken back; the bounds; what a person's object read kept.  The API as built (`cloud/api/test`): the owner's
endpoints, a person past the standard five under the tier's eight, `/v1` and `/v1/limits` saying the numbers, their
own number counted and taken back, every out-of-bounds number refused, the deploy's again.  The console in Chromium
(`cloud/console/test`): an administrator sets the standard tier's numbers and the person follows them; gives the
person a day's number of their own, which the person sees; numbers out of bounds refused; taken back; the deploy's
again; each step in the administrators' record.
