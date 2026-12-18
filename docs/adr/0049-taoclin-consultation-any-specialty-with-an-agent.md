# ADR 0049 — TaoClin: a consultation in any specialty, with an LLM agent in it

**Status:** accepted · 2026-12-05 · amends [ADR 0046](0046-taoclin-clinical-decision-support.md) (the scope: adult knee
pain becomes the first rule pack), [ADR 0047](0047-taoclin-guided-mode-candidates-and-assistant.md) (the assistant now
leads the history and drafts an assessment and a plan, within the same gate) and
[ADR 0048](0048-taoclin-quick-mode-recommended-plan-historical-amounts.md); a pilot, not validated for clinical use.  Extended by
[ADR 0050](0050-taoclin-specialty-packs-and-clinic-readiness.md): every specialty's own content, and readiness for a clinic.  Amended by
[ADR 0056](0056-taoclin-uses-tao-r1-by-default.md): the agent's model is Tao-R1 by default, or the approved one.

## Context

Two requests: bring an LLM and an intelligent agent into the consultation itself, and extend the scope, in time, to
every specialty — not orthopaedics alone.  What held from before: nothing of a case leaves the page but through the gate
(`web/js/clinic-model.js`) to an endpoint the clinician approved, never the site's relay, never with an identifier, every
request audited; no prescription and no dose (互联网诊疗监管细则（试行）: AI may not stand in for the physician or
generate a prescription); urgent findings first; the clinician's own judgement written before the machine's is shown, so
the record can show what the support changed; facts, plan items and the decision are the clinician's.

Writing decision tables for every condition of every specialty is years of work, and each table must be checked
against its sources.  A model can take part in any consultation today, but it cannot be the safety net.

## Decision

1. **Specialties and rule packs** (`web/js/clinic/specialties.js`).  A case is filed under one of 24 departments with its
   chief complaint.  A rule pack — a condition's decision tables, checked against their sources — applies where its
   complaint does: so far adult knee pain, whose pathway, tiers, reminder, quick mode and formulas stay as they were.
   Every other complaint is a **general consultation**.  A pack is added by writing its tables; until then the general
   consultation covers the complaint.  An encounter made before has no specialty and follows the knee pack.
