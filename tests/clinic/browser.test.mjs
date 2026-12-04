// TaoClin in Chromium (web/js/view/clinic.js; docs/clinic.md): its own place below 科研综述, the synthetic walkthrough
// from the facts to the follow-up — the urgent question answered first, the plan frozen before any suggestion, the one
// reminder, the comparison, the decision signed, a follow-up — kept in this browser's own database, an identifier
// refused and not stored, and not one request carrying any of it: the page asks the server for its own files and
// nothing else.  And the same workspace in English.  Skipped where Playwright is not installed (it is a dev tool, not
// a dependency); run: NODE_PATH=$(npm root -g) node --test tests/clinic/browser.test.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";

const WEB = new URL("../../web/", import.meta.url).pathname;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".wasm": "application/wasm" };

let chromium = null;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); } catch { /* not installed: skipped */ }
const executablePath = process.env.TAOCHRONOS_CHROMIUM || undefined; // as the Python browser tests take it; else Playwright's own

/** The page's own files, and nothing else (every other path is a 404). */
function serve() {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    const url = new URL(req.url, "http://x");
    const file = path.join(WEB, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
    if (req.method !== "GET" || !file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, seen, base: `http://127.0.0.1:${server.address().port}` })));
}

async function page(browser, base, lang = "zh-CN") {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: lang });
  await ctx.addInitScript(() => { localStorage.setItem("tc.consent", JSON.stringify({ v: 1, logs: false, at: "2026-12-04T00:00:00Z" })); });
  const p = await ctx.newPage();
  const errors = [], requests = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("request", (r) => requests.push({ method: r.method(), url: r.url(), body: r.postData() || "" }));
  return { p, ctx, errors, requests };
}

