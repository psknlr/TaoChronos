# TaoClin in a clinic — operations guide

For the clinical lead, IT and information governance of an institution that uses TaoClin (临床决策支持) with real,
de-identified consultations.  What the workspace does is in [clinic.md](clinic.md); why, in ADRs
[0046](adr/0046-taoclin-clinical-decision-support.md)–[0051](adr/0051-taoclin-clinical-safety-review.md) (0051: what a
clinical safety review found, and what changed).

**A pilot, not validated for clinical use, and not a medical device.**  It supports a physician's decision and records
it; it never prescribes, never gives a dose, and never stands in for the physician (互联网诊疗监管细则（试行）, Articles
13 and 21).  Its rules follow mostly UK guidance (NICE, the Resuscitation Council UK, the Royal College of Physicians,
NHS England): a deployment checks them against the guidance its own institution approves, and replaces what differs.

## Before the first clinic

1. **The browser.**  A current Chromium, Edge, Firefox or Safari, the site opened over HTTPS.  Cases are kept in the
   browser's own database (IndexedDB), per person signed in (`taoclin-u-<user>`), on that device only: there is no
   server copy.  Allow the site persistent storage when the browser asks (the workspace asks when a case is first made).
   A browser that cannot keep the database (some private windows) holds cases in the page only: the workspace refuses
   to sign a decision there, and takes back a signature it could not write.
2. **The model (optional).**  The AI assistant runs only on an endpoint your institution approved for de-identified
   clinical data — hosted on your network, or a vendor's under a data-processing agreement — over HTTPS or on the same
   machine.  Add it in 设置 (a custom provider: address, model, key), then approve it in TaoClin: the approval is one click
   on a button that says your institution approved it, and is bound to that address and model for that person in that
   browser.  The site's own default service is never offered and never sent a case.  Without a model, everything but the
   assistant works by hand.
3. **The classical corpus.**  The assistant's searches run in the browser's own runtime (Pyodide, the 要籍语料: about
   36 MB on first use, cached afterwards), or in `taochronos serve` on the same machine.  A runtime on another machine is
   refused: it would receive what the search was for.
4. **上线前检查 (readiness check)**, on the workspace's start page: this browser's database and whether it keeps it, a
   secure connection, the tables within their review dates, the clinic's model (Tao-R1, or the approved one) answering a
   synthetic request (no case in it; of Tao-R1, one of the day's questions) and how fast, the corpus searchable, the storage left, the last backup.  Run it on each device, before the first
   clinic and whenever something changed (a new browser, a new model, a new release).  A warning says what does not work
   and what still does.
5. **Validation with synthetic cases.**  Run the two demos (knee pain; a headache in neurology) and synthetic cases of
   your own in the specialties you use, with the clinic's model (Tao-R1, or your approved one): the red flags asked first, the questions sensible, no
   dose, citations only to passages found, the medicines adopted checked.  Keep the exported cases as the record of the
   validation.  A site that builds its own copy runs `tests/clinic/site.test.mjs` against the build (the assistant's
   corpus search, end to end).
6. **Local guidance.**  The specialties' rules follow UK guidance (NICE, the Royal Colleges, SIGN, GIRFT, UKHSA) and,
   for Chinese medicines, Hong Kong's (the Department of Health, Cap. 549): the table in [clinic.md](clinic.md) lists
   each specialty's sources.  Before go-live, the clinical lead of each specialty you use reads its rules (each shows its
   source's words) against the guidance your institution follows, and records where yours differs — a threshold, a time
   frame, a route of referral.  ADR 0050 lists the gaps already known.
7. **Training**: the impression written and frozen before the assistant assesses; facts recorded only when confirmed;
   the red flags and what a handoff is for; what the assistant cannot do (decide, prescribe, dose).

## In clinic

* De-identified cases only: a pseudonym, never a name, telephone, identity or record number in free text (the workspace
  refuses most identifiers, but cannot recognise a name).
* The red-flag screen and NEWS2 first, every time, on every pathway (the knee pathway included).  A rule met, an urgent
  rule not yet ruled out, an incomplete screen or a patient the pathway is not for (a child on the adult knee pathway)
  pauses routine care.  The decision is then a handoff saying who acts, and the plan's items and proposed medicines
  stay in the record, paused, never approved by it.  No alert is not reassurance: the rules cover the conditions they
  list.
* **Conflicts.**  When the assistant reads a fact that contradicts what is recorded, the page shows both statements with
  their times.  The clinician resolves it before signing; the assistant never changes the record.
* **Medicines.**  Every medicine a plan names is on the medication list and checked; removing it removes its items.  Each
  entry says what the check covered (complete, partial, not covered).  An entry the tables do not hold needs a
  check recorded by a role (a pharmacist, for example; never a name), or a handoff naming who checks it.
* **Scores** show a total and a category only when every item is answered; until then, the subtotal and the range.
* **After signing.**  A fact recorded after the signature is shown as a change; revise the decision (修订决策), and the
  earlier decision is kept whole in the record.  A next visit asks again every negative, symptom, sign and red flag,
  the pregnancy and the medicines' reconciliation; it carries lasting conditions known to be present.
* Children: the universal red flags and NEWS2 are adults'; paediatrics has its own (its pack), and the page says so.
* Each specialty's own findings are asked as its rules need them, once a finding is reported (the age and sex alone ask
  nothing).  A *soon* item — a referral or a prompt test — needs the handoff to say who does it and when; a
  contraindication (*block*) stops the signing until the prescription changes; a *caution* is said.  The scores show
  their source's reading; they decide nothing.
