// 小道 · 科研综述 in the site — a signed-in person's scientific reviews (docs/adr/0043-taot-scientific-review.md).  The
// site's handler (site.js) has verified whose session asks (and that the page means that person: X-Tao-User) before
// anything here; the reviews are counted by that person's own allowance object — the API Worker's UserQuota,
// `user-quota:<user_id>`, through the USER_QUOTA binding (tao_platform::review) — and nothing a request says names
// another person, a day, a device or a key.
//
//   GET    /api/me/reviews                  the day's allowance (and its X-Taot-Review-* headers), the person's reviews
//   POST   /api/me/reviews                  a review admitted: an Idempotency-Key and its configuration — 201 (200 for
//                                           the same request again: the same review, nothing counted), or the refusal:
//                                           429 {error: {code: "taot_review_daily_limit_exceeded", …}} with Retry-After
//   GET    /api/me/reviews/<id>             its record
//   POST   /api/me/reviews/<id>/literature  the literature gateway: {call_id, action: search | lookup | fulltext |
//                                           citations, …} — the review's budget spent first, then PubMed, Europe PMC,
//                                           Crossref, OpenAlex (a citation chase's too: the works its seeds cite, or
//                                           the works citing them), Semantic Scholar or ClinicalTrials.gov asked
//                                           (./literature.js), within the review's window
//   POST   /api/me/reviews/<id>/spend       {call_id, input_tokens, output_tokens, revisions}: what its model spent
//   POST   /api/me/reviews/<id>/finish      {outcome: succeeded | failed, stage, code}
//   POST   /api/me/reviews/<id>/cancel      counted all the same
//   DELETE /api/me/reviews/<id>             out of the person's list; still counted on its day
//
// Without the binding, or when the object cannot be asked, nothing is admitted and nothing fetched (503): the
// allowance fails closed.  The manuscript, its evidence and its drafts are never sent here: they are the page's.

import {
  checkAsk, clinicaltrialsRecords, clinicaltrialsURL, crossrefRecords, crossrefSearchURL, crossrefWork, crossrefWorkURL, DOI,
  europepmcRecords, europepmcURL, fulltextSections, fulltextURL, HOSTS, openalexCitationsURL, openalexDoisURL, openalexIds,
  openalexRecords, openalexURL, pubmedAbstracts, pubmedIds, pubmedRecords, pubmedURLs, semanticscholarRecords, semanticscholarSearch,
} from "./literature.js";
// what a review may be asked to be: the page's own rule (web/js/review/config.js), read here too
import { canonical, checkConfig } from "../../../web/js/review/config.js";

export { checkConfig };

const PATH = /^\/api\/me\/reviews(?:\/(rv_[a-z0-9]{8,40})(?:\/(literature|spend|finish|cancel))?)?$/;
export const isReviewPath = (pathname) => PATH.test(pathname);

const IDEM = /^[\x21-\x7e]{1,255}$/;
const CALL = /^[A-Za-z0-9_-]{1,64}$/;
const STAGE = /^[a-z_]{1,32}$/;
const MOST_BODY = 16 * 1024;
const MOST_UPSTREAM = 2_000_000;      // a search's or a lookup's answer, in bytes
const MOST_FULLTEXT = 4_000_000;      // a full text's
const UPSTREAM_MS = 12_000;
const ORIGINS = new Set(Object.values(HOSTS).map((u) => new URL(u).origin));

const json = (data, status, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });
const fail = (status, code, message, headers = {}) => json({ error: { code, message } }, status, headers);
const unavailable = (cors) => fail(503, "taot_review_unavailable", "scientific reviews cannot be admitted just now; nothing was counted — try again later",
  { ...cors, "Retry-After": "10" });

/** The day's allowance as headers: what the person may still begin today, and when it renews (unix seconds). */
export function reviewHeaders(q) {
  if (!q || !Number.isInteger(q.limit)) return {};
  return { "X-Taot-Review-Limit": String(q.limit), "X-Taot-Review-Remaining": String(Math.max(0, q.remaining ?? 0)), "X-Taot-Review-Reset": String(q.reset ?? 0) };
}

