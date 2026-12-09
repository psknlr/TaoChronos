// @ts-check
// 提问次数与邀请 — the default service's questions of the day, and the invitations that add to them
// (docs/adr/0049-questions-a-day-and-invitations.md, docs/adr/0050-lasting-invitation-questions-and-qr.md).
//
// On chat.impf.ai a signed-in person asks the default service (the relay: Tao-R1, and the second model it may offer) a
// few questions a UTC day free (3).  A question is a turn of the page: its tool rounds, and a round asked again, are the
// same question.  Each person has an invitation link of their own (…/?invite=<code>, and its QR code: view/invite.js):
// when someone new to the site (an account made at most 7 days before) signs in through it, the one who invited them
// gets 10 extra questions and the newcomer 10 — asked after the day's free ones, on any day, adding up with each
// invitation, and never expiring.  A super VIP asks without a limit, and invites all the same.  Whoever asks with a key
// of their own (设置 → 模型) is not counted, and the page tells them nothing of it.
//
// The site's server keeps the count (GET /api/questions, POST /api/questions/claim: this origin, the session's cookie),
// and the relay refuses a question over it (429, question_limit).  This module holds what the page knows: the person's
// state as the server last said it, the invitation code this browser came with until it is claimed, and who wants to
// know when the state changes.  Where the site keeps no such count (404 questions_off, a copy of the site elsewhere,
// `taochronos serve`), nothing: no line, no notice, no claim.

import { api } from "./account.js";
import { T } from "./i18n.js";
import { untilText } from "./pause.js";
import { storage } from "./util.js";

/**
 * The person's questions as the server says them (GET /api/questions; the relay's refusal carries the same but `code`
 * and `link`).  `left`: what they may still ask today, `free_left` + `bonus_left`; `bonus`: the extra questions they
 * were given (`per_invite` for each of the `invited`, `welcome` when they came by an invitation: `welcomed`), which never
 * expire; `resets`: the next UTC midnight (ms).  Unlimited (a super VIP): `per_day`, `used`, `free_left`, `bonus`,
 * `bonus_left` and `left` are null.
 * @typedef {{ unlimited: boolean, per_day: number | null, per_invite: number, welcome: number, new_days: number,
 *   day: string, used: number | null, free_left: number | null, invited: number, welcomed: boolean, bonus: number | null,
 *   bonus_left: number | null, left: number | null, resets: number, code?: string, link?: string }} Questions
 * @typedef {"ok" | "self" | "already" | "not_new" | "unknown_code"} Outcome  how a claim ended
 */

/** An invitation code: 8 letters and digits that cannot be mistaken for each other (relay/src/questions.js). */
export const CODE = /^[2-9a-hjkmnp-z]{8}$/;
/** Where this browser keeps the code it came with ({code, at}) until it is claimed, and for how long at most. */
export const INVITE_KEY = "tc.invite";
export const KEEP_MS = 30 * 86_400_000;
/** The state is read again when the page comes back into view and it is older than this, and a minute after a look that
 * found the server unavailable. */
export const STALE_MS = 5 * 60_000;
const RETRY_MS = 60_000;
// what the page says when the server has not said it: the rules as deployed (relay/wrangler.toml)
const RULES = { per_day: 3, per_invite: 10, welcome: 10, new_days: 7 };

/** What the page knows.  status — unknown: not read yet (or the session ended); on: the server counts, `state` is what
 * it last said (`at`: when); off: it does not, and nothing is shown or claimed.  `failed`: the last look did not get an
 * answer (the state, if any, is the one before). */
export const questions = {
  /** @type {"unknown" | "on" | "off"} */
  status: "unknown",
  /** @type {Questions | null} */
  state: null,
  at: 0,
  failed: false,
};

/** @type {Set<() => void>} */
const listeners = new Set();
/** Call `fn` whenever what the page knows changes; returns what stops it.  @param {() => void} fn */
export function onChange(fn) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
function changed() {
  for (const fn of [...listeners]) {
    try { fn(); } catch (err) { console.error("questions", err); }
  }
}

