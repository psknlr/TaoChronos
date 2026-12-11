// @ts-check
// 小道 · 科研综述 — citations and references in four styles: Vancouver and GB/T 7714-2015 (numbered, in the order a source
// is first cited), APA 7 and Harvard (author and year).  A reference says what its record says and nothing more: a
// field the source did not give is left out, never filled in.

/** @typedef {import("./evidence.js").Evidence} Evidence */

export const NUMBERED = new Set(["vancouver", "gbt7714"]);
const MARK = /\[(ev_\d{6}(?:\s*[;,]\s*ev_\d{6})*)\]/g;

/** The ids a text cites, in order, each once.  @param {string} text @returns {string[]} */
export function citedIn(text) {
  /** @type {string[]} */
  const out = [];
  for (const m of String(text || "").matchAll(MARK)) for (const id of m[1].split(/\s*[;,]\s*/)) if (!out.includes(id)) out.push(id);
  return out;
}

const WIDE = /[㐀-鿿豈-﫿぀-ヿ가-힯]/;
/** @param {string | null} given */
const initials = (given) => String(given || "").split(/[\s.-]+/).filter(Boolean).map((p) => (/^[A-Z]{2,4}$/.test(p) ? p : p[0].toUpperCase()));

/** @param {import("./evidence.js").Author} a @param {string} style */
function name(a, style) {
  if (WIDE.test(a.family)) return a.family + (a.given || "");
  const ini = initials(a.given);
  if (style === "vancouver") return `${a.family} ${ini.join("")}`.trim();
  if (style === "gbt7714") return `${a.family.toUpperCase()} ${ini.flatMap((i) => (/^[A-Z]{2,4}$/.test(i) ? i.split("") : [i])).join(" ")}`.trim();
  if (style === "apa") return ini.length ? `${a.family}, ${ini.map((i) => `${i.split("").join(". ")}.`).join(" ")}` : a.family;
  return ini.length ? `${a.family}, ${ini.map((i) => `${i.split("").join(".")}.`).join("")}` : a.family; // harvard
}

/** @param {Evidence} r @param {string} style */
function authorsOf(r, style) {
  const all = r.authors.map((a) => name(a, style));
  if (!all.length) return "";
  if (style === "vancouver") return all.length > 6 ? `${all.slice(0, 6).join(", ")}, et al` : all.join(", ");
  if (style === "gbt7714") {
    const chinese = WIDE.test(all[0]);
    return all.length > 3 ? `${all.slice(0, 3).join(", ")}, ${chinese ? "等" : "et al"}` : all.join(", ");
  }
  if (style === "apa") {
    if (all.length === 1) return all[0];
    if (all.length > 20) return `${all.slice(0, 19).join(", ")}, … ${all.at(-1)}`;
    return `${all.slice(0, -1).join(", ")}, & ${all.at(-1)}`;
  }
  return all.length === 1 ? all[0] : all.length <= 3 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` : `${all[0]} et al.`;
}

const end = (/** @type {string} */ s) => (/[.?!。？！]$/.test(s) ? s : `${s}.`);
/** The sources whose page is a work's own, where one with neither a DOI nor a PMID is found again. */
const LINKED = new Set(["semanticscholar", "openalex"]);

/** One reference as `style` writes it.  @param {Evidence} r @param {string} style @returns {string} */
export function reference(r, style) {
  const title = r.title || "[untitled]";
  const doi = r.identifiers.doi;
  if (r.source_type === "classical_text") return classical(r, style);
  const y = r.publication_year;
  const nct = r.identifiers.nct;
  if (r.source_type === "trial_registration" && nct) {
    // a registration: its registry, its number and where it is — never results it does not report
    const url = `https://clinicaltrials.gov/study/${nct}`;
    if (style === "vancouver") return `${end(title)} ClinicalTrials.gov identifier: ${nct}.${y ? ` Registered ${y}.` : ""} Available from: ${url}`;
    if (style === "gbt7714") return `${title}[EB/OL]. ClinicalTrials.gov, ${y ?? ""}${y ? ". " : ""}${url}.`.replace(", .", ".");
    if (style === "apa") return `ClinicalTrials.gov. (${y ?? "n.d."}). ${end(title)} (Identifier ${nct}). ${url}`;
    return `ClinicalTrials.gov (${y ?? "n.d."}) '${title}', ${nct}. Available at: ${url}.`;
  }
  const authors = authorsOf(r, style);
  const vol = r.volume ? `${r.volume}${r.issue ? `(${r.issue})` : ""}` : r.issue ? `(${r.issue})` : "";
  // a record with neither a DOI nor a PMID is found again where it was found
  const url = !doi && !r.identifiers.pmid ? r.source_locations.find((l) => l.url && LINKED.has(l.source))?.url || "" : "";
  if (style === "vancouver") {
    const where = [r.journal ? end(r.journal) : "", y ? `${y}${vol ? `;${vol}` : ""}${r.pages ? `:${r.pages}` : ""}.` : ""].filter(Boolean).join(" ");
    return [authors ? end(authors) : "", end(title), where, doi ? `doi:${doi}` : r.identifiers.pmid ? `PMID: ${r.identifiers.pmid}` : url ? `Available from: ${url}` : ""]
      .filter(Boolean).join(" ");
  }
  if (style === "gbt7714") {
    const kind = r.source_type === "preprint" ? "[Preprint]" : url ? "[EB/OL]" : "[J]";
    const where = [r.journal, y, vol ? `${vol}${r.pages ? `: ${r.pages}` : ""}` : r.pages].filter(Boolean).join(", ");
    return [authors ? `${authors}.` : "", `${title}${kind}.`, where ? `${where}.` : "", doi ? `DOI:${doi}.` : url ? `${url}.` : ""].filter(Boolean).join(" ");
  }
  if (style === "apa") {
    const where = [r.journal, vol, r.pages].filter(Boolean).join(", ");
    return [authors ? end(authors) : "", `(${y ?? "n.d."}).`, end(title), where ? `${where}.` : "", doi ? `https://doi.org/${doi}` : url].filter(Boolean).join(" ");
  }
  const where = [r.journal, vol, r.pages ? `pp. ${r.pages}` : ""].filter(Boolean).join(", ");
  return [authors || "", `(${y ?? "n.d."})`, `'${title}'`, where ? `${where}.` : "", doi ? `doi:${doi}.` : url ? `Available at: ${url}.` : ""].filter(Boolean).join(" ")
    .replace(/' ([^.])/, "', $1");
}

