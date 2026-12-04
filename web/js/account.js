// @ts-check
// 账户 — signing in on this site (docs/adr/0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md).
//
// The accounts are the platform's (console.impf.ai): the same people, codes, passwords and passkeys.  On chat.impf.ai the
// site's Worker passes /auth/… and /account/… on to the console's Worker, so the page asks its own origin: the session
// is an HttpOnly cookie of this origin's, which no script here reads — the page knows only what /auth/me says.
//
// Where the site has no accounts (a copy of the site on another host, a `taochronos serve` of one's own), /auth/me is
// not there: nobody signs in, and the page is what it was.  Where it has them, the page is a signed-in person's: it
// asks them to sign in before anything else (view/signin.js), and its server's corpus and the relay answer nobody else.
//
// The relay (chat-api.impf.ai) keeps no session: the page shows it a pass the console signed for this person, a few
// minutes long (X-Tao-Account), and asks for the next one before it ends.
//
// A visitor who has not registered may ask one question first (docs/adr/0045-a-guests-first-question.md): the page is
// theirs as a guest's, and their question carries a guest's pass (X-Tao-Guest) — the console signs it once Turnstile's
// check is passed — to the relay and to the site's corpus.  This browser keeps that its question was asked; the next
// one asks them to register or sign in.

/** @typedef {{ user: string, address: string, locale?: string, password: boolean, passkeys: number, method?: string,
 *   strong?: boolean, fresh?: boolean }} Me */
/** @typedef {{ registration: string, turnstile: string | null, rp_id?: string, password?: { least: number, most: number }, guest?: boolean }} Config */
/** @typedef {{ ok: boolean, status: number, error?: string, retry?: number | null, left?: number | null, [k: string]: any }} Answer */

/** What this page knows of its person: none — no accounts here; out — signed out; guest — signed out, with the one
 * question a visitor may ask before they register; in — signed in (`me`). */
export const account = {
  /** @type {"unknown" | "none" | "out" | "guest" | "in"} */
  state: "unknown",
  /** @type {Me | null} */
  me: null,
  /** @type {Config | null} */
  config: null,
  /** the last look could not reach the account service */
  trouble: false,
};

/** A request to this origin's sign-in API: its JSON, with `ok` and `status`; a network failure is {status: 0}.
 * @param {string} method @param {string} path @param {any} [body] @returns {Promise<Answer>} */
