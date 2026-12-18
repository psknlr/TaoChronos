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

/**
 * The page's own files, and nothing else (every other path is a 404) — but for a stand-in for an institution's approved
 * model at /mock/v1 (OpenAI's format, answering whole), which records what it was sent.
 */
function serve({ relay = false } = {}) {
  const seen = [], asked = [];
  let base = "";
  const server = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    const url = new URL(req.url, "http://x");
    // a stand-in for the site's own default service (the relay, ADR 0056) where a test asks for one: named by site.json,
    // up by its health, Tao-R1 its model; nobody signs in here
    if (relay && req.method === "GET" && url.pathname === "/site.json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ relay: base }));
      return;
    }
    if (relay && req.method === "GET" && url.pathname === "/v1/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, model: "Tao-R1", models: ["Tao-R1"], default: "Tao-R1", accounts: false, logs: true, limits: { per_day: 600 }, max_output_tokens: 8192 }));
      return;
    }
    if (req.method === "POST" && (url.pathname === "/mock/v1/chat/completions" || (relay && url.pathname === "/v1/chat/completions"))) {
      let body = "";
      req.on("data", (d) => { body += d; });
      req.on("end", () => {
        const j = JSON.parse(body);
        Object.defineProperties(j, { path: { value: url.pathname }, headers: { value: req.headers } }); // where it was sent, and with what
        asked.push(j);
        const system = j.messages.find((m) => m.role === "system")?.content || "";
        if (system.includes("during a consultation")) {
          const user = j.messages.find((m) => m.role === "user")?.content || "";
          const c = JSON.parse(user.slice(user.indexOf("{")));
          const answer = () => {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify(consultReply(c)) }, finish_reason: "stop" }] }));
          };
          if (c.complaint.includes("慢") && c.mode === "next") setTimeout(answer, 1500); else answer();
          return;
        }
        // the agent (ADR 0055): its turns and its documents' rewrites, streamed when asked to stream
        if (system.includes("conversational agent of TaoClin") || system.includes("You rewrite") || system.includes("You write a short summary")) {
          const user = j.messages.find((m) => m.role === "user")?.content || "";
          const content = system.includes("conversational agent of TaoClin") ? agentReply(user) : docReply(user, system);
          if (!j.stream) {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] }));
            return;
          }
          res.writeHead(200, { "content-type": "text/event-stream" });
          (async () => {
            for (const piece of content.match(/[\s\S]{1,5}/g) || []) {
              res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: piece } }] })}\n\n`);
              await new Promise((r) => setTimeout(r, 12));
            }
            res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
            res.end("data: [DONE]\n\n");
          })();
          return;
        }
        const content = system.includes("free-text account")
          ? JSON.stringify({ findings: { activity_pain: "present", walk_difficulty: "present", stairs_difficulty: "present", nosuch: "present" }, age: 62, sex: "female",
            bmi: null, goals: ["walk", "nosuch"], meds: [{ product: "valsartan", status: "current" }], unmatched: ["想去市场"] })
          : JSON.stringify({ answer: "提示助行器评估，是因为步行困难且目标是独立步行（NICE NG226 1.3.10）。也有人用曲马多止痛。", cites: ["ng226", "made_up"] });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] }));
      });
      return;
    }
    const file = path.join(WEB, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
    if (req.method !== "GET" || !file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => {
    base = `http://127.0.0.1:${server.address().port}`;
    resolve({ server, seen, asked, base });
  }));
}

/** The stand-in model as the agent of the knee pathway: by what the physician wrote.  */
function agentReply(user) {
  const said = user.slice(0, user.indexOf("The decision support's state"));
  const block = (o) => `\n\`\`\`json\n${JSON.stringify(o)}\n\`\`\``;
  if (said.includes("布洛芬")) return `可以用布洛芬 400mg，每日三次。${block({ facts: [], asks: [], cites: [] })}`;
  if (said.includes("用什么方")) return `可以考虑独活寄生汤。${block({ facts: [], asks: [], cites: [] })}`;
  if (said.includes("为什么")) {
    const state = JSON.parse(user.slice(user.indexOf("{", user.indexOf("The decision support's state"))));
    return `运动是核心治疗之一，依据指南。也有人用曲马多。${block({ facts: [], asks: [], cites: [Object.keys(state.sources)[0], "made_up"] })}`;
  }
  // the facts it reads: one in the physician's words the page's own reader does not read, one in words never written
  return `先排除急症：请确认关节有无发热。骨性膨大已读出，请核对。${block({ facts: [
    { id: "bony_enlargement", state: "present", words: "膝盖骨头变大了" }, { id: "night_pain", state: "present", words: "晚上疼得睡不着" }],
    asks: ["hot_joint", "made_up"], cites: [] })}`;
}

/** The stand-in model on a draft: the handout's plain words rewritten well; a note's summary that adds a medicine.  */
function docReply(user, system) {
  if (system.includes("You write a short summary")) return "双膝疼痛半年，下楼时加重。可加用曲马多。";
  return "# 给患者的说明\n\n## 今天的情况\n今天我们一起看了你的膝盖。\n\n## 你可以做的\n每天按医生教的方法运动。";
}

/** The stand-in model's turns in a consultation: by what the physician asked for (the case's `mode`).  */
function consultReply(c) {
  // a case of black stools: the assistant reads melaena in the clinician's words — present, not yet confirmed
  if (c.complaint.includes("黑便") && c.mode === "next") return { action: "ask", say: "", questions: [], facts: [{ text: "黑便", state: "present", flag: "melaena" }] };
  const odd = c.complaint.includes("慢");
  if (c.mode === "plan" && odd) {
    return { action: "plan", say: "", items: [{ kind: "medicine", text: "布洛芬，按需", why: "止痛", cites: [] },
      { kind: "medicine", text: "避免阿司匹林", why: "胃出血风险", cites: [] }, { kind: "nondrug", text: "头痛日记", why: "", cites: [] }] };
  }
  if (c.mode === "assess" && odd) return { action: "assess", say: "患者名字是张三。以下供参考。", differential: [{ name: "紧张型头痛", likelihood: "high", for: [], against: [], next: "" }], questions: [], facts: [] };
  if (c.mode === "plan") {
    return { action: "plan", say: "方案草案如下，由医师判断。", items: [
      { kind: "nondrug", text: "规律作息，放松训练", why: "紧张型头痛的非药物处理", cites: [] },
      { kind: "medicine", text: "布洛芬，按需", why: "急性期止痛", cites: [] },
      { kind: "medicine", text: "对乙酰氨基酚 500mg 每日三次", why: "", cites: [] },
      { kind: "formula", text: "川芎茶调散", why: "风邪头痛", cites: [] },
      { kind: "safety", text: "突发剧烈头痛、发热颈强或肢体无力，立即就诊", why: "", cites: [] },
      { kind: "investigation", text: "头颅 MRI", why: "排除继发性头痛", cites: ["made_up"] }] };
  }
  if (c.mode === "assess") {
    return { action: "assess", say: "以下供参考。", differential: [
      { name: "紧张型头痛", likelihood: "high", for: ["胀痛", "睡眠差、紧张"], against: [], next: "头痛日记" },
      { name: "偏头痛", likelihood: "moderate", for: [], against: ["无恶心呕吐"], next: "有无畏光畏声" }],
      tcm: { pattern: "肝阳上亢", basis: ["紧张"], cites: ["made_up"] }, questions: [], facts: [] };
  }
  return { action: "ask", say: "先排除危险信号。", questions: [
    { text: "是否突然剧烈头痛、5分钟内达到最重？", finding: "雷击样头痛", flag: "thunderclap" },
    { text: "头痛是否晨起最重？", finding: "晨起头痛最重", flag: "" }],
    facts: [{ text: "头痛三天", state: "present", flag: "" }, { text: "发热", state: "absent", flag: "fever" }, { text: "胡编", state: "present", flag: "nosuch" }] };
}

async function page(browser, base, lang = "zh-CN", { mode = "form", settings = null, gmode = "step", cmode = "full" } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: lang });
  await ctx.addInitScript(([mode, settings, gmode, cmode]) => {
    localStorage.setItem("tc.consent", JSON.stringify({ v: 1, logs: false, at: "2026-12-04T00:00:00Z" }));
    localStorage.setItem("tc.clinic.mode", JSON.stringify(mode));
    // the guided view's own modes: the steps, unless a test asks for the agent, the desk or the quick mode; a
    // consultation whole, unless a test asks for its agent
    localStorage.setItem("tc.clinic.gmode", JSON.stringify(gmode));
    localStorage.setItem("tc.clinic.cmode", JSON.stringify(cmode));
    if (settings) localStorage.setItem("tc.settings", JSON.stringify(settings));
  }, [mode, settings, gmode, cmode]);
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
    // the cold remedy, proposed and on hold (its strength unverified): not signed until the handoff says who resolves it
    assert.equal(await p.$eval('[data-k="decide"]', (b) => b.disabled), true);
    await p.fill('[data-k="handoff"]', "药师——核对感冒药的成分与含量");
    await p.locator('[data-k="handoff"]').blur();
    await p.waitForFunction(() => !document.querySelector('[data-k="decide"]').disabled);
    await p.click('[data-k="decide"]');
    await p.click('[data-k="tab:followup"]');
    // the card's four-line note first, then the detailed measures of the same visit: one follow-up, not two
    await p.click('[data-k="fc-none"]');
    await p.click('[data-k="fc-outcome:better"]');
    await p.fill('[data-k="fc-next"]', "2026-12-28");
    await p.locator('[data-k="fc-next"]').blur();
    await p.fill('[data-k="fc-owner"]', "主治医师");
    await p.locator('[data-k="fc-owner"]').blur();
    await p.waitForSelector('[data-k="fc-confirm"]:not([disabled])');
    await p.click('[data-k="fc-confirm"]');
    await p.waitForSelector('[data-k="fc-again"]');
    await p.click('[data-k="fu-detail"]');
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
    assert.equal(rec.followups.length, 1); // the note and the measures of one visit: one follow-up
    assert.deepEqual([rec.followups[0].walk, rec.followups[0].summary.length, rec.followups[0].outcome], [900, 4, "better"]);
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
    // frozen with the urgent question (a hot joint) not yet answered: routine care closed — every routine item recorded
    // as paused (the independent review: a closed gate pauses every tier)
    assert.ok(rec.shown[0].items.some((i) => i.startsWith("silent:suppressed:")), JSON.stringify(rec.shown[0].items));
    assert.ok(!JSON.stringify(rec).includes("13800138000"));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

/** The encounters kept in this browser's own database. */
const kept = (p) => p.evaluate(() => new Promise((resolve) => {
  const req = indexedDB.open("taoclin", 1);
  req.onsuccess = () => {
    const all = req.result.transaction("encounters").objectStore("encounters").getAll();
    all.onsuccess = () => resolve(all.result);
  };
}));

