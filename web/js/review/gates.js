// @ts-check
// 小道 · 科研综述 — the review's gates, R0–R10 (the proposal's §11), each read from what the review holds, never from what
// a model says of it.  A gate passes, warns (the manuscript may stand, with the problem listed for its human authors) or
// fails (the sentences it names are revised, at most twice, and what is still wrong is marked in the manuscript and
// listed).  The rules no prompt can lift:
//   * a citation names a record a retrieval returned (R2, R7): an id the model made up is no source;
//   * a number a cited sentence states is in what it cites (R6); a sentence states a number without a citation only in
//     the methods, whose numbers are the search log's;
//   * a claim rests on the words of its sources (R5): in the manuscript's language when the sources share it, and by an
//     independent reading (the critic's verdicts) when they do not;
//   * an ancient text is historical evidence: a claim resting on classical sources alone states no clinical efficacy
//     (R9) — Preference(u, c) ⇏ Validity(c), and neither does antiquity;
//   * every disagreement between sources the integration found is discussed (R8).

import { dedupe, EV_ID, normal, numbersIn, quoteFound, termsOf, textOf } from "./evidence.js";
import { citedIn } from "./styles.js";
import { blocks, citesEvidence } from "./outline.js";
import { proseFindings } from "./prose.js";
import { names } from "./figures.js";

/** @typedef {import("./evidence.js").Evidence} Evidence */
/** @typedef {{ gate: string, section: string, index: number, sentence: string, why: string }} Flag */
/** @typedef {{ status: "pass" | "warn" | "fail", checked: number, problems: string[] }} GateResult */

export const GATES = Object.freeze(["R0", "R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8", "R9", "R10"]);
export const SUPPORT = 0.3;  // the share of a cited sentence's terms its sources must hold (R5, a shared language)
const MOST_PROBLEMS = 40;

/** A text's sentences, paragraph by paragraph, its subheadings aside; their citations kept with them (et al., e.g.,
 * decimals and the like are no ends).  @param {string} text */
export function sentences(text) {
  return blocks(text).filter((b) => b.kind === "paragraph").flatMap((b) => sentencesOf(b.text));
}

/** One paragraph's sentences.  @param {string} text */
export function sentencesOf(text) {
  const protectedText = String(text || "")
    .replace(/\b(et al|e\.g|i\.e|cf|vs|Fig|Figs|No|Vol|approx|ca)\./gi, (m) => m.replace(/\./g, "\u0000"))
    .replace(/(\d)\.(\d)/g, "$1\u0000$2");
  const out = [];
  for (const m of protectedText.matchAll(/[^.!?。！？]+(?:[.!?。！？]+(?:\s*\[(?:ev_\d{6}(?:\s*[;,]\s*)?)+\])?|$)/g)) {
    const s = m[0].replace(/\u0000/g, ".").trim();
    if (s) out.push(s);
  }
  return out;
}

const EFFICACY = {
  en: /\b(effective|efficacy|efficacious|cures?|cured|curative|clinically (?:proven|effective|beneficial)|proven to|therapeutic effects?|treats?)\b/i,
  zh: /(疗效|有效|治愈|治疗效果|临床证实|临床有效|显著改善)/,
  "zh-Hant": /(療效|有效|治癒|治療效果|臨床證實|臨床有效|顯著改善)/,
  ja: /(有効|効果がある|治癒|臨床的に証明)/,
  ko: /(효과적|효능|치유|임상적으로 입증)/,
  fr: /\b(efficace|efficacité|guérit|guérison|cliniquement prouvé)\b/i,
  de: /\b(wirksam|Wirksamkeit|heilt|Heilung|klinisch erwiesen)\b/i,
  es: /\b(eficaz|eficacia|cura|curación|clínicamente probado)\b/i,
  ru: /(эффективн|излечива|клинически доказан)/i,
};
/** A sentence's words that claim a clinical effect, in the manuscript's language.  @param {string} s @param {string} lang */
export const claimsEfficacy = (s, lang) => (EFFICACY[/** @type {keyof typeof EFFICACY} */ (lang)] || EFFICACY.en).test(s.replace(/\[[^\]]*\]/g, ""));

