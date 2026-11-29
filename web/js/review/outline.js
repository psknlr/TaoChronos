// @ts-check
// 小道 · 科研综述 — the shape of each kind of review: its sections' roles, in order, and what share of the length each
// takes.  The model titles them in the manuscript's language and fills the thematic ones with the review's themes;
// the roles, their order and the methods section's facts are the page's.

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
};

/** The roles of each kind, in order; "theme" and "positions" are filled with the review's themes. */
export const TEMPLATES = Object.freeze({
  narrative: ["introduction", "methods", "theme", "challenges", "future", "conclusions"],
  critical: ["introduction", "methods", "positions", "appraisal", "synthesis", "conclusions"],
  traditional: ["introduction", "methods", "historical", "modern", "mechanisms", "challenges", "future", "conclusions"],
  state_of_the_art: ["introduction", "methods", "theme", "emerging", "open_problems", "outlook", "conclusions"],
});

/**
 * A kind's sections for a review of `words` words and its themes: each role a section (a thematic role one section a
 * theme, two to five), each with the words it may take — the thematic ones sharing what the others leave.
 * @param {string} type @param {{ name: string, evidence: string[] }[]} themes @param {number} words @returns {Section[]}
 */
export function sectionsFor(type, themes, words) {
  const roles = TEMPLATES[/** @type {keyof typeof TEMPLATES} */ (type)] || TEMPLATES.narrative;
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
  const total = out.reduce((a, s) => a + s.share, 0) || 1;
  for (const s of out) s.words = Math.max(80, Math.round((body * s.share) / total / 10) * 10);
  return out;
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

