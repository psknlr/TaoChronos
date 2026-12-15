# ADR 0052 — TaoClin 2.0: the outpatient desk, historical approaches ranked before formulas, and the follow-up

**Status:** accepted · 2026-12-15 · amends [ADR 0046](0046-taoclin-clinical-decision-support.md),
[ADR 0047](0047-taoclin-guided-mode-candidates-and-assistant.md),
[ADR 0048](0048-taoclin-quick-mode-recommended-plan-historical-amounts.md) and
[ADR 0051](0051-taoclin-clinical-safety-review.md); a pilot, not validated for clinical use.

## Context

The owner shared a second exchange on TaoClin and a seven-page outpatient design proposal (13 December 2026, synthetic
examples, no code changed), and asked for the new version: "a smarter and more convenient user experience is all we
need", with room for our own improvements. The proposal asks for:

* **a historical-approaches entry**: the patient's words, extracted findings linked to them, then comparisons with
  classical passages, similar first visits and the clinician's own records;
* **three tasks on one screen**: confirm the facts, compare approaches, record today's decision;
* **an explainable ranking**: four retrieval routes fused by reciprocal rank, a rerank on support, contradiction and
  missing information, approaches before formulas, diversity, preferences only within a tier;
* **the next question chosen by its value**, one or two at a time, answers allowed to be uncertain or deferred;
* **"check my proposed formula"**: the version first, then counterevidence, missing findings, alternatives, safety;
* **evidence cards that answer five questions**, and chronological reading leads that tell same-name formulas, aliases
  and modifications apart;
* **a follow-up** with a four-line note, a missing follow-up kept apart from a lack of benefit, a self-bought product
  kept in the patient's words, and no improvement credited to the previous formula;
* **five records** kept for evaluation; adult knee pain first, then a gastrointestinal follow-up.

The safeguards of ADR 0051 stay as they are: one gate for every pathway, nothing recorded that is not the clinician's,
no prescription, no modern dose.

## Decision

1. **The outpatient desk** (`view/clinic-desk.js`), now the knee pathway's default view. The step-by-step conversation,
   the quick mode and the full form stay one click away. The same record, engine, checks and audit as the other views.
   Its three panels lay out by the width the encounter has: one, two or three columns (container queries).
   * **① Confirm the facts.** Age, sex and BMI. The patient's words, read in the page. The findings read from them,
     each confirmed with the words it rests on. Present findings, explicit denials and what is still unknown that
     matters. The red-flag screen, the urgent questions and the medicines beside them.
   * **② Compare approaches.** Closed, with its reason, while routine care is closed (ADR 0051). Then the clinician's
     own preliminary judgment first. Then the next question, the first comparison, the alternative and the question
     that tells them apart. Then more approaches, "check my formula" and the readings by era. Empty when the evidence
     is too thin.
   * **③ Record today's decision.** The sources saved, the questions added and the options declined with a reason. Then
     the initial plan, the recommended plan (no historical formula ticked in advance; historical amounts never enter the
     plan), the signature and the follow-up.
