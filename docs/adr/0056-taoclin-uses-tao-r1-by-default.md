# ADR 0056 — TaoClin uses Tao-R1, the site's own model, by default

**Status:** accepted · 2026-12-18 · amends [ADR 0047](0047-taoclin-guided-mode-candidates-and-assistant.md),
[ADR 0049](0049-taoclin-consultation-any-specialty-with-an-agent.md),
[ADR 0051](0051-taoclin-clinical-safety-review.md) and
[ADR 0055](0055-taoclin-agent-conversational-generative.md); a pilot, not validated for clinical use.

## Context

The owner asked for Tao-R1 to be used automatically, without any further setup.

Until now TaoClin's AI asked only a model the clinician had approved for their institution's de-identified cases: an
endpoint of their own, approved with one click. It never asked the site's own default service (the relay), whatever was
approved. Without an approved model, the agent (ADR 0055) answered by its rules alone. Every clinician had a step to take
before the agent could converse, explain or rewrite.

ADR 0047 gave the reason: the site's model service is a relay to a public model, which was never to receive a case.
The owner, who runs the site and its relay, has now decided otherwise for Tao-R1. What it receives is only what the
clinician sends, de-identified, and nothing with an identifier.

Tao-R1 is the site's own model. The relay serves it with no key; on chat.impf.ai it serves signed-in people only, and
counts their questions.

## Decision

1. **The clinic's model** (`clinic-model.js`: `clinicalProvider`):
   * **First**, the endpoint the clinician approved, if they did: their own choice.
   * **Else Tao-R1**, through the site's default service (`siteModel`): when the site has it up for this person (on
     chat.impf.ai, once they are signed in), and unless they turned it off. Nothing to set up: no key, no approval.
   * **Else none**, and the clinic answers by its rules.
2. **The relay only as Tao-R1, chosen this way.** It is never approvable. It is never used with another of its models
   (the second model it offers), and an endpoint set by hand at its address is still refused (`prepare`).
3. **What a request to Tao-R1 carries:**
   * the person's pass (`X-Tao-Account`);
   * the clinic message's name (`X-Tao-Turn`): one message is one question, however many rounds it takes.

   It never carries the visitor's pass of the site's activity ledger, because a case is someone's health. Neither of
   these headers goes to any other endpoint (`askClinicalModel`).
4. **One switch.** The assistant's row says Tao-R1 is on and what it is sent. One click turns it off (this person's,
   in this browser), and one click turns it back on. When signed out, the row says to sign in; when the service is down,
   the clinic carries on by its rules and comes back on its own.
5. **Nothing else moves:**
   * identifiers are refused before anything is sent;
   * only HTTPS (or this machine);
   * every request is written to the encounter's audit with its host and model before it is sent;
   * the clinic never submits a conversation record (the relay keeps one only when the page submits it);
   * no prescription and no dose;
   * the gate, the freeze and the signature are as before.

## Consequences

* **Where the text goes.** A case's de-identified text goes to the site's own service and the model behind it, not to
  an endpoint of the clinician's institution. A deployment that needs its institution's model approves it, and it
  comes first; or it turns Tao-R1 off.
* **Questions of the day.** Each clinic message answered by Tao-R1 is one of the person's questions of the day: 3 for a
  free account, plus what invitations add, and unlimited for the console's super VIP. Once they are spent, the relay
  refuses, the toast says so, and the clinic carries on by its rules. The readiness check spends one.
* **Sign-in.** On chat.impf.ai, Tao-R1 needs the clinician signed in, as the chat does.
* **Withdrawing an approval** hands the assistant to Tao-R1, if it is on. A clinic that wants no AI turns both off.
* **What the page says.** The page's notice, the assistant's row, the agent's header and the readiness check (its row
  now 「AI 助手的模型」) name Tao-R1 as well as an approved model; nothing says any more that the default service never
  receives a case.

## Results

* **`tests/clinic/engine.test.mjs`** (77 tests). It holds:
  * Tao-R1 by default when the relay is up, and not when it is down or lacks Tao-R1;
  * Tao-R1 whatever relay model the chat was set to;
  * the relay still unapprovable;
  * an identifier refused before sending;
  * the person's pass and the message's name sent to Tao-R1, and never the visitor's pass or another header;
  * an approved endpoint first, given none of the relay's headers;
  * the switch off and on.
* **`tests/clinic/browser.test.mjs`** (22 tests). Against a stand-in relay, the agent asks Tao-R1 with nothing to set
  up, and the row, the agent's header, the composer and the page's notice all name it. An identifier is refused, the
  request goes to the relay's own address as Tao-R1, and the audit names it. Off, nothing is sent; on again.
* **`tests/test_clinic.py`.** The gate's guards now include the site's own model, and the headers it alone may carry.
* Every new string is in the sixteen languages.
