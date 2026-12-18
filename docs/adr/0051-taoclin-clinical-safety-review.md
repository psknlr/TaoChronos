# ADR 0051 — TaoClin: what a clinical safety review found, and the safeguards every pathway now shares

**Status:** accepted · 2026-12-14 · amends [ADR 0046](0046-taoclin-clinical-decision-support.md),
[ADR 0048](0048-taoclin-quick-mode-recommended-plan-historical-amounts.md),
[ADR 0049](0049-taoclin-consultation-any-specialty-with-an-agent.md) and
[ADR 0050](0050-taoclin-specialty-packs-and-clinic-readiness.md); a pilot, not validated for clinical use.  Amended by
[ADR 0056](0056-taoclin-uses-tao-r1-by-default.md): the page's notice names Tao-R1 as well as an approved model.

## Context

An independent clinical safety review of TaoClin at main @ 98d7ce71 (13 December 2026: synthetic cases only, the engine
and a simulated DOM, no change to the repository) reported **25 remediation items, 13 of them P0**. The owner asked for
"a perfect version": every finding fixed, with its acceptance criterion held by a test. The review's central finding:
the safeguards existed, but not on every route. The knee pathway skipped the universal triage the consultation ran. A
handoff signed the paused routine items along with it. A score was "complete" after one answer. A medicine typed into
the plan never reached the medication check. A fact the assistant read was silently dropped when the record said
otherwise.

What held: urgent first; nothing recorded that is not the clinician's; no dose; a decision is the physician's.

## Decision

