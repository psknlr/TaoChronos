// This page lives on the account origin. The frame's caller gets an answer,
// never an account pass, an email address, cookies or an upstream credential.
// Keep this function self-contained: the Worker serves its source as a script.
export function installEagentBridge() {
  "use strict";
  if (location.origin !== "https://chat.impf.ai" || window.parent === window) return;
  const relay = "https://chat-api.impf.ai/v1";
  window.addEventListener("message", async (event) => {
    if (event.origin !== "https://enzyme.impf.ai" || event.source !== window.parent) return;
    const msg = event.data, port = event.ports?.[0];
    if (!port || msg?.type !== "eagent.tao.v1") return;
    const controller = new AbortController();
    const options = { signal: controller.signal, redirect: "error", cache: "no-store" };
    port.onmessage = (e) => { if (e.data === "cancel") controller.abort(); };
    let sent = false;
    try {
      let payload;
      if (msg.op === "chat") {
        if (typeof msg.turn !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(msg.turn)
          || typeof msg.body !== "string" || msg.body.length > 262144) return port.postMessage({ status: 400 });
        try { payload = JSON.parse(msg.body); } catch { return port.postMessage({ status: 400 }); }
        if (payload?.model !== "Tao-R1" || !Array.isArray(payload.messages)
          || !payload.messages.length || payload.messages.length > 64
          || !payload.messages.every(m => ["system", "user", "assistant"].includes(m?.role) && typeof m.content === "string")
          || Object.keys(payload).some(k => !["messages", "model", "stream"].includes(k))) {
          return port.postMessage({ status: 400 });
        }
      } else if (msg.op !== "check") return port.postMessage({ status: 400 });

      // Recheck the user's session even after a sign-out in a different tab.
      const auth = await fetch("/auth/pass", { ...options, method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" }, body: "{}" });
      if (!auth.ok) return port.postMessage({ status: auth.status });
      const { pass } = await auth.json();
      if (!pass || typeof pass !== "string") return port.postMessage({ status: 503 });
      if (msg.op === "check") {
        const health = await fetch(relay + "/health", { ...options, credentials: "omit" });
        const info = health.ok && await health.json();
        const ready = info && (info.ok === true || info.configured === true) && info.model === "Tao-R1";
        return port.postMessage({ status: ready ? 200 : 503 });
      }
      const res = await fetch(relay + "/chat/completions", {
        ...options, method: "POST", credentials: "omit",
        headers: { "Content-Type": "application/json", "X-Tao-Account": pass, "X-Tao-Turn": msg.turn },
        body: JSON.stringify({ model: "Tao-R1", stream: payload.stream === true,
          messages: payload.messages.map(({ role, content }) => ({ role, content })) }),
      });
      if (!res.ok || !res.body) return port.postMessage({ status: res.ok ? 502 : res.status });
      const reader = res.body.getReader();
      port.postMessage({ status: 200, stream: true });
      sent = true;
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > 16777216) { controller.abort(); throw new Error("size"); }
        port.postMessage({ chunk: value });
      }
      port.postMessage({ done: true });
    } catch {
      port.postMessage(sent ? { error: true } : { status: 503 });
    } finally {
      port.close();
    }
  });
}

// Only this non-interactive frame can be embedded. The normal site's
// frame-ancestors, authentication handlers and CORS policy stay untouched.
export function eagentPage(request) {
  if (request.url !== "https://chat.impf.ai/api/eagent") return null;
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const policy = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors https://enzyme.impf.ai; "
    + "connect-src 'self' https://chat-api.impf.ai; script-src 'nonce-" + nonce + "'";
  return new Response(`<!doctype html><meta charset="utf-8"><title>Tao-R1 · E-Agent</title><script nonce="${nonce}">(${installEagentBridge.toString()})();</script>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store, no-transform",
      "Content-Security-Policy": policy, "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin", "X-Robots-Tag": "noindex",
    },
  });
}
