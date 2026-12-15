// 小道 · 科研综述 in the site (cloud/site/src/review.js, ./literature.js), through the site's handler (site.js): the console
// a plain object that knows three sessions (two of them one person's, on two devices), each person's allowance object a
// small stand-in that answers as tao_platform::review does — the allowance's own semantics are proven by its Rust
// tests (rust/platform/core/src/review.rs); these prove what the site does with its answers — and the literature
// sources answered from fixtures.  Run: node --test cloud/test/review.test.js

import assert from "node:assert/strict";
import test from "node:test";

import {
  checkAsk, clinicaltrialsRecords, clinicaltrialsURL, designOf, fulltextSections, MOST_SEEDS, openalexCitationsURL, openalexDoisURL, openalexRecords,
  openalexURL, plain, semanticscholarRecords, semanticscholarSearch, SOURCES, uninvert,
} from "../site/src/literature.js";
import { checkConfig, reviewHeaders } from "../site/src/review.js";
import { handle } from "../site/src/site.js";

const PAGE = "https://chat.impf.ai";
const T0 = Date.UTC(2026, 10, 29, 22, 0, 0); // 22:00 UTC: two hours to the day's end
const ALICE = "usr_" + "a".repeat(26);
const BOB = "usr_" + "b".repeat(26);
const TOKEN_A = "A".repeat(43);  // Alice, her laptop
const TOKEN_A2 = "C".repeat(43); // Alice, her phone
const TOKEN_B = "B".repeat(43);
const NAMED = new Map([[TOKEN_A, ALICE], [TOKEN_A2, ALICE], [TOKEN_B, BOB]]);
const FETCH = { Origin: PAGE, "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors", "CF-Connecting-IP": "203.0.113.9", "User-Agent": "Chrome" };
const CONFIG = { topic: "Artificial intelligence-driven drug discovery in traditional Chinese medicine", type: "narrative", language: "en",
  journal: "Journal of Ethnopharmacology", words: 5000, scope: "classical_modern", style: "vancouver", memory: false, verification: true };
const DAY = 86_400_000;

// ------------------------------------------------------------------ the sources' answers
const ESEARCH = { esearchresult: { count: "2", idlist: ["31415926", "27182818"] } };
const ESUMMARY = { result: { uids: ["31415926", "27182818"],
  31415926: { uid: "31415926", pubdate: "2021 Mar 15", source: "J Ethnopharmacol", fulljournalname: "Journal of ethnopharmacology",
    title: "Machine learning for herb-target prediction in traditional Chinese medicine.",
    authors: [{ name: "Zhang L", authtype: "Author" }, { name: "Wang XY", authtype: "Author" }, { name: "TCM AI Group", authtype: "CollectiveName" }],
    volume: "268", issue: "", pages: "113571", lang: ["eng"], pubtype: ["Journal Article", "Review"],
    articleids: [{ idtype: "pubmed", value: "31415926" }, { idtype: "doi", value: "10.1016/j.jep.2020.113571" }, { idtype: "pmc", value: "PMC7777777" }] },
  27182818: { uid: "27182818", pubdate: "2019", source: "Phytomedicine", fulljournalname: "Phytomedicine", title: "A network pharmacology study.",
    authors: [{ name: "Li Y", authtype: "Author" }], volume: "55", issue: "2", pages: "10-19", lang: ["eng"],
    pubtype: ["Journal Article", "Retracted Publication"], articleids: [{ idtype: "doi", value: "10.1016/j.phymed.2019.01.001" }] } } };
