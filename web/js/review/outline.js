// @ts-check
// 小道 · 科研综述 — the shape of each kind of review: its sections' roles, in order, and what share of the length each
// takes.  The model titles them in the manuscript's language and fills the thematic ones with the review's themes;
// the roles, their order and the methods section's facts are the page's.
//
// A review of Chinese medicine takes one of three shapes (the router: archetypeOf): historical (A — what the classics
// say, era by era: the names of the condition and what they correspond to, its causes and mechanisms as they were
// understood, its treatment and how it was handed down, and where it stands today), clinical (B — the modern evidence)
// or translational (C — from the classics to the modern evidence).  Whatever the shape, a section is written only
// where there is evidence for it (gate): a section with no record is left out and the review's scope says so in the
// methods; one with a single record joins its neighbour, its thinness said there — never a section that apologises
// for having nothing to say.

/**
 * @typedef {{ key: string, role: string, heading: string, purpose: string, share: number, evidence: string[], words?: number }} Section
 */

/** role → [heading in English, what it is for, its share of the length] */
const ROLE = {
  introduction: ["Introduction", "the research context, its significance and the review's aim", 0.1],
  methods: ["Literature Search Methods", "the databases, searches, dates and eligibility, as they were done", 0.07],
  historical: ["Historical and Theoretical Foundations", "what the classical sources say, as historical and textual evidence", 0.14],
  modern: ["Current Research Advances", "the modern scientific evidence", 0.18],
  mechanisms: ["Mechanisms and Translational Applications", "biomedical mechanisms and applications, each at the level its evidence reaches", 0.13],
  theme: ["", "one theme of the evidence", 0],
  positions: ["", "one position in the debate, its evidence and its critique", 0],
  appraisal: ["Critical Appraisal of the Evidence", "the evidence's quality, its biases and its gaps", 0.13],
  synthesis: ["Synthesis", "what the evidence together supports, and what it does not", 0.1],
  emerging: ["Emerging Technologies and Approaches", "what is newest, and how far it has been tested", 0.12],
  open_problems: ["Open Problems", "what remains unsolved", 0.1],
  challenges: ["Challenges and Limitations", "the methodological and evidentiary limits", 0.1],
  future: ["Future Research Directions", "the opportunities the evidence points to", 0.08],
  outlook: ["Outlook", "where the field is going, as far as the evidence shows", 0.07],
  conclusions: ["Conclusions", "the integrated synthesis", 0.06],
  nosology: ["Nosological Evolution and Modern Correspondence", "how the condition was named and delimited across the eras, and what those names correspond to in modern nosology (and where they do not)", 0.15],
  pathogenesis: ["Diachronic Evolution of Etiology and Pathogenesis", "how its causes and mechanisms were understood, era by era, and how each era built on or departed from the one before", 0.16],
  therapeutics: ["Therapeutic Principles, Formulas and Lineage Transmission", "the principles and formulas of its treatment, and how they were handed down and transformed between schools", 0.16],
  integration: ["Modern Integration and Clinical Positioning", "where the classical understanding stands in modern practice and research, at the level the evidence reaches", 0.12],
};

/** The shapes of a review of Chinese medicine (the router's answer). */
export const ARCHETYPES = Object.freeze(["historical", "clinical", "translational"]);
/**
 * The router: a review's shape from its scope and the question as understood.  Classics only: historical; the modern
 * literature only: clinical; both: as the question reads (its `archetype`), translational when it does not say.
 * @param {{ scope: string }} config @param {any} question @returns {"historical" | "clinical" | "translational"}
 */
export function archetypeOf(config, question) {
  if (config.scope === "classical") return "historical";
  if (config.scope === "modern") return "clinical";
  const a = String(question?.archetype || "");
  return a === "historical" || a === "clinical" ? a : "translational";
}

