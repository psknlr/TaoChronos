# ADR 0048 — 小道 · 科研综述: a review shaped by its question, gated by its evidence, released only clean

**Status:** accepted · 2026-12-04 · amends [ADR 0043](0043-taot-scientific-review.md) and [ADR 0045](0045-review-figures-breadth-and-prose.md).

## Context

The owner read reviews the engine wrote on a question of the classics (lung cancer and its classical names) and set out
what was wrong, stage by stage:

* **Its shape.**  A review of the classics was poured into the modern template: "Current Clinical Progress" and
  "Molecular Mechanisms" written with no evidence under them, filled with apologies ("no relevant records are available
  in the provided evidence").
* **Its classics.**  The search asked for the modern disease's names, not the classical ones (息贲, 肺积, 肺岩, 肺痿,
  肺痈, 肺胀, 积聚 …); its excerpts were cut mid-phrase ("则肺胀肺"); passages about something else came in through an
  alias (噦 through 咳逆), as did philological debates and paediatrics alone; one quotation copied through five books
  counted as five sources; a Japanese work (丹波元坚, 杂病广要) stood under a Chinese dynasty; a passage holding 水针
  stood as an ancient source; 马兜铃 and 关木通 were quoted without a word on their toxicity; the runtime's
  `literature.modern_evidence` returned nothing.
* **Its synthesis.**  Records in Table 1 were cited nowhere; the references listed what the text never cited; the
  disclaimer that the classics prove no efficacy was said in every section; a disagreement R8 found was never written in.
* **Its verification.**  R9 read "this does not establish its efficacy" as a claim of efficacy; the methods, Figure 1
  and the disclosure gave three sets of numbers; a sentence that failed stood in the manuscript, marked.
* **Its release.**  The manuscript held the review's internals: `[[ev_000017]]` anchors, `［待核实］` marks,
  `classical_text`, `TaoChronos corpus, tab_390_…` in its references, the words of its checks, its audit log.

## Decision

