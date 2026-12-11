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
   **Coverage**: all 24 specialties — 112 rules, 479 findings, 189 history prompts (the table, specialty by specialty,
   is in [clinic.md](../clinic.md)).  Where the verification and the wording found a rule wider or narrower than its
   source, the rule was cut back to its source's words: an eye-trauma rule keeps chemical injury (its source says nothing
   of penetrating injury), septic joint and persistent synovitis say only what NICE NG219 and NG100 say, cord compression
   reads its own findings (weakness on one or both sides, gait, sensory loss, radicular pain, cord signs — shared by
   neurology and oncology) at the level NICE NG234 gives it, an oncological emergency, rather than the stroke and knee
   findings it first borrowed.
2. **Levels.**  A rule met at *emergency* or *urgent* comes first and stops the routine plan, and the decision needs a
   handoff (as the universal rules); at *soon* — a referral or a prompt test, such as NICE NG12's suspected cancer
   pathway (diagnosis or ruling out within 28 days) or its very urgent full blood count (within 48 hours) — it is said and
   the decision must say who does it and when, the plan going on; at
   *block* — a contraindication, such as an aconite-type or tropane herb in pregnancy — the signing waits until the facts
   change (the prescription revised); at *caution* — such as a herb that interacts with warfarin, or NICE NG115's factors
   for treating a COPD exacerbation in hospital — it is said.  A level is the source's: NICE's "consider" for a test on
   pallor or fatigue alone does not stop a plan.
3. **Asked as needed.**  The universal red flags must all be answered before a plan or a signature (one click records
   the rest absent once each was asked); a specialty's own findings are asked as its rules need them — a rule partly
   present asks what it waits on — so a consultation is not made to answer every cancer criterion of general practice.
   An age threshold ("aged 60 or over") is read from the recorded age, and so is the sex where a rule needs it (acute
   urinary retention in men); what the measures give **never raises a question by itself**: only a reported finding
   does — any finding the rule's text names, wherever it sits in its logic (what a rule reads is taken from its text:
   evaluating it hides what short-circuiting skips) —, so a well 80-year-old is asked nothing by any specialty.  A threshold a rule waits on sends the clinician to
   the age or sex field, not to a chip of its own.
