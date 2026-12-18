// @ts-check
// The one way any part of a case may reach a model (docs/clinic.md, the assistant; ADR 0047).  Only an endpoint the
// clinician approved for de-identified clinical data — its provider, address and model as they were at the approval;
// change any of them and it must be approved again —; never the site's relay (道乃久默认服务), which is no endpoint of
// this person's institution, whatever is approved; only over HTTPS, or to a model on this machine; and only text in which
// clinic/privacy.js finds no identifier.  The approval is this browser's and this person's; the engine (clinic/) stays
// without a network, and an encounter's audit log records each request (what for, to which host and model).

import { RELAY_ID, activeProvider, allProviders } from "./providers.js";
import { streamChat } from "./llm/openai.js";
import { streamClaude } from "./llm/anthropic.js";
import { identifiers } from "./clinic/privacy.js";
import { storage } from "./util.js";

/** @typedef {import("./providers.js").Settings} Settings */
/** @typedef {import("./providers.js").ActiveProvider} ActiveProvider */
/** @typedef {{ id: string, baseUrl: string, model: string, label: string, at: number }} Approval */

const KEY = "tc.clinic.model";
const key = (/** @type {string | null} */ user) => (user ? `${KEY}.${user}` : KEY);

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

/**
 * The endpoint a request would go to, once every check has passed — an endpoint approved and still as it was, not the
 * relay, at a secure address, and text with no identifier —; else the reason it is refused, thrown.  What the page
 * writes to the audit before it sends.
 * @param {{ settings: Settings, user: string | null, system: string, text: string }} o @returns {ActiveProvider}
 */
export function prepare({ settings, user, system, text }) {
  const p = approvedProvider(settings, user);
  if (!p) throw new ClinicModelError("not_approved");
  if (isRelay(p, settings)) throw new ClinicModelError("relay");
  if (!secure(p.baseUrl)) throw new ClinicModelError("insecure");
  if (identifiers(system).length || identifiers(text).length) throw new ClinicModelError("identifiers");
  return p;
}

/**
 * One request to the approved model — refused, before anything is sent, unless it passes prepare().  `onText`, when
 * given, receives the answer as it arrives (the whole of it so far, each time): the page shows what its checks pass.
 * @param {{ settings: Settings, user: string | null, system: string, text: string, signal?: AbortSignal, onText?: (sofar: string) => void }} o
 * @returns {Promise<{ text: string, host: string, model: string, label: string }>}
 */
export async function askClinicalModel({ settings, user, system, text, signal, onText }) {
  const p = prepare({ settings, user, system, text });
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
