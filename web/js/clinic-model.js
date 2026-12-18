// @ts-check
// The one way any part of a case may reach a model (docs/clinic.md, the assistant; ADR 0047, ADR 0056).  Either an
// endpoint the clinician approved for de-identified clinical data — its provider, address and model as they were at the
// approval; change any of them and it must be approved again —, or else, with nothing to set up, Tao-R1: the site's own
// model, through its default service (the relay), when the site has it up for this person (on chat.impf.ai, once they
// are signed in) and they have not turned it off.  The relay by no other model, and never as an endpoint set by hand at
// its address; only over HTTPS, or to a model on this machine; and only text in which clinic/privacy.js finds no
// identifier.  The choices are this browser's and this person's; the engine (clinic/) stays without a network, and an
// encounter's audit log records each request (what for, to which host and model).

import { RELAY_ID, activeProvider, allProviders } from "./providers.js";
import { MODEL } from "./brand.js";
import { streamChat } from "./llm/openai.js";
import { streamClaude } from "./llm/anthropic.js";
import { identifiers } from "./clinic/privacy.js";
import { storage } from "./util.js";

/** @typedef {import("./providers.js").Settings} Settings */
/** @typedef {import("./providers.js").ActiveProvider} ActiveProvider */
/** @typedef {{ id: string, baseUrl: string, model: string, label: string, at: number }} Approval */
/** @typedef {ActiveProvider & { site?: boolean }} ClinicProvider  `site`: the site's own Tao-R1 (siteModel) */

const KEY = "tc.clinic.model";
const key = (/** @type {string | null} */ user) => (user ? `${KEY}.${user}` : KEY);
const SITE_KEY = "tc.clinic.sitemodel";
const siteKey = (/** @type {string | null} */ user) => (user ? `${SITE_KEY}.${user}` : SITE_KEY);

/** Why a request was not sent: not_approved, relay, insecure or identifiers. */
export class ClinicModelError extends Error {
  /** @param {"not_approved" | "relay" | "insecure" | "identifiers"} code */
  constructor(code) {
    super(code);
    this.name = "ClinicModelError";
    this.code = code;
  }
}

/** An address a case may go to: a well-formed URL over HTTPS, or to a model on this machine.  @param {string} url */
export function secure(url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  return u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname));
}

const host = (/** @type {string} */ url) => { try { return new URL(url).host.toLowerCase(); } catch { return ""; } };

/**
 * Whether a provider is the site's relay, which never receives a case — by its name, its mark, or its address: an
 * endpoint set by hand at the relay's own host is the relay.
 * @param {{ id?: string, relay?: boolean, baseUrl?: string, base_url?: string }} p @param {Settings} [settings]
 */
export function isRelay(p, settings) {
  if (p.relay || p.id === RELAY_ID) return true;
  const relays = allProviders(settings).filter((x) => x.relay).map((x) => host(x.base_url)).filter(Boolean);
  const h = host(p.baseUrl || p.base_url || "");
  return Boolean(h) && relays.includes(h);
}

/**
 * The endpoints a clinician may approve: every provider but the relay, set up enough to be called — an address over
 * HTTPS (or on this machine), a model, and a key where the provider needs one.
 * @param {Settings} settings @returns {ActiveProvider[]}
 */
export function approvable(settings) {
  return allProviders(settings).filter((p) => !isRelay(p, settings))
    .map((p) => activeProvider({ ...settings, provider: p.id }))
    .filter((p) => !isRelay(p, settings) && p.baseUrl && p.model && (p.apiKey || p.key_optional) && secure(p.baseUrl));
}

/** This person's approval in this browser, or null.  @param {string | null} user @returns {Approval | null} */
export const approval = (user) => {
  const a = storage.get(key(user), null);
  return a && typeof a.id === "string" && typeof a.baseUrl === "string" && typeof a.model === "string" ? a : null;
};

/**
 * An endpoint approved: its provider, address and model as they are now.
 * @param {string | null} user @param {ActiveProvider} p @param {number} now @param {Settings} [settings]
 */
export function approve(user, p, now, settings) {
  if (isRelay(p, settings)) throw new ClinicModelError("relay");
  if (!secure(p.baseUrl)) throw new ClinicModelError("insecure");
  storage.set(key(user), { id: p.id, baseUrl: p.baseUrl, model: p.model, label: p.label, at: now });
}

/** The approval withdrawn.  @param {string | null} user */
export const revoke = (user) => storage.remove(key(user));

/**
 * The approved endpoint as it is set up now, or null: the approval holds while its provider, address and model are
 * unchanged.
 * @param {Settings} settings @param {string | null} user @returns {ActiveProvider | null}
 */
export function approvedProvider(settings, user) {
  const a = approval(user);
  if (!a) return null;
  const p = approvable(settings).find((x) => x.id === a.id);
  return p && p.baseUrl === a.baseUrl && p.model === a.model ? p : null;
}

