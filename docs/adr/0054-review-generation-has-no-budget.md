# ADR 0054 — 小道 · 科研综述: a review's generation has no budget

**Status:** accepted · 2026-12-15 · amends [ADR 0043](0043-taot-scientific-review.md) (a review's budget).

## Context

Each review had a budget of its own (ADR 0043): 300 candidate records, 30 full texts and 100 calls of the literature
gateway, two revision rounds, 60 articles read in detail, 6 000 words — and 200 000 input and 30 000 output tokens of
its model.  The tokens were the one part of it that stopped a review.  A model call that the token budget could not
hold failed the review where it was ("综述用完了它的预算"), with what it had done kept and marked unfinished, and the
page offered no way to go on: the person's one review of the day ended without its manuscript.  The editing pass and
the reading of the whole for its coherence were left out, listed under R9, when too little of it was left.

The owner's direction: no budget for a review's generation (综述生成不设预算).

## Decision

**A review's generation — what its model reads and writes — has no budget.**

* The page asks the model without first weighing what is left of a budget, and never stops a review for its tokens
  (`pipeline.js`: `ask`).  Every call still has its own output cap, and every call's tokens are still counted, reported
  to the site and shown to the person ("模型 … 次 · 输入 … / 输出 … tokens").  A report refused for any reason — a review
  that has ended, a server that still bounds tokens — stops nothing: the page's own count stands.
* The editing pass and the reading of the whole are made in every review.
* The person's allowance object counts a review's tokens and never refuses them (`tao_platform::review`: `Budget`
  holds no bound for them, and what a review is told of its budget names none).
  `TAOT_REVIEW_MAX_INPUT_TOKENS` and `TAOT_REVIEW_MAX_OUTPUT_TOKENS` are gone.
* A review that its token budget stopped before can be continued (继续).  It is taken up at the stage where it stopped,
  as any failed review is, and its notice says that the budget is gone.

**What still bounds a review is unchanged.**

* **The allowance:** one review a UTC day for a standard person, three for a super VIP, none while suspended, one at a
  time — admitted once and counted however it ends.  Sign-in is required.
* **What it fetches:** the gateway's 100 calls, 300 candidate records and 30 full texts, within 30 minutes of its
  admission.  These spare the public literature services, and they never stopped a review: a search they refuse ends
  that stage's searching, listed, and the review goes on with what it found.
* **Its own shape**, which is what bounds its model calls now:
  * the records it screens (at most 300, in batches);
  * the articles it reads in detail (60);
  * two revision rounds, still counted and bounded by the server;
  * one search relaxed at most once;
  * its sections and its length (at most 6 000 words);
  * one more ask when an answer's JSON does not parse.

  No step of it loops on a model's answer, so it cannot run on without end.
* **The model service's own limits.**
  * The default service bounds every visitor by calls and tokens: 30 calls a minute, 600 calls and 10 million tokens
    a day (`relay/wrangler.toml`), with totals for all visitors.
  * A person's own key is bounded by their own provider.

## Consequences

* A review is no longer cut short by its tokens: it runs to its manuscript, or stops only when the person stops it or
  something fails.  A failure of the model service (its daily limit, an error) can still stop a review, and that review
  can be continued.
* A review may now spend more of the person's model service than 230 000 tokens.  On the default service that spend
  counts against the visitor's own day of it.  On their own key it is theirs, and the workspace shows what it spent as
  it goes.
* The site still sees every token a review reports. What it counts is a record, not a limit.
* Quota enforcement, authorization, evidence validation and the operational limits that protect the literature
  services are unchanged, and their tests are unchanged.
* Tests:
  * `tests/review/engine.test.mjs`: a review with bounds far below what it spends runs to its end and makes the editing
    pass and the coherence reading; a server that refuses its token reports stops nothing; a review stopped by the old
    budget, taken up, finishes.
  * `cloud/test/review.test.js`: tokens far past any old bound are counted through the site's route.
  * The Rust tests of `tao_platform::review`: tokens counted and never refused; the revisions and the gateway still
    bounded; the budget a review is told names no bound for its tokens.