2. **The universal screen, first and always** (`universal.js`, `triage.js`).  Every consultation is screened for the red
   flags of any specialty, by system (25 findings), with rules on them, each as its source says it:
   stroke or TIA by FAST (NICE NG128 1.1.1); acute coronary syndrome (CG95 1.2.1.3, with 1.2.1.7–1.2.1.8's emergency
   and same-day referral); anaphylaxis (Resuscitation Council UK 2021); a life-threatening airway, breathing or
   circulation problem (RCUK, ABCDE); meningococcal disease and bacterial meningitis (NG240 1.1.4–1.1.6, 1.1.9, 1.1.13);
   thunderclap headache (CG150 1.1.1: evaluate, consider investigation or referral — it gives no urgency, and the rule
   says so); acute upper GI bleeding (CG141's first-assessment Blatchford score); ectopic pregnancy and bleeding with
   pain in pregnancy (NG126 1.3.1, 1.3.5, 1.3.7, 1.3.9); cauda equina syndrome (NHS England GIRFT pathway, 2026); self-harm
   or suicidal intent (NG225 1.6.1, 1.7.2, 1.7.7: establish immediate safety, prioritise referral, no risk scales); and
   **NEWS2** on the vital signs (RCP 2017, its chart and response thresholds; not for under 16s or in pregnancy).  A rule
   met comes first, stops the routine plan and asks for a handoff before signing; a rule partly present and not ruled
   out asks what it waits on; the rest are asked, and "the rest absent (each asked)" records them in one click.  The
   sources were read from their official text on 2026-12-05; what could not be (NICE NG253's sepsis thresholds, WS/T
   390—2012's triage thresholds, NICE CKS) is not used.  The tables have their own review date (2027-06-05).
3. **The agent in the consultation** (`consult.js`; `view/clinic-consult.js`).  An approved model leads the history, in a
   loop the page runs and shows: each turn it answers with one action —
   * **ask**: at most three questions (a red flag by its id, answered there), and the facts it read in the clinician's
     words, each recorded only once the clinician confirms it;
   * **search**: the classical corpus, searched by this browser's own runtime (or one on this machine — never one
     elsewhere, which would receive the terms; `corpus()` in `app.js`), at most two rounds, the passages given back;
   * **assess**: the diagnoses to compare, what speaks for and against each and what would tell them apart, and the
     traditional pattern apart, citing only the passages it was given;
   * **plan**: items by kind (investigation, non-drug care, medicine, formula, referral, follow-up, safety-netting).

   It is sent the case de-identified — no pseudonym, no date, and not the clinician's own impression.  Before the
   clinician writes and freezes their impression it may only ask and search; after, assess and plan; while a rule is
   met, no routine plan.  Every reply is checked before anything of it is kept: one known action within bounds; red flags
   by known ids only; citations only to passages it was given; any text that gives a dose dropped (in Arabic or Chinese
   numerals, a modern unit or an old one not quoted from the source); medicines named to the tables, so the medication
   review checks them once adopted, the others said to be unchecked.  The clinician adopts the items they will (a
   medicine as *proposed*), adds their own and a diagnosis, and signs; the signing waits for a complete screen, nothing
   not yet ruled out, a handoff when something is urgent or held, and a diagnosis or a plan item.  Each request is
   audited (what for, to which host and model), each search too.  Without a model the consultation is the same record,
   written by hand: the screen, NEWS2, the medicines' review and the signing work alike.
4. **The record** (`record.js`): `consult` — specialty, complaint, pack, vital signs, facts in words (with who first
   stated them), the conversation and the passages it was given — and the decision's diagnosis and items; validated
   whole on import; the next visit keeps the specialty, complaint and facts, not the vital signs or the conversation.  The
   knee pack's reminder never counts a general consultation in its frequencies.

**Why the agent leads the history and drafts, but decides nothing.**  The regulation forbids AI standing in for the
physician; a draft the physician adopts item by item keeps the decision theirs and the record able to show what the
agent changed.  The checks do not trust the model: a red flag counts only by its id and once confirmed, a citation only
when the page gave it, a dose never.

## Results

* `tests/clinic/engine.test.mjs`: NEWS2 on every band of the chart, the aggregate and single-parameter responses, a
  partial sum, children and pregnancy; every universal rule on its own findings, a rule not yet ruled out asking what
  it waits on (NG126), the knee pack's frequencies untouched; the consultation's record validated and refused when
  damaged, the next visit; what the agent is sent (no pseudonym, no impression) and what is kept of its answers (bounds,
  unknown red-flag ids as words, citations, doses in Arabic and Chinese numerals, medicines named to the tables); the
  signing's problems and the signed decision.
* `tests/clinic/browser.test.mjs` (Chromium): a neurology case from the new-case form to the signature with a stand-in
  model — NEWS2 urgent at a pulse of 135, then not; the assistant's questions answered, its facts confirmed one by one, an
  unknown red flag left as words; the screen completed; the impression frozen; an assessment with a citation to nothing
  dropped; a plan with a dose hidden and not kept, ibuprofen proposed and held for a handoff, a formula outside the tables
  proposed as unchecked; signed; what the model was sent; no request but the page's own and the approved endpoint's.
* `tests/test_clinic.py`: the new modules reach no network; only the clinic's views import the gate; `corpus()` searches
  the classics on a local runtime only.
* An independent adversarial review before merging found twelve defects and one latent, each fixed and now a test: a
  step's later requests and its answer went to whichever case was open by then (and a deleted one crashed it) — a step
  is now bound to its own case and busy from its first request to its last; an assessment's words could appear before
  the impression was frozen (the model is now told the stage, and nothing of an assessment or a plan is kept before);
  the dose filter missed a question's finding, a search's terms, units written out or in the page's other scripts
  ("400 milligrams", "400 мг", "200ミリグラム", "two tablets"), and let a plan repeat a dose the clinician had mentioned
  (an assessment, a plan and a finding now quote no amount but a passage's); "avoid ibuprofen" proposed ibuprofen, and an
  adopted medicine could not be withdrawn (an avoidance proposes nothing; removing an item takes back what its adoption
  proposed; a proposal can be deleted from the medicines); an answer with what looked like an identifier made the case
  unsaveable (such words are now withheld); a plan was kept on an incomplete screen; the vital signs did not feed the red
  flags (38 °C or more is fever, a consciousness other than alert reduced, whatever was answered); confirmed facts shifted
  the selection of the next; note numbers could repeat; a follow-up could be recorded twice; a refused message was lost
  from the box; and the next visit carried the red flags over unasked.

## Not done here

* More rule packs (each condition's tables, checked against their sources); paediatric and obstetric early-warning
  scores; red flags written for children.
* A patient-facing pre-consultation; the agent prescribing, dosing, or deciding.
* The site's default service for a consultation: declined, as before.  A site could allow it for synthetic cases only;
  that is the operator's decision, not made here.

## Consequences

* The agent does much more of the consultation's talking, all of it audited, none of it kept unconfirmed; nothing leaves
  the page without an approved model, as before.
* A new case is a general consultation unless its complaint suggests a pack and the clinician keeps it.
* **Rollback**: the knee pack is unchanged; remove the specialty fields from the new-case form (every case the knee
  pack again) and the consultation view's import in `view/clinic.js`.