const count = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
const countOrNull = (/** @type {unknown} */ v) => v === null || v === undefined || count(v);

/** The state in an answer, its own fields only, or null when the answer is not one (a host's own page for the path).
 * @param {any} r @returns {Questions | null} */
export function stateOf(r) {
  if (!r || typeof r !== "object" || typeof r.unlimited !== "boolean" || !count(r.resets)) return null;
  const limited = ["per_day", "free_left", "bonus_left", "left"];
  if (!r.unlimited && !limited.every((k) => count(r[k]))) return null;
  if (!["used", "bonus", ...limited].every((k) => countOrNull(r[k]))) return null;
  const n = (/** @type {unknown} */ v, /** @type {number} */ d) => (count(v) ? Number(v) : d);
  const m = (/** @type {unknown} */ v) => (r.unlimited || !count(v) ? null : Number(v));
  return {
    unlimited: r.unlimited, per_day: m(r.per_day), per_invite: n(r.per_invite, RULES.per_invite), welcome: n(r.welcome, RULES.welcome),
    new_days: n(r.new_days, RULES.new_days), day: typeof r.day === "string" ? r.day : new Date(r.resets - 1).toISOString().slice(0, 10),
    used: m(r.used), free_left: m(r.free_left), invited: n(r.invited, 0), welcomed: r.welcomed === true, bonus: m(r.bonus),
    bonus_left: m(r.bonus_left), left: m(r.left), resets: r.resets,
    ...(typeof r.code === "string" && CODE.test(r.code) ? { code: r.code } : {}),
    ...(typeof r.link === "string" && /^https?:\/\/\S+$/.test(r.link) ? { link: r.link } : {}),
  };
}

/** @param {"unknown" | "on" | "off"} status @param {Questions | null} state @param {number} [at] */
function set(status, state, at = Date.now()) {
  questions.status = status;
  questions.state = state;
  questions.at = state ? at : 0;
  questions.failed = false;
  changed();
}

// ------------------------------------------------------------------ the person's state
/** @type {Promise<typeof questions> | null} */
let reading = null;

/** Read the person's state again (one look at a time).  200: the state; 401: the session has ended (nothing is shown
 * until it is read again; the page signs the person in again by the relay's pass, account.js); a refusal that says the
 * site counts nothing here (404 questions_off, or any other answer that is not the state): off; the server unavailable
 * (503, the network): the last state kept, and `failed` (watch() asks again a minute later). */
export function refresh() {
  reading ||= (async () => {
    const r = await api("GET", "/api/questions");
    const state = r.ok ? stateOf(r) : null;
    if (state) set("on", state);
    else if (r.status === 401) set("unknown", null);
    else if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429)) set("off", null);
    else {
      questions.failed = true;
      changed();
    }
    return questions;
  })().finally(() => { reading = null; });
  return reading;
}

/** The relay refused a question over the limit (429 question_limit) and said where the person stands (its body's
 * `questions`): shown at once, the link kept from the last look; the state is read again after the turn.
 * @param {any} said */
export function refused(said) {
  const state = stateOf({ ...(questions.state || {}), ...(said && typeof said === "object" ? said : {}) });
  if (state) set("on", state, questions.at || Date.now());
}

// ------------------------------------------------------------------ the invitation this browser came with
/** The code a link brought (?invite=…), kept until it is claimed — for 30 days at most, and never the person's own —,
 * and taken out of the address (a link copied from here, or a reload, does not carry it again).  Returns the code kept,
 * or null.  @param {string} [href] @param {number} [now] */
export function capture(href = globalThis.location?.href || "", now = Date.now()) {
  /** @type {URL} */
  let url;
  try { url = new URL(href); } catch { return null; }
  if (!url.searchParams.has("invite")) return null;
  const code = String(url.searchParams.get("invite") || "").trim().toLowerCase();
  url.searchParams.delete("invite");
  try { globalThis.history?.replaceState(globalThis.history.state, "", url.pathname + url.search + url.hash); } catch { /* no history */ }
  if (!CODE.test(code) || questions.state?.code === code) return null;
  storage.set(INVITE_KEY, { code, at: now });
  return code;
}