/** The roles of a historical section: its sources discussed in the order of their dates (R_chrono_order). */
export const CHRONOLOGICAL = Object.freeze(["historical", "nosology", "pathogenesis", "therapeutics"]);
/** The sections where the review states the evidential status of its classical sources, once (R9). */
export const DISCLAIMING = Object.freeze(["introduction", "challenges", "appraisal", "conclusions"]);
/** The sections a review may do without when there is no evidence for them (the evidence gate). */
export const GATED = Object.freeze(["historical", "modern", "mechanisms", "emerging", "nosology", "pathogenesis", "therapeutics", "integration", "theme", "positions"]);

/** The roles of each kind, in order; "theme" and "positions" are filled with the review's themes. */
export const TEMPLATES = Object.freeze({
  narrative: ["introduction", "methods", "theme", "challenges", "future", "conclusions"],
  critical: ["introduction", "methods", "positions", "appraisal", "synthesis", "conclusions"],
  traditional: ["introduction", "methods", "historical", "modern", "mechanisms", "challenges", "future", "conclusions"],
  state_of_the_art: ["introduction", "methods", "theme", "emerging", "open_problems", "outlook", "conclusions"],
});
/** A review of Chinese medicine (the kind "traditional") by its shape: the historiography of a condition (A), its
 * modern evidence (B), or the way from one to the other (C). */
export const SHAPES = Object.freeze({
  historical: ["introduction", "methods", "nosology", "pathogenesis", "therapeutics", "integration", "challenges", "conclusions"],
  clinical: ["introduction", "methods", "modern", "mechanisms", "appraisal", "future", "conclusions"],
  translational: TEMPLATES.traditional,
});

/**
 * A kind's sections for a review of `words` words and its themes: each role a section (a thematic role one section a
 * theme, two to five), each with the words it may take — the thematic ones sharing what the others leave.
 * A review of Chinese medicine takes its shape's roles (SHAPES).
 * @param {string} type @param {{ name: string, evidence: string[] }[]} themes @param {number} words @param {string} [archetype]
 * @param {string[]} [without] roles the evidence gate left out @returns {Section[]}
 */
export function sectionsFor(type, themes, words, archetype = "translational", without = []) {
  const shaped = type === "traditional" ? SHAPES[/** @type {keyof typeof SHAPES} */ (archetype)] || TEMPLATES.traditional
    : TEMPLATES[/** @type {keyof typeof TEMPLATES} */ (type)] || TEMPLATES.narrative;
  const roles = shaped.filter((r) => !without.includes(r));
  const body = Math.max(500, words - 250); // the abstract's 250 aside
  const fixed = roles.filter((r) => r !== "theme" && r !== "positions").reduce((a, r) => a + /** @type {number} */ (ROLE[/** @type {keyof typeof ROLE} */ (r)][2]), 0);
  const thematic = roles.some((r) => r === "theme" || r === "positions");
  const list = themes.slice(0, 5);
  if (thematic && !list.length) list.push({ name: "Findings", evidence: [] });
  const themeShare = thematic ? Math.max(0.2, 1 - fixed) / list.length : 0;
  /** @type {Section[]} */
  const out = [];
  for (const role of roles) {
    if (role === "theme" || role === "positions") {
      list.forEach((t, i) => out.push({ key: `${role}_${i + 1}`, role, heading: t.name, purpose: /** @type {string} */ (ROLE[role][1]), share: themeShare,
        evidence: [...t.evidence] }));
      continue;
    }
    const [heading, purpose, share] = ROLE[/** @type {keyof typeof ROLE} */ (role)];
    out.push({ key: role, role, heading: /** @type {string} */ (heading), purpose: /** @type {string} */ (purpose), share: /** @type {number} */ (share), evidence: [] });
  }
  return reweigh(out, words);
}

/** The words each section may take, from its share of what the abstract leaves (after the evidence gate, of the
 * sections that are left).  @template {{ share: number, words?: number }} T @param {T[]} sections @param {number} words @returns {T[]} */
export function reweigh(sections, words) {
  const body = Math.max(500, words - 250);
  const total = sections.reduce((a, s) => a + s.share, 0) || 1;
  for (const s of sections) s.words = Math.max(80, Math.round((body * s.share) / total / 10) * 10);
  return sections;
}

