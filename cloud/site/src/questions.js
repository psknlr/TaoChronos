// 道乃久 · 每天的提问与邀请 — a signed-in person's questions a day of the default service, and the invitations that add
// to them (docs/adr/0049-questions-a-day-and-invitations.md, docs/adr/0050-lasting-invitation-questions-and-qr.md).
//
// The count is the relay's (relay/src/questions.js: one object, QuestionBook, named "questions"): the relay asks it of
// each call the page makes to the default service.  This Worker binds the same class (deploy.sh: QUESTIONS, script_name
// taochronos-relay) for what only the site can say — who the person is (their session, asked of the console), their
// tier, and when their account was made:
//
//   GET  /api/questions          where the person stands today, their invitation code and link
//   POST /api/questions/claim    {code}: the person accepts an invitation (the page sends the code its link carried)
//
// Without the binding, or without sign-in, both answer 404 {"error": "questions_off"}, and the page says nothing of it.

import { personOf } from "./account.js";

const SESSION = "__Host-tcs";
const CODE = /^[2-9a-hjkmnp-z]{8}$/;

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { ...headers, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

function cookie(header, name) {
  for (const part of String(header || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return "";
}

/** One of the book's operations (relay/src/questions.js: questionsApi), its answer read; throws when it fails. */
async function ask(book, op, body) {
  const res = await book.fetch(`https://do/${op}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (res.status !== 200) throw new Error(`questions ${op} ${res.status}`);
  return res.json();
}

/** /api/questions and /api/questions/claim (see the module's comment).  `deps.questions()`: the book's stub. */
export async function questions(request, env, url, deps) {
  const claiming = url.pathname === "/api/questions/claim";
  if (request.method !== (claiming ? "POST" : "GET")) return json({ error: "method" }, 405, { Allow: claiming ? "POST" : "GET" });
  // an invitation is accepted by the page of this site only: no other origin, not even the site's other pages'
  if (claiming && request.headers.get("Origin") !== url.origin) return json({ error: "origin" }, 403);
  try {
    const me = await personOf(request, env, deps);
    if (!me) return json({ error: "sign_in" }, 401);
    const book = deps.questions();
    if (!claiming) {
      const view = await ask(book, "status", { user: me.user, tier: me.tier || "standard" });
      return json({ ...view, link: `${url.origin}/?invite=${view.code}` });
    }
    const text = await request.text();
    if (text.length > 1024) return json({ error: "too_large" }, 413);
    let code = "";
    try { code = String(JSON.parse(text)?.code ?? "").trim().toLowerCase(); } catch { /* not JSON: no code */ }
    if (!CODE.test(code)) return json({ ok: false, error: "unknown_code" });
    // when the account was made, by the console's own record of it (GET /account: the person's overview)
    const res = await env.CONSOLE.fetch(new Request("https://console.internal/account", {
      headers: { Cookie: `${SESSION}=${cookie(request.headers.get("Cookie"), SESSION)}`, Accept: "application/json" } }));
    if (res.status === 401) return json({ error: "sign_in" }, 401);
    if (res.status !== 200) throw new Error(`account ${res.status}`);
    const account = await res.json().catch(() => null);
    if (String(account?.user?.id ?? "") !== me.user) return json({ error: "user" }, 409);
    return json(await ask(book, "claim", { user: me.user, code, created: Number(account?.user?.created) }));
  } catch (err) {
    console.error("questions", err?.message || err?.name || "Error");
    return json({ error: "unavailable" }, 503, { "Retry-After": "10" });
  }
}
