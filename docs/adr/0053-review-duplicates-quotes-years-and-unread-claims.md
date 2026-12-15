# ADR 0053 — 小道 · 科研综述: one record a work, a quotation's spacing, the year window, and what no check could read

**Status:** accepted · 2026-12-15 · amends [ADR 0043](0043-taot-scientific-review.md) and [ADR 0048](0048-review-shape-evidence-gate-and-release.md).

## Context

The Literature Review Tools Reproducibility Kit (second edition) ran its failure modes against the review engine at
b02a3cc: of seventeen probes ten held and seven left a gap.

* **TC-03.**  A finding quoted as "HR = 0.72 (95% CI 0.60 to 0.86)" from a source that prints "HR=0.72 (95% CI …)" — or
  full-width brackets — was not found in its source: a true finding was dropped, or failed R4.
* **TC-10.**  A cited sentence the independent reading gave no verdict was read against its sources' words in English
  only.  In a Chinese review it got the number check (R6) and nothing else: "艾灸显著改善了老年女性的慢性失眠" cited to a
  study of mortality passed.
* **TC-12.**  A protocol whose years came the wrong way round (2026–2000) reached every search and excluded every dated
  record; the review failed at screening with "R3: no record met the criteria", which hid the cause.
* **TC-13.**  One DOI on two records with different titles and years (a metadata error in one source) was merged with no
  word of the difference.
* **TC-14.**  Two works with one long title and year but two DOIs were merged by their title; the second DOI lived on in
  the duplicates log alone.
* **TC-15.**  A title was a key only from 24 letters or characters, so no Chinese title under 24 characters — most of
  them — ever matched by title (膝痛随访研究 and 膝痛随访研究。 stayed two).
* **TC-16.**  One title a year apart (online first and in print) stayed two records with nothing to tell a person.

## Decision

**A quotation's spacing** (evidence.js: quoteMatch).  A quotation is found *exactly* (word for word, after
normalisation), *approximately* — only once the spaces that are typography are set aside on both sides: a space beside a
mark or a symbol, or beside a Chinese, Japanese or Korean character — or not at all.  The space between two words or two
numbers is never set aside, so "no table" is not "notable" nor "10 0" "100".  An approximate finding stands, marked
(`match: "approximate"`): R4 lists it for a person to confirm (a warning, not a failure), and the evidence table and the
workspace say so beside it.  quoteFound keeps its meaning, word for word.

**Claims no check could read** (gates.js: R5).  Where the independent reading gave a cited sentence no verdict, its
words are compared with what it cites when the two share a language and a script: English word by word, as before, and
now Chinese by its character pairs, simplified and traditional alike (both read simplified), at the same share
(SUPPORT, 0.3).  A classical passage is not compared so — literary Chinese, which a modern sentence restates rather than
repeats — nor is a source in another language.  A sentence that neither the reading nor its words could check is
listed under R5, by section, as unverified: a warning for the authors, never a pass that looks like one.

**The year window** (pipeline.js: yearsOf).  Each bound is a year from 1800 to 2100 or none, as before; a window given
the wrong way round is turned round, in the question and in the protocol, and said (R0, R1: "the protocol's year window
was reversed (2026–2000): searched and screened as 2000–2026").  The gateway already refuses a reversed window; now the
review never sends one.

**One record a work** (evidence.js: keysOf, dedupe, possibleDuplicates).
* A title says as much as its letters, a Chinese character counted as four (a word's worth) and a kana or a Hangul
  syllable as two.  One that says 24 or more is a key with its year, as before; a shorter one from 8 is a key with its
  year *and* its first author's name; less ("AI") is none.
* A title is no match between two records whose DOIs, PMIDs, PMCIDs or trial registrations differ: each names one work.
* A merge records what its two copies said differently — two titles that are not one title (the same letters, one
  holding the other, most of their letter pairs in common, or a translation are one), years more than one apart, two
  identifiers of a kind — in the duplicates log, the issues (R3) and the verification report, for a person to confirm.
* Records kept apart that may be one work — one title a year apart, or one of the two undated; one title and year under
  two DOIs (a preprint and its journal version, or two works); one short title and year with no first author to tell
  them by — are listed, never merged on a guess: in the log, under R3 when both are included, and in the verification
  report's own section (*Possible duplicates, kept apart for the authors to decide*, in the manuscript's nine languages).

## Consequences

* The kit's probe, reading each verdict from what the engine does, gives seventeen of seventeen; at b02a3cc it gives the
  seven gaps it recorded.
* The flow's numbers are unchanged in kind: a record listed as a possible duplicate is screened as a record of its own,
  and only a merge counts among the duplicates removed.
* A review's verification report may carry two new kinds of line, and R3, R4 and R5 a new warning each.  One check can
  now fail where it passed: in a Chinese review, a cited sentence with no verdict whose words are not in its Chinese
  sources is flagged and revised, as an English one was.  An English sentence citing a classical passage with no verdict
  is listed as unverified where it was compared, word by word, with the passage's Chinese.
* More records are one where they are: Chinese titles, and short titles under one first author.  Fewer are one where
  they are not: one title under two DOIs.
* What the review's own course said — the window turned round, a merge whose copies disagreed — stands among its issues
  when the gates are read again (an author's edit, an older review upgraded), as its searches' issues did; the gates'
  own warnings are listed anew each time.  After an author's edit, whose independent reading is set aside, the edited
  section's cited sentences are read against their sources' words where they share a language, and listed as unverified
  where they do not.
* Tests: tests/review/engine.test.mjs (TC-03, TC-10, TC-12 to TC-16: the tiers of a quotation, the Chinese reading and
  the unverified listing, the window turned round in a whole review, the keys, the veto, the conflicts and the possible
  duplicates, and what the issues, R3 and the report say of them).