/** What a role's section is for (in English, for the prompts).  @param {string} role */
export const purposeOf = (role) => String(ROLE[/** @type {keyof typeof ROLE} */ (role)]?.[1] || "");

/**
 * The evidence gate over an outline: each section's records counted (its inventory), and a section that may do
 * without (GATED) and has none left out — the review's scope says so in the methods — while one with fewer than
 * `least` joins the evidence section beside it (before it, else after), its records and its subject with it, said
 * there as a limit of the evidence.  Pure: the sections in, the sections out and what was done.
 * @template {{ key: string, role: string, heading: string, purpose: string, evidence: string[], share: number }} S
 * @param {S[]} sections @param {number} [least]
 * @returns {{ sections: (S & { limits?: string[] })[], pruned: { role: string, heading: string, purpose: string }[], merged: { from: string, into: string }[] }}
 */
export function gate(sections, least = 2) {
  /** @type {(S & { limits?: string[] })[]} */
  let out = sections.map((s) => ({ ...s, evidence: [...s.evidence] }));
  /** @type {{ role: string, heading: string, purpose: string }[]} */
  const pruned = [];
  /** @type {{ from: string, into: string }[]} */
  const merged = [];
  for (const s of [...out]) {
    if (!GATED.includes(s.role) || s.evidence.length >= least) continue;
    const at = out.indexOf(s);
    const near = [...out.slice(0, at).reverse(), ...out.slice(at + 1)].find((x) => x !== s && GATED.includes(x.role) && x.evidence.length >= least);
    if (s.evidence.length && near) {
      near.evidence = [...new Set([...near.evidence, ...s.evidence])];
      near.limits = [...(near.limits || []), `${s.heading || s.role}: ${s.purpose} — the evidence is a single source`];
      near.share += s.share;
      merged.push({ from: s.key, into: near.key });
    } else {
      pruned.push({ role: s.role, heading: s.heading || s.role, purpose: s.purpose });
    }
    out = out.filter((x) => x !== s);
  }
  return { sections: out, pruned, merged };
}

/** Records in the order of their dates, earliest first (those without a date after, in the order given).
 * @param {string[]} ids @param {(id: string) => number | null | undefined} yearOf */
export function chronological(ids, yearOf) {
  return ids.map((id, i) => ({ id, i, y: yearOf(id) })).sort((a, b) => (a.y ?? 1e9) - (b.y ?? 1e9) || a.i - b.i).map((x) => x.id);
}

/** Whether a role is written from the evidence (and so must cite it).  @param {string} role */
export const citesEvidence = (role) => !["methods", "future", "outlook"].includes(role);

/** A subheading's line in a section's text: "### …" (a section of a long review in parts). */
export const SUBHEADING = /^#{2,4}\s+(\S.*)$/;
/**
 * A section's text as its blocks: its subheadings ("### …" lines) and its paragraphs (separated by a blank line), in
 * order.  What reads the text sentence by sentence reads the paragraphs only.
 * @param {string} text @returns {{ kind: "heading" | "paragraph", text: string }[]}
 */
export function blocks(text) {
  /** @type {{ kind: "heading" | "paragraph", text: string }[]} */
  const out = [];
  /** @type {string[]} */
  let para = [];
  const flush = () => { if (para.length) out.push({ kind: "paragraph", text: para.join(" ").replace(/\s+/g, " ").trim() }); para = []; };
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = SUBHEADING.exec(line.trim());
    if (m) { flush(); out.push({ kind: "heading", text: m[1].replace(/^\d+(?:\.\d+)*\.?\s+/, "").trim() }); continue; }
    if (!line.trim()) { flush(); continue; }
    para.push(line.trim());
  }
  flush();
  return out.filter((b) => b.text);
}
/** Blocks back into a section's text.  @param {{ kind: string, text: string }[]} list */
export const textOfBlocks = (list) => list.map((b) => (b.kind === "heading" ? `### ${b.text}` : b.text)).join("\n\n");