/** The code this browser holds, while it is good (an older one, or one that is not a code, is forgotten).
 * @param {number} [now] @returns {{ code: string, at: number } | null} */
export function held(now = Date.now()) {
  const kept = storage.get(INVITE_KEY, null);
  if (kept && typeof kept === "object" && CODE.test(String(kept.code)) && now - Number(kept.at) < KEEP_MS && Number(kept.at) <= now + 60_000) {
    return { code: String(kept.code), at: Number(kept.at) };
  }
  if (kept !== null) storage.remove(INVITE_KEY);
  return null;
}

const OUTCOMES = new Set(["self", "already", "not_new", "unknown_code"]);
/** @type {Promise<Outcome | null> | null} */
let claiming = null;

/** Claim the code this browser holds, for the signed-in person (one claim at a time).  The server's every final answer
 * (200: taken, or why not; another refusal of the code itself) forgets the code; an answer that is no answer (the
 * network, 5xx, too many requests, the session ended, the site counting nothing yet) keeps it for the next page.
 * Returns how it ended, or null: no code, or no final answer. */
export function claim() {
  claiming ||= (async () => {
    const h = held();
    if (!h) return null;
    if (questions.state?.code === h.code) { // one's own link, opened here: nothing to ask
      storage.remove(INVITE_KEY);
      return /** @type {Outcome} */ ("self");
    }
    const r = await api("POST", "/api/questions/claim", { code: h.code });
    if (r.status === 0 || r.status >= 500 || [401, 404, 408, 429].includes(r.status)) return null;
    storage.remove(INVITE_KEY);
    const error = typeof r.error === "string" ? r.error : "";
    if (r.status === 200) return /** @type {Outcome} */ (!error ? "ok" : OUTCOMES.has(error) ? error : "unknown_code");
    return OUTCOMES.has(error) ? /** @type {Outcome} */ (error) : null;
  })().finally(() => { claiming = null; });
  return claiming;
}

// ------------------------------------------------------------------ keeping the state current
let watching = false;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let next;

/** Keep the state current while the page is open: read again a few seconds after the next UTC midnight (the day's free
 * questions are back), a minute after a look that got no answer, and when the page comes back into view with a state
 * older than five minutes.  The turns read it again themselves (app.js). */
export function watch() {
  if (watching || typeof document === "undefined") return;
  watching = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && questions.status !== "off" && Date.now() - questions.at > STALE_MS) refresh();
  });
  onChange(plan);
  plan();
}

function plan() {
  clearTimeout(next);
  if (questions.status === "off") return;
  const now = Date.now();
  const at = questions.failed ? now + RETRY_MS : questions.state ? questions.state.resets + 5000 : 0;
  if (at) next = setTimeout(refresh, Math.min(Math.max(at - now, 1000), 2 ** 31 - 1));
}

// ------------------------------------------------------------------ what the page says
/** What the composer shows: nothing (`active` false — another service than the default one, nobody signed in —, the site
 * counting nothing, an unlimited person, a state from a day that has ended), the line (questions left today), or the
 * notice that they are spent.  @param {boolean} active @param {number} [now]
 * @returns {{ kind: "none" } | { kind: "line", low: boolean, text: string } | { kind: "spent", text: string }} */
export function reminder(active, now = Date.now()) {
  const s = questions.state;
  if (!active || questions.status !== "on" || !s || s.unlimited || s.left === null || !(now < s.resets)) return { kind: "none" };
  return s.left > 0 ? { kind: "line", low: s.left <= 1, text: lineText(s) } : { kind: "spent", text: spentText(s, now) };
}

/** The questions left today, and what they are made of.  @param {Questions} s */
export const lineText = (s) => ((s.bonus_left || 0) > 0
  ? T`今天还可提问 ${s.left} 次（今日免费 ${s.free_left} 次 + 额外提问 ${s.bonus_left} 次）`
  : T`今天还可提问 ${s.left} 次（每天免费 ${s.per_day ?? RULES.per_day} 次）`);