4. **Scores** (`scores.js`), as their sources define them, recorded with the encounter and given to the assistant (it is
   told to use their readings, not recompute them), each band with its source's reading, a note where the source
   qualifies the score, and the source's words: CRB65 (NICE NG250 of 2025, which replaced CG191 and NG138), the two-level
   Wells scores for PE and DVT (NG158's tables, with what each probability calls for), CHA₂DS₂-VASc (NG196; at 1 point
   read by sex — a woman's 1 is her sex alone — and ESC 2024's CHA₂DS₂-VA noted) and ORBIT (NG196; "not a cut-off for
   anticoagulation"), FeverPAIN and Centor (NG84, with NICE's own reading of each band), the Glasgow Coma
   Scale (with NG232's thresholds), PHQ-9 and GAD-7 (their manuals; PHQ-9's ninth item asks the self-harm questions now),
   the Glasgow-Blatchford score (CG141's table 9; NICE's cut-off is 0, ESGE's 1 or less — the page applies NICE's) and
   the weighted 7-point checklist (NG12).  A score reads the recorded age and sex where its items are those (they are
   shown, locked, "from the record"); a points score has no total until it is answered; PHQ-9's ninth item above "not
   at all" sets the self-harm questions back to unasked, so the case is not signed until they are asked again.
5. **The universal screen, corrected**: its rule for bleeding with pain in pregnancy came from NICE NG126, which covers
   early pregnancy only; it now says where to send by gestation — early pregnancy assessment up to 13 weeks, secondary
   care after (NG201 1.4.17), a hospital maternity unit from 24+0 weeks (RCOG Green-top 63) — and the universal tables'
   version moved to 2026-12-10.
6. **The medicine review**, which every pathway runs, contraindicates an aconite-type herb in pregnancy (the Department
   of Health, Hong Kong): a prescription is checked as it is written, whatever the specialty or the pathway.
7. **Readiness for a clinic** (`view/clinic-ready.js`, [clinic-operations.md](../clinic-operations.md)): 上线前检查 checks
   this browser's database and whether it keeps it (persistent storage is asked for when a case is first made), a secure
   connection, every table within its review date, the approved model answering a synthetic request (no case in it) and
   how fast, the corpus searchable in this browser, the storage left and the last backup — each saying what works without
   it.  **Backup**: every encounter of the browser exported to one file and restored from one (one the browser holds left
   as it is; a damaged or identifying one refused).  **Traceability**: each consultation's decision records the versions
   of the tables it was made under.  The assistant's corpus search was tested end to end on a built site
   (`tests/clinic/site.test.mjs`): the search ran in the browser's own runtime and its passages were the next request's
   evidence.

## Results

* `tests/clinic/engine.test.mjs`: a sweep of every rule, every finding it names and eight ages — held, shown; undecided,
  asked with what would settle it; ruled out, neither; every specialty has its pack, every score its definition, every rule a source the
  tables hold and its words; **every rule of every specialty** met at its level when all it reads is present, never when
  all is absent, and asking what it waits on when part is, but never because of an age alone; **44 clinical vignettes**,
  one or more in every specialty — the alert its source calls for, and not another (cord compression from both legs
  weak, and not a stroke; painless bleeding at 24 weeks, and not the early-pregnancy rule); below a source's age
  threshold or in the other sex, nothing; a well person asked nothing; the scores on their bands (Wells' half points and negative
  item, GCS complete only with all three, PHQ-9's ninth item, Glasgow-Blatchford's bands by sex); the backup's round trip;
  the decision's table versions.
* `tests/clinic/browser.test.mjs`: the readiness check (what works and what does not, in this test's browser), a score
  answered, every case backed up and restored into an empty browser (and again, changing nothing); a specialty's own
  content in use — a contraindicated herb in pregnancy stopping the signing until the prescription changes and the other
  contraindicated group asked, a warfarin caution said with its source's words, the history prompts and the Schedule 1
  list, a 65-year-old's suspected cancer referral needing who refers, PHQ-9's ninth item asking about self-harm.
* `tests/clinic/site.test.mjs` (opt-in, on a built site): the corpus search end to end.

## Not done here

* Calculators that are formulas rather than points (CKD-EPI eGFR: NICE NG203 uses the 2009 equation without the
  ethnicity factor; laboratories report it): not here.
* Known gaps the wording found, left to the sources: pre-eclampsia after the birth (the rule reads pregnancy after 20
  weeks); hypoglycaemia with reduced consciousness in type 2 diabetes (NICE NG17 covers type 1; the universal screen
  still stops the plan on any reduced consciousness); testicular torsion's pathway is GIRFT's for children and young
  people, applied at any age.
* A consultation kept on the knee pathway (a rule pathway) applies the pathway's own rules and the medicine review,
  not its specialty's pack.
* Rules a source could not be read for (NICE CKS refuses automated reading outside the UK; some society guidelines are
  behind logins): left out, and listed by the verification.  More rules per specialty, the amber and green columns of
  NICE NG143's traffic light, paediatric NEWS-style scores, obstetric early-warning scores.
* Local guidelines: the tables follow UK guidance and Hong Kong's for Chinese medicines; a deployment checks them against
  its own approved guidance.

## Consequences

* A consultation in any specialty now has its specialty's own safety net, each line traceable to a source's words, and a
  clinic can see before it starts what works on its devices, and keep its cases.
* **Rollback**: a pack is data; removing a specialty's content (or all of `specialty-content.js`) leaves the universal
  screen, the scores and the assistant — its finding ids moved to `RETIRED_FLAG_IDS`, so the records that hold them stay
  valid (`tests/clinic/released-finding-ids.json` holds every id released, and the tests fail if one stops being
  valid).  The readiness and backup cards can be removed from the start page alone.
