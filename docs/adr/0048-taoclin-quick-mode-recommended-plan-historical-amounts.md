# ADR 0048 — TaoClin: a quick mode with a recommended plan, the amounts the sources record, and one-click approval

**Status:** accepted · 2026-12-04 · amends [ADR 0047](0047-taoclin-guided-mode-candidates-and-assistant.md) (the
assistant's approval, and the plan written before anything is shown) and [ADR 0046](0046-taoclin-clinical-decision-support.md)
(no dose of any kind shown); a pilot, not validated for clinical use.  Amended by
[ADR 0049](0049-taoclin-consultation-any-specialty-with-an-agent.md): a consultation in any specialty, with an agent in it.

## Context

Three requests after the guided mode shipped: historical cases must show their dosage; approving the assistant should
keep only the essential steps; and there should be a quick-selection mode for symptoms, after which an agent retrieves
and matches the relevant data to generate and provide recommended treatment plans.

What held: no prescription and no modern dose (互联网诊疗监管细则（试行）, as ADR 0047 recorded: AI may not stand in for
the physician or generate a prescription); urgent rules first; the engine decides tiers, contraindications and the
review; the record must show what the clinician decided before the support was seen; nothing of a case reaches the
site's relay, and a model only through the gate (`clinic-model.js`).  The measures of the classical texts (錢, 兩, 分,
升, of their own dynasties and preparations) are not today's, so an amount from them is history, not a dose.

## Decision

1. **Historical amounts** (`knowledge.js`): each formula carries the amounts its source records (`dosage`: the passage
   and its text) — 防风汤, 蠲痹汤, 薏苡仁汤 and 茯苓川芎汤 from 《明医指掌》, 乌头汤 and 白虎加桂枝汤 from 《金匮要略》, 独活寄生汤
   from 《备急千金要方》, 大防风汤 from 《医宗金鉴》, 六味地黄丸 from its 妇科心法要诀 — and each historical case its treatment
   as recorded (`regimen`).  Quoted verbatim, in the corpus's characters and units, wherever a formula or case is shown,
   under the label that they are a historical record whose measures cannot be converted into a modern dose; never
   converted, never put into a proposed medicine (whose amounts stay blank, the clinician's to enter).  ADR 0046's "no
   dose" now reads: no modern dose.
2. **One-click approval** (`view/clinic-guide.js`): opening a panel, picking the endpoint, ticking the attestation and
   approving become one button whose label is the attestation ("I confirm my institution approved this model for
   de-identified cases"); each endpoint named with its address; with several approvable endpoints the clinician picks
   which first (none preselected), with none the panel links to the settings.  Nothing the approval guards changed: it binds the provider, its address and its model for this person
   in this browser, lapses when one changes, can be withdrawn; the relay is never approvable; HTTPS or this machine only;
   identifiers refused; every request audited.
3. **The quick mode** (`快速`, beside `逐步`; kept in this browser): age, sex and BMI, the common findings as chips (a
   click marks one present, never absent), the medicines, the urgent questions first and no plan until they are
   answered, the key questions (what the clinical diagnosis waits on), then 生成推荐方案.  Generating freezes the plan —
   one written before as it is; none, and then `quick` in the audit: the record says this decision had no plan of the
   clinician's own before the support was seen.
4. **The recommended plan** (`web/js/clinic/plan.js`, pure, no model): the "agent" that retrieves and matches is the
   rules — over the pathway's tiers, the reminder, the candidates (`recommend.js`, each already put through the medication
   review) and the similar cases.  It drafts the required items and the reminder; the first product of the first-line
   medicine that nothing holds, where pain is a goal or a finding; the formula of the supported pattern that nothing
   holds, with its recorded amounts; what must be verified first, answerable in place (the plan redrafts); and up to two
   reference cases recorded as recovered, without harm or a toxic or banned medicinal.  One NSAID and one formula at
   most, none beside the patient's or the clinician's own; each with its cautions and what the review says of it.
   Nothing routine while an urgent rule is met or not yet ruled out.  Each line is ticked as already decided (a verdict
   given, with its reason, or an earlier adoption), ticked otherwise; adopting puts the ticked items into the decision
   draft, proposes the ticked medicines with every amount blank, takes back what a click or an adoption added that is
   now unticked, and writes to the audit what it changed; it can be repeated as the plan or the ticks change.  Signing
   keeps every check of ADR 0047.  The full support stays below the plan, folded.  A model, where approved, may explain
   the plan; it cannot draft or change it, and an answer giving a dose — in Arabic or Chinese numerals — is not shown.

   Why rules and not a model: every line of the plan must be traceable to a rule or a passage and the same for the same
   facts; a model drafting treatment would be the AI generating the prescription the regulation forbids; and most
   clinicians have no approved model, so a plan that needed one would be no plan at all.

## Results

* `tests/clinic/engine.test.mjs`: the plan on the walkthrough without a plan of its own (education, exercise, weight,
  review and the walking-aid reminder; diclofenac gel; 蠲痹汤 with its amounts; recovered cases without flags), on a
  record that knows little (it asks what the diagnosis waits on), and while urgent (nothing); every formula's amounts
  and every case's treatment found verbatim in the passage it names.
* `tests/clinic/browser.test.mjs` (Chromium): the quick mode from a new case to the signature — chips, the urgent
  questions answered, a key question, the plan with 蠲痹汤 and 當歸（一錢半） under the historical label, the NSAID allergy
  answered in place and the plan redrafting with diclofenac, adopted and signed: the decision has the items, the two
  proposed medicines have no amount, the audit has `quick` and `adopted`, the record's own plan is empty, no request but
  the page's files; the assistant approved with one click; the English page with every new string translated.
* A third adversarial review before merging found eleven defects, each fixed and now a test: adopting overwrote verdicts
  already given; a plan with medicines could be drafted and adopted while an urgent rule was not yet ruled out; a plan
  written before was recorded as "no initial plan"; adopting named no medicine in the audit; the card said "adopted"
  while redrafting, could not be adopted again in step with the record, and left unticked selections proposed; the
  formula's cautions and the review's findings were missing from the card; the approval preselected an endpoint and
  never showed its address; a second topical NSAID was drafted beside the clinician's own; the new strings were not yet
  translated, and two sentences contradicted the amounts now shown; the folded grounds closed on every click.  Also: the
  dose filter now reads Chinese numerals, and the quick screen takes the medicines.

## Not done here

* A modern dose, a unit conversion, or an amount carried from a source into a proposal: declined, as above.
* A model that drafts or ranks the plan; the quick mode for more conditions than knee pain.

## Consequences

* A quick decision cannot show the change of mind (there was no plan to change): the audit marks it `quick`, so an
  analysis of what the support changed can set those decisions apart.  A pre-ticked plan invites adopting it whole; the
  record shows whether a line was unticked, and the signing checks do not depend on how a medicine was proposed.
* **Rollback**: the step-by-step mode is the default and complete; remove the `快速` option (`gm` in
  `view/clinic-guide.js`) and `plan.js` loads nowhere.  The recorded amounts are table data; dropping `dosage` and
  `regimen` hides them.
