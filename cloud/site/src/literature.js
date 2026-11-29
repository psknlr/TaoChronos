// 小道 · 科研综述's literature gateway, its sources (docs/adr/0043-taot-scientific-review.md): PubMed (NCBI E-utilities),
// Europe PMC, Crossref, OpenAlex (and its citations: the works a work cites, the works citing it), Semantic Scholar and
// ClinicalTrials.gov — the only hosts it asks, by URLs it builds itself from what a review asked (a query, a year
// range, identifiers each checked by its form), never a URL a page or a record names.  What comes back is read into
// one evidence record whatever its source (the proposal's §6.2), with what a source did not say left null — never
// filled in — and where it came from kept with it:
//
//   { ref: "pmid:31415926" | "doi:10.1000/x" | "openalex:W123" | "nct:NCT01234567" | "s2:<its 40 hex>",
//                                                             one record's key across sources (dedup: the page's)
//     source_type: journal_article | review | preprint | clinical_trial | trial_registration | book | retraction_notice
//       | other,
//     identifiers: { doi, pmid, pmcid, openalex, s2, nct }, title, authors: [{ family, given }], publication_year,
//     journal, volume, issue, pages, abstract, language, publication_types: [], study_design (from the publication
//     types the source gave, or a registration's design; else null), full_text_available (an open-access full text in
//     Europe PMC),
//     metadata_verified (the registry of the identifier said it: PubMed for a PMID, Crossref for a DOI,
//     ClinicalTrials.gov for an NCT number),
//     retraction_status: retracted | concern | none_reported | unchecked | not_applicable (a registration),
//     registration (a trial registration's, and no other record's): { status, phases: [], enrollment, allocation,
//       conditions: [], interventions: [], has_results, start: "YYYY-MM" | "YYYY" },
//     source_locations: [{ source, url }], provenance: { source, retrieved_at, query | lookup | citations } }
//
// Pure apart from `fetch`, which the caller gives (review.js: the Worker's, bounded in time and size, no redirect).

export const HOSTS = Object.freeze({
  pubmed: "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/",
  europepmc: "https://www.ebi.ac.uk/europepmc/webservices/rest/",
  crossref: "https://api.crossref.org/",
  openalex: "https://api.openalex.org/",
  semanticscholar: "https://api.semanticscholar.org/graph/v1/",
  clinicaltrials: "https://clinicaltrials.gov/api/v2/",
});
export const SOURCES = Object.freeze(["pubmed", "europepmc", "crossref", "openalex", "semanticscholar", "clinicaltrials"]);
export const MOST_RESULTS = 50; // a search's records, at most
export const MOST_LOOKUP = 20;  // identifiers looked up at once
export const MOST_SEEDS = 25;   // works whose citations are chased at once

