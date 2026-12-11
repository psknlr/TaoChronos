# TaoClin in a clinic — operations guide

For the clinical lead, IT and information governance of an institution that uses TaoClin (临床决策支持) with real,
de-identified consultations.  What the workspace does is in [clinic.md](clinic.md); why, in ADRs
[0046](adr/0046-taoclin-clinical-decision-support.md)–[0050](adr/0050-taoclin-specialty-packs-and-clinic-readiness.md).

**A pilot, not validated for clinical use, and not a medical device.**  It supports a physician's decision and records
it; it never prescribes, never gives a dose, and never stands in for the physician (互联网诊疗监管细则（试行）, Articles
13 and 21).  Its rules follow mostly UK guidance (NICE, the Resuscitation Council UK, the Royal College of Physicians,
NHS England): a deployment checks them against the guidance its own institution approves, and replaces what differs.

## Before the first clinic

1. **The browser.**  A current Chromium, Edge, Firefox or Safari, the site opened over HTTPS.  Cases are kept in the
   browser's own database (IndexedDB), per person signed in (`taoclin-u-<user>`), on that device only: there is no
   server copy.  Allow the site persistent storage when the browser asks (the workspace asks when a case is first made).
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
   secure connection, the tables within their review dates, the approved model answering a synthetic request (no case in
   it) and how fast, the corpus searchable, the storage left, the last backup.  Run it on each device, before the first
   clinic and whenever something changed (a new browser, a new model, a new release).  A warning says what does not work
   and what still does.
5. **Validation with synthetic cases.**  Run the two demos (knee pain; a headache in neurology) and synthetic cases of
   your own in the specialties you use, with your approved model: the red flags asked first, the questions sensible, no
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
* The red-flag screen and NEWS2 first, every time; a rule met stops the routine plan, and the decision needs a handoff
  saying who acts.  No alert is not reassurance: the rules cover the conditions they list.
* Children: the universal red flags and NEWS2 are adults'; paediatrics has its own (its pack), and the page says so.
* Each specialty's own findings are asked as its rules need them, once a finding is reported (the age and sex alone ask
  nothing).  A *soon* item — a referral or a prompt test — needs the handoff to say who does it and when; a
  contraindication (*block*) stops the signing until the prescription changes; a *caution* is said.  The scores show
  their source's reading; they decide nothing.
* **Backups.**  导出全部病例 exports every case of the browser to one file; keep it outside the device, as your
  institution keeps clinical records.  Clearing the browser's data, or losing the device, loses what is not backed up.
  The readiness check warns after 30 days without one.  从备份恢复 restores a file: a case the browser already holds is
  left as it is.

## Governance

* **Versions.**  Each decision of a consultation records the versions of the tables it was made under
  (`decision.tables`); every export carries them.  The tables' review dates: knee pain 2027-06-04, the universal red flags
  2027-06-05, the specialties 2027-06-10.  Past one, the page says so and the readiness check fails: the sources are
  checked again before further use.
* **Sources.**  Every rule names its source and the place in it, and the specialties' rules keep the source's own words.
  NICE's pages refused automated reading when the rules were written; their words were read from copies of NICE's own
  PDFs, and should be checked once more on nice.org.uk before go-live.  A rule whose source could not be read is not in
  the tables.
* **The audit.**  Every encounter keeps its changes, each request to the model (what for, to which host and model), each
  corpus search, each adoption and the signature.  For an incident — the assistant suggested something unsafe, or a rule
  misfired — export the encounter (JSON and the Markdown summary) and give it to your clinical safety lead.
* **Changes.**  A new release, a new model or a new source is validated again (steps 4–5 above) before clinical use.

## Turning it off

Withdraw the model's approval (撤销批准) and the assistant stops at once; the rest goes on by hand.  A site can remove
the workspace's button; the cases stay in the browsers until deleted (signing out with 删除本浏览器中的副本 deletes them).
