// @ts-check
// Whose cases are worth reading? (docs/clinic.md)  A patient is matched to the historical cases of knowledge.js and to
// the clinician's own decided encounters on their findings alone — names hidden — by an auditable score:
//     S = clip(similarity over comparable features × √coverage − 0.30 × conflict, 0, 1)
// with the groups weighted 0.30 symptoms and site, 0.20 course and triggers, 0.20 pattern findings, 0.15 associated
// findings and function, 0.10 known prior response, 0.05 background, each group's weight shared by the patient's known
// findings in it (no finding, common or rare, outweighs its group) and renormalised over those the case also records.
// Coverage is the comparable weight over the applicable weight; conflict the comparable weight of decisive findings that
// disagree.  Nothing comparable: abstain.  Three rankings (the score, the shared findings, the course) are fused by
// reciprocal rank (Σ 1/(60 + rank)), then diversified by source, era and approach (MMR).  A case with a decisive
// contradiction at the same site goes to the comparison panel, with the open finding that could account for the
// difference (ask it); a case below S = 0.10 is not called similar.  A preferred
// physician's case may gain at most 0.06 display points, only at S ≥ 0.55 and without a decisive contradiction; the
// neutral order stays one click away.  Physicians are ranked by their sparse-adjusted mean match
//     M_j = (n_j·m_j + κ·m_0)/(n_j + κ), κ = 5,   A_j = 0.65 M_j + 0.20 Q_j + 0.15 P_j
// over up to ten independent cases each, P equal for all while preferences are off.  No historical option ever becomes
// a clinical action (rank.js); a case's options stay in the scholarly view.

import { APPROACHES, BOOKS, CASES, FINDINGS, PEOPLE } from "./knowledge.js";
import { statesOf } from "./record.js";
import { open } from "./facts.js";

/** @typedef {import("./knowledge.js").State} State */
/** @typedef {import("./knowledge.js").HistCase} HistCase */
/** @typedef {import("./record.js").Encounter} Encounter */
/**
 * @typedef {{ S: number, sim: number, coverage: number, conflict: number, shared: string[], divergent: string[], decisive: string[],
 *   missing: string[], comparable: number, siteAgrees: boolean }} Match
 */

export const GROUP_WEIGHTS = { site: 0.3, course: 0.2, pattern: 0.2, assoc: 0.15, response: 0.1, background: 0.05 };
export const CONFLICT_PENALTY = 0.3;
export const PREFER = { bonus: 0.06, min: 0.55 };
export const KAPPA = 5;
export const RRF_K = 60;
export const MMR_LAMBDA = 0.7;
export const PRACTITIONER_WEIGHTS = { M: 0.65, Q: 0.2, P: 0.15 };
/** Below this a case is not called similar (it still counts for its physician, and the count of weaker ones is shown). */
export const MIN_S = 0.1;

const FEATURES = FINDINGS.filter((f) => f.group !== "none");
const clip = (/** @type {number} */ x) => Math.min(1, Math.max(0, x));
const known = (/** @type {string | undefined} */ s) => s === "present" || s === "absent";

/**
 * The match of a patient's findings to a case's (the patient's knee against the case's site, always comparable, never
 * enough alone).  Null: nothing comparable — abstain.
 * @param {Record<string, State>} patient @param {Record<string, string>} kase @param {"knee" | "leg"} [site]
 * @returns {Match | null}
 */
export function similarity(patient, kase, site = "knee") {
  const applicable = FEATURES.filter((f) => known(patient[f.id]));
  /** @type {Record<string, number>} */
  const perGroup = { site: 1 };
  for (const f of applicable) perGroup[f.group] = (perGroup[f.group] || 0) + 1;
  const w = (/** @type {string} */ g) => /** @type {Record<string, number>} */ (GROUP_WEIGHTS)[g] / perGroup[g];
  let sumA = w("site"), sumC = w("site"), agree = site === "knee" ? w("site") : 0, conflictW = 0, comparable = 0;
  const shared = [], divergent = [], decisive = [];
  for (const f of applicable) {
    sumA += w(f.group);
    const c = kase[f.id];
    if (!known(c)) continue;
    comparable++;
    sumC += w(f.group);
    if (c === patient[f.id]) { agree += w(f.group); if (c === "present") shared.push(f.id); }
    else { divergent.push(f.id); if (f.decisive) { conflictW += w(f.group); decisive.push(f.id); } }
  }
  if (!comparable) return null;
  const sim = agree / sumC, coverage = sumC / sumA, conflict = conflictW / sumC;
  const missing = Object.entries(kase).filter(([id, s]) => s === "present" && open(patient, id) && FEATURES.some((f) => f.id === id)).map(([id]) => id);
  return { S: clip(sim * Math.sqrt(coverage) - CONFLICT_PENALTY * conflict), sim, coverage, conflict, shared, divergent, decisive, missing, comparable, siteAgrees: site === "knee" };
}

