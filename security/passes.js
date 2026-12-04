// 通行证 — the passes the console signs (rust/platform/core/src/pass.rs), read where they are shown: a signed-in person's
// (X-Tao-Account, to the relay) and a guest's for their one question before they register (X-Tao-Guest, to the relay and
// to the site's corpus: docs/adr/0045-a-guests-first-question.md).  The console alone holds the private key; the relay's
// Worker and the site's check a pass with its public key, which they ask of the console through their service binding
// (CONSOLE) and keep five minutes.  Each kind is signed over words of its own: a guest's pass is never a person's.

const encoder = new TextEncoder();

/** The kinds of pass: their shape (version, id, until in Unix seconds, Ed25519 signature) and the words they sign. */
const KINDS = {
  account: { re: /^tp1\.(usr_[0-9a-z]{26})\.(\d{1,12})\.([A-Za-z0-9_-]{86})$/, words: "taochronos-account-pass/v1" },
  guest: { re: /^tg1\.(gst_[0-9a-z]{26})\.(\d{1,12})\.([A-Za-z0-9_-]{86})$/, words: "taochronos-guest-pass/v1" },
};

function fromB64url(text) {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/**
 * Whom a pass of `kind` ("account" or "guest") names: their id, or null — none, malformed, past its time, or not signed
 * with the console's key.  `key()` gives that key (a CryptoKey), asked only for a pass that could be good; it throws, or
 * gives none, when the key cannot be had — the checker's failure, not a pass refused (the caller says so: 503).
 * @param {string} text @param {"account" | "guest"} kind @param {() => Promise<CryptoKey | null>} key @param {number} now
 */
export async function passHolder(text, kind, key, now) {
  const k = KINDS[kind];
  const m = k.re.exec(String(text || ""));
  if (!m) return null;
  const [, who, until, sig] = m;
  if (Number(until) * 1000 <= now) return null;
  const pk = await key();
  if (!pk) throw new Error("no pass key");
  const ok = await crypto.subtle.verify("Ed25519", pk, fromB64url(sig), encoder.encode(`${k.words}|${who}|${until}`));
  return ok ? who : null;
}

/** The console's public key, asked of it (GET /auth/pass-key through the service binding CONSOLE) and kept by this
 * instance for five minutes — a rotated key is in use soon after; while the console cannot be asked, the key it had. */
let PASS_KEY = null; // {key, at}
export async function consolePassKey(env, now = Date.now()) {
  if (PASS_KEY && now - PASS_KEY.at < 5 * 60_000) return PASS_KEY.key;
  if (!env.CONSOLE) return null;
  try {
    const res = await env.CONSOLE.fetch(new Request("https://console.internal/auth/pass-key", { headers: { Accept: "application/json" } }));
    if (res.status !== 200) return PASS_KEY?.key || null;
    const { alg, key } = await res.json();
    if (alg !== "Ed25519" || typeof key !== "string") return PASS_KEY?.key || null;
    PASS_KEY = { key: await crypto.subtle.importKey("raw", fromB64url(key), { name: "Ed25519" }, false, ["verify"]), at: now };
    return PASS_KEY.key;
  } catch (err) {
    console.error("accounts", "pass key", err?.name || "Error");
    return PASS_KEY?.key || null;
  }
}
