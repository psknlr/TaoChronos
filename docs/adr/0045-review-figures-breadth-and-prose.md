# ADR 0045 — 小道 · 科研综述: standard figures and tables, a broader search, and prose an editor would pass

**Status:** accepted · 2026-11-29 · amends [ADR 0043](0043-taot-scientific-review.md).

## Context

The owner asked that a generated review carry standardised charts and graphs, draw its evidence from the broadest range
of literature it can, and read without redundancy, in a clear structure, with a smooth and coherent flow.  As ADR 0043
left it, a manuscript was text and references only; the search went to four databases with at most eight searches and
stopped at what they returned; and each section was written alone, from its own evidence, so that sections repeated
one another and opened alike, and nothing measured it.

## Decision

* **Figures and tables, from the review's own record** (web/js/review/figures.js).  Every number in a figure is a count
  of what the review holds — the search log, the duplicates, the screening's decisions, the included records — and every
  cell of a table is a field a source gave, or "—".  The set is the one journals expect of a review: the flow of the
  search and the selection in PRISMA 2020's boxes (captioned, in each of the nine languages, as an AI-assisted narrative
  review and not a systematic one), the characteristics of the included studies, the studies by year and by design (the
  site's own charts, web/js/chart.js, in their journal style) when there are at least three, and the classical sources
  cited.  Each is numbered as it stands, placed after the section that introduces it, and named in that section's text;
  where the model did not name it, a sentence of the manuscript's language does.  A study a table lists is a reference.
  A figure or table's label is never taken for a count (evidence.js: numbersIn), so R6 is untouched by them.
* **A broader search.**  Six sources (Semantic Scholar and ClinicalTrials.gov added through the site's gateway, which
  builds their URLs and parses them into the same record), 8 to 14 searches — for each database a broad one and narrower
  ones, at most four, and one in Chinese for a topic of Chinese medicine — and citation searching after the screening:
  the references of up to 25 included records and the works citing them (kept to the topic's terms), through OpenAlex,
  made one with what was found, numbered after the last and screened the same way.  A fifth of the candidate budget (60
  of 300) is held back for it.  A trial registration is cited as one (its NCT number, its registry), never for results
  it does not report.
* **A structure, and prose that holds together.**  The themes no longer overlap (each record in its main theme) and are
  ordered to build; the outline gives each section a plan — the one thing it establishes, its points, how it leads on,
  and subheadings when it is long — and each section is written in its place in the whole: the outline, the close of the
  section before, the opening sentences of what came before (not to be said again), the figures it introduces.
  prose.js reads the manuscript as an editor would, by rule: near-repeated sentences (half their three-word runs shared;
  three characters in CJK), each language's stock phrases, the same opening, an overlong paragraph.  One editing pass
  asks the model to mend what it finds; an edit is kept only if the section keeps its citations (each id as often), its
  numbers (no more, no fewer), the figures it names, its subheadings and 70–115 % of its length, its independent reading
  finds no more wrong in it, and the problems are fewer.  It runs within the budget or not at all.
* **Numbers against Chinese, Japanese or Korean writing are numbers** (纳入14项, 9건): before, a number touching CJK
  characters was taken for part of a word and escaped R6.  Paragraphs and subheadings survive the marking of an
  unverified sentence, which used to run a section's paragraphs together.

## Consequences

* A review's manuscript carries its figures and tables in every form it is taken away in; their counts can be checked
  against its search log and evidence table, which it also exports.
* A review reaches more of the literature for the same budget, and records how: each source's searches, the citation
  searching apart (the flow diagram's and the methods' "citation searching").
* The prose's remaining problems are listed for the authors (R9, a warning); an edit can only remove words and
  repetitions, never a claim, a citation or a number.
* Operations: Semantic Scholar refuses most calls made without a key, and a refused search is still counted against the
  review's budget — so it, and ClinicalTrials.gov, are searched at most twice, 25 records a search.  The site's deploy
  sets the gateway's keys on its Worker from the repository when they are given: the secrets `S2_API_KEY` and
  `NCBI_API_KEY`, the variables `NCBI_EMAIL` and `CROSSREF_MAILTO` (cloud/site/deploy.sh); none is needed to run.
* Tests: tests/review/manuscript.test.mjs (the figures and their counts, the prose, the structure, the editing pass and
  the edits it refuses, the exports), tests/review/engine.test.mjs (citation searching), cloud/test/review.test.js (the
  new sources and the citations action); TaotReviewBench's 500 cases still pass.
