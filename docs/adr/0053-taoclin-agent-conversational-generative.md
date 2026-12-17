# ADR 0053 — TaoClin Agent: the decision support led as one conversation, generative under the same safeguards

**Status:** accepted · 2026-12-17 · amends [ADR 0046](0046-taoclin-clinical-decision-support.md),
[ADR 0047](0047-taoclin-guided-mode-candidates-and-assistant.md),
[ADR 0049](0049-taoclin-consultation-any-specialty-with-an-agent.md),
[ADR 0051](0051-taoclin-clinical-safety-review.md) and
[ADR 0052](0052-taoclin-2-outpatient-desk-historical-approaches-follow-up.md); a pilot, not validated for clinical use.

## Context

The owner asked to "transition the CDSS to a smart and efficient conversational, generative agent".

Until now TaoClin was a set of views over one record:
* the form;
* the step-by-step conversation;
* the quick mode;
* the outpatient desk (ADR 0052);
* for a consultation, a long page of parts with an AI assistant that works only once a model is approved (ADR 0049).

The clinician had to know which part to fill next. Nothing was written for them: no visit note, no patient handout, no
referral letter. Without a model the consultation's "conversation" said nothing at all.

The safeguards must not move:
* one gate for every pathway, urgent first (ADR 0051);
* the clinician's own judgment before any suggestion;
* nothing recorded that the clinician did not confirm;
* no prescription and no modern dose;
* nothing of a case leaving the page except through `clinic-model.js` to an approved endpoint, never the relay.

## Decision

1. **One conversation is the default view of every encounter** (`view/clinic-agent.js`).
   * The knee pathway opens in it (the desk, the steps and the quick mode stay one click away). So does a consultation
     (the whole consultation stays one click away).
   * The screen has five parts:
     * the safety banners, pinned above;
     * the thread;
     * **the agent's turn**;
     * the composer (Enter sends, Shift+Enter starts a line);
     * a rail: the case at a glance, how far the encounter is, and its documents.
2. **The agent's turn is computed, not remembered** (`clinic/copilot.js` `kneeStep`, `consultStep`).
   * Each time the page is drawn, the turn is worked out from the record and the support. So it never says what the
     record no longer holds.
   * Its order:
     1. the emergency (the handoff to sign, the referral to write);
     2. what an urgent rule not yet ruled out waits on;
     3. the age and sex;
     4. the red-flag screen;
     5. for a consultation, the specialty's own red flags and the vital signs;
     6. the facts;
     7. the clinician's own judgment and plan, frozen;
     8. only then, the comparison of classical approaches (once the pattern judgment is recorded, as the desk does), the
        recommended plan and the decision;
     9. the follow-up.
   * Each turn says where the encounter is, asks at most three questions, and places the part of the record to complete
     now inside the turn. That part is the same widget the steps and the desk use, with the same checks and the same
     audit.
   * After the freeze it asks first what holds the plan (the clinical diagnosis waiting on a fact), then what tells the
     approaches apart.
3. **Every message is read in the page** (`capture.js`, ADR 0052).
   * Each fact the words state is offered with the words it rests on.
   * The sure facts can be confirmed together, but never a red flag's or a contraindication's absence.
   * While a red flag read as present is unsettled, the screen's "the rest are absent" leaves it alone.
   * A short message may be a request (`intentOf`): a document, the next step, an explanation. Chips offer the same in
     every language. A longer message is the case, whatever it mentions.
