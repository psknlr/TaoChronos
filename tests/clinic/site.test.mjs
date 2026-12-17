// TaoClin on a built site (taochronos web build): the consultation's assistant asks for a search of the classical corpus,
// the page runs it in the browser's own runtime (Pyodide in a worker, the 要籍语料), and the passages come back as the
// evidence its next request carries — kept with the encounter, the search written to its audit.  What the readiness
// check's "古籍检索" means, end to end.  Needs a built site and Playwright, so it runs only when asked:
//   taochronos web build -o _site --pyodide self
//   TAOCLIN_SITE=_site NODE_PATH=$(npm root -g) node --test tests/clinic/site.test.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";

const SITE = process.env.TAOCLIN_SITE ? path.resolve(process.env.TAOCLIN_SITE) : "";
let chromium = null;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); } catch { /* not installed: skipped */ }
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css",
  ".json": "application/json", ".wasm": "application/wasm", ".zip": "application/zip", ".whl": "application/zip", ".gz": "application/gzip", ".svg": "image/svg+xml" };

test("on the built site: the assistant's search runs in this browser's runtime, and its passages are the next request's evidence", {
  skip: (!SITE && "TAOCLIN_SITE is not set (a built site)") || (!chromium && "Playwright is not installed"), timeout: 600_000 }, async () => {
  const asked = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    if (req.method === "POST" && url.pathname === "/mock/v1/chat/completions") {
      let body = "";
      req.on("data", (d) => { body += d; });
      req.on("end", () => {
        const user = JSON.parse(body).messages.find((m) => m.role === "user")?.content || "";
        const c = JSON.parse(user.slice(user.indexOf("{")));
        asked.push({ search: c.search, evidence: c.evidence.map((e) => e.id) });
        const reply = c.search && !c.evidence.length ? { action: "search", queries: ["頭痛"] }
          : { action: "ask", say: "", questions: [{ text: "头痛是否晨起最重？", finding: "晨起头痛最重", flag: "" }], facts: [] };
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify(reply) }, finish_reason: "stop" }] }));
      });
      return;
    }
    const file = path.join(SITE, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
    if (!file.startsWith(SITE) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: process.env.TAOCHRONOS_CHROMIUM || undefined });
  try {
    const hospital = { id: "custom-hosp", label: "Hospital model", format: "openai", base_url: `${base}/mock/v1`, full_url: false, model: "clin-1", headers: {},
      extra_body: {}, max_tokens_param: "max_tokens", reasoning: null, vision: false };
    const ctx = await browser.newContext({ locale: "zh-CN" });
    await ctx.addInitScript((s) => {
      localStorage.setItem("tc.consent", JSON.stringify({ v: 1, logs: false, at: "2026-12-04T00:00:00Z" }));
      localStorage.setItem("tc.clinic.mode", JSON.stringify("guide"));
      localStorage.setItem("tc.clinic.cmode", JSON.stringify("full")); // the whole consultation (its own composer), not the agent's
      localStorage.setItem("tc.settings", JSON.stringify(s));
    }, { provider: "custom-hosp", customProviders: [hospital] });
    const p = await ctx.newPage();
    const errors = [], requests = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("request", (r) => requests.push({ method: r.method(), url: r.url() }));
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    await p.click('[data-k="demo-general"]');
    await p.waitForSelector(".clinic-guide.consult");
    await p.click('[data-k="ai-enable"]');
    await p.waitForSelector(".cg-assistant.on");
    await p.fill('[data-k="c-say"]', "头痛三天");
    await p.click('[data-k="c-send"]');
    await p.waitForSelector(".cg-msg.ai", { timeout: 300_000 });
    const rec = await p.evaluate(() => new Promise((resolve) => {
      const q = indexedDB.open("taoclin", 1);
      q.onsuccess = () => { const a = q.result.transaction("encounters").objectStore("encounters").getAll(); a.onsuccess = () => resolve(a.result[0]); };
    }));
    assert.equal(asked.length, 2);
    assert.ok(asked[1].evidence.length > 0, "the second request carries the passages");
    assert.deepEqual(rec.consult.evidence.map((e) => e.id), asked[1].evidence);
    assert.ok(rec.consult.evidence.every((e) => e.text.length > 0));
    assert.ok(rec.audit.some((a) => a.what === "corpus search" && /頭痛 → [1-9]/.test(a.detail)));
    // the search never left the page: every request but the approved model's is a GET of the site's own files
    for (const r of requests) assert.ok((r.method === "GET" && r.url.startsWith(base)) || r.url.startsWith(`${base}/mock/`), r.url);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});
