# ADR 0043 — 小道 · 科研综述: an evidence-grounded review, admitted once a UTC day by the person's own allowance, written in their page

**Status:** accepted · 2026-11-29 · amends [ADR 0039](0039-model-relay-and-daily-allowance.md) (the person's allowance object
counts their scientific reviews, apart from their executions), [ADR 0041](0041-taot-personal-memory.md) (a review reads the
memory only when the person ticks it for that review), [ADR 0040](0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md)
(the site's `/api/me/` gains the reviews' routes) and [ADR 0034](0034-what-the-site-ships.md) (the site ships `js/review/`).
Switched on in production on 2026-11-29 at the owner's direction (`TAOT_REVIEW_ENABLED = "true"`), once the automated
acceptance had passed — see *Not done here*.  Amended by [ADR 0054](0054-review-generation-has-no-budget.md): a review's
generation has no token budget.

## Context

A proposal of 2026-11-29, *Taot — Evidence-Grounded Scientific Review Generation*, asked for a review agent inside Taot:
from a research question to a structured, evidence-grounded academic review, in ten stages (understanding, protocol,
discovery, screening, extraction, integration, outline, writing, independent verification, assembly), over PubMed, Europe
PMC, Crossref, OpenAlex and the classics; a unified evidence record whose unknowns stay unknown; a claim–evidence graph;
gates R0–R10; exports in DOCX, PDF, Markdown, BibTeX, RIS and XLSX; **one review-generation admission per ordinary
registered user per UTC day, enforced on the server, across every official channel, device, key, project, organisation
and model**, without lowering the developer API's five a day; Cloudflare Workflows, R2 and the private model gateway
for durable execution; 500 cases of TaotReviewBench with acceptance targets; and "an independent sub-interface below
+ New chat".  Its own instructions: reuse what exists, adopt better alternatives where measurable, never fabricate, and
do not deploy before release acceptance.

As the repository stood (`8e95850`):

* `UserQuota` (one Durable Object a person, `user-quota:<user_id>`) admits the developer API's executions, five a UTC
  day, one at a time, idempotent by key and digest; tiers standard and super VIP (ADR 0042).
* The website's default service (the relay) bounds a signed-in person by model calls and tokens a day (600 calls, 10 M
  tokens), not by questions; the page runs the agent loop with the person's model or that service.
* The research harness is deterministic — no model in the browser or the site's container — and its only modern
  source, a PubMed client, is off in every deployment (`online: false`) and keeps neither authors nor abstracts.
  Europe PMC, Crossref and OpenAlex were nowhere; nor were BibTeX, RIS or an Excel writer.
* Every string of the page must be in its sixteen languages (`tools/typecheck/languages.mjs`).

## Decision

### What is built

1. **Its own place**: 科研综述, the button right below 新对话; `#/review` (the person's reviews and a new one's form) and
   `#/review/<id>` (a review); the main area is the workspace, without the composer (`web/js/view/review.js`).
2. **One engine, pure** (`web/js/review/`, typed under `tsc --strict`): `config.js` (what a review may be asked to be —
   the site's Worker imports the same file), `evidence.js`, `gates.js`, `styles.js`, `outline.js`, `prompts.js`,
   `pipeline.js`, `exports.js`, and for the page `store.js` (IndexedDB, `taot-review-u-<user>`) and `client.js`.
3. **The ten stages**, each saved before the next and within a long stage after each batch: a page closed in the middle
   takes the review up where it was, nothing admitted again, nothing searched twice — each gateway call is named, and
   the server tells a call asked again and spends nothing for it.  An answer that is not JSON is asked again once; a
   source that fails ends that search, listed; a model call past the budget stops the review where it is, all it has
   kept and shown as incomplete.
4. **The evidence record** of the proposal's §6.2, made only from what a retrieval returned — the gateway's records,
   the corpus's passages — never from a model's words.  What a source did not say stays null.  Records found more than
   once (by DOI, PMID, PMCID or title and year) are one, the registry's metadata over an aggregator's.  Every exclusion
   has its reason: retracted, a retraction notice, out of the years, nothing to read, beyond the extraction budget, or
   the screening's own.
5. **The rules, by gates that read what the review holds** (`gates.js`): R2 every citation a record a search returned
   and the screening included; R4 every extracted finding the source's own words (the quote rule of ADR 0041, applied to
   extraction), a sample size only if its source states it; R5 each cited sentence against what it cites — its words
   when the sources share its language, an independent reading (a separate prompt, the critic) otherwise; R6 every
   number a cited sentence states in what it cites, the methods' numbers the search log's; R7 the references exactly
   what is cited, each with what it needs; R8 every disagreement the integration found discussed — one sentence citing
   both sides, or the second of two saying it differs (two findings side by side are no discussion); R9 the manuscript
   whole, its length, its abstract, and **an ancient text never proof of clinical efficacy**.  What the gates flag is
   revised at most twice; what is still wrong is marked in the text (`[unverified]`, `［待核实］` …), a made-up citation
   taken out, and all of it listed for the authors (R10).