const EFETCH = `<?xml version="1.0"?><PubmedArticleSet><PubmedArticle><MedlineCitation Status="MEDLINE"><PMID Version="1">31415926</PMID>
<Article><Abstract><AbstractText Label="BACKGROUND">Herbal medicine &amp; <i>AI</i>.</AbstractText>
<AbstractText Label="RESULTS">The model reached an AUC of 0.91 in 1,204 compounds.</AbstractText></Abstract></Article>
<CommentsCorrectionsList><CommentsCorrections><PMID Version="1">11111111</PMID></CommentsCorrections></CommentsCorrectionsList></MedlineCitation></PubmedArticle>
<PubmedArticle><MedlineCitation><PMID Version="1">27182818</PMID><Article></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>`;
const EUROPEPMC = { resultList: { result: [
  { id: "PMC7777777", source: "PMC", pmid: "31415926", pmcid: "PMC7777777", doi: "10.1016/J.JEP.2020.113571",
    title: "Machine learning for herb-target prediction in traditional Chinese medicine.",
    authorList: { author: [{ fullName: "Zhang L", lastName: "Zhang", initials: "L" }] }, journalInfo: { volume: "268", journal: { title: "Journal of ethnopharmacology" } },
    pubYear: "2021", abstractText: "Herbal medicine and AI <b>together</b>.", pubTypeList: { pubType: ["review-article", "Review", "Journal Article"] },
    isOpenAccess: "Y", inEPMC: "Y" },
  { id: "PPR123", source: "PPR", doi: "10.1101/2024.01.01.123456", title: "A preprint on TCM and AI", pubYear: "2024", isOpenAccess: "Y", inEPMC: "N" },
] } };
const CROSSREF = { message: { items: [
  { DOI: "10.1016/j.jep.2020.113571", title: ["Machine learning for herb-target prediction in traditional Chinese medicine"],
    author: [{ given: "Li", family: "Zhang" }], issued: { "date-parts": [[2021, 3, 15]] }, "container-title": ["Journal of Ethnopharmacology"],
    type: "journal-article", volume: "268", page: "113571" },
  { DOI: "10.1016/j.phymed.2019.01.001", title: ["A network pharmacology study"], issued: { "date-parts": [[2019]] }, type: "journal-article",
    "updated-by": [{ type: "retraction", DOI: "10.1016/j.phymed.2020.153000" }] },
  { DOI: "10.1016/j.phymed.2020.153000", title: ["Retraction notice"], issued: { "date-parts": [[2020]] }, type: "journal-article",
    "update-to": [{ type: "retraction", DOI: "10.1016/j.phymed.2019.01.001" }] },
] } };
const OPENALEX = { results: [{ id: "https://openalex.org/W3000000001", doi: "https://doi.org/10.1016/j.jep.2020.113571",
  display_name: "Machine learning for herb-target prediction", publication_year: 2021, authorships: [{ author: { display_name: "Li Zhang" } }],
  primary_location: { source: { display_name: "Journal of Ethnopharmacology" } }, type: "review",
  ids: { pmid: "https://pubmed.ncbi.nlm.nih.gov/31415926", pmcid: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7777777" }, is_retracted: false,
  abstract_inverted_index: { Herbal: [0], medicine: [1], and: [2], "AI.": [3] } }] };
const FULLTEXT = `<article><front><article-meta><permissions><license license-type="open-access"><license-p>CC BY 4.0</license-p></license>
</permissions></article-meta></front><body><sec><title>Introduction</title><p>TCM <italic>herbs</italic> have long been studied.</p></sec>
<sec><title>Results</title><p>The AUC was 0.91 &#x3C; 0.95.</p><table-wrap><table><tr><td>a table's cell</td></tr></table></table-wrap>
<fig><caption><title>Figure 1</title><p>a figure's caption</p></caption></fig></sec></body><back><ref-list><ref><p>a reference</p></ref></ref-list></back></article>`;
// Semantic Scholar's (paper/search, the fields asked): a meta-analysis with a PMCID, a trial known by its paperId alone, and
// a paper known by nothing
const S2_REVIEW = "96f4887680cd00531f65d58ebf04a2a7b6844d77";
const S2_TRIAL = "78fdd054cc6659f21b969f2cb1e26bce77cac841";
const SEMANTICSCHOLAR = { total: 3, offset: 0, next: 3, data: [
  { paperId: S2_REVIEW, externalIds: { PubMedCentral: "7773012", DOI: "10.3389/FNEUR.2020.576272", CorpusId: 229162598, PubMed: "33391147" },
    title: "Acupuncture vs. Pharmacological Prophylaxis of Migraine: A Systematic Review of Randomized Controlled Trials", venue: "Frontiers in Neurology",
    year: 2020, isOpenAccess: true, openAccessPdf: { url: "https://www.frontiersin.org/articles/10.3389/fneur.2020.576272/pdf", status: "GOLD", license: "CCBY" },
    publicationTypes: ["Review", "MetaAnalysis"], journal: { name: "Frontiers in Neurology", volume: "11" },
    authors: [{ authorId: "1491873163", name: "C. M. Giovanardi" }, { authorId: "3828591", name: "Cinquini" }, { authorId: "1", name: " " }],
    abstract: "Introduction: Migraine is a <i>chronic</i> disorder." },
  { paperId: S2_TRIAL, externalIds: { MAG: "2594696105", CorpusId: 205119790 }, title: "The Long-term Effect of Acupuncture for Migraine Prophylaxis",
    venue: "JAMA Internal Medicine", year: null, isOpenAccess: true, openAccessPdf: { url: "", status: "CLOSED", license: null },
    publicationTypes: ["ClinicalTrial", "JournalArticle"], journal: { pages: "\n          508–515\n        ", volume: "177" }, authors: [], abstract: null },
  { paperId: "not a paper's id", title: "Known by nothing", externalIds: null, publicationTypes: null },
] };
// ClinicalTrials.gov's (API v2 studies, the fields asked): a randomised trial, a non-randomised one with results and no dates
// but its start's month, an observational registry, and a number that is no NCT number
const CLINICALTRIALS = { studies: [
  { protocolSection: {
    identificationModule: { nctId: "NCT04542811", briefTitle: "Acupuncture In Migraine Without Aura Patients",
      officialTitle: "Acupuncture For Preventing Of Attack Frequency And Improving Disability In Migraine Without Aura Patients" },
    statusModule: { overallStatus: "COMPLETED", startDateStruct: { date: "2018-03-01" }, studyFirstPostDateStruct: { date: "2020-09-09" } },
    descriptionModule: { briefSummary: "The investigators aimed to investigate the effect of acupuncture treatment on attack frequency." },
    conditionsModule: { conditions: ["Migraine Without Aura", "Acupuncture"] },
    designModule: { studyType: "INTERVENTIONAL", phases: ["NA"], designInfo: { allocation: "RANDOMIZED" }, enrollmentInfo: { count: 84 } },
    armsInterventionsModule: { interventions: [{ type: "OTHER", name: "Acupuncture" }] } }, hasResults: false },
  { protocolSection: {
    identificationModule: { nctId: "NCT03942185", briefTitle: "Chinese Herbal Medicine for Psoriasis Vulgaris: a Real World Study" },
    statusModule: { overallStatus: "UNKNOWN", startDateStruct: { date: "2019-06" } },
    designModule: { studyType: "INTERVENTIONAL", phases: ["PHASE2"], designInfo: { allocation: "NON_RANDOMIZED" } },
    armsInterventionsModule: { interventions: [{ name: "Oral Chinese Herbal Medicine" }, { name: "  " }] } }, hasResults: true },
  { protocolSection: {
    identificationModule: { nctId: "NCT02376777", briefTitle: "A Registry of Anticoagulation in Atrial Fibrillation" },
    statusModule: { overallStatus: "COMPLETED", startDateStruct: { date: "2014" }, studyFirstPostDateStruct: { date: "2015-03-02" } },
    conditionsModule: { conditions: ["Embolism and Thrombosis"] },
    designModule: { studyType: "OBSERVATIONAL", enrollmentInfo: { count: 4162 } } } },
  { protocolSection: { identificationModule: { nctId: "NCT123", briefTitle: "No registration's number" } } },
] };
// OpenAlex's works by their DOIs (a chase's seeds), and what a chase finds — its PMCIDs as OpenAlex writes them now, digits alone
const OA_BY_DOI = { "10.1001/jamainternmed.2016.9378": "W2594696105", "10.3389/fneur.2020.576272": "W3113279005" };
const OA_CHASED = { results: [{ id: "https://openalex.org/W3013580565", doi: "https://doi.org/10.1136/bmj.m697",
  display_name: "Manual acupuncture versus sham acupuncture and usual care for prophylaxis of episodic migraine without aura", publication_year: 2020,
  authorships: [{ author: { display_name: "Lu Liu" } }, { author: { display_name: "Cun-Zhi Liu" } }], primary_location: { source: { display_name: "BMJ" } },
  type: "article", ids: { openalex: "https://openalex.org/W3013580565", doi: "https://doi.org/10.1136/bmj.m697", pmid: "https://pubmed.ncbi.nlm.nih.gov/32213509",
    pmcid: "https://www.ncbi.nlm.nih.gov/pmc/articles/7249245" }, is_retracted: false, abstract_inverted_index: { To: [0], assess: [1], "acupuncture.": [2] } }] };

/** The sources, answered from the fixtures; every request kept (its URL and options).  `fail`: a host that fails. */
function sources({ fail = null, redirect = null } = {}) {
  const asked = [];
  const fetchFn = async (url, init) => {
    asked.push({ url: new URL(url), init });
    const u = new URL(url);
    if (fail && u.hostname === fail) return new Response("down", { status: 503 });
    if (redirect && u.hostname === redirect) return new Response(null, { status: 302, headers: { Location: "http://169.254.169.254/" } });
    const body = (data) => new Response(typeof data === "string" ? data : JSON.stringify(data), { status: 200 });
    if (u.hostname === "eutils.ncbi.nlm.nih.gov") {
      if (u.pathname.endsWith("esearch.fcgi")) return body(ESEARCH);
      if (u.pathname.endsWith("esummary.fcgi")) return body(ESUMMARY);
      if (u.pathname.endsWith("efetch.fcgi")) return body(EFETCH);
    }
    if (u.hostname === "www.ebi.ac.uk") return u.pathname.endsWith("/fullTextXML") ? body(FULLTEXT) : body(EUROPEPMC);
    if (u.hostname === "api.crossref.org") {
      if (u.pathname === "/works") return body(CROSSREF);
      const doi = decodeURIComponent(u.pathname.slice("/works/".length));
      const item = CROSSREF.message.items.find((x) => x.DOI === doi);
      return item ? body({ message: item }) : new Response("not found", { status: 404 });
    }
    if (u.hostname === "api.openalex.org") {
      // the works of the DOIs it knows; a chase's; a search's
      const filter = u.searchParams.get("filter") || "";
      if (filter.startsWith("doi:")) {
        const known = filter.slice("doi:".length).split("|").filter((d) => OA_BY_DOI[d]);
        return body({ results: known.map((d) => ({ id: `https://openalex.org/${OA_BY_DOI[d]}`, doi: `https://doi.org/${d}` })) });
      }
      if (/^(cites|cited_by):/.test(filter)) return body(OA_CHASED);
      return body(OPENALEX);
    }
    if (u.hostname === "api.semanticscholar.org") return body(SEMANTICSCHOLAR);
    if (u.hostname === "clinicaltrials.gov") return body(CLINICALTRIALS);
    return new Response("no such host here", { status: 599 });
  };
  return { asked, fetchFn };
}

// ------------------------------------------------------------------ a person's allowance object, as it answers
/** Answers as tao_platform::review does (its Rust tests are the authority): one a day, one at a time, the same request
 * the same review, a spend counted before it is spent and, past a bound, refused whole.  What it fetches and its
 * revisions are bounded; its model's tokens only counted (ADR 0054). */
function allowance({ limit = 1, window = 30 * 60_000, budget = { candidates: 300, tool_calls: 100, fulltexts: 30, revisions: 2 },
  enabled = true } = {}) {
  const PARTS = ["input_tokens", "output_tokens", "tool_calls", "candidates", "fulltexts", "revisions"];
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const reset = (t) => t - (t % DAY) + DAY;
  // one object a person: its own reviews, calls and log
  return (now) => {
    const reviews = new Map();
    const calls = new Set();
    const log = [];
    return {
    log,
    reviews,
    async fetch(url, init) {
      const op = new URL(url).pathname.slice(1);
      const b = JSON.parse(init.body);
      log.push([op, b]);
      const t = now();
      const used = [...reviews.values()].filter((r) => r.day === day(t) && r.state !== "released").length;
      const quota = { tier: "standard", limit, used, remaining: Math.max(0, limit - used), timezone: "UTC",
        reset_at: `${day(reset(t))}T00:00:00Z`, reset: reset(t) / 1000, enabled };
      const refuse = (status, code, message, retry) => Response.json({ refused: { status, type: "x", code, message, retry }, quota });
      const shown = (r) => ({ id: r.id, state: r.state === "admitted" ? (r.until > t ? "running" : "unfinished") : r.state, day: r.day, spent: { ...r.spent } });
      if (op === "review_list") return Response.json({ quota, reviews: [...reviews.values()].filter((r) => !r.hidden).map(shown) });
      if (op === "review_admit") {
        if (!enabled) return refuse(503, "taot_review_disabled", "scientific review generation is not available yet");
        const seen = [...reviews.values()].find((r) => r.idem === b.idem);
        if (seen) return seen.hash === b.request_hash ? Response.json({ review: shown(seen), replayed: true, quota })
          : refuse(422, "idempotency_conflict", "this Idempotency-Key was used for another review");
        if ([...reviews.values()].some((r) => r.state === "admitted" && r.until > t)) return refuse(429, "taot_review_concurrency", "one at a time", 60);
        if (used >= limit) return refuse(429, "taot_review_daily_limit_exceeded", "Your daily scientific review generation allowance has been used.", Math.ceil((reset(t) - t) / 1000));
        const r = { id: b.review_id, idem: b.idem, hash: b.request_hash, day: day(t), state: "admitted", until: t + window, summary: JSON.parse(b.summary),
          spent: { input_tokens: 0, output_tokens: 0, tool_calls: 0, candidates: 0, fulltexts: 0, revisions: 0 } };
        reviews.set(r.id, r);
        return Response.json({ review: shown(r), replayed: false, quota: { ...quota, used: used + 1, remaining: Math.max(0, limit - used - 1) } });
      }
      const r = reviews.get(b.review_id);
      if (op === "review_spend") {
        if (!r) return refuse(404, "taot_review_not_found", "no such review");
        if (b.call_id && calls.has(`${r.id}:${b.call_id}`)) return Response.json({ review: shown(r), repeat: true });
        if (r.state !== "admitted") return refuse(409, "taot_review_ended", "this review has ended");
        const fetches = (b.tool_calls || 0) + (b.candidates || 0) + (b.fulltexts || 0) > 0;
        if (fetches && r.until <= t) return refuse(409, "taot_review_window_closed", "this review's time to search the literature has passed");
        for (const k of Object.keys(budget)) if ((b[k] || 0) > 0 && r.spent[k] + b[k] > budget[k]) return refuse(429, "taot_review_budget_exhausted", `budget of ${k}`);
        for (const k of PARTS) r.spent[k] += b[k] || 0;
        if (b.call_id) calls.add(`${r.id}:${b.call_id}`);
        return Response.json({ review: shown(r), repeat: false });
      }
      if (op === "review_status") return Response.json({ review: r ? shown(r) : null });
      if (op === "review_finish" || op === "review_cancel") {
        const ok = Boolean(r && r.state === "admitted");
        if (ok) Object.assign(r, { state: op === "review_cancel" ? "cancelled" : b.outcome, stage: b.stage });
        return Response.json(op === "review_cancel" ? { cancelled: ok } : { finished: ok });
      }
      if (op === "review_hide") { if (r) r.hidden = true; return Response.json({ hidden: Boolean(r) }); }
      return Response.json({ refused: { status: 404, code: "op", message: "no such operation" } });
    },
    };
  };
}

function site({ quota = allowance(), bound = true, broken = false, gateway, env: extra = {} } = {}) {
  const env = {
    ASSETS: { fetch: async () => new Response("<!doctype html>", { headers: { "Content-Type": "text/html; charset=utf-8" } }) },
    CONSOLE: {
      fetch: async (request) => {
        const token = /(?:^|; )__Host-tcs=([^;]*)/.exec(request.headers.get("Cookie") || "")?.[1];
        const user = NAMED.get(token);
        return user ? Response.json({ user }) : Response.json({ error: "session" }, { status: 401 });
      },
    },
    ...extra,
  };
  let t = T0;
  const objects = new Map();
  const named = [];
  const src = gateway || sources();
  const deps = {
    now: () => t,
    sessions: new Map(),
    userData: () => { throw new Error("no conversations here"); },
    userQuota: bound ? (user) => {
      named.push(user);
      if (broken) return { fetch: async () => { throw new Error("object unreachable"); } };
      if (!objects.has(user)) objects.set(user, quota(() => t));
      return objects.get(user);
    } : null,
    fetch: src.fetchFn,
  };
  const call = async (token, path, { method = "GET", body, idem, user } = {}) => {
    const headers = { ...FETCH, ...(token ? { Cookie: `__Host-tcs=${token}` } : {}) };
    const who = user ?? NAMED.get(token);
    if (who) headers["X-Tao-User"] = who;
    if (idem) headers["Idempotency-Key"] = idem;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const request = new Request(`${PAGE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const res = await handle(request, env, deps);
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, headers: res.headers, data };
  };
  return { call, objects, named, asked: src.asked, at: (ms) => { t = ms; }, now: () => t };
}

const admit = (s, token = TOKEN_A, idem = "click-1", config = CONFIG) => s.call(token, "/api/me/reviews", { method: "POST", idem, body: { config } });

// ------------------------------------------------------------------ the admission
test("a review is a signed-in person's, counted by the allowance object their verified session names", async () => {
  const s = site();
  assert.equal((await s.call(null, "/api/me/reviews")).status, 401);
  // the page means another person than its session's: refused before anything is asked
  assert.equal((await s.call(TOKEN_A, "/api/me/reviews", { user: BOB })).status, 409);
  const r = await s.call(TOKEN_A, "/api/me/reviews");
  assert.equal(r.status, 200);
  assert.deepEqual([r.data.quota.limit, r.data.quota.remaining, r.data.reviews], [1, 1, []]);
  assert.deepEqual([r.headers.get("X-Taot-Review-Limit"), r.headers.get("X-Taot-Review-Remaining")], ["1", "1"]);
  assert.equal(r.headers.get("X-Taot-Review-Reset"), String((T0 - (T0 % DAY) + DAY) / 1000));
  assert.deepEqual(s.named, [ALICE], "the object named only by the verified id");
});

test("one review a UTC day: the second is refused 429 with the day's allowance, from any device of the person's", async () => {
  const s = site();
  const first = await admit(s);
  assert.equal(first.status, 201);
  assert.match(first.data.review.id, /^rv_[a-z0-9]{24}$/);
  assert.equal(first.headers.get("X-Taot-Review-Remaining"), "0");
  // the same click again (the answer was lost): the same review, nothing counted
  const again = await admit(s);
  assert.deepEqual([again.status, again.data.review.id, again.data.replayed], [200, first.data.review.id, true]);
  // the same key with another configuration: refused, not a second review
  assert.equal((await admit(s, TOKEN_A, "click-1", { ...CONFIG, words: 3000 })).data.error.code, "idempotency_conflict");
  // Alice's first review ends; a second on her phone is refused — her one object, her one count
  await s.call(TOKEN_A, `/api/me/reviews/${first.data.review.id}/finish`, { method: "POST", body: { outcome: "succeeded", stage: "assembly" } });
  const second = await admit(s, TOKEN_A2, "click-2");
  assert.equal(second.status, 429);
  assert.deepEqual(second.data, { error: { code: "taot_review_daily_limit_exceeded", message: "Your daily scientific review generation allowance has been used.",
    limit: 1, used: 1, remaining: 0, timezone: "UTC", reset_at: "2026-11-30T00:00:00Z" } });
  assert.deepEqual(["X-Taot-Review-Limit", "X-Taot-Review-Remaining", "X-Taot-Review-Reset", "Retry-After"].map((h) => second.headers.get(h)),
    ["1", "0", String(Date.UTC(2026, 10, 30) / 1000), String(2 * 3600)]);
  // Bob has his own
  assert.equal((await admit(s, TOKEN_B, "click-1")).status, 201);
  // past midnight UTC, Alice may begin another
  s.at(Date.UTC(2026, 10, 30, 0, 1));
  assert.equal((await admit(s, TOKEN_A2, "click-3")).status, 201);
});

test("an admission needs its key and a configuration whose verification is on; a broken or absent allowance admits nothing", async () => {
  const s = site();
  assert.equal((await s.call(TOKEN_A, "/api/me/reviews", { method: "POST", body: { config: CONFIG } })).data.error.code, "idempotency_key_required");
  for (const bad of [{ ...CONFIG, verification: false }, { ...CONFIG, type: "meta_analysis" }, { ...CONFIG, topic: "AI" }, { ...CONFIG, style: "chicago" },
    { ...CONFIG, language: "xx" }, { ...CONFIG, words: 10 }, { ...CONFIG, journal: "J".repeat(121) }]) {
    const r = await admit(s, TOKEN_A, `k-${Math.random()}`, bad);
    assert.deepEqual([r.status, r.data.error.code], [400, "taot_review_config"], JSON.stringify(bad).slice(0, 80));
  }
  assert.equal([...s.objects.values()][0]?.log.filter(([op]) => op === "review_admit").length ?? 0, 0, "nothing asked of the allowance");
  // no binding, or an object that cannot be asked: 503, nothing admitted
  for (const opts of [{ bound: false }, { broken: true }]) {
    const r = await admit(site(opts));
    assert.deepEqual([r.status, r.data.error.code, r.headers.get("Retry-After")], [503, "taot_review_unavailable", "10"]);
  }
  // reviews off (the API Worker's TAOT_REVIEW_ENABLED): the object says so, and the site passes it on
  const off = await admit(site({ quota: allowance({ enabled: false }) }));
  assert.deepEqual([off.status, off.data.error.code], [503, "taot_review_disabled"]);
  assert.equal(checkConfig({ ...CONFIG, topic: "  " + CONFIG.topic + "\n" }).config.topic, CONFIG.topic);
  assert.deepEqual(reviewHeaders(null), {});
});

// ------------------------------------------------------------------ the literature gateway
const search = (s, id, extra = {}) => s.call(TOKEN_A, `/api/me/reviews/${id}/literature`, { method: "POST",
  body: { call_id: "search-1", action: "search", source: "pubmed", query: "traditional Chinese medicine AND machine learning", limit: 20, ...extra } });

test("the gateway spends the review's budget before it fetches, then reads PubMed into evidence records with nothing invented", async () => {
  const s = site();
  const id = (await admit(s)).data.review.id;
  const r = await search(s, id, { from: 2015, to: 2026 });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.spent.tool_calls, 1);
  assert.equal(r.data.spent.candidates, 20, "the limit asked for is spent, before the answer");
  const [a, b] = r.data.records;
  assert.deepEqual([a.ref, a.identifiers], ["pmid:31415926", { doi: "10.1016/j.jep.2020.113571", pmid: "31415926", pmcid: "PMC7777777", openalex: null, s2: null, nct: null }]);
  assert.equal("registration" in a, false, "a registration's fields are a registration's only");
  assert.deepEqual(a.authors, [{ family: "Zhang", given: "L" }, { family: "Wang", given: "XY" }], "a group is no author");
  assert.equal(a.abstract, "BACKGROUND: Herbal medicine & AI . RESULTS: The model reached an AUC of 0.91 in 1,204 compounds.");
  assert.deepEqual([a.publication_year, a.journal, a.study_design, a.source_type, a.metadata_verified, a.retraction_status],
    [2021, "Journal of ethnopharmacology", "review", "review", true, "none_reported"]);
  assert.deepEqual([b.abstract, b.retraction_status, b.identifiers.pmcid], [null, "retracted", null], "no abstract: null, not made up");
  assert.equal(a.provenance.source, "pubmed");
  // only PubMed's host was asked, never following a redirect
  assert.deepEqual([...new Set(s.asked.map((x) => x.url.hostname))], ["eutils.ncbi.nlm.nih.gov"]);
  assert.ok(s.asked.every((x) => x.init.redirect === "manual" && x.init.signal));
  const esearch = s.asked[0].url;
  assert.deepEqual([esearch.searchParams.get("retmax"), esearch.searchParams.get("mindate"), esearch.searchParams.get("maxdate")], ["20", "2015", "2026"]);
  // the same call again (a resumed page): told so, nothing spent again
  const again = await search(s, id);
  assert.deepEqual([again.data.repeat, again.data.spent.candidates], [true, 20]);
});

test("Europe PMC, Crossref, OpenAlex and a full text, each read into the same record", async () => {
  const s = site();
  const id = (await admit(s)).data.review.id;
  const ask = (body) => s.call(TOKEN_A, `/api/me/reviews/${id}/literature`, { method: "POST", body });
  const epmc = await ask({ call_id: "e1", action: "search", source: "europepmc", query: "herb target prediction", limit: 10 });
  const [x, pre] = epmc.data.records;
  assert.deepEqual([x.identifiers.doi, x.full_text_available, x.metadata_verified, x.abstract], ["10.1016/j.jep.2020.113571", true, false, "Herbal medicine and AI together ."]);
  assert.deepEqual([pre.source_type, pre.full_text_available, pre.ref], ["preprint", false, "doi:10.1101/2024.01.01.123456"]);
  const cr = await ask({ call_id: "c1", action: "search", source: "crossref", query: "herb target prediction", limit: 10 });
  assert.deepEqual(cr.data.records.map((r) => [r.retraction_status, r.source_type, r.study_design]),
    [["none_reported", "journal_article", null], ["retracted", "journal_article", null], ["none_reported", "retraction_notice", null]]);
  assert.equal(cr.data.records[1].authors.length, 0, "no authors given: none");
  const look = await ask({ call_id: "c2", action: "lookup", source: "crossref", ids: ["https://doi.org/10.1016/J.JEP.2020.113571", "10.1016/j.phymed.2019.01.001"] });
  assert.deepEqual(look.data.records.map((r) => r.identifiers.doi), ["10.1016/j.jep.2020.113571", "10.1016/j.phymed.2019.01.001"]);
  assert.deepEqual([cr.data.spent.candidates, look.data.spent.candidates, look.data.spent.tool_calls], [20, 20, 3], "a lookup brings no candidates");
  const oa = await ask({ call_id: "o1", action: "search", source: "openalex", query: "herb target prediction", limit: 5 });
  assert.deepEqual([oa.data.records[0].identifiers.openalex, oa.data.records[0].abstract, oa.data.records[0].authors[0]],
    ["W3000000001", "Herbal medicine and AI.", { family: "Zhang", given: "Li" }]);
  const full = await ask({ call_id: "f1", action: "fulltext", pmcid: "PMC7777777" });
  assert.deepEqual(full.data.fulltext.sections, [{ title: "Introduction", text: "TCM herbs have long been studied." }, { title: "Results", text: "The AUC was 0.91 < 0.95." }],
    "figures, tables and references aside");
  assert.equal(full.data.fulltext.license, "CC BY 4.0");
  assert.equal(full.data.spent.fulltexts, 1);
  assert.deepEqual([...new Set(s.asked.map((a) => a.url.hostname))].sort(), ["api.crossref.org", "api.openalex.org", "www.ebi.ac.uk"]);
});

test("what the gateway refuses it fetches nothing for: past the budget, past the window, ended, malformed, switched off", async () => {
  const s = site({ quota: allowance({ budget: { candidates: 30, tool_calls: 100, fulltexts: 1, revisions: 2 } }) });
  const id = (await admit(s)).data.review.id;
  assert.equal((await search(s, id, { call_id: "s1", limit: 20 })).status, 200);
  const before = s.asked.length;
  const over = await search(s, id, { call_id: "s2", limit: 20 });
  assert.deepEqual([over.status, over.data.error.code], [429, "taot_review_budget_exhausted"]);
  for (const bad of [{ source: "scholar" }, { query: "x" }, { limit: 51 }, { from: 1700 }, { from: 2020, to: 2010 }, { call_id: "../x" }, { action: "browse" }]) {
    const r = await search(s, id, { call_id: "s3", ...bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
  for (const ids of [["1".repeat(10)], ["10.1000"], Array.from({ length: 21 }, (_, i) => String(i + 1))]) {
    const r = await s.call(TOKEN_A, `/api/me/reviews/${id}/literature`, { method: "POST", body: { call_id: "l1", action: "lookup", source: "pubmed", ids } });
    assert.equal(r.status, 400);
  }
  assert.equal((await s.call(TOKEN_A, `/api/me/reviews/${id}/literature`, { method: "POST", body: { call_id: "f9", action: "fulltext", pmcid: "../../etc" } })).status, 400);
  // the window passed: no more literature for it
  s.at(T0 + 31 * 60_000);
  const late = await search(s, id, { call_id: "s4", limit: 5 });
  assert.deepEqual([late.status, late.data.error.code], [409, "taot_review_window_closed"]);
  assert.equal(s.asked.length, before, "nothing fetched for any of them");
  // another person's review id is not theirs to search with
  const bob = await s.call(TOKEN_B, `/api/me/reviews/${id}/literature`, { method: "POST", body: { call_id: "b1", action: "search", source: "pubmed", query: "tcm", limit: 5 } });
  assert.deepEqual([bob.status, bob.data.error.code], [404, "taot_review_not_found"]);
  // the gateway switched off (the site's TAOT_REVIEW_GATEWAY): nothing asked
  const off = site({ env: { TAOT_REVIEW_GATEWAY: "off" } });
  const offId = (await admit(off)).data.review.id;
  assert.equal((await search(off, offId)).data.error.code, "taot_review_gateway_off");
  assert.equal(off.asked.length, 0);
});

test("a source that fails, or answers with a redirect, is an error — the redirect never followed — and the call stays counted", async () => {
  for (const opts of [{ fail: "eutils.ncbi.nlm.nih.gov" }, { redirect: "eutils.ncbi.nlm.nih.gov" }]) {
    const src = sources(opts);
    const s = site({ gateway: src });
    const id = (await admit(s)).data.review.id;
    const r = await search(s, id);
    assert.deepEqual([r.status, r.data.error.code, r.data.spent.tool_calls], [502, "taot_review_upstream", 1]);
    assert.ok(src.asked.every((a) => a.url.hostname === "eutils.ncbi.nlm.nih.gov"), "the redirect's address was never asked");
  }
});

test("Semantic Scholar and ClinicalTrials.gov, each read into the same record — a registration with its own fields — what neither said null", async () => {
  const s = site({ env: { S2_API_KEY: "s2-site-key-0123456789abcdef" } });
  const id = (await admit(s)).data.review.id;
  const ask = (body) => s.call(TOKEN_A, `/api/me/reviews/${id}/literature`, { method: "POST", body });
  const at = new Date(T0).toISOString();
  const s2 = await ask({ call_id: "s2-1", action: "search", source: "semanticscholar", query: "acupuncture-migraine prophylaxis", limit: 10, from: 2015 });
  assert.equal(s2.status, 200);
  assert.equal(s2.data.records.length, 2, "a paper known by nothing is no record");
  const [review, trial] = s2.data.records;
  assert.deepEqual([review.ref, review.identifiers], ["pmid:33391147",
    { doi: "10.3389/fneur.2020.576272", pmid: "33391147", pmcid: "PMC7773012", openalex: null, s2: S2_REVIEW, nct: null }]);
  assert.deepEqual(review.authors, [{ family: "Giovanardi", given: "C. M." }, { family: "Cinquini", given: null }]);
  assert.deepEqual([review.source_type, review.study_design, review.full_text_available, review.metadata_verified, review.retraction_status],
    ["review", "meta_analysis", true, false, "unchecked"]);
  assert.deepEqual([review.journal, review.volume, review.abstract, review.publication_types],
    ["Frontiers in Neurology", "11", "Introduction: Migraine is a chronic disorder.", ["Review", "MetaAnalysis"]]);
  assert.deepEqual(review.source_locations, [{ source: "semanticscholar", url: `https://www.semanticscholar.org/paper/${S2_REVIEW}` }]);
  assert.deepEqual(review.provenance, { source: "semanticscholar", retrieved_at: at, query: "acupuncture-migraine prophylaxis" });
  assert.deepEqual([trial.ref, trial.identifiers.doi, trial.identifiers.pmid, trial.publication_year, trial.abstract], [`s2:${S2_TRIAL}`, null, null, null, null],
    "what Semantic Scholar did not say: null");
  assert.deepEqual([trial.source_type, trial.study_design, trial.journal, trial.volume, trial.pages, trial.full_text_available],
    ["clinical_trial", "clinical_trial", "JAMA Internal Medicine", "177", "508–515", false], "open access, but no PMCID: no full text to read");
  assert.equal(s.asked[0].init.headers["x-api-key"], "s2-site-key-0123456789abcdef", "the site's key, in the header its API reads");
  assert.deepEqual([s.asked[0].url.searchParams.get("year"), s.asked[0].url.searchParams.get("limit")], ["2015-", "10"]);

  const ct = await ask({ call_id: "ct-1", action: "search", source: "clinicaltrials", query: "acupuncture AND migraine", limit: 20, from: 2010, to: 2024 });
  assert.equal(ct.status, 200);
  assert.equal(ct.data.records.length, 3, "a number that is no NCT number is no record");
  const [rct, open, registry] = ct.data.records;
  assert.deepEqual(rct, {
    ref: "nct:NCT04542811", source_type: "trial_registration",
    identifiers: { doi: null, pmid: null, pmcid: null, openalex: null, s2: null, nct: "NCT04542811" },
    title: "Acupuncture For Preventing Of Attack Frequency And Improving Disability In Migraine Without Aura Patients",
    authors: [], publication_year: 2020, journal: "ClinicalTrials.gov", volume: null, issue: null, pages: null,
    abstract: "The investigators aimed to investigate the effect of acupuncture treatment on attack frequency.", language: null,
    publication_types: ["INTERVENTIONAL"], study_design: "randomized_controlled_trial", full_text_available: false,
    metadata_verified: true, retraction_status: "not_applicable",
    registration: { status: "COMPLETED", phases: ["NA"], enrollment: 84, allocation: "RANDOMIZED", conditions: ["Migraine Without Aura", "Acupuncture"],
      interventions: ["Acupuncture"], has_results: false, start: "2018-03" },
    source_locations: [{ source: "clinicaltrials", url: "https://clinicaltrials.gov/study/NCT04542811" }],
    provenance: { source: "clinicaltrials", retrieved_at: at, query: "acupuncture AND migraine" },
  });
  assert.deepEqual([open.title, open.publication_year, open.abstract, open.study_design], ["Chinese Herbal Medicine for Psoriasis Vulgaris: a Real World Study", 2019, null,
    "clinical_trial"], "no first posting: the year of its start");
  assert.deepEqual(open.registration, { status: "UNKNOWN", phases: ["PHASE2"], enrollment: null, allocation: "NON_RANDOMIZED", conditions: [],
    interventions: ["Oral Chinese Herbal Medicine"], has_results: true, start: "2019-06" }, "no enrollment given: null, not guessed");
  assert.deepEqual([registry.study_design, registry.publication_year, registry.publication_types], ["observational", 2015, ["OBSERVATIONAL"]]);
  assert.deepEqual(registry.registration, { status: "COMPLETED", phases: [], enrollment: 4162, allocation: null, conditions: ["Embolism and Thrombosis"],
    interventions: [], has_results: false, start: "2014" });
  const studies = s.asked[1];
  assert.equal(studies.init.headers["x-api-key"], undefined, "Semantic Scholar's key goes to Semantic Scholar only");
  assert.deepEqual(["query.term", "pageSize", "filter.advanced", "sort"].map((k) => studies.url.searchParams.get(k)),
    ["acupuncture AND migraine", "20", "AREA[StartDate]RANGE[2010-01-01,2024-12-31]", "@relevance"]);
  assert.deepEqual([...new Set(s.asked.map((a) => a.url.hostname))], ["api.semanticscholar.org", "clinicaltrials.gov"]);
  assert.deepEqual([ct.data.spent.tool_calls, ct.data.spent.candidates], [2, 30], "each a search: its limit spent");
});

test("the new sources' URLs, built from the ask alone: its words encoded, its limit, its years in each source's own syntax", () => {
  const ask = { query: "AI-driven drug discovery & TCM; pageSize=1000", limit: 7, from: 2015, to: 2020 };
  const { url, headers } = semanticscholarSearch(ask);
  assert.equal(`${url.origin}${url.pathname}`, "https://api.semanticscholar.org/graph/v1/paper/search");
  assert.deepEqual([...url.searchParams.keys()], ["query", "limit", "fields", "year"], "a query's words are no parameters");
  assert.match(url.search, /^\?query=AI\+driven\+drug\+discovery\+%26\+TCM%3B\+pageSize%3D1000&limit=7&/);
  assert.deepEqual([url.searchParams.get("query"), url.searchParams.get("year")], ["AI driven drug discovery & TCM; pageSize=1000", "2015-2020"],
    "a hyphenated term, which its search finds nothing for, spaced");
  assert.equal(url.searchParams.get("fields"), "paperId,title,abstract,year,authors,venue,journal,externalIds,publicationTypes,isOpenAccess,openAccessPdf");
  assert.equal(semanticscholarSearch({ ...ask, to: null }).url.searchParams.get("year"), "2015-");
  assert.equal(semanticscholarSearch({ ...ask, from: null }).url.searchParams.get("year"), "-2020");
  assert.equal(semanticscholarSearch({ ...ask, from: null, to: null }).url.searchParams.has("year"), false);
  // the site's key only when it has one, and only one a header can carry
  assert.deepEqual(headers, {});
  assert.deepEqual(semanticscholarSearch(ask, { apiKey: "" }).headers, {});
  assert.deepEqual(semanticscholarSearch(ask, { apiKey: " key-0123456789 " }).headers, { "x-api-key": "key-0123456789" });
  assert.deepEqual(semanticscholarSearch(ask, { apiKey: "key\r\nX-Other: 1" }).headers, {});

  const ct = clinicaltrialsURL(ask);
  assert.equal(`${ct.origin}${ct.pathname}`, "https://clinicaltrials.gov/api/v2/studies");
  assert.deepEqual([...ct.searchParams.keys()], ["query.term", "pageSize", "format", "filter.advanced", "fields", "sort"]);
  assert.deepEqual(["query.term", "pageSize", "format", "filter.advanced", "sort"].map((k) => ct.searchParams.get(k)),
    ["AI-driven drug discovery & TCM; pageSize=1000", "7", "json", "AREA[StartDate]RANGE[2015-01-01,2020-12-31]", "@relevance"]);
  assert.match(ct.search, /filter\.advanced=AREA%5BStartDate%5DRANGE%5B2015-01-01%2C2020-12-31%5D/);
  assert.deepEqual(ct.searchParams.get("fields").split(","), ["NCTId", "BriefTitle", "OfficialTitle", "BriefSummary", "OverallStatus", "StartDate",
    "StudyFirstPostDate", "StudyType", "Phase", "DesignAllocation", "EnrollmentCount", "Condition", "InterventionName", "HasResults"], "what the record reads, and no more");
  assert.equal(clinicaltrialsURL({ ...ask, to: null }).searchParams.get("filter.advanced"), "AREA[StartDate]RANGE[2015-01-01,MAX]");
  assert.equal(clinicaltrialsURL({ ...ask, from: null }).searchParams.get("filter.advanced"), "AREA[StartDate]RANGE[MIN,2020-12-31]");
  assert.equal(clinicaltrialsURL({ ...ask, from: null, to: null }).searchParams.has("filter.advanced"), false);

  // a chase: the DOIs' works found in one request; then the seeds' references, or the works citing them, selected as a search's
  const dois = openalexDoisURL(["10.1001/jamainternmed.2016.9378", "10.3389/fneur.2020.576272"]);
  assert.deepEqual([`${dois.origin}${dois.pathname}`, dois.searchParams.get("filter"), dois.searchParams.get("select"), dois.searchParams.get("per-page")],
    ["https://api.openalex.org/works", "doi:10.1001/jamainternmed.2016.9378|10.3389/fneur.2020.576272", "id,doi", "25"]);
  const back = openalexCitationsURL({ direction: "backward", seeds: ["W2594696105", "W3113279005"], query: null, limit: 9, from: null, to: null });
  assert.deepEqual([back.searchParams.get("filter"), back.searchParams.has("search"), back.searchParams.get("per-page")],
    ["cited_by:W2594696105|W3113279005", false, "9"]);
  assert.equal(back.searchParams.get("select"), openalexURL(ask).searchParams.get("select"));
  const fwd = openalexCitationsURL({ direction: "forward", seeds: ["W2594696105"], query: "herb & needle", limit: 50, from: 2010, to: 2020 });
  assert.deepEqual([fwd.searchParams.get("filter"), fwd.searchParams.get("search"), fwd.searchParams.get("per-page")],
    ["cites:W2594696105,from_publication_date:2010-01-01,to_publication_date:2020-12-31", "herb & needle", "50"]);
  assert.match(fwd.search, /search=herb\+%26\+needle&/);
});

test("a citation chase: its seeds' DOIs found in one request, then their references or the works citing them in one more — spent once, first", async () => {
  // the allowance's operations and the sources' requests, in the order they happened
  const events = [];
  const src = sources();
  const gateway = { asked: src.asked, fetchFn: (url, init) => { events.push(`fetch ${new URL(url).hostname}`); return src.fetchFn(url, init); } };
  const base = allowance();
  const quota = (now) => {
    const o = base(now);
    return { ...o, fetch: (url, init) => { events.push(new URL(url).pathname.slice(1)); return o.fetch(url, init); } };
  };
  const s = site({ quota, gateway });
  const id = (await admit(s)).data.review.id;
  const chase = (body) => s.call(TOKEN_A, `/api/me/reviews/${id}/literature`, { method: "POST", body: { call_id: "chase-1", action: "citations", ...body } });
  const backward = { direction: "backward", ids: ["https://doi.org/10.1001/JAMAINTERNMED.2016.9378", "W3113279005"], query: "migraine", limit: 10, from: 2015, to: 2024 };
  const back = await chase(backward);
  assert.equal(back.status, 200);
  assert.deepEqual(events, ["review_admit", "review_spend", "fetch api.openalex.org", "fetch api.openalex.org"], "spent once, before anything is fetched");
  assert.deepEqual(s.objects.get(ALICE).log.filter(([op]) => op === "review_spend").map(([, b]) => b),
    [{ review_id: id, call_id: "chase-1", tool_calls: 1, candidates: 10 }], "a chase is a search: its limit spent");
  const [found, chased] = s.asked.map((a) => a.url);
  assert.deepEqual([found.searchParams.get("filter"), found.searchParams.get("select"), found.searchParams.get("per-page")],
    ["doi:10.1001/jamainternmed.2016.9378", "id,doi", "25"], "only the seeds given by DOI looked for, in one request");
  assert.deepEqual([chased.searchParams.get("filter"), chased.searchParams.get("search"), chased.searchParams.get("per-page")],
    ["cited_by:W3113279005|W2594696105,from_publication_date:2015-01-01,to_publication_date:2024-12-31", "migraine", "10"]);
  assert.deepEqual([back.data.spent.tool_calls, back.data.spent.candidates, back.data.repeat], [1, 10, false]);
  const [r] = back.data.records;
  assert.deepEqual([r.ref, r.identifiers.openalex, r.identifiers.pmcid, r.abstract, r.authors[1], r.retraction_status],
    ["pmid:32213509", "W3013580565", "PMC7249245", "To assess acupuncture.", { family: "Liu", given: "Cun-Zhi" }, "none_reported"]);
  assert.deepEqual(r.provenance, { source: "openalex", retrieved_at: new Date(T0).toISOString(), citations: "backward", query: "migraine" });
  // the same call again (a resumed page): told so, nothing spent again
  const again = await chase(backward);
  assert.deepEqual([again.status, again.data.repeat, again.data.spent.tool_calls, again.data.spent.candidates], [200, true, 1, 10]);
  // forward from an OpenAlex work: no DOI to find, one request, no topic
  let asked = s.asked.length;
  const fwd = await chase({ call_id: "chase-2", direction: "forward", ids: ["W2594696105"], limit: 5 });
  assert.deepEqual(s.asked.slice(asked).map((a) => [a.url.searchParams.get("filter"), a.url.searchParams.has("search")]), [["cites:W2594696105", false]]);
  assert.deepEqual(fwd.data.records[0].provenance, { source: "openalex", retrieved_at: new Date(T0).toISOString(), citations: "forward" });
  // a DOI OpenAlex does not know is no seed: nothing chased, and the call counted all the same
  asked = s.asked.length;
  const none = await chase({ call_id: "chase-3", direction: "forward", ids: ["10.9999/no.such.work"], limit: 5 });
  assert.deepEqual([none.status, none.data.records, s.asked.length - asked], [200, [], 1]);
  assert.deepEqual([none.data.spent.tool_calls, none.data.spent.candidates], [3, 20]);
  assert.deepEqual([...new Set(s.asked.map((a) => a.url.hostname))], ["api.openalex.org"]);
});

test("Semantic Scholar's key: in its header only when the site has one, and in no log line or answer", async () => {
  const key = `s2-site-key-${"f".repeat(28)}`;
  const logged = [];
  const error = console.error;
  console.error = (...args) => { logged.push(args.map(String).join(" ")); };
  try {
    for (const env of [{}, { S2_API_KEY: key }]) {
      const src = sources({ fail: "api.semanticscholar.org" });
      const s = site({ gateway: src, env });
      const id = (await admit(s)).data.review.id;
      const r = await search(s, id, { source: "semanticscholar" });
      assert.deepEqual([r.status, r.data.error.code, r.data.spent.candidates], [502, "taot_review_upstream", 20], "it failed, and was counted");
      assert.equal(src.asked[0].init.headers["x-api-key"], env.S2_API_KEY);
      assert.equal(JSON.stringify(r.data).includes(key), false);
    }
  } finally {
    console.error = error;
  }
  assert.ok(logged.length >= 2 && logged.every((line) => !line.includes(key)), "the key in no log line");
});

test("a citation chase the gateway refuses it spends and fetches nothing for: its direction, seeds, query, size, years", async () => {
  const s = site();
  const id = (await admit(s)).data.review.id;
  const good = { call_id: "c1", action: "citations", direction: "forward", ids: ["W2594696105"], limit: 10 };
  const bad = [
    [{ direction: undefined }, "direction"], [{ direction: "sideways" }, "direction"],
    [{ ids: [] }, "ids"], [{ ids: "W2594696105" }, "ids"], [{ ids: Array.from({ length: MOST_SEEDS + 1 }, (_, i) => `W${100 + i}`) }, "ids"],
    [{ ids: ["W1"] }, "ids"], [{ ids: ["10.1000"] }, "ids"], [{ ids: ["PMC7777777"] }, "ids"], [{ ids: ["https://openalex.org/W2594696105"] }, "ids"],
    [{ ids: ["10.1000/a|10.1000/b"] }, "ids"], [{ ids: ["10.1000/a,cites:W1"] }, "ids"], [{ ids: ["W2594696105", "10.1000/a b"] }, "ids"],
    [{ query: "x" }, "query"], [{ query: "q".repeat(301) }, "query"],
    [{ limit: 51 }, "limit"], [{ limit: -3 }, "limit"], [{ from: 1700 }, "years"], [{ from: 2020, to: 2010 }, "years"], [{ to: "soon" }, "years"],
  ];
  for (const [change, why] of bad) {
    assert.deepEqual(checkAsk({ ...good, ...change }), { ok: false, why }, JSON.stringify(change).slice(0, 80));
    const r = await s.call(TOKEN_A, `/api/me/reviews/${id}/literature`, { method: "POST", body: { ...good, ...change } });
    assert.deepEqual([r.status, r.data.error.code, r.data.error.message], [400, "taot_review_request", `the literature call: ${why}`]);
  }
  assert.equal(s.asked.length, 0, "nothing fetched");
  assert.equal(s.objects.get(ALICE).log.filter(([op]) => op === "review_spend").length, 0, "nothing spent");
  // what it takes: a DOI in its forms, each seed once; a query, or none
  assert.deepEqual(checkAsk({ ...good, ids: ["doi:10.1001/JAMAINTERNMED.2016.9378", "W2594696105", "https://doi.org/10.1001/jamainternmed.2016.9378"],
    query: "  migraine\n" }).ask,
  { action: "citations", direction: "forward", ids: ["10.1001/jamainternmed.2016.9378", "W2594696105"], query: "migraine", limit: 10, from: null, to: null });
  assert.equal(checkAsk({ ...good, query: "" }).ask.query, null);
  assert.equal(checkAsk({ ...good, query: "q".repeat(300) }).ok, true);
  assert.equal(checkAsk({ ...good, ids: Array.from({ length: MOST_SEEDS }, (_, i) => `W${100 + i}`) }).ok, true);
  // the two new sources are searched as the others are, and looked up by none of their ids
  assert.deepEqual(SOURCES, ["pubmed", "europepmc", "crossref", "openalex", "semanticscholar", "clinicaltrials"]);
  for (const source of ["semanticscholar", "clinicaltrials"]) {
    assert.deepEqual(checkAsk({ action: "search", source, query: "acupuncture", limit: 5, from: 2001 }).ask,
      { action: "search", source, query: "acupuncture", limit: 5, from: 2001, to: null });
  }
  assert.deepEqual(checkAsk({ action: "lookup", source: "semanticscholar", ids: [S2_REVIEW] }), { ok: false, why: "ids" });
});

test("the page reports its model's tokens and revisions only; cancelling or deleting a review gives nothing back", async () => {
  const s = site();
  const id = (await admit(s)).data.review.id;
  const report = await s.call(TOKEN_A, `/api/me/reviews/${id}/spend`, { method: "POST",
    body: { call_id: "m1", input_tokens: 1200, output_tokens: 300, tool_calls: 99, candidates: 999 } });
  assert.equal(report.status, 200);
  assert.deepEqual([report.data.review.spent.input_tokens, report.data.review.spent.tool_calls, report.data.review.spent.candidates], [1200, 0, 0],
    "what the gateway fetches the page never reports");
  assert.equal((await s.call(TOKEN_A, `/api/me/reviews/${id}/spend`, { method: "POST", body: { call_id: "m2", input_tokens: -5 } })).status, 400);
  // its generation has no budget (ADR 0054): tokens far past any bound a review once had are counted, never refused
  const more = await s.call(TOKEN_A, `/api/me/reviews/${id}/spend`, { method: "POST", body: { call_id: "m3", input_tokens: 900_000, output_tokens: 90_000 } });
  assert.equal(more.status, 200);
  assert.deepEqual([more.data.review.spent.input_tokens, more.data.review.spent.output_tokens], [901_200, 90_300]);
  const cancelled = await s.call(TOKEN_A, `/api/me/reviews/${id}/cancel`, { method: "POST", body: {} });
  assert.deepEqual(cancelled.data, { cancelled: true, counted: true });
  assert.equal((await s.call(TOKEN_A, `/api/me/reviews/${id}`)).data.review.state, "cancelled");
  const deleted = await s.call(TOKEN_A, `/api/me/reviews/${id}`, { method: "DELETE" });
  assert.deepEqual(deleted.data, { deleted: true, counted: true });
  assert.deepEqual((await s.call(TOKEN_A, "/api/me/reviews")).data.reviews, []);
  assert.equal((await admit(s, TOKEN_A, "click-9")).status, 429, "deleted, and still counted");
  assert.equal((await s.call(TOKEN_A, "/api/me/reviews/rv_00000000/finish", { method: "GET" })).status, 405);
});

// ------------------------------------------------------------------ the readers
test("the readers: text from markup, designs from publication types, an abstract from its inverted index, a checked ask", () => {
  assert.equal(plain("A &lt;b&gt; &amp; <i>c</i>&#x2014;d&#8212;e&nbsp;f"), "A <b> & c —d—e f");
  assert.equal(designOf(["Journal Article", "Randomized Controlled Trial"]), "randomized_controlled_trial");
  assert.equal(designOf(["Journal Article"]), null, "unknown is not guessed");
  assert.equal(designOf(["Clinical Trial, Phase II"]), "clinical_trial");
  assert.equal(uninvert({ b: [1], a: [0], c: [2] }), "a b c");
  assert.equal(uninvert(null), null);
  assert.deepEqual(checkAsk({ action: "search", source: "pubmed", query: "  qi  ", limit: 3 }).ask, { action: "search", source: "pubmed", query: "qi", limit: 3, from: null, to: null });
  assert.equal(checkAsk({ action: "search", source: "pubmed", query: "q", limit: 3 }).ok, false, "a query of two characters at least");
  assert.equal(checkAsk({ action: "lookup", source: "crossref", ids: ["10.1000/a b"] }).ok, false);
  const big = fulltextSections(`<body><sec><title>T</title><p>${"x".repeat(100)}</p><p>${"y".repeat(100)}</p></sec></body>`, 150);
  assert.deepEqual([big.sections.length, big.chars], [1, 100], "a full text kept within its size");
  // the new readers, given nothing or little: no record made up, what was not said null
  assert.deepEqual([semanticscholarRecords(null, null), semanticscholarRecords({ data: "x" }, null), clinicaltrialsRecords({ studies: {} }, null)], [[], [], []]);
  const [bare] = clinicaltrialsRecords({ studies: [{ protocolSection: { identificationModule: { nctId: "NCT00000102" },
    designModule: { enrollmentInfo: { count: "84" } }, armsInterventionsModule: { interventions: "Acupuncture" } } }] }, null);
  assert.deepEqual([bare.ref, bare.title, bare.publication_year, bare.study_design, bare.publication_types], ["nct:NCT00000102", null, null, null, []]);
  assert.deepEqual(bare.registration, { status: null, phases: [], enrollment: null, allocation: null, conditions: [], interventions: [], has_results: false, start: null });
  const [lone] = semanticscholarRecords({ data: [{ paperId: S2_TRIAL, publicationTypes: ["CaseReport"], isOpenAccess: true, externalIds: { PubMedCentral: "PMC7773012" } }] }, null);
  assert.deepEqual([lone.ref, lone.identifiers.pmcid, lone.study_design, lone.source_type, lone.full_text_available, lone.journal],
    [`s2:${S2_TRIAL}`, "PMC7773012", null, "journal_article", true, null], "a classifier's other types are left unknown");
  // OpenAlex's PMCIDs, as it writes them now and as it did; never the tail of a longer number
  const pmcids = openalexRecords({ results: ["https://www.ncbi.nlm.nih.gov/pmc/articles/7249245", "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7777777",
    "https://www.ncbi.nlm.nih.gov/pmc/articles/12345678901", null].map((pmcid, i) => ({ id: `https://openalex.org/W10${i}`, ids: { pmcid } })) }, null);
  assert.deepEqual(pmcids.map((r) => r.identifiers.pmcid), ["PMC7249245", "PMC7777777", null, null]);
});
