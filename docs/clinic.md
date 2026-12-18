# TaoClin · 临床决策支持 — clinical decision support: a consultation in any specialty, and adult knee pain as its first rule pack

A workspace of its own in the web client, below 科研综述 in the side bar: a clinician records the facts of an encounter
and **their own initial plan first**, freezes it, and only then sees what the workspace has to say — what needs
attention now, what might have been missed, whose cases are worth reading, and whether the plan can be used together.
It records the change of mind (what was accepted or rejected, why, who signed, what happened next), because a final
prescription alone cannot show which decisions the clinician had already made, what the system helped uncover or what
errors it introduced.  It never writes a prescription or a dose; nothing of a case leaves the page unless the clinician
has approved a model for the assistant, and then only what they ask it, to that model alone.  It opens as a guided
conversation (the form one click away); after the freeze, the prescriptions and formulas the symptoms suggest and the
cases worth reading can be clicked to select, each with the amounts its source records, as history.  Its quick mode turns
clicked symptoms into a recommended plan the rules draft, for the clinician to adopt, change and sign.  A complaint of
any other specialty is a general consultation: the universal red flags and NEWS2 first, and an AI agent (an approved
model only) that leads the history, then — after the clinician's own impression is frozen — assesses and drafts a plan
the clinician adopts and signs (below).  The decisions and their reasons: [ADR 0046](adr/0046-taoclin-clinical-decision-support.md),
[ADR 0047](adr/0047-taoclin-guided-mode-candidates-and-assistant.md),
[ADR 0048](adr/0048-taoclin-quick-mode-recommended-plan-historical-amounts.md) and
[ADR 0049](adr/0049-taoclin-consultation-any-specialty-with-an-agent.md),
[ADR 0050](adr/0050-taoclin-specialty-packs-and-clinic-readiness.md) and
[ADR 0051](adr/0051-taoclin-clinical-safety-review.md) (what a clinical safety review found, and the safeguards every
pathway now shares: below), [ADR 0052](adr/0052-taoclin-2-outpatient-desk-historical-approaches-follow-up.md)
(TaoClin 2.0: the outpatient desk, the historical approaches and the follow-up: below) and
[ADR 0055](adr/0055-taoclin-agent-conversational-generative.md) (TaoClin Agent: every encounter led as one conversation,
its documents generated: below) and [ADR 0056](adr/0056-taoclin-uses-tao-r1-by-default.md) (Tao-R1, the site's own
model, by default: below); running it in a clinic:
[clinic-operations.md](clinic-operations.md).  The code: `web/js/clinic/` (the engine and its
tables, typed under `tsc --strict`), `web/js/view/clinic.js` and `web/js/view/clinic-guide.js` (the workspace, as a form
and as a conversation) and `web/js/clinic-model.js` (the assistant's gate); tests: `tests/clinic/` and
`tests/test_clinic.py`.

**Not validated for clinical use.**  The tables are a pilot, checked against their sources on 2026-12-04 and due again on
2027-06-04 (`knowledge.js`); past that day every item they decide is held, and a decision is signed only with a manual
review recorded (who reviewed it, against which current sources) — a handoff always.  The example pathway follows NICE (England);
a deployment uses the sources its own institution approves.  Use it with synthetic or de-identified cases only.

```
 clinician ──► 临床决策支持 (side bar, #/clinic)                       the page only — no model, no server
               │                                                ┌────────────────────────────────────────┐
               ├─ 事实    facts (present/absent/unknown/conflicting, │ record.js   two clocks, audit, snapshot  │
               │          onset, when known), goals, medicines    │ privacy.js  identifiers refused          │
               ├─ 初始计划 the clinician's plan ── freeze ───────► │ snapshot of what was known then          │
               ├─ 决策支持 the four questions ◄────────────────── │ engine.js   urgent → tiers → reminder    │
               │                                                │             → questions → cases → meds   │
               ├─ 决策    accept / reject + reason, signer role ─► │ decide()    added / removed, verdicts    │
               └─ 随访    outcome, walking, pain, done ─────────► │ addFollowUp()  done ≠ suggested again    │
                                                                │ store.js    IndexedDB taoclin-u-<user>   │
                                                                └────────────────────────────────────────┘
```

## The steps

1. **事实 — facts.**  Age, sex and BMI (overweight by the Chinese adult standard, WS/T 428—2013); the patient's goals and
   their own words; findings in eight sections (symptoms and site, course and triggers, red flags, function,
   examination, the TCM four examinations — judged separately —, comorbidities, previous responses), each **present,
   absent, unknown or conflicting**, with when it began and when it reached the clinician (the two clocks); the
   medicines — prescribed, self-bought, Chinese formulas and patent medicines, medicinal diet and food, supplements — as
   current, stopped or proposed, with each ingredient's daily amount from the label in hand (blank: unknown), and
   mutually exclusive ones in an alternative group.  Nothing unknown is ever imputed.
2. **初始计划 — the initial plan.**  The clinician ticks their plan from the pathway (core, optional, tests and checks,
   and the items the pathway does not recommend, if the plan has them) and freezes it.  Freezing keeps a snapshot of
   exactly what was known at that moment; later changes go to the audit log and never into the snapshot.  Until then no
   suggestion is shown — the urgent rules excepted, which alert at once; the medicines' review too waits for the
   freeze.  **Silent mode** computes and records the suggestions without showing them (at the freeze and again at the
   signing): the control arm of an evaluation.
3. **决策支持 — decision support**, the four questions of the design:
   * **What needs attention now?**  Urgent findings first (septic arthritis, fracture after injury, deep vein
     thrombosis, a tumour), each with what to do; while one is met the routine plan, the reminder and the cases wait.
     A rule not yet ruled out asks its question in a banner.  Then the working assessment (the NICE clinical diagnosis,
     atypical features), the alternatives worth comparing with the point that tells them apart and the test only when
     its result would change management, and the next one or two questions.
   * **What might I have missed?**  At most one optional action missing from the plan, only with a trigger specific to
     this patient, low risk and an unmet goal; with why, the trigger, the goals it serves, when to withdraw it, when to
     review it, its source and its scores — or the slot left empty, saying why.
   * **Whose cases are worth reading?**  Historical cases from the classical case collections in the corpus: similar
     ones, a contrasting one at the same site with the finding that distinguishes them (ask it), a later commentator's
     disagreement, two readings of one case and the observation that would tell them apart; the practitioners by an
     adjusted mean; the clinician's own decided cases in this browser.  The formulas the cases record appear only in a
     scholarly view and never enter the plan.
   * **Can the plan be used together?**  The medicines reviewed together, under each combination of alternatives:
     duplicates and daily totals (only where ingredient, unit and route compare), two systemic NSAIDs, NSAIDs with
     anticoagulants, antiplatelets, SSRIs, steroids, ACE inhibitors or ARBs, diuretics and with the patient's kidneys,
     stomach, heart, allergy and pregnancy, warfarin with 丹参, 当归, 枸杞子 and ginkgo, 甘草 with diuretics, steroids and
     high blood pressure, the Eighteen Incompatibilities (十八反), toxic medicines and aconite, banned substances, food
     that is also in the formula; what was not checked is said.  Problems that block or hold name who must resolve them.
   Every combination of the alternatives is checked apart; beyond 256 of them, all of them together (stricter, never
   laxer), and the panel says so.  An entry that lists an ingredient twice counts both amounts.
   Every action of the pathway is listed in its tier — **required, optional, on hold, contraindicated** (or paused while
   something urgent is met) — with its reasons, its evidence, the facts against it and the facts it lacks.
4. **决策 — the decision.**  The plan's items kept or removed; each item shown accepted or rejected, with a reason
   (patient does not want it, not applicable, already done, later, disagree with the evidence, other); the signer's role
   (never a name), the review date and the handoff (required while something urgent is met).  A contraindicated item
   cannot be accepted here: a decision whose final plan holds one is not signed, nor one with an item on hold or an urgent
   finding and no handoff (`engine.js`, `sign`, checks the final plan as a plan).  Revising a decision (修订决策) makes
   the new one current and keeps the earlier one whole (`revisions`).
5. **随访 — follow-up.**  Outcome against what was agreed — walking distance, pain, what was actually used and tolerated;
   what is marked done is not suggested again, and the next visit carries the lasting conditions known to be present and
   the medicines over with the times they were known — one proposed stays proposed, with its alternatives, until someone
   confirms it was started; everything else is asked again (below).

## The safeguards every pathway shares (`gate.js`; ADR 0051)

A clinical safety review (13 December 2026) found the safeguards were there, but not on every route. They are now
properties of the encounter, the same in the form, the guided and quick modes and the consultation:

* **One gate.** One triage reads the universal red flags and NEWS2, the specialty pack's rules and, on a rule pathway,
  the pathway's own urgent rules, all over the same facts. Knee pain with persistent chest pain is suspected ACS on the
  knee pathway too. Then comes the population: the adult knee pathway is for people aged 16 and over, and an unknown
  age is asked first. **Routine care** (the pathway's items, a medicine, a formula, a drafted plan, the cases) is open
  only when four things hold: no rule is met, no emergency or urgent rule is still unresolved, the red-flag screen is
  complete, and the patient is one the pathway is for. Otherwise every entry point says why (`WHY`), and the signature
  takes **a handoff only**. The initial plan's items, a consultation's routine items and the proposed medicines stay in
  the record (`decision.paused`), shown with the decision and never approved by the handoff. They are not carried to
  the next visit, and a later decision takes them up again only once confirmed as reassessed (`decision.resumed`).
  Every routine tier is suppressed meanwhile, with the reason.
* **Nothing pre-ticked.** No medicine or formula is selected by default. A formula is drafted only when one of its own
  features is present, and the recommended references (recovered cases) are shown beside how every similar case ended.
* **Complete scores.** A score has a total and a band only when every item is answered, explicitly or from the record.
  Until then it shows the subtotal, the range the total can still take and the items unanswered, in the page, the
  assistant's context and the summary.
* **Medicines tied to the plan.**
  * A plan item that names a medicine enters it, linked, clause by clause ("ibuprofen and warfarin" enters both).
  * Removing the medicine removes its items, and a signature needs every named medicine still on the list.
  * Each entry shows what the check covered: complete, partial with each gap, or not covered.
  * An instruction avoids a medicine only when it starts by saying so (避免阿司匹林). A drug the tables know only as an
    ingredient is entered with that ingredient, so its class is checked. A contraindicated medicine blocks whatever its
    status says, and one being taken needs a handoff saying who deals with it.
  * An entry the tables do not hold needs a check recorded by a role, or a handoff naming who checks it.
  * The NSAID pregnancy check covers topical products, and pregnancy is asked up to 55.
* **Conflicts.** A fact the assistant reads that the record states otherwise (and earlier) is shown with both statements
  and their times. The clinician keeps or changes the record, and the signing waits until they do.
* **Visits as known then.**
  * A next visit carries lasting conditions known to be present, and known prior responses. Everything else is asked
    again: every negative, symptom, sign and red flag, a consultation's facts in words, the pregnancy, the
    reconciliation and a medicine's check.
  * A replay reads only what was decided, and the outcomes reported, by its time, and never a later visit of its
    episode.
  * A frequency's opportunities are fixed when decided.
* **The basis of a signature, and revisions.** A decision keeps what it was signed on. A change since is shown with a
  way to revise, and each earlier decision is kept whole (`revisions`). The summaries export only what is current: the
  assistant's draft only while it can be adopted, and a decision's routine items flagged once an emergency has
  appeared since.
* **Lapsed tables.** Routine advice waits, and a decision needs a manual review recorded (above).
* **The assistant's output.** An item citing a passage the assistant was not given is shown, never adopted. A
  regimen, meaning how often and how long a medicine is taken, is a dose.
* **The notice and the storage.** The page says whether anything goes to a model, and to which. A signature is
  refused while the browser keeps cases only in the page, and taken back if it could not be written.

## The agent (TaoClin Agent; `copilot.js`, `documents.js`, `view/clinic-agent.js`, ADR 0055)

Every encounter opens as one conversation with the agent (`TaoClin 智能体`).
* The knee pathway keeps `门诊工作台`, `逐步`, `快速` and `完整表单` one click away.
* A consultation keeps `完整问诊`.

The screen has five parts:
* the safety banners, pinned above;
* the thread;
* the agent's turn;
* the box the clinician writes in (Enter sends, Shift+Enter starts a line);
* a rail: the case at a glance, how far the encounter is, and its documents.

* **The agent's turn is computed from the record** each time the page is drawn (`kneeStep`, `consultStep`).
  * It says where the encounter is and asks at most three questions, answered in place. It brings in the part of the
    record to complete now (the same widget, checks and audit as the steps and the desk) and offers what fits.
  * Its order:
    1. an emergency: before the freeze, the facts frozen first (`冻结并交接`), then its handoff and its referral letter.
       After a decision signed without a handoff, the emergency returns and the decision is revised;
    2. what an urgent rule not yet ruled out waits on;
    3. the age and sex;
    4. the red-flag screen (three at a time, or the rest at once);
    5. for a consultation, the specialty's own red flags, the vital signs and the impression;
    6. the facts;
    7. the clinician's own judgment and plan, frozen;
    8. only then, the comparison of classical approaches (once the pattern judgment is recorded), the recommended plan,
       what still holds it, and the decision;
    9. the follow-up.
* **Every message is read in the page** (`capture.js`).
  * The facts its words state are offered with those words: each confirmed on its own, or the sure ones together.
    Never a red flag's or a contraindication's absence together.
  * While a red flag read as present is unsettled, the screen's "the rest are absent" leaves it alone.
  * Under each message the thread shows what was read in it, against the record as it is now: recorded ✓, differs ≠,
    not recorded ·.
  * A short message may be a request: `写转诊信` / "write a referral letter", `写病历`, `给患者的宣教`, `下一步`,
    `为什么…`. Chips offer the same in every language. A longer message is the case, whatever it mentions.
* **With a model** (`clinic-model.js`: Tao-R1 by default, or an approved one), each message is also one request to it,
  logged before it is sent.
  * **What the model is given.** The support's state: the gate, the questions the support asks, the clinician's judgment
    once recorded. After the freeze, also the comparison and the recommended plan with their sources. The patient's
    identity never.
  * **How its answer is shown.** Clause by clause as it arrives, each whole clause only once it passes the checks.
  * **What is kept** (`parseKnee`):
    * a fact, only with words found in what the physician wrote;
    * a question, only one the support asks;
    * a citation, only one of the sources it was given.
  * **What is withheld.** Its words are withheld whole for any of these:
    * a dose or regimen (an amount the clinician once wrote excuses none);
    * an identifier;
    * a treatment, formula, pattern or diagnosis the clinician was not shown, before the plan is frozen, or while
      routine care is closed or silent.

    The thread says which. Once suggestions are shown, an item the support did not show is named back.
  * **A consultation** keeps its assistant's own protocol (below) in the same thread: `请助手评估`, `请助手起草方案`.
* **Documents** (`documents.js`):
  * `门诊记录`, a visit note;
  * `给患者的说明`, the patient's handout, in plain words, with when to seek help at once (the pathway's own urgent
    signs);
  * `转诊与交接`, a referral or handoff letter;
  * `随访记录`, the four-line follow-up note.

  Each is drafted from the record alone: a fact recorded, the clinician's own words, a decision signed, or a rule's own
  words. A dose never appears: "doses and directions are set by the physician". A medicine is told to the patient only
  once a decision signed with routine care open approved it; a paused one is marked so.

  With a model (Tao-R1, or an approved one), `AI 润色` rewrites the handout's plain words and adds a summary (`小结`) to a visit note. The
  letter and the follow-up note are never rewritten. Everything else stays as drafted and in its place: the urgent
  instruction first, the screen, the facts, the medicines, the safety net, the next review, the decision. The pseudonym
  and the date are never sent. A model's text is refused whole if it gives a dose or regimen, carries an identifier,
  names a finding or an item the draft does not, states a finding otherwise than the record, or adds a reassurance. A
  draft the clinician has edited is not rewritten.

  The clinician edits the text and keeps it (`保存到病历`). It is checked for identifiers (so are a copy and a download),
  kept with who drafted it, written to the audit, and exported in the summary.

## The outpatient desk (TaoClin 2.0; `view/clinic-desk.js`, ADR 0052)

The desk lays out three tasks on one screen (one, two or three columns as the encounter's width allows); `TaoClin 智能体`,
`逐步`, `快速` and `完整表单` stay one click away.

* **① 核对事实 — confirm the facts.**
  * **The patient's words.** Typed or pasted (Chinese or English), they are read in the page by rules (`capture.js`;
    nothing is sent). Each finding read is shown with the words it rests on, to confirm, flip or ignore. "Confirm all"
    takes the sure ones, never a red flag's or a contraindication's "no" (each confirmed on its own); a contradiction
    within the words, or against the record, needs a choice. A denial counts only for the word it governs; uncertain
    words are flagged; a question is read only with its answer; what is not said stays unknown. A red flag read as
    present is offered, never recorded unasked.
  * **What is known.** Confirmed findings keep their words (an evidence card shows them). Below them: what is present,
    what is explicitly denied, and what is still unknown that matters. Heaviness is not weakness, and the page says so.
  * **Safety and medicines.** The red-flag screen, the urgent questions and the medicines sit in the same panel.
* **② 比较思路 — compare approaches.**
  * **Closed while routine care is.** Nothing shows while routine care is closed (the gate: an urgent rule, the screen,
    the population), only why.
  * **The judgment first.** The clinician writes a preliminary judgment of the pattern, or "undecided", before any
    reading (`plan.tcm`, the baseline of the decision's change).
  * **Then the comparison.** The next one or two questions (present, absent, unsure, later); the **first comparison**;
    the **alternative interpretation**, the strongest other approach a question can still decide, with that question.
    More approaches, those a denial contradicts and those too sparse to rank are one click away.
  * **"核对我的拟用方" (check my proposed formula).** It identifies the version first, then shows what fits, what is
    against, what is critically missing, the other approaches and the product's standing today.
  * **The readings by era.** A reading list, never a ranking.
* **③ 记录今日决定 — record today's decision.**
  * **The acts on readings.** Each card can read the passage, save the source, add its questions, or decline it with
    a required reason. The acts are listed here; the questions added are answered here.
  * **The plan and the signature.** The initial plan and its freeze, then the recommended plan: no historical formula
    is ticked, historical amounts never enter the plan. Then the signature and the follow-up.

**How the historical approaches are ranked** (`approaches.js`).
* **Readings.** Each is a passage of the corpus (era, book, edition, place), with the features it states. Each feature
  is weighted, marked where it tells the reading apart, and carries the passage's own words for it.
* **Retrieval.** Four routes: the passages' features, the formula–finding network, historical first visits
  (presentation only) and the clinician's own decided records. They are fused by reciprocal rank,
  RRF(c) = Σ 1/(60 + rank), each source cluster once per route (济生方's 蠲痹汤 and its copy in 明医指掌 are one cluster).
* **The rerank.** S = (M − 1.5X)/(M + X + U + D): the weight present, the distinguishing features denied, the weight
  unknown, the other denials (not deducted, never raising a score).
* **Not ranked.** A reading is too sparse to rank when its passage states a total weight under 5, when less than 30 % of
  it is present or denied where it tells readings apart, or when it matches only on the complaint. A reading whose
  distinguishing feature is denied is compared, never ranked.
* **Approaches before formulas.** Each approach is led by its strongest reading, distinct approaches first. A
  practitioner preference reorders only within a tier, and the neutral order is kept.
* **Sources to verify.** Those the corpus does not hold (妇人大全良方's 三痹汤, 医学心悟's same-name 蠲痹汤) are listed
  to verify, never ranked and never given a composition.
* **What a score is.** The weights illustrate a design: S is relevance to a text, not a chance of benefit.

**The next question.** Each open feature is simulated present and absent, both weighed equally. What changes is
weighed (the leading approach, the order, an approach's lead, the scores, what is ranked), less the question's burden.
A question that changes nothing is not asked. The order is the urgent questions, then the medicines while not
reconciled, then a question that may change urgency (a leg weakness), then the rest by value, and the goal last. A
weakness told after the screen is asked again, whether new or progressive, before anything else.

**The follow-up** (`followup.js`; the same card on the desk, the form and every consultation).
* **What is asked.** The red flags again, one click when none; a new one is a next visit, as an emergency. The
  patient's words, read for products bought or taken: one the tables cannot name keeps their words, flagged to verify,
  and no combination with it is called safe. Each signed medicine's actual use. The goal and its measure, last time and
  now. The outcome.
* **The four-line note.** The goal and its change; the actual use and the patient's own changes; tolerability and new
  risks; the next review and who does it (a role). The clinician confirms it.
* **What it never says.** A follow-up missing past its review date is never "no benefit". A medicine not taken never
  shows a lack of benefit. An improvement is never credited to the previous formula.
* **The next visit.** It opens from the card. There, last visit's symptoms and signs can be confirmed in one click once
  asked; red flags, the findings the urgent rules read, the pregnancy and the medicines' reconciliation are asked afresh.

## The guided mode

The workspace opens as one column in which it asks and the clinician answers by clicking: the patient's age, sex and
BMI; the symptoms and signs, clicked to select by section (a click marks one present, a second click returns it to
unknown — never absent by omission; what the questions answered absent is shown struck through); an urgent rule not yet
ruled out, then the one or two questions worth most; the goals; the medicines (a quick list; amounts and alternative
groups in the form); then the clinician's own plan, clicked and frozen — or frozen empty ("no plan yet"), which the
record shows as such.  After the freeze: what needs attention now, the one reminder (accepted or not, with a reason),
the candidates to click, the cases, the medicines' review and the decision to sign, then the follow-up.  It is the same
record, engine, decision draft and audit as the form (`view/clinic.js` passes its parts to it), and `完整表单` switches to
the form at any step.

## The quick mode and the recommended plan (`plan.js`)

`快速` (beside `逐步`, the step-by-step conversation; the choice is kept in this browser) puts it on one screen: age, sex
and BMI; the common symptoms and signs as chips, a click to mark one present, more one click away; the medicines taken
or proposed (the review needs them); an urgent rule not yet ruled out asked first — no plan until it is answered —; the
key questions, the facts the clinical diagnosis waits on; then **生成推荐方案**.  That freezes the plan: one written
before (in the steps or the form) as it is, shown on the screen; none, and the audit says so (`quick`: "no initial plan
written first"), so the record shows that this decision had no plan of the clinician's own before the support was seen.

The recommended plan is drafted by the rules, with no model: retrieval and matching over what the engine has already
decided —

* **处理项目**: the pathway's required items here (a check only once indicated) and the one reminder;
* **首选药物**: where pain is a goal or a finding, the first product of the first-line medicine (topical before oral)
  that nothing holds, with what the review says of it; the second line and the injection are never drafted, and one
  NSAID at most — the topical one already selected, or none while another NSAID is entered or selected;
* **方剂（依证型）**: the formula of the supported pattern that nothing holds, the closest fit first, with the amounts its
  source records (below), its cautions and what the review says of it for this patient — the one already selected, or
  none beside a formula that is the patient's or the clinician's own;
* **须先核实**: what waits on a fact or a check before it can be offered, with the questions to answer in place — the
  plan redrafts as they are answered;
* **参考病例**: the two most similar cases the source records as recovered, without harm, a toxic medicinal or a banned
  one, each with its treatment and amounts as recorded.

While something urgent is met there is no routine plan, only the urgent step; while an urgent rule is not yet ruled out
(in the steps, or after a fact is changed), none either — the card names what to answer first.  Each line is ticked as
already decided: a verdict given in the decision (its reason kept), or what was adopted; ticked otherwise.
**采用此方案** puts the ticked items into the decision draft (a reminder accepted or not by its tick), adds the ticked
medicines as *proposed*, every amount blank, and takes back what a click or an earlier adoption added that is now
unticked (never the patient's or the clinician's own entry); the audit names what it changed, items and medicines.  The
card says when the draft and the decision agree; when a new fact changes the plan, or a tick is changed, it can be
adopted again.  Then the clinician changes what they will and signs with the same checks as everywhere (the review's
blocks and holds, the handoff).  The full support (what needs attention, the candidates, the cases, the review) stays
below, folded until opened.  The assistant, where approved, can be asked to explain the plan; it does not change it.

## A consultation in any specialty, with the agent (`consult.js`, `triage.js`, `view/clinic-consult.js`)

A new case is filed under a specialty (24 departments) with its chief complaint.  A complaint a rule pack covers (adult
knee pain, so far) is suggested that pack, and the clinician keeps it or not; every other one is a **general
consultation**, one column:

* **The red flags, first and always** (`universal.js`): 25 findings by system — neurological, heart, lungs and
  circulation, infection, digestive, obstetric, spine, mental health — each clicked present, absent or unknown, and,
  once each has been asked, the rest recorded absent in one click.  Rules on them, each as its source says it (stroke by
  FAST, NG128; acute coronary syndrome, CG95; anaphylaxis and the ABCDE approach, Resuscitation Council UK; meningococcal
  disease and meningitis, NG240; thunderclap headache, CG150; upper GI bleeding, CG141; ectopic pregnancy and bleeding
  in pregnancy, NG126; cauda equina, the NHS England pathway; self-harm, NG225).  A rule met comes first, with what to
  do: the routine plan stops and the decision needs a handoff.  A rule partly present asks what it waits on (pelvic pain
  with pregnancy unknown asks pregnancy and tenderness).  Children: the page says these are adults' red flags.
* **NEWS2** (`triage.js`, RCP 2017) on the vital signs: each parameter's points, the sum, its response (a single 3 or
  5–6 urgent, 7 or more high); a sum with parameters missing says only what it already reaches.  Not for under 16s or in
  pregnancy.
* **The background and medicines**: comorbidities, the medicines taken or proposed — those of the tables reviewed
  together as in the knee pack, a medicine the tables do not hold named and said to be unchecked.
* **The facts in the clinician's words**: each present or absent; changed or withdrawn; recorded with who first stated
  it.
* **The agent**, on the clinic's model (Tao-R1 by default, or an approved one; the gate, as for the assistant): it leads the history, one action a turn —
  *ask* (at most three questions, a red flag by its id; the facts it read in the clinician's words, each recorded only
  once confirmed), *search* (the classical corpus, searched by this browser's own runtime — or one on this machine, never
  one elsewhere — at most two rounds, the passages given back), *assess* (the diagnoses to compare, for, against and what
  tells them apart; the traditional pattern apart, citing only the passages it was given) or *plan* (items by kind, no
  dose).  It is sent the case without the pseudonym, any date or the clinician's impression.  Before the impression is
  frozen it only asks and searches.  Whatever it answers, only what passes is kept: a known action within bounds, red
  flags by known ids, citations to passages it was given, no text that gives a dose (Arabic or Chinese numerals, modern
  units, or old ones not quoted from the source); its medicines named to the tables where they can be.
* **The impression, frozen**: the clinician's own judgement and plan before the agent's assessment and plan (or none,
  which the audit says).
* **The plan adopted and the decision signed**: the agent's items ticked and adopted (a medicine or formula as
  *proposed*, reviewed with everything else); the clinician's own items and diagnosis; signed once the screen is
  complete, nothing is not yet ruled out, a handoff says who resolves what is urgent or held, and there is a diagnosis or
  an item.  Then the follow-up.

Every request to the model, and every search, is written to the encounter's audit log.  Without a model the
consultation is the same record by hand.  `通用问诊示例` opens a synthetic one (a 35-year-old woman with three days of
headache).

## Each specialty's own content, the scores, and readiness (`specialty.js`, `scores.js`, `view/clinic-ready.js`)

Every specialty has a pack beside the universal screen: its own red-flag findings and rules — each with its source, the
place in it and the source's own words, shown with the rule (出处原文) —, the history a consultation in it takes, as
prompts, and the validated scores it uses, as calculators.  A rule met at emergency or urgent level comes first and
stops the routine plan; at *soon* (a referral or a prompt test: a suspected cancer pathway, a very urgent blood count)
the decision must say who does it and when; at *block* (a contraindication) the signing waits until the facts change; at
*caution* it is said.  A specialty's findings are asked as its rules need them, and only once a finding is reported: an
age threshold and the sex come from the record and never raise a question by themselves.  The scores — CRB65 (NICE
NG250), Wells for PE and DVT, CHA₂DS₂-VASc, ORBIT, FeverPAIN, Centor, the Glasgow Coma Scale, PHQ-9, GAD-7,
Glasgow-Blatchford, the weighted 7-point checklist — are answered item by item, with their source's reading of the total,
its note where the source qualifies it, and its words; any other score can be added to a consultation.

The content, verified source by source (each rule's source and its words are in `specialty-content.js`, generated from
the verification; ADR 0050 says how):

| Specialty | Rules (by level) | Findings | History prompts | Scores | Sources of its rules |
|---|---|---|---|---|---|
| 全科（普通内科） (general) | 5 (soon 5) | 13 | 8 | CRB65, FeverPAIN, Centor, Wells (DVT), PHQ-9, GAD-7 | NICE NG12 |
| 心血管内科 (cardiology) | 5 (emergency 2, urgent 2, soon 1) | 19 | 8 | CHA₂DS₂-VASc, ORBIT, Wells (PE) | NICE CG109; NICE NG106; NICE NG196; NICE CG187 |
| 呼吸内科 (respiratory) | 5 (emergency 2, urgent 1, soon 1, caution 1) | 33 | 7 | CRB65, Wells (PE) | BTS/SIGN 158; NICE NG158; NICE NG250; NICE NG115; NICE NG12 |
| 消化内科 (gastroenterology) | 5 (emergency 1, urgent 2, soon 2) | 17 | 8 | Glasgow-Blatchford | NICE NG12; RCS England / ASGBI commissioning guide (2014); NICE NG104; BSG (Oakland K et al. Gut 2019) |
| 神经内科 (neurology) | 5 (emergency 1, urgent 2, soon 2) | 16 | 8 | GCS | NICE NG127; NICE NG234; NICE NG217; NICE NG12 |
| 内分泌科 (endocrinology) | 5 (emergency 4, urgent 1) | 23 | 8 | — | JBDS-IP 02 (2023); NICE NG17; NICE NG19 |
| 肾内科 (nephrology) | 4 (urgent 3, soon 1) | 26 | 8 | — | NICE NG148; NICE NG203 |
| 风湿免疫科 (rheumatology) | 3 (urgent 2, soon 1) | 10 | 7 | — | BSR GCA guideline (2020); NICE NG219; NICE NG100 |
| 感染科 (infectious) | 5 (emergency 2, urgent 3) | 34 | 8 | CRB65 | UKHSA malaria prevention guidelines (2026); ACDP VHF guidance (DHSC, 2026); NICE NG253; NICE NG141 |
| 血液科 (haematology) | 5 (emergency 1, urgent 1, soon 3) | 19 | 8 | Wells (DVT), Wells (PE) | NICE CG151; NICE NG12; NICE NG158 |
| 肿瘤科 (oncology) | 5 (emergency 2, urgent 3) | 22 | 8 | Wells (DVT), Wells (PE) | NICE NG234; NICE NG253; Scottish Palliative Care Guidelines (NHS Scotland); Society for Endocrinology emergency guidance (2016) |
| 普通外科 (surgery) | 5 (emergency 2, urgent 2, soon 1) | 26 | 8 | Wells (DVT) | NICE NG156; RCS England / British Hernia Society commissioning guide (2016); RCS England / ASGBI commissioning guide (2014); NICE NG147; NICE NG12 |
| 骨科 (orthopaedics) | 5 (emergency 3, urgent 2) | 10 | 7 | Wells (DVT) | NICE NG37; BOAST Compartment Syndrome (2025); NICE NG219; NICE CG124 |
| 泌尿外科 (urology) | 5 (emergency 2, urgent 1, soon 2) | 17 | 8 | — | NICE NG12; NICE CG97; NHS England GIRFT testicular torsion pathway (2026); NICE NG111 |
| 妇产科 (obstetrics) | 5 (emergency 1, urgent 3, soon 1) | 11 | 8 | — | RCOG Green-top 63; NICE NG133; NICE NG201; NICE NG12 |
| 儿科 (paediatrics) | 4 (emergency 2, urgent 2) | 26 | 8 | — | NICE NG143; NICE NG9; NICE NG18 |
| 皮肤科 (dermatology) | 4 (emergency 1, urgent 2, soon 1) | 19 | 8 | 7-point checklist | BAD SJS/TEN guidelines 2016; NICE CG57; NICE NG12; NICE NG141 |
| 眼科 (ophthalmology) | 5 (emergency 1, urgent 4) | 18 | 8 | — | College of Optometrists CMG: PAC/PACG; College of Optometrists CMG: Trauma (chemical); College of Optometrists, Annex 4; BSR GCA guideline (2020) |
| 耳鼻咽喉科 (ent) | 5 (urgent 4, soon 1) | 18 | 8 | FeverPAIN, Centor | NICE NG98; NICE NG84; NICE NG12 |
| 口腔科 (stomatology) | 5 (emergency 3, urgent 1, soon 1) | 20 | 8 | — | SDCEP Management of Acute Dental Problems (2nd ed.); NICE NG12 |
| 精神心理科 (psychiatry) | 5 (emergency 1, urgent 4) | 18 | 8 | PHQ-9, GAD-7 | NICE CG103; NICE CG178; NICE NG69 |
| 康复医学科 (rehabilitation) | 4 (emergency 2, urgent 1, soon 1) | 27 | 8 | Wells (DVT), GCS | NICE NG249; NICE NG232; NICE NG158; Consortium for Spinal Cord Medicine CPG: Autonomic Dysreflexia (2020) |
| 急诊科 (emergency) | 4 (emergency 3, urgent 1) | 19 | 8 | GCS, CRB65, Wells (PE), Wells (DVT), Glasgow-Blatchford | NICE NG232; NICE NG217; NICE NG39 |
| 中医科 (tcm) | 4 (emergency 2, block 1, caution 1) | 18 | 8 | — | 香港衞生署中醫藥規管辦公室（2026年8月21日）; 香港衞生署中醫藥規管辦公室：毒性中藥常識; 香港衞生署中醫藥規管辦公室：安全使用含烏頭類生物鹼中藥材; Chua YT et al. Singapore Med J 2015 |

Total: 112 rules, 479 findings, 189 prompts in 24 specialties; 12 scores.

44 clinical vignettes in `tests/clinic/engine.test.mjs` hold one or more cases of every specialty to the alert its source
calls for, and to no other.

On the start page, 上线前检查 checks what a clinic needs (database, persistent storage, HTTPS, the tables' review dates, the
clinic's model answering a synthetic request, the corpus in this browser, storage, the last backup), and 备份与恢复 exports
every case to one file and restores from one.  [clinic-operations.md](clinic-operations.md) says how a clinic runs it.

## Historical amounts

Every formula shows the amounts its source records, and every historical case its treatment as recorded — quoted
verbatim (the corpus's own text, in its old units: 錢, 兩, 分, 升; a test finds every piece in the passage it names), under
the label that they are a historical record whose measures cannot be converted into a modern dose.  No modern dose is
given anywhere: an amount entered for a proposed medicine is the clinician's, and an assistant's answer that gives one —
in Arabic or Chinese numerals (五克, 每次两片), in modern units or old ones not quoted from the source — is not shown.

## Candidates to click: prescriptions, formulas and cases (`recommend.js`)

Only after the plan is frozen, and none while an urgent rule is met:

* **The pathway's medicines**, each in its tier with its reasons — topical and oral NSAIDs with the products a physician
  may enter (diclofenac, flurbiprofen; ibuprofen, loxoprofen, celecoxib), the injection as an action.
* **The formulas recorded for the traditional patterns the observations support** (`FORMULAS`): 防风汤 for 行痹; 蠲痹汤
  and 乌头汤 for 痛痹; 薏苡仁汤 and 茯苓川芎汤 for 着痹; 白虎加桂枝汤 for 热痹; 独活寄生汤, 大防风汤 and 六味地黄丸 for 足三阴亏损 —
  each with the findings that support its pattern and those its source describes, the book and the passage it rests on
  (《明医指掌》, 《金匮要略》, 《备急千金要方》, 《立斋外科发挥》, 《古今医案按》; a click opens the passage), its composition as the
  source gives it, and its cautions.  None while the reading is unresolved (fewer than three observations, or patterns
  that contradict each other), and none for 痰湿, whose formula no source in the corpus defines.  The evidence is
  classical; modern trials for knee osteoarthritis are few and of low quality, and the panel says so.
* **The cases worth reading**: the similar ones and one that contradicts the patient at the same site (with what to
  ask), each opening its passage, with what it shares with this patient, what was used then and its warnings.

Each product and formula is put through the medication review as though it were proposed now (in place of any entry of
the same product, so it is not counted against itself): what would be held shows on hold, with why; what is
contraindicated cannot be selected; past the tables' review date everything is held.  They are ranked: what nothing
holds first, then the closer fit, then fewer cautions.  A product the patient already takes, or one the clinician
entered, is shown as such and is not a click's to add or take back.  **A selection is not a prescription**: it adds a
*proposed* medicine — its composition as the source gives it (乌头汤's raw 川乌 boiled in honey, a toxic medicinal held
for the pharmacist; 白虎加桂枝汤 with its 粳米), every amount blank — which the review checks with everything else; the
audit records each selection.  **The signing checks it too**: a decision is not signed while the review blocks a proposed
medicine, nor while it holds one and the handoff does not say who resolves it; once signed, nothing more can be picked.
The review checks, besides: a formula or Chinese medicinal in pregnancy (held, whatever source the form names), and
until a pregnancy is ruled out in a woman not known to be 45 or older; ephedra with hypertension (caution) and heart
disease (held); aconite.  Each formula names the passage its composition is taken from, and a test finds every
medicinal of it there.

## The assistant: Tao-R1 by default, or an approved model (`clinic-model.js`, `agent.js`; ADR 0056)

**Tao-R1 with nothing to set up.** The site's own model is used by default: Tao-R1, through the site's default service
(道乃久默认服务).
* It answers when the site has it up for the clinician (on chat.impf.ai, once they are signed in).
* The assistant's row says so, and what it is sent. One click turns it off for this person in this browser, and one
  click turns it back on.
* Each request carries the person's pass and the clinic message's name: one message is one of their questions of the
  day, however many rounds it takes. It never carries the visitor's pass of the site's activity ledger.
* The clinic never submits a conversation record.
* No other model of that service is used, and an endpoint set by hand at its address is refused.

**An approved model instead.** A clinician whose institution requires its own model approves an endpoint, and it comes
first. The endpoint is one of their own model settings: an address over HTTPS or on this machine, a model, a key where
needed. Approving it takes one click on a button that is itself the confirmation that their institution approved it for
de-identified cases.
* Each endpoint is named with its address. With several, the clinician picks which first (none is preselected).
* The approval binds the provider, its address and its model (change one and it lapses). It is this person's, in this
  browser, and can be withdrawn.

Either way, nothing with an identifier (`privacy.js`) is sent. It decides nothing:

* **Intake**: the clinician's own account, in their words, is turned into the form's facts — only known findings (never
  those derived from age, sex or BMI), measures within range, known goals and the medicines the patient takes now (never
  a proposal). Only what is not yet recorded is offered — a recorded fact is never replaced, a red flag never cleared;
  what the assistant says differently is named and left — and nothing is kept until the clinician picks it.
* **Explanation**: asked why an item appears or what a source says, it is given the support's output and its sources —
  none of the patient's own words, notes or pseudonym — and answers in the page's language.  Only the citations it was
  given are kept; any product, medicinal or not-offered item it names that the support did not show is named back as
  such (by its Chinese, page or international name, the longest first); an answer that gives a dose is not shown; the
  answer is marked as an explanation, not advice.

The request goes straight to the clinic's model (the approved endpoint, or Tao-R1 at the site's own service), never
through a server it did not name. An endpoint set by hand at the relay's own address is the relay, and is refused. Once
every check has passed, each request is written to its encounter's audit log (what for, to which host and model) before
anything is sent.

## How an item is placed and ranked (`engine.js`, `rank.js`)

1. **Urgent rules** run first and alone (`assess.js`).
2. **Tiers.**  An action is *paused* while something urgent is met; *on hold* while a fact it needs is unknown, a rule
   has lapsed, a caution needs the physician's weighing, it may only go with another action the plan lacks, an NSAID is
   already in use, or the medication review has a blocking problem; *contraindicated* when a contraindication holds —
   which outranks the pause: an injection planned into a joint that may be infected shows contraindicated, with why;
   otherwise *required* or *optional*.  An item the plan lacks is listed only when it is not done, may be eligible and
   is triggered (a check — hip examination, urate, reconciliation, reconsidering the diagnosis — once it is indicated);
   an item of the plan is always checked, done before or not: one whose conditions this patient does not meet is
   *optional*, the physician's to decide.  Where several findings each make a contraindication hold, each is named.
3. **B** ranks within a tier, with no probability: `B = clip(0.35E + 0.30F + 0.20P + 0.15A − 0.25U)` — evidence, fit to
   this patient, fit to their goals, acceptability, and the burden of what is still unknown.
4. **The reminder**: optional, not planned, not done, low risk, triggered by this patient's findings;
   `T = 0.45B + 0.25G + 0.20D + 0.10R` with `B ≥ 0.65, G ≥ 0.50, D ≥ 0.40, T ≥ 0.68`, where G is what it adds to the
   patient's goals beyond the plan, D one minus its largest Jaccard similarity to a planned action, and R how seldom it
   is documented: only with n ≥ 50 eligible opportunities and a one-sided 95% Wilson upper bound H < 0.15
   (R = 1 − H/0.15).  Sparse records (0 of 8), an incomplete log (more than a tenth undecided) or a frequent action:
   no reminder.  The plan is checked again with the reminder added — nothing else may become held or contraindicated
   by it.  The frequency term can be switched off for an ablation: `T = (0.45B + 0.25G + 0.20D) / 0.90`.  The design's
   worked example — 4 of 120, H = 7.22 %, R = 0.519, B = 0.845, T = 0.827 — is a test.
5. **The next questions**: for each unanswered one, the engine is run again with its answer yes and no; its value is
   the expected change in what the workspace decides (urgent, contraindicated, held, shown, the reminder, the
   alternatives, weighted by what they mean for care) times its prior, less the burden of asking; a question whose
   answer could make something urgent comes first.  At most two.
6. **Cases** (`cases.js`): similarity by finding groups (site, course, pattern, associated findings, response,
   background) over what both records know, `S = sim·√coverage − 0.3·conflict`; a case below S = 0.10 is not called
   similar; a disagreement on a decisive finding at the same site sends it to the comparison with the open finding to
   ask; lists fused by reciprocal rank (k = 60) and diversified (MMR, λ = 0.7); practitioners by
   `M = (n·m + κ·m₀)/(n + κ)`, κ = 5, and `A = 0.65M + 0.20Q + 0.15P`.  A preference adds at most 0.06, only above
   S = 0.55 and without a key disagreement, and never touches the urgent rules or a contraindication; the neutral order is
   always one click away.

Where the reminder's denominator comes from: for the synthetic demo, labelled synthetic counts (or a sparse or an
incomplete log, to show abstention); for a de-identified encounter, this browser's own de-identified encounters of the
last 12 months with a recorded decision — the first eligible opportunity per patient.

## What is kept, and where

* **Only in this browser**: IndexedDB `taoclin-u-<user>` (`taoclin` where nobody signs in), apart from the
  conversations, the memory and the reviews.  Nothing is uploaded, synced, counted by analytics or put in the memory.  No
  model reads a case but the clinic's model (Tao-R1 at the site's own service, or the one the clinician approved), and
  then only what they ask it, de-identified (above); the site's service keeps no conversation record of it.  Signing out with this browser's copy deleted deletes it.
* **Identifiers refused** (`privacy.js`): a resident identity number (the mainland's and Taiwan's), a mobile or landline
  number (with spaces, hyphens or brackets, in full-width digits too), an e-mail address, a labelled record number or
  name (after a colon, 为 or 是, or a space) in any free-text field or the pseudonym is not recorded, and an encounter
  carrying one anywhere — its audit and snapshot included — is neither saved, exported nor imported.  The patient is a
  pseudonym of letters, digits, - and _; the audit says it changed, not to what.  A name written freely cannot be
  recognised — the form says so.  An import is refused whole unless every field the page reads is of its type
  (`record.js`, `validate`); a record the page cannot read is never the page's failure — it can be deleted.
* **Exports**: the encounter as JSON (with the knowledge version it was decided under), read back by the workspace in
  another browser under a new id, the import in its audit log; and a Markdown summary in the page's language for the
  clinician's notes, with the documents kept.
* **The agent's conversation and documents** (ADR 0055):
  * what the clinician wrote and what the clinic's model answered, as kept (the knee pathway's `chat`, a consultation's
    `consult.turns`);
  * the documents kept, with who drafted them.
  Both are bounded and validated, and neither is carried to the next visit.
* **The audit log** of each encounter: created, facts and medicines changed (and whether after the freeze), the freeze,
  what was shown, the decision and each revision, a conflict resolved (both statements), a medicine's check, follow-ups,
  settings, imports; the patient's words entered, the initial judgment, a finding reconfirmed, each act on a reading.
* **The five records** an evaluation needs (`followup.js fiveRecords`): the initial judgment, the suggestions shown,
  the final decision, what the patient did (each medicine's actual use) and the outcome, with the acts on readings; an
  encounter without an initial judgment says so.
* **Two snapshots**: the initial plan's, at the freeze, before any suggestion; and a decision's basis, at the signature
  (the findings, the medicines, the vital signs, the scores' answers, the facts in words). The decisions signed before
  the current one are kept whole (`revisions`), and the routine items a closed gate kept out (`decision.paused`).

## Languages

Every string the workspace shows is in the site's sixteen languages; the decision tables are written in Chinese and shown
through the dictionaries (`tests/clinic/engine.test.mjs` holds every one of them to the English dictionary, and
`tools/typecheck/languages.mjs` the rest).  Herbs, formulas, physicians and books are proper nouns: in Chinese (in
their Traditional forms on a Traditional Chinese page), with their romanisation on a page in another language.  The
classical quotations are not translated.

## Files

| File | What it does |
|---|---|
| `web/js/clinic/knowledge.js` | the decision tables: sources, findings, goals, urgent rules, differentials, questions, actions, what is not offered, TCM patterns, historical cases and their options, ingredients, products, interactions; version and review dates |
| `web/js/clinic/facts.js` | rules read over four-valued facts: yes, no, or maybe — and which unknown facts they wait for |
| `web/js/clinic/record.js` | the encounter: two clocks, the snapshot, the freeze, what was shown, the decision, follow-ups, the next visit, the audit log, validation |
| `web/js/clinic/privacy.js` | identifiers refused |
| `web/js/clinic/assess.js` | urgent rules, the clinical diagnosis and atypical features, differentials, TCM patterns |
| `web/js/clinic/medication.js` | the medicines reviewed together, under each combination of alternatives |
| `web/js/clinic/rank.js` | B, T, the Wilson bound, G, D, the documented frequency |
| `web/js/clinic/cases.js` | case similarity, fusion and diversity, practitioners, the comparison |
| `web/js/clinic/gate.js` | the safeguards every pathway shares: one triage, the population, whether routine care is open and why; the tables' lapse |
| `web/js/clinic/engine.js` | one pass over an encounter: tiers, the reminder, the next questions, the cases |
| `web/js/clinic/store.js` | IndexedDB, this browser only |
| `web/js/clinic/exports.js` | JSON and the Markdown summary |
| `web/js/clinic/labels.js` | the tables' words in the page's language |
| `web/js/clinic/demo.js` | the synthetic walkthrough (62, knee osteoarthritis, wants to walk to the market) |
| `web/js/clinic/recommend.js` | the candidates to click: the pathway's medicines and their products, the formulas of the supported patterns (with the amounts their sources record), the cases — each checked as if proposed |
| `web/js/clinic/plan.js` | the recommended plan of the quick mode, drafted from the engine's tiers, the reminder, the candidates and the cases |
| `web/js/clinic/specialties.js` | the specialties, and the rule packs (adult knee pain) with the complaints they cover |
| `web/js/clinic/universal.js` | the red flags of any specialty, the rules on them with their sources, NEWS2's chart |
| `web/js/clinic/triage.js` | NEWS2, and the universal screen: met, not yet ruled out, not yet screened |
| `web/js/clinic/consult.js` | the agent of a consultation: what it is sent, its actions, what is kept of its answers (sends nothing) |
| `web/js/clinic/general.js` | a general consultation's support and what stops its signing |
| `web/js/clinic/specialty.js` | each specialty's pack: its findings, rules, prompts, references and scores; the age thresholds |
| `web/js/clinic/specialty-content.js` | the packs' content, generated from the verified sources (each rule with its source's words) |
| `web/js/clinic/scores.js` | the validated scores: items, points, bands and their sources' readings |
| `web/js/view/clinic-ready.js` | the readiness check and the backup of every case |
| `web/js/clinic/agent.js` | the assistant's prompts and what is kept of its answers (sends nothing) |
| `web/js/clinic-model.js` | the gate: the one module that may send anything of a case — to the approved endpoint, else Tao-R1 at the site's own service (the relay as Tao-R1 only), never with an identifier |
| `web/js/view/clinic.js` | the workspace as a form, and the parts it shares |
| `web/js/view/clinic-guide.js` | the workspace as a conversation (step by step, or quick with the recommended plan), and the candidates panel |
| `web/js/view/clinic-consult.js` | a consultation in any specialty: the screen, NEWS2, the agent, the impression, the plan and the signature |
| `web/js/clinic/capture.js` | the patient's words read into findings, each with its words: negation, uncertainty, contradiction, spans (nothing sent) |
| `web/js/clinic/approaches.js` | the historical approaches: readings and sources to verify, four routes fused by rank, the rerank, approaches before formulas, the next question, check my formula |
| `web/js/clinic/followup.js` | the follow-up: products bought in the patient's words, actual use, the recheck, the four-line note, missing versus no benefit, the five records |
| `web/js/view/clinic-desk.js` | the outpatient desk (three tasks on one screen) and the follow-up card |
| `web/js/clinic/copilot.js` | the agent's turn computed from the record, what a message asks for, and the model's protocol: what it is given, what is kept, what is withheld, the stream checked clause by clause (sends nothing) |
| `web/js/clinic/documents.js` | the visit note, the patient's handout and its safety net, the referral letter and the follow-up note, drafted from the record; a model's rewrite checked |
| `web/js/view/clinic-agent.js` | the agent: the thread, its turn with the record's parts in place, the box to write in, the rail, the documents |