const CONTRAST = {
  // a connective opening the sentence, or words that say a contrast wherever they are — not a finding's own "differ"
  en: /^\W*(however|in contrast|by contrast|conversely|unlike|on the other hand|yet|but|whereas|although)\b|\b(in contrast|by contrast|however|conversely|disagree\w*|contradict\w*|inconsistent with)\b/i,
  zh: /^\W*(然而|但|相反|与此不同|不同的是|与之相反)|(与之相反|相互矛盾|结论不一致|结果不一致)/, "zh-Hant": /^\W*(然而|但|相反|與此不同|不同的是|與之相反)|(與之相反|相互矛盾|結論不一致|結果不一致)/,
  ja: /^\W*(しかし|一方|対照的に)|(矛盾|一致しない)/, ko: /^\W*(그러나|반면|대조적으로)|(상반|일치하지 않)/,
  fr: /^\W*(cependant|en revanche|mais|contrairement)\b|\b(en revanche|contredi\w*)\b/i, de: /^\W*(jedoch|dagegen|aber|im Gegensatz)\b|\b(im Gegensatz|widerspr\w*)\b/i,
  es: /^\W*(sin embargo|en cambio|pero|a diferencia)\b|\b(en cambio|contradi\w*)\b/i, ru: /^\W*(однако|напротив|но|в отличие)|(противореч)/i,
};

const STRONG = /\b(showed|shown|demonstrat\w*|significant\w*|increase[sd]?|decrease[sd]?|reduce[sd]?|improve[sd]?|associated with|found that|reported)\b|%|显著|表明|证明|发现|顯著|證明/i;

/**
 * @typedef {object} ReviewView  what the gates read of a review (pipeline.js keeps it)
 * @property {{ topic: string, type: string, language: string, words: number, scope: string }} config
 * @property {any} question
 * @property {any} protocol
 * @property {{ source: string, query: string, status: string, count: number }[]} searches
 * @property {Map<string, Evidence>} evidence
 * @property {Map<string, { decision: string, reason: string }>} screening
 * @property {{ a: string, b: string, about: string }[]} conflicts
 * @property {{ key: string, role: string, heading: string, text: string }[]} sections
 * @property {string} abstract
 * @property {Map<string, { i: number, verdict: string, reason: string }[]>} critic  the independent reading's verdicts, by section
 * @property {{ facts: Record<string, number> }} methods  the search log's numbers, which the methods section states
 * @property {number} budgetWords
 * @property {{ kind: "figure" | "table", n: number }[]} [figures]  the figures and tables the text must name
 */

/** @param {string[]} problems @param {boolean} failed @param {number} checked @returns {GateResult} */
const result = (problems, failed, checked) => ({ status: failed ? "fail" : problems.length ? "warn" : "pass", checked, problems: problems.slice(0, MOST_PROBLEMS) });

/** Count a text's words as a manuscript is measured: words, and a character of Chinese, Japanese or Korean as two
 * thirds of one.  @param {string} text */