/** The day's questions spent: when they are back, and what an invitation adds.  @param {Questions} s @param {number} [now] */
export function spentText(s, now = Date.now()) {
  const back = untilText(s.resets, now);
  const perDay = s.per_day ?? RULES.per_day;
  return (s.bonus || 0) > 0
    ? T`今天的 ${perDay} 次免费提问和 ${s.bonus} 次额外提问都已用完，${back} 恢复免费提问。每邀请一位新朋友注册登录，你多得 ${s.per_invite} 次额外提问，朋友也得 ${s.welcome} 次，永不过期。`
    : T`今天的 ${perDay} 次免费提问已用完，${back} 恢复。每邀请一位新朋友注册登录，你多得 ${s.per_invite} 次额外提问，朋友也得 ${s.welcome} 次，永不过期。`;
}

/** A refusal's words (429 question_limit), the page's own in its language: from what the refusal said of the person's
 * state, else what the page knows, else the rules, back at the time the refusal said (Retry-After, seconds).
 * @param {any} said @param {number | null} [retryAfter] @param {number} [now] */
export function limitText(said, retryAfter = null, now = Date.now()) {
  const s = stateOf({ ...(questions.state || {}), ...(said && typeof said === "object" ? said : {}) });
  if (s && !s.unlimited) return spentText(s, now);
  const resets = Number(retryAfter) > 0 ? now + Number(retryAfter) * 1000 : nextDay(now);
  return spentText({ ...RULES, unlimited: false, day: "", used: null, free_left: 0, invited: 0, welcomed: false, bonus: null, bonus_left: 0,
    left: 0, resets }, now);
}

/** The next UTC midnight (ms), when the day's free questions are there again.  @param {number} now */
const nextDay = (now) => {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
};

/** The rule an invitation follows.  @param {Questions | null} [s] */
export const ruleText = (s = questions.state) => T`每位新朋友（注册不满 ${s?.new_days ?? RULES.new_days} 天）通过你的链接或二维码登录后，你多得 ${s?.per_invite ?? RULES.per_invite} 次额外提问，朋友也得 ${s?.welcome ?? RULES.welcome} 次；永不过期，可累加。`;

/** What the sign-in screen tells someone who came by an invitation (a code held: held()), before anything of theirs is
 * known: the rules as deployed. */
export const welcomeText = () => T`朋友邀请你来道乃久：注册并登录后，你会得到 ${RULES.welcome} 次额外提问，朋友也多得 ${RULES.per_invite} 次，永不过期。`;

/** The reminder of the rules a limited person is given once a UTC day (null: told already today, or nothing to tell).
 * @param {string} user */
export function dailyReminder(user) {
  const s = questions.state;
  if (questions.status !== "on" || !s || s.unlimited || !user) return null;
  const key = `tc.questions.told.${user}`;
  if (storage.get(key, null) === s.day) return null;
  storage.set(key, s.day);
  return T`每天可免费提问 ${s.per_day ?? RULES.per_day} 次；每邀请一位新朋友注册登录，你多得 ${s.per_invite} 次额外提问，朋友也得 ${s.welcome} 次，永不过期。`;
}

/** How a claim ended, as the person who came by the link is told it.  @param {Outcome} outcome */
export function outcomeText(outcome) {
  const s = questions.state;
  switch (outcome) {
    case "ok": return T`邀请已接受：你得到 ${s?.welcome ?? RULES.welcome} 次额外提问，邀请你的朋友也多得 ${s?.per_invite ?? RULES.per_invite} 次，都永不过期。`;
    case "self": return T("这是你自己的邀请链接：发给朋友，他们注册登录后你就能多问。");
    case "already": return T("你已经接受过一次邀请：每个账户只能接受一次。");
    case "not_new": return T`这个邀请没有计入：只有注册不满 ${s?.new_days ?? RULES.new_days} 天的新账户通过邀请链接登录才算。`;
    default: return T("邀请链接无效：请向朋友要一个新的链接。");
  }
}