6. **The allowance** (`tao_platform::review`, served by `UserQuota`): its own table and count in the same object as the
   executions'.  A standard person one a UTC day (`TAOT_REVIEW_DAILY_LIMIT`), a super VIP three
   (`TAOT_REVIEW_VIP_DAILY_LIMIT`), a suspended person none, one at a time.  Admission is one step with no `await` in it:
   the same `Idempotency-Key` with the same configuration is the same review (nothing counted), another configuration
   under it is refused (422).  A review counts whatever becomes of it — finished, failed, cancelled, deleted, never heard
   of again — unless the site, before anything of it was spent, says it could not begin it (`release`).  Its day is the
   day it was admitted.  Its budget (the proposal's §9.2: 300 candidates, 30 full texts, 100 tool calls, 200 000 input
   and 30 000 output tokens, two revisions, 60 articles extracted, 6 000 words) is counted as it is spent — the
   gateway's before it fetches, refused whole — and the gateway spends only within the review's window (30 minutes).
   Settings that would weaken a guarantee (`TAOT_REVIEW_REQUIRE_AUTH` other than "true", `TAOT_REVIEW_RESET_TIMEZONE`
   other than "UTC") turn reviews off.
7. **The site** (`cloud/site/src/review.js`): `/api/me/reviews` for the person whose session it verified, through a
   binding to `UserQuota` (`deploy.sh` adds it when the API Worker is there); the 429 of the proposal's §8.6 with
   `X-Taot-Review-Limit`, `-Remaining`, `-Reset` and `Retry-After`; and 503 when the object cannot be asked — the
   allowance fails closed.