/** Whether this person turned the site's own model off for the clinic (it is on until they do).  @param {string | null} user */
export const siteModelOff = (user) => storage.get(siteKey(user), "") === "off";
/** The site's own model turned on or off for the clinic, for this person in this browser.  @param {string | null} user @param {boolean} on */
export const useSiteModel = (user, on) => (on ? storage.remove(siteKey(user)) : storage.set(siteKey(user), "off"));

/**
 * The site's own model for the clinic, with nothing to set up (ADR 0056): Tao-R1 of the site's default service (the
 * relay), when the site has it up for this person — on chat.impf.ai, once they are signed in — and they have not turned
 * it off; no other model of the relay.  null when there is none.
 * @param {Settings} settings @param {string | null} user @param {{ evenOff?: boolean }} [o] `evenOff`: whether the site has
 *   it, whatever this person chose @returns {ClinicProvider | null}
 */
export function siteModel(settings, user, o = {}) {
  if (!o.evenOff && siteModelOff(user)) return null;
  const r = allProviders(settings).find((p) => p.relay && p.id === RELAY_ID);
  if (!r || r.unavailable || !(r.examples || []).includes(MODEL)) return null;
  const p = activeProvider({ ...settings, provider: RELAY_ID, models: { ...settings.models, [RELAY_ID]: MODEL } });
  return p.model === MODEL && secure(p.baseUrl) ? { ...p, site: true } : null;
}

/**
 * The model the clinic asks: the endpoint this person approved, if they did (their own choice comes first); else the
 * site's own Tao-R1; else none, and the clinic answers by its rules alone.
 * @param {Settings} settings @param {string | null} user @returns {ClinicProvider | null}
 */
export const clinicalProvider = (settings, user) => approvedProvider(settings, user) || siteModel(settings, user);

/**
 * The endpoint a request would go to, once every check has passed — an endpoint approved and still as it was, or the
 * site's own Tao-R1 (the relay by no other model, nor as an address set by hand); at a secure address; text with no
 * identifier —; else the reason it is refused, thrown.  What the page writes to the audit before it sends.
 * @param {{ settings: Settings, user: string | null, system: string, text: string }} o @returns {ClinicProvider}
 */
export function prepare({ settings, user, system, text }) {
  const p = clinicalProvider(settings, user);
  if (!p) throw new ClinicModelError("not_approved");
  if (isRelay(p, settings) && !(p.site && p.model === MODEL)) throw new ClinicModelError("relay");
  if (!secure(p.baseUrl)) throw new ClinicModelError("insecure");
  if (identifiers(system).length || identifiers(text).length) throw new ClinicModelError("identifiers");
  return p;
}

/**
 * One request to the clinic's model — refused, before anything is sent, unless it passes prepare().  `onText`, when
 * given, receives the answer as it arrives (the whole of it so far, each time): the page shows what its checks pass.
 * `headers` go to the site's own model only: the signed-in person's pass (X-Tao-Account) and the name of the clinic's
 * message (X-Tao-Turn: one message, one question, however many calls it takes) — never the visitor's pass of the site's
 * activity ledger, and nothing of them to any other endpoint.
 * @param {{ settings: Settings, user: string | null, system: string, text: string, signal?: AbortSignal, onText?: (sofar: string) => void,
 *   headers?: Record<string, string> }} o
 * @returns {Promise<{ text: string, host: string, model: string, label: string }>}
 */
export async function askClinicalModel({ settings, user, system, text, signal, onText, headers }) {
  const prepared = prepare({ settings, user, system, text });
  const extra = Object.fromEntries(Object.entries(headers || {}).filter(([k, v]) => /^X-Tao-(Account|Turn)$/.test(k) && typeof v === "string" && v));
  const p = prepared.site ? { ...prepared, headers: { ...(prepared.headers || {}), ...extra } } : prepared;
  // straight to the approved endpoint and nowhere else: never through a server the approval did not name
  const route = { kind: "direct" };
  // the clients' own type for it takes no argument (llm/*.js are not checked): cast
  const onEvent = /** @type {any} */ ((/** @type {any} */ e) => { if (onText && e?.type === "text" && typeof e.text === "string") onText(e.text); });
  const common = { tools: [], settings: { ...settings, thinking: false }, route, signal, limits: {}, mark: null, toolChoice: undefined, onEvent };
  const r = p.format === "anthropic"
    ? await streamClaude({ ...common, provider: p, system, messages: [{ role: "user", content: text }] })
    : await streamChat({ ...common, provider: p, messages: [{ role: "system", content: system }, { role: "user", content: text }] });
  return { text: String(r.text || ""), host: new URL(p.baseUrl).host, model: p.model, label: p.label };
}