export function wordCount(text) {
  const t = String(text || "").replace(/\[(?:ev_\d{6}(?:\s*[;,]\s*)?)+\]/g, " ");
  const wide = (t.match(/[぀-ヿ㐀-鿿豈-﫿가-힯]/g) || []).length;
  const words = (t.replace(/[぀-ヿ㐀-鿿豈-﫿가-힯]/g, " ").match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
  return words + Math.round((wide * 2) / 3);
}

/**
 * Every gate, and the sentences to revise.  @param {ReviewView} v
 * @returns {{ gates: Record<string, GateResult>, flags: Flag[] }}
 */
export function verify(v) {
  /** @type {Record<string, GateResult>} */
  const gates = {};
  /** @type {Flag[]} */
  const flags = [];
  const lang = v.config.language;
  const included = [...v.evidence.values()].filter((r) => v.screening.get(/** @type {string} */ (r.evidence_id))?.decision === "include");
  /** @type {Set<string | null>} */
  const includedIds = new Set(included.map((r) => r.evidence_id));

  // R0 — the question and its scope
  {
    const p = [];
    if (!String(v.question?.objective || "").trim()) p.push("no objective");
    if (!Array.isArray(v.question?.concepts) || v.question.concepts.length < 1) p.push("no key concepts");
    gates.R0 = result(p, p.length > 0, 1);
  }
  // R1 — the searches: each database the protocol named searched, criteria written, each concept searched for
  {
    const p = [];
    const named = Array.isArray(v.protocol?.databases) ? v.protocol.databases : [];
    for (const db of named) if (!v.searches.some((s) => s.source === db && s.status === "ok")) p.push(`${db}: not searched`);
    if (!(v.protocol?.inclusion || []).length) p.push("no inclusion criteria");
    if (!(v.protocol?.exclusion || []).length) p.push("no exclusion criteria");
    const queries = normal(v.searches.map((s) => s.query).join(" | "));
    for (const c of v.question?.concepts || []) {
      const forms = [c.term, ...(c.synonyms || [])].map(normal).filter(Boolean);
      if (forms.length && !forms.some((f) => queries.includes(f))) p.push(`concept not searched: ${c.term}`);
    }
    gates.R1 = result(p, !v.searches.some((s) => s.status === "ok") || !(v.protocol?.inclusion || []).length, named.length);
  }
  // the manuscript's sentences, with what they cite
  const parts = v.sections.map((s) => ({ s, list: sentences(s.text) }));
  const cited = new Set(parts.flatMap(({ list }) => list.flatMap(citedIn)));
  // R2 — every citation a retrieved, included record; their metadata the registries'
  {
    const p = [];
    let failed = false;
    for (const { s, list } of parts) list.forEach((sentence, index) => {
      for (const id of citedIn(sentence)) {
        if (!EV_ID.test(id) || !v.evidence.has(id)) {
          failed = true;
          flags.push({ gate: "R2", section: s.key, index, sentence, why: `cites ${id}, which no search returned` });
        } else if (!includedIds.has(id)) {
          flags.push({ gate: "R2", section: s.key, index, sentence, why: `cites ${id}, which the screening excluded` });
        }
      }
    });
    for (const r of included) {
      if (!r.provenance.length) { failed = true; p.push(`${r.evidence_id}: no retrieval it came from`); }
      if (cited.has(/** @type {string} */ (r.evidence_id)) && !r.metadata_verified) p.push(`${r.evidence_id}: metadata not confirmed by its registry`);
    }
    gates.R2 = result([...p, ...flags.filter((f) => f.gate === "R2").map((f) => f.why)], failed, cited.size);
  }
  // R3 — eligibility and duplicates
  {
    const p = [];
    let failed = false;
    const twice = dedupe(included.map((r) => ({ ...r }))).duplicates;
    for (const d of twice) { failed = true; p.push(`included twice: ${d.kept} and ${d.dropped}`); }
    for (const [id, s] of v.screening) if (s.decision === "exclude" && !String(s.reason || "").trim()) p.push(`${id}: excluded without a reason`);
    for (const r of included) if (r.retraction_status === "retracted" || r.source_type === "retraction_notice") { failed = true; p.push(`${r.evidence_id}: retracted, and included`); }
    gates.R3 = result(p, failed, v.screening.size);
  }
  // R4 — what was extracted stands on its source's words
  {
    const p = [];
    let n = 0;
    for (const r of included) {
      const source = [r.abstract, ...(r.full_text_access ? [/** @type {any} */ (r).full_text || ""] : [])].join("\n");
      for (const f of r.key_findings) { n++; if (!quoteFound(f.quote, source)) p.push(`${r.evidence_id}: a finding's quote is not in its source`); }
      if (r.sample_size !== null && !numbersIn(source).includes(String(r.sample_size))) p.push(`${r.evidence_id}: sample size ${r.sample_size} is not in its source`);
    }
    gates.R4 = result(p, p.length > 0, n);
  }
  // R5 and R6 — each sentence against what it cites
  {
    /** @type {string[]} */
    const p5 = [];
    /** @type {string[]} */
    const p6 = [];
    let n5 = 0;
    for (const { s, list } of parts) {
      const verdicts = v.critic.get(s.key) || [];
      const evidenceBased = citesEvidence(s.role);
      list.forEach((sentence, index) => {
        const ids = citedIn(sentence).filter((id) => v.evidence.has(id));
        const bare = sentence.replace(/\[[^\]]*\]/g, " ");
        const nums = numbersIn(bare);
        if (s.role === "methods") {
          const facts = new Set(Object.values(v.methods.facts).map(String));
          for (const x of nums) if (!facts.has(x) && !/^(19|20)\d\d$/.test(x)) {
            p6.push(`methods states ${x}, which the search log does not`);
            flags.push({ gate: "R6", section: s.key, index, sentence, why: `${x} is not in the search log` });
          }
          return;
        }
        if (!ids.length) {
          if (evidenceBased && (nums.length || STRONG.test(bare))) {
            p5.push(`uncited claim in ${s.heading}`);
            flags.push({ gate: "R5", section: s.key, index, sentence, why: "states a finding without a citation" });
          }
          return;
        }
        n5++;
        const records = ids.map((id) => /** @type {Evidence} */ (v.evidence.get(id)));
        const their = records.map(textOf).join("\n");
        const verdict = verdicts.find((x) => x.i === index);
        const sameLanguage = lang === "en" && records.every((r) => !r.language || /^(en|eng)$/i.test(r.language) || r.source_type === "classical_text");
        if (verdict?.verdict === "unsupported") {
          p5.push(`${s.heading}: ${verdict.reason || "not supported by what it cites"}`);
          flags.push({ gate: "R5", section: s.key, index, sentence, why: verdict.reason || "not supported by what it cites" });
        } else if (!verdict && sameLanguage) {
          const mine = termsOf(bare);
          const theirs = termsOf(their);
          const held = [...mine].filter((t) => theirs.has(t)).length;
          if (mine.size >= 3 && held / mine.size < SUPPORT) {
            p5.push(`${s.heading}: few of a sentence's words are in what it cites`);
            flags.push({ gate: "R5", section: s.key, index, sentence, why: "its words are not in what it cites" });
          }
        }
        const theirNumbers = new Set([...numbersIn(their), ...records.map((r) => String(r.publication_year ?? ""))]);
        for (const x of nums) if (!theirNumbers.has(x)) {
          p6.push(`${s.heading}: ${x} is not in what it cites`);
          flags.push({ gate: "R6", section: s.key, index, sentence, why: `${x} is not in what it cites` });
        }
      });
    }
    gates.R5 = result(p5, p5.length > 0, n5);
    gates.R6 = result(p6, p6.length > 0, n5);
  }
  // R7 — the references: every one cited, every citation a reference with what it needs
  {
    const p = [];
    for (const id of cited) {
      const r = v.evidence.get(id);
      if (!r) continue; // R2's
      if (!r.title) p.push(`${id}: no title`);
      if (r.source_type !== "classical_text" && !r.publication_year) p.push(`${id}: no year`);
      if (r.source_type !== "classical_text" && !r.journal && !r.identifiers.doi) p.push(`${id}: neither journal nor DOI`);
    }
    gates.R7 = result(p, [...cited].some((id) => !v.evidence.has(id)), cited.size);
  }
  // R8 — the disagreements, each discussed: one sentence citing both sides, or two neighbours, one each, the second
  // saying that it differs (however, in contrast, 然而 …) — two findings set side by side are no discussion
  {
    const p = [];
    const contrast = CONTRAST[/** @type {keyof typeof CONTRAST} */ (lang)] || CONTRAST.en;
    for (const c of v.conflicts) {
      const discussed = parts.some(({ list }) => list.some((sentence, i) => {
        const here = new Set(citedIn(sentence));
        if (here.has(c.a) && here.has(c.b)) return true;
        const next = list[i + 1] || "";
        const there = new Set(citedIn(next));
        return ((here.has(c.a) && there.has(c.b)) || (here.has(c.b) && there.has(c.a))) && contrast.test(next);
      }));
      if (!discussed) p.push(`not discussed: ${c.a} and ${c.b} disagree on ${c.about}`);
    }
    gates.R8 = result(p, p.length > 0, v.conflicts.length);
  }
  // R9 — the manuscript whole: its sections, its length, its abstract, and antiquity no proof of efficacy
  {
    const p = [];
    let failed = false;
    for (const s of v.sections) if (!String(s.text || "").trim()) { failed = true; p.push(`empty: ${s.heading}`); }
    const words = v.sections.reduce((a, s) => a + wordCount(s.text), 0) + wordCount(v.abstract);
    if (words > v.budgetWords) { failed = true; p.push(`${words} words, past the bound of ${v.budgetWords}`); }
    if (words < v.config.words * 0.7) p.push(`${words} words, short of the ${v.config.words} asked for`);
    const aw = wordCount(v.abstract);
    if (aw < 80 || aw > 400) p.push(`an abstract of ${aw} words`);
    for (const { s, list } of parts) list.forEach((sentence, index) => {
      const ids = citedIn(sentence).filter((id) => v.evidence.has(id));
      const classicalOnly = ids.length > 0 && ids.every((id) => v.evidence.get(id)?.source_type === "classical_text");
      if (classicalOnly && claimsEfficacy(sentence, lang)) {
        failed = true;
        p.push(`${s.heading}: a classical text cited as proof of clinical efficacy`);
        flags.push({ gate: "R9", section: s.key, index, sentence, why: "an ancient text's association presented as clinical efficacy" });
      }
    });
    // the prose as an editor reads it (prose.js), and the figures and tables the text must name: warnings for its authors
    const prose = proseFindings(v.sections.map((s) => ({ key: s.key, heading: s.heading, role: s.role, list: sentences(s.text),
      paragraphs: blocks(s.text).filter((b) => b.kind === "paragraph").map((b) => sentencesOf(b.text)) })), lang);
    const heading = (/** @type {string} */ key) => v.sections.find((s) => s.key === key)?.heading || key;
    for (const f of prose.slice(0, 12)) p.push(`${heading(f.section)}: ${f.why}`);
    if (prose.length > 12) p.push(`… and ${prose.length - 12} more of the prose's problems`);
    const all = v.sections.map((s) => s.text).join("\n");
    for (const f of v.figures || []) if (!names(all, f.kind, f.n, lang)) p.push(`${f.kind === "figure" ? "figure" : "table"} ${f.n} is named nowhere in the text`);
    gates.R9 = result(p, failed, v.sections.length);
  }
  // R10 — ready for its human authors: what the gates left is listed with it
  {
    const open = GATES.slice(0, 10).filter((g) => gates[g].status === "fail");
    gates.R10 = result(open.map((g) => `${g} has problems to resolve`), false, 10);
  }
  return { gates, flags };
}

/** Each section's flagged sentences, by index.  @param {Flag[]} flags */
export function flagsBySection(flags) {
  /** @type {Map<string, Map<number, string[]>>} */
  const out = new Map();
  for (const f of flags) {
    if (!out.has(f.section)) out.set(f.section, new Map());
    const s = /** @type {Map<number, string[]>} */ (out.get(f.section));
    s.set(f.index, [...(s.get(f.index) || []), `${f.gate}: ${f.why}`]);
  }
  return out;
}