test("the clinic in Chromium: the walkthrough end to end, kept in this browser, nothing sent anywhere", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const { p, errors, requests } = await page(browser, base);
    await p.goto(`${base}/`);
    // its own place in the sidebar, directly below the review and above diet
    const order = await p.$$eval("#new-review, #new-clinic, #new-diet", (els) => els.map((e) => e.id));
    assert.deepEqual(order, ["new-review", "new-clinic", "new-diet"]);
    await p.click("#new-clinic");
    await p.waitForSelector(".clinic-ws");
    assert.match(p.url(), /#\/clinic$/);
    await p.click('[data-k="demo"]');
    await p.waitForSelector(".clinic-enc");
    assert.match(p.url(), /#\/clinic\/cl_[a-z0-9]+$/);
    // before the plan is frozen, no suggestion is on the page
    assert.equal(await p.$(".p-missed"), null);
    await p.click('[data-k="tab:plan"]');
    await p.click('[data-k="freeze"]');
    await p.waitForSelector(".p-missed");
    // the urgent question first; then the walking question
    await p.click('[data-k="ans:hot_joint:absent"]');
    await p.click('[data-k="ans:walk_difficulty:present"]');
    await p.waitForFunction(() => document.querySelector(".p-missed")?.innerText.includes("0.701"));
    const missed = await p.innerText(".p-missed");
    assert.ok(missed.includes("评估助行器（如手杖）"), missed);
    await p.click('[data-k="ct:compare"]');
    assert.ok((await p.innerText(".p-cases")).includes("关键不一致"));
    // the decision: the reminder accepted, weight management not, signed by a role
    await p.click('[data-k="tab:decision"]');
    await p.click('[data-k="v:walking_aid:accept"]');
    await p.click('[data-k="v:weight:reject"]');
    await p.click('[data-k="decide"]');
    await p.click('[data-k="tab:followup"]');
    await p.fill('[data-k="fu-walk"]', "900");
    await p.fill('[data-k="fu-pain"]', "3");
    await p.click('[data-k="fu-outcome:better"]');
    await p.click('[data-k="fu-used:walking_aid"]');
    await p.click('[data-k="fu-save"]');
    // a telephone number in the patient's words is refused and not kept
    await p.click('[data-k="tab:facts"]');
    await p.fill('[data-k="goalNote"]', "电话 13812345678");
    await p.locator('[data-k="goalNote"]').blur();
    await p.waitForTimeout(400);
    const kept = await p.evaluate(() => new Promise((resolve) => {
      const req = indexedDB.open("taoclin", 1);
      req.onsuccess = () => {
        const all = req.result.transaction("encounters").objectStore("encounters").getAll();
        all.onsuccess = () => resolve(all.result);
      };
    }));
    assert.equal(kept.length, 1);
    const rec = kept[0];
    assert.deepEqual(rec.decision.final, ["education", "exercise", "topical_nsaid", "review", "walking_aid"]);
    assert.equal(rec.decision.verdicts.weight.verdict, "reject");
    assert.equal(rec.followups.length, 1);
    assert.equal(rec.goalNote, "想自己走到附近的市场");
    assert.ok(!JSON.stringify(rec).includes("13812345678"));
    // nothing left the page: the server was asked for its own files, by GET, and nothing else was asked of anyone
    for (const r of requests) {
      assert.ok(r.url.startsWith(base) || r.url.startsWith("data:") || r.url.startsWith("blob:"), r.url);
      assert.equal(r.method, "GET", r.url);
      assert.ok(!r.url.includes("13812345678") && !r.url.includes("DEMO-62"), r.url);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("silent mode records what it does not show; the medicines' review waits for the freeze; a pseudonym that is a number is refused", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const { p, errors } = await page(browser, base);
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    await p.click('[data-k="demo"]');
    await p.waitForSelector(".clinic-enc");
    // before the plan is frozen, the medicines carry no mark of their review (the cold remedy would be held)
    assert.equal(await p.$(".clinic-meds .tag.held, .clinic-meds tr.sev-hold, .clinic-meds tr.sev-block, .clinic-meds tr.held"), null);
    // a mobile number as the pseudonym: refused, and written nowhere
    await p.fill('[data-k="patient"]', "13800138000");
    await p.locator('[data-k="patient"]').blur();
    await p.waitForTimeout(300);
    assert.equal(await p.inputValue('[data-k="patient"]'), "DEMO-62");
    // silent mode: frozen, the support computed and recorded, nothing of it shown
    await p.click('[data-k="tab:plan"]');
    await p.click('[data-k="silent"]');
    await p.click('[data-k="freeze"]');
    await p.waitForSelector(".clinic-decision");
    assert.equal(await p.$(".p-missed"), null);
    await p.click('[data-k="tab:facts"]');
    assert.equal(await p.$(".clinic-meds .tag.held, .clinic-meds tr.held"), null);
    await p.waitForTimeout(300);
    const [rec] = await p.evaluate(() => new Promise((resolve) => {
      const req = indexedDB.open("taoclin", 1);
      req.onsuccess = () => {
        const all = req.result.transaction("encounters").objectStore("encounters").getAll();
        all.onsuccess = () => resolve(all.result);
      };
    }));
    assert.equal(rec.patient, "DEMO-62");
    assert.ok(rec.shown.length >= 1 && rec.shown.every((x) => x.items.length && x.items.every((i) => i.startsWith("silent:"))), JSON.stringify(rec.shown));
    assert.ok(rec.shown[0].items.some((i) => i.startsWith("silent:pending:")));
    assert.ok(!JSON.stringify(rec).includes("13800138000"));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("the clinic in English: the workspace's own words translated, the proper nouns romanised", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const { p, errors } = await page(browser, base, "en-GB");
    await p.goto(`${base}/?lang=en#/clinic`);
    await p.waitForSelector(".clinic-ws");
    await p.click('[data-k="demo"]');
    await p.waitForSelector(".clinic-enc");
    await p.click('[data-k="tab:plan"]');
    await p.click('[data-k="freeze"]');
    await p.click('[data-k="ans:hot_joint:absent"]');
    await p.click('[data-k="ans:walk_difficulty:present"]');
    await p.waitForFunction(() => document.querySelector(".p-missed")?.innerText.includes("0.701"));
    assert.ok((await p.innerText(".p-missed")).includes("Assess for a walking aid (e.g. a cane)"));
    // outside quotations from the classical texts and the proper nouns written with their romanisation, no Chinese
    const stray = await p.evaluate(() => {
      const out = [];
      const walker = document.createTreeWalker(document.querySelector(".clinic-ws"), NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = n.textContent.trim();
        if (!/[㐀-鿿]/.test(t)) continue;
        if (n.parentElement.closest(".quote, blockquote, q, .clinic-quote")) continue;
        if (/[A-Za-z]/.test(t)) continue; // a proper noun with its romanisation, or a code beside it
        out.push(t);
      }
      return out;
    });
    assert.deepEqual(stray, []);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});