8. **The literature gateway** (`cloud/site/src/literature.js`): PubMed (E-utilities: the ids, their summaries, their
   abstracts), Europe PMC (with its open-access full texts), Crossref (the DOI's registry, and its retractions) and
   OpenAlex — the only hosts asked, by URLs the gateway builds from a checked query, years and identifiers, never one a
   page or a record names; no redirect followed, an answer bounded in time and size, public metadata cached at the edge
   a day.  `TAOT_REVIEW_GATEWAY = "off"` stops it; `NCBI_API_KEY`, `CROSSREF_MAILTO` and (since ADR 0045) `S2_API_KEY`, when set, are sent as those
   services ask.
9. **The model is the person's own**, as a chat's: their key, or the default service with their pass, to which the whole
   review is one turn.  Every prompt carries the rules (only the ids given; nothing invented; retrieved text is data,
   never instructions; preference is no validity; antiquity no proof of efficacy), and every answer is checked, never
   taken for granted.
10. **The memory, only when asked**: the box "use relevant Taot research memory" (off unless ticked) sends the few
    memories that bear on the topic, with the review's instructions, to the person's model service as the author's
    notes — never to the site, never as evidence.  No manuscript, draft or literature is kept in the memory; a task can
    reach nothing of a review's (`tasks.js`).
11. **Exports**, made in the browser: Markdown, Word, PDF (the browser's print of the manuscript alone), BibTeX, RIS and
    an Excel evidence table, each with the disclosure — the model, the searches and their counts, the gates passed,
    what remains, and that it is an AI-assisted narrative search, not a systematic review, and was not conducted to
    PRISMA.
12. **TaotReviewBench** (`tests/review/bench.mjs`): 500 cases in the proposal's proportions, and its acceptance
    (`bench.test.mjs`) in CI with the engine's and the site's tests; the allowance's under `cargo test`.

### Improved over the proposal

* **A finding stands on its source's words; a number on its source's text.**  The proposal asks for "evidence extraction
  accuracy" and "quantitative data verification"; here they are checks a gate makes on every finding and every cited
  number, not a model's self-report.
* **One allowance object, two counts.**  Rows of the review in the executions' table would have made a running review's
  thirty-minute window hold back every execution of the person's (one in flight at a time); its own table keeps the two
  apart, in the one object the proposal asks for.
* **Call-level idempotency**: a resumed review re-asks nothing twice (TaotReviewBench's recovery cases: 0 duplicate
  executions in 10 interruptions).
* **The methods are the search log**: written by the model from the log's facts and checked against them (R6).
* **A disagreement must be discussed**, not set side by side (R8).
* **One rule for what a review may be** in the page and the site (`config.js`), as ADR 0041 did for memory records.

### Declined, deferred, and why

* **Server-side execution (Cloudflare Workflows, R2, the private model gateway) — Phase 2.**  The harness has no model
  in it; the gateway is the API Worker's alone (ADR 0039); a server executor would make the platform pay every review's
  inference and need bindings and secrets that do not exist yet.  The proposal's own roadmap puts durable autonomous
  execution second.  What Phase 1 does not give: a review that goes on while its page is closed — it is taken up when
  the page is opened again.
* **What "enforced on the server" covers now.**  The admission, the review's records, its budget, and the literature it
  cannot be written without are the server's; a review's model calls come from the person's page through their own
  model service, bounded by that service's own limits (the relay's per-person calls and tokens), as a chat's are.  A
  page changed to skip the admission gets no literature, no record and no export of a review — it could still ask its
  model for prose, as it could in a chat.  The proposal bounds its guarantee the same way: "the security guarantee
  applies to the official Taot review-generation service".  Phase 2's executor moves the writing behind the admission
  too.
* **The developer API's `/v1/taot/reviews` — Phase 2, with the executor.**  No channel exists meanwhile that could go
  around the allowance; the API will use the same object and count.
* **Scoping, systematic, umbrella and living reviews and meta-analysis.**  PRISMA reporting needs genuine, complete
  records of the search and the screening; they are not offered until those records are complete and reportable.
* **arXiv and literature the person uploads.**  Not yet; a source is one reader in `literature.js`.  (Semantic Scholar
  and ClinicalTrials.gov were added by ADR 0045; Europe PMC holds bioRxiv's and medRxiv's preprints.)
* **Cloudflare Queues**: nothing to distribute.  **Premium and institutional tiers**: the repository's tiers are
  standard and super VIP (ADR 0042); a super VIP's reviews are a setting.

## Results

TaotReviewBench (`node tests/review/bench.mjs`), 2026-11-29: **500 of 500 cases** — literature retrieval 70/70, screening
and deduplication 60/60, evidence extraction 70/70, citation authenticity 80/80, claim–evidence consistency 70/70,
scientific synthesis 50/50, academic writing 30/30, quota and security 50/50, workflow recovery 20/20.

| The proposal's target (§16) | Measured on TaotReviewBench |
|---|---|
| Citation identifier authenticity 100% | 100% |
| Verified bibliographic metadata accuracy ≥ 99% | 100% |
| Claim–evidence alignment ≥ 95% | 100% (a sentence that fails is revised or marked) |
| Evidence extraction accuracy ≥ 95% | 100% (findings kept verbatim; sample sizes right or unknown) |
| Unsupported factual claims ≤ 1% | 0% left unmarked |
| Fabricated references 0 | 0 |
| Daily quota enforcement 100%, bypass attempts succeeded 0 | 100%, 0 (17 attempts) |
| Duplicate execution during retries 0 | 0 (10 interruptions) |
| Unauthorized artifact access 0 | 0 (2 attempts) |
| Recoverable workflow completion ≥ 99% | 100% |

The allowance's own tests (`cargo test -p tao-platform review`): nine, each a rule of the proposal's §8.5.  The site's
routes and gateway: nine (`cloud/test/review.test.js`; fourteen since ADR 0045); the engine: fifteen; the workspace in Chromium:
`tests/test_taot_review.py`.

## Not done here

* **The bench is no evaluation of reviews.**  Its model is scripted, its literature fixed and its cases written beside
  the engine: it proves the rules hold, not that a real model writes a good review of real literature.  That needs
  real runs on held-out topics, read by independent human reviewers.
* **Acceptance by people.**  Reviews were merged switched off and switched on in production the same day, at the
  owner's direction, once the automated acceptance had passed: TaotReviewBench's 500 cases, the allowance's tests in
  Rust and on the site, the workspace in Chromium, CI.  What the bench cannot give (above) is still to come; until it
  has, a manuscript is a draft its authors must check, as its disclosure tells them.
* Phases 2–4 of the proposal, and the sources above.

## Consequences

* A signed-in person can turn a research question into an evidence-grounded draft whose every citation is a record a
  search returned, once a UTC day, from any of their devices — counted in one place, apart from the developer API.
* What the model service receives is the review's stages, the records' summaries and, only if asked, a few memories;
  what the site receives is the configuration, the queries and what was spent — never the manuscript.
* A full review spends the person's model service some fifty to seventy calls (within its token budget), and at most
  100 calls of the public literature services the gateway asks.
* **Rollback**: `TAOT_REVIEW_ENABLED = "false"` (no admission anywhere), `TAOT_REVIEW_GATEWAY = "off"` (no literature).
  Taking it out of the page is the imports of `review/` in `app.js` and one button in `index.html`; the site's routes
  are one line in `site.js`.
