// @ts-check
// 小道 · 科研综述 — the site's review routes (cloud/site/src/review.js) for the person signed in: their allowance, a
// review's admission, the literature gateway, what its model spent, its end.  Same origin, with the session's cookie
// and the person the page means (X-Tao-User) — the site refuses a page whose session has become another person's.
// Its own requests, apart from the conversations' sync: a review refused for the day does not hold that back.

/**
 * @typedef {{ status: number, ok: boolean, data: any, limit: number | null, remaining: number | null, reset: number | null, retry: number | null }} Answer
 */

/** An error a review's call ended with: its HTTP status and the site's code.  @param {Answer} r */
export function failure(r) {
  const code = r.data?.error?.code || (r.status === 0 ? "offline" : "error");
  return Object.assign(new Error(r.data?.error?.message || code), { status: r.status, code });
}

/** The site's review routes for `user`.  @param {{ user: string, fetchFn?: typeof fetch, onSignIn?: () => void }} o */
export function reviewClient({ user, fetchFn = fetch, onSignIn = () => {} }) {
  /** @param {string} method @param {string} path @param {any} [body] @param {Record<string, string>} [extra] @returns {Promise<Answer>} */
  const call = async (method, path, body, extra = {}) => {
    /** @type {Record<string, string>} */
    const headers = { "X-Tao-User": user, ...extra };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    try {
      const res = await fetchFn(path, { method, credentials: "same-origin", cache: "no-store", headers, body: body === undefined ? undefined : JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || (res.status === 409 && data?.error === "user")) onSignIn();
      const num = (/** @type {string} */ k) => { const v = res.headers.get(k); return v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null; };
      return { status: res.status, ok: res.ok, data, limit: num("X-Taot-Review-Limit"), remaining: num("X-Taot-Review-Remaining"), reset: num("X-Taot-Review-Reset"),
        retry: num("Retry-After") };
    } catch {
      return { status: 0, ok: false, data: {}, limit: null, remaining: null, reset: null, retry: null };
    }
  };
  /** @param {Answer} r */
  const must = (r) => { if (!r.ok) throw failure(r); return r.data; };
  return {
    /** The day's allowance and the person's reviews. */
    list: () => call("GET", "/api/me/reviews"),
    /** @param {any} config @param {string} idem */
    admit: (config, idem) => call("POST", "/api/me/reviews", { config }, { "Idempotency-Key": idem }),
    /** @param {string} id */
    status: (id) => call("GET", `/api/me/reviews/${encodeURIComponent(id)}`),
    /** The gateway, for the review `id`: its answer, or an error with the site's code.  @param {string} id @param {any} body */
    literature: async (id, body) => must(await call("POST", `/api/me/reviews/${encodeURIComponent(id)}/literature`, body)),
    /** @param {string} id @param {any} body */
    spend: async (id, body) => must(await call("POST", `/api/me/reviews/${encodeURIComponent(id)}/spend`, body)),
    /** @param {string} id @param {string} outcome @param {string} [stage] @param {string} [code] */
    finish: (id, outcome, stage, code) => call("POST", `/api/me/reviews/${encodeURIComponent(id)}/finish`, { outcome, stage, code }),
    /** @param {string} id */
    cancel: (id) => call("POST", `/api/me/reviews/${encodeURIComponent(id)}/cancel`, {}),
    /** @param {string} id */
    remove: (id) => call("DELETE", `/api/me/reviews/${encodeURIComponent(id)}`),
  };
}
