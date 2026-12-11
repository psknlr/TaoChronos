# ADR 0046 — TaoClin · 临床决策支持: the clinician's plan first, one reminder at most, and nothing of a case leaves the page

**Status:** accepted · 2026-12-04 · a pilot (adult knee pain), not validated for clinical use.  Amended by
[ADR 0047](0047-taoclin-guided-mode-candidates-and-assistant.md): a guided conversation, candidates to click, and an
optional assistant behind an approved model only; and by
[ADR 0048](0048-taoclin-quick-mode-recommended-plan-historical-amounts.md): a quick mode with a recommended plan, and
the amounts the sources record shown as history (no modern dose).  Adds a workspace to the
web client ([ADR 0034](0034-what-the-site-ships.md): `web/` ships as it is, so `web/js/clinic/` with it); touches no
server, Worker, relay or harness.  Amended by
[ADR 0049](0049-taoclin-consultation-any-specialty-with-an-agent.md): a consultation in any specialty, with an agent in it.

## Context

Three proposals were given together: **TaoClin** (*Clinical decision support for TaoChronos*, design proposal 1.0, a
fourteen-page PDF; the basis here), **TaoCDSS / TaoCARE** (a multi-agent clinical intelligence platform with
physician-adaptive and long-tail recommendation, historical-case reasoning, integrated prescription, OTC, medicinal
diet and nutrition recommendation, and learning from feedback), and **Open Clinical Guidelines, Medical Databases and
Programmable Knowledge Resources** (guideline platforms, Chinese guidelines and TCM standards, DailyMed, openFDA,
RxNorm, HERB, ETCM, USDA FoodData Central, PubMed, Europe PMC, ClinicalTrials.gov, CQL and CPG-on-FHIR, a TaoGuideline
agent).  The request: a new sub-interface positioned under 科研综述, improving on the proposals where possible.

TaoClin's clinical question is whether a system can help a clinician identify **one** appropriate action missing from
their initial plan, within the time available, without increasing serious errors.  Its first screen answers four
questions (what needs attention now; what might I have missed; whose cases are worth reading; can the plan be used
together); its most valuable record is **a change of mind** — the plan before suggestions, the action that changed,
the reason and what happened next.  It starts with an adult chronic knee pain clinic and gives every weight, threshold
and worked example it ranks by.  It also says: treat health data as sensitive; de-identified records may remain
identifiable; exclude case text from public relays, external models, general analytics and personal memory; urgent
care never waits for retrieval; expired rules go to manual review; keep enough audit to reconstruct what appeared and
why.

As the repository stood: the page is plain ES modules with no build, every string in sixteen languages
(`tools/typecheck/languages.mjs`); the website's model service is a relay to a public model; the page's other
workspaces (科研综述, 饮食与体重管理) keep their data in IndexedDB; the corpus (`corpus/web`) holds the classical case
collections (古今医案按, 名医类案) the cases quote; no clinical knowledge tables, medication-interaction rules or patient
records existed anywhere.

## Decision

### What is built

1. **Its own place**: 临床决策支持 directly below 科研综述 (`#new-clinic`), `#/clinic` (the encounters in this browser,
   the demo, a new de-identified case, an import) and `#/clinic/<id>`; the main area widens for it, without the
   composer (`web/js/view/clinic.js`).
2. **An engine with no model** (`web/js/clinic/`, typed under `tsc --strict`): decision tables as data
   (`knowledge.js`, every rule with its source, place and jurisdiction), four-valued facts (`facts.js`: a rule is yes,
   no or maybe, and says which unknown facts it waits for), the encounter (`record.js`), identifiers (`privacy.js`),
   the assessment (`assess.js`), the medicines (`medication.js`), the scores (`rank.js`), the cases (`cases.js`), one
   pass over an encounter (`engine.js`), storage (`store.js`), exports (`exports.js`), the page's words (`labels.js`)
   and a synthetic walkthrough (`demo.js`).  Deterministic: the same encounter gives the same screen.
