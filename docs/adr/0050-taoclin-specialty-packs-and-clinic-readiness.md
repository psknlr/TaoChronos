# ADR 0050 — TaoClin: every specialty's own red flags, prompts and scores, and readiness for a clinic

**Status:** accepted · 2026-12-10 · extends [ADR 0049](0049-taoclin-consultation-any-specialty-with-an-agent.md) (the
consultation in any specialty); a pilot, not validated for clinical use.

## Context

Two requirements: the actual clinical environment must meet its operational requirements, and the decision support must
be extended, effectively, to every specialty.  After ADR 0049 a complaint of any specialty had the universal red flags,
NEWS2 and the assistant — but nothing of its own specialty, and nothing that said whether a browser, a model and the
corpus were ready for a clinic, or kept the cases safe.

What held: a rule is only as good as its source, and only a rule whose source's own words were read is kept; urgent
first; nothing that is not the clinician's is recorded unconfirmed; no dose.

## Decision

1. **A pack per specialty** (`web/js/clinic/specialty.js`, its content generated into `specialty-content.js`): the
   specialty's own red-flag findings and the rules on them, each with its source, the place in it and **the source's own
   words, kept verbatim** and shown with the rule; the history a consultation in it takes, as prompts (not rules); and
   the validated scores it uses.  The content was verified source by source on 2026-12-10 — NICE guidelines (read on
   nice.org.uk, or from copies of NICE's own PDFs where the site refused), the Royal Colleges and specialty societies
   (RCOG, the British Association of Dermatologists, the BSR, the College of Optometrists, SDCEP, the RCS and its
   associations), NHS England's GIRFT pathways, UKHSA, the Hong Kong Department of Health and the Chinese Medicine
   Ordinance (Cap. 549), and peer-reviewed reviews — each quote checked word for word against the text read; a rule
   whose source could not be read is not in the tables.  The tables have their own review date (2027-06-10).
2. **Levels.**  A rule met at *emergency* or *urgent* comes first and stops the routine plan, and the decision needs a
   handoff (as the universal rules); at *soon* — a referral within weeks, such as NICE NG12's suspected cancer pathway
   (diagnosis or ruling out within 28 days) — it is said and the decision must say who refers, the plan going on; at
   *block* — a contraindication, such as an aconite-type or tropane herb in pregnancy — the signing waits until the facts
   change (the prescription revised); at *caution* — such as a herb that interacts with warfarin — it is said.
3. **Asked as needed.**  The universal red flags must all be answered before a plan or a signature (one click records
   the rest absent once each was asked); a specialty's own findings are asked as its rules need them — a rule partly
   present asks what it waits on — so a consultation is not made to answer every cancer criterion of general practice.
   An age threshold ("aged 60 or over") is read from the recorded age.
4. **Scores** (`scores.js`), as their sources define them, recorded with the encounter and given to the assistant (it is
   told to use their readings, not recompute them): CRB65 (NICE NG138), the two-level Wells scores for PE and DVT (NG158),
   CHA₂DS₂-VASc and ORBIT (NG196), FeverPAIN and Centor (NG84, with NICE's own reading of each band), the Glasgow Coma
   Scale (with NG232's thresholds), PHQ-9 and GAD-7 (their manuals; PHQ-9's ninth item asks the self-harm questions now),
   the Glasgow-Blatchford score (CG141's table 9; NICE's cut-off is 0, ESGE's 1 or less — the page applies NICE's) and
   the weighted 7-point checklist (NG12).
5. **Readiness for a clinic** (`view/clinic-ready.js`, [clinic-operations.md](../clinic-operations.md)): 上线前检查 checks
   this browser's database and whether it keeps it (persistent storage is asked for when a case is first made), a secure
   connection, every table within its review date, the approved model answering a synthetic request (no case in it) and
   how fast, the corpus searchable in this browser, the storage left and the last backup — each saying what works without
   it.  **Backup**: every encounter of the browser exported to one file and restored from one (one the browser holds left
   as it is; a damaged or identifying one refused).  **Traceability**: each consultation's decision records the versions
   of the tables it was made under.  The assistant's corpus search was tested end to end on a built site
   (`tests/clinic/site.test.mjs`): the search ran in the browser's own runtime and its passages were the next request's
   evidence.

## Results

* `tests/clinic/engine.test.mjs`: every specialty has its pack, every score its definition, every rule a source the
  tables hold and its words; **every rule of every specialty** met at its level when all it reads is present, never when
  all is absent, and asking what it waits on when part is; the scores on their bands (Wells' half points and negative
  item, GCS complete only with all three, PHQ-9's ninth item, Glasgow-Blatchford's bands by sex); the backup's round trip;
  the decision's table versions.
* `tests/clinic/browser.test.mjs`: the readiness check (what works and what does not, in this test's browser), a score
  answered, every case backed up and restored into an empty browser (and again, changing nothing).
* `tests/clinic/site.test.mjs` (opt-in, on a built site): the corpus search end to end.

## Not done here

* Rules a source could not be read for (NICE CKS refuses automated reading outside the UK; some society guidelines are
  behind logins): left out, and listed by the verification.  More rules per specialty, the amber and green columns of
  NICE NG143's traffic light, paediatric NEWS-style scores, obstetric early-warning scores.
* Local guidelines: the tables follow UK guidance and Hong Kong's for Chinese medicines; a deployment checks them against
  its own approved guidance.

## Consequences

* A consultation in any specialty now has its specialty's own safety net, each line traceable to a source's words, and a
  clinic can see before it starts what works on its devices, and keep its cases.
* **Rollback**: a pack is data; removing a specialty's content (or all of `specialty-content.js`) leaves the universal
  screen, the scores and the assistant.  The readiness and backup cards can be removed from the start page alone.
