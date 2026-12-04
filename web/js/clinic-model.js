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

/** An address a case may go to: HTTPS, or a model on this machine.  @param {string} url */
export const secure = (url) => /^https:\/\//i.test(url) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(url);

/** Whether a provider is the site's relay, which never receives a case.  @param {{ id?: string, relay?: boolean }} p */
export const isRelay = (p) => Boolean(p.relay) || p.id === RELAY_ID;

/**
 * The endpoints a clinician may approve: every provider but the relay, set up enough to be called — an address over
 * HTTPS (or on this machine), a model, and a key where the provider needs one.
 * @param {Settings} settings @returns {ActiveProvider[]}
 */
export function approvable(settings) {
  return allProviders(settings).filter((p) => !isRelay(p))
    .map((p) => activeProvider({ ...settings, provider: p.id }))
    .filter((p) => !isRelay(p) && p.baseUrl && p.model && (p.apiKey || p.key_optional) && secure(p.baseUrl));
}

/** This person's approval in this browser, or null.  @param {string | null} user @returns {Approval | null} */
export const approval = (user) => {
  const a = storage.get(key(user), null);
  return a && typeof a.id === "string" && typeof a.baseUrl === "string" && typeof a.model === "string" ? a : null;
};

/** An endpoint approved: its provider, address and model as they are now.  @param {string | null} user @param {ActiveProvider} p @param {number} now */
export function approve(user, p, now) {
  if (isRelay(p)) throw new ClinicModelError("relay");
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
 * One request to the approved model — refused, before anything is sent, unless an endpoint is approved and still as it
 * was, it is not the relay, its address is secure and the text carries no identifier.
 * @param {{ settings: Settings, user: string | null, system: string, text: string, signal?: AbortSignal }} o
 * @returns {Promise<{ text: string, host: string, model: string, label: string }>}
 */
export async function askClinicalModel({ settings, user, system, text, signal }) {
  const p = approvedProvider(settings, user);
  if (!p) throw new ClinicModelError("not_approved");
  if (isRelay(p)) throw new ClinicModelError("relay");
  if (!secure(p.baseUrl)) throw new ClinicModelError("insecure");
  if (identifiers(system).length || identifiers(text).length) throw new ClinicModelError("identifiers");
  // straight to the endpoint, or through this person's own local server when they route through it
  const route = settings.route === "proxy" ? { kind: "proxy", serverUrl: settings.serverUrl, token: settings.serverToken || "" } : { kind: "direct" };
  const common = { tools: [], settings: { ...settings, thinking: false }, route, signal, limits: {}, mark: null, toolChoice: undefined };
  const r = p.format === "anthropic"
    ? await streamClaude({ ...common, provider: p, system, messages: [{ role: "user", content: text }] })
    : await streamChat({ ...common, provider: p, messages: [{ role: "system", content: system }, { role: "user", content: text }] });
  return { text: String(r.text || ""), host: new URL(p.baseUrl).host, model: p.model, label: p.label };
}
