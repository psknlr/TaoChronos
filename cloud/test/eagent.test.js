// Exercise the iframe in its own global scope. All requests are intercepted before the network.
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import vm from "node:vm";
import { eagentPage, installEagentBridge } from "../site/src/eagent.js";

const PAGE = "https://chat.impf.ai/api/eagent";
const ORIGIN = "https://enzyme.impf.ai";
const HEALTH = "https://chat-api.impf.ai/v1/health";
const CHAT = "https://chat-api.impf.ai/v1/chat/completions";
const PASS = "https://chat.impf.ai/auth/pass";
const TICKET = "mock-private-pass";
const TURN = "38ef2f9f-5b5d-4b6f-804a-8ed9dd21d368";
const BODY = { model: "Tao-R1", stream: true, messages: [{ role: "user", content: "Hi" }] };
const CHECK = { type: "eagent.tao.v1", op: "check" };
const ASK = { ...CHECK, op: "chat", turn: TURN, body: JSON.stringify(BODY) };

test("the login bridge is confined to one HTTPS page and one embedding origin", async () => {
  for (const url of [PAGE + "/", PAGE.replace("https:", "http:"), PAGE.replace("chat.", "other.")]) {
    assert.equal(eagentPage(new Request(url)), null);
  }
  assert.equal(eagentPage(new Request(PAGE, { method: "POST" })).status, 405);
  const page = eagentPage(new Request(PAGE));
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /^text\/html/i);
  assert.match(page.headers.get("cache-control"), /no-store/i);
  assert.equal(page.headers.has("x-frame-options"), false);
  const policy = page.headers.get("content-security-policy");
  assert.match(policy, /(?:^|;)\s*frame-ancestors https:\/\/enzyme\.impf\.ai\s*(?:;|$)/);
  const nonce = /'nonce-([^']+)'/.exec(policy)?.[1];
  assert.ok(nonce);
  const html = await page.text();
  assert.equal(/<script\b[^>]*\bnonce=["']([^"']+)/i.exec(html)?.[1], nonce);
  assert.notEqual(eagentPage(new Request(PAGE)).headers.get("content-security-policy"), policy);
});

function frame({ signedIn = true } = {}) {
  const requests = [], replies = [], broadcasts = [];
  let receive;
  const parent = { postMessage: data => broadcasts.push(data) };
  const location = new URL(PAGE);
  const window = {
    location, parent, top: parent,
    addEventListener(type, handler) { if (type === "message") receive = handler; },
  };
  const fetch = async (input, init) => {
    const req = new Request(input instanceof Request ? input : new URL(input, PAGE), init);
    requests.push(req);
    if (req.url === PASS) {
      return signedIn ? Response.json({ pass: TICKET }) : Response.json({ error: "session" }, { status: 401 });
    }
    if (req.url === HEALTH) return Response.json({ ok: true, configured: true, model: "Tao-R1", models: ["Tao-R1"] });
    if (req.url === CHAT) {
      const event = JSON.stringify({ model: "Tao-R1", choices: [{ index: 0, delta: { content: "Hello" }, finish_reason: "stop" }] });
      return new Response(`data: ${event}\n\ndata: [DONE]\n\n`, { headers: { "Content-Type": "text/event-stream" } });
    }
    throw new Error("unexpected request");
  };
  Object.assign(window, { fetch, self: window });
  vm.runInNewContext(`(${installEagentBridge.toString()})();`, {
    window, self: window, parent, location, fetch, Response, Request, Headers, URL, crypto, TextDecoder, TextEncoder,
    AbortController, AbortSignal, setTimeout, clearTimeout, ReadableStream,
  });
  assert.equal(typeof receive, "function");
  async function send(data, overrides = {}) {
    const port = { postMessage: x => replies.push(structuredClone(x)), start() {}, close() {}, addEventListener() {} };
    await receive({ origin: ORIGIN, source: parent, data, ports: [port], ...overrides });
    await tick(); // event listeners can also launch a promise without returning it
    assert.ok(!JSON.stringify([replies, broadcasts]).includes(TICKET), "the account pass stays inside the frame");
  }
  return { send, requests, replies };
}

test("a different origin, wrong window, missing port or unknown protocol cannot fetch a pass", async () => {
  const f = frame();
  await f.send(CHECK, { origin: ORIGIN + ".invalid" });
  await f.send(CHECK, { source: {} });
  await f.send(CHECK, { ports: [] });
  await f.send({ ...CHECK, type: "unknown" });
  assert.equal(f.requests.length, 0);
  assert.ok(!f.replies.some(x => x.status === 200));
});

test("check verifies the session and public health without using a model call", async () => {
  const f = frame();
  await f.send(CHECK);
  assert.deepEqual(f.requests.map(r => r.method + " " + r.url).sort(), ["GET " + HEALTH, "POST " + PASS]);
  assert.ok(f.replies.some(x => x.status === 200));
});

test("only the fixed Tao-R1 relay receives the short-lived pass and turn", async () => {
  const f = frame();
  await f.send(ASK);
  assert.deepEqual(f.requests.map(r => r.method + " " + r.url), ["POST " + PASS, "POST " + CHAT]);
  const req = f.requests[1];
  assert.equal(req.headers.get("x-tao-account"), TICKET);
  assert.equal(req.headers.get("x-tao-turn"), TURN);
  assert.ok([...req.headers.keys()].every(name => ["x-tao-account", "x-tao-turn", "content-type", "accept"].includes(name)));
  const sent = await req.json();
  assert.equal(sent.model, BODY.model);
  assert.deepEqual(sent.messages, BODY.messages);
  assert.ok(f.replies.some(x => x.status === 200));
});

test("a signed-out browser gets a 401 and cannot reach completions", async () => {
  const f = frame({ signedIn: false });
  await f.send(ASK);
  assert.deepEqual(f.requests.map(r => r.url), [PASS]);
  assert.ok(f.replies.some(x => x.status === 401));
});

test("other operations and models are never forwarded", async () => {
  const f = frame();
  await f.send({ ...ASK, op: "arbitrary" });
  await f.send({ ...ASK, body: JSON.stringify({ ...BODY, model: "another-model" }) });
  assert.ok(f.requests.every(r => r.url === PASS));
  assert.ok(!f.replies.some(x => x.status === 200));
});