3. **The workflow of the design**: facts (present / absent / unknown / conflicting, onset and when known), goals,
   medicines of every kind; the clinician's initial plan, **frozen with a snapshot of exactly what was known** before
   anything is suggested (the urgent rules excepted); the four questions; the decision (each item shown accepted or
   rejected with a reason, the plan's items kept or removed, the signer's role, the review date, the handoff); the
   follow-up against the agreed outcomes; the next visit carrying facts and medicines with their times.  An audit log
   per encounter reconstructs what appeared and why; silent mode records the suggestions without showing them.
4. **The ranking of the design, to its numbers** (docs/clinic.md): urgent rules first and alone; every action in a tier
   (required, optional, on hold, contraindicated; paused while something urgent is met); B within a tier; at most one
   reminder, with T and its four thresholds, the documented frequency by the one-sided 95 % Wilson bound (n ≥ 50,
   H < 0.15), abstention on sparse or unreliable records, and the frequency term switchable for an ablation; the
   practitioners by the adjusted mean (κ = 5); preferences bounded (≤ 0.06, only above S = 0.55, never over urgent rules
   or contraindications, the neutral order kept).  The design's worked examples are tests.
5. **The pilot's tables**: adult knee pain after NICE NG226 (osteoarthritis), NG219 (gout) and NG158 (venous
   thromboembolism), the Ottawa knee rule, the world falls guidelines, the Chinese adult weight standard (WS/T 428—2013),
   the Chinese rules on internet diagnosis and treatment, toxic medicines, tiger bone and food–medicine substances, and
   published herb–drug interaction reports; versioned (`taoclin-knee/2026-12-04`), checked on 2026-12-04, **lapsing on
   2027-06-04**, after which every item they decide is held.  Seven historical cases of knee and leg pain from
   古今医案按 (徐可豫, 薛己 twice, 李杲, 张从正, 赵良仁, 徐古塘; the same records in 名医类案 joined to them) with 俞震's
   commentaries, and six TCM patterns with their passages in 类经, 素问 and those commentaries — each quotation the
   corpus's own text in the passage cited (a test).
6. **Nothing of a case leaves the page**: no model reads it, no request carries it, no sync, relay, analytics or memory
   touches it (`tests/test_clinic.py` holds the modules to it; the browser test watches every request of a whole
   walkthrough).  Kept in IndexedDB `taoclin-u-<user>` (`taoclin` signed out), deleted with this browser's copy on
   signing out.  Identity, mobile and landline numbers, e-mail addresses and labelled record numbers or names are
   refused in every free-text field; the patient is a pseudonym.  It never writes a prescription or a dose.

### Improved over the proposals

* **Questions chosen by their effect, computed**: each unanswered question is valued by running the engine again with
  its answer yes and with it no, and weighing what changes for care (urgent, contraindicated, held, shown, the reminder,
  the alternatives) — not by a fixed list.  A question that could make something urgent comes first.
* **Unknown is never imputed**: an action whose eligibility, contraindication or needed fact is unknown is held, and
  says which facts it waits for; a check is listed only once indicated.
