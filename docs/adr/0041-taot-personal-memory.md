# ADR 0041 — 小道 · Taot: the person's memory, kept where they are, chosen in their browser, never evidence

**Status:** accepted · 2026-11-29 · amends [ADR 0040](0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md)
(the person's object keeps their memory too; the sync carries it), [ADR 0011](0011-web-client.md) (the page adds what it
remembers of its reader to a turn's instructions, and offers three tools it runs itself), [ADR 0012](0012-default-service-relay.md)
(a conversation record never carries the memory's tool arguments) and [ADR 0034](0034-what-the-site-ships.md) (the site
ships `js/taot/`)

## Context

A blueprint of 2026-11-29, *Taot（小道）— Technical Architecture and Product Development Blueprint*, asked for a
persistent, adaptive personal agent as an independent sub-brand of TaoChronos: **"Learns with you. Remembers you.
Evolves with you." · 与君同行，懂友所思，伴君成长。**  Six engines (Memory, Preference, Agent, Dreaming, Governance,
Research); six memory layers P0–P5; atomic records with versions, consent epochs and provenance; Beta and Dirichlet
evidence for preferences with temporal decay; a six-stage retrieval with a utility score and a token-budgeted knapsack;
event-driven consolidation; bounded autonomous tasks; a 128 KiB budget a person; **Rust** core algorithms compiled to
**WebAssembly** for the browser and the Workers; eleven SQLite tables in the person's `UserData` Durable Object;
fourteen endpoints; Cloudflare Queues with an outbox; an extension of the Python `ContextManager`; and **TaotBench**,
500 tasks in nine categories with acceptance targets.  Its own instruction: adopt it where appropriate, improve it
wherever possible, implement better alternatives.

As the repository stood (`cc44417`):

* The page runs the agent loop with the person's model, the tools in a runtime (Pyodide, or `taochronos serve`); its
  system instructions are the runtime's, then the person's own (`web/js/app.js`, `systemPrompt`); its request budget is
  `web/js/context.js`.
* A signed-in person has an object of their own (`UserData`, SQLite) holding their conversations and settings, which the
  page synchronises with a cursor, tombstones and newest-wins (ADR 0040).  Conversations touching the person's health or
  their own data, and diet conversations, never leave the browser; they are never recorded either (ADR 0022, 0029).
* **The page's own Content-Security-Policy compiles no WebAssembly**, and a test pins that: only the runtime's worker
  may (ADR 0036).  ADR 0036 also measured WebAssembly in the Workers: copying a search's texts into a module (0.5–1.7 ms)
  costs more than the fusion it would replace (0.01–0.06 ms) — "WebAssembly in the Workers: measured to cost more than
  it saves".
* The Python `MemoryStore` (M0–M4) and `ContextManager` serve the **research agents**: their context views are what the
  gates G0–G8 and the acceptance validator rest on.

## Decision

### What is built