export async function api(method, path, body) {
  try {
    const res = await fetch(path, {
      method, credentials: "same-origin", cache: "no-store",
      headers: body ? { "Content-Type": "application/json", Accept: "application/json" } : { Accept: "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { ...data, ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0, error: "unavailable" };
  }
}

/** Who is signed in here, if anyone, and whether this site has accounts at all: sets `account` and returns its state.
 * An answer that is not the console's (no such path, the host's own page for it, another server's refusal) means no
 * accounts here; a server that does not answer is no reason to think the person signed out — asked again a few times,
 * then "out", with `trouble` (the sign-in screen says the service is unavailable). */
export async function probe() {
  account.trouble = false;
  if (!/^https?:$/.test(location.protocol)) {
    account.state = "none";
    return account.state;
  }
  for (let i = 0; i < 3; i++) {
    const r = await api("GET", "/auth/me");
    if (r.ok && /^usr_/.test(String(r.user || ""))) {
      account.state = "in";
      account.me = /** @type {Me} */ (/** @type {unknown} */ (r));
      return account.state;
    }
    if (r.status === 401 && (r.error === "session" || r.sign_in)) {
      account.state = "out";
      account.me = null;
      pass = null;
      return account.state;
    }
    if (r.status !== 0 && r.status !== 429 && r.status < 500) {
      account.state = "none";
      return account.state;
    }
    if (i < 2) await new Promise((resolve) => setTimeout(resolve, 1000 * (i + 1)));
  }
  account.state = "out";
  account.me = null;
  account.trouble = true;
  return account.state;
}

/** The sign-in's settings: whether registration is open, Turnstile's site key, a password's lengths. */
export async function loadConfig() {
  const r = await api("GET", "/auth/config");
  account.config = r.ok ? /** @type {Config} */ (/** @type {unknown} */ (r)) : { registration: "off", turnstile: null };
  return account.config;
}

/** A password as it is sent: Unicode's compatibility form (NFKC), so that what one keyboard types another types too. */
export const normal = (/** @type {string} */ password) => String(password || "").normalize("NFKC");

// ------------------------------------------------------------------ the steps of signing in (the console's API)
/** @param {"register" | "signin"} purpose @param {string} email @param {string} turnstile @param {string} locale */
export const start = (purpose, email, turnstile, locale) => api("POST", `/auth/${purpose}/start`, { email, turnstile, locale });
/** @param {string} flow */
export const resend = (flow) => api("POST", "/auth/flow/resend", { flow });
/** @param {string} flow @param {string} code */
export const verify = (flow, code) => api("POST", "/auth/flow/verify", { flow, code });
/** A new account, its address proved (the grant), with its password.
 * @param {string} grant @param {string} email @param {string} password */
export const complete = (grant, email, password) => api("POST", "/auth/register/complete", { grant, email, password: normal(password) });
/** @param {string} email @param {string} password @param {string} turnstile */
export const passwordSignIn = (email, password, turnstile) => api("POST", "/auth/password/signin", { email, password: normal(password), turnstile });
/** The second step for an account a passkey guards: a recovery code.  @param {string} grant @param {string} recovery */
export const second = (grant, recovery) => api("POST", "/auth/second", { grant, recovery });
/** A new password, with the current one when the session is not fresh.  @param {string} password @param {string} [current] */
export const setPassword = (password, current = "") => api("POST", "/account/password", { password: normal(password), current: current ? normal(current) : "" });

export async function signOut() {
  const r = await api("POST", "/auth/signout", {});
  account.state = "out";
  account.me = null;
  pass = null;
  return r;
}

// ------------------------------------------------------------------ passkeys
const b64u = {
  /** @param {ArrayBuffer} buf */
  enc(buf) {
    const bytes = new Uint8Array(buf);
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  /** @param {string} text */
  dec(text) {
    const s = String(text).replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(s + "===".slice((s.length + 3) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer;
  },
};

export const passkeysWork = () => typeof window.PublicKeyCredential === "function" && Boolean(navigator.credentials);

/** A passkey sign-in: the authenticator says whose it is (a discoverable credential).  {ok: false, error: "cancelled"}
 * when the person closed the dialog. */
export async function passkeySignIn() {
  const o = await api("POST", "/auth/passkey/options", {});
  if (!o.ok) return o;
  const pk = o.publicKey;
  /** @type {any} */
  let cred;
  try {
    cred = await navigator.credentials.get({ publicKey: { ...pk, challenge: b64u.dec(pk.challenge),
      allowCredentials: (pk.allowCredentials || []).map((/** @type {any} */ c) => ({ ...c, id: b64u.dec(c.id) })) } });
  } catch {
    return { ok: false, status: 0, error: "cancelled" };
  }
  if (!cred) return { ok: false, status: 0, error: "cancelled" };
  const r = cred.response;
  const credential = {
    id: cred.id, rawId: b64u.enc(cred.rawId), type: cred.type, authenticatorAttachment: cred.authenticatorAttachment || null,
    response: { clientDataJSON: b64u.enc(r.clientDataJSON), authenticatorData: b64u.enc(r.authenticatorData), signature: b64u.enc(r.signature),
      userHandle: r.userHandle ? b64u.enc(r.userHandle) : null },
    clientExtensionResults: cred.getClientExtensionResults?.() || {},
  };
  return api("POST", "/auth/passkey/verify", { credential });
}

// ------------------------------------------------------------------ Turnstile, when the site has it
/** @type {Promise<any> | null} */
let turnstileReady = null;
function loadTurnstile() {
  if (!account.config?.turnstile) return Promise.resolve(null);
  turnstileReady ||= new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.addEventListener("load", () => resolve(/** @type {any} */ (window).turnstile || null));
    s.addEventListener("error", () => resolve(null));
    document.head.append(s);
  });
  return turnstileReady;
}

/** The page's languages Turnstile is asked to speak by name; the others, its own choice (the browser's). */
const TURNSTILE_LANG = /** @type {Record<string, string>} */ ({ zh: "zh-cn", "zh-Hant": "zh-tw", en: "en", fr: "fr", es: "es", ru: "ru", ja: "ja",
  ko: "ko", de: "de" });

/** A Turnstile widget in `box` for `action`: what reads its token (empty until it has one), and what resets it for the
 * next step (a token is good once).  Without Turnstile here, a token of nothing.  `quiet`: shown only should the check
 * need its reader (a guest's question: most never see it).
 * @param {HTMLElement} box @param {string} action @param {string} lang @param {{ quiet?: boolean }} [opts] */
export async function widget(box, action, lang, opts = {}) {
  const ts = await loadTurnstile();
  if (!ts) return { token: () => "", reset: () => {}, none: true };
  const id = ts.render(box, { sitekey: account.config?.turnstile, action, language: TURNSTILE_LANG[lang] || "auto",
    ...(opts.quiet ? { appearance: "interaction-only" } : {}) });
  return { token: () => ts.getResponse(id) || "", reset: () => { try { ts.reset(id); } catch { /* gone with its box */ } } };
}

// ------------------------------------------------------------------ the relay's pass
/** @type {{ pass: string, until: number } | null}  until: by this browser's clock (the pass's own life from when it came,
 * so that a clock set wrong here does not make an ended pass look good) */
let pass = null;
/** @type {Promise<string | null> | null} */
let asking = null;

/** This person's pass for the relay (X-Tao-Account), asked of the console through this origin, and asked again two
 * minutes before it ends.  null: no accounts here, or signed out. */
export async function relayPass() {
  if (account.state !== "in") return null;
  if (pass && pass.until - Date.now() > 120_000) return pass.pass;
  asking ||= (async () => {
    const asked = Date.now();
    const r = await api("POST", "/auth/pass", {});
    if (r.ok && typeof r.pass === "string") {
      const life = Math.min(Number(r.seconds) || 600, 3600) * 1000;
      pass = { pass: r.pass, until: asked + life - 10_000 };
      return pass.pass;
    }
    if (r.status === 401) {
      account.state = "out";
      pass = null;
      window.dispatchEvent(new CustomEvent("tc:sign-in"));
    }
    return pass && pass.until > Date.now() ? pass.pass : null;
  })().finally(() => { asking = null; });
  return asking;
}

/** The pass as it is now, for a call made in the middle of a turn (each round of a long one): the next one is asked for
 * in the background when this one has two minutes left.  null: none, or the one there was has ended. */
export function passNow() {
  if (account.state !== "in" || !pass) return null;
  if (pass.until - Date.now() < 120_000) relayPass();
  return pass.until > Date.now() ? pass.pass : null;
}

/** The headers a call to the relay carries for this person (none where nobody signs in). */
export async function relayHeaders() {
  const p = await relayPass();
  return p ? { "X-Tao-Account": p } : {};
}

// ------------------------------------------------------------------ a guest's one question (docs/adr/0045-a-guests-first-question.md)
const GUEST_KEY = "tc.guest";

/** Has this browser asked its one question as a guest? */
export function guestAsked() {
  try {
    return localStorage.getItem(GUEST_KEY) === "asked";
  } catch {
    return false; // no storage: the relay and the site still count the question
  }
}

/** @type {{ pass: string, until: number } | null}  until: by this browser's clock, as the person's pass's */
let guest = null;

/**
 * A guest's pass for this browser's one question: Turnstile's check in `box` (where the site has it; most visitors see
 * nothing of it), then the console's pass (POST /auth/guest), half an hour long — and this browser's question marked as
 * asked, so that the next one is a sign-in.  The pass, or the console's answer that refused one (said() reads it).
 * @param {HTMLElement} box @param {string} lang @returns {Promise<string | Answer>}
 */
export async function guestPass(box, lang) {
  if (guest && guest.until > Date.now()) return guest.pass;
  const w = await widget(box, "guest", lang, { quiet: true });
  let token = w.token();
  // a check that needs its reader waits for them, two minutes at most
  for (let waited = 0; !w.none && !token && waited < 120_000; waited += 250) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    token = w.token();
  }
  if (!w.none && !token) return { ok: false, status: 0, error: "turnstile" };
  const asked = Date.now();
  const r = await api("POST", "/auth/guest", { turnstile: token });
  if (!r.ok || typeof r.pass !== "string") return r;
  guest = { pass: r.pass, until: asked + Math.min(Number(r.seconds) || 1800, 3600) * 1000 - 10_000 };
  try {
    localStorage.setItem(GUEST_KEY, "asked");
  } catch { /* the relay counts it all the same */ }
  return guest.pass;
}

/** The guest's pass as it is now (each call of their one question), or null: none, or it has ended. */
export function guestNow() {
  return account.state === "guest" && guest && guest.until > Date.now() ? guest.pass : null;
}

/** The relay said it does not know this person (its pass ended early, or the session did): the pass is forgotten and
 * asked for again — which signs the person in again if the session is gone (tc:sign-in).  A guest's question it would
 * not take (theirs is asked, or past its bounds): they are asked to register. */
if (typeof window !== "undefined") {
  window.addEventListener("tc:relay-sign-in", () => {
    if (account.state === "guest") {
      window.dispatchEvent(new CustomEvent("tc:sign-in"));
      return;
    }
    pass = null;
    relayPass();
  });
}
