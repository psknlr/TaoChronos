// @ts-check
// What needs attention now (docs/clinic.md): the urgent rules, read first and on their own — met, not yet ruled out (a
// fact they read is unknown: ask), or ruled out —; whether osteoarthritis can be diagnosed clinically, and whether
// atypical features call for another diagnosis; the alternatives worth comparing, each with what supports and argues
// against it and the finding that tells it apart; and, kept apart from all of it, the traditional reading of the
// observations — left unresolved when they are too few or contradict each other.

import { DIFFERENTIALS, FINDINGS, PATTERNS, URGENT, atypicalFeatures, oaCriteria } from "./knowledge.js";
import { open, reads, tri, waitsFor } from "./facts.js";

/** @typedef {import("./facts.js").States} States */
/** @typedef {import("./facts.js").Tri} Tri */

const IDS = FINDINGS.map((f) => f.id);
const TCM_IDS = new Set([...FINDINGS.filter((f) => f.section === "tcm").map((f) => f.id), "migratory", "worse_cold", "worse_damp", "heat_response", "hot_joint"]);

/**
 * The urgent rules: those met, and those not yet ruled out with the facts they wait for.
 * @param {States} st @param {Set<string>} classes
 */
export function urgency(st, classes) {
  const met = [], pending = [];
  for (const u of URGENT) {
    const t = tri(u.when, st, classes);
    if (t === "yes") met.push({ id: u.id, raise: (u.raise || []).filter((id) => st[id] === "present") });
    else if (t === "maybe") {
      // what to ask: each finding whose answer alone settles it; for a rule of either-or parts, where none does, the open
      // findings it reads
      const waits = waitsFor(u.when, st, classes, IDS);
      pending.push({ id: u.id, waits: waits.length ? waits : reads(u.when, st, classes).filter((id) => open(st, id)) });
    }
  }
  return { met, pending };
}

/** NG226 1.1.1 and 1.1.2: the clinical diagnosis, and atypical features.  @param {States} st @param {Set<string>} classes */
export function osteoarthritis(st, classes) {
  return {
    criteria: tri(oaCriteria, st, classes), criteriaWaits: waitsFor(oaCriteria, st, classes, IDS),
    atypical: tri(atypicalFeatures, st, classes), atypicalPresent: ["recent_trauma", "morning_stiff_long", "rapid_worsening", "hot_joint", "fever", "weight_loss", "cancer_history"].filter((id) => st[id] === "present"),
  };
}

/**
 * The alternatives worth comparing: osteoarthritis while its criteria hold or may, the others where a finding supports
 * them — three to five, fewer when fewer are indicated.
 * @param {States} st
 */
export function differentials(st) {
  const out = [];
  for (const d of DIFFERENTIALS) {
    const support = d.support.filter((id) => st[id] === "present");
    const against = d.against.filter((id) => st[id] === "present");
    if (d.id !== "oa" && !support.length) continue;
    if (d.id === "oa" && !support.length && !d.support.some((id) => open(st, id))) continue;
    out.push({ id: d.id, support, against, key: d.key, keyState: st[d.key] || "unknown", test: d.test, src: d.src, score: support.length - against.length });
  }
  out.sort((a, b) => (a.id === "oa" ? -1 : 0) - (b.id === "oa" ? -1 : 0) || b.score - a.score); // the working assessment first
  return out.slice(0, 5);
}

/**
 * The traditional reading, judged on its own: each pattern supported (two findings for it, none against), possible
 * (one for it), or set aside (more against than for).  Unresolved when fewer than three of its observations are known,
 * or nothing is supported, or two patterns of opposite nature (cold and heat) are both supported.
 * @param {States} st
 */
export function patterns(st) {
  const observed = [...TCM_IDS].filter((id) => !open(st, id)).length;
  const list = PATTERNS.map((p) => {
    const support = p.support.filter((id) => st[id] === "present");
    const against = p.against.filter((id) => st[id] === "present");
    const missing = p.support.filter((id) => open(st, id));
    const status = against.length > support.length ? "against" : support.length >= 2 && !against.length ? "supported" : support.length ? "possible" : "none";
    return { id: p.id, zh: p.zh, pid: p.pid, quote: p.quote, support, against, missing, status };
  }).filter((p) => p.status !== "none");
  const supported = list.filter((p) => p.status === "supported");
  const clash = supported.some((p) => p.id === "cold") && supported.some((p) => p.id === "heat");
  const why = observed < 3 ? "few" : clash ? "clash" : !supported.length ? "none" : "";
  return { observed, list, unresolved: Boolean(why), why };
}
