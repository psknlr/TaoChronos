# ADR 0047 — TaoClin: a guided conversation, candidates to click, and an assistant behind an approved model only

**Status:** accepted · 2026-12-04 · amends [ADR 0046](0046-taoclin-clinical-decision-support.md) (which declined a model
in the loop) for an optional assistant; a pilot, not validated for clinical use.  Amended by
[ADR 0048](0048-taoclin-quick-mode-recommended-plan-historical-amounts.md): the approval in one click, a quick mode with a
recommended plan, the sources' amounts shown as history.  Amended by
[ADR 0049](0049-taoclin-consultation-any-specialty-with-an-agent.md): a consultation in any specialty, with an agent in it.  Amended by
[ADR 0056](0056-taoclin-uses-tao-r1-by-default.md): with no endpoint approved, the assistant asks Tao-R1, the site's own model, with nothing to set up.

## Context

After TaoClin shipped, the question was whether to move to a conversational format that draws on historical precedents
for modern guidance, with evidence-based follow-up questions and final recommendations, a cleaner interface, and an AI
agent using several kinds of evidence.  The answer given — and asked to be built — was three parts: a guided
conversation over the engine that needs no model (step 1); an agent behind an approved model only (step 2); and a way to
click to select prescriptions and case examples from the symptoms.

What held: the clinician's own plan is frozen before anything is suggested (the record of a change of mind, and the
guard against following the machine); urgent rules first; the engine decides tiers, contraindications, the one reminder
and the medicines' review; historical cases are for comparison, not modern evidence; no prescription and no dose
(互联网诊疗监管细则（试行）, Articles 13 and 21: AI may not stand in for the physician or generate a prescription); and
the site's model service is a relay to a public model, which may never receive a case.

## Decision

1. **The guided mode** (`web/js/view/clinic-guide.js`; the default view, the form one click away): one column in which
   the workspace asks — age, sex and BMI; the symptoms and signs, clicked to select (present, or back to unknown; never
   absent by omission); an urgent rule not yet ruled out first, then the one or two questions that would most change
   care (the engine's value of information); goals; medicines; the clinician's plan, frozen (or frozen empty, "no plan
   yet", which the record shows as such) — and then what needs attention now, the reminder with its verdict, the
   candidates to click, the cases, the medicines' review and the decision to sign.  The same record, engine, decision
   draft, checks and audit as the form: the guided view takes the form's parts (`kit`) rather than its own.
2. **Candidates to click** (`web/js/clinic/recommend.js`): after the freeze only, and none while an urgent rule is met —
   the pathway's medicines in their tiers with the products a physician may enter for each (topical and oral NSAIDs;
   the injection as an action), and the formulas recorded for each traditional pattern the observations support
   (`FORMULAS`: 防风汤, 蠲痹汤 and 乌头汤, 薏苡仁汤 and 茯苓川芎汤, 白虎加桂枝汤, 独活寄生汤, 大防风汤 and 六味地黄丸, from
   《明医指掌》, 《金匮要略》, 《备急千金要方》, 薛己's 《立斋外科发挥》 and his case in 《古今医案按》; each quotation the
   corpus's own text, a test).  None while the reading is unresolved (too few observations, contradicting patterns) and
   none for a pattern whose formula the corpus does not hold (痰湿).  Each product and formula is put through the
   medication review as though it were proposed now, so what would be held or contraindicated says so before anyone
   selects it; what is contraindicated cannot be selected.  Ranked: what nothing holds first, then the closer fit (the
   pattern's support, the findings the source passage describes), then fewer cautions.  A selection adds a *proposed*
   medicine — composition from the source, every amount blank — which the review checks again and the signed decision
   covers; its evidence is said to be classical, modern trials for knee osteoarthritis few and of low quality.  The
   review gained: a formula held in pregnancy, and until a pregnancy is ruled out in a woman under 45; ephedra with
   hypertension (caution) and heart disease (held); each formula's cautions (aconite, ephedra, red-flag heat).
3. **The assistant, behind an approved model only** (`web/js/clinic-model.js`, the one module that may send anything of
   a case; `web/js/clinic/agent.js`, pure): off until the clinician approves an endpoint and attests that their
   institution approved it for de-identified clinical data.  The approval binds the provider, its address and its model
   — change one and it lapses —, is this person's in this browser, and can be withdrawn.  The site's relay is never
   approvable and never sent to, whatever is approved; only HTTPS or a model on this machine; nothing in which
   `privacy.js` finds an identifier.  It does two things and decides nothing: an **intake** (the clinician's own words to
   the form's facts — only known finding ids, never those derived from a measure, measures within range, known goals and
   products — shown item by item, kept only as confirmed) and an **explanation** (given the support's output and its
   sources, none of the patient's own words or notes; only the citations it was given are kept; any product, medicinal or
   not-offered item it names that the support did not show is named back as such).  Each request is written to the
   encounter's audit log (what for, to which host and model).

## Results

* `tests/clinic/engine.test.mjs`: the candidates on the walkthrough (the pathway's NSAIDs and their products; 蠲痹汤 and
  乌头汤 for 痛痹, 乌头汤 with the aconite, ephedra and licorice cautions her blood pressure and thiazide bring); an NSAID
  allergy contraindicating the products; pregnancy and possible pregnancy holding a formula; heart disease holding
  ephedra; nothing while urgent, contradictory or too little observed; every formula's tables consistent and its
  quotation the corpus's; the intake and explanation kept only as described; the gate refusing the relay, an
  unapproved, changed or other person's endpoint, plain HTTP and an identifier — before anything is sent.
* `tests/clinic/browser.test.mjs` (Chromium): the guided walkthrough from the symptoms to the signature, with a formula
  selected (proposed, no amount); the assistant against a stand-in model: approval needing the attestation, an
  identifier refused unsent, an intake confirmed item by item, an explanation with only its sources and an unlisted
  medicine named back, the patient's own words not sent, every request the page's files or the approved endpoint.
* `tests/test_clinic.py`: the engine still reaches no network; only the clinic's views import the gate; the gate keeps
  its refusals, and sends direct.
* A second adversarial review before merging found twelve defects, each fixed and now a test: medicines selectable while
  an urgent rule was met; a decision signable while the medication review held or blocked a selected formula, and picks
  left live after signing; the pregnancy hold skipped by the form's source field, and for a woman of unrecorded age; the
  proxy route sending to an address nobody approved, the relay reachable by its address, a malformed address breaking
  the page; the guided medicines all recorded as proposals; an intake that was opt-out and could overwrite a recorded
  red flag; candidates still usable after the tables lapsed; an audit entry lost on a failed request or written to
  another record; inherited property names, rounding at a range's edge, short names matched inside longer ones, doses
  passed through; a selection counted against itself and the patient's own entry taken for a selection; and two
  compositions that differed from their sources (乌头汤's raw aconite and honey, 白虎加桂枝汤's 粳米) — each formula now
  names the passage its composition comes from, and a test finds every medicinal there.

## Not done here

* Final recommendations from the agent, an agent that plans or prescribes, a model on the public relay: declined, as
  above.
* A model in the browser; more conditions than knee pain; formulas for 痰湿 until a source is in the corpus; modern
  trial evidence attached to each formula.

## Consequences

* A case can now leave the page — only what the clinician asks the assistant, only to the endpoint they approved, only
  logged.  Without an approval nothing changes from ADR 0046.
* **Rollback**: the form stays complete; set the default view to it (`tc.clinic.mode`), and remove the assistant's
  imports from `view/clinic-guide.js` — the gate then loads nowhere.