* **Tao-R1 by default (ADR 0056).**
  * **What happens.** Signed in on chat.impf.ai, the clinic's AI uses Tao-R1, the site's own model, with nothing to set
    up. De-identified text you send goes to the site's default service and the model behind it; identifiers are refused
    first.
  * **What it costs.** Each message is one of your questions of the day.
  * **Your institution's own model.** If your institution requires it, approve that model (it comes first), or turn
    Tao-R1 off in the assistant's row; the agent then answers by its rules.
* **The agent (every encounter's default view; ADR 0055).**
  * **What to write.** The patient's words, what you found, a question, or a short request (写转诊信, 写病历,
    给患者的宣教, 下一步; or the chips). Enter sends. No names, phone numbers or ID numbers: a message carrying one is
    refused.
  * **What it reads.** The facts each message states are offered with the words they came from. Confirm each one: a red
    flag's "no" is always confirmed on its own.
  * **What it asks.** It asks the urgent questions first, then for your own judgment and plan. Freeze them before it
    shows any comparison or plan.
  * **Its documents.** Drafts from the record: the visit note, the patient's handout, a referral or handoff letter, the
    follow-up note. Read and edit before keeping; doses are never in them, and the handout names a medicine only once
    your signed decision approved it.
    * **With a model** (Tao-R1, or an approved one), the handout's plain words may be rewritten and a note may gain a summary. Everything
      else stays as drafted, the urgent instruction and the safety net included.
    * A rewrite is refused if it adds a dose, an identifier, a reassurance, or an item or finding the record does not
      hold. Rewrite before you edit: an edited draft is not rewritten.
  * **In an emergency** before you have frozen anything, the agent asks you to freeze the facts first (冻结并交接),
    then to record the handoff and sign.
  * **The model's answers.** They appear clause by clause, each only once checked. An answer that gives a dose, carries
    an identifier, or names a treatment before you have frozen your plan is not shown, and the thread says why. Every
    request is in the encounter's audit.
* **The desk (knee pathway).**  Type or paste the patient's words and read them: confirm each finding against the words
  it came from (a contradiction needs your choice).  Write your preliminary judgment before the readings open.  The
  readings are reading material: a score is relevance to a classical text, not a chance of benefit, and nothing of a
  formula enters the plan unless you select it.  Decline an option with a reason; it is kept for the record.
* **Follow-up.**  Ask the red flags again (one click when none), each signed medicine's actual use, and what the patient
  bought or took on their own: keep a product you cannot name in their words, and look at the package before judging a
  combination.  The four-line note needs the outcome, the next review date and who does it (a role).  A follow-up past
  its date is *missing*, not "no benefit"; an improvement is never credited to the previous formula.
* **Backups.**  导出全部病例 exports every case of the browser to one file; keep it outside the device, as your
  institution keeps clinical records.  Clearing the browser's data, or losing the device, loses what is not backed up.
  The readiness check warns after 30 days without one.  从备份恢复 restores a file: a case the browser already holds is
  left as it is.

## Governance

* **Versions.**  Each decision of a consultation records the versions of the tables it was made under
  (`decision.tables`); every export carries them.  The tables' review dates: knee pain 2027-06-04, the universal red flags
  2027-06-05, the specialties 2027-06-10.  Past one, the page says so and the readiness check fails, and routine advice
  waits.  A decision is then signed only with a manual review recorded (who reviewed it, against which current
  sources); a handoff can always be signed.  The knowledge stewards check the sources again before further use.
* **What is sent.**  The page's notice says it as it is: with no model approved, nothing goes to any model; with one,
  only what the clinician sends, to that model at its address (named in the notice).  The institution assesses the legal
  basis, the minimum necessary data and the re-identification risk of free text; the page refuses most identifiers but
  cannot recognise a name.
* **Identity.**  The signer is a role chosen from a list, not an institutional identity, and the audit is the record's
  own.  A hospital that needs verified identity and an auditable record system keeps the signed summary in its own
  records.
* **A pilot in stages** (the review's suggestion): offline review of synthetic and past cases; silent evaluation (the
  suggestions recorded, not shown: the silent mode); then a limited display.  Measure beneficial and harmful
  decisions per 100 visits, missed emergencies and missed medication risks, and set stopping rules in advance.
* **Sources.**  Every rule names its source and the place in it, and the specialties' rules keep the source's own words.
  NICE's pages refused automated reading when the rules were written; their words were read from copies of NICE's own
  PDFs, and should be checked once more on nice.org.uk before go-live.  A rule whose source could not be read is not in
  the tables.
* **The audit.**  Every encounter keeps its changes, each request to the model (what for, to which host and model), each
  corpus search, each adoption and the signature.  For an incident — the assistant suggested something unsafe, or a rule
  misfired — export the encounter (JSON and the Markdown summary) and give it to your clinical safety lead.
* **Changes.**  A new release, a new model or a new source is validated again (steps 4–5 above) before clinical use.

## Turning it off

Turn Tao-R1 off (关闭, in the assistant's row) and withdraw any model's approval (撤销批准), and the assistant stops at
once; the rest goes on by hand.  Withdrawing an approval alone hands the assistant to Tao-R1, if it is on.  A site can remove
the workspace's button; the cases stay in the browsers until deleted (signing out with 删除本浏览器中的副本 deletes them).