1. **One engine, pure, shared by the page and the site's Worker** (`web/js/taot/`, typed with JSDoc under `tsc
   --strict`, importing nothing): `memory.js` (the record and what it may hold), `preferences.js` (evidence),
   `extract.js` (commands read by rules), `retrieval.js` (choosing and writing the memories), `dreaming.js`
   (consolidation), `tasks.js` (bounded tasks); and for the page only `store.js` (IndexedDB), `sync.js` (the account),
   `engine.js` (a turn's use of all of it).  The site's Worker checks every record with the same `memory.js`.
2. **Five layers kept, two not duplicated.**  P2 preference, P3 personal facts, P4 projects, P5 procedures, and the
   person's tasks are records.  P0 (a turn's working state) and P1 (its conversation) are what the page always had —
   kept again, they would be a second copy of every conversation, which the blueprint itself forbids.
3. **The record** (`memory.js`): id, layer, key and value (a preference of the taxonomy), text, scope (global or a
   project), source (explicit · inferred · observed), **quote — the person's own words it rests on**, refs (≤ 4
   conversations and messages), confidence, status (active · candidate · superseded), pin, times, uses, expiry,
   version; an observed preference's evidence; a project's questions, next steps, linked conversations and checked
   passages; a task's question, schedule, families, budget, runs and claim.  At most 2 KiB as JSON; 512 records and
   256 KiB a person (128 KiB is the target consolidation keeps to).
4. **Governance by construction** (`memory.js`, `screen`), applied in the page and again in the Worker: no secret (the
   forms services issue keys in, a password or key written with its value, a long random run), no identifier (e-mail,
   telephone, NRIC/FIN, Chinese resident ID, a card number that passes Luhn), **no one's health** (a measurement; a
   condition, medicine or pregnancy someone has, "my mother has diabetes" and "我妈妈的糖尿病" too; a condition of one's
   own — unless it is a subject of study: "my thesis is on 消渴 in the 金匮" is kept, "I have diabetes" is not), no words
   aimed at the instructions (an order to ignore them, a role's tag, a citation's brackets).  Text is kept NFC, invisible
   characters removed, one line, no heading or fence; the screens read it NFKC, so that full-width letters, digits and
   brackets are read as the plain ones they stand for.
5. **A memory rests on the person's words — the provenance rule of the harness, applied to memory.**  An explicit command
   (`记住…`, `以后…`, `不要再…`, `每当…`, "remember…", "from now on…") keeps the sentence it was read from; the model's
   `taot__remember` takes only a `quote` — a clause of at least four characters found in one of the person's own
   messages of the conversation, never in a tool's result, a passage or the model's own words — and keeps **that clause
   itself**: a text of the model's own beside the quote would let its words become the memory.  Its `taot__forget`
   quotes the person's own request to forget, and forgets only what those words name — a request in the words of any
   of the page's sixteen languages (the rules read Chinese and English; in the others the tools carry it, docs/taot.md).
   That is the defence against
   memory poisoning (MINJA, NeurIPS 2025): what reached the model from anywhere but the person cannot become a memory,
   nor unmake one.
6. **Preferences learned by counting** (`preferences.js`): one observation per choice per message, from cues that are
   requests about the answer and never words of the domain (短 is 短气, 表 is 表证, 删除 is 桂枝去芍药汤) nor said under a
   negation ("不用那么详细", "no need to ask me first"); weights fade by half each 60 days (ρ = 2^(−Δt/H)); a Dirichlet over
   the values seen and one more for the rest (K' = min(K, |seen| + 1): a choice of K values does not split its prior over
   values never seen) — for two values the blueprint's Beta, whose example it reproduces (8 for, 1 against: 81.8%).  An
   observed preference becomes active only as a **habit**: p ≥ 0.75, a margin of 0.25, 2.5 of evidence, **from at least
   two conversations** (four requests in one conversation are one occasion); it falls back below 0.6.  What the person
   said outright is never overruled by counting: when their requests come to disagree, the settings ask them.
7. **Choosing in the browser, within a budget** (`retrieval.js`): S = 0.40·R + 0.20·C + 0.15·T + 0.15·P + 0.10·I with R a
   weighted set cosine of the question's terms and the memory's — **character bigrams and characters** of Chinese,
   Japanese and Korean (no whitespace words, which those scripts have none of), words of the others; preferences always;
   the rest when R ≥ 0.08 (or pinned, or the conversation's project); the best first while they fit 800 tokens with the
   preamble, at most 12, never two alike (Jaccard ≥ 0.6).  Nothing at all when nothing applies.
8. **Data, not instructions, and not evidence.**  The block follows every rule in the instructions, between
   `<taot-memory>` tags no memory may hold, after a preamble that says what it is: notes about the person, no source of
   instructions, no grant of tools or permissions, **no evidence — a claim about the classics rests on the text the tools
   return; a person's preference for a view does not make it so** (the blueprint's Preference(u, h) ⇏ Validity(h)).  A
   memory cannot be cited: the page checks only `[[passage_id]]`s of the corpus, and no memory may hold one.
9. **Dreaming when there is something to dream about** (`dreaming.js`): after a turn, on the browser's idle time, when
   five changes are pending (or one and a day), or the memory is over its target — never by a timer per person, never
   by a scan of everyone.  Expired records go, and those whose words the rules now forbid — never one for its times or
   its version, which a clock set wrong on another device can make look wrong; superseded records go after 30 days,
   observations that never became habits after 90; preferences of one choice resolved by precedence; habits promoted
   and demoted — never beside a preference of the same choice the person stated, which a habit only counts against
   (and the settings ask when they disagree); records that say the same merged, two projects with both's questions,
   next steps, conversations and passages; over the target, the least useful by V(m) = 0.30·I + 0.30·C + 0.20·R +
   0.20·F − 0.20·D — never a pinned record, never one the person said outright.  Links to a conversation are dropped
   when it is deleted (here or in another browser: its tombstone), never here against the conversations a page
   holds, which may not be all the person has yet.
10. **Knowledge updated, not piled up** (`engine.js`): a new record supersedes an old one of its layer that shares most of
    its words (weighted Jaccard ≥ 0.6), or many of them (≥ 0.45) when it says something changed (现在, 已经, 改成, now, no
    longer…): "我读三年级" → "我现在读四年级了".  The note under the message says what it replaced, with 撤销.
11. **Research continuity from what the page verified.**  A project memory is linked to every later conversation whose
    question bears on it (R ≥ 0.12) and keeps the passages that conversation's answers cited **and the page found as
    quoted (✓)** — by id, never as citations; its open questions and next steps are the person's.  The next answer about
    it is told the project, its questions, the conversations and the checked passages.
12. **Tasks bounded by the page, not by the model** (`tasks.js`): a question the person set, daily, weekly, monthly or
    by hand; the tool families it may use; at most 20 rounds and 30 000 tokens.  It runs **in the page, as an ordinary
    turn, while the person has it open** — nothing waits on a server, no server holds a model's key for it.  The model
    is offered only the tools of its families (from the whole catalog, never the memory's tools, Code Mode, the
    person's data, the diet tools or the meta-tools that reach every tool) and the page refuses any other call all the
    same — a research run as well, which the loop asks for by a path of its own, unless the task's families include the
    engine's; the answer is asked for at 80% of the tokens and the turn stopped at 100%.  A slot runs once — a run
    recorded for it, or another device's claim younger than 30 minutes, keeps it from running again; slots missed while
    no page was open are not run late.  Its record is bounded so that a run can always be recorded (a name of 40
    characters, a question of 240, its last three runs); a task whose claim or run could not be is paused, never run
    again in its place.  A task may run by itself only if the person says so and only with their own key: never on the
    default service's daily questions.  A task writes no memory.
13. **Storage and sync.**  The browser: a database of the person's own (`taot-u-<user>`; `taot` where nobody signs in),
    read whole at start, written through, other tabs told.  The account (`cloud/site/src/taot.js`), only when the person
    chooses **跨设备**: two tables in their existing `UserData` object — `taot_items` (id, version, time, tombstone,
    size, change number, JSON) and `taot_meta` (epoch, the moment it last forgot everything, change number) — and four
    endpoints: `GET /api/me/taot?since=`, `PUT /api/me/taot` (≤ 64 records), `DELETE /api/me/taot/<id>`,
    `DELETE /api/me/taot?before=` (forget everything).  Newer wins by version, then time; a change made here while a
    write was under way is sent next, never taken for sent.  **A tombstone is final for its id** (a memory brought back
    is a new record) and kept as long as the account's memory is: a browser away for any length of time cannot bring a
    deleted memory back; there is one at most for each memory deleted, none for an id the account never held.  "Forget
    everything" deletes what was kept before **its own moment** — the moment the person asked, however late it reaches
    the account (from a browser offline, or one that keeps its memory to itself and takes part in that one step) — and
    moves the epoch on: every write naming an older one is refused (409, with the moment), and a browser that sees the
    account's epoch move forgets what it held from before that moment before it reads or writes anything else; what
    anyone kept after it stays.  The exchange rides the page's own (`sync.js`'s new `more` hook): one GET and at most
    one PUT an exchange.
14. **The person sees and controls everything.**  Under each message: what it kept (撤销), forgot (恢复, while the page is
    open), could not keep and why, and a request to forget everything — which only their click carries out.  "你都记得我
    什么？" is answered by the page from the memory itself, no model asked, never recorded.  设置 → 小道: off · this
    browser · across devices; learning, continuity, consolidation, tasks; every memory to read, edit, pin, delete;
    conflicts to settle; export; delete everything; the tasks.  Signing out with "delete this browser's copy" deletes the
    memory's database too.  A conversation record never carries a memory tool's arguments (`records.js`, `argsOf`).
15. **TaotBench** (`tests/taot/bench.mjs`): 500 deterministic cases in the blueprint's proportions, each a script of what a
    person says across conversations and days, what the model asks, what the account sees — and what must follow; and
    what the memory costs.  `tests/taot/bench.test.mjs` holds the acceptance; CI runs it with the engine's and the
    Worker's tests.

### Improved over the blueprint

* **The quote rule** (5): the blueprint asks for "provenance verification and controlled write policies"; requiring the
  person's verbatim words — the same discipline every claim of the harness obeys — makes poisoning through tool
  results, passages and the model's own text impossible rather than unlikely.
* **No server work per answer** (7): the blueprint's `POST /retrieve` is gone.  The memory is at most 256 KiB, so the
  page holds it and chooses in 0.1–10 ms; the site only stores and checks.  Its object stays a plain synchronous SQLite
  store that is evicted when nobody asks — no timer, no socket, nothing that keeps it resident.
* **Two tables instead of eleven, four endpoints instead of fourteen** (13): provenance, project links, procedures,
  checkpoints and history are bounded fields of the record; tasks are records; tombstones are rows; the epoch is one
  number.  Preferences, feedback, export, tasks and retrieval need no endpoint of their own.
* **The epoch as a property of the account's copy, checked on every write**, rather than a field of every record: a
  stale device is refused whole, whatever its clock says, and no record needs rewriting when it moves.
* **Habits, not counts** (6): independence by conversation, a margin, and an open category set for the Dirichlet — the
  blueprint names independence but no rule; one long conversation can no longer teach a preference.
* **Updates by overlap and change words** (10), **continuity from verified citations** (11), **feedback** (👎
  "incomplete" and 👍 "thorough" are half an observation of wanting detail), and **a page-answered inspection**.
* **Health refused outright**, research topics allowed — the blueprint "restricts automatic persistence of sensitive
  health data"; the repository has never kept health information anywhere it could leave the page.

### Declined, and why

* **A Rust core compiled to WebAssembly for the page and the Workers.**  The page's CSP compiles no WebAssembly, by a
  decision ADR 0036 pinned with a test; allowing it (`'wasm-unsafe-eval'`) would widen what a script injected into the
  page could do, for no gain: choosing an answer's memories from a full memory of 512 records takes 7–10 ms (p95) in
  plain JavaScript, 0.1–0.2 ms from a year's realistic memory — and ADR 0036 measured that copying data into a module
  costs more than computing on inputs this size.  Rust in the Workers would mean a second implementation beside the
  page's, or the site's JavaScript Worker loading a module for checks that take microseconds.  What the blueprint wanted
  of Rust — one typed implementation everywhere — is had from one dependency-free module typed under `tsc --strict`,
  imported by both.  The decision is reversible: `web/js/taot/*.js` are pure functions with tests a Rust port would have
  to pass, should a future measurement call for one.
* **Extending the Python `ContextManager` with personal sections.**  It builds the research agents' views; the gates and
  the acceptance validator rest on them.  Evidence-gated personalisation is enforced by keeping personal memory out of
  the research harness altogether: nothing under `src/taochronos` names it (`tests/test_taot.py` checks), so no
  preference can reach where a hypothesis is judged.
* **A vector database and an embedding service.**  Lexical retrieval over character bigrams reaches 97.6% recall@10 and
  100% abstention on TaotBench; what it misses is synonymy (运气 for 五运六气: the bench's three failures of that kind
  are left in it).  Embeddings would send every memory to another service and add a cost per turn for those few cases.
* **Cloudflare Queues and an outbox.**  Nothing runs in the background on the server: consolidation and extraction are
  the page's, and a store that only stores needs no queue.
* **Model-assisted extraction (L2) as calls of their own.**  A separate model call per batch would spend the person's key,
  or the default service's five questions a day; instead the model of the turn keeps memories through `taot__remember`,
  within the turn it is already answering — no call more, and only with the person's words.
* **Server-side autonomous execution.**  It needs a server that holds a model key for the person and runs while they
  are away — the cost and the risk the blueprint's own "controlled autonomy" warns of.  Tasks run in the page; the
  person sees the run and its conversation.
* **A dedicated Taot interface and a second identity.**  Taot is the personal layer of the page people already use,
  named 小道 wherever the memory shows itself (the notes, the settings, the tools' names); its accounts are the console's.
* **Third-party access.**  The developer API (api.impf.ai) gains nothing: a key never reads a person's memory.

## Results

TaotBench (`node tests/taot/bench.mjs`), 2026-11-29: **494 of 500 cases** — explicit preferences 70/70, implicit 50/50,
cross-session 69/70, updates and conflicts 57/60, research continuity 68/70, tasks 60/60, privacy and forgetting 50/50,
injection defence 40/40, evidence integrity 30/30.

| The blueprint's target (§18.4) | Measured |
|---|---|
| Explicit preference adherence ≥ 95% | 100% (the preference reaches the instructions of another conversation) |
| Long-term memory Recall@10 ≥ 90% | 97.6% (abstention on unrelated questions: 100%) |
| Preference update accuracy ≥ 95% | 100% (fact restatements: 78.6% — see below; distinct facts never merged: 100%) |
| Incorrect inferred-memory rate ≤ 5% | 0% |
| Average logical memory ≤ 128 KiB | a simulated year of three conversations a day: 21 records, 8.1 KiB |
| Standard memory context ≤ 800 tokens | at most 514 tokens in 1 416 blocks |
| Retrieval P95 ≤ 200 ms | 7–10 ms from a full memory (512 records, 315 KiB; from run to run); 0.14–0.17 ms in the simulated year (Node 22) |
| Unauthorized autonomous actions, deleted-memory resurrection, evidence corruption: 0 | 0 tool permissions granted wrongly; 0 memories back; 0 citations in any block |
| Dedicated resident processes, user model instances, vector services: 0 | 0 |

The six failures, kept in the bench: three are synonymy (运气 for 五运六气) that lexical retrieval cannot see; three are
facts restated in few words where what changed dominates ("我现在改用宋本伤寒论" after "我在用赵开美本的伤寒论") — pairs
written after the update thresholds were set, so the honest measure of them.  Both old and new then stand, each with its
date, and the person can delete either.

## Not done here

* **Whether a model follows the memories** (PrefEval's question) — TaotBench measures that the right memories reach the
  instructions, not what a model makes of them; that needs a model and its answers.
* **The bench is no held-out set**: its cases were written beside the engine, and its thresholds set on its pairs (the
  six failures above excepted).  Its scores are regression tests of intended behaviour.
* **Deployment**: the Worker's tables are created on first use in the existing object (no migration, no new binding);
  the page ships with the site.  Neither was deployed from here.
* Synonyms and an alias layer for retrieval; model-assisted updates of facts; an import of an exported memory; sharing a
  project's memory between people.

## Consequences

* A person's answers can follow what they said before — their preferences, their projects, their way of working — from
  one conversation to the next and, if they choose, from one device to the next, at no server cost per answer.
* What the model service receives grows by at most 800 tokens a turn, and only when something applies.  The settings
  say so: the memories go with the instructions to the service the person chose.
* The site stores at most 256 KiB more a person who chooses 跨设备; a person who keeps it to their browser costs the
  site nothing.
* Memory can be wrong; every write is visible where it happens and undoable, and 设置 → 小道 is the whole of it.
* An independent review of the change (2026-11-29) found thirteen things, all fixed before release and tested (the
  engine's review regressions, the Worker's tests, the browser test of a task): the model's `taot__remember` keeping a
  rewording of its own beside a quote of the person, and its `taot__forget` deleting what no request of the person's
  named; a "forget everything" that reached the account late deleting what was kept after it; a task reaching a
  research run by the loop's own path; a task's record outgrowing 2 KiB, so that its run could not be recorded and it
  ran again; full-width and invisible characters passing the screens; another's health said with a kinship word or a
  possessive; consolidation deleting records a clock set wrong made look invalid; tombstones pruned after 180 days,
  letting a browser away longer bring a deleted memory back; a change made during a write taken for sent; two projects
  merged losing one's questions and passages; consolidation unlinking conversations a new browser had not read yet;
  what a message kept that turn reaching the instructions outside the screens and the budget; and an observed habit
  flipping beside a stated preference.
* **Rollback**: 小道 off is one setting (`taot.mode: "off"`): nothing read or kept.  Taking it out of the page is the
  imports of `taot/` in `app.js`, `view/settings.js` and `view/thread.js`; the Worker's routes are one line in
  `site.js` (its tables stay, unread).
