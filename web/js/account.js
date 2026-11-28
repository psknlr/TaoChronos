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

/** @typedef {{ user: string, address: string, locale?: string, password: boolean, passkeys: number, method?: string,
 *   strong?: boolean, fresh?: boolean }} Me */
/** @typedef {{ registration: string, turnstile: string | null, rp_id?: string, password?: { least: number, most: number } }} Config */
/** @typedef {{ ok: boolean, status: number, error?: string, retry?: number | null, left?: number | null, [k: string]: any }} Answer */

/** What this page knows of its person: none — no accounts here; out — signed out; in — signed in (`me`). */
export const account = {
  /** @type {"unknown" | "none" | "out" | "in"} */
  state: "unknown",
  /** @type {Me | null} */
  me: null,
  /** @type {Config | null} */
  config: null,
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
 * A server that does not answer is no reason to think the person signed out: tried again a few times, then "out". */
export async function probe() {
  for (let i = 0; i < 3; i++) {
    const r = await api("GET", "/auth/me");
    if (r.ok && /^usr_/.test(String(r.user || ""))) {
      account.state = "in";
      account.me = /** @type {Me} */ (/** @type {unknown} */ (r));
      return account.state;
    }
    if (r.status === 401) {
      account.state = "out";
      account.me = null;
      return account.state;
    }
    // no such path (404, or the host's own page for it): no accounts here
    if (r.status === 404 || r.status === 405 || (r.status === 200 && !r.user)) {
      account.state = "none";
      return account.state;
    }
    if (r.status === 0 && i === 2) break;
    await new Promise((resolve) => setTimeout(resolve, 1000 * (i + 1)));
  }
  account.state = "out";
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

/** A Turnstile widget in `box` for `action`: what reads its token (empty until it has one), and what resets it for the
 * next step (a token is good once).  Without Turnstile here, a token of nothing.
 * @param {HTMLElement} box @param {string} action @param {string} lang */
export async function widget(box, action, lang) {
  const ts = await loadTurnstile();
  if (!ts) return { token: () => "", reset: () => {} };
  const id = ts.render(box, { sitekey: account.config?.turnstile, action, language: lang === "zh" ? "zh-cn" : lang === "en" ? "en" : "auto" });
  return { token: () => ts.getResponse(id) || "", reset: () => { try { ts.reset(id); } catch { /* gone with its box */ } } };
}

// ------------------------------------------------------------------ the relay's pass
/** @type {{ pass: string, expires: number } | null} */
let pass = null;
/** @type {Promise<string | null> | null} */
let asking = null;

/** This person's pass for the relay (X-Tao-Account), asked of the console through this origin, and asked again two
 * minutes before it ends.  null: no accounts here, or signed out. */
export async function relayPass() {
  if (account.state !== "in") return null;
  if (pass && pass.expires * 1000 - Date.now() > 120_000) return pass.pass;
  asking ||= (async () => {
    const r = await api("POST", "/auth/pass", {});
    if (r.ok && typeof r.pass === "string") {
      pass = { pass: r.pass, expires: Number(r.expires) || 0 };
      return pass.pass;
    }
    if (r.status === 401) {
      account.state = "out";
      window.dispatchEvent(new CustomEvent("tc:sign-in"));
    }
    return null;
  })().finally(() => { asking = null; });
  return asking;
}

/** The headers a call to the relay carries for this person (none where nobody signs in). */
export async function relayHeaders() {
  const p = await relayPass();
  return p ? { "X-Tao-Account": p } : {};
}