4. **With an approved model, one request per message, streamed as it is checked.**
   * **What the model is given.** The support's own state: the gate, the questions it asks, the clinician's judgment
     once recorded. After the freeze, also the comparison and the recommended plan with their sources. Never the
     patient's identity. So most answers need one request.
   * **How the answer is shown.** Clause by clause, and only whole clauses. Each clause must pass the checks first. The
     first that fails stops the stream; the answer is then judged whole when it arrives.
   * **What is kept** (`parseKnee`):
     * a fact, only with words found in what the physician wrote — the model's paraphrase or guess is no fact;
     * a question, only one the support asks;
     * a citation, only one of the sources it was given.
   * **What is withheld.** The words are withheld whole for a dose or regimen, an identifier, or — before the plan is
     frozen — a treatment, formula, pattern or diagnosis the clinician was not shown. After the freeze, an item the
     support did not show is named back.
   * **Consultations.** They keep their own protocol (ADR 0049) in the same thread.
5. **The visit's documents are generated** (`clinic/documents.js`).
   * Four kinds:
     * the visit note;
     * the patient's handout, in plain words, with a safety net of when to seek help at once;
     * the referral or handoff letter;
     * the four-line follow-up note.
   * They are drafted from the record alone. Every line is one of:
     * a fact recorded;
     * the clinician's own words;
     * a decision signed;
     * a rule's own words.
   * A model may rewrite the narrative parts only. The fixed parts are appended as drafted: the medicines, the safety
     net, the next review, the decision.
   * A rewrite is refused whole if it gives a dose or regimen, carries an identifier, or names a medicine, treatment,
     pattern or diagnosis the draft does not.
   * The clinician edits the text and keeps it. It is checked for identifiers, kept with who drafted it (the rules or the
     model), written to the audit, and exported in the summaries.
6. **The record** (`record.js`).
   * The knee pathway's conversation (`chat`) has the shape of a consultation's turns. The documents kept are
     `documents`. Both are bounded and validated.
   * A turn says why the agent's words were withheld (`withheld`).
   * Neither is carried to the next visit.
7. **Nothing else moves.**
   * The gate, the freeze, the signature, the medication review and the follow-up are the same functions as before.
   * `clinic-model.js` is still the one way out; it now also passes the answer to the page as it arrives.

## Consequences

* **Efficient by construction.**
  * Without a model the agent answers at once: every rule runs in the page.
  * With one, each message is one request, because the support's state comes with it.
  * The thread keeps what was said; the agent's turn is always the current one.
* **The early-treatment check is a list of names.** A paraphrase is not caught. The primary guard is that the model is
  not given the comparison or the plan before the freeze, and is told not to suggest any; the check is the net under
  it.
* **What a message asks for is read in Chinese and English.** Other languages use the chips.
* **Documents are written in the page's language at the time**, and kept as written.
* **The guided steps, the desk, the quick mode and the form stay.** Some clinicians prefer them, and the tests of each
  stand.

## Results

* `tests/clinic/engine.test.mjs` (74 tests) adds seven tests:
  * the knee turn's order from the first visit to the decision and an emergency after the freeze;
  * a consultation's turn;
  * what a message asks for;
  * the model's protocol: no suggestion before the judgment, facts only on the physician's words, doses, identifiers
    and early names withheld, items named back;
  * the stream, clause by clause;
  * the four documents, and a rewrite refused for a medicine, a formula, a dose, an identifier or nothing;
  * the record's conversation and documents: bounded, validated, scanned for identifiers, exported, not carried.
* `tests/clinic/browser.test.mjs` (20 tests) adds three flows:
  * **The knee pathway with no model:** the words read and confirmed (the fever's "no" on its own); the urgent questions
    one at a time; nothing compared before the judgment; the plan after the freeze; what holds it asked; signed;
    followed up; a referral kept; a handout with an identifier refused. Nothing is sent.
  * **The knee pathway with a streaming model:** whole clauses as they arrive, never its JSON; a fact on the
    physician's words recorded with them, another never shown; a dose and an early formula withheld with the reason; a
    handout rewritten with its safety net intact; a rewrite naming a medicine refused and audited.
  * **A consultation:** the screen three at a time; a fever it read never set absent by the one click; the impression
    frozen; the assistant's assessment in the thread; a note with the clinician's history.
* Every new string is in the sixteen languages.