**Stage 1 — the question decides the shape** (outline.js).  The understanding of the question names its archetype:
*historical* (the classics, as the history of an idea), *clinical* (the modern evidence) or *translational* (the two
read together); the literature the person chose overrides it (the classics alone → historical; the modern alone →
clinical).  The historical shape is a historiography: *Nosological Evolution and Modern Correspondence → Diachronic
Evolution of Etiology and Pathogenesis → Therapeutic Principles, Formulas and Lineage Transmission → Modern Integration
and Clinical Positioning*, with an introduction, methods, limitations and conclusions about it.  **The evidence gate**:
the records are assigned to sections (by the evidence matrix, else by their kind) before the outline is written; a
section with none is left out and the boundary is said once, in the methods and the introduction ("the review does not
cover …"); a section with one record joins its neighbour, its thinness said there; a modern section holds modern records
only.  A sentence about the review's own evidence base ("in the provided evidence", "现有证据库") is never content (R9).

**Stage 2 — the classics searched as the classics name things** (classics.js, pipeline.js `searchClassical`).  Three
tiers of names, with the modern disease's own names beside them.  The first tier is the condition's core names in the
classics (the protocol's and the understanding's).  The second is the anchors: the names used by the passages that the
bridge's 今病溯古 (`bridge.reverse`) finds.  The third is its findings, searched only two together, since one alone puts a
passage on no topic.  This is one vocabulary for the plan, the searches and R1, and every concept is searched for under
one of its names.  As many names are searched as the classics' share of the calls lets each be searched in every era
(seven at most, four in a review of both literatures), each once without date bounds and once within each of four eras
(pre-Qin and Han ≤ 220; Wei–Jin to Sui–Tang and the Five Dynasties 221–959; Song, Jin and Yuan 960–1367; Ming and Qing
1368–1911).  The hits are merged by passage and ranked by their match × (1 + 0.6 × the canon's prior of their work); the
prior is 1 − ln rank / ln (N + 1) from `classics.canon` (要籍).  A selection keeps at least two for each era with any and
the earliest witness of each foundational classic (内经, 难经, 伤寒, 金匮, 病源, 千金), so that one dynasty does not
fill the review.  The passages ranked below it are counted in the flow on a line of their own, never screened.  Every
passage kept is read whole before it is screened (`classics.get_passage`; a short one with the passages before and
after it, marked as context), never on its 120-character search card ("…則肺脹肺"); one that could not be read is set
aside with that reason.  The classical search takes at most 40 of the review's 100 calls when it reads both
literatures, and 70 when it reads the classics alone (a passage whose whole text came on its search card is read once
more at extraction, for its edition, within the review's budget).  The modern search tries simpler queries once when the protocol's find next to
nothing (never for a review of the classics alone), and asks for guidelines and consensus statements and the
experience of eminent clinicians (名老中医, 国医大师).

**Stage 3 — what comes in is relevant, one, and true to its time.**  The screening judges a classical passage by what it
says about the condition (not a word it shares with it); its relevance exclusions are named as such in the flow.  The
same quotation in several books is folded into the earliest (normalised text — punctuation, simplified and traditional
forms, 欬/咳, 萎/痿 — and Jaccard similarity of character shingles above 0.80), counted among the duplicates.  The
corpus's editions of one work cut its text in other places (顾从德本 against 林亿校正本 of the 素问, 邓珍本 against the
Ming printing of the 金匮), so a passage in one is a fragment of the other's and their Jaccard falls to 0.4–0.6: two
witnesses of one work (the canon's title) and one date, in two books, are one passage too when one holds 0.80 of the
other's shingles.  A later book quoting a passage is folded only by the Jaccard; a commentary, which the corpus dates by
its commentator, never into its base text.  Run against the runtime over the whole web corpus, the lung review's
classical search folded four such pairs the Jaccard alone had kept.  A passage of a later layer than its book (王冰's
注 in the 素问, the 集注's Song commentators) keeps its own period beside its book's, and the screening and the text
date it by that.  A passage quoting an earlier work is marked as a secondary quotation.  A passage holding a modern term (水针, antibiotics, cells …)
is excluded as an anachronism; a work written outside China is dated by its country and era (日本·江户, 朝鲜·李朝 …),
in the corpus's catalogue and at the review; a toxic herb (马兜铃, 青木香, 关木通 …) the text names carries a safety note.

**Stage 4 — one set of records, one argument.**  The evidence matrix gives each included record its book or journal,
date, topics, the sections it bears on and whether it is a primary source.  **Coverage**: an included record the text
cites nowhere is first asked to be cited where it bears (R_table_sync's repair), then left out with its reason ("not
synthesized"), counted in the flow — the text, the tables and the references are the same records.  A historical
section's sources are given to it in the order of their dates, and R_chrono_order asks for that order where it is lost.
One reading of the whole for its coherence (a transition, one name for one thing — 肺痿, never 肺萎 beside it — a point
made twice) whose each edit is kept only if its sentence keeps its citations and numbers.  The disclaimer about the
classics is said once, in the introduction, the limitations or the conclusions (and the abstract's conclusion); R9
flags it elsewhere.

**Stage 5 — verification that repairs, then withholds; a release gate no setting lifts** (gates.js, release.js).
Citation anchors are made one form before anything reads them (`[[ev_000017]]`, `【ev_17】`, `(ev_000017)` →
`[ev_000017]`).  R8 and R_table_sync and R_chrono_order hand the reviser repairs, not only flags; at most two rounds.
What still fails is withheld from the text — never marked in it — and listed with why.  R9 reads a denial as no claim
(clause-bounded negation in nine languages, and the independent reading's own judgement where it gave one).  New rules:
R_table_sync (text = tables = references), R_prisma_math (identified − duplicates − ranked out = screened; screened − excluded =
included; the methods' numbers are one sentence the page writes from the search log, never the model),
R_chrono_order, R_anachronism_safety.  **The release gate** reads the manuscript as its reader will — title, abstract,
keywords, sections, tables, references — for an evidence id, a verification mark, an internal field or identifier, an
instruction or a check's record; at assembly a sentence holding one is withheld, and while one remains (an author's
edit) the Markdown, Word and PDF of the text are refused.  The audit is its own export, the verification report, never
part of the manuscript: each gate; every search and what it found (their counts add up to the flow's identified); the
classical search (its names, each era's passages found and selected, those ranked below the selection, those read whole,
the quotations traced); each duplicate removed and the record it was folded into; each record excluded at screening with
its identifier and reason; what was withheld and why; what is left, an issue raised by several sentences said once.

**Stage 6 — a bibliography a journal would print.**  A classical work is cited by its period, author, title, juan and
chapter, and edition (GB/T 7714: `（东汉）张机. 伤寒论: 卷二 · 辨太阳病脉证并治上[M]. 明万历二十七年赵开美刻本.`; the
runtime's `classics.get_passage` now gives the edition, and so does the site's D1 backup, from the book's record); the
corpus's ids stay in the evidence table (where a classical passage also has its period, edition, the work it quotes and
the other names it was found under) and the report.
The manuscript's Chinese is made one script and one form of each term (harmonize), its quotations kept as written.

## Consequences

* A review of the classics reads as the history it is, with no empty modern sections; one of the modern literature as a
  clinical review; the person sees which in the log ("the review's shape: historical").
* Fewer, longer, earlier and more relevant classical sources, with their era spread visible in the classical sources'
  table; the duplicates and the anachronisms in the flow's own boxes.
* A finished review's numbers agree wherever they are stated; its references are its citations; its exported text holds
  nothing of the machinery that made it.
* Reviews written before this change open as they were, their marked sentences withheld once (pipeline.js, upgrade).
* `literature.modern_evidence` — the runtime's own tool, over a small curated file (corpus/modern/evidence.yaml) — is not
  the review's modern literature, which comes from the site's gateway; a modern search that finds next to nothing now
  says which sources answered and with what, and tries simpler queries once.
* A sentence quoting a classic is one sentence: a quotation's own stops ("《难经》云：“肺之积，名曰息贲。久不已……”")
  end none, so its citation stays with it for every gate.
* Tests: tests/review/release.test.mjs (anchors, the release gate, withholding, the flow's arithmetic, coverage, R9's
  negation, the disclaimers, the shapes and the evidence gate, chronology, coherence, the upgrade, the bibliography, and a
  review of the classics alone on lung cancer from its names to its flow),
  tests/review/classics.test.mjs (the classics' terms, eras, hydration, near-duplicates, quotations, anachronisms,
  nationality, toxic herbs, harmonisation), tests/test_catalog_overseas.py (the catalogue's overseas works);
  TaotReviewBench's 500 cases still pass.