/** Reciprocal rank fusion of rankings (each a list of ids, best first).  @param {string[][]} lists */
export function fuse(lists) {
  /** @type {Map<string, number>} */
  const score = new Map();
  for (const list of lists) list.forEach((id, i) => score.set(id, (score.get(id) || 0) + 1 / (RRF_K + i + 1)));
  return score;
}

/**
 * Maximal marginal relevance: each next item the most relevant less its likeness to those already chosen.
 * @template T @param {T[]} items @param {(x: T) => number} rel @param {(a: T, b: T) => number} like @param {number} n
 */
export function mmr(items, rel, like, n) {
  const left = [...items], out = /** @type {T[]} */ ([]);
  while (left.length && out.length < n) {
    let best = 0, bestScore = -Infinity;
    left.forEach((x, i) => {
      const s = MMR_LAMBDA * rel(x) - (1 - MMR_LAMBDA) * Math.max(0, ...out.map((y) => like(x, y)));
      if (s > bestScore) { bestScore = s; best = i; }
    });
    out.push(left.splice(best, 1)[0]);
  }
  return out;
}

/** M_j, the sparse-adjusted mean match.  @param {number} n @param {number} m @param {number} m0 */
export const adjustedMean = (n, m, m0) => (n * m + KAPPA * m0) / (n + KAPPA);

/**
 * The cases worth reading for a patient: similar historical cases (fused and diversified), the comparison panel, the
 * physicians ranked, and the clinician's own decided encounters.
 * @param {Record<string, State>} patient @param {Encounter} rec @param {Encounter[]} records
 * @param {{ prefer: string[], preferOn: boolean, now?: number }} prefs  `now`: what is read is what was known then
 */
export function readCases(patient, rec, records, prefs) {
  const matched = CASES.map((c) => ({ c, m: similarity(patient, c.features, c.site) }));
  const abstained = matched.filter((x) => !x.m).map((x) => x.c.id);
  const scored = /** @type {{ c: HistCase, m: Match }[]} */ (matched.filter((x) => x.m));
  const P = (/** @type {string} */ who) => (prefs.preferOn && prefs.prefer.includes(who) ? 1 : 0);

  // three rankings, fused, then diversified
  const idf = termWeights();
  const byS = [...scored].sort((a, b) => b.m.S - a.m.S).map((x) => x.c.id);
  const byTerms = [...scored].sort((a, b) => terms(b, idf) - terms(a, idf)).map((x) => x.c.id);
  const byCourse = [...scored].sort((a, b) => course(patient, b.c) - course(patient, a.c)).map((x) => x.c.id);
  const rrf = fuse([byS, byTerms, byCourse]);
  const top = Math.max(...rrf.values(), 1e-9);
  const cards = scored.map(({ c, m }) => {
    const bonus = m.S >= PREFER.min && !m.decisive.length ? PREFER.bonus * P(c.who) : 0;
    return { ...card(c), match: m, rrf: (rrf.get(c.id) || 0) / top, bonus };
  });
  const like = (/** @type {typeof cards[number]} */ a, /** @type {typeof cards[number]} */ b) =>
    ((a.book === b.book ? 1 : 0) + (PEOPLE[a.who]?.era === PEOPLE[b.who]?.era ? 1 : 0) + (a.approach === b.approach ? 1 : 0)) / 3;
  const clean = cards.filter((x) => !x.match.decisive.length && x.match.S >= MIN_S);
  const similar = mmr(clean, (x) => x.rrf + x.bonus, like, 5);
  const neutral = mmr(clean, (x) => x.rrf, like, 5);

  // the comparison panel: a decisive contradiction at the same site (with the open finding that could account for the
  // difference, a decisive one first), a documented disagreement, or two readings told apart by one finding
  const compare = [];
  const contradicting = cards.filter((x) => x.match.decisive.length && x.match.siteAgrees).sort((a, b) => b.match.sim - a.match.sim).slice(0, 2);
  for (const x of contradicting) {
    const ask = x.match.missing.find((id) => FINDINGS.find((f) => f.id === id)?.decisive) || x.match.missing[0] || "";
    compare.push({ kind: "contradiction", card: x, findings: x.match.decisive, ask });
  }
  for (const x of similar) if (x.disagree) compare.push({ kind: "commentary", card: x, findings: [], ask: "" });
  const first = similar[0];
  if (first) {
    const other = similar.find((y) => y.approach !== first.approach);
    if (other) {
      const tells = Object.keys({ ...first.features, ...other.features })
        .filter((id) => FEATURES.some((f) => f.id === id) && (first.features[id] || "unknown") !== (other.features[id] || "unknown") && open(patient, id));
      compare.push({ kind: "readings", card: first, other, findings: tells.slice(0, 1), ask: tells[0] || "" });
    }
  }

  // physicians: up to ten independent cases each, names out of the match
  /** @type {Map<string, number[]>} */
  const byWho = new Map();
  for (const { c, m } of scored) byWho.set(c.who, [...(byWho.get(c.who) || []), m.S]);
  const pooled = [...byWho.values()].flatMap((s) => s.sort((a, b) => b - a).slice(0, 10));
  const m0 = pooled.length ? pooled.reduce((a, b) => a + b, 0) / pooled.length : 0;
  const practitioners = [...byWho.entries()].map(([who, s]) => {
    const best = s.sort((a, b) => b - a).slice(0, 10);
    const m = best.reduce((a, b) => a + b, 0) / best.length;
    const own = scored.filter((x) => x.c.who === who);
    const Q = own.reduce((a, x) => a + x.c.attribution * completeness(x.c), 0) / own.length;
    const M = adjustedMean(best.length, m, m0);
    return { who, n: best.length, m, M, Q, P: P(who), A: PRACTITIONER_WEIGHTS.M * M + PRACTITIONER_WEIGHTS.Q * Q + PRACTITIONER_WEIGHTS.P * P(who) };
  }).sort((a, b) => b.A - a.A);

  // the clinician's own decided encounters (synthetic with synthetic, de-identified with de-identified) — as they were
  // known at `now` (the review's E02): decided by then, their outcome only if reported by then, and never a later visit
  // of this patient's episode
  const now = prefs.now ?? Infinity;
  const later = (/** @type {Encounter} */ r) => r.patient === rec.patient && r.episode === rec.episode && r.visit >= rec.visit;
  const mine = records.filter((r) => r.id !== rec.id && r.synthetic === rec.synthetic && r.decision && r.decision.at <= now && r.plan.snapshot && !later(r))
    .map((r) => {
      const snap = /** @type {import("./record.js").Snapshot} */ (r.plan.snapshot);
      /** @type {Record<string, string>} */
      const theirs = {};
      for (const [id, s] of Object.entries(statesOf(snap))) if (known(s)) theirs[id] = s;
      const followed = r.followups.filter((f) => f.at <= now).at(-1)?.outcome || "";
      return { id: r.id, patient: r.patient, at: r.plan.frozen, final: r.decision?.final || [], followed, match: similarity(patient, theirs) };
    })
    .filter((x) => x.match).sort((a, b) => (/** @type {Match} */ (b.match)).S - (/** @type {Match} */ (a.match)).S).slice(0, 5);

  return { similar, neutral, compare: compare.slice(0, 4), practitioners, m0, mine, abstained, weak: cards.filter((x) => !x.match.decisive.length && x.match.S < MIN_S).length, total: CASES.length };
}