2. **The patient's words** (`capture.js`). A rule lexicon over Chinese and English reads the words clause by clause
   into findings: no model, nothing sent.
   * **Negation.** A negation counts only where it governs the word it precedes (不红不肿, 没有发烧, no fever). 不久, 不停
     and 无论 are no negations. A list opened by a denial is denied whole (否认胸痛、发热). A factor denied after it is
     denied (下雨天也不加重, cold doesn't make it worse). A denial in one activity's context denies no activity pain
     (上下楼不疼，走路多了疼).
   * **Uncertainty and contradiction.** Uncertain words (好像, 可能, not sure) are flagged. A finding stated both ways is
     a conflict the clinician resolves; one that differs from the record is shown against it and never replaces it.
   * **Spans.** Durations count only when said as a span (疼了半年, 三年了, for six months; never 一天三次, a dose).
     Morning stiffness is long, short or still to be asked, by its minutes.
   * **Look-alikes.** Words that only look like a sign are none: 红花油 is no red joint, 舌红 no hot knee, 口腔溃疡 no
     GI bleed.
   * **Proposals only.** A red flag read as present is offered like any other finding, never recorded unasked. What the
     words do not mention stays unknown.
   * **Kept with the record.** Each confirmed finding keeps its words (`Fact.words`, `fromWords`). The words themselves
     are kept as the encounter's narrative.
3. **The preliminary judgment first** (`record.js setJudgment`, `plan.tcm`). The readings open only after the clinician
   has written their own reading of the pattern (or "undecided"). It can be written only before the plan is frozen, and
   it is the baseline every later change is measured against.
4. **Historical approaches** (`approaches.js`).
   * **Readings.** Each is a passage the corpus holds, with its era, book, edition and place. Its features are the
     findings the passage states, each weighted and with the passage's own words for it; the distinguishing ones are
     marked. The tests hold every quotation, feature word and recorded variant to the passage cited.
   * **The readings.** 千金 独活寄生汤; 济生方 蠲痹汤 and its later copy in 明医指掌 (one source cluster: the same indication
     and medicinals); 明医指掌 薏苡仁汤, 茯苓川芎汤, 三痹汤 and 防风汤; 金匮 乌头汤 and 白虎加桂枝汤; and the first visits of
     立斋外科发挥 (大防风汤) and 古今医案按 (六味地黄丸).
   * **Sources to verify.** The proposal also names 妇人大全良方's 三痹汤 and 医学心悟's 蠲痹汤. The corpus holds both books
     in part, without those passages. They are listed as material to verify: never ranked, never given a composition, and
     医学心悟's same-name formula never lends the Song and Ming versions its indications or warnings.
   * **Routes.** Four retrieval routes: the passages' own features (a rarer matched feature weighs more), the
     formula–finding network (the patterns the observations support, `assess.js` rules), historical first visits
     (`cases.js` similarity on presentation only, never treatment or outcome) and the clinician's own decided records
     (as known at the time). They are fused by reciprocal rank, RRF(c) = Σ 1/(60 + rank), with each source cluster
     counted once per route.
   * **The rerank.** Each reading is reranked on its own features: **S = (M − 1.5X)/(M + X + U + D)**. M is the weight
     present, X the distinguishing features denied, U the weight unknown. D, the other features denied, is our
     addition: such a denial is not deducted, but stays in the denominator so that it never raises a score. With
     D = 0 this is the proposal's formula, and its worked example holds to the third decimal: 0.40, 0.70 when the
     weakness is confirmed, −0.05 when it is denied.
   * **Sparse readings.** A reading is too sparse to rank when its passage states less than a total weight of 5, when
     less than 30 % of it is present or denied where it tells readings apart, or when nothing beyond the complaint
     matches. Other denials never lift a reading into the ranking. It is still listed to read.
   * **Contradictions.** A reading whose distinguishing feature is denied goes to the comparison if anything else of it
     matches, and is never ranked.
   * **Approaches before formulas.** Readings are grouped by approach, a label inferred for retrieval (shown as such
     unless the source records the principle). Each approach is led by its strongest reading: the score, then the weight
     it rests on, then the routes' agreement, the origin before its copies. Distinct approaches come first (MMR).
   * **Preferences.** A practitioner preference reorders only within a tier, and the neutral order is kept.
   * **The contrast.** The alternative interpretation is the strongest other approach that a question can still decide,
     one with a distinguishing feature open. For the proposal's synthetic case this gives its walkthrough: 明医指掌's
     cold-damp first, 千金's weakness as the alternative, and "疼痛缓解时，腿还觉得无力吗？" to tell them apart.
5. **The next question** (`approaches.js nextAsks`).
   * **Value.** Each open feature is simulated present and absent, both weighed equally since there is no reliable
     prior. The change is weighed: the approach that leads (1), their order (0.5), an approach led by another reading
     (0.25), the mean shift of the scores, and a reading ranked or no longer (0.25). The question's burden is taken off.
     A question that changes nothing either way is not asked.
   * **Order.** The urgent questions come first (the gate's own). Then the medicines while not reconciled. Then a
     question whose answer may change urgency: a leg weakness. Then the rest by value, and the patient's goal last.
   * **A weakness told after the screen.** It is asked again, whether new or progressive (a neurological red flag),
     before anything else (`record.js reconfirm`).
   * **Answers.** Present, absent, unsure (noted on the finding) or later.
6. **Check my proposed formula** (`checkFormula`, `versionsOf`, `relationsOf`).
   * **The version first.** Simplified, traditional and romanised names are matched. Several versions or a source to
     verify ask the clinician to pick; a source to verify cannot be checked.
   * **The check.** What fits; what argues against (a distinguishing feature denied, or a finding its pattern is set
     aside by); what is critically missing; the other approaches with their scores; and the medication review's word
     on the product today (`recommend.js trial`). A relevance score never lifts a hold or a prohibition.
   * **Relations.** Each relation is shown: a later copy, a same-name formula or a modification. A modification comes
     with the medicinals each has alone, from the tables (三痹汤 is 独活寄生汤 without 桑寄生, with 续断 and 黄芪). The variants
     the source itself records are quoted (寄生（古今録驗用續斷）; 肘後's version).
7. **Evidence cards answer the five questions.**
   * **Why retrieved.** The routes, and each matched feature: the patient's words against the passage's.
   * **Who and where.** Era, book, place, page, edition and practitioner. A case's later course is shown only on
     request and is never a ranking input.
   * **What differs.** The distinguishing features still to ask, the denials, the versions.
   * **May it enter today's plan.** Its standing today.
   * **What the clinician did.** Their acts on it.
   Each card can read the passage, save the source, add its questions, or decline it; declining requires a reason
   (`record.js noteReading`; the same act is recorded once).
8. **The follow-up** (`followup.js`; a card shared by the desk, the form and every consultation).
   * **Red flags first.** The universal screen and the pathway's own urgent findings are asked again, one click when
     none. A new one sends the clinician to a next visit, assessed as an emergency first.
   * **The patient's words.** They are read for what was bought or taken. A product the tables name is entered as
     itself. One they cannot name keeps the patient's words as its name, flagged to verify (the label and when it was
     started), and no combination with it is called safe.
   * **What was taken.** Each medicine signed with gets its actual use: as planned, changed, stopped, not started or
     unknown.
   * **The goal.** The goal and its measure, last time and now, and the outcome.
   * **The four-line note.** The goal and its change; the actual use and the patient's own changes; tolerability and
     new risks; the next review and who does it. It is confirmed only with the outcome, the red flags asked again, the
     date and a role.
   * **What the note never says.** A follow-up past its review date with none recorded is *missing*, never "no
     benefit" (`followState`). A medicine not taken never reads as no benefit. An improvement is never credited to the
     previous formula: "undetermined" when the medicines were taken as planned, "cannot be attributed" when the patient
     changed or added something or the use is not known.
   * **Recorded once.** A double click records it once: only from the form the button was drawn with.
9. **Five records for evaluation** (`fiveRecords`): the initial judgment, the suggestions shown (the readings among
   them: logged once each time what is shown changes), the final decision, what the patient did and the outcome,
   together with the acts on readings. An encounter without a baseline judgment is flagged, to be analysed apart. The
   Markdown summaries print the initial judgment, the acts on readings with their reasons, and each follow-up's note
   as confirmed.
10. **A repeat visit** (the desk; the follow-up card opens it). Last visit's symptoms and signs are offered to confirm in
    one click once asked, as the proposal allows ("confirm valid recent findings directly"). Red flags, any finding an
    urgent rule reads, the pregnancy and the medicines' reconciliation are never offered: they are asked afresh, as
    ADR 0051 requires (E01).

11. **What an independent review found** (before release; 15 findings, each reproduced), and fixed:
    * **The reader's denials reach only what they govern.**
      * A clause's opening denial reaches the list it opens, up to a verb, a time or a subject (没有外伤突然左膝红肿: the
        swelling is not denied). A denied cause denies no symptom (无明显诱因出现…, no idea why…).
      * A negation governs the next word, with only a degree, an auxiliary or a verb of perceiving between them (没有想过
        自杀). 非常, 不明, 无故, 无诱因, 没多久 and 没准 are no negations. A double negative affirms (并不是没有发烧), and so do
        "can't stop" and "won't stop".
      * "Never like this" affirms (从没这么头痛过, never had a headache like this). A chest pain or headache with a
        qualifier of its own is denied only explicitly (没有胸痛, no chest pain).
      * "Except" affirms the exception, to confirm (no allergies except aspirin).
      * A finding of two parts is denied only when both are ("hot or red", "swollen or tender").
      * A clause that names nowhere takes the place of the clause before (小腿不疼，就是有点肿: the calf's).
      * A temperature is read by its value (36.8 ℃: no fever).
      * Look-alikes read nothing (尿是红的, 红细胞, 热敷也不见好).
      * A question that itself denies (不发烧吗？是) reads nothing.
    * **Bulk confirmation.** "Confirm all" never settles a red flag's or a contraindication's "no": each is confirmed
      on its own.
    * **What the page writes, it can read back.**
      * The note's lines are kept up to 400 characters, as the record allows, and checked before saving.
      * The recheck offers only findings a record holds (never age_65).
      * The card and the form's detailed measures of the same day are one follow-up.
    * **Questions with two findings.** A question that asks two things ("hot or swollen") is answered finding by
      finding.
    * **Checking a product.** "Check my formula" checks a product with no reading to compare (小活络丸) for today.
    * **Medicines not taken.** A medicine named as not taken or stopped is how a signed one was taken, never one the
      patient added.

## What we did not do

* **No search engine, embeddings or knowledge graph.** The page has no server, and nothing of a case leaves it
  (ADR 0046). The four routes run over the curated readings, the formula–finding tables, the historical cases and this
  browser's records. The corpus search tools (`study.*`) are not called from a case: that waits for an approved local
  environment, as the proposal itself requires.
* **The weights illustrate a design.** They are not a calibration; S measures relevance to a text, never a chance of
  benefit, and the page says so. 乌头汤's passage states little beyond the pain itself, so it is listed to read but never
  ranked.
* **Editions as the corpus has them.** 千金's passage is placed as the corpus has it (文渊阁四库全书本, 卷二十七,
  027-6a), not as the proposal's 卷八 of another edition.

## Results

* `tests/clinic/engine.test.mjs` (66 tests) covers:
  * the patient's words in Chinese and English, the negations, the look-alikes, the uncertain, spans and stiffness;
  * contradictions within the words and against the record, and the record's new fields validated;
  * the worked example to the third decimal, and a denial never raising a score;
  * one cluster per route, a contradiction compared not ranked, closed gates;
  * the next question's order (medicines, the weakness and its re-ask, the back, the goal);
  * preferences within a tier, and a prohibition a score cannot lift;
  * versions, copies, same-name formulas and modifications;
  * the follow-up's lines (the GI scenario and the knee), missing versus no benefit, never credited, the recheck;
  * every quotation and feature word in its passage, and every new string in the English dictionary.
* `tests/clinic/browser.test.mjs` (17 tests) adds two end-to-end flows:
  * **The desk**, on the proposal's synthetic knee case: words read and confirmed; no reading before the screen and the
    judgment; the first comparison, the alternative and the question; the weakness asked again; a source saved, an
    option declined with its reason, a formula checked by version; signed; followed up.
  * **The GI follow-up**: a stomach medicine bought this week, kept in the patient's words, and a note that does not
    credit the formula.
* Every new string is in the sixteen languages.