/** A locator as a reader cites it: its juan, chapter and article ("卷三 · 辨太阳病脉证并治中"), never an internal id (a
 * passage without them is located by its corpus alone, which the audit record keeps).  @param {string | null} x */
const locatorOf = (x) => {
  const t = String(x || "").trim();
  return !t || /^[\x21-\x7e]+$/.test(t) && /[_.]/.test(t) ? "" : t.replace(/\s*·\s*/g, " · ");
};

/**
 * A classical work as its reference is written (the bibliography of a classical text, never the corpus's internal ids,
 * which stay in the review's audit record: its evidence table): GB/T 7714 as Chinese journals write an ancient book —
 * （朝代）作者. 书名: 卷次 · 篇名[M]. 版本. — and the other styles with the work's period and date.
 * @param {Evidence} r @param {string} style
 */
function classical(r, style) {
  const title = r.title || "[untitled]";
  const where = locatorOf(r.locator);
  const edition = String(/** @type {any} */ (r).edition || "").trim();
  const era = r.dynasty || "";
  if (style === "gbt7714") {
    const who = r.authors.map((a) => a.family).filter(Boolean).join("，");
    return `${era ? `（${era}）` : ""}${who ? `${who}. ` : ""}${title}${where ? `: ${where}` : ""}[M]${edition ? `. ${edition}` : ""}.`;
  }
  const who = r.authors.map((a) => a.family).filter(Boolean).join(", ");
  const y = r.publication_year;
  const when = [era, Number.isInteger(y) ? (/** @type {number} */ (y) < 0 ? `c. ${-/** @type {number} */ (y)} BCE` : `c. ${y}`) : ""].filter(Boolean).join(", ");
  return `${who ? `${end(who)} ` : ""}${title}${where ? `, ${where}` : ""}${when ? ` (${when})` : ""}.${edition ? ` ${end(edition)}` : ""}`;
}

/** How a source is named in the text of an author-and-year style.  @param {Evidence} r @param {string} style */
function inText(r, style) {
  if (r.source_type === "classical_text") return `${r.title || "[untitled]"}${r.dynasty ? `, ${r.dynasty}` : ""}`;
  if (r.source_type === "trial_registration" && r.identifiers.nct) return style === "apa" ? `${r.identifiers.nct}, ${r.publication_year ?? "n.d."}` : `${r.identifiers.nct} ${r.publication_year ?? "n.d."}`;
  const fam = r.authors.map((a) => a.family);
  const y = r.publication_year ?? "n.d.";
  const amp = style === "apa" ? "&" : "and";
  const who = !fam.length ? (r.title || "").split(/\s+/).slice(0, 4).join(" ") : fam.length === 1 ? fam[0] : fam.length === 2 ? `${fam[0]} ${amp} ${fam[1]}` : `${fam[0]} et al.`;
  return style === "apa" ? `${who}, ${y}` : `${who} ${y}`;
}

/** Numbers as a numbered style lists them: 1-3,5.  @param {number[]} ns */
function ranges(ns) {
  const s = [...new Set(ns)].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    out.push(j - i >= 2 ? `${s[i]}-${s[j]}` : j > i ? `${s[i]},${s[j]}` : String(s[i]));
    i = j;
  }
  return out.join(",");
}

/**
 * The order references are listed and numbered in: a numbered style's by first citation, an author-and-year style's by
 * author and year.  @param {string[]} cited the ids in order of first citation @param {Map<string, Evidence>} byId
 * @param {string} style @returns {string[]}
 */
export function referenceOrder(cited, byId, style) {
  const ids = cited.filter((id) => byId.has(id));
  if (NUMBERED.has(style)) return ids;
  const key = (/** @type {string} */ id) => {
    const r = /** @type {Evidence} */ (byId.get(id));
    return `${(r.authors[0]?.family || r.title || "").toLowerCase()} ${r.publication_year ?? 9999}`;
  };
  return [...ids].sort((a, b) => key(a).localeCompare(key(b)));
}

/** A text with its citations written in `style`: [1-3] or (Zhang et al., 2021; Li, 2019).  An id not among the
 * references is left as it was, for the verification to find.  @param {string} text @param {string} style
 * @param {Map<string, Evidence>} byId @param {Map<string, number>} numbers */
export function renderCitations(text, style, byId, numbers) {
  return String(text || "").replace(MARK, (m, inner) => {
    const ids = inner.split(/\s*[;,]\s*/);
    if (!ids.every((/** @type {string} */ id) => byId.has(id))) return m;
    if (NUMBERED.has(style)) return `[${ranges(ids.map((/** @type {string} */ id) => /** @type {number} */ (numbers.get(id))))}]`;
    return `(${ids.map((/** @type {string} */ id) => inText(/** @type {Evidence} */ (byId.get(id)), style)).join("; ")})`;
  });
}
