// @ts-check
// What a rule of knowledge.js reads.  A finding is present, absent, unknown or conflicting; a rule asks only whether a
// finding is present (is) or absent (no), and is written with those alone (and, or — never the negation of a whole
// expression), so it can be read three ways: it holds on the facts as they are ("yes"); it does not, but would were the
// unknown facts known one way or the other ("maybe": a fact is missing, never imputed); or it cannot ("no").  A
// conflicting finding counts as unknown, and is shown as a conflict to resolve.

import { atypicalFeatures, oaCriteria } from "./knowledge.js";

/** @typedef {import("./knowledge.js").State} State */
/** @typedef {import("./knowledge.js").Facts} Facts */
/** @typedef {Record<string, State>} States */
/** @typedef {"yes" | "maybe" | "no"} Tri */

/** A finding not yet answered: unknown, or recorded both ways.  @param {States} st @param {string} id */
export const open = (st, id) => {
  const s = st[id];
  return !s || s === "unknown" || s === "conflicting";
};

/**
 * The facts as a rule reads them: strictly (an unknown finding is neither present nor absent), or loosely (it is either,
 * whichever the rule asks) — what the rule could be once it is known.
 * @param {States} st @param {Set<string>} classes the classes and ingredients ("i:<id>") of the medicines current or proposed
 * @param {"strict" | "loose"} mode
 * @returns {Facts}
 */
export function makeFacts(st, classes, mode = "strict") {
  const loose = mode === "loose";
  /** @type {Facts} */
  const f = {
    is: (id) => st[id] === "present" || (loose && open(st, id)),
    no: (id) => st[id] === "absent" || (loose && open(st, id)),
    takes: (cls) => classes.has(cls),
    oa: () => oaCriteria(f),
    atypical: () => atypicalFeatures(f),
  };
  return f;
}

/** Whether a rule holds, could hold, or cannot.  @param {(f: Facts) => boolean} rule @param {States} st @param {Set<string>} classes @returns {Tri} */
export function tri(rule, st, classes) {
  if (rule(makeFacts(st, classes, "strict"))) return "yes";
  return rule(makeFacts(st, classes, "loose")) ? "maybe" : "no";
}

/**
 * The unknown findings a rule's answer turns on: each one that, known either way, changes it.  What a held item waits
 * for, and what a question would settle.
 * @param {(f: Facts) => boolean} rule @param {States} st @param {Set<string>} classes @param {string[]} ids the findings to try
 */
export function waitsFor(rule, st, classes, ids) {
  const now = tri(rule, st, classes);
  if (now === "no") return [];
  const out = [];
  for (const id of ids) {
    if (!open(st, id)) continue;
    for (const s of /** @type {State[]} */ (["present", "absent"])) {
      if (tri(rule, { ...st, [id]: s }, classes) !== now) { out.push(id); break; }
    }
  }
  return out;
}

/** @type {WeakMap<Function, string[]>} */
const NAMED = new WeakMap();
/**
 * Every finding a rule names, in the order its text names them: a rule is written as f.is("…") and f.no("…") joined by
 * && and ||, so its text says all it can read — evaluating it does not (short-circuiting hides c in a && (b || c)).
 * @param {Function} rule @returns {string[]}
 */
export function named(rule) {
  let ids = NAMED.get(rule);
  if (!ids) {
    ids = [...new Set([...String(rule).matchAll(/\.(?:is|no)\("([^"]+)"\)/g)].map((m) => m[1]))];
    NAMED.set(rule, ids);
  }
  return ids;
}

/**
 * The findings a rule reads, as far as it reads them strictly and loosely: what to ask when no single answer settles it
 * (a rule of either-or parts), and what to name when several findings each make it hold.
 * @param {(f: Facts) => boolean} rule @param {States} st @param {Set<string>} classes
 */
export function reads(rule, st, classes) {
  /** @type {Set<string>} */
  const seen = new Set();
  for (const mode of /** @type {("strict" | "loose")[]} */ (["strict", "loose"])) {
    const f = makeFacts(st, classes, mode);
    rule({ ...f, is: (id) => { seen.add(id); return f.is(id); }, no: (id) => { seen.add(id); return f.no(id); } });
  }
  return [...seen];
}