export const PMID = /^\d{1,9}$/;
export const PMCID = /^PMC\d{1,9}$/;
export const DOI = /^10\.\d{4,9}\/[^\s"<>\\]{1,200}$/;
export const NCT = /^NCT\d{8}$/;
const OPENALEX = /^W\d{2,12}$/;
const S2 = /^[0-9a-f]{40}$/;

// ------------------------------------------------------------------ small readers
const ENTITY = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** XML or HTML text as text: its entities read, its tags dropped, its spaces one. */
export function plain(s) {
  return String(s ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (m, e) => {
      if (e[0] === "#") {
        const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ";
      }
      return ENTITY[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** The contents of each `<tag …>…</tag>` in `xml`, in order (the elements read are not nested in themselves). */
function elements(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}(\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g");
  for (const m of String(xml).matchAll(re)) out.push({ attrs: m[1] || "", body: m[2] });
  return out;
}

const attr = (attrs, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(attrs)?.[1] ?? null;
const clip = (s, n) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s);
const year = (y) => {
  const n = Number(String(y ?? "").match(/\b(1[5-9]\d\d|20\d\d)\b/)?.[1]);
  return Number.isInteger(n) ? n : null;
};
const doiOf = (s) => {
  const d = String(s ?? "").trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "");
  return DOI.test(d) ? d.toLowerCase() : null;
};
const orNull = (s) => (s === undefined || s === null || String(s).trim() === "" ? null : String(s).trim());

/** A study's design as its publication types say it — or null: unknown is not guessed. */
export function designOf(types) {
  const t = new Set((types || []).map((x) => String(x).toLowerCase()));
  if (t.has("meta-analysis")) return "meta_analysis";
  if (t.has("systematic review")) return "systematic_review";
  if (t.has("randomized controlled trial")) return "randomized_controlled_trial";
  if ([...t].some((x) => /^clinical trial|controlled clinical trial/.test(x))) return "clinical_trial";
  if (t.has("observational study")) return "observational";
  if (t.has("case reports")) return "case_report";
  if (t.has("practice guideline") || t.has("guideline")) return "guideline";
  if (t.has("review")) return "review";
  if (t.has("preprint")) return "preprint";
  return null;
}

function retractionOf(types) {
  const t = (types || []).map((x) => String(x).toLowerCase());
  if (t.includes("retracted publication")) return "retracted";
  if (t.includes("expression of concern")) return "concern";
  return "none_reported";
}

function typeOf(types, fallback = "journal_article") {
  const t = (types || []).map((x) => String(x).toLowerCase());
  if (t.includes("retraction of publication") || t.includes("retraction notice")) return "retraction_notice";
  if (t.includes("preprint")) return "preprint";
  if (t.some((x) => /clinical trial/.test(x))) return "clinical_trial";
  if (t.includes("review") || t.includes("systematic review") || t.includes("meta-analysis")) return "review";
  return fallback;
}

/** "Smith JA" (PubMed's), or a family and given name, as one author. */
function author(family, given) {
  const f = orNull(family);
  if (!f) return null;
  return { family: clip(f, 80), given: clip(orNull(given), 80) };
}

/** "Li Zhang" (OpenAlex's, Semantic Scholar's) as one author: its last word the family name. */
function named(name) {
  const n = String(name ?? "").trim();
  const i = n.lastIndexOf(" ");
  return i > 0 ? author(n.slice(i + 1), n.slice(0, i)) : author(n, null);
}

/** A list of short texts as a source gave it: each trimmed and clipped, the empty dropped, at most `most`. */
const texts = (xs, most) => (Array.isArray(xs) ? xs : []).map((x) => clip(orNull(x), 200)).filter(Boolean).slice(0, most);

const NO_IDS = Object.freeze({ doi: null, pmid: null, pmcid: null, openalex: null, s2: null, nct: null });

function record(base) {
  const r = {
    ref: null, source_type: "journal_article", identifiers: { ...NO_IDS }, title: null,
    authors: [], publication_year: null, journal: null, volume: null, issue: null, pages: null, abstract: null, language: null,
    publication_types: [], study_design: null, full_text_available: false, metadata_verified: false, retraction_status: "unchecked",
    source_locations: [], provenance: null, ...base,
  };
  r.identifiers = { ...NO_IDS, ...(base.identifiers || {}) };
  const id = r.identifiers;
  r.ref = id.pmid ? `pmid:${id.pmid}` : id.doi ? `doi:${id.doi}` : id.openalex ? `openalex:${id.openalex}`
    : id.nct ? `nct:${id.nct}` : id.s2 ? `s2:${id.s2}` : null;
  r.title = clip(orNull(r.title ? plain(r.title) : null), 600);
  r.abstract = clip(orNull(r.abstract ? plain(r.abstract) : null), 8000);
  r.authors = (r.authors || []).filter(Boolean).slice(0, 60);
  r.publication_types = (r.publication_types || []).map(String).slice(0, 12);
  return r;
}

// ------------------------------------------------------------------ PubMed (E-utilities)
/** The three URLs of a PubMed search: esearch for the ids, esummary for what they are, efetch for their abstracts. */
export function pubmedURLs({ query, limit, from, to }, { apiKey = "", email = "" } = {}) {
  const common = (u) => {
    u.searchParams.set("db", "pubmed");
    u.searchParams.set("tool", "taochronos");
    if (email) u.searchParams.set("email", email);
    if (apiKey) u.searchParams.set("api_key", apiKey);
    return u;
  };
  const search = common(new URL("esearch.fcgi", HOSTS.pubmed));
  search.searchParams.set("term", query);
  search.searchParams.set("retmode", "json");
  search.searchParams.set("retmax", String(limit));
  search.searchParams.set("sort", "relevance");
  if (from || to) {
    search.searchParams.set("datetype", "pdat");
    search.searchParams.set("mindate", String(from || 1800));
    search.searchParams.set("maxdate", String(to || 3000));
  }
  const summary = (ids) => {
    const u = common(new URL("esummary.fcgi", HOSTS.pubmed));
    u.searchParams.set("id", ids.join(","));
    u.searchParams.set("retmode", "json");
    return u;
  };
  const abstracts = (ids) => {
    const u = common(new URL("efetch.fcgi", HOSTS.pubmed));
    u.searchParams.set("id", ids.join(","));
    u.searchParams.set("retmode", "xml");
    return u;
  };
  return { search, summary, abstracts };
}

export const pubmedIds = (esearch) => (Array.isArray(esearch?.esearchresult?.idlist) ? esearch.esearchresult.idlist : [])
  .map(String).filter((x) => PMID.test(x));

/** PubMed's abstracts by PMID, from efetch's XML. */
export function pubmedAbstracts(xml) {
  const out = new Map();
  for (const a of elements(xml, "PubmedArticle")) {
    const pmid = /<PMID[^>]*>(\d{1,9})<\/PMID>/.exec(a.body)?.[1];
    const abs = elements(a.body, "Abstract")[0];
    if (!pmid || !abs) continue;
    const parts = elements(abs.body, "AbstractText").map((p) => {
      const label = attr(p.attrs, "Label");
      const text = plain(p.body);
      return label && text ? `${label}: ${text}` : text;
    }).filter(Boolean);
    if (parts.length) out.set(pmid, parts.join(" "));
  }
  return out;
}

/** esummary's records (with efetch's abstracts) as evidence records. */
export function pubmedRecords(esummary, abstracts, provenance) {
  const result = esummary?.result || {};
  const uids = Array.isArray(result.uids) ? result.uids : [];
  return uids.filter((u) => PMID.test(String(u)) && result[u] && !result[u].error).map((u) => {
    const s = result[u];
    const ids = Object.fromEntries((s.articleids || []).map((a) => [String(a.idtype || ""), String(a.value || "")]));
    const types = (s.pubtype || []).map(String);
    const pmcid = /^PMC\d{1,9}$/.test(ids.pmc || "") ? ids.pmc : (/^pmc-id: (PMC\d{1,9})/.exec(ids.pmcid || "")?.[1] || null);
    return record({
      source_type: typeOf(types),
      identifiers: { pmid: String(u), doi: doiOf(ids.doi), pmcid },
      title: s.title,
      authors: (s.authors || []).filter((x) => x.authtype !== "CollectiveName").map((x) => {
        const m = /^(.+?)\s+([A-Z]{1,4})$/.exec(String(x.name || "").trim());
        return m ? author(m[1], m[2]) : author(x.name, null);
      }),
      publication_year: year(s.pubdate || s.epubdate || s.sortpubdate),
      journal: orNull(s.fulljournalname || s.source),
      volume: orNull(s.volume), issue: orNull(s.issue), pages: orNull(s.pages),
      abstract: abstracts.get(String(u)) || null,
      language: orNull((s.lang || [])[0]),
      publication_types: types,
      study_design: designOf(types),
      // PubMed is the registry of a PMID: what it says of one is its metadata
      metadata_verified: true,
      retraction_status: retractionOf(types),
      source_locations: [{ source: "pubmed", url: `https://pubmed.ncbi.nlm.nih.gov/${u}/` }],
      provenance,
    });
  });
}

// ------------------------------------------------------------------ Europe PMC
export function europepmcURL({ query, limit, from, to }) {
  const u = new URL("search", HOSTS.europepmc);
  const years = from || to ? ` AND (PUB_YEAR:[${from || 1800} TO ${to || 3000}])` : "";
  u.searchParams.set("query", `(${query})${years}`);
  u.searchParams.set("format", "json");
  u.searchParams.set("resultType", "core");
  u.searchParams.set("pageSize", String(limit));
  return u;
}

export function europepmcRecords(json, provenance) {
  const list = Array.isArray(json?.resultList?.result) ? json.resultList.result : [];
  return list.map((x) => {
    const types = (x.pubTypeList?.pubType || []).map(String);
    if (x.source === "PPR") types.push("Preprint");
    const pmcid = PMCID.test(String(x.pmcid || "")) ? String(x.pmcid) : null;
    return record({
      source_type: typeOf(types),
      identifiers: { pmid: PMID.test(String(x.pmid || "")) ? String(x.pmid) : null, doi: doiOf(x.doi), pmcid },
      title: x.title,
      authors: (x.authorList?.author || []).map((a) => author(a.lastName || a.fullName, a.initials || a.firstName)),
      publication_year: year(x.pubYear),
      journal: orNull(x.journalInfo?.journal?.title || x.bookOrReportDetails?.publisher),
      volume: orNull(x.journalInfo?.volume), issue: orNull(x.journalInfo?.issue), pages: orNull(x.pageInfo),
      abstract: x.abstractText || null,
      language: orNull(x.language),
      publication_types: types,
      study_design: designOf(types),
      full_text_available: x.isOpenAccess === "Y" && x.inEPMC === "Y" && Boolean(pmcid),
      // an aggregator's metadata: verified once the registry of its identifier is asked (a lookup)
      metadata_verified: false,
      retraction_status: retractionOf(types),
      source_locations: [{ source: "europepmc", url: pmcid ? `https://europepmc.org/article/PMC/${pmcid}` : x.pmid ? `https://europepmc.org/article/MED/${x.pmid}` : null }]
        .filter((l) => l.url),
      provenance,
    });
  });
}

export function fulltextURL(pmcid) {
  return new URL(`${pmcid}/fullTextXML`, HOSTS.europepmc);
}

/** An open-access full text (JATS) as its sections' plain paragraphs, its licence, at most `most` characters: the
 * figures, tables and references aside. */
export function fulltextSections(xml, most = 150_000) {
  const license = plain(elements(xml, "license")[0]?.body || "") || null;
  const body = (elements(xml, "body")[0]?.body || "")
    .replace(/<(table-wrap|fig|disp-formula|ref-list|supplementary-material)[\s\S]*?<\/\1>/g, " ");
  const sections = [];
  let title = null;
  let used = 0;
  for (const m of body.matchAll(/<title[^>]*>([\s\S]*?)<\/title>|<p[\s>][\s\S]*?<\/p>/g)) {
    if (m[1] !== undefined) { title = clip(plain(m[1]), 200); continue; }
    const text = plain(m[0]);
    if (!text) continue;
    if (used + text.length > most) break;
    used += text.length;
    const last = sections.at(-1);
    if (last && last.title === title) last.text += `\n${text}`;
    else sections.push({ title, text });
  }
  return { license: clip(license, 300), sections, chars: used };
}

// ------------------------------------------------------------------ Crossref
export function crossrefSearchURL({ query, limit, from, to }) {
  const u = new URL("works", HOSTS.crossref);
  u.searchParams.set("query.bibliographic", query);
  u.searchParams.set("rows", String(limit));
  const filter = [from ? `from-pub-date:${from}` : "", to ? `until-pub-date:${to}` : ""].filter(Boolean).join(",");
  if (filter) u.searchParams.set("filter", filter);
  u.searchParams.set("select", "DOI,title,author,issued,container-title,type,abstract,volume,issue,page,updated-by,update-to,language");
  return u;
}

export const crossrefWorkURL = (doi) => new URL(`works/${encodeURIComponent(doi)}`, HOSTS.crossref);

function crossrefRecord(x, provenance) {
  const updates = (x["updated-by"] || []).map((u) => String(u.type || "").toLowerCase());
  const type = String(x.type || "");
  return record({
    source_type: (x["update-to"] || []).some((u) => /retraction/i.test(String(u.type || ""))) ? "retraction_notice"
      : type === "posted-content" ? "preprint" : /book/.test(type) ? "book" : type === "journal-article" ? "journal_article" : "other",
    identifiers: { doi: doiOf(x.DOI) },
    title: (x.title || [])[0],
    authors: (x.author || []).map((a) => author(a.family || a.name, a.given)),
    publication_year: year(x.issued?.["date-parts"]?.[0]?.[0]),
    journal: orNull((x["container-title"] || [])[0]),
    volume: orNull(x.volume), issue: orNull(x.issue), pages: orNull(x.page),
    abstract: x.abstract || null,
    language: orNull(x.language),
    publication_types: type ? [type] : [],
    study_design: null, // Crossref does not say
    // Crossref is the registry of a DOI
    metadata_verified: Boolean(doiOf(x.DOI)),
    retraction_status: updates.some((t) => /retraction/.test(t)) ? "retracted" : updates.some((t) => /concern/.test(t)) ? "concern" : "none_reported",
    source_locations: doiOf(x.DOI) ? [{ source: "crossref", url: `https://doi.org/${doiOf(x.DOI)}` }] : [],
    provenance,
  });
}

export const crossrefRecords = (json, provenance) => (Array.isArray(json?.message?.items) ? json.message.items : [])
  .map((x) => crossrefRecord(x, provenance)).filter((r) => r.identifiers.doi);
export const crossrefWork = (json, provenance) => (json?.message ? [crossrefRecord(json.message, provenance)].filter((r) => r.identifiers.doi) : []);

// ------------------------------------------------------------------ OpenAlex
const OPENALEX_SELECT = "id,doi,display_name,publication_year,authorships,primary_location,type,ids,is_retracted,abstract_inverted_index,open_access,language";
const openalexYears = (from, to) => [from ? `from_publication_date:${from}-01-01` : "", to ? `to_publication_date:${to}-12-31` : ""].filter(Boolean);

export function openalexURL({ query, limit, from, to }) {
  const u = new URL("works", HOSTS.openalex);
  u.searchParams.set("search", query);
  u.searchParams.set("per-page", String(limit));
  const filter = openalexYears(from, to).join(",");
  if (filter) u.searchParams.set("filter", filter);
  u.searchParams.set("select", OPENALEX_SELECT);
  return u;
}

/** The one request that finds the works of the DOIs a citation chase starts from. */
export function openalexDoisURL(dois) {
  const u = new URL("works", HOSTS.openalex);
  u.searchParams.set("filter", `doi:${dois.join("|")}`);
  u.searchParams.set("select", "id,doi");
  u.searchParams.set("per-page", String(MOST_SEEDS));
  return u;
}

/** The ids of the works an answer lists (the DOIs' works). */
export const openalexIds = (json) => (Array.isArray(json?.results) ? json.results : [])
  .map((x) => /W\d{2,12}$/.exec(String(x?.id || ""))?.[0]).filter(Boolean);

/** A citation chase: the works the seeds cite (backward: their references) or the works citing them (forward), kept to
 * a topic when a query is given and to the years when they are; the most cited first, or the best matches. */
export function openalexCitationsURL({ direction, seeds, query, limit, from, to }) {
  const u = new URL("works", HOSTS.openalex);
  u.searchParams.set("filter", [`${direction === "forward" ? "cites" : "cited_by"}:${seeds.join("|")}`, ...openalexYears(from, to)].join(","));
  if (query) u.searchParams.set("search", query);
  u.searchParams.set("per-page", String(limit));
  u.searchParams.set("select", OPENALEX_SELECT);
  return u;
}

/** OpenAlex's inverted index of an abstract as its text. */
export function uninvert(index) {
  if (!index || typeof index !== "object") return null;
  const words = [];
  for (const [w, places] of Object.entries(index)) for (const p of Array.isArray(places) ? places : []) {
    if (Number.isInteger(p) && p >= 0 && p < 20_000) words[p] = w;
  }
  const text = words.filter((w) => w !== undefined).join(" ");
  return text || null;
}

export function openalexRecords(json, provenance) {
  const list = Array.isArray(json?.results) ? json.results : [];
  return list.map((x) => {
    const id = /W\d{2,12}$/.exec(String(x.id || ""))?.[0] || null;
    const pmid = /(\d{1,9})\/?$/.exec(String(x.ids?.pmid || ""))?.[1] || null;
    // its PMCIDs are …/pmc/articles/7249245, its digits alone (an older form: …/PMC7249245)
    const pmc = /(?:^|\/)(?:PMC)?(\d{1,9})\/?$/i.exec(String(x.ids?.pmcid || ""))?.[1];
    const type = String(x.type || "");
    return record({
      source_type: type === "review" ? "review" : type === "preprint" ? "preprint" : type === "book" || type === "book-chapter" ? "book" : "journal_article",
      identifiers: { doi: doiOf(x.doi), pmid, pmcid: pmc ? `PMC${pmc}` : null, openalex: id && OPENALEX.test(id) ? id : null },
      title: x.display_name,
      authors: (x.authorships || []).map((a) => named(a.author?.display_name)),
      publication_year: Number.isInteger(x.publication_year) ? x.publication_year : null,
      journal: orNull(x.primary_location?.source?.display_name),
      abstract: uninvert(x.abstract_inverted_index),
      language: orNull(x.language),
      publication_types: type ? [type] : [],
      study_design: type === "review" ? "review" : null,
      metadata_verified: false,
      retraction_status: x.is_retracted === true ? "retracted" : x.is_retracted === false ? "none_reported" : "unchecked",
      source_locations: id ? [{ source: "openalex", url: `https://openalex.org/${id}` }] : [],
      provenance,
    });
  });
}

// ------------------------------------------------------------------ Semantic Scholar (its Academic Graph)
const S2_FIELDS = "paperId,title,abstract,year,authors,venue,journal,externalIds,publicationTypes,isOpenAccess,openAccessPdf";

/** A Semantic Scholar search: its URL, and its headers — the site's key (S2_API_KEY) when it has one, more answers a
 * second than its shared pool. */
export function semanticscholarSearch({ query, limit, from, to }, { apiKey = "" } = {}) {
  const url = new URL("paper/search", HOSTS.semanticscholar);
  // it reads no syntax, and a hyphenated term finds nothing: a space instead, as its documentation says
  url.searchParams.set("query", query.replace(/-/g, " ").replace(/\s+/g, " ").trim() || query);
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("fields", S2_FIELDS);
  if (from || to) url.searchParams.set("year", `${from || ""}-${to || ""}`);
  // a key of a header's visible characters only: one a header would refuse is not sent (nor repeated in an error)
  const key = String(apiKey || "").trim();
  return { url, headers: /^[\x21-\x7e]{1,256}$/.test(key) ? { "x-api-key": key } : {} };
}

export function semanticscholarRecords(json, provenance) {
  const list = Array.isArray(json?.data) ? json.data : [];
  return list.map((x) => {
    const ext = x.externalIds || {};
    const types = Array.isArray(x.publicationTypes) ? x.publicationTypes.map(String) : [];
    const is = (t) => types.includes(t);
    const s2 = S2.test(String(x.paperId || "")) ? String(x.paperId) : null;
    const pmc = /^(?:PMC)?(\d{1,9})$/i.exec(String(ext.PubMedCentral ?? ""))?.[1];
    const pmcid = pmc ? `PMC${pmc}` : null;
    return record({
      source_type: is("ClinicalTrial") ? "clinical_trial" : is("Review") || is("MetaAnalysis") ? "review"
        : is("Book") || is("BookSection") ? "book" : "journal_article",
      identifiers: { doi: doiOf(ext.DOI), pmid: PMID.test(String(ext.PubMed ?? "")) ? String(ext.PubMed) : null, pmcid, s2 },
      title: x.title,
      authors: (x.authors || []).map((a) => named(a?.name)),
      publication_year: Number.isInteger(x.year) ? x.year : null,
      journal: orNull(x.journal?.name) || orNull(x.venue),
      volume: orNull(x.journal?.volume), pages: orNull(x.journal?.pages),
      abstract: x.abstract || null,
      publication_types: types,
      // its types are a classifier's: only these three are read, the rest left unknown
      study_design: is("MetaAnalysis") ? "meta_analysis" : is("ClinicalTrial") ? "clinical_trial" : is("Review") ? "review" : null,
      // the full texts read are Europe PMC's: an open-access work with a PMCID
      full_text_available: x.isOpenAccess === true && Boolean(pmcid),
      metadata_verified: false,
      retraction_status: "unchecked",
      source_locations: s2 ? [{ source: "semanticscholar", url: `https://www.semanticscholar.org/paper/${s2}` }] : [],
      provenance,
    });
  }).filter((r) => r.ref);
}

// ------------------------------------------------------------------ ClinicalTrials.gov (its API v2)
// the fields a registration is read from, and no more: a study's whole record (its results, its sites, its outcomes) is
// many times the size, fifty of them past what an answer may be
const CT_FIELDS = "NCTId,BriefTitle,OfficialTitle,BriefSummary,OverallStatus,StartDate,StudyFirstPostDate,StudyType,Phase,"
  + "DesignAllocation,EnrollmentCount,Condition,InterventionName,HasResults";

export function clinicaltrialsURL({ query, limit, from, to }) {
  const u = new URL("studies", HOSTS.clinicaltrials);
  u.searchParams.set("query.term", query);
  u.searchParams.set("pageSize", String(limit));
  u.searchParams.set("format", "json");
  // the years, of the study's start (its documented Essie syntax)
  if (from || to) u.searchParams.set("filter.advanced", `AREA[StartDate]RANGE[${from ? `${from}-01-01` : "MIN"},${to ? `${to}-12-31` : "MAX"}]`);
  u.searchParams.set("fields", CT_FIELDS);
  // unsorted otherwise
  u.searchParams.set("sort", "@relevance");
  return u;
}

/** "2018-03-01" (a study's start, as precise as its registry has it) as "2018-03", or "2018". */
const yearMonth = (d) => {
  const m = /^(1[5-9]\d\d|20\d\d)(?:-(0[1-9]|1[0-2]))?/.exec(String(d ?? ""));
  return m ? (m[2] ? `${m[1]}-${m[2]}` : m[1]) : null;
};

export function clinicaltrialsRecords(json, provenance) {
  const list = Array.isArray(json?.studies) ? json.studies : [];
  return list.map((x) => {
    const p = x?.protocolSection || {};
    const ident = p.identificationModule || {}, status = p.statusModule || {}, design = p.designModule || {};
    const nct = NCT.test(String(ident.nctId || "")) ? String(ident.nctId) : null;
    const type = orNull(design.studyType);
    const allocation = orNull(design.designInfo?.allocation);
    const enrollment = design.enrollmentInfo?.count;
    const interventions = p.armsInterventionsModule?.interventions;
    const kind = String(type || "").toUpperCase();
    return record({
      source_type: "trial_registration",
      identifiers: { nct },
      title: ident.officialTitle || ident.briefTitle,
      authors: [], // a sponsor is no author
      publication_year: year(status.studyFirstPostDateStruct?.date) ?? year(status.startDateStruct?.date),
      journal: "ClinicalTrials.gov",
      abstract: p.descriptionModule?.briefSummary || null,
      publication_types: type ? [type] : [],
      study_design: kind === "INTERVENTIONAL" ? (String(allocation || "").toUpperCase() === "RANDOMIZED" ? "randomized_controlled_trial" : "clinical_trial")
        : kind === "OBSERVATIONAL" ? "observational" : null,
      registration: {
        status: orNull(status.overallStatus),
        phases: texts(design.phases, 6),
        enrollment: Number.isInteger(enrollment) && enrollment >= 0 ? enrollment : null,
        allocation,
        conditions: texts(p.conditionsModule?.conditions, 30),
        interventions: texts(Array.isArray(interventions) ? interventions.map((i) => i?.name) : [], 30),
        has_results: x.hasResults === true,
        start: yearMonth(status.startDateStruct?.date),
      },
      // the registry of an NCT number
      metadata_verified: Boolean(nct),
      retraction_status: "not_applicable",
      source_locations: nct ? [{ source: "clinicaltrials", url: `https://clinicaltrials.gov/study/${nct}` }] : [],
      provenance,
    });
  }).filter((r) => r.identifiers.nct);
}

// ------------------------------------------------------------------ what a review may ask
const text = (v) => String(v || "").replace(/[\u0000-\u001f]/g, " ").trim(); // eslint-disable-line no-control-regex

/** How many records an ask may bring, and its years, checked: {limit, from, to}, or {why}. */
function bounds(b) {
  const limit = Math.trunc(Number(b.limit) || 20);
  if (limit < 1 || limit > MOST_RESULTS) return { why: "limit" };
  const yr = (v) => (v === undefined || v === null || v === "" ? null : Math.trunc(Number(v)));
  const from = yr(b.from), to = yr(b.to);
  for (const y of [from, to]) if (y !== null && !(y >= 1800 && y <= 2100)) return { why: "years" };
  if (from && to && from > to) return { why: "years" };
  return { limit, from, to };
}

/**
 * A search, lookup, full text or citation chase as a review asks it, checked: its source, a query of 2–500 characters
 * (a chase's, which may have none, 2–300), at most MOST_RESULTS records, a year range of 1800–2100, identifiers by their
 * form (a chase's: 1–MOST_SEEDS OpenAlex works or DOIs, and its direction).  Returns {ok, ask} or {ok: false, why}.
 * @param {any} b
 */
export function checkAsk(b) {
  const action = String(b?.action || "");
  if (action === "search") {
    const source = String(b.source || "");
    if (!SOURCES.includes(source)) return { ok: false, why: "source" };
    const query = text(b.query);
    if (query.length < 2 || query.length > 500) return { ok: false, why: "query" };
    const n = bounds(b);
    if (n.why) return { ok: false, why: n.why };
    return { ok: true, ask: { action, source, query, limit: n.limit, from: n.from, to: n.to } };
  }
  if (action === "citations") {
    const direction = String(b.direction || "");
    if (direction !== "backward" && direction !== "forward") return { ok: false, why: "direction" };
    const given = Array.isArray(b.ids) ? b.ids.map((x) => String(x).trim()) : [];
    if (!given.length || given.length > MOST_SEEDS) return { ok: false, why: "ids" };
    // an OpenAlex work, or a DOI — written into OpenAlex's filter, whose | and , it may not carry
    const ids = given.map((x) => (OPENALEX.test(x) ? x : doiOf(x)));
    if (!ids.every((x) => x && !/[|,]/.test(x))) return { ok: false, why: "ids" };
    const query = text(b.query) || null;
    if (query && (query.length < 2 || query.length > 300)) return { ok: false, why: "query" };
    const n = bounds(b);
    if (n.why) return { ok: false, why: n.why };
    return { ok: true, ask: { action, direction, ids: [...new Set(ids)], query, limit: n.limit, from: n.from, to: n.to } };
  }
  if (action === "lookup") {
    const source = String(b.source || "");
    const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
    if (!ids.length || ids.length > MOST_LOOKUP) return { ok: false, why: "ids" };
    if (source === "pubmed" && ids.every((x) => PMID.test(x))) return { ok: true, ask: { action, source, ids } };
    if (source === "crossref") {
      const dois = ids.map(doiOf);
      if (dois.every(Boolean)) return { ok: true, ask: { action, source, ids: dois } };
    }
    return { ok: false, why: "ids" };
  }
  if (action === "fulltext") {
    const pmcid = String(b.pmcid || "");
    return PMCID.test(pmcid) ? { ok: true, ask: { action, pmcid } } : { ok: false, why: "pmcid" };
  }
  return { ok: false, why: "action" };
}