test("the guided mode: questions one at a time, symptoms clicked, the plan first, then prescriptions and cases to click; signed", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const { p, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide" });
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    await p.click('[data-k="demo"]');
    await p.waitForSelector(".clinic-guide");
    await p.click('[data-k="g-next:basics"]');
    // the symptoms clicked to select: present, and clicked again, unknown
    await p.click('[data-k="sym:walk_difficulty"]');
    await p.click('[data-k="sym:stairs_difficulty"]');
    await p.click('[data-k="sym:stairs_difficulty"]');
    await p.click('[data-k="g-next:symptoms"]');
    // an urgent rule not yet ruled out asks first
    assert.ok(await p.$('.cg-msg.pending [data-k="ans:hot_joint:absent"]'));
    await p.click('[data-k="ans:hot_joint:absent"]');
    await p.click('[data-k="g-next:goals"]');
    await p.click('[data-k="g-next:meds"]');
    // nothing is suggested before the plan is frozen
    assert.equal(await p.$(".cg-rx"), null);
    assert.equal(await p.$(".cg-pick"), null);
    await p.click('[data-k="g-freeze"]');
    await p.waitForSelector(".cg-rx");
    assert.ok((await p.innerText(".cg-pick")).includes("评估助行器（如手杖）"));
    // the candidates: the pathway's medicines with their products, the formulas of the supported pattern (痛痹), the cases
    const rx = await p.$$eval("[data-k^='rx']", (els) => els.map((e) => e.dataset.k));
    for (const k of ["rx-p:diclofenac_gel", "rx-p:ibuprofen", "rx-a:ia_steroid", "rx:juanbi_tang", "rx:wutou_tang"]) assert.ok(rx.includes(k), k);
    assert.ok((await p.innerText(".cg-rx")).includes("《明医指掌》"));
    assert.ok((await p.innerText(".cg-cases")).includes("薛己"));
    // a formula clicked: proposed, checked, no amount
    await p.click('[data-k="rx:juanbi_tang"]');
    await p.waitForFunction(() => document.querySelector('[data-k="rx:juanbi_tang"]')?.getAttribute("aria-pressed") === "true");
    // the reminder accepted, weight management not, then signed
    await p.click('[data-k="v:walking_aid:accept"]');
    await p.click('[data-k="v:weight:reject"]');
    assert.equal(await p.$eval('[data-k="g-sign"]', (b) => b.disabled), true); // the cold remedy on hold: a handoff first
    await p.fill('[data-k="g-handoff"]', "药师——核对感冒药的成分与含量");
    await p.locator('[data-k="g-handoff"]').blur();
    await p.waitForFunction(() => !document.querySelector('[data-k="g-sign"]').disabled);
    await p.click('[data-k="g-sign"]');
    await p.waitForSelector('[data-k="g-followup"]');
    const [rec] = await kept(p);
    assert.deepEqual(rec.decision.final, ["education", "exercise", "topical_nsaid", "review", "walking_aid"]);
    const formula = rec.meds.find((m) => m.product === "juanbi_tang");
    assert.equal(formula.status, "proposed");
    assert.ok(formula.items.length && formula.items.every((i) => i.mg === null));
    assert.ok(rec.findings.walk_difficulty.state === "present" && !rec.findings.stairs_difficulty);
    assert.ok(rec.audit.some((a) => a.what === "selected" && a.detail === "+juanbi_tang"));
    // once signed, nothing more can be picked
    assert.ok(await p.$$eval("[data-k^='rx']", (els) => els.length > 0 && els.every((e) => e.disabled)));
    for (const r of requests) assert.equal(r.method, "GET", r.url);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("the assistant: an approved model only; the intake confirmed item by item; an identifier never sent; an explanation with its sources", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base, asked } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const hospital = { id: "custom-hosp", label: "Hospital model", format: "openai", base_url: `${base}/mock/v1`, full_url: false, model: "clin-1", headers: {},
      extra_body: {}, max_tokens_param: "max_tokens", reasoning: null, vision: false };
    const { p, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide", settings: { provider: "custom-hosp", customProviders: [hospital] } });
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    await p.click('[data-k="demo"]');
    await p.waitForSelector(".clinic-guide");
    // off until approved: no intake box; approving is one click on a button that names the confirmation
    assert.equal(await p.$('[data-k="ai-text"]'), null);
    assert.ok((await p.innerText(".cg-assistant")).includes("Hospital model · clin-1"));
    assert.ok((await p.innerText('[data-k="ai-enable"]')).includes("机构已批准"));
    await p.click('[data-k="ai-enable"]');
    await p.waitForSelector(".cg-assistant.on");
    await p.click('[data-k="g-next:basics"]');
    // an identifier in the account: refused before anything is sent
    await p.fill('[data-k="ai-text"]', "电话 13812345678，左膝痛");
    await p.click('[data-k="ai-extract"]');
    await p.waitForTimeout(300);
    assert.equal(asked.length, 0);
    // the account told in words: what the model proposes is shown, and kept only as confirmed
    await p.fill('[data-k="ai-text"]', "62岁女性，左膝活动时痛，走不到市场，上下楼也难；在吃缬沙坦。");
    await p.click('[data-k="ai-extract"]');
    await p.waitForSelector(".cg-confirm");
    assert.equal(asked.length, 1);
    assert.ok(asked[0].messages.some((m) => m.content.includes("走不到市场")));
    const chips = await p.$$eval(".cg-confirm [data-k^='ai-keep:']", (els) => els.map((e) => `${e.dataset.k}:${e.getAttribute("aria-pressed")}`));
    // offered: only what is not yet recorded, none of it picked; what the demo already records (her age, her pain, her
    // valsartan) is not offered again
    assert.ok(chips.includes("ai-keep:f:stairs_difficulty:false") && chips.includes("ai-keep:f:walk_difficulty:false"), chips.join(" "));
    assert.ok(!chips.some((k) => k.includes("nosuch") || k.includes("activity_pain") || k.includes("valsartan") || k.includes("age")), chips.join(" "));
    assert.equal(await p.$eval('[data-k="ai-confirm"]', (b) => b.disabled), true);
    await p.click('[data-k="ai-keep:f:walk_difficulty"]'); // only this one
    await p.click('[data-k="ai-confirm"]');
    await p.waitForFunction(() => !document.querySelector(".cg-confirm"));
    let [rec] = await kept(p);
    assert.equal(rec.findings.walk_difficulty.state, "present");
    assert.equal(rec.findings.stairs_difficulty, undefined);
    assert.ok(rec.audit.some((a) => a.what === "assistant" && a.detail.startsWith("intake → 127.0.0.1")));
    assert.ok(rec.audit.some((a) => a.what === "assistant intake"));
    // then the plan, frozen, and a question about what the support shows
    await p.click('[data-k="g-next:symptoms"]');
    await p.click('[data-k="ans:hot_joint:absent"]');
    await p.click('[data-k="g-next:goals"]');
    await p.click('[data-k="g-next:meds"]');
    await p.click('[data-k="g-freeze"]');
    await p.waitForSelector('[data-k="ai-q"]');
    await p.fill('[data-k="ai-q"]', "为什么提示助行器评估？");
    await p.click('[data-k="ai-ask"]');
    await p.waitForSelector(".cg-msg.ai");
    const answer = await p.innerText(".cg-msg.ai");
    assert.ok(answer.includes("步行困难"), answer);
    assert.ok(answer.includes("NICE NG226") && !answer.includes("made_up"), answer); // only the sources it was given
    assert.ok(answer.includes("曲马多"), answer); // named back: the support did not show it
    assert.equal(asked.length, 2);
    const context = asked[1].messages.find((m) => m.role === "user").content;
    assert.ok(!context.includes("想自己走到附近的市场"), "the patient's own words are not sent with an explanation");
    // every request: the page's files, and the approved model — nothing else, and never anything with the number
    for (const r of requests) {
      assert.ok(r.url.startsWith(base) || r.url.startsWith("data:") || r.url.startsWith("blob:"), r.url);
      assert.ok(r.method === "GET" || r.url === `${base}/mock/v1/chat/completions`, `${r.method} ${r.url}`);
      assert.ok(!r.body.includes("13812345678"));
    }
    [rec] = await kept(p);
    assert.equal(rec.audit.filter((a) => a.what === "assistant").length, 2);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("the quick mode: a new case, symptoms clicked, the urgent questions answered, a recommended plan with its recorded amounts, adopted and signed", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const { p, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide" });
    await p.addInitScript(() => localStorage.setItem("tc.clinic.gmode", JSON.stringify("quick")));
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    // a knee complaint: the knee pack is suggested, and taken
    await p.fill('[data-k="new-complaint"]', "右膝痛半年");
    assert.equal(await p.$eval('[data-k="new-pack"]', (s) => s.value), "knee_pain");
    await p.click('[data-k="new-confirmed"]');
    await p.click('[data-k="new-go"]');
    await p.waitForSelector(".clinic-guide");
    await p.fill('[data-k="g-age"]', "64");
    await p.locator('[data-k="g-age"]').blur();
    await p.click('[data-k="g-sex:female"]');
    await p.fill('[data-k="g-bmi"]', "25.4");
    await p.locator('[data-k="g-bmi"]').blur();
    for (const id of ["activity_pain", "chronic", "worse_cold", "fixed_pain", "tongue_pale", "walk_difficulty", "meds_reconciled"]) await p.click(`[data-k="sym:${id}"]`);
    // the urgent rules not yet ruled out ask first: no plan until they are answered
    assert.equal(await p.$eval('[data-k="q-generate"]', (b) => b.disabled), true);
    for (let i = 0; i < 8; i++) {
      const b = await p.$('.cg-msg.pending [data-k$=":absent"]');
      if (!b) break;
      await b.click();
      await p.waitForTimeout(100);
    }
    await p.click('[data-k="ans:morning_stiff_long:absent"]'); // a key question: what the clinical diagnosis waits on
    // the universal red-flag screen, as every pathway's (the review's A01): the rest asked and absent, in one click
    await p.click('[data-k="rf-none"]');
    await p.click('[data-k="q-generate"]');
    await p.waitForSelector(".cg-msg.plan");
    const plan = await p.innerText(".cg-msg.plan");
    for (const x of ["解释病情与自我管理", "个体化治疗性运动", "体重管理", "蠲痹汤", "當歸（一錢半）", "原书用量", "须先核实"]) assert.ok(plan.includes(x), x);
    // the NSAID allergy, what the first-line medicine waits on, answered in place: the plan redrafts with it
    await p.click('.cg-msg.plan [data-k="ans:allergy_nsaid:absent"]');
    await p.waitForFunction(() => document.querySelector(".cg-msg.plan")?.innerText.includes("双氯芬酸"));
    // no medicine and no formula is ticked by default (the review's D01): the clinician ticks them
    assert.deepEqual([await p.$eval('[data-k="pl:p:diclofenac_gel"]', (b) => b.checked), await p.$eval('[data-k="pl:f:juanbi_tang"]', (b) => b.checked)], [false, false]);
    await p.click('[data-k="pl:p:diclofenac_gel"]');
    await p.click('[data-k="pl:f:juanbi_tang"]');
    await p.click('[data-k="pl-adopt"]');
    await p.waitForSelector('[data-k="g-sign"]:not([disabled])');
    await p.click('[data-k="g-sign"]');
    await p.waitForSelector('[data-k="g-followup"]');
    const [rec] = await kept(p);
    assert.ok(["education", "exercise", "weight", "review", "topical_nsaid"].every((a) => rec.decision.final.includes(a)), rec.decision.final.join(","));
    assert.deepEqual(rec.meds.filter((m) => m.status === "proposed").map((m) => m.product).sort(), ["diclofenac_gel", "juanbi_tang"]);
    assert.ok(rec.meds.every((m) => m.items.every((i) => i.mg === null)));
    assert.ok(rec.audit.some((a) => a.what === "quick") && rec.audit.some((a) => a.what === "adopted"));
    assert.equal(rec.plan.actions.length, 0); // the record says no plan was written first
    for (const r of requests) assert.equal(r.method, "GET", r.url);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("the recommended plan as decided: a plan written first frozen as it is, the review's cautions, verdicts kept, adopted again in step with the record", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const { p, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide" });
    await p.addInitScript(() => localStorage.setItem("tc.clinic.gmode", JSON.stringify("quick")));
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    // the demo comes with the clinician's own plan: the quick screen shows it and freezes it as it is — not "no plan"
    await p.click('[data-k="demo"]');
    await p.waitForSelector(".clinic-guide");
    assert.ok((await p.innerText(".clinic-guide")).includes("我的初始计划："));
    assert.ok(await p.$('[data-k="g-add-med"]')); // the medicines, which the review needs, are on the quick screen too
    await p.click('[data-k="sym:walk_difficulty"]');
    for (let i = 0; i < 8; i++) {
      const b = await p.$('.cg-msg.pending [data-k$=":absent"]');
      if (!b) break;
      await b.click();
      await p.waitForTimeout(100);
    }
    await p.click('[data-k="q-generate"]');
    await p.waitForSelector(".cg-msg.plan");
    let [rec] = await kept(p);
    assert.ok(!rec.audit.some((a) => a.what === "quick"));
    assert.ok(!(await p.innerText(".clinic-guide")).includes("快速模式：未先写初始计划"));
    // the formula with what the review says of it for this patient: her blood pressure, her diuretic
    const card = await p.innerText(".cg-msg.plan");
    for (const x of ["蠲痹汤", "甘草与利尿剂合用", "甘草（甘草酸）可升高血压", "双氯芬酸"]) assert.ok(card.includes(x), x);
    // weight management rejected before adopting, with its reason: shown unticked, and kept so
    await p.click('[data-k="v:weight:reject"]');
    await p.selectOption('[data-k="vr:weight"]', "declined");
    assert.equal(await p.$eval('[data-k="pl:a:weight"]', (b) => b.checked), false);
    await p.click('[data-k="pl:p:diclofenac_gel"]');
    await p.click('[data-k="pl:f:juanbi_tang"]');
    await p.click('[data-k="pl-adopt"]');
    await p.waitForFunction(() => !document.querySelector('[data-k="pl-adopt"]'));
    [rec] = await kept(p);
    const adopted = rec.audit.filter((a) => a.what === "adopted");
    assert.equal(adopted.length, 1);
    assert.ok(adopted[0].detail.includes("-weight") && adopted[0].detail.includes("proposed +diclofenac_gel,juanbi_tang"), adopted[0].detail);
    // the formula unticked afterwards: adopting again takes back what the adoption added, and says so
    await p.click('[data-k="pl:f:juanbi_tang"]');
    await p.click('[data-k="pl-adopt"]');
    await p.waitForFunction(() => !document.querySelector('[data-k="pl-adopt"]'));
    [rec] = await kept(p);
    assert.ok(!rec.meds.some((m) => m.product === "juanbi_tang"));
    assert.ok(rec.audit.filter((a) => a.what === "adopted")[1].detail.includes("proposed -juanbi_tang"));
    // signed: the reminder's verdict and its reason as given, the medicine as adopted
    await p.fill('[data-k="g-handoff"]', "药师——核对感冒药的成分与含量");
    await p.locator('[data-k="g-handoff"]').blur();
    await p.waitForFunction(() => !document.querySelector('[data-k="g-sign"]').disabled);
    await p.click('[data-k="g-sign"]');
    await p.waitForSelector('[data-k="g-followup"]');
    [rec] = await kept(p);
    assert.deepEqual(rec.decision.verdicts.weight, { verdict: "reject", reason: "declined" });
    assert.ok(!rec.decision.final.includes("weight") && rec.decision.final.includes("walking_aid"));
    assert.deepEqual(rec.meds.filter((m) => m.status === "proposed" && m.id.startsWith("sel_")).map((m) => m.product), ["diclofenac_gel"]);
    for (const r of requests) assert.equal(r.method, "GET", r.url);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("nothing routine before the urgent questions; the folded grounds stay open; the approval asks which model and names its address", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const hospital = { id: "custom-hosp", label: "Hospital model", format: "openai", base_url: `${base}/mock/v1`, full_url: false, model: "clin-1", headers: {},
      extra_body: {}, max_tokens_param: "max_tokens", reasoning: null, vision: false };
    const lookalike = { ...hospital, id: "custom-other", base_url: "https://api.openai.example/v1" };
    const { p, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide", settings: { provider: "custom-other", customProviders: [hospital, lookalike] } });
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    // two endpoints named alike: neither is approved by default, each shows where it sends
    await p.click('[data-k="demo"]');
    await p.waitForSelector(".clinic-guide");
    assert.equal(await p.$eval('[data-k="ai-enable"]', (b) => b.disabled), true);
    const options = await p.$$eval('[data-k="ai-model"] option', (os) => os.map((o) => o.textContent));
    assert.ok(options.some((o) => o.includes("api.openai.example")) && options.some((o) => o.includes("127.0.0.1")), options.join(" | "));
    await p.selectOption('[data-k="ai-model"]', "custom-hosp");
    await p.click('[data-k="ai-enable"]');
    await p.waitForSelector(".cg-assistant.on");
    assert.ok((await p.evaluate(() => localStorage.getItem("tc.clinic.model"))).includes("127.0.0.1"));
    // the steps, the urgent question left unanswered: the recommended plan waits for it, with nothing to adopt
    for (const k of ["basics", "symptoms", "goals", "meds"]) await p.click(`[data-k="g-next:${k}"]`);
    await p.click('[data-k="g-freeze"]');
    await p.waitForSelector(".cg-msg.plan");
    const waiting = await p.innerText(".cg-msg.plan");
    assert.ok(waiting.includes("请先回答急症问题") && waiting.includes("尚未排除"), waiting);
    assert.equal(await p.$('[data-k="pl-adopt"]'), null);
    assert.equal(await p.$('[data-k^="pl:p:"]'), null);
    await p.click('.cg-msg.pending [data-k="ans:hot_joint:absent"]');
    await p.waitForSelector('[data-k="pl-adopt"]');
    // a new case in the quick mode: the grounds are folded; opened, they stay open whatever is clicked inside
    await p.click('[data-k="gm:quick"]');
    await p.click("button.new");
    await p.fill('[data-k="new-complaint"]', "右膝痛半年");
    await p.click('[data-k="new-confirmed"]');
    await p.click('[data-k="new-go"]');
    await p.waitForSelector('[data-k="q-generate"]');
    await p.fill('[data-k="g-age"]', "64");
    await p.locator('[data-k="g-age"]').blur();
    for (const id of ["activity_pain", "chronic", "walk_difficulty"]) await p.click(`[data-k="sym:${id}"]`);
    for (let i = 0; i < 8; i++) {
      const b = await p.$('.cg-msg.pending [data-k$=":absent"]');
      if (!b) break;
      await b.click();
      await p.waitForTimeout(100);
    }
    await p.click('[data-k="rf-none"]'); // the red-flag screen, every pathway's: routine care waits on it
    await p.click('[data-k="q-generate"]');
    await p.waitForSelector("details.cg-details");
    await p.click("details.cg-details > summary");
    await p.click('details.cg-details [data-k="ans:morning_stiff_long:absent"]');
    await p.waitForFunction(() => document.querySelector('details.cg-details [data-k="ans:morning_stiff_long:absent"]')?.classList.contains("on")
      || !document.querySelector('details.cg-details [data-k="ans:morning_stiff_long:absent"]'));
    await p.waitForTimeout(150);
    assert.equal(await p.$eval("details.cg-details", (d) => d.open), true);
    for (const r of requests) assert.ok(r.method === "GET" || r.url.startsWith(`${base}/mock/`), r.url);
    assert.ok(!requests.some((r) => r.url.includes("api.openai.example")));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("a consultation in any specialty: the red flags and NEWS2 first, the assistant leading the history, the impression frozen, an assessment and a plan adopted and signed", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base, asked } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const hospital = { id: "custom-hosp", label: "Hospital model", format: "openai", base_url: `${base}/mock/v1`, full_url: false, model: "clin-1", headers: {},
      extra_body: {}, max_tokens_param: "max_tokens", reasoning: null, vision: false };
    const { p, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide", settings: { provider: "custom-hosp", customProviders: [hospital] } });
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    // a new case filed under a specialty, with its complaint: no rule pack, a general consultation
    await p.selectOption('[data-k="new-specialty"]', "neurology");
    await p.fill('[data-k="new-complaint"]', "反复头痛三天");
    await p.click('[data-k="new-confirmed"]');
    await p.click('[data-k="new-go"]');
    await p.waitForSelector(".clinic-guide.consult");
    assert.ok((await p.innerText(".clinic-guide.consult")).includes("神经内科"));
    await p.fill('[data-k="g-age"]', "35");
    await p.locator('[data-k="g-age"]').blur();
    await p.click('[data-k="g-sex:female"]');
    // the vitals, then NEWS2; a heart rate of 135 alone scores 3: urgent, and the routine plan stops
    for (const [k, v] of [["rr", "16"], ["spo2", "98"], ["sbp", "118"], ["hr", "135"], ["temp", "36.6"]]) {
      await p.fill(`[data-k="v-${k}"]`, v);
      await p.locator(`[data-k="v-${k}"]`).blur();
    }
    await p.click('[data-k="v-o2:false"]');
    await p.click('[data-k="v-acvpu:A"]');
    assert.ok((await p.innerText(".clinic-guide.consult")).includes("NEWS2 5–6，或单项 3 分"));
    await p.fill('[data-k="v-hr"]', "76");
    await p.locator('[data-k="v-hr"]').blur();
    await p.waitForFunction(() => !document.querySelector(".cg-msg.urgent"));
    // the assistant, approved, leads the history: its questions answered here, the facts it read confirmed here
    await p.click('[data-k="ai-enable"]');
    await p.waitForSelector(".cg-assistant.on");
    await p.fill('[data-k="c-say"]', "头痛三天，无发热");
    await p.click('[data-k="c-send"]');
    await p.waitForSelector(".cg-msg.ai");
    await p.click('.cg-msg.ai [data-k="ans:thunderclap:absent"]');
    await p.click('.cg-msg.ai [data-k^="qa:"][data-k$=":absent"]');
    const chips = await p.$$eval('[data-k^="cf:"]', (els) => els.map((e) => e.innerText));
    // a red flag by its id only: one the tables do not have is offered as the words it is, to confirm or leave
    assert.deepEqual(chips, ["头痛三天：有", "发热（≥38 ℃）：无", "胡编：有"]);
    await p.click('[data-k="cf:0"]');
    await p.click('[data-k="cf:1"]');
    await p.click('[data-k="cf-keep"]');
    // the rest of the screen in one click; then the impression, frozen, before the assistant assesses or plans
    await p.click('[data-k="rf-none"]');
    assert.equal(await p.$('[data-k="c-plan"]'), null);
    await p.fill('[data-k="c-impression"]', "紧张型头痛可能");
    await p.click('[data-k="c-freeze"]');
    await p.click('[data-k="c-assess"]');
    await p.waitForFunction(() => document.querySelector(".clinic-guide.consult")?.innerText.includes("偏头痛"));
    await p.click('[data-k="c-plan"]');
    await p.waitForSelector('[data-k="cp-adopt"]');
    const card = await p.innerText(".cg-msg.plan");
    assert.ok(card.includes("含剂量，未显示") && !card.includes("500mg"), card);
    assert.equal(await p.$eval('[data-k="cp:i3"]', (b) => b.disabled), true);
    // an item citing a passage the assistant was not given: shown for the discussion, never adopted (the review's F03)
    assert.ok(card.includes("出处未核实"), card);
    assert.deepEqual(await p.$eval('[data-k="cp:i6"]', (b) => [b.disabled, b.checked]), [true, false]);
    // a medicine and a formula: never ticked by default (the review's D01); the clinician ticks them
    assert.deepEqual([await p.$eval('[data-k="cp:i2"]', (b) => b.checked), await p.$eval('[data-k="cp:i4"]', (b) => b.checked), await p.$eval('[data-k="cp:i1"]', (b) => b.checked)], [false, false, true]);
    await p.click('[data-k="cp:i2"]');
    await p.click('[data-k="cp:i4"]');
    await p.click('[data-k="cp-adopt"]');
    if (process.env.TAOCLIN_SHOTS) { // for a person to look at, not asserted
      const ai = await p.$$(".cg-msg.ai");
      for (const [i, el] of ai.entries()) await el.screenshot({ path: `${process.env.TAOCLIN_SHOTS}/consult-ai-${i}.png` });
      await (await p.$(".cg-msg.plan")).screenshot({ path: `${process.env.TAOCLIN_SHOTS}/consult-plan.png` });
    }
    await p.fill('[data-k="cd-diagnosis"]', "紧张型头痛");
    await p.locator('[data-k="cd-diagnosis"]').blur();
    // ibuprofen is held until what an NSAID needs is known: a handoff first
    assert.equal(await p.$eval('[data-k="cd-sign"]', (b) => b.disabled), true);
    await p.fill('[data-k="cd-handoff"]', "医师——补问 NSAID 相关病史");
    await p.locator('[data-k="cd-handoff"]').blur();
    await p.waitForFunction(() => !document.querySelector('[data-k="cd-sign"]')?.disabled);
    await p.click('[data-k="cd-sign"]');
    await p.waitForSelector('[data-k="fc-confirm"]');
    // a follow-up: the red flags asked again, the outcome, the next review and who does it — recorded once, however
    // quickly the button is pressed again
    await p.click('[data-k="fc-none"]');
    await p.click('[data-k="fc-outcome:better"]');
    await p.fill('[data-k="fc-next"]', "2026-12-28");
    await p.locator('[data-k="fc-next"]').blur();
    await p.fill('[data-k="fc-owner"]', "主治医师");
    await p.locator('[data-k="fc-owner"]').blur();
    await p.waitForFunction(() => !document.querySelector('[data-k="fc-confirm"]')?.disabled);
    await p.$eval('[data-k="fc-confirm"]', (x) => { x.click(); x.click(); }); // twice in the same moment
    await p.waitForSelector('[data-k="fc-again"]');
    const [rec] = await kept(p);
    assert.equal(rec.followups.length, 1);
    assert.equal(rec.consult.specialty, "neurology");
    assert.equal(rec.consult.pack, "");
    assert.equal(rec.findings.thunderclap.state, "absent");
    assert.equal(rec.findings.fever.state, "absent");
    assert.ok(rec.consult.notes.some((n) => n.text === "头痛三天" && n.state === "present" && n.by === "assistant"));
    assert.ok(rec.consult.notes.some((n) => n.text === "晨起头痛最重" && n.state === "absent" && n.by === "clinician"));
    assert.ok(!rec.consult.notes.some((n) => n.text === "胡编")); // left unconfirmed: not recorded
    assert.equal(rec.decision.diagnosis, "紧张型头痛");
    assert.deepEqual(rec.decision.items.map((i) => i.by), ["assistant", "assistant", "assistant", "assistant"]);
    assert.ok(!rec.decision.items.some((i) => i.text === "头颅 MRI"));
    assert.ok(rec.meds.some((m) => m.product === "ibuprofen" && m.status === "proposed" && m.id.startsWith("sel_")));
    assert.ok(rec.meds.some((m) => m.product === "custom" && m.name === "川芎茶调散" && m.status === "proposed"));
    assert.ok(!JSON.stringify(rec).includes("500mg")); // no dose the assistant gave is kept
    const turn = rec.consult.turns.find((x) => x.kind === "assess");
    assert.deepEqual(turn.tcm.cites, []); // a citation to nothing it was given is dropped
    const audited = rec.audit.filter((a) => a.what === "assistant").map((a) => a.detail);
    assert.ok(["consult next", "consult assess", "consult plan"].every((x) => audited.some((d) => d.startsWith(x))), audited.join(" | "));
    // what the model was sent: no pseudonym, not the clinician's own impression
    const sent = asked.map((j) => JSON.stringify(j.messages)).join("\n");
    assert.ok(!sent.includes(rec.patient) && !sent.includes("紧张型头痛可能"));
    for (const r of requests) assert.ok(r.method === "GET" || r.url.startsWith(`${base}/mock/`), r.url);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("a consultation's step stays with its own case; facts picked by what they say; a refused message kept; an identifier in an answer withheld; avoiding a medicine proposes none; an adopted one withdrawn with its item", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const hospital = { id: "custom-hosp", label: "Hospital model", format: "openai", base_url: `${base}/mock/v1`, full_url: false, model: "clin-1", headers: {},
      extra_body: {}, max_tokens_param: "max_tokens", reasoning: null, vision: false };
    const { p, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide", settings: { provider: "custom-hosp", customProviders: [hospital] } });
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    await p.fill('[data-k="new-patient"]', "SLOW-1");
    await p.fill('[data-k="new-complaint"]', "头痛（慢）");
    await p.click('[data-k="new-confirmed"]');
    await p.click('[data-k="new-go"]');
    await p.waitForSelector(".clinic-guide.consult");
    await p.click('[data-k="ai-enable"]');
    await p.waitForSelector(".cg-assistant.on");
    // a message with a telephone number is refused, and stays in the box to be corrected
    await p.fill('[data-k="c-say"]', "电话 13812345678");
    await p.click('[data-k="c-send"]');
    assert.equal(await p.$eval('[data-k="c-say"]', (x) => x.value), "电话 13812345678");
    // the step answers slowly: another case opened meanwhile, the answer still goes to the first, and only there
    await p.fill('[data-k="c-say"]', "头痛三天");
    await p.click('[data-k="c-send"]');
    await p.waitForFunction(() => document.querySelector('[data-k="c-send"]')?.disabled);
    await p.click("button.new");
    await p.fill('[data-k="new-patient"]', "OTHER-2");
    await p.click('[data-k="new-confirmed"]');
    await p.click('[data-k="new-go"]');
    await p.waitForTimeout(2200);
    let all = await kept(p);
    const slow = all.find((r) => r.patient === "SLOW-1"), other = all.find((r) => r.patient === "OTHER-2");
    assert.equal(slow.consult.turns.filter((x) => x.role === "agent").length, 1);
    assert.ok(slow.audit.some((a) => a.what === "assistant") && !other.audit.some((a) => a.what === "assistant"));
    // back to it: the facts it read, picked by what they say — recording one does not select the next
    await p.click(".clinic-item >> text=SLOW-1");
    await p.waitForSelector('[data-k="cf:0"]');
    await p.click('[data-k="cf:0"]');
    await p.click('[data-k="cf-keep"]');
    await p.waitForSelector('[data-k="cf:0"]');
    assert.deepEqual(await p.$$eval('[data-k^="cf:"]', (els) => els.map((e) => e.getAttribute("aria-pressed"))), ["false", "false"]);
    assert.equal(await p.$eval('[data-k="cf-keep"]', (x) => x.disabled), true);
    // a temperature of 39 is fever: the screen does not mark it absent with the rest
    await p.fill('[data-k="v-temp"]', "39");
    await p.locator('[data-k="v-temp"]').blur();
    await p.click('[data-k="rf-none"]');
    all = await kept(p);
    assert.notEqual(all.find((r) => r.patient === "SLOW-1").findings.fever?.state, "absent");
    // the impression frozen; an assessment whose words carry a name label: those words withheld, the case still kept
    await p.fill('[data-k="c-impression"]', "紧张型头痛");
    await p.click('[data-k="c-freeze"]');
    await p.click('[data-k="c-assess"]');
    await p.waitForFunction(() => document.querySelector(".clinic-guide.consult")?.innerText.includes("紧张型头痛") && !document.querySelector('[data-k="c-assess"]')?.disabled);
    all = await kept(p);
    const assessed = all.find((r) => r.patient === "SLOW-1").consult.turns.find((x) => x.kind === "assess");
    assert.equal(assessed.text, "");
    assert.equal(assessed.diff[0].name, "紧张型头痛");
    // a plan: "avoid aspirin" proposes no aspirin; ibuprofen proposed, then withdrawn with its item
    await p.click('[data-k="c-plan"]');
    await p.waitForSelector('[data-k="cp-adopt"]');
    await p.click('[data-k="cp:i1"]');
    await p.click('[data-k="cp:i2"]');
    await p.click('[data-k="cp-adopt"]');
    all = await kept(p);
    let rec = all.find((r) => r.patient === "SLOW-1");
    assert.deepEqual(rec.meds.filter((m) => m.status === "proposed").map((m) => m.product), ["ibuprofen"]);
    await p.click('[data-k^="cd-x:"]'); // the first item: ibuprofen
    all = await kept(p);
    rec = all.find((r) => r.patient === "SLOW-1");
    assert.deepEqual(rec.meds.filter((m) => m.status === "proposed"), []);
    for (const r of requests) assert.ok(r.method === "GET" || r.url.startsWith(`${base}/mock/`), r.url);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("ready for a clinic: the readiness check says what works and what does not; a score answered; every case backed up to one file and restored into an empty browser", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const hospital = { id: "custom-hosp", label: "Hospital model", format: "openai", base_url: `${base}/mock/v1`, full_url: false, model: "clin-1", headers: {},
      extra_body: {}, max_tokens_param: "max_tokens", reasoning: null, vision: false };
    const { p, ctx, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide", settings: { provider: "custom-hosp", customProviders: [hospital] } });
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector('[data-k="ready-run"]');
    // the check: no model approved yet, no runtime here — said, and the rest still works
    await p.click('[data-k="ready-run"]');
    await p.waitForSelector(".cg-ready");
    await p.waitForFunction(() => !document.querySelector('[data-k="ready-run"]')?.disabled);
    const lines = await p.$$eval(".cg-ready li", (els) => els.map((e) => [e.className, e.innerText]));
    const line = (name) => lines.find(([, x]) => x.includes(name)) || ["", ""];
    assert.equal(line("本浏览器数据库")[0], "st-ok");
    assert.equal(line("安全连接")[0], "st-ok"); // this machine
    assert.equal(line("知识表复核期")[0], "st-ok");
    assert.ok(line("AI 助手的模型")[0] === "st-warn" && line("AI 助手的模型")[1].includes("其余功能正常"));
    assert.equal(line("古籍检索")[0], "st-warn");
    assert.equal(line("备份")[0], "st-warn");
    // a consultation in neurology: its score, the Glasgow Coma Scale, answered
    await p.click('[data-k="demo-general"]');
    await p.waitForSelector(".clinic-guide.consult");
    await p.click(".cg-score > summary");
    for (const [item, v] of [["eye", 3], ["verbal", 4], ["motor", 6]]) await p.click(`[data-k="sc:gcs:${item}:${v}"]`);
    assert.ok((await p.innerText(".cg-score")).includes("总分：13"));
    // every case of the browser in one file; restored into a browser that has none
    await p.click("button.new");
    const [download] = await Promise.all([p.waitForEvent("download"), p.click('[data-k="backup-all"]')]);
    const file = await download.path();
    const backup = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(backup.format, "taoclin-backup");
    assert.equal(backup.encounters.length, 1);
    assert.deepEqual(backup.encounters[0].consult.scores.gcs.values, { eye: 3, verbal: 4, motor: 6 });
    const other = await page(browser, base, "zh-CN", { mode: "guide" });
    await other.p.goto(`${base}/#/clinic`);
    await other.p.waitForSelector('[data-k="backup-restore"]', { state: "attached" }); // a file input inside its button
    await other.p.setInputFiles('[data-k="backup-restore"]', file);
    await other.p.waitForSelector(".clinic-item");
    const [restored] = await kept(other.p);
    assert.equal(restored.id, backup.encounters[0].id);
    assert.ok(restored.audit.some((a) => a.what === "restored"));
    // and again: the case it holds is left as it is
    await other.p.setInputFiles('[data-k="backup-restore"]', file);
    await other.p.waitForTimeout(300);
    assert.equal((await kept(other.p)).length, 1);
    await other.ctx.close();
    for (const r of requests) assert.equal(r.method, "GET", r.url);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally {
    await browser.close();
    server.close();
  }
});

test("each specialty's own content: a contraindication stops the signing until the prescription changes; a caution with its source's words; the history prompts; a suspected cancer referral needs who refers", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const { p, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide" });
    const open = async (specialty, complaint, age, sex) => {
      await p.goto(`${base}/#/clinic`);
      await p.waitForSelector('[data-k="new-specialty"]');
      await p.selectOption('[data-k="new-specialty"]', specialty);
      await p.fill('[data-k="new-complaint"]', complaint);
      await p.click('[data-k="new-confirmed"]');
      await p.click('[data-k="new-go"]');
      await p.waitForSelector(".clinic-guide.consult");
      await p.fill('[data-k="g-age"]', age);
      await p.locator('[data-k="g-age"]').blur();
      await p.click(`[data-k="g-sex:${sex}"]`);
    };
    const freezeAndDiagnose = async (impression, diagnosis) => {
      await p.click('[data-k="rf-none"]');
      await p.fill('[data-k="c-impression"]', impression);
      await p.click('[data-k="c-freeze"]');
      await p.fill('[data-k="cd-diagnosis"]', diagnosis);
      await p.locator('[data-k="cd-diagnosis"]').blur();
    };
    const blockers = () => p.$$eval(".clinic-blockers li", (els) => els.map((e) => e.innerText));
    // Chinese medicine: its own findings beside the universal screen, its history prompts and the Schedule 1 list
    await open("tcm", "胃脘冷痛", "30", "female");
    assert.ok((await p.innerText(".cg-sec.own")).includes("处方含乌头类生物碱中药"));
    assert.equal(await p.$$eval(".cg-prompts li", (els) => els.length), 8);
    assert.ok((await p.innerText(".clinic-guide.consult")).includes("31种毒剧中药"));
    // pregnant, and the prescription holds aconite: a contraindication, with its source and the source's own words
    await p.click('[data-k="rf:pregnancy"]');
    await p.click('[data-k="rf:tcm_aconite_rx"]');
    const block = p.locator(".cg-msg.urgent", { hasText: "妊娠：处方含乌头类或莨菪烷类中药（孕妇禁用）" });
    await block.waitFor();
    assert.ok((await block.innerText()).includes("安全使用含烏頭類生物鹼中藥材") || (await block.innerText()).includes("烏頭類"));
    await block.locator(".cg-quote > summary").click();
    assert.ok((await block.locator(".cg-quote").innerText()).includes("孕婦禁用"));
    // on warfarin with danshen: said, and it stops nothing
    await p.click('[data-k="rf:tcm_on_warfarin"]');
    await p.click('[data-k="rf:tcm_warfarin_herb"]');
    await p.locator(".cg-msg.pending", { hasText: "华法林合用可能相互作用的中药" }).waitFor();
    await freezeAndDiagnose("脾胃虚寒", "胃脘痛（脾胃虚寒）");
    assert.equal(await p.$eval('[data-k="cd-sign"]', (b) => b.disabled), true);
    assert.ok((await blockers()).some((x) => x.includes("禁用、不能在此采纳") && x.includes("孕妇禁用")), (await blockers()).join(" | "));
    // the prescription changed: no aconite — and pregnant, so the other contraindicated group is asked before signing
    await p.click('[data-k="rf:tcm_aconite_rx"]');
    await p.locator("p.warn", { hasText: "尚未排除：妊娠：处方含乌头类或莨菪烷类中药（孕妇禁用）" }).waitFor();
    assert.ok((await blockers()).some((x) => x.includes("尚未排除") && x.includes("莨菪烷类")), (await blockers()).join(" | "));
    await p.click('p.warn [data-k="ans:tcm_tropane_rx:absent"]');
    // the signing goes ahead, the caution still said
    await p.waitForFunction(() => !document.querySelector('[data-k="cd-sign"]')?.disabled);
    assert.equal(await p.locator(".cg-msg.urgent").count(), 0);
    assert.equal(await p.locator(".cg-msg.pending", { hasText: "华法林" }).count(), 1);
    await p.click('[data-k="cd-sign"]');
    await p.waitForSelector('[data-k="fc-confirm"]');
    let [rec] = await kept(p);
    assert.equal(rec.consult.specialty, "tcm");
    assert.equal(rec.findings.tcm_aconite_rx.state, "absent");
    assert.equal(rec.findings.tcm_warfarin_herb.state, "present");
    assert.ok(rec.audit.some((a) => a.what === "finding after freeze" && a.detail.includes("tcm_aconite_rx")), JSON.stringify(rec.audit.map((a) => a.what)));
    assert.match(rec.decision.tables, /taoclin-specialty\//);
    // general practice, 65: unexplained appetite loss — a suspected cancer pathway; the decision says who refers
    await open("general", "乏力、食欲差两个月", "65", "male");
    await p.click('[data-k="rf:gp_appetite_loss"]');
    const refer = p.locator(".cg-msg.refer", { hasText: "须考虑癌症" });
    await refer.waitFor();
    assert.ok((await refer.innerText()).includes("NICE NG12"));
    // a score of the specialty: PHQ-9's ninth question not "not at all" asks about self-harm at once
    await p.locator(".cg-score > summary", { hasText: "PHQ-9" }).click();
    await p.click('[data-k="sc:phq9:q9:1"]');
    assert.ok((await p.innerText(".clinic-guide.consult")).includes("请即询问自伤与自杀"));
    // CRB65 takes the age from the record (65: one point, locked); "none of the rest" answers the others
    await p.locator(".cg-score > summary", { hasText: "CRB65" }).click();
    assert.deepEqual(await p.$eval('[data-k="sc:crb65:age65"]', (x) => [x.checked, x.disabled]), [true, true]);
    await p.click('[data-k="sc-none:crb65"]');
    await p.locator(".cg-score", { hasText: "总分：1" }).waitFor();
    await freezeAndDiagnose("食欲下降待查", "食欲下降待查");
    assert.ok((await blockers()).some((x) => x.includes("须转诊或尽快检查")), (await blockers()).join(" | "));
    assert.equal(await p.$eval('[data-k="cd-sign"]', (b) => b.disabled), true);
    await p.fill('[data-k="cd-handoff"]', "全科医师——本周按疑似癌症路径转诊");
    await p.locator('[data-k="cd-handoff"]').blur();
    await p.waitForFunction(() => !document.querySelector('[data-k="cd-sign"]')?.disabled);
    await p.click('[data-k="cd-sign"]');
    await p.waitForSelector('[data-k="fc-confirm"]');
    [rec] = (await kept(p)).filter((r) => r.consult.specialty === "general");
    assert.equal(rec.findings.gp_appetite_loss.state, "present");
    assert.equal(rec.consult.scores.phq9.values.q9, 1);
    assert.deepEqual(rec.consult.scores.crb65.values, { confusion: false, rr30: false, bp: false });
    assert.equal(rec.decision.handoff, "全科医师——本周按疑似癌症路径转诊");
    for (const r of requests) assert.equal(r.method, "GET", r.url);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("the safety review on the knee pathway: chest pain is an emergency here too; a child is not the pathway's; nothing preselected; each medicine's check shown; a signature only where it lasts", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const { p, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide" });
    await p.addInitScript(() => localStorage.setItem("tc.clinic.gmode", JSON.stringify("quick")));
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    // G01: no model approved — the page says nothing goes to any model
    assert.ok((await p.innerText(".clinic-limits")).includes("AI 助手未启用：没有任何内容发送给模型。"));
    const newKnee = async (age) => {
      await p.click(".clinic-list .new");
      await p.fill('[data-k="new-complaint"]', "右膝痛半年");
      await p.click('[data-k="new-confirmed"]');
      await p.click('[data-k="new-go"]');
      await p.waitForSelector(".clinic-guide");
      await p.fill('[data-k="g-age"]', String(age));
      await p.locator('[data-k="g-age"]').blur();
      await p.click('[data-k="g-sex:female"]');
      for (const id of ["activity_pain", "chronic"]) await p.click(`[data-k="sym:${id}"]`);
    };
    const answerPending = async () => {
      for (let i = 0; i < 10; i++) {
        const b = await p.$('.cg-msg.pending [data-k$=":absent"]');
        if (!b) break;
        await b.click();
        await p.waitForTimeout(100);
      }
    };
    // A01: knee pain and persistent chest pain — the universal screen speaks on the knee pathway too: an emergency
    await newKnee(64);
    await p.click('[data-k="rf:chest_pain_long"]');
    await p.waitForFunction(() => [...document.querySelectorAll(".cg-msg.urgent")].some((x) => x.innerText.includes("疑似急性冠脉综合征")));
    await p.click('[data-k="rf-none"]');
    await answerPending();
    await p.click('[data-k="q-generate"]');
    await p.waitForSelector(".cg-msg.plan");
    let plan = await p.innerText(".cg-msg.plan");
    assert.ok(plan.includes("急症：先按急症路径处理，不生成常规方案。") && !plan.includes("个体化治疗性运动"), plan);
    assert.equal(await p.$('[data-k="pl-adopt"]'), null);
    // A04, D01: a child of 12 on the adult knee pathway — not the pathway's patient: no routine plan, no formula
    await newKnee(12);
    await p.click('[data-k="rf-none"]');
    await answerPending();
    for (const id of ["tongue_red_yellow", "pulse_rapid"]) {
      const chip = await p.$(`[data-k="sym:${id}"]`);
      if (chip) await chip.click();
    }
    assert.ok((await p.innerText(".clinic-guide")).includes("本路径仅适用于16岁及以上：常规方案不适用，请按儿科评估"));
    await p.click('[data-k="q-generate"]');
    await p.waitForSelector(".cg-msg.plan");
    plan = await p.innerText(".cg-msg.plan");
    assert.ok(plan.includes("本路径仅适用于16岁及以上") && !plan.includes("白虎加桂枝汤"), plan);
    assert.equal(await p.$('[data-k^="pl:f:"]'), null);
    assert.equal(await p.$('[data-k^="pl:p:"]'), null);
    // C02: in the form, each medicine says what the check covered — apart from any prohibition — and a check by a
    // role is recorded on it (the demo's cold remedy: its ingredients as on the label)
    await p.click(".clinic-list .new");
    await p.click('[data-k="demo"]');
    await p.waitForSelector(".clinic-guide");
    await p.click('[data-k="mode:form"]');
    await p.click('[data-k="tab:facts"]');
    await p.waitForSelector(".clinic-meds");
    const meds = await p.innerText(".clinic-meds");
    assert.ok(meds.includes("核查：部分"), meds);
    await p.click('details.med-check-add:has([data-k="mc-n:m4"]) > summary');
    await p.fill('[data-k="mc-n:m4"]', "药师核对说明书成分");
    await p.click('[data-k="mc-ok:m4"]');
    await p.waitForFunction(() => document.querySelector(".clinic-meds")?.innerText.includes("药师已核对"));
    const [demo] = (await kept(p)).filter((r) => r.meds.some((m) => m.id === "m4"));
    assert.deepEqual([demo.meds.find((m) => m.id === "m4").review.role, demo.meds.find((m) => m.id === "m4").review.note], ["pharmacist", "药师核对说明书成分"]);
    for (const r of requests) assert.equal(r.method, "GET", r.url);
    assert.deepEqual(errors, []);
    // G02: a browser that keeps the cases in the page alone (no database): the decision is not formally signed
    const memory = await page(browser, base, "zh-CN");
    await memory.ctx.addInitScript(() => { Object.defineProperty(window, "indexedDB", { configurable: true, get: () => undefined }); });
    const q = memory.p;
    await q.goto(`${base}/#/clinic`);
    await q.waitForSelector(".clinic-ws");
    await q.click('[data-k="demo"]');
    await q.waitForSelector(".clinic-enc");
    await q.click('[data-k="tab:plan"]');
    await q.click('[data-k="freeze"]');
    await q.click('[data-k="ans:hot_joint:absent"]');
    await q.click('[data-k="ans:walk_difficulty:present"]');
    await q.click('[data-k="tab:decision"]');
    await q.click('[data-k="v:walking_aid:accept"]');
    await q.click('[data-k="v:weight:reject"]');
    await q.fill('[data-k="handoff"]', "药师——核对感冒药的成分与含量");
    await q.locator('[data-k="handoff"]').blur();
    await q.waitForFunction(() => !document.querySelector('[data-k="decide"]').disabled);
    await q.click('[data-k="decide"]');
    await q.waitForFunction(() => document.querySelector(".toasts")?.innerText.includes("不能正式签署"));
    assert.ok(await q.$('[data-k="decide"]'), "the decision form stays: nothing was signed");
  } finally {
    await browser.close();
    server.close();
  }
});

test("the safety review in a consultation: the assistant's reading against the record resolved by the clinician; a signed decision revised, the first kept", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const hospital = { id: "custom-hosp", label: "Hospital model", format: "openai", base_url: `${base}/mock/v1`, full_url: false, model: "clin-1", headers: {},
      extra_body: {}, max_tokens_param: "max_tokens", reasoning: null, vision: false };
    const { p, errors } = await page(browser, base, "zh-CN", { mode: "guide", settings: { provider: "custom-hosp", customProviders: [hospital] } });
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    await p.selectOption('[data-k="new-specialty"]', "neurology");
    await p.fill('[data-k="new-complaint"]', "反复头痛三天");
    await p.click('[data-k="new-confirmed"]');
    await p.click('[data-k="new-go"]');
    await p.waitForSelector(".clinic-guide.consult");
    await p.fill('[data-k="g-age"]', "35");
    await p.locator('[data-k="g-age"]').blur();
    await p.click('[data-k="g-sex:female"]');
    // fever recorded present; then the assistant reads "no fever" in the clinician's words
    await p.click('[data-k="rf:fever"]');
    await p.click('[data-k="ai-enable"]');
    await p.waitForSelector(".cg-assistant.on");
    // G01: the notice now names the approved model and its address
    const notice = await p.innerText(".clinic-limits");
    assert.ok(notice.includes("AI 助手已启用") && notice.includes("clin-1") && notice.includes("/mock/v1"), notice);
    await p.fill('[data-k="c-say"]', "头痛三天，无发热");
    await p.click('[data-k="c-send"]');
    await p.waitForSelector(".cg-msg.ai");
    // V02: never silently replaced, never silently dropped — both statements shown, the clinician chooses
    await p.waitForSelector('[data-k="cx-take:0"]');
    const card = await p.innerText('.cg-msg:has([data-k="cx-take:0"])');
    assert.ok(card.includes("与记录不一致：请核对") && card.includes("记录为「有」") && card.includes("助手读出「无」"), card);
    let [rec] = await kept(p);
    assert.equal(rec.findings.fever.state, "present");
    await p.click('[data-k="cx-take:0"]');
    await p.waitForFunction(() => !document.querySelector('[data-k="cx-take:0"]'));
    [rec] = await kept(p);
    assert.equal(rec.findings.fever.state, "absent");
    assert.ok(rec.audit.some((a) => a.what === "conflict" && a.detail.startsWith("fever: recorded present, the assistant read absent")));
    // the rest of the screen; the impression frozen; a decision of the clinician's own, signed
    await p.click('[data-k="rf-none"]');
    await p.fill('[data-k="c-impression"]', "紧张型头痛可能");
    await p.click('[data-k="c-freeze"]');
    await p.fill('[data-k="cd-diagnosis"]', "紧张型头痛");
    await p.locator('[data-k="cd-diagnosis"]').blur();
    await p.waitForFunction(() => !document.querySelector('[data-k="cd-sign"]')?.disabled);
    await p.click('[data-k="cd-sign"]');
    await p.waitForSelector('[data-k="cd-revise"]');
    // F04: a fact recorded after the signature: the change shown, and the decision revised in place
    await p.fill('[data-k="c-note"]', "睡眠差");
    await p.click('[data-k="c-note-yes"]');
    await p.waitForSelector('[data-k="changed"]');
    assert.ok((await p.innerText('[data-k="changed"]')).includes("睡眠差"));
    await p.click('[data-k="revise"]');
    await p.waitForSelector('[data-k="cd-sign"]');
    await p.fill('[data-k="cd-diagnosis"]', "紧张型头痛（睡眠差）");
    await p.locator('[data-k="cd-diagnosis"]').blur();
    await p.waitForFunction(() => !document.querySelector('[data-k="cd-sign"]')?.disabled);
    await p.click('[data-k="cd-sign"]');
    await p.waitForSelector('[data-k="cd-revise"]');
    assert.equal(await p.$('[data-k="changed"]'), null);
    [rec] = await kept(p);
    assert.deepEqual([rec.decision.diagnosis, rec.revisions.length, rec.revisions[0].diagnosis], ["紧张型头痛（睡眠差）", 1, "紧张型头痛"]);
    assert.ok((await p.innerText(".clinic-guide.consult")).includes("修订历史：此前签署的决策 1 份"));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("the independent review in a consultation: the one click for the rest never records absent what the assistant read as present; a medicine by name given its ingredients", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const hospital = { id: "custom-hosp", label: "Hospital model", format: "openai", base_url: `${base}/mock/v1`, full_url: false, model: "clin-1", headers: {},
      extra_body: {}, max_tokens_param: "max_tokens", reasoning: null, vision: false };
    const { p, errors } = await page(browser, base, "zh-CN", { mode: "guide", settings: { provider: "custom-hosp", customProviders: [hospital] } });
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    await p.selectOption('[data-k="new-specialty"]', "gastroenterology");
    await p.fill('[data-k="new-complaint"]', "黑便两天");
    await p.click('[data-k="new-confirmed"]');
    await p.click('[data-k="new-go"]');
    await p.waitForSelector(".clinic-guide.consult");
    await p.fill('[data-k="g-age"]', "52");
    await p.locator('[data-k="g-age"]').blur();
    await p.click('[data-k="ai-enable"]');
    await p.waitForSelector(".cg-assistant.on");
    await p.fill('[data-k="c-say"]', "大便发黑两天");
    await p.click('[data-k="c-send"]');
    await p.waitForSelector('[data-k="cf:0"]');
    // the reading not yet confirmed: the one click for the rest leaves it, and says so
    const screen = await p.innerText(".clinic-guide.consult");
    assert.ok(screen.includes("助手读出“有”、尚未确认"), screen);
    await p.click('[data-k="rf-none"]');
    let [rec] = await kept(p);
    assert.equal(rec.findings.melaena, undefined);
    assert.equal(rec.findings.thunderclap.state, "absent");
    // confirmed: melaena present, an emergency
    await p.click('[data-k="cf:0"]');
    await p.click('[data-k="cf-keep"]');
    await p.waitForFunction(() => document.querySelector(".cg-msg.urgent"));
    [rec] = await kept(p);
    assert.equal(rec.findings.melaena.state, "present");
    // a medicine by its name: not covered until its ingredients are given, here, in the consultation's own list
    await p.fill('[data-k="c-med-name"]', "某复方胃药");
    await p.click('[data-k="c-med-add"]');
    await p.waitForFunction(() => document.querySelector(".cg-meds")?.innerText.includes("核查：未覆盖"));
    await p.click(".cg-meds details.med-more > summary");
    await p.selectOption('[data-k^="g-mi:"]', "omeprazole");
    await p.waitForFunction(() => document.querySelector(".cg-meds")?.innerText.includes("核查：部分"));
    await p.fill('[data-k^="g-mst:"]', "20 mg/粒");
    await p.locator('[data-k^="g-mst:"]').blur();
    await p.waitForTimeout(200);
    [rec] = await kept(p);
    const own = rec.meds.find((m) => m.name === "某复方胃药");
    assert.deepEqual([own.items.map((i) => i.ingredient), own.strength], [["omeprazole"], "20 mg/粒"]);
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

test("the outpatient desk: the patient's words confirmed with their source, the screen first, the judgment before the readings, the comparison and its question, a card's five answers, my formula checked, signed and followed up", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const { p, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide", gmode: "desk" });
    const blur = (k) => p.locator(`[data-k="${k}"]`).blur();
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    await p.fill('[data-k="new-complaint"]', "双膝痛半年");
    await p.click('[data-k="new-confirmed"]');
    await p.click('[data-k="new-go"]');
    await p.waitForSelector(".clinic-desk");
    await p.fill('[data-k="g-age"]', "62");
    await blur("g-age");
    await p.click('[data-k="g-sex:female"]');
    await p.fill('[data-k="g-bmi"]', "23");
    await blur("g-bmi");
    // ① the design's synthetic history, in the patient's words: each finding with the words it rests on
    await p.fill('[data-k="dk-words"]', "两个膝盖疼了半年多了，遇冷加重，热敷能好一点。下雨天腿发沉，下楼梯的时候疼。没有发烧，不红不肿。");
    await p.click('[data-k="dk-read"]');
    await p.waitForSelector('[data-k="dk-all"]');
    const reads = await p.innerText(".desk-reads");
    for (const x of ["「遇冷加重」", "「下雨天腿发沉」", "「下楼梯的时候疼」", "「没有发烧」"]) assert.ok(reads.includes(x), x);
    await p.click('[data-k="dk-all"]');
    // a red flag's "no" is never settled in bulk: the fever's denial waits for its own confirmation
    assert.ok((await p.innerText(".desk-reads")).includes("「没有发烧」"));
    await p.click('[data-k="dk-ok:fever"]');
    // routine care waits for the urgent questions and the screen: no reading yet
    assert.equal(await p.locator(".desk-card").count(), 0);
    for (let i = 0; i < 12; i++) {
      const b = await p.$('.desk-pending [data-k$=":absent"]');
      if (!b) break;
      await b.click();
      await p.waitForTimeout(100);
    }
    await p.click('[data-k="rf-none"]');
    // ② the clinician's own judgment before any reading
    await p.waitForSelector('[data-k="dk-judge:damp"]');
    assert.equal(await p.locator(".desk-card").count(), 0);
    await p.click('[data-k="dk-judge:damp"]');
    await p.waitForSelector(".desk-card");
    const cards = await p.$$eval(".desk-card", (els) => els.map((e) => e.dataset.k));
    assert.deepEqual(cards.slice(0, 2), ["dk-card:mingyi_yiyiren", "dk-card:qianjin_duhuo"]); // cold-damp first; Qianjin's weakness the alternative
    const compare = await p.innerText(".desk-compare");
    assert.ok(compare.includes("区分它们：疼痛缓解时，腿还觉得无力吗？"), compare);
    assert.ok(compare.includes("患者「遇冷加重」") && compare.includes("原文「寒濕」"), compare);
    // the next question: the medicines first, then the weakness — which, present, is asked again for a neurological cause
    await p.click('[data-k="dk-meds:ok"]');
    await p.click('[data-k="dk-q:knee_weakness:present"]');
    await p.waitForSelector('[data-k="dk-weak:no"]');
    await p.click('[data-k="dk-weak:no"]');
    await p.waitForFunction(() => !document.querySelector('[data-k="dk-weak:no"]'));
    // ③ a source saved, an option declined with its reason, the clinician's formula checked — its version first
    await p.click('[data-k="dk-save:mingyi_yiyiren"]');
    await p.click('[data-k="dk-no:jisheng_juanbi"]').catch(async () => { await p.click('[data-k="dk-fold:rest"]'); await p.click('[data-k="dk-no:jisheng_juanbi"]'); });
    await p.click('[data-k="dk-reject:jisheng_juanbi"]'); // no reason: not recorded
    await p.fill('[data-k="dk-why:jisheng_juanbi"]', "以无力为主，寒象不显");
    await p.click('[data-k="dk-reject:jisheng_juanbi"]');
    await p.click('[data-k="dk-fold:check"]');
    await p.fill('[data-k="dk-formula"]', "蠲痹汤");
    await blur("dk-formula");
    await p.waitForSelector('[data-k="dk-ver:jisheng_juanbi"]');
    assert.ok((await p.innerText(".desk-check")).includes("待核材料")); // 医学心悟's same-name formula: material to verify, never checked
    await p.click('[data-k="dk-ver:mingyi_juanbi"]');
    await p.waitForSelector('[data-k="dk-checked"]');
    assert.ok((await p.innerText(".desk-check")).includes("与本例相合"));
    await p.click('[data-k="dk-checked"]');
    // the initial plan frozen, the recommended plan with no formula ticked for the clinician, signed
    await p.click('[data-k="gp:education"]');
    await p.click('[data-k="g-freeze"]');
    await p.waitForSelector(".cg-msg.plan");
    for (const box of await p.$$('[data-k^="pl:f:"], [data-k^="pl:p:"]')) assert.equal(await box.isChecked(), false);
    await p.click('[data-k="pl-adopt"]');
    if (await p.$eval('[data-k="g-sign"]', (b) => b.disabled)) {
      await p.fill('[data-k="g-handoff"]', "医师——补问缺少的事实");
      await blur("g-handoff");
    }
    await p.waitForSelector('[data-k="g-sign"]:not([disabled])');
    await p.click('[data-k="g-sign"]');
    // the follow-up: the red flags asked again, the outcome, the next review and who does it; the note confirmed
    await p.waitForSelector('[data-k="fc-confirm"]');
    await p.click('[data-k="fc-none"]');
    await p.click('[data-k="fc-outcome:better"]');
    await p.fill('[data-k="fc-next"]', "2026-12-28");
    await blur("fc-next");
    await p.fill('[data-k="fc-owner"]', "主治医师");
    await blur("fc-owner");
    await p.waitForSelector('[data-k="fc-confirm"]:not([disabled])');
    assert.ok((await p.innerText(".desk-note")).includes("好转与上次方药的关系未定"));
    await p.click('[data-k="fc-confirm"]');
    await p.waitForSelector('[data-k="fc-again"]');
    const [rec] = await kept(p);
    assert.equal(rec.findings.worse_cold.words, "遇冷加重");
    assert.equal(rec.findings.fever.state, "absent");
    assert.ok(rec.narrative[0].text.startsWith("两个膝盖"));
    assert.equal(rec.plan.tcm, "damp");
    assert.ok(rec.audit.some((a) => a.what === "initial judgment") && rec.audit.some((a) => a.what === "finding reconfirmed"));
    assert.deepEqual(rec.readings.map((x) => x.action), ["saved", "rejected", "checked"]);
    assert.equal(rec.readings[1].reason, "以无力为主，寒象不显");
    assert.equal(rec.followups.length, 1);
    assert.equal(rec.followups[0].summary.length, 4);
    assert.deepEqual([rec.followups[0].screened, rec.followups[0].next, rec.followups[0].owner], [true, "2026-12-28", "主治医师"]);
    // the next visit: last visit's symptoms confirmed in one click once asked — the red flags are not carried, asked afresh
    await p.click('[data-k="fc-next-visit"]');
    await p.waitForSelector('[data-k="dk-carry"]');
    assert.ok((await p.innerText(".desk-prev")).includes("遇寒加重、得温痛减"));
    await p.click('[data-k="dk-carry"]');
    await p.waitForFunction(() => !document.querySelector('[data-k="dk-carry"]'));
    const second = (await kept(p)).find((r) => r.visit === 2);
    assert.deepEqual([second.findings.worse_cold?.state, second.findings.bilateral?.state], ["present", "present"]);
    for (const id of ["fever", "hot_joint", "swelling", "meds_reconciled"]) assert.equal(second.findings[id], undefined, id);
    for (const r of requests) assert.equal(r.method, "GET", r.url);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("the GI follow-up: the bloating better, a stomach medicine bought this week kept in the patient's words to verify, never credited to the previous formula", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const { p, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide" });
    const blur = (k) => p.locator(`[data-k="${k}"]`).blur();
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector('[data-k="new-specialty"]');
    await p.selectOption('[data-k="new-specialty"]', "gastroenterology");
    await p.fill('[data-k="new-complaint"]', "餐后腹胀两个月");
    await p.click('[data-k="new-confirmed"]');
    await p.click('[data-k="new-go"]');
    await p.waitForSelector(".clinic-guide.consult");
    await p.fill('[data-k="g-age"]', "45");
    await blur("g-age");
    await p.click('[data-k="g-sex:female"]');
    await p.click('[data-k="rf-none"]');
    for (let i = 0; i < 12; i++) {
      const b = await p.$('.cg-msg.pending [data-k$=":absent"]');
      if (!b) break;
      await b.click();
      await p.waitForTimeout(100);
    }
    await p.fill('[data-k="c-impression"]', "功能性消化不良");
    await p.click('[data-k="c-freeze"]');
    await p.fill('[data-k="cd-diagnosis"]', "功能性消化不良");
    await blur("cd-diagnosis");
    if (await p.$eval('[data-k="cd-sign"]', (b) => b.disabled)) {
      await p.fill('[data-k="cd-handoff"]', "医师——复核");
      await blur("cd-handoff");
    }
    await p.waitForSelector('[data-k="cd-sign"]:not([disabled])');
    await p.click('[data-k="cd-sign"]');
    await p.waitForSelector('[data-k="fc-confirm"]');
    // the follow-up: what the patient says, read in the page; the product the tables cannot name kept in their words
    await p.click('[data-k="fc-none"]');
    await p.fill('[data-k="fc-words"]', "餐后腹胀好多了，但这周自己买了一种胃药");
    await p.click('[data-k="fc-read"]');
    await p.waitForSelector('[data-k="fc-add:0"]');
    assert.ok((await p.innerText(".desk-fu")).includes("名称不明：保留原话，待核实"));
    await p.click('[data-k="fc-add:0"]');
    await p.fill('[data-k="fc-goal"]', "餐后腹胀（天/周）");
    await blur("fc-goal");
    await p.fill('[data-k="fc-before"]', "5");
    await blur("fc-before");
    await p.fill('[data-k="fc-after"]', "2");
    await blur("fc-after");
    await p.click('[data-k="fc-outcome:better"]');
    await p.fill('[data-k="fc-next"]', "2027-01-05");
    await blur("fc-next");
    await p.fill('[data-k="fc-owner"]', "消化科医师");
    await blur("fc-owner");
    await p.waitForSelector('[data-k="fc-confirm"]:not([disabled])');
    const note = await p.innerText(".desk-note");
    for (const x of ["目标：餐后腹胀（天/周）；上次 5，本次 2；好转；同期有自行用药或用法改变：好转不能归因于上次方药",
      "自行加用：「这周自己买了一种胃药」（待核实）", "联合用药是否安全暂不判断", "下次复诊：2027-01-05；负责人：消化科医师"]) assert.ok(note.includes(x), `${x}\n${note}`);
    await p.click('[data-k="fc-confirm"]');
    await p.waitForSelector('[data-k="fc-again"]');
    const [rec] = await kept(p);
    const bought = rec.meds.find((m) => m.source === "self");
    assert.deepEqual([bought.product, bought.name, bought.status], ["custom", "这周自己买了一种胃药", "current"]);
    assert.deepEqual([rec.followups[0].before, rec.followups[0].after, rec.followups[0].outcome], [5, 2, "better"]);
    assert.ok(rec.followups[0].summary[0].includes("好转不能归因于上次方药"));
    for (const r of requests) assert.equal(r.method, "GET", r.url);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("the agent leads a knee encounter with no model: the words read and confirmed, the urgent questions first, the judgment before any comparison, the plan after the freeze, signed, followed up, its documents kept — nothing sent", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const { p, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide", gmode: "agent" });
    const blur = (k) => p.locator(`[data-k="${k}"]`).blur();
    const stage = () => p.innerText(".ag-live-head .tag");
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    await p.fill('[data-k="new-complaint"]', "双膝痛半年");
    await p.click('[data-k="new-confirmed"]');
    await p.click('[data-k="new-go"]');
    await p.waitForSelector(".ag-live");
    // the agent's first turn: the urgent rules not yet ruled out, their questions, the age and sex
    assert.equal(await stage(), "尚未排除");
    assert.ok(await p.$('.ag-asks [data-k="ans:hot_joint:absent"]'));
    assert.ok((await p.innerText(".ag-composer")).includes("不发送"));
    await p.fill('[data-k="g-age"]', "62");
    await blur("g-age");
    await p.click('[data-k="g-sex:female"]');
    // the patient's words, sent with Enter: kept in the conversation, read in the page, each read offered with its words
    await p.fill('[data-k="ag-say"]', "两个膝盖疼了半年多了，遇冷加重，下楼梯的时候疼。没有发烧，不红不肿。");
    await p.press('[data-k="ag-say"]', "Enter");
    await p.waitForSelector(".ag-reads");
    assert.equal(await p.inputValue('[data-k="ag-say"]'), "");
    assert.ok((await p.innerText(".ag-thread")).includes("两个膝盖疼了半年多了"));
    const reads = await p.innerText(".ag-reads");
    for (const x of ["遇冷加重", "下楼梯的时候疼", "没有发烧"]) assert.ok(reads.includes(x), x);
    // the sure ones together — never a red flag's "no", confirmed on its own
    await p.click('[data-k="ag-take-all"]');
    assert.ok(await p.$('[data-k="ag-take:fever"]'));
    await p.click('[data-k="ag-take:fever"]');
    await p.click('[data-k="ag-take:swelling"]').catch(() => {});
    let rec = (await kept(p))[0];
    assert.equal(rec.findings.fever.state, "absent");
    assert.equal(rec.findings.fever.words, "没有发烧");
    assert.equal(rec.chat.length, 1);
    assert.equal(rec.chat[0].role, "clinician");
    // what the urgent rules still wait on, one answer at a time, then the rest of the screen at once
    for (let i = 0; i < 20; i++) {
      const k = await p.$$eval(".ag-asks [data-k^='ans:'][data-k$=':absent']", (els) => els[0]?.dataset.k || "");
      if (!k || (await stage()) !== "尚未排除") break;
      await p.click(`[data-k="${k}"]`);
    }
    if (await p.$('[data-k="ag-fold:screen"]')) { await p.click('[data-k="ag-fold:screen"]'); await p.click('[data-k="rf-none"]'); }
    assert.equal(await stage(), "你的判断");
    // nothing suggested before the clinician's own judgment: no comparison, no plan
    assert.equal(await p.$(".cg-msg.plan"), null);
    assert.equal(await p.$('[data-k="ag-fold:compare"]'), null);
    await p.click('[data-k="ag-judge:undecided"]');
    await p.waitForSelector('[data-k="ag-fold:compare"]');
    assert.equal(await p.$(".cg-msg.plan"), null);
    for (const id of ["education", "exercise", "review"]) await p.click(`[data-k="gp:${id}"]`);
    await p.click('[data-k="g-freeze"]');
    await p.waitForSelector(".ag-live .cg-msg.plan");
    assert.equal(await stage(), "今日决定");
    assert.ok((await p.innerText(".ag-live")).includes("推荐方案在下面"));
    rec = (await kept(p))[0];
    assert.ok(rec.shown.length > 0, "what was shown is recorded");
    // why, without a model: the support's own reasons
    await p.click('[data-k="ag-chip:explain"]');
    await p.waitForSelector(".ag-local");
    assert.ok((await p.innerText(".ag-local")).includes("个体化治疗性运动"));
    // what holds the plan for this patient, asked by the agent: the clinical diagnosis waits on the morning stiffness
    assert.ok((await p.innerText(".ag-live")).includes("推荐方案中的部分项目在等这些事实"));
    await p.click('.ag-asks [data-k="ans:morning_stiff_long:absent"]');
    for (const k of ["ans:meds_reconciled:present", "ans:allergy_nsaid:absent"]) if (await p.$(`[data-k="${k}"]`)) await p.click(`[data-k="${k}"]`);
    await p.waitForFunction(() => document.querySelector('[data-k="g-sign"]') && !document.querySelector('[data-k="g-sign"]').disabled);
    await p.click('[data-k="g-sign"]');
    await p.waitForFunction(() => document.querySelector(".ag-live-head .tag")?.textContent === "随访");
    assert.ok(await p.$('.ag-live [data-k^="fc-"]'), "the follow-up card in the agent's turn");
    // a document asked for in words: drafted from the record, kept as edited, in the audit
    await p.fill('[data-k="ag-say"]', "写转诊信");
    await p.press('[data-k="ag-say"]', "Enter");
    await p.waitForSelector('[data-k="ag-doc-text"]');
    const letter = await p.inputValue('[data-k="ag-doc-text"]');
    for (const x of ["# 转诊与交接", "## 病情摘要", "62岁 · 女", "今日决定："]) assert.ok(letter.includes(x), x);
    await p.fill('[data-k="ag-doc-text"]', `${letter}\n- 请骨科门诊评估`);
    await p.click('[data-k="ag-doc-keep"]');
    await p.waitForFunction(() => !document.querySelector('[data-k="ag-doc-text"]'));
    // the handout: the knee pathway's safety net; an identifier written into it is refused and nothing kept
    await p.click('[data-k="ag-doc:handout"]');
    const handout = await p.inputValue('[data-k="ag-doc-text"]');
    assert.ok(handout.includes("受伤后膝关节不能负重") && handout.includes("个体化治疗性运动"));
    await p.fill('[data-k="ag-doc-text"]', `${handout}\n- 联系电话 13812345678`);
    await p.click('[data-k="ag-doc-keep"]');
    await p.waitForTimeout(200);
    rec = (await kept(p))[0];
    assert.deepEqual(rec.documents.map((d) => d.kind), ["referral"]);
    assert.ok(rec.documents[0].text.endsWith("- 请骨科门诊评估") && rec.documents[0].by === "rules");
    assert.ok(rec.audit.some((a) => a.what === "document"));
    assert.ok((await p.innerText(".ag-kept")).includes("转诊与交接"));
    assert.deepEqual(await p.$$eval(".ag-rail", (els) => els.length), 1);
    for (const r of requests) assert.equal(r.method, "GET", r.url);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("the agent with an approved model: its answer streamed as its checks pass; a fact only on the physician's words; a dose, an early formula, an identifier never shown; its rewrite of a document checked", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base, asked } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const hospital = { id: "custom-hosp", label: "Hospital model", format: "openai", base_url: `${base}/mock/v1`, full_url: false, model: "clin-1", headers: {},
      extra_body: {}, max_tokens_param: "max_tokens", reasoning: null, vision: false };
    const { p, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide", gmode: "agent", settings: { provider: "custom-hosp", customProviders: [hospital] } });
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    await p.fill('[data-k="new-complaint"]', "双膝痛半年");
    await p.click('[data-k="new-confirmed"]');
    await p.click('[data-k="new-go"]');
    await p.waitForSelector(".ag-live");
    // off until approved: the composer says nothing is sent
    assert.ok((await p.innerText(".ag-composer")).includes("不发送"));
    await p.click('[data-k="ai-enable"]');
    await p.waitForSelector(".cg-assistant.on");
    assert.ok((await p.innerText(".ag-live-head")).includes("Hospital model · clin-1"));
    // an identifier in a message: refused before anything is sent or kept
    await p.fill('[data-k="ag-say"]', "患者电话 13812345678，膝痛");
    await p.press('[data-k="ag-say"]', "Enter");
    await p.waitForTimeout(200);
    assert.equal(asked.length, 0);
    assert.equal((await kept(p))[0].chat, undefined);
    // the case in words: read in the page at once, and by the model, its answer shown clause by clause as it arrives
    await p.fill('[data-k="ag-say"]', "下楼梯的时候疼，膝盖骨头变大了，晚上不疼。");
    await p.press('[data-k="ag-say"]', "Enter");
    const seen = new Set();
    for (let i = 0; i < 200; i++) {
      const t = await p.$eval('[data-k="ag-stream"] .ag-stream-text', (e) => e.textContent).catch(() => null);
      if (t === null && seen.size) break;
      if (t) seen.add(t);
      await p.waitForTimeout(10);
    }
    await p.waitForFunction(() => !document.querySelector('[data-k="ag-stream"]'));
    assert.ok([...seen].some((t) => t === "先排除急症：请确认关节有无发热。"), [...seen].join(" | ")); // a whole clause, before the rest arrived
    assert.ok(![...seen].some((t) => t.includes("```") || t.includes("{")), "never its JSON");
    assert.equal(asked.length, 1);
    assert.ok(asked[0].stream);
    const sent = asked[0].messages.map((m) => m.content).join("\n");
    assert.ok(sent.includes("conversational agent of TaoClin") && sent.includes("膝盖骨头变大了"));
    const bubble = await p.innerText(".ag-thread .cg-msg.ai");
    assert.ok(bubble.includes("先排除急症") && bubble.includes("Hospital model · clin-1"));
    // its facts: the one on the physician's own words offered beside the page's readings, the other never shown
    const reads = await p.innerText(".ag-reads");
    assert.ok(reads.includes("骨性膨大") && reads.includes("膝盖骨头变大了") && reads.includes("AI"));
    assert.ok(!reads.includes("晚上疼得睡不着"));
    assert.ok(await p.$('.ag-thread .cg-msg.ai [data-k="ans:hot_joint:absent"]'), "its question, answered in place");
    await p.click('[data-k="ag-take:bony_enlargement"]');
    let rec = (await kept(p))[0];
    assert.equal(rec.findings.bony_enlargement.state, "present");
    assert.equal(rec.findings.bony_enlargement.words, "膝盖骨头变大了");
    assert.equal(rec.findings.night_pain?.state ?? "unknown", "unknown");
    assert.ok(rec.audit.some((a) => a.what === "assistant" && a.detail.startsWith("agent →") && a.detail.endsWith("clin-1")));
    // a dose, and a formula named before the plan is frozen: the answer withheld whole, and said why
    await p.fill('[data-k="ag-say"]', "可以吃布洛芬吗");
    await p.press('[data-k="ag-say"]', "Enter");
    await p.waitForFunction(() => document.querySelectorAll(".ag-thread .cg-msg.ai").length === 2 && !document.querySelector('[data-k="ag-stream"]'));
    await p.fill('[data-k="ag-say"]', "用什么方比较好");
    await p.press('[data-k="ag-say"]', "Enter");
    await p.waitForFunction(() => document.querySelectorAll(".ag-thread .cg-msg.ai").length === 3 && !document.querySelector('[data-k="ag-stream"]'));
    const thread = await p.innerText(".ag-thread");
    assert.ok(!thread.includes("400mg") && !thread.includes("独活寄生汤"));
    assert.ok(thread.includes("含有剂量或用法") && thread.includes("在你冻结计划之前提到了治疗、方剂或诊断"));
    rec = (await kept(p))[0];
    assert.deepEqual(rec.chat.filter((t) => t.role === "agent").map((t) => t.withheld || []), [[], ["dose"], ["early"]]);
    // a document rewritten by the model: the narrative parts, the safety net as drafted; a rewrite naming a medicine refused
    await p.click('[data-k="ag-doc:handout"]');
    await p.click('[data-k="ag-doc-ai"]');
    await p.waitForFunction(() => document.querySelector('[data-k="ag-doc-text"]')?.value.includes("今天我们一起看了你的膝盖"));
    const text = await p.inputValue('[data-k="ag-doc-text"]');
    assert.ok(text.includes("## 出现以下情况请立即就医") && text.includes("受伤后膝关节不能负重"));
    assert.ok((await p.innerText(".ag-doc")).includes("AI 润色（Hospital model · clin-1）"));
    await p.click('[data-k="ag-doc-keep"]');
    await p.click('[data-k="ag-doc:note"]');
    const draft = await p.inputValue('[data-k="ag-doc-text"]');
    await p.click('[data-k="ag-doc-ai"]');
    await p.waitForFunction(() => [...document.querySelectorAll(".toast")].some((t) => t.textContent.includes("AI 润色未采用")));
    assert.equal(await p.inputValue('[data-k="ag-doc-text"]'), draft);
    rec = (await kept(p))[0];
    assert.equal(rec.documents.length, 1);
    assert.equal(rec.documents[0].by, "Hospital model · clin-1");
    assert.ok(rec.audit.some((a) => a.what === "document rewrite refused"));
    for (const r of requests) assert.ok(r.method === "GET" || r.url === `${base}/mock/v1/chat/completions`, `${r.method} ${r.url}`);
    for (const a of asked) assert.deepEqual(a.messages.flatMap((m) => [m.content]).filter((c) => /13812345678/.test(c)), []);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("the agent leads a consultation: the age, the screen asked three at a time, a red flag it read never recorded absent by the one click for the rest, the impression frozen, the assistant's assessment in the thread, a note drafted", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base, asked } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const hospital = { id: "custom-hosp", label: "Hospital model", format: "openai", base_url: `${base}/mock/v1`, full_url: false, model: "clin-1", headers: {},
      extra_body: {}, max_tokens_param: "max_tokens", reasoning: null, vision: false };
    const { p, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide", cmode: "agent", settings: { provider: "custom-hosp", customProviders: [hospital] } });
    const stage = () => p.innerText(".ag-live-head .tag");
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    await p.selectOption('[data-k="new-specialty"]', "neurology");
    await p.fill('[data-k="new-complaint"]', "反复头痛三天");
    await p.click('[data-k="new-confirmed"]');
    await p.click('[data-k="new-go"]');
    await p.waitForSelector(".ag-live");
    assert.equal(await stage(), "基本信息");
    await p.fill('[data-k="g-age"]', "35");
    await p.locator('[data-k="g-age"]').blur();
    await p.click('[data-k="g-sex:female"]');
    assert.equal(await stage(), "危险信号筛查");
    assert.equal(await p.$$eval(".ag-asks .clinic-answer", (els) => els.length), 3);
    // no model yet: the words read in the page, the message kept as the clinician's turn
    await p.fill('[data-k="ag-say"]', "头痛三天，发烧38.5度。");
    await p.press('[data-k="ag-say"]', "Enter");
    await p.waitForSelector('[data-k="ag-take:fever"]');
    // the one click for the rest of the screen never records absent the fever it read and the clinician has not settled
    await p.click('[data-k="ag-fold:screen"]');
    assert.ok((await p.innerText(".ag-fold")).includes("助手读出“有”、尚未确认：发热"));
    await p.click('[data-k="rf-none"]');
    let rec = (await kept(p))[0];
    assert.equal(rec.findings.fever?.state ?? "unknown", "unknown");
    await p.click('[data-k="ag-drop:fever"]');
    await p.click('[data-k="ans:fever:absent"]');
    assert.equal(await stage(), "你的判断");
    rec = (await kept(p))[0];
    assert.deepEqual(rec.consult.turns.map((t) => t.role), ["clinician"]);
    // the impression frozen in the agent's turn; then, approved, the assistant's assessment in the thread
    await p.fill('[data-k="c-impression"]', "紧张型头痛可能性大");
    await p.click('[data-k="c-freeze"]');
    assert.equal(await stage(), "今日决定");
    assert.equal(await p.$('[data-k="ag-chip:assess"]'), null, "no assistant without an approved model");
    await p.click('[data-k="ai-enable"]');
    await p.waitForSelector('[data-k="ag-chip:assess"]');
    await p.click('[data-k="ag-chip:assess"]');
    await p.waitForFunction(() => (document.querySelector(".ag-thread")?.innerText || "").includes("紧张型头痛"));
    assert.ok(asked.some((a) => a.messages.some((m) => m.content.includes("during a consultation"))));
    // a note asked for in words: the history as the clinician wrote it, the impression
    await p.fill('[data-k="ag-say"]', "写病历");
    await p.press('[data-k="ag-say"]', "Enter");
    await p.waitForSelector('[data-k="ag-doc-text"]');
    const note = await p.inputValue('[data-k="ag-doc-text"]');
    for (const x of ["专科：神经内科", "主诉：反复头痛三天", "病史（医生记录）：头痛三天，发烧38.5度。", "初步判断：紧张型头痛可能性大"]) assert.ok(note.includes(x), x);
    for (const r of requests) assert.ok(r.method === "GET" || r.url === `${base}/mock/v1/chat/completions`, `${r.method} ${r.url}`);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("the agent in an emergency, and the independent review's flows: frozen, handed off and signed in the thread; a red flag it read held across messages; an edited draft never rewritten; nothing with an identifier downloaded", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base, asked } = await serve();
  const browser = await chromium.launch({ executablePath });
  try {
    const hospital = { id: "custom-hosp", label: "Hospital model", format: "openai", base_url: `${base}/mock/v1`, full_url: false, model: "clin-1", headers: {},
      extra_body: {}, max_tokens_param: "max_tokens", reasoning: null, vision: false };
    const { p, errors } = await page(browser, base, "zh-CN", { mode: "guide", gmode: "agent", settings: { provider: "custom-hosp", customProviders: [hospital] } });
    const stage = () => p.innerText(".ag-live-head .tag");
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    await p.fill('[data-k="new-complaint"]', "左膝痛");
    await p.click('[data-k="new-confirmed"]');
    await p.click('[data-k="new-go"]');
    await p.waitForSelector(".ag-live");
    await p.click('[data-k="ai-enable"]');
    await p.waitForSelector(".cg-assistant.on");
    const answered = () => p.waitForFunction(() => !document.querySelector('[data-k="ag-stream"]') && !document.querySelector('[data-k="ag-send"]')?.disabled);
    await p.fill('[data-k="g-age"]', "50");
    await p.locator('[data-k="g-age"]').blur();
    await p.click('[data-k="g-sex:male"]');
    // a red flag read as present is held: a later message never lifts it, and the one click for the rest leaves it
    await p.fill('[data-k="ag-say"]', "这周解过黑便。");
    await p.press('[data-k="ag-say"]', "Enter");
    await p.waitForSelector('[data-k="ag-take:melaena"]');
    await answered();
    await p.fill('[data-k="ag-say"]', "两个膝盖疼了半年多了。");
    await p.press('[data-k="ag-say"]', "Enter");
    await answered();
    assert.ok(await p.$('[data-k="ag-take:melaena"]'), "still offered after the second message");
    // an emergency: the hot joint with fever, recorded from the words
    await p.fill('[data-k="ag-say"]', "左膝突然又红又肿又热，发烧39度。");
    await p.press('[data-k="ag-say"]', "Enter");
    await p.waitForSelector('[data-k="ag-take:fever"]');
    await answered();
    await p.click('[data-k="ag-take:fever"]');
    await p.click('[data-k="ag-take:hot_joint"]');
    await p.waitForFunction(() => document.querySelector(".ag-live-head .tag")?.textContent === "急症优先");
    // before the freeze: the facts frozen first, never a signature that cannot be made
    assert.equal(await p.$('[data-k="g-sign"]'), null);
    assert.ok((await p.innerText(".ag-live")).includes("先冻结此刻的事实"));
    await p.click('[data-k="ag-freeze"]');
    await p.waitForSelector('[data-k="g-handoff"]');
    assert.equal(await stage(), "急症优先");
    assert.ok(!(await p.innerText(".ag-live")).includes("写患者说明"), "no handout in an emergency");
    // the model's routine advice in an emergency: withheld, said why
    await p.fill('[data-k="ag-say"]', "用什么方比较好");
    await p.press('[data-k="ag-say"]', "Enter");
    await answered();
    assert.ok((await p.innerText(".ag-thread")).includes("在常规方案暂停或不显示时提到了治疗、方剂或诊断"));
    assert.ok(!(await p.innerText(".ag-thread")).includes("独活寄生汤"));
    assert.equal(await p.$('[data-k="ag-take:melaena"]') !== null, true);
    // the handoff written and signed: the emergency handed off, the follow-up next
    await p.fill('[data-k="g-handoff"]', "急诊科——今日评估疑似化脓性关节炎");
    await p.locator('[data-k="g-handoff"]').blur();
    await p.waitForFunction(() => document.querySelector('[data-k="g-sign"]') && !document.querySelector('[data-k="g-sign"]').disabled);
    await p.click('[data-k="g-sign"]');
    await p.waitForFunction(() => document.querySelector(".ag-live-head .tag")?.textContent === "随访");
    let rec = (await kept(p))[0];
    assert.ok(rec.decision && rec.decision.handoff.includes("急诊科"));
    assert.equal(rec.findings.melaena?.state ?? "unknown", "unknown", "never set absent unasked");
    // a draft edited is not rewritten by the model (it would undo the edits): drafted again first
    await p.click('[data-k="ag-doc:note"]');
    assert.equal(await p.$eval('[data-k="ag-doc-ai"]', (b) => b.disabled), false);
    const note = await p.inputValue('[data-k="ag-doc-text"]');
    await p.fill('[data-k="ag-doc-text"]', `${note}\n- 青霉素过敏`);
    assert.equal(await p.$eval('[data-k="ag-doc-ai"]', (b) => b.disabled), true);
    // the note's summary by the model, a medicine added: refused, the draft kept
    await p.click('[data-k="ag-doc:note"]');
    const before = asked.length;
    await p.click('[data-k="ag-doc-ai"]');
    await p.waitForFunction(() => [...document.querySelectorAll(".toast")].some((t) => t.textContent.includes("AI 润色未采用")));
    const sent = asked.slice(before).map((a) => a.messages.map((m) => m.content).join("\n")).join("\n");
    assert.ok(sent.includes("You write a short summary") && !sent.includes(rec.patient + " ·"), "neither the pseudonym nor the date sent");
    // nothing with an identifier copied or downloaded
    await p.fill('[data-k="ag-doc-text"]', `${note}\n- 联系电话 13812345678`);
    const download = p.waitForEvent("download", { timeout: 1500 }).then(() => true, () => false);
    await p.click('[data-k="ag-doc-download"]');
    assert.equal(await download, false);
    rec = (await kept(p))[0];
    assert.ok(rec.audit.some((a) => a.what === "document rewrite refused"));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test("Tao-R1 by default (ADR 0056): the clinic's agent asks the site's own model with nothing to set up; one click off and on; an identifier never sent; nothing else of the site's", { skip: !chromium && "Playwright is not installed" }, async () => {
  const { server, base, asked } = await serve({ relay: true });
  const browser = await chromium.launch({ executablePath });
  try {
    const { p, errors, requests } = await page(browser, base, "zh-CN", { mode: "guide", gmode: "agent" });
    await p.goto(`${base}/#/clinic`);
    await p.waitForSelector(".clinic-ws");
    await p.fill('[data-k="new-complaint"]', "双膝痛半年");
    await p.click('[data-k="new-confirmed"]');
    await p.click('[data-k="new-go"]');
    await p.waitForSelector(".ag-live");
    // on with no approval and no key: the row, the agent's head, the box and the page's notice all name Tao-R1
    await p.waitForSelector('[data-k="ai-site-off"]');
    assert.ok((await p.innerText(".cg-assistant")).includes("Tao-R1（道乃久默认服务，已自动启用）"));
    assert.equal(await p.$('[data-k="ai-enable"]'), null);
    assert.ok((await p.innerText(".ag-live-head")).includes("Tao-R1"));
    assert.ok((await p.innerText(".ag-composer")).includes("发送后也交给 Tao-R1"));
    assert.ok((await p.innerText('[data-k="model-on"]')).includes("Tao-R1，道乃久默认服务"));
    // an identifier: refused before anything is sent
    await p.fill('[data-k="ag-say"]', "患者电话 13812345678，膝痛");
    await p.press('[data-k="ag-say"]', "Enter");
    await p.waitForTimeout(200);
    assert.equal(asked.length, 0);
    // the case in words: to the site's own model, by its own address, as Tao-R1, with no pass of the site's ledger
    await p.fill('[data-k="ag-say"]', "下楼梯的时候疼，膝盖骨头变大了。");
    await p.press('[data-k="ag-say"]', "Enter");
    await p.waitForFunction(() => document.querySelectorAll(".ag-thread .cg-msg.ai").length === 1 && !document.querySelector('[data-k="ag-stream"]'));
    assert.equal(asked.length, 1);
    assert.equal(asked[0].path, "/v1/chat/completions");
    assert.equal(asked[0].model, "Tao-R1");
    assert.ok(asked[0].messages.some((m) => m.role === "system" && m.content.includes("conversational agent of TaoClin")));
    assert.equal(asked[0].headers["x-tao-visitor"], undefined);
    assert.ok((await p.innerText(".ag-thread .cg-msg.ai")).includes("Tao-R1"));
    let rec = (await kept(p))[0];
    assert.ok(rec.audit.some((a) => a.what === "assistant" && a.detail.startsWith("agent → 127.0.0.1") && a.detail.endsWith("Tao-R1")), JSON.stringify(rec.audit.slice(-3)));
    // one click off: the rules alone, nothing sent; on again
    await p.click('[data-k="ai-site-off"]');
    await p.waitForSelector('[data-k="ai-site-on"]');
    assert.ok((await p.innerText(".ag-composer")).includes("不发送"));
    await p.fill('[data-k="ag-say"]', "晚上不疼。");
    await p.press('[data-k="ag-say"]', "Enter");
    await p.waitForTimeout(300);
    assert.equal(asked.length, 1);
    await p.click('[data-k="ai-site-on"]');
    await p.waitForSelector('[data-k="ai-site-off"]');
    // what reaches the site: the page's own files, its health, and the clinician's messages to Tao-R1 only
    for (const r of requests) assert.ok(r.method === "GET" || r.url === `${base}/v1/chat/completions`, `${r.method} ${r.url}`);
    rec = (await kept(p))[0];
    assert.equal(rec.chat.filter((t) => t.role === "agent").length, 1);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});