1. **One gate for every pathway** (`gate.js`; the review's A01–A04, D01). One triage reads the universal red flags and
   NEWS2, the specialty pack's rules and, on a rule pathway, the pathway's own urgent rules, all over the same facts.
   Then comes the population check: the adult knee pathway is NICE NG226's, for people aged 16 and over, and an unknown
   age is asked first. **Routine care** (a pathway's items, a medicine, a formula, a drafted plan, the cases) is open
   only when four things hold: no rule is met, no emergency or urgent rule is still unresolved, the red-flag screen is
   complete, and the patient is one the pathway is for. While it is closed:
   * Every entry point says why: the suggestions, the selectable candidates, the recommended plan, the assistant's
     draft, the cases and the signature.
   * The signature takes a **handoff only**. The initial plan's items and the proposed medicines are recorded in
     `decision.paused`, kept and never approved by the handoff (A03).
   * A pending referral, contraindication or caution does not close routine care. It is asked before the signature.
   A formula is drafted only when at least one of its own features is present, and no medicine or formula is ever
   pre-ticked (D01, C03). BMI 26 with unexplained weight loss holds weight reduction (D02).
2. **Scores complete only when complete** (`scores.js`; B01–B03). A score has a total and a band only when every item
   is answered, either explicitly or from the record. Until then the page, the assistant's context and the summary show
   only the subtotal, the range the total can still take (the DVT Wells score's negative item lowers the lower bound)
   and the items unanswered. "None of the rest" is a separate, explicit action. The Glasgow-Blatchford score reads
   recorded melaena and the recorded heart rate and systolic pressure, so melaena never shows a zero.
3. **Medicines tied to the plan** (`consult.js productsIn`, `general.js medicineReferences`, `view/clinic-consult.js`;
   C01–C04, V01, F02).
   * A plan item that names a product of the tables enters it as a proposed medicine, linked to the item. Each text is
     read clause by clause, so "ibuprofen and warfarin" enters both. A medicine or formula the tables do not hold gets
     an entry by name, which the check says it cannot cover. An item that says to avoid or stop a medicine proposes
     none.
   * An own item needs a kind, and one that names a medicine counts as a medicine whatever its kind.
   * Removing a medicine removes the items linked to it. At signing, every medicine an item names must still be on the
     list.
   * Each entry shows how fully the check covered it (**complete**, **partial** with each gap named, or **not
     covered**), apart from any prohibition. Only paracetamol has a daily maximum in the tables, so most products are
     partial, and the page says so.
   * An entry the tables do not hold, proposed or taken beside anything proposed, needs a **recorded check by a role**
     (a pharmacist, say; never a name) or a handoff naming who checks it.
   * An entry records its strength and its actual start and stop dates.
   * The NSAID pregnancy check covers topical products, and pregnancy is asked up to age 55, not 45.
4. **Conflicts are the clinician's** (`record.js conflicts`, `resolveConflict`; V02). A fact the assistant reads that
   the record states otherwise, and stated earlier, is a conflict. Both statements are kept and shown with their times.
   The clinician keeps the record or takes the reading, and the audit records both. Signing waits on it, except a
   handoff while routine care is closed. The assistant never changes the record.
5. **Visits and replay as known then** (`record.js nextVisit`, `cases.js`, `rank.js`; E01–E03).
   * A next visit carries lasting conditions known to be present (`LASTING`, `LASTING_FLAG_IDS`), so CKD stays even
     though a specialty lists it. It also carries the known prior responses.
   * Every negative, symptom, sign and red flag is asked again, along with a consultation's facts in words (free text
     cannot say whether it lasts), the pregnancy, the reconciliation and any medicine's check.
   * A replay reads only cases decided by its time and outcomes reported by then. It never reads a later visit of the
     same episode.
   * A frequency's opportunities are fixed when they are decided. A later follow-up's "done" no longer changes the
     count or the denominator; implementation is measured apart.
   * The plan draft's recovered reference cases are shown beside the outcome of every similar case.
6. **A decision's basis, revisions and current exports** (`record.js basisOf`, `changedSince`; F04, F05).
   * A signature keeps what it was signed on: the findings, medicines, vital signs, score answers and facts in words.
     This is the second snapshot; the initial plan's, taken before any suggestion, is the first.
   * A change since then is shown, with a way to **revise**. A revision keeps each earlier decision whole in
     `rec.revisions`.
   * The summaries print what changed since signing, and say when an emergency since makes the decision's routine
     items no longer current.
   * The summaries export the assistant's draft only while it can still be adopted: nothing signed yet, routine care
     open and the tables current.
7. **Lapsed tables** (`gate.js lapsed`; F01). Once any table passes its review date (the knee and medicine tables,
   the universal screen or the specialty packs), routine advice waits. A decision is signed only with a **manual
   review** recorded: who reviewed it, against which current sources. A handoff always signs. A date lapses at its end,
   China time.
8. **What the assistant may give** (`consult.js parseConsult`, `agent.js regimen`; F02, F03).
   * A plan item that cites a passage the assistant was not given is shown for discussion and never adopted.
   * How often and how long a medicine is taken (每日三次, 连用7天, 每日一剂, bid, for 7 days) counts as a dose. This
     applies in plan items about a medicine, in a plan's text and in explanations, never in a fact: diarrhoea three
     times a day is a symptom.
9. **What the page says, and where a signature lives** (G01, G02).
   * The page's notice states what it does with models: nothing is sent while the assistant is off. Otherwise only
     what the clinician sends goes, to the approved model, named with its address.
   * A signature is refused while the browser keeps cases only in the page (a private window). It is taken back if it
     could not be written.

10. **What an independent review of these changes found** (before release; 13 findings, 11 reproduced), and fixed:
    * **Avoidance.** "Avoid" governs a medicine only when it starts the instruction (避免阿司匹林, stop warfarin). A
      parenthesis is a clause of its own, so 布洛芬缓释胶囊（避免空腹服用）, ibuprofen with food to avoid stomach upset
      and ibuprofen for no longer than 5 days stay proposed and checked. 慎用 (with caution) is no avoidance.
    * **Names.** A name an ingredient shares with a product goes to the product (阿司匹林 to low-dose aspirin, as
      before). A drug the tables know only as an ingredient (naproxen) gets an entry holding that ingredient, so its
      class is checked. An NSAID or aspirin allergy now contraindicates low-dose aspirin too (`aspirin_allergy`;
      tables `taoclin-knee/2026-12-14`).
    * **Blocks.** A block holds whatever the entry's status: a plan item naming a contraindicated medicine is never
      signed. A contraindicated medicine being taken needs a handoff saying who deals with it.
    * **Paused items.** They are shown on the signed decision and in the summary. They are not carried to the next
      visit as proposals. A later decision takes them up again only with a confirmation that they were reassessed
      (`decision.resumed`). In a consultation, the routine items of a handoff are kept with the decision as paused
      (`i:<kind>:<text>`), neither signed nor lost.
    * **Closed gate.** When routine care is closed for any reason (a child on the adult pathway, an unknown age, an
      incomplete screen, an urgent rule not yet ruled out), every routine tier is suppressed with the reason, in the
      form, the export and the assistant's context.
    * **Scores.** A score reads the recorded vital signs and the screen where its items are those: the Wells PE heart
      rate, CRB65's respiratory rate, its systolic pressure below 90 (never "absent" from a systolic alone: the diastolic
      is not recorded) and its confusion (the screen, or ACVPU below Alert). Glasgow-Blatchford haemoglobin with the sex
      unknown is banded where both sexes agree, and otherwise left open with both readings as its range, never 0.
    * **Pregnancy.** A topical NSAID waits on a pregnancy that may be, as an oral one does.
    * **Regimens.** More forms are caught: three times daily, 3x daily, bd, od, nocte, for up to 7 days, for 1–2 weeks,
      日三次, 每日服两次, 早晚各一次, 服一周 and 疗程为两周.
    * **The assistant.** Its medicines and formulas are never ticked by default. The one click for "the rest absent"
      never records absent a red flag the assistant read as present and the clinician has not yet confirmed.
    * **The consultation's medicines.** The list itself takes a medicine's route, strength, dates and (for an entry by
      name) ingredients.
    * **Validation.** A signature's basis is validated to the bounds the record allows.

## Results

* `tests/clinic/engine.test.mjs` (55 tests) covers:
  * every point score, finalised by no single answer;
  * melaena with HR 105 never showing a Glasgow-Blatchford score of 0;
  * a free-text ibuprofen with an NSAID allergy blocked, and deletion leaving no signable reference;
  * the coverage levels and gaps, and a recorded check;
  * conflicts kept, resolved and audited;
  * the next visit's carry-over, in the knee and nephrology cases;
  * replay without later visits or outcomes, and a frequency fixed at 1/1 after a follow-up;
  * lapsed tables with the manual review;
  * a regimen caught and an unverified citation withheld;
  * basis, changes, revisions and current exports;
  * the gate, with handoff-only signing and paused items;
  * the independent review's reproductions: avoidance in a parenthesis, a block through a status change, naproxen and
    aspirin, the vital signs in Wells and CRB65, Hb with the sex unknown, the regimens, a basis of 260 notes, paused
    items carried and resumed, and a child's suppressed tiers.
* `tests/clinic/browser.test.mjs` (15 tests) checks in Chromium:
  * knee pain with persistent chest pain raising suspected ACS, with no routine plan;
  * a 12-year-old with no routine plan, formula or medicine;
  * nothing pre-ticked;
  * the coverage tags and a pharmacist's check;
  * signing refused without a database;
  * the notice with the assistant off and on;
  * a conflict resolved by the clinician;
  * a signed consultation revised, the first decision kept;
  * the assistant's medicines ticked by the clinician alone;
  * "the rest absent" leaving an unconfirmed reading of melaena;
  * a medicine by name given its ingredient and strength in the consultation's list.
* Every new string is in all sixteen languages (`tools/typecheck/languages.mjs`).

## Not done here

* Identity: the signer is a role chosen from a list, not an institutional identity. The audit is the record's own.
  Both are for a hospital's identity and records systems (`docs/clinic-operations.md`).
* Daily maxima for more ingredients, and a product's full composition from its label: the coverage says what is not
  checked.
* Internet consultations' own prescribing rules: the workspace issues no prescription.
* The review's pilot sequence (offline review, silent evaluation, limited display) and its measures are the
  institution's (`docs/clinic-operations.md`).

## Consequences

* A safeguard is now a property of the encounter, not of a route. The same gate, scores, medicine links and signature
  rules hold in the form, the guided and quick modes and the consultation.
* Records written before this keep validating: every new field (`paused`, `resumed`, `manual`, `basis`, `revisions`, a
  medicine's `strength`, `start`, `stop` and `review`, a plan item's `unverified`) is optional.
* **Rollback**: each item is a separate change in `gate.js`, `scores.js`, `general.js`, `record.js` and the views. A
  record's new fields are ignored by an older page.