* **The plan rechecked with the reminder added** (the design's "check the complete plan again after every change"): a
  reminder that would make another item held or contraindicated is not offered.
* **Alternatives checked one combination at a time**: medicines in an alternative group are never added together, so
  two alternative NSAIDs are not a duplicate, and a problem found under some combinations names them.
* **The comparison panel takes contradictions at the same site** with the open finding that could account for them
  (ask it), rather than only the most similar cases; a case below S = 0.10 is not called similar.
* **Lapsing tables**: the design routes expired rules to manual review; here the whole table set carries a review date
  and holds every item past it.
* **Exports that move a case without a server**: the record as JSON (read back under a new id, the import audited,
  identifiers checked again) and a Markdown summary in the page's language.

### Declined or deferred

* **A model in the loop** (TaoCDSS's orchestrator and agents; "label model inferences separately"): declined for the
  pilot.  The site's model service is a public relay, which the design itself excludes for case text; a rule engine
  is reproducible and auditable to the item.
* **Learning from feedback** (hierarchical Bayesian physician models, a training flywheel, contextual preference
  learning): deferred — the design asks first for the record that can reconstruct why each suggestion appeared, and
  for clinical validation; the decisions recorded here are that record.  Preferences are explicit and bounded.
* **Two tracks of recommendations, OTC and diet recommendation, prescriptions**: declined.  One reminder at most, as
  the design's safety case requires; the workspace checks what the clinician enters and recommends no product, dose or
  diet (the diet mode, 饮食与体重管理, stays separate).
* **External databases and guideline runtimes** (DailyMed, openFDA, RxNorm, HERB, ETCM, USDA, PubMed, Europe PMC,
  ClinicalTrials.gov, CQL, CPG-on-FHIR, a TaoGuideline agent): deferred.  Calling them from the clinic would send what
  is being looked up; licensed, versioned tables loaded with the page are the design's own first step.  A deployment
  would replace the tables with the sources its institution approves.
* **Institutional integration** (record import with OCR, roles and permissions beyond the signer's role, FHIR
  resources, CDS Hooks, a review queue): not done; the record's shape maps onto Encounter, Observation,
  MedicationStatement, MedicationRequest, CarePlan and Provenance when that is wanted.

## Results

* `tests/clinic/engine.test.mjs`: the design's worked examples (B = 0.845; 4 of 120, H = 7.22 %, R = 0.519; T = 0.827;
  M = 0.658 and 0.711), the walkthrough (the urgent question first; the reminder a walking-aid assessment at B 0.788,
  G 0.54, D 0.8, R 0.519, T 0.701), urgent suppression whatever the preferences, holds on unknown facts,
  contraindications, abstention, the ablation, the medication review, the cases, the decision and follow-up, identifiers,
  export and import, every quotation against the corpus, every table string in the dictionaries.
* `tests/clinic/browser.test.mjs` (Chromium): the walkthrough end to end in the page, the encounter in IndexedDB, a
  telephone number refused and not stored, every request a GET for the page's own files; the workspace in English.
* `tests/test_clinic.py`: the above, and that the clinic's modules reach no network and nothing outside the page names
  them.
* An adversarial review of the engine before merging found fifteen defects, each reproduced, fixed and now a test: a
  planned item's contraindication unchecked once it was done, ineligible or paused by an urgent finding; a decision
  signable with a contraindicated item, or a held one without a handoff; alternatives past eight combinations not
  checked; identifiers through the pseudonym, the audit and an import's other fields, and formats the patterns missed
  or misread (full-width, spaced, bracketed, unlabelled by a colon; "medical record reviewed", "brand name:"); a
  malformed import that failed the page; proposed medicines carried to the next visit as current; silent mode that
  recorded nothing; an urgent rule of either-or parts that asked nothing; a topical NSAID not held on an unknown allergy;
  an ingredient listed twice in one entry; a contraindication with two causes that named neither; an amendment that
  followed the clinician to another encounter.

## Not done here

* Clinical validation, the design's four-stage evaluation and its twelve-week pilot plan: an institution's.
* Other conditions than adult knee pain; the nutrition card; patient-facing views; record import from scans.

## Consequences

* The page carries about 3,100 lines more of JavaScript, loaded with it (`app.js` imports the workspace as it does the
  review's), and about 700 more strings in each of its sixteen languages.
* A deployment that wants the workspace for real use must re-check the tables against its own approved sources before
  2027-06-04 and change `VERSION`, `REVIEWED` and `REVIEW_BY` with them.
* **Rollback**: remove the button (`#new-clinic` in `web/index.html`), the route and the imports in `web/js/app.js`;
  the modules then load nowhere.  Encounters already kept stay in the browser's `taoclin*` databases until the person
  deletes them (signing out with this browser's copy deleted does).