function refusal(r, q, cors) {
  const error = { code: r.code, message: r.message };
  if (r.code === "taot_review_daily_limit_exceeded" && q) {
    Object.assign(error, { limit: q.limit, used: q.used, remaining: q.remaining, timezone: "UTC", reset_at: q.reset_at });
  }
  const headers = { ...cors, ...reviewHeaders(q) };
  if (Number.isInteger(r.retry) && r.retry > 0) headers["Retry-After"] = String(r.retry);
  return json({ error }, Number.isInteger(r.status) ? r.status : 409, headers);
}

/** One operation of the person's allowance object: its answer, or null when it could not be asked. */
async function askQuota(stub, op, body) {
  try {
    const r = await stub.fetch(`https://do/${op}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (r.status !== 200) return null;
    return await r.json();
  } catch (err) {
    console.error("review quota", op, err?.name || "Error");
    return null;
  }
}

async function bodyOf(request) {
  if (Number(request.headers.get("Content-Length") || "0") > MOST_BODY) return null;
  const text = await request.text();
  if (text.length > MOST_BODY) return null;
  try { return JSON.parse(text || "{}"); } catch { return null; }
}

const oneLine = (s, most) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, most); // eslint-disable-line no-control-regex

async function sha256(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newId() {
  const r = new Uint8Array(24);
  crypto.getRandomValues(r);
  return `rv_${[...r].map((b) => (b % 36).toString(36)).join("")}`;
}

// ------------------------------------------------------------------ the upstream, bounded
async function capped(response, most) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > most) {
      await reader.cancel();
      throw new Error("too large");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  return new TextDecoder().decode(all);
}

/** Ask one of the gateway's hosts, and no other: no redirect followed, an answer in time and within its size.
 * `headers`: a source's own (Semantic Scholar's key), never in place of the gateway's. */
async function upstream(fetchFn, url, { kind = "json", most = MOST_UPSTREAM, env = {}, headers = {} } = {}) {
  if (!ORIGINS.has(url.origin)) throw new Error("host");
  const mailto = /^[^\s@<>"]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/i.test(String(env.CROSSREF_MAILTO || "")) ? `; mailto:${env.CROSSREF_MAILTO}` : "";
  const response = await fetchFn(url.toString(), {
    headers: { ...headers, "User-Agent": `TaoChronos-review/1 (+https://chat.impf.ai/about${mailto})`, Accept: kind === "json" ? "application/json" : "application/xml, text/xml" },
    redirect: "manual",
    signal: AbortSignal.timeout(UPSTREAM_MS),
    // public bibliographic metadata, the same for everyone who asks: kept at the edge a day
    cf: { cacheTtl: 86_400, cacheEverything: true },
  });
  if (response.status !== 200) throw new Error(`status ${response.status}`);
  const text = await capped(response, most);
  return kind === "json" ? JSON.parse(text) : text;
}

/** What a checked ask fetches: {records} for a search, a lookup or a citation chase, {fulltext} for a full text. */
export async function gateway(ask, fetchFn, env, now) {
  const at = new Date(now).toISOString();
  const opts = { env };
  if (ask.action === "fulltext") {
    const xml = await upstream(fetchFn, fulltextURL(ask.pmcid), { kind: "xml", most: MOST_FULLTEXT, env });
    return { fulltext: { pmcid: ask.pmcid, retrieved_at: at, ...fulltextSections(xml) } };
  }
  if (ask.action === "citations") {
    const provenance = { source: "openalex", retrieved_at: at, citations: ask.direction, ...(ask.query ? { query: ask.query } : {}) };
    // the seeds given by DOI found first, in one request: one OpenAlex does not know is no seed
    const dois = ask.ids.filter((x) => DOI.test(x));
    const seeds = ask.ids.filter((x) => !DOI.test(x));
    if (dois.length) seeds.push(...openalexIds(await upstream(fetchFn, openalexDoisURL(dois), opts)));
    if (!seeds.length) return { records: [] };
    const url = openalexCitationsURL({ ...ask, seeds: [...new Set(seeds)] });
    return { records: openalexRecords(await upstream(fetchFn, url, opts), provenance).slice(0, ask.limit) };
  }
  const provenance = { source: ask.source, retrieved_at: at, ...(ask.action === "search" ? { query: ask.query } : { lookup: true }) };
  if (ask.source === "pubmed") {
    const urls = pubmedURLs(ask.action === "search" ? ask : { query: "", limit: ask.ids.length }, { apiKey: env.NCBI_API_KEY || "", email: env.NCBI_EMAIL || "" });
    const ids = ask.action === "search" ? pubmedIds(await upstream(fetchFn, urls.search, opts)).slice(0, ask.limit) : ask.ids;
    if (!ids.length) return { records: [] };
    const summary = await upstream(fetchFn, urls.summary(ids), opts);
    // the abstracts are a second answer: without it the records stand, their abstracts unknown
    let abstracts = new Map();
    try { abstracts = pubmedAbstracts(await upstream(fetchFn, urls.abstracts(ids), { kind: "xml", env })); } catch { /* unknown, not guessed */ }
    return { records: pubmedRecords(summary, abstracts, provenance) };
  }
  if (ask.source === "europepmc") return { records: europepmcRecords(await upstream(fetchFn, europepmcURL(ask), opts), provenance).slice(0, ask.limit) };
  if (ask.source === "openalex") return { records: openalexRecords(await upstream(fetchFn, openalexURL(ask), opts), provenance).slice(0, ask.limit) };
  if (ask.source === "semanticscholar") {
    const { url, headers } = semanticscholarSearch(ask, { apiKey: env.S2_API_KEY || "" });
    return { records: semanticscholarRecords(await upstream(fetchFn, url, { ...opts, headers }), provenance).slice(0, ask.limit) };
  }
  if (ask.source === "clinicaltrials") {
    return { records: clinicaltrialsRecords(await upstream(fetchFn, clinicaltrialsURL(ask), opts), provenance).slice(0, ask.limit) };
  }
  if (ask.source === "crossref") {
    if (ask.action === "search") return { records: crossrefRecords(await upstream(fetchFn, crossrefSearchURL(ask), opts), provenance).slice(0, ask.limit) };
    const records = [];
    for (let i = 0; i < ask.ids.length; i += 5) {
      const batch = await Promise.all(ask.ids.slice(i, i + 5).map((doi) => upstream(fetchFn, crossrefWorkURL(doi), opts).then((j) => crossrefWork(j, provenance), () => [])));
      records.push(...batch.flat());
    }
    return { records };
  }
  throw new Error("source");
}

// ------------------------------------------------------------------ the routes
/**
 * The reviews' routes for the person site.js verified.  `quota`: their allowance object's stub (null without the
 * binding); `deps.fetch`: the Worker's fetch (the tests give their own); `deps.now`.
 */
export async function reviews(request, url, quota, cors, deps = {}, env = {}) {
  const m = PATH.exec(url.pathname);
  if (!m) return fail(404, "not_found", "no such endpoint", cors);
  if (!quota) return unavailable(cors);
  const [, id, action] = m;
  const now = deps.now ? deps.now() : Date.now();
  const method = request.method;

  // the day's allowance, and the person's reviews
  if (!id) {
    if (method === "GET") {
      const out = await askQuota(quota, "review_list", { n: 20 });
      if (!out || !out.quota) return unavailable(cors);
      return json({ quota: out.quota, reviews: out.reviews || [] }, 200, { ...cors, ...reviewHeaders(out.quota) });
    }
    if (method !== "POST") return fail(405, "method", "GET or POST", cors);
    const idem = request.headers.get("Idempotency-Key") || "";
    if (!IDEM.test(idem)) return fail(400, "idempotency_key_required", "a review is asked with an Idempotency-Key (1–255 visible ASCII characters)", cors);
    const body = await bodyOf(request);
    const checked = checkConfig(body?.config);
    if (!checked.ok) return fail(400, "taot_review_config", `the review's configuration: ${checked.why}`, cors);
    const c = checked.config;
    const summary = { title: c.topic.slice(0, 120), type: c.type, language: c.language, words: c.words, scope: c.scope, style: c.style,
      journal: c.journal.slice(0, 60) };
    const out = await askQuota(quota, "review_admit", {
      review_id: newId(), idem, request_hash: await sha256(canonical(c)), channel: "web", summary: JSON.stringify(summary),
    });
    if (!out) return unavailable(cors);
    if (out.refused) return refusal(out.refused, out.quota, cors);
    if (!out.review) return unavailable(cors);
    return json({ review: out.review, quota: out.quota, replayed: out.replayed === true }, out.replayed ? 200 : 201,
      { ...cors, ...reviewHeaders(out.quota) });
  }

  // one review
  if (!action) {
    if (method === "GET") {
      const out = await askQuota(quota, "review_status", { review_id: id });
      if (!out) return unavailable(cors);
      return out.review ? json({ review: out.review }, 200, cors) : fail(404, "taot_review_not_found", "no such review", cors);
    }
    if (method === "DELETE") {
      const out = await askQuota(quota, "review_hide", { review_id: id });
      if (!out) return unavailable(cors);
      return out.hidden ? json({ deleted: true, counted: true }, 200, cors) : fail(404, "taot_review_not_found", "no such review", cors);
    }
    return fail(405, "method", "GET or DELETE", cors);
  }
  if (method !== "POST") return fail(405, "method", "POST", cors);
  const body = await bodyOf(request);
  if (!body || typeof body !== "object") return fail(400, "taot_review_request", "a JSON object", cors);

  if (action === "literature") {
    if (String(env.TAOT_REVIEW_GATEWAY || "on").trim().toLowerCase() === "off") {
      return fail(503, "taot_review_gateway_off", "the literature gateway is switched off", { ...cors, "Retry-After": "60" });
    }
    const callId = String(body.call_id || "");
    if (!CALL.test(callId)) return fail(400, "taot_review_request", "call_id: 1–64 letters, digits, - or _", cors);
    const checked = checkAsk(body);
    if (!checked.ok) return fail(400, "taot_review_request", `the literature call: ${checked.why}`, cors);
    const ask = checked.ask;
    // spent before anything is fetched; refused, nothing is (a citation chase is a search: its DOIs' works are found in
    // the same call)
    const spend = ask.action === "search" || ask.action === "citations" ? { tool_calls: 1, candidates: ask.limit }
      : ask.action === "fulltext" ? { tool_calls: 1, fulltexts: 1 } : { tool_calls: 1 };
    const out = await askQuota(quota, "review_spend", { review_id: id, call_id: callId, ...spend });
    if (!out) return unavailable(cors);
    if (out.refused) return refusal(out.refused, null, cors);
    try {
      const result = await gateway(ask, deps.fetch || fetch, env, now);
      return json({ ...result, call_id: callId, repeat: out.repeat === true, spent: out.review?.spent ?? null }, 200, cors);
    } catch (err) {
      console.error("review gateway", ask.source || ask.action, err?.message || "Error");
      return json({ error: { code: "taot_review_upstream", message: "the literature source did not answer in time or as it should; the call was counted" },
        call_id: callId, spent: out.review?.spent ?? null }, 502, cors);
    }
  }
  if (action === "spend") {
    const callId = String(body.call_id || "");
    if (!CALL.test(callId)) return fail(400, "taot_review_request", "call_id: 1–64 letters, digits, - or _", cors);
    const n = (k) => Math.trunc(Number(body[k] ?? 0));
    const parts = { input_tokens: n("input_tokens"), output_tokens: n("output_tokens"), revisions: n("revisions") };
    if (Object.values(parts).some((v) => !(v >= 0 && v <= 2_000_000))) return fail(400, "taot_review_request", "what a review spent: whole numbers, none below zero", cors);
    // the page reports its model's tokens and its revisions; what the gateway fetches it never reports itself
    const out = await askQuota(quota, "review_spend", { review_id: id, call_id: callId, ...parts });
    if (!out) return unavailable(cors);
    if (out.refused) return refusal(out.refused, null, cors);
    return json({ review: out.review, repeat: out.repeat === true }, 200, cors);
  }
  if (action === "finish") {
    const outcome = body.outcome === "succeeded" ? "succeeded" : "failed";
    const stage = STAGE.test(String(body.stage || "")) ? String(body.stage) : undefined;
    const code = typeof body.code === "string" ? oneLine(body.code, 64) : undefined;
    const out = await askQuota(quota, "review_finish", { review_id: id, outcome, stage, code });
    if (!out) return unavailable(cors);
    return json({ finished: out.finished === true }, 200, cors);
  }
  // cancel
  const out = await askQuota(quota, "review_cancel", { review_id: id });
  if (!out) return unavailable(cors);
  return json({ cancelled: out.cancelled === true, counted: true }, 200, cors);
}