/** What a card shows of a case.  @param {HistCase} c */
function card(c) {
  return { id: c.id, pid: c.cluster[0], cluster: c.cluster.slice(1), comment: c.comment || "", book: c.book, bookName: BOOKS[c.book],
    volume: c.volume, section: c.section, page: c.page, who: c.who, attribution: c.attribution, features: c.features, quote: c.quote,
    reading: c.reading, readingQuote: c.readingQuote, regimen: c.regimen, options: c.options, outcome: c.outcome, course: c.course, flags: c.flags,
    approach: c.approach, approachName: APPROACHES[c.approach] || "", disagree: c.disagree || null };
}

/** How complete a case's record is: presentation, reading, treatment and outcome.  @param {HistCase} c */
const completeness = (c) => ([Object.keys(c.features).length > 0, Boolean(c.reading), c.options.length > 0, c.outcome !== "unknown"].filter(Boolean).length / 4);

/** Each finding's weight in the shared-findings ranking: rarer weighs more, within bounds (0.5–1.5).  */
function termWeights() {
  /** @type {Record<string, number>} */
  const df = {};
  for (const c of CASES) for (const [id, s] of Object.entries(c.features)) if (s === "present") df[id] = (df[id] || 0) + 1;
  /** @type {Record<string, number>} */
  const w = {};
  for (const f of FEATURES) w[f.id] = Math.min(1.5, Math.max(0.5, Math.log(1 + CASES.length / (1 + (df[f.id] || 0)))));
  return w;
}
/** @param {{ c: HistCase, m: Match }} x @param {Record<string, number>} idf */
const terms = (x, idf) => x.m.shared.reduce((a, id) => a + (idf[id] || 1), 0);
/** How alike the course is: the course and trigger findings both record, the share that agree.  @param {Record<string, State>} patient @param {HistCase} c */
function course(patient, c) {
  const ids = FEATURES.filter((f) => f.group === "course" && known(patient[f.id]) && known(c.features[f.id])).map((f) => f.id);
  return ids.length ? ids.filter((id) => patient[id] === c.features[id]).length / ids.length : 0;
}
