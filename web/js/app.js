// TaoChronos web client: conversations with a model that uses TaoChronos's tools, every quotation checked.

import { buildHistory, formatOf, lateResult, resumable, runTurn, toolDefs, withoutReasoning } from "./agent.js";
import { chartsOf, documentOf, toMarkdown } from "./chart.js";
import { tablesOf, toMarkdown as tableMarkdown } from "./table.js";
import { streamClaude } from "./llm/anthropic.js";
import { streamChat } from "./llm/openai.js";
import { extractCitations, renderMarkdown } from "./markdown.js";
import { scrub } from "./redact.js";
import { AGENT, MODEL as ASSISTANT, PUBLISHER, PUBLISHER_EN } from "./brand.js";
import { FIXED_ID, fixedReply, touchesIdentity } from "./fixed.js";
import { activeProvider, allProviders, BROWSER_SETTINGS, loadProviders, loadSettings, modelLabel, onSettingsSaved, publicConversation, RELAY_ID,
  relayQuestions, saveSettings, setRelay, settingsKey, useSettingsOf } from "./providers.js";
import { ACCEPT, brief, cacheList, cachedList, DATA_NOTICE, isMine, MAX_BYTES, noticeSeen, personal, setNoticeSeen, sizeLabel }
  from "./mydata.js";
import { argsOf, consent, feedbackRecord, NOTICE, REASONS, setConsent, timings } from "./records.js";
import * as telemetry from "./telemetry.js";
import { callDiet, DIET_TOOLS, isDiet } from "./diet/tools.js";
import { DIET_PROMPT } from "./diet/prompt.js";
import { DIET_MODE, healthConv, healthText, isDietMode } from "./diet/privacy.js";
import { BrowserRuntime, probeServer, researchText, sameOriginServer, ServerRuntime, turnInstructions } from "./runtime.js";
import { LIMITS, pageClock } from "./limits.js";
import { pause, pausedNow, pauseText } from "./pause.js";
import * as questions from "./questions.js";
import { openInvite } from "./view/invite.js";
import * as store from "./store.js";
import * as acct from "./account.js";
import { account } from "./account.js";
import * as sync from "./sync.js";
import * as memory from "./taot/engine.js";
import * as memoryStore from "./taot/store.js";
import { allowTool } from "./taot/tasks.js";
import { memoryNotes } from "./view/taot.js";
import * as reviews from "./review/pipeline.js";
import * as reviewStore from "./review/store.js";
import { reviewClient } from "./review/client.js";
import { checkConfig as checkReview } from "./review/config.js";
import { renderReview } from "./view/review.js";
import * as clinicStore from "./clinic/store.js";
import { renderClinic } from "./view/clinic.js";
import { said, showSignIn } from "./view/signin.js";
import {
  $, bare, clip, copyText, dateGroup, debounce, download, downloadBlob, fmtMs, h, icon, moveBar, passageLabel, progressBar, replace, returnedText, sleep,
  storage, throttleFrame, toast, truncate, uid, withFound, yearLabel,
} from "./util.js";
import { renderDrawer, reportNode } from "./view/drawer.js";
import { openSettings } from "./view/settings.js";
import { answerText, displayName, fillAssistant, rawAnswer, renderedCites, renderThread, toolFamily, verifyBar } from "./view/thread.js";
import { answerArchive } from "./export.js";
import { LANG, LANGUAGE, LANGUAGES, LOCALE, setLang, SOURCE_PAGE, T, translatePage } from "./i18n.js";

// ------------------------------------------------------------------ state
const S = {
  settings: loadSettings(),
  runtime: null,
  here: null,              // the TaoChronos server that served this page, if one did
  runtimeInfo: null,
  runtimeState: { status: "idle", progress: 0, message: "" },
  relay: null,             // 道乃久默认服务: {url, ok, model, models, logs, feedback, sponsor, limits, pending} when the site has one (site.json)
  relayReady: null,
  relayRetry: null,
  catalogs: {},
  catalogAll: null,
  catalogIndex: new Map(),
  local: null,             // a runtime in this browser for 我的资料, when the one that answers is not on this machine
  data: { list: cachedList(), busy: null, ready: false }, // 我的资料: the datasets of the runtime that reads them
  mydataDefs: null,        // the 我的资料 tools, offered while there are datasets
  list: [],
  conv: null,
  running: null,
  researchRunning: null,
  drawer: { open: false, tab: "evidence", pid: null, quote: null, vertical: false, tool: null, toolQuery: "", famOpen: new Set(), toolArgs: {} },
  ui: { editing: null, openThink: new Set(), openSteps: new Set(), closedSteps: new Set(), openTools: new Set(), search: "", attachments: [], data: [],
    mode: null }, // the mode of the next new conversation: null (the classics) or "diet" (饮食与体重管理, docs/diet.md)
  passages: new Map(),
  verify: new Map(),
  stick: true,
  // 小道 · 科研综述 (docs/taot.md): its workspace — shown in the main area or not, the review open (or one another device
  // ran), the person's reviews, the day's allowance, the one running in this page
  review: { active: false, state: null, open: null, list: [], quota: null, quotaError: false, running: null, live: null, controller: null, done: null,
    tab: "manuscript", editing: null, starting: false, pendingKey: null, draft: null, last: storage.get("tc.review.last", null) },
  // TaoClin · 临床决策支持 (docs/clinic.md): its workspace — shown in the main area or not, the encounters kept in this
  // browser (read once a page), the one open, and its view's own state (view/clinic.js)
  clinic: { active: false, loaded: false, owner: null, list: [], rec: null, shown: null, lasting: null, tab: "facts", tabFor: null },
};

const el = {
  app: $("#app"), sidebar: $("#sidebar"), convs: $("#convs"), search: $("#search"), pill: $("#runtime-pill"), theme: $("#theme-btn"),
  settingsBtn: $("#settings-btn"), newChat: $("#new-chat"), newChatTop: $("#new-chat-top"), collapse: $("#collapse-sidebar"),
  main: $("#main"), toggleSidebar: $("#toggle-sidebar"), modelChip: $("#model-chip"), title: $("#conv-title"),
  toggleDrawer: $("#toggle-drawer"), lang: $("#lang-select"), thread: $("#thread"), inner: $("#thread-inner"), toBottom: $("#to-bottom"),
  composer: $("#composer"), pause: $("#pause"), input: $("#input"), send: $("#send"), attach: $("#attach"), file: $("#file"),
  attachments: $("#attachments"),
  attachData: $("#attach-data"), dataFile: $("#data-file"),
  hint: $("#hint"), drawer: $("#drawer"), scrim: $("#scrim"), settings: $("#settings"), report: $("#report"), consent: $("#consent"),
  feedback: $("#feedback"), newDiet: $("#new-diet"), disclaimer: $(".disclaimer"), newReview: $("#new-review"), newClinic: $("#new-clinic"),
};

const mobile = () => matchMedia("(max-width: 980px)").matches;
let PLACEHOLDER = ""; // the composer's placeholder as the page has it (main)
let DISCLAIMER = ""; // and the line under the composer

// ------------------------------------------------------------------ runtime
// Auto: the server that served this page (the site's own, on Cloudflare: the full corpus; or `taochronos serve`); else
// the server this browser last worked with (the full corpus), when it answers; else TaoChronos in this browser (the
// 要籍语料).  When the site's own server cannot answer, the page carries on in the browser.
const KNOWN_SERVER = "tc.server";

async function chooseRuntime() {
  const { runtime: pref, serverUrl, serverToken: token } = S.settings;
  if (pref === "server") return new ServerRuntime(serverUrl, token);
  if (pref === "browser") return new BrowserRuntime();
  S.here = await sameOriginServer(token);
  if (S.here) return new ServerRuntime(S.here, token, { label: siteServer() ? T("本站服务") : "", fallback: inBrowserInstead });
  const known = storage.get(KNOWN_SERVER, null);
  if (known) {
    showState({ status: "loading", progress: 12, message: T`寻找 TaoChronos 服务 ${known.replace(/^https?:\/\//, "")}` });
    renderPill();
    if (await probeServer(known, token)) return new ServerRuntime(known, token);
  }
  return new BrowserRuntime();
}

/** Is this page served by the site's own server (not `taochronos serve` on this or another machine)? */
function siteServer() {
  return !isLoopbackHost(location.hostname) && !/^\d+\.\d+\.\d+\.\d+$|^\[/.test(location.hostname) && !location.port;
}
const isLoopbackHost = (host) => ["localhost", "127.0.0.1", "[::1]", "::1"].includes(host);

/** The site's own server cannot answer: the page carries on with TaoChronos in this browser (the 要籍语料), without a word —
 * the load's one bar goes on, and 设置 → 运行环境 says which runtime answers.  When the server refused (err.refused), the
 * visitor is told why: a restriction is not the corpus being away. */
function inBrowserInstead(err) {
  const rt = new BrowserRuntime();
  S.running?.trace?.events.push({ at: Date.now(), what: err?.refused ? `fallback:${err.refused}` : "fallback" }); // for its record
  switchRuntime(rt);
  if (err?.refused) {
    toast(err.refused === "daily" ? T("今天在本站全量语料上的查询次数已用完：改用内置运行环境的要籍语料，明天恢复")
      : T("本站暂时限制了这个网络地址使用全量语料：改用内置运行环境的要籍语料"), "", 8000);
  }
  return rt;
}

let runtimeSwitch = null;
/** Use `ready` (a runtime already connected) or choose one; the previous runtime is stopped. */
function switchRuntime(ready = null) {
  if (!ready) S.runtimeState = { status: "idle", progress: 0, message: "" }; // a new choice: its bar starts from nothing
  runtimeSwitch = (async () => {
    const rt = ready || (await chooseRuntime());
    if (S.runtime && S.runtime !== rt) S.runtime.stop?.();
    S.runtime = rt;
    S.runtimeInfo = null;
    S.catalogs = {};
    S.catalogAll = null;
    S.mydataDefs = null;
    if (rt.local && S.local) { S.local.stop(); S.local = null; } // this runtime reads the user's data itself
    S.passages.clear();
    S.verify.clear();
    folds.clear();
    foldsNow.clear();
    rt.onStatus((st) => {
      if (S.runtime !== rt) return;
      const was = S.runtimeState.status;
      showState(st);
      renderPill();
      if (S.conv?.messages.length) return;
      if (st.status !== was || st.status === "error") renderMain();
      else moveBar(el.inner, S.runtimeState.bar); // the opening screen's bar, if it shows one
    });
    rt.start().then((info) => {
      if (S.runtime !== rt) return;
      S.runtimeInfo = info;
      if (rt.kind === "server") storage.set(KNOWN_SERVER, rt.url); // auto mode tries it first from now on
      renderPill();
      if (!S.conv?.messages.length) renderMain();
      refreshAllCites();
      if (rt.local || S.data.list.length) refreshData(); // the datasets kept from earlier visits
    }).catch((err) => {
      if (S.runtime === rt && rt.fallback && !rt.backup && err?.unavailable) rt.backup = rt.fallback(err); // else shown in the pill
    });
  })();
  return runtimeSwitch;
}

/** What the side panel's pill and the opening screen show of the runtime: its state, and `bar`, the one progress bar of a
 * load, which never goes back — when the runtime tried first cannot answer and another takes over (a server, then the
 * browser), the bar waits until the new count passes it. */
function showState(st) {
  const was = S.runtimeState;
  S.runtimeState = { ...st, bar: st.status === "ready" ? 100 : Math.max(was.status === "ready" ? 0 : was.bar || 0, st.progress || 0) };
}

async function ensureRuntime() {
  if (!S.runtime) await (runtimeSwitch || switchRuntime());
  try {
    await S.runtime.start();
  } catch (err) {
    if (await fellBack(err)) return ensureRuntime();
    throw new Error(T`TaoChronos 运行环境不可用：${err.message}`);
  }
  S.runtimeInfo = await S.runtime.info();
  return S.runtime;
}

/** The site's own server could not be reached: the page has carried on in the browser (true), or it had no other way. */
async function fellBack(err) {
  const rt = S.runtime;
  if (rt?.kind !== "server" || !rt.fallback || !err?.unavailable) return false;
  rt.backup ||= rt.fallback(err);
  await runtimeSwitch;
  return S.runtime !== rt;
}

/** The runtime a turn runs on.  A browser runtime still loading describes itself from its boot file, so that the model
 * is asked at once; the tools it calls wait for the runtime (runtime.call waits until it is ready). */
async function turnRuntime() {
  if (!S.runtime) await (runtimeSwitch || switchRuntime());
  if (S.runtime.kind !== "browser" || S.runtime.state?.status === "error") {
    try {
      await S.runtime.start();
    } catch (err) {
      if (await fellBack(err)) return turnRuntime();
      throw new Error(T`TaoChronos 运行环境不可用：${err.message}`);
    }
    S.runtimeInfo = await S.runtime.info();
    return S.runtime;
  }
  S.runtimeInfo ||= await S.runtime.info();
  return S.runtime;
}

async function getCatalog(mode) {
  if (!S.catalogs[mode]) {
    S.catalogs[mode] = await S.runtime.catalog(mode);
    for (const t of S.catalogs[mode].tools) S.catalogIndex.set(t.name, t);
  }
  return S.catalogs[mode];
}

function routeFor(settings = S.settings) {
  const server = S.runtime?.kind === "server" ? S.runtime : null;
  const p = activeProvider(settings);
  if (p.relay) return { kind: "direct" }; // the default service is reached directly, never through a local server
  const custom = p.custom; // a hand-set endpoint goes direct unless told otherwise (the proxy lists hosts)
  // a server started without its model proxy (the site's own) forwards no model calls
  if (settings.route === "proxy" || (settings.route === "auto" && server && !custom && S.runtimeInfo?.proxy !== false)) {
    return { kind: "proxy", serverUrl: server ? server.url : settings.serverUrl, token: server ? server.token : settings.serverToken || "" };
  }
  return { kind: "direct" };
}

function needsKey() {
  if (S.relay?.pending) return false; // the default service is being checked: sending waits for it
  const p = activeProvider(S.settings);
  if (p.apiKey || p.key_optional) return false;
  return !(routeFor().kind === "proxy" && S.runtimeInfo?.env_keys);
}

/** The runtime's standing instructions (they end with 运行环境), the user's own instructions, and what 小道 remembers of
 * them that bears on the question (`personal`: taot/engine.js, instructions — data, after every rule).  The model
 * underneath is not named in them: asked what it is built on, 道乃久 neither names nor denies it (fixed.js, 身份). */
// a visitor reading the page in another language is answered in it; the classics are still searched, and quoted, in
// the Chinese the tools return (each quotation is checked against the source character by character)
function languageNote() {
  if (SOURCE_PAGE) return "";
  const name = LANGUAGE.english;
  if (LANG === "zh-Hant") {
    return "\n\n## Answer in Traditional Chinese\nThe user is reading this site in Traditional Chinese (繁體中文). Write your "
      + "answers (and any figure or table titles) in Traditional Chinese characters. Search the corpus as usual. Quote the "
      + "classics with their [[…]] citations exactly as the tools return them, character for character: do not convert a "
      + "quotation to Traditional characters.";
  }
  return `\n\n## Answer in ${name}\nThe user is reading this site in ${name}. Write your answers (and any figure or table `
    + `titles) in ${name}. Search the corpus with Chinese terms as usual. Quote the classics in the original Chinese with `
    + `their [[…]] citations exactly as the tools return them, and follow each quotation with a ${name} translation. Give `
    + "Chinese terms, formulas and herbs with their Chinese characters, e.g. Guizhi Tang (桂枝汤).";
}

function systemPrompt(info = S.runtimeInfo, change = "", mode = "", personal = "") {
  const base = info?.system_prompt || "";
  const extra = (S.settings.instructions || "").trim();
  return `${base}${change}${mode}${extra ? `\n\n## 用户的附加指令\n${extra}` : ""}${personal ? `\n\n${personal}` : ""}${languageNote()}`;
}

/** A diet conversation's instructions: the platform's, then the diet mode's (diet/prompt.js). */
const dietPrompt = (info, change) => systemPrompt(info, change, DIET_PROMPT);

// the corpus tools a diet conversation keeps beside its own, to quote a classic when the visitor asks
const DIET_CLASSICS = /^classics(?:__|\.)(?:search|get_passage)$/;
// a diet turn's runtime when none could start: its own tools still run in the page (routed), the corpus's do not
const NO_RUNTIME = {
  call: async () => ({ ok: false, error: T("运行环境不可用"), text: `ERROR: ${T("运行环境不可用")}` }),
  research: async () => ({ ok: false, error: T("运行环境不可用"), text: `ERROR: ${T("运行环境不可用")}` }),
};

// ------------------------------------------------------------------ passages and citations
function getPassage(pid) {
  if (!S.passages.has(pid)) {
    const p = (pid.startsWith("mine:") ? dataRuntime() : S.runtime).passage(pid)
      .then((card) => { S.passages.set(pid, card); return card; })
      .catch((err) => { const card = { ok: false, passage_id: pid, error: err.message }; S.passages.delete(pid); return card; });
    S.passages.set(pid, p);
  }
  return Promise.resolve(S.passages.get(pid));
}

function passageNow(pid) {
  const v = S.passages.get(pid);
  return v && typeof v.then !== "function" ? v : null;
}

const toolTextCache = new WeakMap();
function toolText(conv) {
  if (!conv) return "";
  const stamp = `${conv.updated}:${conv.messages.length}`;
  const hit = toolTextCache.get(conv);
  if (hit && hit.stamp === stamp) return hit.text;
  const parts = [];
  for (const m of conv.messages) {
    for (const w of m.wire || []) {
      if (w.role === "tool" && typeof w.content === "string") parts.push(returnedText(w.content));
      if (Array.isArray(w.content)) for (const b of w.content) if (b.type === "tool_result" && !b.is_error) parts.push(returnedText(typeof b.content === "string" ? b.content : JSON.stringify(b.content)));
    }
    for (const seg of m.segments || []) for (const c of seg.calls || []) if (c.preview) parts.push(returnedText(c.preview));
  }
  for (const r of conv.research || []) parts.push(JSON.stringify(r.result?.hypotheses || []));
  const text = parts.join("\n");
  toolTextCache.set(conv, { stamp, text });
  return text;
}

const folds = new Map();
const foldsNow = new Map();
/** A text in the harness's normalised forms (繁→简, 异体, 通假), for comparing a quotation with its passage — by the
 * runtime that holds the user's data when it is theirs (`mine`): their rows never go to a server elsewhere. */
function normalized(text, pid, mine = false) {
  const key = pid ? `p:${pid}` : `${mine ? "m" : "q"}:${text}`;
  if (!folds.has(key)) {
    folds.set(key, (mine ? dataRuntime() : S.runtime).call("philology.normalize", { text }, { maxChars: 1000 })
      .then((out) => { const v = out?.ok ? out.result?.normalized ?? null : null; foldsNow.set(key, v); return v; })
      .catch(() => null));
  }
  return folds.get(key);
}

const citeKey = (pid, quote) => `${S.conv?.id || ""}|${pid}|${quote || ""}`;

function statusFor(pid, quote) {
  const v = S.verify.get(citeKey(pid, quote));
  return v && typeof v.then !== "function" ? v : null;
}

function queueVerify(pid, quote) {
  const key = citeKey(pid, quote);
  if (S.verify.has(key) || !S.runtime) return;
  const conv = S.conv;
  const job = (async () => {
    const card = await getPassage(pid);
    let res;
    if (!card?.ok) {
      res = { status: "bad", label: T("查无此段"), mark: "✕", title: T("当前语料中没有这个段落号：可能是模型编造的出处，或它来自另一个语料") };
    } else {
      const grounded = toolText(conv).includes(pid);
      if (quote && S.settings.verifyQuotes !== false) {
        let ok = bare(card.text).includes(bare(quote));
        let folded = false;
        if (!ok) { // another script or variant forms of the same words: compare after the harness's own normalisation
          const mine = pid.startsWith("mine:");
          const [q, t] = await Promise.all([normalized(quote, null, mine), normalized(card.text, pid, mine)]);
          folded = ok = Boolean(q && t && bare(t).includes(bare(q)));
        }
        const unseen = grounded ? "" : T("（此段未经本轮工具返回）");
        res = ok
          ? { status: "ok", label: T("原文一致"), mark: "✓", title: folded ? T`引文与《${card.title}》原文在繁简、异体归一后一致${unseen}` : T`引文与《${card.title}》原文逐字一致${unseen}` }
          : { status: "warn", label: T("与原文不符"), mark: "≠", title: T("引文与原文未能逐字对应（繁简、异体归一后亦然）：可能是节引、改写或误引，请点开核对") };
      } else {
        res = grounded
          ? { status: "ok", label: T("出处已检"), mark: "○", title: T("出处经本轮工具返回（没有直接引文可逐字核对）") }
          : { status: "warn", label: T("未经检索"), mark: "?", title: T("出处存在于语料，但未经本轮工具返回") };
      }
    }
    S.verify.set(key, res);
    refreshCites(pid);
    return res;
  })();
  S.verify.set(key, job);
}

function citeChip(pid, quote, card) {
  card = card || S.conv?.evidence?.[pid] || passageNow(pid);
  const st = quote === undefined ? null : statusFor(pid, quote);
  const b = h("button.cite", {
    type: "button", class: st?.status || (quote === undefined ? "" : "pending"),
    title: st?.title || (quote === undefined ? T("查看原文") : T("核对中…")),
    dataset: { pid, quote: quote || "", cite: quote === undefined ? "card" : "text" },
  }, st ? h("span.mk", st.mark) : null, passageLabel(card?.ok === false ? null : card, pid));
  b.addEventListener("click", (e) => { e.stopPropagation(); openPassage(pid, quote || null); });
  if (!st && quote !== undefined) queueVerify(pid, quote);
  return b;
}

function refreshCites(pid) {
  for (const b of document.querySelectorAll(`.cite[data-pid="${CSS.escape(pid)}"][data-cite="text"]`)) {
    const st = statusFor(pid, b.dataset.quote || null);
    if (!st) continue;
    b.className = `cite ${st.status}`;
    b.title = st.title;
    let mk = b.querySelector(".mk");
    if (!mk) { mk = h("span.mk"); b.prepend(mk); }
    mk.textContent = st.mark;
    const card = S.conv?.evidence?.[pid] || passageNow(pid);
    if (card && card.ok !== false) b.lastChild.textContent = passageLabel(card, pid);
  }
  refreshVerifyBars();
  if (S.drawer.open && S.drawer.tab === "evidence") renderDrawerSoon();
}

const refreshVerifyBars = debounce(() => {
  if (!S.conv) return;
  for (const bar of document.querySelectorAll(".verify-bar[data-verify]")) {
    const m = S.conv.messages.find((x) => x.id === bar.dataset.verify);
    const body = bar.closest(".body");
    const next = m && body ? verifyBar(m, threadCtx, renderedCites(body)) : null;
    if (next) bar.replaceWith(next); else bar.remove();
  }
}, 60);

function refreshAllCites() {
  for (const b of document.querySelectorAll(".cite[data-cite='text']")) queueVerify(b.dataset.pid, b.dataset.quote || null);
}

function bestStatus(pid) {
  if (!S.conv) return null;
  const found = [];
  for (const [k, v] of S.verify) if (k.startsWith(`${S.conv.id}|${pid}|`) && v && typeof v.then !== "function") found.push(v);
  if (!found.length) return null;
  return found.find((v) => v.status === "bad") || found.find((v) => v.status === "warn") || found[0];
}

function citesOf(m) {
  return extractCitations(answerText(m));
}

// what the runtime answers for a passage the corpus has not (classics.get_passage, the backup's passage)
const NOT_HELD = /^(?:KeyError|PassageNotFound)\b/;

/** The passages an answer cites that the corpus has not, for the self-check (自查): only those the runtime answers it
 * has no such passage for — never one a tool returned in this conversation (it may come from another corpus), one whose
 * lookup failed otherwise (a network error), or a row of the user's data (`mine:`). */
async function missingCites(conv, text) {
  const returned = toolText(conv);
  const pids = [...new Set(extractCitations(text).map((c) => c.pid))]
    .filter((pid) => !pid.startsWith("mine:") && !conv.evidence?.[pid] && !returned.includes(pid));
  const cards = await Promise.all(pids.map((pid) => getPassage(pid)));
  return pids.filter((pid, i) => cards[i]?.ok === false && NOT_HELD.test(cards[i].error || ""));
}

function registerEvidence(conv, cards) {
  if (!conv || !cards?.length) return;
  conv.evidence ||= {};
  for (const c of cards) {
    if (!c?.passage_id) continue;
    const old = conv.evidence[c.passage_id];
    if (!old) conv.evidence[c.passage_id] = { ...c };
    else for (const [k, v] of Object.entries(c)) if (k !== "found" && v !== undefined && v !== null && v !== "" && (old[k] === undefined || (k === "text" && String(v).length > String(old.text || "").length))) old[k] = v;
    // what a search found it under (withFound) is the latest search's: set, or cleared by one that found it as asked
    const card = conv.evidence[c.passage_id];
    if (c.found) card.found = c.found;
    else if ("found" in c) delete card.found;
  }
}

// ------------------------------------------------------------------ conversations
function newConversation(title = T("新对话"), mode = null) {
  const conv = { id: uid("c_"), title, created: Date.now(), updated: Date.now(), pinned: false, messages: [], evidence: {}, research: [] };
  // a diet conversation lives in this page only until the visitor keeps it (store.js writes no ephemeral one)
  if (mode === DIET_MODE) Object.assign(conv, { mode: DIET_MODE, ephemeral: true });
  return conv;
}

const persistNow = async (conv) => {
  if (!conv) return;
  try {
    await store.putConversation(conv);
    sync.schedule(); // to the signed-in person's account, a few seconds later (sync.js; nothing where nobody signs in)
  } catch (err) {
    toast(T`保存失败：${err.message}`, "err");
  }
};
const persistSoon = debounce((conv) => persistNow(conv), 600);

function touch(conv) {
  // newer than the copy it changes, whatever this device's clock says (another's, ahead of it, made that copy): of two
  // copies the account keeps the newer (sync.js)
  conv.updated = Math.max(Date.now(), Number(conv.updated || 0) + 1);
  if (!S.list.includes(conv)) S.list.unshift(conv);
}

async function openConversation(id) {
  if (S.running && S.running.convId !== id) { /* a turn keeps running in the background; its conversation keeps updating */ }
  const conv = S.list.find((c) => c.id === id) || (await store.getConversation(id));
  if (!conv) return newChat();
  const renamed = publicConversation(conv); // one another tab kept
  const busy = await heldNow();
  if (settleCalls(conv, busy) || renamed) store.putConversation(conv).catch(() => {});
  runtimeSwitch?.then(() => followAgain(conv, busy), () => {});
  S.review.active = false;
  S.clinic.active = false;
  S.conv = conv;
  S.ui.editing = null;
  S.drawer.pid = null;
  location.hash = `#/c/${conv.id}`;
  closeSidebarOnMobile();
  renderAll();
  scrollToBottom(false);
}

function newChat(mode = null) {
  S.review.active = false;
  S.clinic.active = false;
  S.conv = null;
  S.ui.mode = mode === DIET_MODE ? DIET_MODE : null;
  S.ui.editing = null;
  S.ui.attachments = [];
  S.drawer.pid = null;
  history.replaceState(null, "", location.pathname + location.search);
  closeSidebarOnMobile();
  renderAll();
  if (el.inner.querySelector(".hero .partner-links")) el.thread.scrollTop = 0;
  el.input.focus();
}

async function deleteConversation(conv) {
  if (!confirm(T`删除对话「${truncate(conv.title, 30)}」？此操作不可撤销。`)) return;
  if (S.running?.convId === conv.id) stop();
  await store.deleteConversation(conv.id);
  sync.removed(conv.id); // and in the account, where the person's other browsers follow
  memory.forgetConversations([conv.id]).catch(() => {}); // 小道's memories name it no more (they stay)
  S.list = S.list.filter((c) => c !== conv);
  if (S.conv === conv) newChat(); else renderSidebar();
}

// ------------------------------------------------------------------ sending
async function send(text, images = []) {
  text = (text || "").trim();
  const data = S.ui.data.map((id) => S.data.list.find((d) => d.id === id)).filter(Boolean).map(brief);
  if (!text && data.length) text = T("请先概述我上传的资料，再建议可以做哪些分析。");
  if (!text && !images.length) return;
  if (S.running) return;
  if (!fixedReply(text, images)) { // a question the page answers itself needs no model, so no key
    if (S.relay?.pending) await S.relayReady;
    if (needsKey() && S.relay?.url && !S.relay.ok) await recheckRelay([15000]); // the default service, once more
    if (needsKey()) {
      el.input.value = text;
      autosize();
      toast(T`请先为 ${ASSISTANT} 配置底层模型的 API Key`);
      openSettings(S, settingsCtx, "model");
      return;
    }
    if (heldBack()) return; // the question stays where it was typed
  }
  const diet = S.conv ? isDietMode(S.conv) : S.ui.mode === DIET_MODE;
  // a diet conversation is never recorded: there is nothing to ask consent for
  if (!diet && S.relay?.ok && S.relay.logs && consent() === null) await askConsent();
  let conv = S.conv;
  if (!conv) {
    conv = newConversation(truncate(text.replace(/\s+/g, " "), 30) || T("图片"), diet ? DIET_MODE : null);
    S.conv = conv;
    location.hash = `#/c/${conv.id}`;
  }
  if (healthText(text)) conv.health = true; // the visitor's own health: this conversation is never recorded from now on
  const asked = { id: uid("m_"), role: "user", text, images, ...(data.length ? { data } : {}), created: Date.now() };
  conv.messages.push(asked);
  const msg = { id: uid("m_"), role: "assistant", created: Date.now(), status: "streaming", segments: [] };
  conv.messages.push(msg);
  // 小道: what the message asks of the memory outright (记住…, 忘掉…), done before the turn, and what it shows of the
  // person's preferences, counted (taot/engine.js)
  const noted = await memory.beforeTurn(conv, asked, { unnamed: unnamed(conv) }).catch(() => null);
  touch(conv);
  el.input.value = "";
  S.ui.attachments = [];
  S.ui.data = [];
  autosize();
  renderAttachments();
  renderAll();
  scrollToBottom(true);
  if (noted?.inspect && !images.length) return answerMemory(conv, msg);
  await runAssistant(conv, msg);
}

/** Answer the user's question in `msg` — or, with `resume` (the messages of a turn that did not get its answer), take
 * that turn up again: none of its tools runs again, and what it had already taken (rounds, tokens, time) is added to.
 * `task`: a task of 小道's (taot/tasks.js) this turn runs — only the tools of its families, its rounds and its tokens, no
 * memory written. */
async function runAssistant(conv, msg, { resume = null, task = null } = {}) {
  const idx = conv.messages.indexOf(msg);
  const user = conv.messages[idx - 1];
  const fixed = fixedReply(user.text, user.images);
  if (fixed) return answerFixed(conv, msg, fixed);
  // asked, even in passing, who answers or what it runs on: no thinking is asked for, and none is shown or kept
  const hidden = touchesIdentity(user.text);
  const controller = new AbortController();
  const hurry = new AbortController(); // the user asks for the answer without the tools still running
  const trace = { requests: [], tools: [], events: [] }; // where the turn's time went, for its record
  const before = resume ? { rounds: msg.rounds || 0, usage: msg.usage || null, ms: msg.ms || 0 } : null; // taken up again
  S.running = { controller, hurry, trace, convId: conv.id, msgId: msg.id };
  const release = hold(msg.id); // a page opened meanwhile leaves the turn to this one (settleCalls)
  renderComposer();
  const provider = activeProvider(S.settings);
  // the default service by its own model names only (Tao-R1, or the second model it offers by its public name)
  msg.model = provider.relay ? provider.model || ASSISTANT : provider.model;
  if (provider.relay && provider.model && provider.model !== ASSISTANT) msg.publicModel = true; // a name the service gave: kept (publicConversation)
  if (provider.relay) {
    // each call of this turn names it, so the turn counts once however many rounds it takes: for a model limited in
    // questions (relay/src/relay.js, questionOf) and for the site's counts (relay/src/gate.js).  Only where the relay
    // says it takes the name, or limits the model in questions — a relay older than either would refuse the header.
    // With the name, this browser's pass for the site's activity ledger, unless the conversation touches the visitor's
    // own health or data (telemetry.js).  And where a signed-in person's questions of the day are counted (questions.js),
    // whatever the model: the relay takes the name since before it counted them
    const named = Boolean(S.relay?.activity?.turn) || Number(relayQuestions()[provider.model]) > 0 || countsQuestions();
    provider.headers = { ...(provider.headers || {}), ...telemetry.turnHeaders(msg.id, { named, unnamed: unnamed(conv) }) };
    // where the site has accounts, the service is a signed-in person's: their pass, as it is at each round of the turn
    // (a long turn outlives one: account.js asks for the next in time)
    if (account.state === "in") {
      await acct.relayPass();
      Object.defineProperty(provider.headers, "X-Tao-Account", { enumerable: true, configurable: true, get: () => acct.passNow() || "" });
    }
  }
  msg.provider = provider.id;
  const started = Date.now();
  const sink = [];
  msg.wire = hidden ? [] : sink; // a hidden turn's messages are kept only once their reasoning is removed
  if (hidden) msg.hideThinking = true;
  msg.wireFormat = formatOf(provider);
  msg.wireProvider = provider.id;
  let was = null; // the runtime and corpus the turn began on
  let recall = null; // the memories the turn's instructions carried (小道)
  const clock = pageClock(); // how long the page is hidden, or does not run, while the turn does
  try {
    const diet = isDietMode(conv);
    // a diet conversation needs no runtime for its own tools: one that cannot start leaves it without the corpus only
    const runtime = diet ? await turnRuntime().catch(() => NO_RUNTIME) : await turnRuntime();
    was = runtimeNow();
    // a task's turn reads the whole catalog, each tool by its family, and is given those of its families only
    const catalog = runtime === NO_RUNTIME ? { tools: [] } : await (diet ? getCatalog(S.settings.toolMode).catch(() => ({ tools: [] }))
      : getCatalog(task ? "all" : S.settings.toolMode));
    // a diet conversation: its own tools, run in this page, and the corpus search to quote a classic
    const tools = diet ? [...DIET_TOOLS, ...toolDefs(catalog).filter((t) => DIET_CLASSICS.test(t.name))]
      : task ? toolDefs({ tools: catalog.tools.filter((t) => allowTool(task, t.name, t.family)) }) : toolDefs(catalog);
    if (!diet && !task && (S.data.list.length || personal(conv))) { // the 我的资料 tools, while there is data to read
      for (const t of await mydataDefs()) if (!tools.some((x) => x.name === t.name)) tools.push({ name: t.name, description: t.description, parameters: t.parameters });
    }
    // 小道: the memories this question is given, in its instructions, and the memory's own tools (never a task's)
    recall = diet ? null : memory.instructions(conv, user.text || "", { fresh: (user.taot?.saved || []).filter((n) => !n.undone).map((n) => n.id) });
    if (!diet && !task) for (const t of memory.tools(conv, { unnamed: unnamed(conv) })) if (!tools.some((x) => x.name === t.name)) tools.push(t);
    const prompt = diet ? dietPrompt : (info, change) => systemPrompt(info, change, "", recall?.block || "");
    const families = task ? new Map(catalog.tools.map((t) => [t.name, t.family])) : null;
    const history = buildHistory(conv.messages.slice(0, idx - 1), provider);
    let settings = hidden ? { ...S.settings, thinking: false } : S.settings;
    const hooks = makeHooks(conv, msg, before?.usage);
    if (task) {
      // a task's limits, the page's to keep: its rounds, and its tokens — the answer asked for at four fifths of them,
      // the turn stopped at all of them
      settings = { ...settings, maxSteps: Math.min(task.data.steps, Number(settings.maxSteps) || task.data.steps) };
      const counted = hooks.usage;
      hooks.usage = (u) => {
        counted(u);
        const spent = (msg.usage?.input || 0) + (msg.usage?.output || 0);
        if (spent >= task.data.tokens) {
          msg.budget = T("已达到任务的 tokens 上限，任务停止。");
          controller.abort();
        } else if (spent >= task.data.tokens * 0.8 && !hurry.signal.aborted) hurry.abort();
      };
    }
    const result = await runTurn({
      provider, settings, route: routeFor(), runtime: routed(runtime, { conv, msg, unnamed: unnamed(conv), task, families }),
      tools, system: turnInstructions(runtime, S.runtimeInfo, prompt), history, user, signal: controller.signal, hurry: hurry.signal,
      hooks, sink, trace, resume, rounds: before?.rounds,
      review: (text) => missingCites(conv, text), scope: lookupScope,
    });
    msg.rounds = result.rounds;
    msg.usage = addUsage(before?.usage, result.usage);
    if (result.model && !provider.relay) msg.model = result.model;
    msg.status = controller.signal.aborted ? "stopped" : "done";
    if (result.unanswered && msg.status === "done") { // its model kept calling tools after they came to an end
      msg.unanswered = true;
      msg.error = T("工具已经停止调用，模型却仍要调用，没有给出回答。可以点“继续作答”，请它根据已有结果再答一次。");
    }
  } catch (err) {
    if (err?.name === "AbortError" || controller.signal.aborted) msg.status = "stopped";
    else if (provider.relay && err?.kind === "question_limit") {
      // the person's questions of the day spent (questions.js): said in the page's own words, with the way to invite a
      // friend by it; no pause — an invitation accepted meanwhile gives questions before the day ends
      msg.status = "error";
      msg.error = questions.limitText(err.questions, err.retryAfter);
      msg.limit = true;
      questions.refused(err.questions);
    } else {
      msg.status = "error";
      msg.error = err?.message || String(err);
      pause(provider.id, err, msg.error); // it said when to come back: nothing more is sent to it before (pause.js)
    }
  } finally {
    const page = clock.stop();
    msg.ms = (before?.ms || 0) + Date.now() - started;
    if (resume) msg.resumed = (msg.resumed || 0) + 1;
    if (resume && !sink.length) sink.push(...resume); // taken up again, but stopped before it began: what it had stays
    if (hidden) msg.wire = withoutReasoning(sink);
    for (const seg of msg.segments) {
      seg.offer = false;
      for (const c of seg.calls || []) if (WAITING.has(c.status)) { c.status = "stopped"; c.summary = T("已停止"); }
    }
    S.running = null;
    release();
    touch(conv);
    await persistNow(conv);
    if (S.conv === conv) {
      renderAll();
      if (S.stick) scrollToBottom(false);
    } else {
      renderSidebar();
    }
    renderComposer();
    recordTurn(conv, msg, { started, trace, was, ...page });
    reportTurn(conv, msg, provider, trace);
    if (provider.relay && countsQuestions()) questions.refresh(); // what is left of the day's questions now
    // 小道, the turn done: the memories it used counted, a project it bears on linked to it (with the passages its
    // answer cited that the page found as quoted), the memory put in order when it is due — never from a task's turn
    if (recall && !task) memory.afterTurn(conv, recall, { verified: verifiedIn(conv, msg), unnamed: unnamed(conv) }).catch(() => {});
  }
}

/** The passages an answer cites that the page found as quoted (✓), when its conversation is the one shown. */
function verifiedIn(conv, msg) {
  if (S.conv !== conv) return [];
  return [...new Set(citesOf(msg).filter((c) => statusFor(c.pid, c.quote)?.status === "ok").map((c) => c.pid))];
}

/** The page's own answer to "what do you remember about me?" (小道): the memory's own words, from this browser — no model
 * asked, and never recorded, whatever the visitor agreed to. */
async function answerMemory(conv, msg) {
  Object.assign(msg, { status: "done", provider: FIXED_ID, rounds: 0, memory: true, segments: [{ type: "text", round: 1, text: memory.inspectReply() }] });
  touch(conv);
  await persistNow(conv);
  if (S.conv === conv) {
    renderAll();
    if (S.stick) scrollToBottom(false);
  } else {
    renderSidebar();
  }
}

/** A conversation whose turns are counted for no one: it touches the visitor's own data or their health. */
const unnamed = (conv) => personal(conv) || healthConv(conv) || isDietMode(conv);

/** A turn's end, in counts, for the site's activity ledger — where the site has one and the visitor has not switched
 * the count off (telemetry.js).  Whatever the provider: a question asked of the visitor's own model is counted by this
 * alone.  Nothing of what was asked or answered. */
function reportTurn(conv, msg, provider, trace = null) {
  try {
    const idx = conv.messages.indexOf(msg);
    const now = runtimeNow();
    const collecting = Boolean(S.relay?.ok && S.relay.logs);
    telemetry.report(telemetry.turnEnd({
      id: msg.id, provider, status: msg.status, rounds: msg.rounds, usage: msg.usage, ms: msg.ms, trace,
      module: isDietMode(conv) ? "diet" : personal(conv) ? "mydata" : "chat",
      turnIndex: conv.messages.slice(0, idx).filter((m) => m.role === "user").length,
      consent: collecting ? consent() === true && !personal(conv) && !healthConv(conv) : undefined,
      runtime: now.runtime, corpus: now.corpus, unnamed: unnamed(conv),
    }));
  } catch { /* not the visitor's concern */ }
}

/** Two turns' tokens (or one's, the other none) added up. */
const addUsage = (a, b) => (a && b ? { input: (a.input || 0) + (b.input || 0), output: (a.output || 0) + (b.output || 0) } : b || a || null);

/** A turn that did not get its answer — it failed, was stopped, or its model kept calling tools — but whose tools gave
 * results: the last of its conversation, it can be taken up again from them by the provider that ran it. */
function canResume(m) {
  const conv = S.conv;
  if (!conv || S.running || conv.messages.at(-1) !== m || m.role !== "assistant") return false;
  if (m.status !== "error" && m.status !== "stopped" && !m.unanswered) return false;
  const provider = activeProvider(S.settings);
  return m.wireFormat === formatOf(provider) && m.wireProvider === provider.id && resumable(m.wire, m.wireFormat);
}

/** 继续作答: the user takes up a turn that did not get its answer — none of its tools runs again, and the model is asked
 * for the answer from what they gave (agent.js, runTurn's `resume`).  Not 重试, which begins the turn again. */
async function resumeAnswer(msgId) {
  const conv = S.conv;
  const msg = conv?.messages.at(-1);
  if (!msg || msg.id !== msgId || !canResume(msg) || heldBack()) return;
  const resume = msg.wire;
  // what a round whose reply did not come whole had shown goes: the answer is asked for again
  if (Number.isFinite(msg.heard)) msg.segments = msg.segments.filter((s) => !(s.round > msg.heard));
  delete msg.error;
  delete msg.unanswered;
  msg.status = "streaming";
  touch(conv);
  renderAll();
  scrollToBottom(true);
  await runAssistant(conv, msg, { resume });
}

/** The runtime that answers now, and its corpus, as a turn's record names them. */
const runtimeNow = () => ({ runtime: S.runtimeInfo?.runtime || S.runtime?.kind, corpus: S.runtimeInfo?.corpus?.kind });
/** What a lookup's result depends on besides what it asks: the runtime, its version and profile, the corpus it reads (a
 * turn answers a lookup from the same one made before only where these are the same: agent.js, execute). */
function lookupScope() {
  const info = S.runtimeInfo || {};
  const c = info.corpus || {};
  return JSON.stringify([info.runtime || S.runtime?.kind, info.version, info.profile, c.kind, c.books, c.passages, c.characters]);
}

/** A question the page answers itself (fixed.js): the same reply every time, without a model or tools. */
async function answerFixed(conv, msg, text) {
  Object.assign(msg, { status: "done", provider: FIXED_ID, rounds: 0, segments: [{ type: "text", round: 1, text }] });
  touch(conv);
  await persistNow(conv);
  if (S.conv === conv) {
    renderAll();
    if (S.stick) scrollToBottom(false);
  } else {
    renderSidebar();
  }
  recordTurn(conv, msg);
  reportTurn(conv, msg, { id: FIXED_ID, fixed: true });
}

// the states of a call the turn still waits for (a research run left to go on by itself, "background", it does not)
const WAITING = new Set(["preparing", "loading", "queued", "running"]);
// the research runs this page follows to their end without a turn waiting for them — calls it left to go on by
// themselves, or an earlier page did (followAgain), and runs begun from the research panel (conv.jobs) —, until they end
const LATER = new WeakSet();

// A page holds a lock named by a turn's message while it runs the turn or follows a research run of it, and one named by
// a run begun from the research panel while it follows that (Web Locks, where the browser has them; shared, as a page
// may hold one more than once): a page opened later — a reload, another tab — tells what another page still runs from
// what none runs any more.
const LOCKS = globalThis.navigator?.locks || null;

/** Hold the lock named `name` until the function returned is called. */
function hold(name) {
  if (!LOCKS) return () => {};
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  LOCKS.request(`tc:${name}`, { mode: "shared" }, () => held).catch(() => {});
  return release;
}

/** The names of the locks the pages of this site hold, or ask for, now (none known without Web Locks). */
async function heldNow() {
  try {
    const q = (await LOCKS?.query()) || {};
    return new Set([...(q.held || []), ...(q.pending || [])].map((l) => String(l.name).replace(/^tc:/, "")));
  } catch {
    return new Set();
  }
}

function makeHooks(conv, msg, usageBefore = null) {
  let round = 0;
  let refs = {};
  let offer = null; // the wait after which the page offers to answer with what it has
  // a round that writes on an answer cut at the output limit goes on in the segments the cut one wrote (one answer, no
  // seam); `base`: what they held before it
  let joining = false;
  let base = null;
  const update = () => { if (S.conv === conv) renderMessageSoon(msg); persistSoon(conv); };
  // the model is asked, and nothing of its reply has come: kept with the running turn (not the message: it is not
  // stored), and drawn again each second so that the page says how long (thread.js, waitNode).  `heard`: its thinking
  // comes, where that is not shown
  const run = S.running;
  let ticking = null;
  const waitOver = () => {
    clearInterval(ticking);
    ticking = null;
    if (run) run.wait = null;
  };
  const waitFor = (attempt) => {
    if (!run) return;
    run.wait = { since: Date.now(), attempt, heard: false };
    ticking ||= setInterval(() => {
      if (S.running !== run || !run.wait) { clearInterval(ticking); ticking = null; return; } // the turn is over
      if (S.conv === conv) renderMessageSoon(msg);
    }, 1000);
  };
  const segment = (type) => {
    if (!refs[type]) {
      refs[type] = type === "tools" ? { type, round, calls: [] } : { type, round, text: "" };
      msg.segments.push(refs[type]);
    }
    return refs[type];
  };
  // what the page shows of each call, by the turn's own record of it: two calls of a turn may share an id (a service
  // that numbers its calls afresh in each reply)
  const shown = new Map();
  const findCall = (call) => shown.get(call) || null;
  // a round's tools waited on for LIMITS.offer: the page offers to answer with what it has
  const offerLater = (s) => {
    if (offer || s.offer) return;
    offer = setTimeout(() => {
      offer = null;
      if (S.running?.msgId === msg.id && s.calls.some((c) => WAITING.has(c.status))) { s.offer = true; update(); }
    }, LIMITS.offer);
  };
  const end = (call, out, later = false) => {
    const c = findCall(call);
    if (c) callEnded(conv, msg, c, out, later);
  };
  // what this round had shown goes: the round is asked again.  A round writing on a cut answer leaves that answer as it
  // was (and the next asking writes on it again)
  const drop = () => {
    msg.segments = msg.segments.filter((s) => s.round !== round);
    if (!base) { refs = {}; return; }
    refs = Object.fromEntries(Object.entries(refs).filter(([, s]) => s.round !== round));
    if (refs.text) refs.text.text = base.text;
    if (refs.thinking) refs.thinking.text = base.thinking;
  };
  return {
    round(n) {
      round = n;
      clearTimeout(offer);
      offer = null;
      if (joining) base = { text: refs.text?.text || "", thinking: refs.thinking?.text || "" };
      else { refs = {}; base = null; }
      joining = false;
      msg.rounds = n;
      waitFor(1); // its request goes out next
      update();
    },
    thinking(delta) {
      if (msg.hideThinking) { // it thinks, unseen: the wait says so
        if (run?.wait && !run.wait.heard) { run.wait.heard = true; update(); }
        return;
      }
      waitOver();
      const s = segment("thinking");
      s.started ||= Date.now();
      s.text += delta;
      s.ms = Date.now() - s.started;
      update();
    },
    text(full) { waitOver(); segment("text").text = (base?.text || "") + full; update(); },
    toolPending(index, name) {
      waitOver();
      const s = segment("tools");
      const key = `p${index}`;
      let c = s.calls.find((x) => x.pending === key);
      if (!c) { c = { pending: key, name: name || "…", status: "preparing", family: toolFamily(name || "", S.catalogIndex) }; s.calls.push(c); }
      else if (name && c.name === "…") { c.name = name; c.family = toolFamily(name, S.catalogIndex); }
      update();
    },
    toolStart(call) {
      waitOver();
      const s = segment("tools");
      s.calls = s.calls.filter((c) => !c.pending);
      const c = { id: call.id, name: call.name, args: call.args, status: "running", family: toolFamily(call.name, S.catalogIndex), started: call.started, since: call.started };
      s.calls.push(c);
      shown.set(call, c);
      msg.toolCount = (msg.toolCount || 0) + 1;
      offerLater(s);
      update();
    },
    // it waits for the runtime to load ("loading"), or for its turn ("queued"); then it runs
    toolWaiting(call, why) {
      const c = findCall(call);
      if (!c || !WAITING.has(c.status)) return;
      c.status = why === "loading" ? "loading" : "queued";
      update();
    },
    toolRunning(call) {
      const c = findCall(call);
      if (!c || !WAITING.has(c.status)) return;
      c.status = "running";
      c.since = Date.now();
      update();
    },
    toolProgress(call, p) {
      const c = findCall(call);
      if (!c) return;
      c.progress = researchText(p);
      update();
    },
    // a research run a server began: kept with the call at once, for a page opened again to follow it (followAgain)
    toolJob(call, job) {
      const c = findCall(call);
      if (!c) return;
      c.job = job;
      persistNow(conv);
    },
    toolEnd: (call, out) => end(call, out),
    // a research run the turn did not wait for: its end comes later, to the research panel
    toolLater(call, ending) {
      const c = findCall(call);
      if (!c) return;
      LATER.add(c);
      const release = hold(msg.id);
      ending.then((out) => {
        release();
        LATER.delete(c);
        end(call, out, true);
        laterToast(out);
      });
    },
    retry(attempt, err) {
      // its thinking, its text and the calls it was writing (none had run)
      drop();
      // said as it is: the service answered and refused for now, or the connection itself broke
      const status = Number(err?.status) || 0;
      toast(status === 429 ? T`模型服务繁忙，正在重试（第 ${attempt} 次）…`
        : status >= 500 ? T`模型服务暂时出错（${status}），正在重试（第 ${attempt} 次）…`
          : T`连接中断，正在重试（第 ${attempt} 次）…`);
      waitFor(attempt + 1); // asked again after its pause: the wait says which try this is
      update();
    },
    usage(u) { msg.usage = addUsage(usageBefore, u); },
    assistant(res) {
      waitOver(); // the reply is whole (its tools run next, or the page checks its citations)
      msg.heard = round; // the last round whose reply came whole: what a later one showed goes if the turn is taken up again
      if (res.thinking && !refs.thinking && !msg.hideThinking) segment("thinking").text = res.thinking;
      const text = (base?.text || "") + (res.text || "");
      if (res.text && (!refs.text || refs.text.text !== text)) segment("text").text = text;
      update();
    },
    continued(what) {
      if (what === "answer") { joining = true; return; } // the next round writes on from where it stopped
      // all of the reply went on thinking: what it showed goes, and the round is asked again without
      drop();
      joining = Boolean(base);
      toast(T("思考用完了输出上限：正在请它少想一些，直接作答…"));
      update();
    },
    cut(why) {
      msg.error = {
        answer: T("回答在输出上限处被截断，续写后仍未写完。可在设置中调高“最大输出”后重新生成。"),
        thinking: T("回复在思考时就用完了输出上限，没有写出回答。可在设置中调高“最大输出”，或关闭“启用思考”后重新生成。"),
        context: T("回复写满了模型能读的上下文，没能写完：这个对话太长了。可以开一个新对话接着问。"),
        filtered: T("回复被模型服务的内容审核中止，回答可能不完整。"),
      }[why];
    },
    limit(max, why) {
      msg.error = why === "time" ? T`这一轮回答已超过 ${Math.round(LIMITS.turn / 60000)} 分钟，不再调用工具，回答可能不完整。`
        : why === "asked" ? T("你选择了不再等待工具，回答可能不完整。")
        : T`已达到每轮最多 ${max} 步工具调用的上限，回答可能不完整。可在设置中调高上限。`;
    },
    review(missing, at) { // the answer cites passages the corpus has not (自查): folded, while the model answers again
      for (const s of msg.segments) if (s.type === "text") s.superseded = true;
      // `wireAt`: where the answer ends in the turn's messages, for a page opened again while it is rewritten (settleCalls)
      msg.segments.push({ type: "check", round, missing, wireAt: at });
      update();
    },
    reviewCut(err) { // no rewrite came: what it had begun goes, and the answer the self-check was about stands
      unrewrite(msg, err);
      if (err) pause(msg.provider, err, err.message || String(err)); // refused with a time to come back: paused, as after a turn
      update();
    },
  };
}

/** The self-check's rewrite of `msg` taken out (自查): what it had begun to write goes, its note says it did not come
 * (and why: `err`), and the answer it was about stands. */
function unrewrite(msg, err = null) {
  const at = msg.segments.findIndex((s) => s.type === "check");
  if (at >= 0) {
    msg.segments = msg.segments.filter((s, k) => k <= at || s.type !== "text");
    Object.assign(msg.segments[at], { cut: true }, err ? { error: truncate(err.message || String(err), 160) } : {});
  }
  for (const s of msg.segments) delete s.superseded;
}

/** A call's end as its step shows it, from its outcome; `later`: a research run's that went on without its turn (its
 * results come to the research panel, which is not opened for them). */
function callEnded(conv, msg, c, out, later = false) {
  c.status = out.ok ? "ok" : out.status || "error";
  c.ms = Date.now() - (c.started || Date.now());
  c.summary = out.ok ? `${out.summary || T("完成")}${out.reused ? T("（与先前的同一调用相同，没有重新运行）") : ""}` : truncate(out.error || T("失败"), 120);
  c.error = out.ok ? null : out.error;
  c.preview = (out.text || "").slice(0, 8000);
  const cites = out.ok ? withFound(out.citations, out.result) : out.citations; // a search's labels (via, flags)
  c.citations = (cites || []).slice(0, 80);
  const own = out.ok && !out.reused; // a call answered from the same one before: its figures are under that one
  c.charts = own ? chartsOf(out.result) : [];
  c.tables = own ? tablesOf(out.result) : [];
  c.document = own ? documentOf(out.result) : null;
  if (out.tool && out.tool !== c.name) c.resolved = out.tool;
  toolTextCache.delete(conv); // what the tools returned has grown: citations are checked against it
  registerEvidence(conv, cites);
  if (out.ok && (c.name === "taochronos_research" || out.tool === "taochronos_research") && out.result?.session_id) {
    const run = addResearch(conv, out.result, c.ms);
    c.research = run.id;
    if (!later && !mobile() && S.conv === conv) { S.drawer.open = true; S.drawer.tab = "research"; renderLayout(); renderDrawerSoon(); }
  }
  for (const seg of msg.segments) if (seg.calls?.includes(c) && !seg.calls.some((x) => WAITING.has(x.status))) seg.offer = false;
  if (S.conv === conv) renderMessageSoon(msg);
  persistSoon(conv);
  if (S.drawer.open && S.conv === conv) renderDrawerSoon();
}

/** How a research run that went on without its turn ended, told. */
function laterToast(out) {
  if (out.ok) toast(T("后台的研究已完成：结果在研究面板中"));
  else toast(T`后台的研究没有完成：${truncate(out.error || T("失败"), 60)}`, "err", 5000);
}

function addResearch(conv, result, ms) {
  conv.research ||= [];
  const run = { id: uid("r_"), session_id: result.session_id, question: result.question, created: Date.now(), ms, result };
  conv.research.push(run);
  toolTextCache.delete(conv);
  for (const hy of result.hypotheses || []) registerEvidence(conv, [...(hy.supporting || []), ...(hy.contradicting || [])].map((e) => ({ ...e, text: e.quote })));
  return run;
}

function stop() {
  S.running?.controller.abort();
}

/** What an earlier page left without an end — it was closed, or reloaded, as it ran — and no page runs now (`busy`, the
 * locks held: heldNow): a turn ends with what it had (继续作答 can take it up from its results) — one left as the
 * self-check's rewrite ran (自查), with the answer it was about, as a rewrite that does not come whole leaves it —, and
 * its calls with it; a research run, one such a turn waited for or one it left to go on by itself, is followed again
 * where the page has its id (followAgain), and ends without its result where it has not.  Returns whether any changed,
 * for the caller to store the conversation again. */
function settleCalls(conv, busy = new Set()) {
  let changed = false;
  for (const m of conv?.messages || []) {
    if (m.role !== "assistant" || S.running?.msgId === m.id || busy.has(m.id)) continue;
    const left = m.status === "streaming";
    // left as the self-check's rewrite ran (自查): the rewrite, which had not come, is taken out, its messages too, and
    // the answer it was about stands (a check kept by a page that did not say where that answer ends: as any turn left)
    const check = left && m.segments?.find((s) => s.type === "check" && Number.isInteger(s.wireAt));
    if (check) {
      if (m.wire?.length > check.wireAt) m.wire.length = check.wireAt;
      unrewrite(m);
      m.status = "done";
      changed = true;
    } else if (left) {
      m.status = "error";
      m.error = T("这一轮没有答完：页面在作答时关闭或刷新了");
      changed = true;
    }
    for (const seg of m.segments || []) {
      if (left) seg.offer = false;
      for (const c of seg.calls || []) {
        if (LATER.has(c) || !(c.status === "background" || (left && WAITING.has(c.status)))) continue;
        if (c.job) { // followed again; one the turn waited for gives the turn its result (继续作答 answers from it)
          if (c.status !== "background") Object.assign(c, { status: "background", late: true });
          changed ||= Boolean(c.late);
          continue;
        }
        c.summary = c.status === "background" ? T("页面关闭时这次研究还没有完成，结果没有收到") : T("已停止");
        c.status = c.status === "background" ? "error" : "stopped";
        changed = true;
      }
    }
  }
  return changed;
}

/** Follow again the research runs of `conv` an earlier page left going on (settleCalls) and no page follows now (`busy`),
 * each to its end, on the server that runs them: its step says meanwhile how it goes — queued, running, awaiting
 * recovery —, and its results come to the research panel.  So do the runs begun from the research panel (conv.jobs). */
function followAgain(conv, busy = new Set()) {
  for (const m of conv?.messages || []) {
    if (busy.has(m.id)) continue;
    for (const seg of m.segments || []) {
      for (const c of seg.calls || []) {
        if (c.status !== "background" || !c.job || LATER.has(c)) continue;
        LATER.add(c);
        followJob(c.job, m.id, (text) => { c.progress = text; if (S.conv === conv) renderMessageSoon(m); }).then((out) => {
          LATER.delete(c);
          if (c.late && S.running?.msgId !== m.id && m.status !== "streaming") {
            m.wire = lateResult(m.wire, m.wireFormat, c.id, out.text || (out.ok ? "{}" : `ERROR: ${out.error}`));
          }
          delete c.late;
          callEnded(conv, m, c, out, true);
          persistNow(conv);
          laterToast(out);
        });
      }
    }
  }
  for (const job of conv?.jobs || []) {
    if (LATER.has(job) || busy.has(job.id)) continue;
    LATER.add(job);
    S.researchRunning ||= T("研究进行中…");
    renderDrawerSoon();
    followJob(job, job.id, (text) => { S.researchRunning = text; renderDrawerSoon(); }).then(async (out) => {
      LATER.delete(job);
      conv.jobs = (conv.jobs || []).filter((j) => j !== job);
      if (out.ok && out.result?.session_id) addResearch(conv, out.result, Date.now() - job.started);
      S.researchRunning = null;
      renderAll();
      await persistNow(conv);
      if (out.ok) toast(T("研究完成"));
      else toast(out.error || T("研究失败"), "err", 5000);
    });
  }
}

/** A research run a server began for an earlier page, followed to its end on that server — when this page works with it
 * — holding the lock `lock` meanwhile, and saying how it goes (`progress(text)`): its outcome, or why it has none. */
async function followJob(job, lock, progress) {
  const rt = S.runtime;
  if (rt?.kind !== "server" || rt.backup || rt.url !== job.url) {
    return { ok: false, error: T("这次研究在另一个运行环境中进行，这个页面现在连接不到它，结果没有收到") };
  }
  const release = hold(lock);
  try {
    return (await rt.followResearch(job.id, { onProgress: (p) => progress(researchText(p)) })) || { ok: false, error: T("研究失败") };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  } finally {
    release();
  }
}

/** The user asks for the answer without the tools still running: they are not waited for, and no more run. */
function answerNow(msgId) {
  if (S.running?.msgId !== msgId || S.running.hurry.signal.aborted) return;
  S.running.hurry.abort();
  toast(T("不再等待：正在根据已有结果作答…"));
}

async function regenerate(msgId) {
  const conv = S.conv;
  if (!conv || S.running || heldBack()) return;
  const idx = conv.messages.findIndex((m) => m.id === msgId);
  if (idx < 1) return;
  conv.messages.splice(idx);
  const msg = { id: uid("m_"), role: "assistant", created: Date.now(), status: "streaming", segments: [] };
  conv.messages.push(msg);
  touch(conv);
  renderAll();
  scrollToBottom(true);
  await runAssistant(conv, msg);
}

async function submitEdit(msgId, text) {
  const conv = S.conv;
  if (!conv || S.running || heldBack()) return;
  text = text.trim();
  if (!text) return;
  const idx = conv.messages.findIndex((m) => m.id === msgId);
  if (idx < 0) return;
  conv.messages[idx].text = text;
  if (healthText(text)) conv.health = true;
  conv.messages.splice(idx + 1);
  await memory.beforeTurn(conv, conv.messages[idx], { unnamed: unnamed(conv) }).catch(() => null);
  S.ui.editing = null;
  const msg = { id: uid("m_"), role: "assistant", created: Date.now(), status: "streaming", segments: [] };
  conv.messages.push(msg);
  touch(conv);
  renderAll();
  scrollToBottom(true);
  await runAssistant(conv, msg);
}

// ------------------------------------------------------------------ research and tools without a model
async function runResearchDirect(args) {
  if (S.researchRunning) return;
  let conv = S.conv;
  if (!conv) {
    conv = newConversation(T`研究：${truncate(args.question, 24)}`);
    S.conv = conv;
    touch(conv);
    location.hash = `#/c/${conv.id}`;
  }
  const started = Date.now();
  S.researchRunning = T("研究进行中…");
  renderDrawerSoon();
  let job = null; // a run a server began: kept with the conversation while it runs, for a page opened again to follow it
  let release = null;
  try {
    await ensureRuntime();
    const out = await S.runtime.research(args, {
      maxChars: S.settings.resultChars,
      onJob: (j) => {
        job = { ...j, question: args.question, started };
        LATER.add(job);
        release = hold(job.id);
        conv.jobs = [...(conv.jobs || []), job];
        persistNow(conv);
      },
      onProgress: (p) => { S.researchRunning = researchText(p); renderDrawerSoon(); },
    });
    if (!out?.ok) throw new Error(out?.error || T("研究失败"));
    addResearch(conv, out.result, Date.now() - started);
    touch(conv);
    toast(T("研究完成"));
  } catch (err) {
    toast(err.message, "err", 5000);
  } finally {
    if (job) conv.jobs = (conv.jobs || []).filter((j) => j !== job);
    release?.();
    await persistNow(conv);
    S.researchRunning = null;
    renderAll();
  }
}

async function runTool(name, args) {
  try {
    await ensureRuntime();
    const out = await routed(S.runtime).call(name, args, { maxChars: S.settings.resultChars });
    if (out.ok && S.conv) registerEvidence(S.conv, withFound(out.citations, out.result));
    for (const c of out.citations || []) if (!S.passages.has(c.passage_id)) { /* fetched on demand */ }
    return out;
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// ------------------------------------------------------------------ 我的资料
/** The runtime that reads the user's data: one on this machine — the browser's, or a TaoChronos server here.  When the
 * page works with the site's server or one elsewhere, a runtime of its own in this browser, started for the data. */
function dataRuntime() {
  const rt = S.runtime;
  if (rt?.backup?.local) return rt.backup; // the site's server fell back on the browser
  if (rt?.local) return rt;
  if (!S.local) {
    S.local = new BrowserRuntime();
    S.local.onStatus((st) => {
      S.data.loading = st.status === "loading" ? st : null;
      if (st.status === "error") S.data.error = st.message;
      renderDataSoon();
    });
  }
  return S.local;
}

/** A turn's runtime, with the 我的资料 tools (and the passages they cite) answered by the runtime that holds the data, and
 * the memory's own tools (小道) by this page — for the turn `turn` names ({conv, msg, unnamed}); a task's turn
 * (`turn.task`) is refused any tool its families do not allow, whatever the model calls. */
function routed(runtime, turn = null) {
  return {
    call(name, args, options) {
      if (turn?.task && !allowTool(turn.task, name, turn.families?.get(name) || "")) {
        const error = `this task may not use ${name}: its tools are those of ${turn.task.data.families.join(", ")}`;
        return Promise.resolve({ ok: false, tool: name, error, text: `ERROR: ${error}`, summary: T("任务不允许使用这个工具"), citations: [], duration_ms: 0 });
      }
      if (memory.isTaot(name)) {
        if (turn && !turn.task) return memory.call(name, args, turn);
        const error = "the memory's tools are not offered here";
        return Promise.resolve({ ok: false, tool: name, error, text: `ERROR: ${error}`, summary: error, citations: [], duration_ms: 0 });
      }
      // the diet tools run in this page: what the visitor says of their health goes to no runtime or server
      if (isDiet(name)) return Promise.resolve(callDiet(name, args, options));
      if (name === "taochronos_call" && isDiet(args?.tool)) {
        return Promise.resolve({ ...callDiet(args.tool, args?.arguments || {}, options), via: "taochronos_call" });
      }
      const mine = isMine(name) || (name === "taochronos_call" && isMine(args?.tool));
      return (mine ? dataRuntime() : runtime).call(name, args, options);
    },
    // a research run is a tool of the engine family too (agent.js asks for it here, not through call): a task's turn
    // runs one only if its families allow it
    research(args, options) {
      if (turn?.task && !allowTool(turn.task, "taochronos_research", "engine")) {
        const error = `this task may not run a research run: its tools are those of ${turn.task.data.families.join(", ")}`;
        return Promise.resolve({ ok: false, tool: "taochronos_research", error, text: `ERROR: ${error}`, summary: T("任务不允许使用这个工具"), citations: [], duration_ms: 0 });
      }
      return runtime.research(args, options);
    },
  };
}

/** The 我的资料 tools as the model is offered them (from the runtime that reads the data). */
async function mydataDefs() {
  if (!S.mydataDefs?.length) { // none yet: asked again (a runtime still describing itself from an older boot file has none)
    const cat = await dataRuntime().catalog("core").catch(() => null);
    S.mydataDefs = cat?.mydata || [];
    for (const t of S.mydataDefs) S.catalogIndex.set(t.name, t);
  }
  return S.mydataDefs;
}

/** The datasets of the runtime that reads them (the cached list until it answers). */
async function refreshData() {
  try {
    const out = await dataRuntime().listData();
    S.data.list = (out?.datasets || []).map(brief);
    S.data.ready = true;
    S.data.error = null;
    cacheList(S.data.list);
    S.ui.data = S.ui.data.filter((id) => S.data.list.some((d) => d.id === id));
  } catch (err) {
    S.data.error = err.message;
  }
  renderAttachments();
  renderDataSoon();
}

const renderDataSoon = throttleFrame(() => { if (S.drawer.open && S.drawer.tab === "data") renderDrawer(el.drawer, S, drawerCtx); });

/** Before the first upload: what happens to the user's data (once per browser, per version of the notice). */
function dataNotice() {
  if (noticeSeen()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const dlg = document.body.appendChild(h("dialog.data-notice", { "aria-label": T("上传个人资料之前") }));
    const done = (ok) => { if (ok) setNoticeSeen(); dlg.close(); dlg.remove(); resolve(ok); };
    dlg.oncancel = (e) => { e.preventDefault(); done(false); };
    dlg.append(h("div.modal.consent", { role: "document" },
      h("div.modal-head", icon("shield"), h("h2", T("上传个人资料之前"))),
      h("div.consent-body", h("p", T("你可以上传自己的资料（病案、处方、调查表、笔记……），让道乃久读取、统计和分析：")),
        h("dl.notice-list", DATA_NOTICE.flatMap(([k, v]) => [h("dt", k), h("dd", v)])),
        h("p.muted", T`支持 CSV、TSV、Excel（.xlsx）、Word（.docx）、TXT、Markdown 与 JSON，单个文件至多 ${MAX_BYTES / 1048576} MB。`)),
      h("div.modal-foot",
        h("button.btn.secondary", { type: "button", on: { click: () => done(false) } }, T("取消")),
        h("button.btn", { type: "button", on: { click: () => done(true) } }, T("我已了解，继续")))));
    dlg.showModal();
  });
}

/** Choose files to add to 我的资料 (the notice first, the first time). */
async function pickData() {
  if (await dataNotice()) el.dataFile.click();
}

/** Files added to 我的资料: read and made anonymous by the runtime that holds the data, attached to the next message. */
async function addData(files) {
  files = [...files];
  if (!files.length || S.data.busy) return;
  if (!(await dataNotice())) return;
  const rt = dataRuntime();
  S.data.busy = files.length > 1 ? T`正在读取 ${files.length} 个文件…` : T`正在读取「${truncate(files[0].name, 24)}」…`;
  renderAttachments();
  renderDataSoon();
  try {
    await rt.start();
    for (const f of files) {
      if (f.size > MAX_BYTES) { toast(T`「${f.name}」过大：单个文件至多 ${MAX_BYTES / 1048576} MB`, "err", 5000); continue; }
      const out = await rt.addData(f.name, await f.arrayBuffer());
      if (!out?.ok) { toast(T`未能读取「${f.name}」：${out?.error || T("未知原因")}`, "err", 7000); continue; }
      S.ui.data.push(out.dataset.id);
      toast(T`已读取「${truncate(f.name, 24)}」：${sizeLabel(out.dataset)}，已脱敏`);
      if (out.kept === false) toast(T("无法保存资料（隐私模式？）：关闭页面后需重新上传"), "", 6000);
    }
  } catch (err) {
    toast(T`读取资料失败：${err.message}`, "err", 6000);
  } finally {
    S.data.busy = null;
    await refreshData();
    renderComposer();
  }
}

function attachData(id) {
  if (!S.ui.data.includes(id)) S.ui.data.push(id);
  renderAttachments();
  renderComposer();
  if (mobile()) { S.drawer.open = false; renderLayout(); }
  el.input.focus();
}

async function removeData(id) {
  const d = S.data.list.find((x) => x.id === id);
  if (!confirm(T`删除资料「${truncate(d?.name || id, 30)}」？对话中引用它的行与段落将无法再打开。`)) return;
  try {
    const out = await dataRuntime().removeData(id);
    if (!out?.ok) throw new Error(out?.error || T("删除失败"));
    toast(T("已删除"));
  } catch (err) {
    toast(err.message, "err");
  }
  for (const pid of [...S.passages.keys()]) if (pid.startsWith(`mine:${id}.`)) S.passages.delete(pid);
  await refreshData();
}

async function clearData() {
  if (!confirm(T("删除已保存的全部资料？此操作不可撤销。"))) return;
  try {
    await dataRuntime().clearData();
    toast(T("已删除全部资料"));
  } catch (err) {
    toast(err.message, "err");
  }
  for (const pid of [...S.passages.keys()]) if (pid.startsWith("mine:")) S.passages.delete(pid);
  await refreshData();
}

// ------------------------------------------------------------------ drawer
function openPassage(pid, quote) {
  S.drawer.open = true;
  S.drawer.tab = "evidence";
  S.drawer.pid = pid;
  S.drawer.quote = quote;
  renderLayout();
  renderDrawer(el.drawer, S, drawerCtx);
  el.drawer.querySelector(".drawer-body")?.scrollTo({ top: 0 });
  getPassage(pid).then(() => { if (S.drawer.pid === pid) renderDrawerSoon(); });
}

const renderDrawerSoon = throttleFrame(() => { if (S.drawer.open) renderDrawer(el.drawer, S, drawerCtx); });

function openReport(run) {
  const body = h("div.modal-body", reportNode(run, threadCtx));
  el.report.replaceChildren(h("div.modal.wide",
    h("div.modal-head", icon("scroll"), h("h2", truncate(run.result?.question || T("研究报告"), 60)),
      h("button.icon-btn", { type: "button", "aria-label": T("关闭"), on: { click: () => el.report.close() } }, icon("x"))),
    body,
    h("div.modal-foot",
      h("span.muted", { style: { flex: 1, fontSize: "12.5px", alignSelf: "center" } }, T("假说是计算推断，须经专家核验（G7）；不构成医学结论。")),
      h("button.btn.secondary", { type: "button", on: { click: () => downloadReport(run) } }, icon("download", "sm"), T("下载 Markdown")),
      h("button.btn", { type: "button", on: { click: () => el.report.close() } }, T("关闭")))));
  el.report.onclick = (e) => { if (e.target === el.report) el.report.close(); };
  el.report.showModal();
}

function downloadReport(run) {
  download(T`TaoChronos-研究-${run.result?.session_id || run.id}.md`, run.result?.report_markdown || "", "text/markdown");
}

const drawerCtx = {
  setTab(tab) { S.drawer.tab = tab; renderDrawer(el.drawer, S, drawerCtx); },
  close() { S.drawer.open = false; renderLayout(); },
  openPassage,
  passageNow,
  folded: (pid, quote) => ({ text: foldsNow.get(`p:${pid}`) ?? null,
    quote: quote ? foldsNow.get(`${pid.startsWith("mine:") ? "m" : "q"}:${quote}`) ?? null : null }),
  loadPassage(pid) { getPassage(pid).then(() => renderDrawerSoon()); },
  citeStatus: statusFor,
  bestStatus,
  toggleVertical() { S.drawer.vertical = !S.drawer.vertical; renderDrawer(el.drawer, S, drawerCtx); },
  copy: (text) => copyText(text).then((ok) => toast(ok ? T("已复制") : T("复制失败"))),
  runResearch: runResearchDirect,
  openReport,
  downloadReport,
  askAbout(run) {
    el.input.value = T`关于研究会话 ${run.result?.session_id}（${run.result?.question}）：`;
    autosize();
    el.input.focus();
    if (mobile()) { S.drawer.open = false; renderLayout(); }
  },
  async loadCatalogAll() {
    try {
      await ensureRuntime();
      S.catalogAll = await S.runtime.catalog("all");
      for (const t of S.catalogAll.tools) S.catalogIndex.set(t.name, t);
    } catch (err) {
      S.catalogAll = { tools: [], families: {} };
      toast(err.message, "err");
    }
    renderDrawerSoon();
  },
  rerenderTools() {
    const body = el.drawer.querySelector(".drawer-body");
    const top = body?.scrollTop || 0;
    const focused = document.activeElement?.type === "search";
    renderDrawer(el.drawer, S, drawerCtx);
    const nb = el.drawer.querySelector(".drawer-body");
    if (nb) nb.scrollTop = top;
    if (focused) { const s = el.drawer.querySelector("input[type=search]"); s?.focus(); s?.setSelectionRange(s.value.length, s.value.length); }
  },
  pickTool(name) { S.drawer.tool = name; renderDrawer(el.drawer, S, drawerCtx); el.drawer.querySelector(".drawer-body")?.scrollTo({ top: 0 }); },
  runTool,
  pickData,
  attachData,
  removeData,
  clearData,
  refreshData,
  get dataLocal() { return Boolean(S.runtime?.local); },
  cite: (pid, quote) => citeChip(pid, quote),
  citeCard: (card) => citeChip(card.passage_id, undefined, card),
};

// ------------------------------------------------------------------ rendering
const threadCtx = {
  get runtimeInfo() { return S.runtimeInfo; },
  get runtimeState() { return S.runtimeState; },
  get needsKey() { return needsKey(); },
  get relayActive() { return Boolean(S.relay?.ok && activeProvider(S.settings).relay); },
  get canSponsor() { return canSponsor(); },
  onSponsor: () => openSponsor(),
  get editing() { return S.ui.editing; },
  get running() { return Boolean(S.running); },
  get mode() { return S.ui.mode; },
  onDietMode: () => newChat(DIET_MODE),
  onLeaveDiet: () => newChat(),
  onAskWith: (text) => send(text), // the quick check's answers, sent only when the visitor presses the button
  async onKeep(conv, keep) { // a diet conversation kept in this browser, or back to this page only
    conv.ephemeral = !keep;
    if (keep) await persistNow(conv);
    else await store.deleteConversation(conv.id).catch(() => {});
    renderMain();
    toast(keep ? T("已保存（未加密），可随时删除") : T("已取消保存：关闭页面后这段对话将消失"));
  },
  openThink: S.ui.openThink,
  openSteps: S.ui.openSteps,
  closedSteps: S.ui.closedSteps,
  openTools: S.ui.openTools,
  onStarter(prompt) {
    if (needsKey()) { el.input.value = prompt; autosize(); el.input.focus(); openSettings(S, settingsCtx, "model"); return; }
    send(prompt);
  },
  onOpenSettings: () => openSettings(S, settingsCtx, "model"),
  onOpenRuntime: () => openSettings(S, settingsCtx, "runtime"),
  onCopy: (text) => copyText(text).then((ok) => toast(ok ? T("已复制") : T("复制失败"))),
  onExport: (id) => exportAnswer(id),
  onEdit(id) { S.ui.editing = id; renderMain(); },
  onEditCancel() { S.ui.editing = null; renderMain(); },
  onEditSubmit: submitEdit,
  onRegenerate: regenerate,
  onResume: resumeAnswer,
  canResume,
  // a question the default service refused over the person's limit: the way to invite a friend, by its notice
  canInvite: (m) => Boolean(m.limit && canInvite()),
  onInvite: () => openInvite(),
  onAnswerNow: answerNow,
  // the wait for the model's reply in the turn this page runs for `m`, if it waits now (makeHooks)
  waiting: (m) => (S.running?.msgId === m.id ? S.running.wait || null : null),
  canRate,
  onRate: rate,
  onOpenResearch(runId) {
    const run = S.conv?.research?.find((r) => r.id === runId);
    S.drawer.open = true;
    S.drawer.tab = "research";
    renderLayout();
    renderDrawer(el.drawer, S, drawerCtx);
    if (run && mobile()) { /* the panel is the full screen on phones */ }
  },
  cite: (pid, quote) => citeChip(pid, quote),
  citeCard: (card) => citeChip(card.passage_id, undefined, card),
  citesOf,
  citeStatus: statusFor,
  // what a message did to the memory (小道), under it
  memoryNotes: (m) => (S.conv ? memoryNotes(m, S.conv, { persist: (c) => persistSoon(c), toast }) : null),
};

function renderAll() {
  renderLayout();
  renderSidebar();
  renderTopbar();
  renderMain();
  renderComposer();
  renderPill();
  if (S.drawer.open) renderDrawer(el.drawer, S, drawerCtx);
}

function renderLayout() {
  el.app.classList.toggle("drawer-open", S.drawer.open);
  // the review's workspace, or the clinic's, in the main area: no composer under it (app.css)
  el.app.classList.toggle("reviewing", S.review.active || S.clinic.active);
  el.app.classList.toggle("in-clinic", S.clinic.active);
  el.newReview?.classList.toggle("on", S.review.active);
  el.newClinic?.classList.toggle("on", S.clinic.active);
  el.toggleDrawer.classList.toggle("on", S.drawer.open);
}

function renderMain() {
  if (S.clinic.active) {
    const keep = el.thread.scrollTop;
    renderClinic(el.inner, S, clinicCtx);
    el.thread.scrollTop = keep;
    renderTopbar();
    return;
  }
  if (S.review.active) {
    renderReview(el.inner, S, reviewCtx);
    renderTopbar();
    return;
  }
  const keep = el.thread.scrollTop;
  renderThread(el.inner, S.conv, threadCtx);
  el.thread.scrollTop = keep;
  renderTopbar();
}

const pendingRenders = new Set();
const flushRenders = throttleFrame(() => {
  for (const msg of pendingRenders) {
    const node = el.inner.querySelector(`.msg[data-id="${CSS.escape(msg.id)}"] .body`);
    if (!node) continue;
    const last = S.conv?.messages.at(-1) === msg;
    fillAssistant(node, msg, threadCtx, last);
    const live = node.querySelector(".think.live .tx");
    if (live) live.scrollTop = live.scrollHeight;
  }
  pendingRenders.clear();
  if (S.stick) scrollToBottom(false);
});
function renderMessageSoon(msg) {
  pendingRenders.add(msg);
  flushRenders();
}

function renderTopbar() {
  const p = activeProvider(S.settings);
  const warn = needsKey();
  el.modelChip.classList.toggle("warn", warn);
  // the default service's other model by its own name: the visitor sees which one answers
  const shown = p.relay && p.model ? p.model : ASSISTANT;
  replace(el.modelChip, h("img.seal", { src: "assets/logo.svg", alt: "" }), h("span.nm", shown), warn ? h("span.tag", T("未配置")) : null, icon("chevdown", "sm"));
  el.modelChip.title = `${ASSISTANT} · ${modelLabel(p)}${warn ? T(" · 尚未配置 API Key") : ""}`;
  el.modelChip.setAttribute("aria-label", T`${ASSISTANT} 的模型设置`);
  if (S.review.active) {
    el.title.textContent = T("小道 · 科研综述");
    document.title = `${T("小道 · 科研综述")} · ${AGENT}`;
    return;
  }
  if (S.clinic.active) {
    el.title.textContent = T("TaoClin · 临床决策支持");
    document.title = `${T("TaoClin · 临床决策支持")} · ${AGENT}`;
    return;
  }
  el.title.textContent = S.conv?.title || "";
  document.title = S.conv?.title ? `${S.conv.title} · ${AGENT}` : T`${AGENT} · 中医古籍研究智能体`;
}

function renderSidebar() {
  S.list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated - a.updated);
  const q = S.ui.search.trim().toLowerCase();
  const list = S.list.filter((c) => !q || c.title.toLowerCase().includes(q) ||
    c.messages.some((m) => (m.text || answerText(m)).toLowerCase().includes(q)));
  el.convs.replaceChildren();
  if (!list.length) {
    el.convs.append(h("div.empty-convs", q ? T("没有匹配的对话") : T("还没有对话。问一个问题开始吧。")));
    return;
  }
  let group = null;
  for (const c of list) {
    const g = c.pinned ? T("置顶") : dateGroup(c.updated);
    if (g !== group) { group = g; el.convs.append(h("div.group-label", g)); }
    el.convs.append(convItem(c));
  }
}

function convItem(c) {
  const active = S.conv?.id === c.id;
  const running = S.running?.convId === c.id;
  const item = h("div.conv", { class: active ? "active" : "", role: "button", tabindex: 0, "aria-current": active ? "page" : null },
    c.pinned ? icon("pin", "sm pin") : null,
    h("span.t", c.title),
    isDietMode(c) ? h("span.conv-tag", { title: c.ephemeral ? T("饮食与体重管理 · 未保存") : T("饮食与体重管理") }, icon("leaf", "sm")) : null,
    running ? h("span.spinner") : null);
  const more = h("button.more", { type: "button", "aria-label": T("更多操作"), "aria-haspopup": "menu" }, icon("dots", "sm"));
  more.addEventListener("click", (e) => { e.stopPropagation(); convMenu(c, more, item); });
  item.append(more);
  item.addEventListener("click", () => openConversation(c.id));
  item.addEventListener("keydown", (e) => { if (e.key === "Enter") openConversation(c.id); });
  return item;
}

let openMenu = null;
function closeMenu() { openMenu?.remove(); openMenu = null; }
function convMenu(c, anchor, item) {
  closeMenu();
  const r = anchor.getBoundingClientRect();
  const menu = h("div.menu", { role: "menu", style: { top: `${Math.min(r.bottom + 4, innerHeight - 200)}px`, left: `${Math.min(r.left, innerWidth - 190)}px` } },
    h("button", { type: "button", role: "menuitem", on: { click: () => { closeMenu(); rename(c, item); } } }, icon("edit", "sm"), T("重命名")),
    h("button", { type: "button", role: "menuitem", on: { click: async () => { closeMenu(); c.pinned = !c.pinned; await persistNow(c); S.list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated - a.updated); renderSidebar(); } } }, icon("pin", "sm"), c.pinned ? T("取消置顶") : T("置顶")),
    h("button", { type: "button", role: "menuitem", on: { click: () => { closeMenu(); exportMarkdown(c); } } }, icon("download", "sm"), T("导出 Markdown")),
    h("hr"),
    h("button.danger", { type: "button", role: "menuitem", on: { click: () => { closeMenu(); deleteConversation(c); } } }, icon("trash", "sm"), T("删除")));
  document.body.append(menu);
  openMenu = menu;
  menu.querySelector("button")?.focus();
}

function rename(c, item) {
  const input = h("input", { value: c.title, "aria-label": T("对话标题") });
  const t = item.querySelector(".t");
  t.replaceWith(input);
  input.focus();
  input.select();
  const done = async (save) => {
    if (save && input.value.trim()) { c.title = input.value.trim(); await persistNow(c); }
    renderSidebar();
    renderTopbar();
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); e.stopPropagation(); });
  input.addEventListener("blur", () => done(true));
  input.addEventListener("click", (e) => e.stopPropagation());
}

/** The side panel's pill (it leads to the settings' 运行环境): 加载中 and one bar while the runtime loads, 已就绪 once it
 * answers — no steps, no runtime, corpus or counts; what went wrong, when something did. */
function renderPill() {
  const st = S.runtimeState || {};
  const shown = st.status === "ready" && S.runtimeInfo ? "ready" : st.status === "error" ? "error" : "loading";
  const ix = st.index; // the rest of the 要籍 indexed in the background: not shown, but there for scripts and tests
  if (shown === "ready" && ix && !ix.done && !ix.error && ix.total) el.pill.dataset.indexing = `${ix.indexed || 0}/${ix.total}`;
  else delete el.pill.dataset.indexing;
  if (shown === "loading" && el.pill.dataset.status === "loading" && moveBar(el.pill, st.bar)) return;
  el.pill.dataset.status = shown;
  el.pill.replaceChildren(h("span.dot", { class: { ready: "ok", error: "bad", loading: "busy" }[shown] }),
    h("span.rt", shown === "ready" ? [h("b", T("运行环境")), h("span", T("已就绪"))]
      : shown === "error" ? [h("b", T`${S.runtime?.label || T("运行环境")} · 未就绪`), h("span", truncate(st.message || T("出错"), 40))]
      : [h("b", T("加载中")), progressBar(st.bar)]));
  el.pill.title = shown === "error" ? st.message || "" : T("运行环境设置");
}

function renderComposer() {
  const running = Boolean(S.running);
  el.send.classList.toggle("stop", running);
  el.send.replaceChildren(running ? h("span.sq") : icon("up"));
  el.send.title = running ? T("停止 (Esc)") : T("发送 (Enter)");
  el.send.setAttribute("aria-label", running ? T("停止生成") : T("发送"));
  el.send.disabled = !running && !el.input.value.trim() && !S.ui.attachments.length && !S.ui.data.length;
  const p = activeProvider(S.settings);
  el.attach.hidden = !p.vision;
  renderPause(p);
  renderQuestions(p);
  renderComposerHint();
}

/** The model service chosen, while it is paused (pause.js): what it said, and until when; the line goes when it ends. */
let pauseEnd = null;
function renderPause(provider) {
  const p = pausedNow(provider.id);
  el.pause.hidden = !p;
  clearTimeout(pauseEnd);
  if (!p) return el.pause.replaceChildren();
  el.pause.replaceChildren(icon("info"), h("div.grow", pauseText(p)));
  pauseEnd = setTimeout(renderComposer, Math.min(p.until - Date.now() + 250, 2 ** 31 - 1));
}

/** While the model service chosen is paused, nothing is sent to it: the user is told until when.  Returns whether it is. */
function heldBack() {
  const p = pausedNow(activeProvider(S.settings).id);
  if (p) toast(pauseText(p), "", 6000);
  return Boolean(p);
}

/** Does the site count this person's questions of the day (questions.js: signed in, and its server not saying it counts
 * none)?  Then a turn of the default service is named to it, and what is left is read again after each. */
const countsQuestions = () => account.state === "in" && questions.questions.status !== "off";
/** Is there an invitation link to offer (the site counts questions, and has said this person's link)? */
const canInvite = () => account.state === "in" && questions.questions.status === "on" && Boolean(questions.questions.state?.link);

/** The default service's questions of the day, by the composer, while it is the service chosen (questions.js): a line
 * with what is left today and the way to invite a friend — set apart when one is left —, or, once none is, a notice
 * above the input of when they come back and what an invitation adds.  Nothing for a key of one's own, an unlimited
 * person, or a site that counts nothing.  The way to invite in the side panel, wherever the site counts. */
let questionsEnd = null;
function renderQuestions(p = activeProvider(S.settings)) {
  if (!el.quota) return;
  const r = questions.reminder(account.state === "in" && Boolean(p.relay) && !p.unavailable);
  const invite = () => (canInvite()
    ? h("button.linkish", { type: "button", title: questions.ruleText(), on: { click: () => openInvite() } }, T("邀请好友"))
    : null);
  el.quota.hidden = r.kind !== "line";
  el.quota.classList.toggle("low", r.kind === "line" && r.low);
  if (r.kind === "line") replace(el.quota, h("span", r.text), canInvite() ? [h("span.sep", "·"), invite()] : null);
  else el.quota.replaceChildren();
  el.spent.hidden = r.kind !== "spent";
  if (r.kind === "spent") {
    replace(el.spent, icon("info"), h("div.grow", r.text),
      canInvite() ? h("button.btn", { type: "button", on: { click: () => openInvite() } }, icon("gift", "sm"), T("邀请好友")) : null);
  } else el.spent.replaceChildren();
  // a day that ends while the page is open: the line goes until the state is read again (questions.watch)
  clearTimeout(questionsEnd);
  const resets = questions.questions.state?.resets;
  if (r.kind !== "none" && resets) questionsEnd = setTimeout(() => renderQuestions(), Math.min(Math.max(resets - Date.now() + 250, 250), 2 ** 31 - 1));
  if (el.newInvite) {
    el.newInvite.hidden = !canInvite();
    el.newInvite.title = questions.ruleText();
  }
}

function renderComposerHint() {
  const p = activeProvider(S.settings);
  el.hint.textContent = ASSISTANT;
  el.hint.title = modelLabel(p);
  // the default service's models, to switch between here: shown while it offers more than one
  const models = p.relay && !p.unavailable ? p.examples || [] : [];
  if (el.modelPick) {
    el.modelPick.hidden = models.length < 2;
    el.hint.hidden = !el.modelPick.hidden;
    const daily = relayQuestions();
    const sig = models.map((m) => `${m}:${daily[m] || 0}`).join("|");
    if (models.length > 1 && el.modelPick.dataset.sig !== sig) { // options anew only when they change (not on each keystroke)
      el.modelPick.dataset.sig = sig;
      el.modelPick.replaceChildren(...models.map((m) => h("option", { value: m }, Number(daily[m]) > 0 ? T`${m}（每天 ${daily[m]} 问）` : m)));
    }
    if (models.length > 1) el.modelPick.value = p.model;
  }
  const diet = S.conv ? isDietMode(S.conv) : S.ui.mode === DIET_MODE;
  el.input.placeholder = diet ? T("说说你的目标和情况，例如：我想减重，平时多在外面吃饭……") : PLACEHOLDER;
  if (el.disclaimer) {
    el.disclaimer.firstChild.textContent = diet ? `${T("饮食建议以公开的营养指南与食物成分数据为据，数字注明出处；不构成诊断或治疗。")} ` : DISCLAIMER;
  }
  el.composer.classList.toggle("diet", diet);
  el.newDiet?.classList.toggle("active", diet);
  if (el.newSponsor) el.newSponsor.hidden = !canSponsor();
}

/** The default service's model, chosen on the page — in the chat's picker or the settings — and used from the next
 * question on, at once (kept in this browser).  A visitor who chose none asks the one the service names for now. */
function pickRelayModel(model) {
  if (!S.relay?.ok || !(S.relay.models || []).includes(model)) return;
  const same = S.settings.provider === RELAY_ID && activeProvider(S.settings).model === model;
  S.settings = { ...S.settings, provider: RELAY_ID, models: { ...S.settings.models, [RELAY_ID]: model } };
  saveSettings(S.settings);
  renderTopbar();
  renderComposer();
  if (!same) toast(T`已切换到 ${model}`);
}

/** One answer, in one click: a Word document with its question, its text, its figures and tables and those its tools
 * made, and the passages it cites with how each quotation checked; zipped with the figures, tables and documents as
 * files of their own (export.js).  Made in this browser: nothing is sent. */
let exporting = false;
async function exportAnswer(msgId) {
  const conv = S.conv;
  const at = conv?.messages.findIndex((m) => m.id === msgId) ?? -1;
  const msg = conv?.messages[at];
  if (!msg || msg.role !== "assistant" || exporting) return;
  exporting = true;
  toast(T("正在生成 Word 文档…"));
  try {
    const user = conv.messages[at - 1];
    const calls = (msg.segments || []).filter((s) => s.type === "tools").flatMap((s) => s.calls || []);
    const when = new Date(msg.created || Date.now());
    const { name, bytes, counts } = await answerArchive({
      question: user?.role === "user" ? user.text || "" : "",
      answer: answerText(msg),
      charts: calls.flatMap((c) => c.charts || []),
      tables: calls.flatMap((c) => c.tables || []),
      documents: calls.map((c) => c.document).filter(Boolean),
      cite: (pid) => passageLabel(conv.evidence?.[pid] || passageNow(pid), pid),
      status: (pid, quote) => statusFor(pid, quote),
      meta: `${AGENT}（${msg.publicModel && msg.model ? msg.model : ASSISTANT}）· ${PUBLISHER}（${PUBLISHER_EN}）· ${when.toLocaleString(LOCALE)}`,
      disclaimer: DISCLAIMER,
      when,
    });
    downloadBlob(name, new Blob([bytes], { type: "application/zip" }));
    toast(T`已导出：Word 文档，${counts.figures} 幅图，${counts.tables} 张表`);
  } catch (err) {
    toast(T`导出失败：${err?.message || err}`, "err");
  } finally {
    exporting = false;
  }
}

/** Does the site's relay take sponsorships (its health says so)?  Then the way to 赞助 is on the opening screen and in
 * the sidebar, not only in the settings. */
const canSponsor = () => Boolean(S.relay?.ok && S.relay.sponsor);

function openSponsor() {
  el.app.classList.remove("sidebar-open"); // a phone's sidebar, over the page
  openSettings(S, settingsCtx, "sponsor");
}

function renderAttachments() {
  const data = S.ui.data.map((id) => S.data.list.find((d) => d.id === id)).filter(Boolean);
  el.attachments.hidden = !S.ui.attachments.length && !data.length && !S.data.busy;
  el.attachments.replaceChildren(
    ...S.ui.attachments.map((src, k) => h("div.attachment", h("img", { src, alt: T("附图") }),
      h("button", { type: "button", "aria-label": T("移除图片"), on: { click: () => { S.ui.attachments.splice(k, 1); renderAttachments(); renderComposer(); } } }, "×"))),
    ...data.map((d) => h("div.data-chip", { title: T`${d.name} · ${sizeLabel(d)} · 已脱敏` }, icon(d.kind === "table" ? "table" : "file", "sm"),
      h("span.nm", truncate(d.name, 28)), h("span.sz", sizeLabel(d)),
      h("button", { type: "button", "aria-label": T`不附上「${d.name}」`, on: { click: () => { S.ui.data = S.ui.data.filter((x) => x !== d.id); renderAttachments(); renderComposer(); } } }, "×"))),
    ...(S.data.busy ? [h("div.data-chip.busy", h("span.spinner"), h("span.nm", S.data.busy),
      S.data.loading ? h("span.sz", truncate(S.data.loading.message || T("准备运行环境"), 30)) : null)] : []));
}

// ------------------------------------------------------------------ scrolling
function nearBottom() {
  return el.thread.scrollHeight - el.thread.scrollTop - el.thread.clientHeight < 140;
}
function scrollToBottom(smooth) {
  el.thread.scrollTo({ top: el.thread.scrollHeight, behavior: smooth ? "smooth" : "auto" });
}
// how long each call under way has run, drawn every second (the turn itself is not drawn again for it)
setInterval(() => {
  if (!S.running) return;
  for (const node of el.thread.querySelectorAll(".tool .ms[data-since]")) node.textContent = fmtMs(Date.now() - Number(node.dataset.since));
}, 1000);

el.thread.addEventListener("scroll", () => {
  S.stick = nearBottom();
  el.toBottom.classList.toggle("show", !S.stick && Boolean(S.conv?.messages.length));
  el.main.classList.toggle("scrolled", el.thread.scrollTop > 4);
}, { passive: true });

// ------------------------------------------------------------------ composer
function autosize() {
  el.input.style.height = "auto";
  el.input.style.height = `${Math.min(el.input.scrollHeight, innerHeight * 0.38)}px`;
  el.send.disabled = !S.running && !el.input.value.trim() && !S.ui.attachments.length && !S.ui.data.length;
}

async function addImages(files) {
  const p = activeProvider(S.settings);
  if (!p.vision) { toast(T("当前模型不支持图片输入")); return; }
  for (const f of [...files].filter((x) => x.type.startsWith("image/")).slice(0, 4)) {
    try { S.ui.attachments.push(await shrink(f)); } catch { toast(T`无法读取图片 ${f.name}`, "err"); }
  }
  renderAttachments();
  renderComposer();
}

function shrink(file, max = 1600) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.88));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad image")); };
    img.src = url;
  });
}

el.composer.addEventListener("submit", (e) => {
  e.preventDefault();
  if (S.running) { stop(); return; }
  send(el.input.value, [...S.ui.attachments]);
});
el.input.addEventListener("input", autosize);
el.input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    if (!S.running) send(el.input.value, [...S.ui.attachments]);
  }
  if (e.key === "Escape" && S.running) stop();
});
/** Files given to the composer (dropped, pasted): images go with the message, other files to 我的资料. */
function addFiles(files) {
  const all = [...files];
  const images = all.filter((f) => f.type.startsWith("image/"));
  const data = all.filter((f) => !f.type.startsWith("image/"));
  if (images.length) addImages(images);
  if (data.length) addData(data);
}

el.input.addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); addFiles(files); }
});
el.attach.addEventListener("click", () => el.file.click());
el.file.addEventListener("change", () => { addImages(el.file.files || []); el.file.value = ""; });
el.attachData?.addEventListener("click", pickData);
el.dataFile?.addEventListener("change", () => { addData(el.dataFile.files || []); el.dataFile.value = ""; });
for (const ev of ["dragenter", "dragover"]) el.composer.addEventListener(ev, (e) => { if (e.dataTransfer?.types?.includes("Files")) { e.preventDefault(); el.composer.classList.add("drag"); } });
for (const ev of ["dragleave", "drop"]) el.composer.addEventListener(ev, () => el.composer.classList.remove("drag"));
el.composer.addEventListener("drop", (e) => { if (e.dataTransfer?.files?.length) { e.preventDefault(); addFiles(e.dataTransfer.files); } });

// ------------------------------------------------------------------ 道乃久默认服务 and conversation records
/** site.json (written by the build) names the site's relay; its health says whether it is up and collects records. */
async function loadRelay() {
  let url = "";
  try {
    const r = await fetch("site.json", { cache: "no-cache" });
    if (r.ok) url = String((await r.json())?.relay || "").trim().replace(/\/+$/, "");
  } catch { /* no site.json: a local server's page, or a site built without a relay */ }
  if (!/^https?:\/\//.test(url)) return;
  S.relay = { url, ok: false, logs: false, pending: true };
  setRelay(S.relay);
  recheckRelay([10000, 15000]);
}

const RELAY_RETRIES = 4; // after the first check fails: tried again 20, 40, 60 and 80 seconds later

/** Check the relay again (its health, with the timeouts given, one after another until one answers).  A page that is
 * loading its runtime shares a slow link with this request, so it is patient, and a relay that did not answer is tried
 * again a few times: until it answers, a visitor without a key of their own is asked for one. */
function recheckRelay(timeouts, retry = 0) {
  S.relay.pending = true;
  S.relayReady = checkRelay(timeouts).finally(() => {
    renderTopbar(); renderMain(); renderComposer();
    if (!S.relay.ok && retry < RELAY_RETRIES) {
      clearTimeout(S.relayRetry);
      S.relayRetry = setTimeout(() => { if (!S.relay.ok && !S.relay.pending) recheckRelay([15000], retry + 1); }, 20000 * (retry + 1));
    }
  });
  return S.relayReady;
}

async function checkRelay(timeouts) {
  const url = S.relay.url;
  let j = null;
  for (let i = 0; i < timeouts.length && !j?.ok; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1500));
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeouts[i]);
    try {
      const r = await fetch(`${url}/v1/health`, { cache: "no-store", signal: ctl.signal });
      j = r.ok ? await r.json() : null;
    } catch { j = null; /* down, not deployed yet, or the link too slow this time */ }
    clearTimeout(timer);
  }
  // a relay that serves signed-in people only, seen from a page where nobody signs in (a copy of the site elsewhere):
  // not this page's to use — its visitors use their own keys
  // (its health says `accounts: true` — or "required", as a relay may word it)
  if (j?.ok && (j.accounts === true || j.accounts === "required") && account.state !== "in") j = null;
  if (j?.ok) {
    Object.assign(S.relay, { ok: true, model: j.model, models: j.models, default: j.default, logs: Boolean(j.logs), feedback: Boolean(j.feedback),
      sponsor: Boolean(j.sponsor), limits: j.limits, maxOutput: Number(j.max_output_tokens) || null,
      activity: j.activity && typeof j.activity === "object" ? j.activity : null }); // what the page may send of its own use (telemetry.js)
  }
  delete S.relay.pending;
  setRelay(S.relay);
  telemetry.setRelay(S.relay);
  telemetry.hello(); // (asks nothing where the site keeps no ledger, or the visitor switched the count off)
  // a visitor without a model of their own asks through it; one who chose it falls back while it is down
  if (S.relay.ok && needsKey()) S.settings.provider = RELAY_ID;
  else if (!S.relay.ok && S.settings.provider === RELAY_ID) S.settings.provider = allProviders(S.settings).find((p) => !p.relay)?.id;
}

function askConsent() {
  return new Promise((resolve) => {
    const dlg = el.consent ||= document.body.appendChild(h("dialog#consent", { "aria-label": T("对话记录说明") })); // an index.html cached from before
    const done = (agreed) => {
      setConsent(agreed);
      dlg.close();
      toast(agreed ? T("已同意记录。可随时在“设置 → 数据”里更改") : T("不记录。可随时在“设置 → 数据”里更改"));
      resolve(agreed);
    };
    dlg.oncancel = (e) => { e.preventDefault(); done(false); };
    dlg.replaceChildren(h("div.modal.consent", { role: "document" },
      h("div.modal-head", h("h2", T("对话记录说明"))),
      h("div.consent-body", ...NOTICE.map((t) => h("p", t)),
        h("p.muted", T("你的选择只保存在本浏览器，可随时在“设置 → 数据”里更改；不记录也可以照常使用。"))),
      h("div.modal-foot",
        h("button.btn.secondary", { type: "button", on: { click: () => done(false) } }, T("不记录")),
        h("button.btn", { type: "button", on: { click: () => done(true) } }, T("同意并继续")))));
    dlg.showModal();
  });
}

const recording = () => Boolean(S.relay?.ok && S.relay.logs && consent() === true);

/** How the answer's citations were checked: waits for the checks under way (15 s at most). */
async function citationSummary(conv, msg) {
  const cites = extractCitations(answerText(msg));
  const out = { total: cites.length, ok: 0, warn: 0, bad: 0, pending: 0, pids: [...new Set(cites.map((c) => c.pid))].slice(0, 60) };
  const deadline = Date.now() + 15000;
  for (const c of cites) {
    let v = S.verify.get(`${conv.id}|${c.pid}|${c.quote || ""}`);
    if (v && typeof v.then === "function") v = await Promise.race([v, sleep(Math.max(0, deadline - Date.now())).then(() => null)]);
    out[["ok", "warn", "bad"].includes(v?.status) ? v.status : "pending"]++;
  }
  return out;
}

/** One finished turn, compact (no key, no settings, no address), to the relay — only when the visitor agreed.  `diag`:
 * where its time went (runAssistant) — when it began, its trace (agent.js, runTurn), the runtime it began on, and how
 * long the page was hidden or did not run. */
async function recordTurn(conv, msg, diag = null) {
  // a conversation that touches the user's own data, or their health (a diet conversation, a diet tool called, their own
  // measurements or conditions written in it), is never recorded
  if (!recording() || personal(conv) || healthConv(conv)) return;
  try {
    const idx = conv.messages.indexOf(msg);
    const user = conv.messages[idx - 1];
    if (!user || user.role !== "user") return;
    const times = diag ? timings({ ...diag, now: runtimeNow() }) : null;
    const tools = times?.tools || [];
    if (!times) {
      for (const seg of msg.segments || []) {
        for (const c of seg.calls || []) {
          tools.push({ name: c.resolved || c.name, ok: c.status === "ok", ms: c.ms, args: argsOf(c.resolved || c.name, c.args) });
        }
      }
    }
    const said = scrub(rawAnswer(msg)); // as the visitor read it, and how many inside names were told in plain words
    const record = {
      v: 1, id: msg.id, conversation: conv.id, turn: conv.messages.slice(0, idx).filter((m) => m.role === "user").length,
      started: new Date(msg.created).toISOString(), finished: new Date().toISOString(), ms: msg.ms, rounds: msg.rounds,
      resumed: msg.resumed || undefined, // taken up again (继续作答): its times are from the last time it was
      question: clip(user.text || "", 4000), images: user.images?.length || undefined, answer: clip(said.text, 12000),
      redacted: said.hits || undefined, status: msg.status, error: msg.error ? clip(String(msg.error), 500) : undefined,
      model: msg.model, provider: msg.provider, runtime: S.runtimeInfo?.runtime || S.runtime?.kind, corpus: S.runtimeInfo?.corpus?.kind,
      app: S.runtimeInfo?.version, usage: msg.usage || undefined, tools: tools.slice(0, 40), citations: await citationSummary(conv, msg),
      requests: times?.requests, events: times?.events, hidden: times?.hidden, asleep: times?.asleep, was: times?.was,
    };
    let body = JSON.stringify(record);
    const size = () => new TextEncoder().encode(body).length;
    while (size() > 60000 && record.answer.length > 400) { // within the relay's limit: the answer is shortened
      record.answer = clip(record.answer, Math.floor(record.answer.length * 0.7));
      body = JSON.stringify(record);
    }
    // text/plain: a simple request, no preflight (the relay reads the body as JSON whatever its type)
    const headers = { "Content-Type": "text/plain;charset=UTF-8", ...(await acct.relayHeaders()) };
    const res = await fetch(`${S.relay.url}/v1/logs`, { method: "POST", headers, body, keepalive: true })
      // a browser that will not send a kept-alive request needing a preflight (the pass's header): sent as a plain one
      .catch(() => fetch(`${S.relay.url}/v1/logs`, { method: "POST", headers, body }));
    // its record holds the question and answer: a feedback on it need not carry them (a conversation deleted meanwhile
    // is not written back)
    if (res.ok && !msg.recorded && S.list.includes(conv)) {
      msg.recorded = true;
      persistSoon(conv);
    }
  } catch { /* a record that did not arrive is not the visitor's concern */ }
}

// ------------------------------------------------------------------ feedback on answers
/** Can this answer be rated?  When the site's relay takes feedback (its health says so), once the turn is written. */
function canRate(m) {
  return Boolean(S.relay?.ok && S.relay.feedback && m?.role === "assistant" && m.status !== "streaming");
}

/** 👍 / 👎 under an answer: the dialog for what was good or wrong, and a few words.  The rating pressed again is taken
 * back.  Nothing is sent before the visitor submits. */
async function rate(msgId, rating) {
  const conv = S.conv;
  const msg = conv?.messages.find((m) => m.id === msgId);
  if (!msg || !canRate(msg)) return;
  if (msg.feedback?.rating !== rating) return openFeedback(conv, msg, rating);
  const res = await sendFeedback(feedbackRecord({ conv, msg, rating: null, runtime: feedbackRuntime() }));
  if (!res.ok) return toast(res.message, "err");
  delete msg.feedback;
  renderMessageSoon(msg);
  toast(T("已撤回评价"));
  await persistNow(conv);
}

const feedbackRuntime = () => ({ ...runtimeNow(), app: S.runtimeInfo?.version });

function openFeedback(conv, msg, rating) {
  const dlg = el.feedback ||= document.body.appendChild(h("dialog#feedback", { "aria-label": T("反馈") })); // an index.html cached from before
  const up = rating === "up";
  const ticked = new Set();
  const chips = REASONS[rating].map(([code, label]) => {
    const chip = h("button.chip", { type: "button", "aria-pressed": "false", dataset: { reason: code } }, label);
    chip.addEventListener("click", () => {
      const on = !ticked.has(code);
      if (on) ticked.add(code); else ticked.delete(code);
      chip.classList.toggle("on", on);
      chip.setAttribute("aria-pressed", String(on));
    });
    return chip;
  });
  const words = h("textarea", { rows: 4, maxLength: 2000, "aria-label": T("补充说明"),
    placeholder: up ? T("哪里对你有帮助？（可选）") : T("哪里有问题？你期望怎样的回答？（可选）") });
  // what goes with it: never a word of a conversation that touches the user's own data; nothing more of a turn already
  // recorded (its record has it); else the question and answer only when the visitor ticks the box
  const mine = personal(conv) || healthConv(conv);
  const attach = h("input", { type: "checkbox" });
  const what = healthConv(conv) && !personal(conv) ? h("p.muted", T("这段对话涉及你的健康信息：反馈不附带对话内容。"))
    : mine ? h("p.muted", T("这段对话用到了你的资料：反馈不附带对话内容。"))
    : msg.recorded ? h("p.muted", T("这一轮问答已按你的同意记录，反馈会与那条记录一并保存。"))
      : h("label.check", attach, h("span", T("附上这一轮的问题和回答，帮助我们找到问题所在（不勾选则只发送评价和你写的说明）")));
  const status = h("div.feedback-status", { role: "status" });
  const submit = h("button.btn", { type: "button" }, T("提交"));
  submit.addEventListener("click", async () => {
    submit.disabled = true;
    submit.textContent = T("提交中…");
    status.replaceChildren();
    const user = conv.messages[conv.messages.indexOf(msg) - 1];
    const record = feedbackRecord({ conv, msg, rating, reasons: [...ticked], comment: words.value, runtime: feedbackRuntime(),
      attach: !mine && !msg.recorded && attach.checked ? { question: user?.role === "user" ? user.text : "", answer: answerText(msg) } : null });
    const res = await sendFeedback(record);
    if (!res.ok) {
      submit.disabled = false;
      submit.textContent = T("提交");
      status.replaceChildren(h("div.notice.err", icon("warn"), h("div.grow", res.message)));
      return;
    }
    msg.feedback = { rating, reasons: record.reasons, comment: record.comment, at: record.given };
    memory.feedback(conv, record.reasons || [], unnamed(conv)).catch(() => {}); // what it says of a preference (小道)
    renderMessageSoon(msg);
    dlg.close();
    toast(T("感谢你的反馈"));
    await persistNow(conv);
  });
  dlg.onclick = (e) => { if (e.target === dlg) dlg.close(); };
  dlg.replaceChildren(h("div.modal.feedback", { role: "document", dataset: { rating } },
    h("div.modal-head", icon(up ? "thumbup" : "thumbdown"), h("h2", up ? T("这个回答有帮助") : T("这个回答有问题")),
      h("button.icon-btn", { type: "button", "aria-label": T("关闭"), on: { click: () => dlg.close() } }, icon("x"))),
    h("div.feedback-body",
      h("p.lb", up ? T("好在哪里？（可多选）") : T("问题在哪里？（可多选）")),
      h("div.chips", chips),
      words,
      what,
      h("p.muted", T`反馈只在你提交时发送到${PUBLISHER}，用于改进${AGENT}。请不要写入姓名、联系方式、病历等个人信息。`),
      status),
    h("div.modal-foot",
      h("button.btn.secondary", { type: "button", on: { click: () => dlg.close() } }, T("取消")),
      submit)));
  dlg.showModal();
}

/** A feedback to the relay — the visitor waits for it: {ok}, or {ok: false, message} in the page's words. */
async function sendFeedback(record) {
  let body = JSON.stringify(record);
  while (new TextEncoder().encode(body).length > 60000 && record.answer?.length > 400) { // within the relay's limit
    record.answer = clip(record.answer, Math.floor(record.answer.length * 0.7));
    body = JSON.stringify(record);
  }
  try {
    // text/plain: a simple request, no preflight, as the records
    const res = await fetch(`${S.relay.url}/v1/feedback`, { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8", ...(await acct.relayHeaders()) }, body });
    if (res.ok) return { ok: true };
    return { ok: false, message: res.status === 429 ? T("提交太频繁，请稍后再试") : T`反馈未能提交（${res.status}），请稍后再试` };
  } catch {
    return { ok: false, message: T("网络不通，反馈未能提交，请稍后再试") };
  }
}

// ------------------------------------------------------------------ settings
const settingsCtx = {
  save(draft) {
    const before = S.settings;
    // 小道 kept in the account no longer: its copy there deleted, when the person asked (view/taot.js)
    const dropAccount = draft.taotDropAccount === true;
    delete draft.taotDropAccount;
    const was = memory.config(before).mode, now = memory.config(draft).mode;
    S.settings = draft;
    saveSettings(draft);
    if (was === "account" && now !== "account" && dropAccount) {
      memory.dropAccountCopy().then((ok) => toast(ok ? T("已删除账户中的记忆副本") : T("账户中的记忆副本暂时无法删除：请稍后在 设置 → 小道 再试"), ok ? "" : "err", 6000));
    }
    if (now === "account" && was !== "account") sync.schedule(0);
    checkTasks(); // 小道's tasks switched on, or their memory switched off: what is due now
    applyTheme();
    if (before.runtime !== draft.runtime || before.serverUrl !== draft.serverUrl || before.serverToken !== draft.serverToken) switchRuntime();
    if (before.verifyQuotes !== draft.verifyQuotes) S.verify.clear();
    renderAll();
    toast(T("设置已保存"));
  },
  async testModel(draft) {
    const p = activeProvider(draft);
    if (!p.apiKey && !p.key_optional && !(draft.route === "proxy" && S.runtimeInfo?.env_keys)) return { ok: false, message: T("请先填写 API Key") };
    const started = Date.now();
    if (p.relay && Number(relayQuestions()[p.model]) > 0) {
      // a model the default service counts in questions: a test would spend one of the visitor's day — the service is
      // asked whether it offers the model, and nothing is asked of the model
      try {
        const r = await fetch(`${S.relay.url}/v1/health`, { cache: "no-store", signal: AbortSignal.timeout(15000) });
        const j = r.ok ? await r.json() : null;
        if (j?.models?.includes(p.model)) return { ok: true, message: T`连接成功 · ${p.label} · ${p.model} · ${fmtMs(Date.now() - started)}（未提问，不占用今天的问题数）` };
        return { ok: false, message: T("默认服务暂时不提供这个模型") };
      } catch {
        return { ok: false, message: T("默认服务暂时连不上：请稍后再试，或选择其他服务并填入自己的 API Key。") };
      }
    }
    const settings = { ...draft, maxTokens: 400, thinking: false };
    const route = routeFor(draft);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 45000);
    try {
      const messages = [{ role: "user", content: T("请只回复两个字：可以") }];
      const res = p.format === "anthropic"
        ? await streamClaude({ provider: p, system: T("你是一个连接测试。"), messages, tools: [], settings, route, signal: ctl.signal })
        : await streamChat({ provider: p, messages: [{ role: "system", content: T("你是一个连接测试。") }, ...messages], tools: [], settings, route, signal: ctl.signal });
      return { ok: true, message: T`连接成功 · ${p.relay ? p.label : res.model || p.model} · ${fmtMs(Date.now() - started)} · 回复「${truncate(res.text || res.thinking || T("（空）"), 40)}」` };
    } catch (err) {
      return { ok: false, message: err.name === "AbortError" ? T("请求超时") : err.message };
    } finally {
      clearTimeout(timer);
    }
  },
  /** Connect to a TaoChronos server and use it now; this browser remembers it (auto mode tries it first). */
  async connectServer(draft) {
    const rt = new ServerRuntime((draft.serverUrl || "").trim() || "http://localhost:8765", (draft.serverToken || "").trim());
    try {
      const info = await rt.start();
      draft.serverUrl = rt.url;
      draft.serverToken = rt.token;
      // a page served by another server would keep choosing that one in auto mode: name this one
      if (draft.runtime !== "server") draft.runtime = S.here && S.here.replace(/\/+$/, "") !== rt.url ? "server" : "auto";
      S.settings = { ...S.settings, serverUrl: rt.url, serverToken: rt.token, runtime: draft.runtime };
      saveSettings(S.settings);
      storage.set(KNOWN_SERVER, rt.url);
      await switchRuntime(rt);
      S.runtimeInfo = info;
      renderAll();
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err.message, tokenRequired: Boolean(err.tokenRequired) };
    }
  },
  pickModel: (model) => pickRelayModel(model),
  /** A visitor's own API key and model, given to the default service (赞助) — sent once, to the relay only, and kept
   * nowhere on this page: {ok}, or {ok: false, message} in the page's words. */
  async sponsor(gift) {
    if (!S.relay?.ok || !S.relay.sponsor) return { ok: false, message: T("赞助通道尚未开启") };
    try {
      // text/plain: a simple request, no preflight, as the records and the feedback
      const res = await fetch(`${S.relay.url}/v1/sponsor`, { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8", ...(await acct.relayHeaders()) },
        body: JSON.stringify({ v: 1, ...gift }), cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
      if (res.ok) return { ok: true };
      let said = "";
      try { said = (await res.json())?.error?.message || ""; } catch { /* no body */ }
      if (res.status === 400 && said) return { ok: false, message: T(said) };
      return { ok: false, message: res.status === 429 ? T("提交太频繁，请稍后再试") : T`赞助未能提交（${res.status}），请稍后再试` };
    } catch {
      return { ok: false, message: T("网络不通，赞助未能提交，请稍后再试") };
    }
  },
  consent,
  setConsent(agreed) { setConsent(agreed); toast(agreed ? T("已同意记录") : T("已停止记录")); },
  // the site's count of visits and questions (telemetry.js): what it is here, the visitor's switch, and their erasure
  activity: {
    status: telemetry.status,
    async set(on) { const now = await telemetry.setSending(on); toast(on ? T("已开启访问统计") : T("已关闭访问统计：本浏览器不再有匿名编号")); return now; },
    async forget() {
      const done = await telemetry.forget();
      toast(done === null ? T("暂时无法删除，请稍后再试") : done ? T("已删除本站关于此编号的全部记录，并关闭了访问统计") : T("本站没有关于此浏览器的记录；访问统计已关闭"));
      return done;
    },
  },
  exportAll() {
    download(T`TaoChronos-对话-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: "TaoChronos", version: 1, exported: new Date().toISOString(), conversations: S.list }, null, 1), "application/json");
  },
  async importAll(text) {
    try {
      const data = JSON.parse(text);
      const list = Array.isArray(data) ? data : data.conversations;
      if (!Array.isArray(list)) throw new Error(T("文件里没有对话列表"));
      let n = 0;
      for (const c of list) {
        if (!c?.id || !Array.isArray(c.messages)) continue;
        c.evidence ||= {};
        c.research ||= [];
        publicConversation(c);
        await store.putConversation(c);
        S.list = S.list.filter((x) => x.id !== c.id);
        S.list.push(c);
        n++;
      }
      S.list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated - a.updated);
      renderSidebar();
      toast(T`已导入 ${n} 个对话`);
    } catch (err) {
      toast(T`导入失败：${err.message}`, "err");
    }
  },
  exportMarkdown,
  download,
  // 小道's steps only the page can take (view/taot.js): a task run now
  taot: { runTask: (task) => { el.settings.close(); runTask(task); } },
  // the signed-in person, where the site has accounts (设置 → 账户): who, their password, their data in the account,
  // their invitation link, signing out
  account: {
    me: () => (account.state === "in" ? account.me : null),
    /** The rule an invitation follows, while there is a link to offer (questions.js), else null. */
    invitation: () => (canInvite() ? questions.ruleText() : null),
    invite: () => openInvite(),
    sync: () => ({ ...sync.sync }),
    async syncNow() {
      await sync.now();
      return { ...sync.sync };
    },
    counts: () => {
      const kept = S.list.filter((c) => !c.ephemeral);
      return { all: kept.length, here: kept.filter((c) => unnamed(c)).length, big: kept.filter((c) => sync.tooLarge(c)).length };
    },
    /** A password set or changed: {ok}, or {ok: false, message, current} (current: the current password is asked for). */
    async setPassword(password, current) {
      const r = await acct.setPassword(password, current);
      if (r.ok) {
        await acct.probe();
        return { ok: true };
      }
      return { ok: false, message: said(r), current: r.error === "fresh" || r.error === "current" };
    },
    /** Signed out — and, asked for, this browser's copy of the person's conversations, settings and 我的资料 deleted. */
    async signOut(drop) {
      const user = account.me?.user;
      stop();
      sync.end();
      await acct.signOut();
      if (drop && user) {
        if (S.data.list.length) await dataRuntime().clearData().catch(() => {});
        await store.dropDatabase(store.personsDatabase(user));
        await memoryStore.dropDatabase(memoryStore.personsDatabase(user));
        await reviewStore.dropReviews(user);
        await clinicStore.dropClinic(user);
        storage.remove(settingsKey(user));
        storage.remove(`tc.sync.${user}`);
      }
      location.reload();
    },
  },
  async clearAll() {
    const signed = account.state === "in";
    if (!confirm(signed ? T("删除全部对话？本浏览器和你账户中的对话都会删除，你在其他浏览器上也看不到它们了。此操作不可撤销。")
      : T("删除本浏览器中的全部对话？此操作不可撤销。"))) return;
    stop();
    if (signed && !(await sync.removedAll(Date.now()))) {
      toast(T("账户中的对话暂时无法删除，请稍后再试：本浏览器中的对话没有删除"), "err", 6000);
      return;
    }
    const ids = S.list.map((c) => c.id);
    await store.clearConversations();
    memory.forgetConversations(ids).catch(() => {});
    S.list = [];
    el.settings.close();
    newChat();
    toast(T("已删除全部对话"));
  },
  toast,
};

function exportMarkdown(conv) {
  const lines = [`# ${conv.title}`, "", T`> 导出自${AGENT}（${ASSISTANT}）· ${PUBLISHER}（${PUBLISHER_EN}）· ${new Date(conv.updated).toLocaleString(LOCALE)}`, ""];
  for (const m of conv.messages) {
    if (m.role === "user") lines.push(T("## 问"), "", m.text, "");
    else {
      const tools = (m.segments || []).flatMap((s) => s.calls || []).map((c) => displayName(c.name));
      lines.push(`## ${AGENT}`, "");
      const about = [m.provider === RELAY_ID ? T("道乃久默认服务") : m.model ? T`底层模型 ${m.model}` : null,
        tools.length ? T`工具 ${[...new Set(tools)].join(T("、"))}` : null].filter(Boolean);
      if (about.length) lines.push(`*${about.join(T("；"))}*`, "");
      lines.push(answerText(m) || T("（无回答）"), "");
      const charts = (m.segments || []).flatMap((s) => (s.calls || []).flatMap((c) => c.charts || []));
      if (charts.length) lines.push(T("### 图表数据"), "", ...charts.flatMap((spec) => [toMarkdown(spec), ""]));
      const tables = (m.segments || []).flatMap((s) => (s.calls || []).flatMap((c) => c.tables || []));
      if (tables.length) lines.push(T("### 表格"), "", ...tables.flatMap((spec, i) => [tableMarkdown(spec, i + 1), ""]));
    }
  }
  const cited = new Set(conv.messages.flatMap((m) => extractCitations(answerText(m)).map((c) => c.pid)));
  if (cited.size) {
    lines.push(T("## 引用的段落"), "");
    for (const pid of cited) {
      const c = conv.evidence?.[pid] || passageNow(pid);
      lines.push(`- **[[${pid}]]** ${c?.title ? T`《${c.title}》` : ""}${String(c?.locator || "").replace(/^《[^》]*》/, "")}${yearLabel(c) ? T`（${yearLabel(c)}）` : ""}${c?.text ? T`：${c.text}` : ""}`);
    }
    lines.push("");
  }
  download(`${conv.title.replace(/[\\/:*?"<>|]+/g, "_")}.md`, lines.join("\n"), "text/markdown");
}

// ------------------------------------------------------------------ theme and chrome
function applyTheme() {
  const t = S.settings.theme || "system";
  if (t === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  const next = { system: ["monitor", T("跟随系统")], light: ["sun", T("浅色")], dark: ["moon", T("深色")] }[t];
  el.theme.replaceChildren(icon(next[0], "sm"), next[1]);
}

function closeSidebarOnMobile() {
  if (mobile()) el.app.classList.remove("sidebar-open");
}

function toggleSidebar() {
  if (mobile()) { el.app.classList.toggle("sidebar-open"); return; }
  document.documentElement.classList.remove("pre-collapsed");
  const collapsed = el.app.classList.toggle("sidebar-collapsed");
  storage.set("tc.sidebar", collapsed ? "collapsed" : "open");
}

function toggleDrawer(tab) {
  if (tab) { S.drawer.open = true; S.drawer.tab = tab; } else S.drawer.open = !S.drawer.open;
  renderLayout();
  if (S.drawer.open) renderDrawer(el.drawer, S, drawerCtx);
}

function wireChrome() {
  el.newChat.querySelector("#new-chat-icon").replaceWith(icon("plus"));
  $("#search-icon").replaceWith(icon("search", "sm"));
  el.collapse.append(icon("sidebar"));
  el.toggleSidebar.append(icon("menu"));
  el.toggleDrawer.append(icon("panel"));
  el.newChatTop.append(icon("plus"));
  el.toBottom.append(icon("down"));
  el.attach.append(icon("image"));
  el.attachData?.append(icon("file"));
  if (el.dataFile) el.dataFile.accept = ACCEPT;
  el.settingsBtn.append(icon("gear", "sm"), T("设置"));
  $("#lang-short").replaceWith(icon("globe"), h("span", { class: "lang-short" }, LANGUAGE.short), icon("chevdown", "sm"));
  el.lang.append(...LANGUAGES.map((l) => h("option", { value: l.code, lang: l.code === "zh" ? "zh-CN" : l.code, selected: l.code === LANG }, l.name)));

  // the default service's models, in the chat itself (renderComposerHint): a choice is used from the next question on
  el.modelPick = h("select#model-pick.model-pick", { "aria-label": T("选择模型"), title: T("选择模型：选中即切换") });
  el.modelPick.hidden = true;
  el.modelPick.addEventListener("change", () => pickRelayModel(el.modelPick.value));
  el.hint.before(el.modelPick);
  // the default service's questions of the day (renderQuestions): what is left, under the composer; the notice that
  // they are spent, in it above the input
  el.quota = h("div#quota.quota-line", { role: "status", hidden: true });
  el.composer.after(el.quota);
  el.spent = h("div#quota-spent.notice.warn.quota-spent", { role: "status", hidden: true });
  el.pause.after(el.spent);
  el.newChat.addEventListener("click", () => newChat());
  el.newChatTop.addEventListener("click", () => newChat());
  // 小道 · 科研综述, its own place below 新对话
  if (el.newReview) {
    el.newReview.querySelector("#new-review-icon")?.replaceWith(icon("scroll"));
    el.newReview.addEventListener("click", () => openReviews(null));
  }
  // TaoClin · 临床决策支持, below it
  if (el.newClinic) {
    el.newClinic.querySelector("#new-clinic-icon")?.replaceWith(icon("stethoscope"));
    el.newClinic.addEventListener("click", () => openClinic(S.clinic.rec?.id || null));
  }
  if (el.newDiet) {
    el.newDiet.querySelector("#new-diet-icon")?.replaceWith(icon("leaf"));
    el.newDiet.addEventListener("click", () => newChat(DIET_MODE));
    // 赞助默认服务, under it: shown once the relay says it takes sponsorships (renderComposer)
    el.newSponsor = h("button#new-sponsor.new-sponsor", { type: "button", title: T("赞助默认服务：交一把自己的 API Key，让更多人免费提问"),
      on: { click: openSponsor } }, icon("heart"), h("span.nm", T("赞助默认服务")));
    el.newSponsor.hidden = true;
    el.newDiet.after(el.newSponsor);
  }
  // 邀请好友, last: shown where the site counts a signed-in person's questions and has said their link (renderQuestions)
  el.newInvite = h("button#new-invite.new-sponsor.new-invite", { type: "button", title: questions.ruleText(), on: { click: () => {
    el.app.classList.remove("sidebar-open");
    openInvite();
  } } }, icon("gift"), h("span.nm", T("邀请好友")));
  el.newInvite.hidden = true;
  (el.newSponsor || el.newDiet || el.newChat).after(el.newInvite);
  el.collapse.addEventListener("click", toggleSidebar);
  el.toggleSidebar.addEventListener("click", toggleSidebar);
  el.toggleDrawer.addEventListener("click", () => toggleDrawer());
  el.scrim.addEventListener("click", () => { el.app.classList.remove("sidebar-open"); S.drawer.open = false; renderLayout(); });
  el.modelChip.addEventListener("click", () => openSettings(S, settingsCtx, "model"));
  el.settingsBtn.addEventListener("click", () => openSettings(S, settingsCtx, "model"));
  el.pill.addEventListener("click", () => openSettings(S, settingsCtx, "runtime"));
  el.theme.addEventListener("click", () => {
    const order = ["system", "light", "dark"];
    S.settings.theme = order[(order.indexOf(S.settings.theme || "system") + 1) % order.length];
    saveSettings(S.settings);
    applyTheme();
  });
  el.toBottom.addEventListener("click", () => scrollToBottom(true));
  el.lang.addEventListener("change", () => setLang(el.lang.value));
  el.search.addEventListener("input", debounce(() => { S.ui.search = el.search.value; renderSidebar(); }, 120));

  // code blocks' copy buttons, anywhere in the thread or a report
  document.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-copy='code']");
    if (btn) copyText(btn.parentElement.querySelector("code")?.textContent || "").then((ok) => toast(ok ? T("已复制代码") : T("复制失败")));
    if (openMenu && !openMenu.contains(e.target)) closeMenu();
  });
  document.addEventListener("keydown", (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); newChat(); }
    else if (mod && e.key.toLowerCase() === "b") { e.preventDefault(); toggleSidebar(); }
    else if (mod && e.key.toLowerCase() === "j") { e.preventDefault(); toggleDrawer(); }
    else if (e.key === "Escape") {
      if (openMenu) closeMenu();
      else if (S.running && document.activeElement === el.input) stop();
      else if (mobile() && (el.app.classList.contains("sidebar-open") || S.drawer.open)) { el.app.classList.remove("sidebar-open"); S.drawer.open = false; renderLayout(); }
    } else if (e.key === "/" && !mod && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") && !document.querySelector("dialog[open]")) {
      e.preventDefault();
      el.input.focus();
    }
  });
  addEventListener("hashchange", () => {
    const k = CLINIC_ROUTE.exec(location.hash);
    if (k) {
      if (!S.clinic.active || (k[1] || null) !== (S.clinic.rec?.id || null)) openClinic(k[1] || null);
      return;
    }
    const r = REVIEW_ROUTE.exec(location.hash);
    if (r) {
      if (!S.review.active || (r[1] || null) !== (S.review.state?.id || S.review.open?.id || null)) openReviews(r[1] || null);
      return;
    }
    const m = /^#\/c\/(.+)$/.exec(location.hash);
    if (m && m[1] !== S.conv?.id) openConversation(m[1]);
  });
  addEventListener("beforeunload", (e) => { if (S.running || S.review.running) { e.preventDefault(); e.returnValue = ""; } });
}

// ------------------------------------------------------------------ start
/** A server started beyond this machine prints its address with the access token: #token=… (taken once, then removed). */
function takeToken() {
  const m = /^#(?:.*&)?token=([^&]+)/.exec(location.hash);
  if (!m) return;
  S.settings.serverToken = decodeURIComponent(m[1]);
  saveSettings(S.settings);
  history.replaceState(null, "", location.pathname + location.search);
}

async function main() {
  questions.capture(); // ?invite=…: kept for the person who signs in here (questions.js), and taken out of the address
  if (document.documentElement.classList.contains("pre-collapsed")) el.app.classList.add("sidebar-collapsed");
  translatePage();
  PLACEHOLDER = el.input.placeholder; // the page's own, in its language: a diet conversation shows its own
  DISCLAIMER = el.disclaimer?.firstChild?.textContent || "";
  applyTheme();
  // where the site has accounts, the page is a signed-in person's: who they are, before anything of theirs is read or
  // the site's server asked (it answers nobody else)
  await signInFirst();
  await openMemory();
  takeToken();
  switchRuntime(); // Python and the corpus load in the worker while the page sets itself up
  wireChrome();
  await loadProviders();
  await loadRelay(); // site.json only; the relay's health is checked meanwhile
  if (!allProviders(S.settings).some((p) => p.id === S.settings.provider)) {
    S.settings.provider = allProviders(S.settings).find((p) => !p.relay)?.id || allProviders(S.settings)[0].id;
  }
  S.list = await store.listConversations().catch(() => []);
  // conversations kept by an earlier page, as the default service presents itself now, and with what it left without an
  // end settled — a turn, a research run —, but for what another tab still runs; the research runs it left going on are
  // followed again once the page has its runtime
  const busy = await heldNow();
  for (const c of S.list) {
    const renamed = publicConversation(c);
    if (settleCalls(c, busy) || renamed) store.putConversation(c).catch(() => {});
  }
  runtimeSwitch.then(() => { for (const c of S.list) followAgain(c, busy); }, () => {});
  // 小道: the memory put in order if it is due, and the tasks due shown (or run, those the person let run by themselves)
  memory.dreamSoon();
  runtimeSwitch.then(() => checkTasks(), () => {});
  setInterval(() => checkTasks(), 5 * 60_000);
  addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkTasks(); });
  const m = /^#\/c\/(.+)$/.exec(location.hash);
  S.conv = m ? S.list.find((c) => c.id === m[1]) || null : null;
  const rv = REVIEW_ROUTE.exec(location.hash);
  if (rv) await openReviews(rv[1] || null);
  const cl = CLINIC_ROUTE.exec(location.hash);
  if (cl) await openClinic(cl[1] || null).catch((err) => console.error("TaoClin", err)); // the rest of the start does not wait on it
  renderAll();
  // On short screens the welcome heading and its contact link should be visible before the examples.
  if (!el.inner.querySelector(".hero .partner-links")) scrollToBottom(false);
  if (account.state === "in") {
    beginSync();
    offerBrowsersOwn().catch(() => {});
    beginQuestions().catch(() => {});
  } else if (!(await store.persistent())) toast(T("此浏览器无法保存对话（隐私模式？）：关闭页面后对话将丢失"), "", 5000);
  el.input.focus();
}

// ------------------------------------------------------------------ the signed-in person (docs/adr/0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md)
/** Who reads the page, where the site has accounts: signed out, the sign-in screen until they have signed in.  From then
 * on the page keeps this person's own: their conversations in a database of their own in this browser (and in their
 * account, sync.js), their settings and keys under their own name — the next person to sign in here finds neither. */
async function signInFirst() {
  const state = await acct.probe();
  if (state === "none") return;
  // someone who came by a friend's invitation (its link or QR code: questions.js) is shown 注册 first, with what
  // registering brings them
  const invited = Boolean(questions.held());
  const note = account.trouble ? said({ ok: false, status: 503, error: "unavailable" }) : invited ? questions.welcomeText() : "";
  if (state === "out") await showSignIn({ note, register: invited });
  const user = account.me.user;
  store.useDatabase(store.personsDatabase(user));
  useSettingsOf(user);
  S.settings = loadSettings();
  applyTheme();
  addEventListener("tc:sign-in", signInAgain);
}

let signingIn = null;
/** The site or the relay no longer knows this person (their session ended, or was ended elsewhere): signed in again —
 * the same person carries on where they were; another starts the page again as theirs. */
function signInAgain() {
  if (account.state === "none" || signingIn) return;
  signingIn = (async () => {
    const was = account.me?.user;
    // still this person (a pass that had ended, asked for again): nothing else to do
    if ((await acct.probe()) === "in" && account.me?.user === was) {
      acct.relayPass();
      sync.schedule(0);
      questions.refresh();
      return;
    }
    // signed out, or the session is now someone else's: nothing more goes between this browser's copy and any account
    // until it is known whose the session is — a person signing in on the screen below is not mixed with the one before
    sync.end();
    if (account.state !== "in") await showSignIn({ note: T("登录已失效，请重新登录。") });
    if (account.me?.user !== was) return location.reload();
    beginSync();
    acct.relayPass();
  })().finally(() => { signingIn = null; });
}

/** The signed-in person's questions of the day (questions.js): read, and kept current; the invitation a link brought
 * this browser claimed for them, and the outcome told; and, once a UTC day, while they ask the default service with a
 * limit, the rules.  Nothing where the site counts none. */
async function beginQuestions() {
  questions.onChange(() => renderQuestions());
  await questions.refresh();
  if (questions.questions.status === "off") return;
  questions.watch();
  const outcome = await questions.claim();
  if (outcome) toast(questions.outcomeText(outcome), outcome === "unknown_code" ? "err" : "", 8000);
  if (outcome === "ok") questions.refresh(); // the welcome's extra questions, in the line by the composer
  await S.relayReady;
  const p = activeProvider(S.settings);
  const told = p.relay && !p.unavailable && account.me ? questions.dailyReminder(account.me.user) : null;
  if (told) setTimeout(() => toast(told, "", 9000), outcome ? 1200 : 0);
}

/** This person's conversations and settings, kept in their account as well as here, from now on (sync.js). */
function beginSync() {
  const user = account.me.user;
  onSettingsSaved((settings) => sync.settingsChanged(settings));
  sync.begin(user, {
    store,
    // what the page has always kept to this browser alone: a conversation that touches the person's own data or health,
    // and a diet conversation
    localOnly: (c) => unnamed(c) || Boolean(c.ephemeral),
    busy: (c) => S.running?.convId === c.id,
    settings: () => S.settings,
    ownSettings: () => storage.get(settingsKey(user), null) !== null,
    applySettings: (theirs) => {
      const next = { ...S.settings };
      for (const k of sync.SYNCED_SETTINGS) if (theirs[k] !== undefined) next[k] = theirs[k];
      // an endpoint set by hand: its headers and secret fields are this browser's, kept while it points where it did;
      // one whose address changed elsewhere (or is new here) gets none of them, and this browser's key for it is
      // forgotten — it was for the old address, and is never sent to the new one
      if (Array.isArray(theirs.customProviders)) {
        const { list, cleared } = sync.mergeEndpoints(S.settings.customProviders || [], theirs.customProviders);
        next.customProviders = list;
        next.keys = { ...next.keys };
        const forgotten = cleared.filter((id) => next.keys[id]);
        for (const id of cleared) delete next.keys[id];
        if (forgotten.length) toast(T("有自定义 API 的地址在别处改过了：这个浏览器为它保存的 API Key 已清除，请重新填写。"), "", 8000);
      }
      if (!allProviders(next).some((p) => p.id === next.provider)) next.provider = allProviders(next).find((p) => !p.relay)?.id || RELAY_ID;
      S.settings = next;
      saveSettings(next, { quiet: true });
      applyTheme();
      renderAll();
    },
    changed: (changed, deleted) => {
      let shown = false;
      for (const c of changed) {
        // the conversation a turn runs in, or one being edited, is left as it is here: written again when it is done,
        // it is the newer
        if (S.running?.convId === c.id || (S.conv?.id === c.id && S.ui.editing)) continue;
        publicConversation(c);
        const i = S.list.findIndex((x) => x.id === c.id);
        if (i >= 0) S.list[i] = c;
        else S.list.push(c);
        if (S.conv?.id === c.id) {
          S.conv = c;
          shown = true;
        }
      }
      memory.forgetConversations(deleted).catch(() => {}); // deleted in another browser: 小道's memories name them no more
      for (const id of deleted) {
        if (S.running?.convId === id) continue;
        S.list = S.list.filter((x) => x.id !== id);
        if (S.conv?.id === id) {
          S.conv = null;
          history.replaceState(null, "", location.pathname + location.search);
          shown = true;
        }
      }
      S.list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated - a.updated);
      if (shown) renderAll();
      else renderSidebar();
    },
    told: (what) => toast(what === "quota" ? T("账户的存储空间已满：新的对话只保存在本浏览器。删除一些旧对话后会再同步。")
      : T("有对话太大（超过 8 MB），只保存在本浏览器，没有同步到账户。"), "", 6000),
    // 小道's memory, for a person who keeps it in their account (taot/sync.js)
    more: (ask) => memory.exchangeWith(ask),
  }).catch(() => {});
}

/** What this browser kept before anyone signed in on it — its conversations, its settings and keys: offered once to each
 * person who signs in here, and moved, if they take it, into their own (and out of the browser's: the next person does
 * not find it). */
async function offerBrowsersOwn() {
  const user = account.me.user;
  const asked = `tc.browsers-own.${user}`;
  if (storage.get(asked, null)) return;
  const convs = (await store.readDatabase(store.BROWSER_DB)).filter((c) => c?.id && Array.isArray(c.messages) && !c.ephemeral);
  const kept = storage.get(BROWSER_SETTINGS, null);
  const settings = kept && typeof kept === "object" && Object.keys(kept).length ? kept : null;
  if (!convs.length && !settings) return;
  const take = await askBrowsersOwn(convs.length, Boolean(settings));
  storage.set(asked, take ? "moved" : "left");
  if (!take) return;
  for (const c of convs) {
    const mine = await store.getConversation(c.id);
    if (!mine || Number(mine.updated) < Number(c.updated)) {
      publicConversation(c);
      await store.putConversation(c);
    }
  }
  if (settings) {
    // the browser's settings where this person has set none here; their keys added to theirs either way
    const theirs = storage.get(settingsKey(user), null);
    const was = loadSettings(settings);
    S.settings = theirs ? { ...S.settings, keys: { ...was.keys, ...S.settings.keys }, baseUrls: { ...was.baseUrls, ...S.settings.baseUrls } } : was;
    saveSettings(S.settings);
    storage.remove(BROWSER_SETTINGS);
  }
  if (convs.length) await store.dropDatabase(store.BROWSER_DB);
  S.list = await store.listConversations().catch(() => S.list);
  applyTheme();
  renderAll();
  sync.schedule(0);
  toast(T`已移入你的账户：${convs.length} 个对话${settings ? T("和设置") : ""}`);
}

/** Ask whether to move what this browser kept before sign-in: true to move it. */
function askBrowsersOwn(n, settings) {
  return new Promise((resolve) => {
    const dlg = document.body.appendChild(h("dialog", { "aria-label": T("登录前的对话") }));
    const done = (take) => { dlg.close(); dlg.remove(); resolve(take); };
    dlg.oncancel = (e) => { e.preventDefault(); done(false); };
    dlg.replaceChildren(h("div.modal.consent", { role: "document" },
      h("div.modal-head", h("h2", T("这个浏览器里有登录前的对话"))),
      h("div.consent-body",
        h("p", n ? T`这个浏览器里有登录前留下的 ${n} 个对话${settings ? T("，以及模型设置（含 API Key）") : ""}。` : T("这个浏览器里有登录前留下的模型设置（含 API Key）。")),
        h("p", T`移入你的账户（${account.me.address}）后，它们归你所有，并同步到你的账户（涉及你自己的资料或健康的对话、饮食对话仍只留在本浏览器）；之后在这个浏览器登录的其他人看不到它们。`),
        h("p.muted", T("如果它们不是你的，请选“不是我的”：它们会留在这个浏览器里，不会移入你的账户。"))),
      h("div.modal-foot",
        h("button.btn.secondary", { type: "button", on: { click: () => done(false) } }, T("不是我的")),
        h("button.btn", { type: "button", on: { click: () => done(true) } }, T("移入我的账户")))));
    dlg.showModal();
  });
}

// ------------------------------------------------------------------ 小道 · Taot (taot/engine.js, docs/taot.md)
/** The memory of the person who reads the page — theirs where they signed in, else this browser's own — read whole, with
 * what the engine asks of the page: the person's choices, an exchange with the account soon, a request to it, the
 * conversations they still have.  The first memory this browser keeps, the person is told where it is kept and where
 * to see it, once. */
async function openMemory() {
  memory.taot.settings = () => S.settings.taot || {};
  memory.taot.scheduleSync = () => sync.schedule(1500);
  memory.taot.ask = sync.request;
  await memory.open(account.state === "in" ? account.me.user : null).catch((err) => console.error("taot", err?.name || "Error"));
  memory.taot.listeners.add(() => {
    if (memory.taot.meta.noticed || !memory.memories().some((r) => r.source !== "observed")) return;
    memory.noticed().catch(() => {});
    toast(memory.config(S.settings).mode === "account"
      ? T("小道记住了第一条记忆：保存在本浏览器和你的账户中。可在 设置 → 小道 查看、修改或关闭。")
      : T("小道记住了第一条记忆：只保存在本浏览器。可在 设置 → 小道 查看、修改或关闭。"), "", 8000);
  });
}

let taskBar = null;
const taskLater = new Set(); // the tasks the person put off for this visit

/** The tasks of 小道's that are due (taot/tasks.js), above the composer, each to run with one click.  @param {any[]} due */
function renderTaskBar(due) {
  const shown = due.filter((t) => !taskLater.has(t.id));
  if (!shown.length) {
    taskBar?.remove();
    taskBar = null;
    return;
  }
  taskBar ||= el.composer.parentElement.insertBefore(h("div.taot-taskbar", { role: "status" }), el.composer);
  const t = shown[0];
  taskBar.replaceChildren(icon("sparkle", "sm"),
    h("span.grow", shown.length > 1 ? T`小道有 ${shown.length} 个任务到期：${t.text} 等` : T`小道的任务到期：${t.text}`),
    h("button.btn", { type: "button", on: { click: () => runTask(t) } }, T("运行")),
    h("button.btn.secondary", { type: "button", on: { click: () => { for (const x of shown) taskLater.add(x.id); renderTaskBar(due); } } }, T("稍后")));
}

/** The tasks due, shown; one the person let run by itself, run — while the page is in view and runs no turn, with the
 * person's own model: a task never spends the default service's questions of the day by itself. */
function checkTasks() {
  const due = memory.dueTasks(Date.now());
  renderTaskBar(due);
  const auto = due.find((t) => t.data.auto);
  const p = activeProvider(S.settings);
  if (auto && !S.running && document.visibilityState === "visible" && !p.relay && !needsKey() && !pausedNow(p.id)) runTask(auto);
}

/** A task of 小道's run now, as the turn of a conversation of its own: claimed first (the person's other devices then
 * leave its slot alone), its run recorded after.  @param {any} task */
async function runTask(task) {
  if (S.running) return toast(T("请等当前回答结束后再运行任务"));
  if (needsKey()) {
    toast(T`请先为 ${ASSISTANT} 配置底层模型的 API Key`);
    openSettings(S, settingsCtx, "model");
    return;
  }
  if (heldBack()) return;
  const fresh = memory.taot.records.get(task.id);
  if (!fresh || fresh.layer !== "task") return;
  const claimed = await memory.claimTask(fresh);
  if (!claimed) return toast(T("这个任务无法保存运行记录，已暂停：请在 设置 → 小道 缩短它的问题"), "err", 6000);
  const slot = claimed.data.claim.slot;
  const conv = newConversation(truncate(T`小道任务 · ${fresh.text}`, 40));
  conv.taotTask = fresh.id;
  S.conv = conv;
  location.hash = `#/c/${conv.id}`;
  const asked = { id: uid("m_"), role: "user", text: fresh.data.prompt, images: [], created: Date.now(), task: fresh.id };
  const msg = { id: uid("m_"), role: "assistant", created: Date.now(), status: "streaming", segments: [] };
  conv.messages.push(asked, msg);
  touch(conv);
  renderTaskBar(memory.dueTasks(Date.now()).filter((t) => t.id !== fresh.id));
  renderAll();
  scrollToBottom(true);
  await runAssistant(conv, msg, { task: claimed });
  const status = msg.budget ? "budget" : msg.status === "done" && !msg.unanswered ? "done" : msg.status === "stopped" ? "stopped" : "error";
  await memory.finishTask(claimed, { slot, at: Date.now(), status, conv: conv.id, rounds: msg.rounds || 0,
    tokens: (msg.usage?.input || 0) + (msg.usage?.output || 0) });
  checkTasks();
}

// ------------------------------------------------------------------ 小道 · 科研综述 (docs/taot.md, ADR 0043)
// ------------------------------------------------------------------ TaoClin · 临床决策支持
// TaoClin runs in this page with no model and no request (docs/clinic.md): its encounters are kept in this browser
// (clinic/store.js, a database of the person's own), read once a page, and nothing of them leaves it.
const CLINIC_ROUTE = /^#\/clinic(?:\/(cl_[a-z0-9]{6,40}))?$/;

/** The workspace in the main area: the encounter `id`, or the way to start one. */
async function openClinic(id = null) {
  const wasActive = S.clinic.active;
  S.review.active = false;
  S.clinic.active = true;
  closeSidebarOnMobile();
  // the person's own encounters: read again when whoever is signed in has changed since they were read
  const owner = account.state === "in" ? account.me.user : null;
  if (!S.clinic.loaded || S.clinic.owner !== owner) {
    clinicStore.useClinicOf(owner);
    S.clinic.owner = owner;
    S.clinic.list = await clinicStore.listEncounters().catch(() => []);
    S.clinic.lasting = await clinicStore.lasting().catch(() => false);
    S.clinic.loaded = true;
  }
  const was = S.clinic.shown;
  S.clinic.rec = id ? S.clinic.list.find((r) => r.id === id) || null : null;
  S.clinic.shown = S.clinic.rec?.id || "";
  const want = S.clinic.rec ? `#/clinic/${S.clinic.rec.id}` : "#/clinic";
  if (location.hash !== want) location.hash = want;
  renderAll();
  if (was !== S.clinic.shown || !wasActive) el.thread.scrollTop = 0; // another encounter, or the workspace newly open: from its top
}

const clinicCtx = {
  toast,
  redraw: () => { if (S.clinic.active) renderMain(); },
  open: (id) => openClinic(id),
  openPassage: (pid, quote) => openPassage(pid, quote || null),
  // the assistant (clinic-model.js): the person's model settings, whose approval it is, and where a model is set up
  settings: () => S.settings,
  user: () => S.clinic.owner,
  openSettings: () => openSettings(S, settingsCtx, "model"),
  // the site's own Tao-R1 for the clinic (ADR 0056): up, waiting on a sign-in, down, or none on this site; and what a
  // request to it carries — the person's pass, and the clinic message's name (one message, one question), as a chat
  // turn names its calls; never the visitor's pass of the activity ledger (a case is someone's health)
  siteModel: () => (!S.relay?.url ? "none" : S.relay.ok ? "up" : account.state === "out" ? "signin" : "down"),
  async relayHeaders(turn) {
    const named = Boolean(S.relay?.activity?.turn) || Number(relayQuestions()[ASSISTANT]) > 0 || countsQuestions();
    return { ...(named && turn ? { "X-Tao-Turn": turn } : {}), ...(await acct.relayHeaders()) };
  },
  signIn: () => dispatchEvent(new CustomEvent("tc:sign-in")),
  // the classical corpus for the consultation's assistant (view/clinic-consult.js): searched by the runtime in this browser,
  // or one on this machine — never one elsewhere, which would receive what the search was for
  async corpus(name, args) {
    if (name !== "classics.search") throw new Error(T("任务不允许使用这个工具"));
    const runtime = await turnRuntime();
    if (!runtime.local) throw new Error(T("运行环境不可用"));
    const out = await runtime.call(name, args, {});
    if (!out?.ok) throw new Error(out?.error || name);
    return out.result || {};
  },
};

// A review runs in this page (review/pipeline.js), with the person's model service as a chat does, the site's literature
// gateway for the modern literature and the runtime's corpus for the classics; the site admits it (one a UTC day: its
// allowance object) and counts what it spends.  Its workspace is kept in this browser (review/store.js).
const REVIEW_ROUTE = /^#\/review(?:\/(rv_[a-z0-9]{8,40}))?$/;
let reviewApi = null;

/** The site's review routes for the person signed in (review/client.js); null where nobody is. */
function reviewsApi() {
  if (account.state !== "in") return null;
  if (reviewApi?.user !== account.me.user) {
    reviewApi = { ...reviewClient({ user: account.me.user, onSignIn: () => dispatchEvent(new CustomEvent("tc:sign-in")) }), user: account.me.user };
  }
  return reviewApi;
}

const reviewRender = () => { if (S.review.active) renderMain(); };

/** The workspace in the main area: the review `id`, or the person's reviews and a new one's form. */
async function openReviews(id = null) {
  S.clinic.active = false;
  S.review.active = true;
  S.review.editing = null;
  closeSidebarOnMobile();
  reviewStore.useReviewsOf(account.state === "in" ? account.me.user : null);
  // the review running in this page is shown as it goes (its own object), any other as it was saved
  S.review.state = !id ? null : S.review.live?.id === id ? S.review.live : await reviewStore.loadReview(id);
  // a review written before sentences were withheld: its marked sentences withheld now, and kept so
  if (S.review.state && S.review.state !== S.review.live && reviews.upgrade(S.review.state)) await reviewStore.saveReview(S.review.state);
  // one a page left running when it closed: taken up when the person asks
  if (S.review.state?.status === "running" && S.review.running !== id) S.review.state.status = "paused";
  S.review.open = null;
  const want = id ? `#/review/${id}` : "#/review";
  if (location.hash !== want) location.hash = want;
  renderAll();
  await refreshReviews();
  if (id && !S.review.state) {
    S.review.open = S.review.list.find((x) => x.id === id) || null;
    if (!S.review.open) return openReviews(null);
  }
  renderAll();
}

/** The person's reviews (this browser's, and those the site counted from another device) and the day's allowance. */
async function refreshReviews() {
  const local = await reviewStore.listReviews().catch(() => []);
  let server = [];
  const api = reviewsApi();
  if (api) {
    const r = await api.list();
    S.review.quotaError = !r.ok && r.status !== 404;
    S.review.quota = r.ok ? r.data.quota : null;
    if (r.ok) server = r.data.reviews || [];
  }
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const items = local.map((st) => ({ id: st.id, title: st.title || st.config.topic, type: st.config.type,
    status: S.review.running === st.id ? "running" : st.status === "running" ? "paused" : st.status, day: day(st.created) }));
  for (const x of server) if (!items.some((i) => i.id === x.id)) items.push({ id: x.id, title: x.summary?.title || x.id, type: x.summary?.type, status: "elsewhere", day: x.day });
  S.review.list = items;
}

/** One model call of a review's, with the person's model service as a chat's (their own key, or the default service with
 * their pass): the whole review is one turn to the service.  @returns {Promise<{ text: string, usage: { input: number, output: number } }>} */
async function reviewModel(ask, reviewId, signal) {
  const provider = activeProvider(S.settings);
  if (provider.relay) {
    const named = Boolean(S.relay?.activity?.turn) || Number(relayQuestions()[provider.model]) > 0 || countsQuestions();
    provider.headers = { ...(provider.headers || {}), ...telemetry.turnHeaders(reviewId, { named, unnamed: true }) };
    if (account.state === "in") {
      await acct.relayPass();
      Object.defineProperty(provider.headers, "X-Tao-Account", { enumerable: true, configurable: true, get: () => acct.passNow() || "" });
    }
  }
  const texts = [];
  let usage = { input: 0, output: 0 };
  await runTurn({
    provider, settings: { ...S.settings, thinking: false, maxSteps: 1, maxTokens: ask.maxTokens }, route: routeFor(), runtime: NO_RUNTIME, tools: [],
    system: ask.system, history: [], user: { text: ask.user, images: [] }, signal, sink: [],
    hooks: { assistant: (res) => texts.push(res.text || ""), usage: (u) => { usage = { input: u.input || 0, output: u.output || 0 }; } },
  });
  return { text: texts.join(""), usage };
}

/** A new review: admitted by the site (one a UTC day), then run.  The same click asked again keeps its key: the same review. */
async function startReview(config) {
  const checked = checkReview(config);
  if (!checked.ok) return toast(T("研究主题至少 8 个字"));
  const api = reviewsApi();
  if (!api) return signInAgain();
  if (S.review.running) return toast(T("一篇综述正在进行，请等它结束"));
  if (needsKey()) {
    toast(T`请先为 ${ASSISTANT} 配置底层模型的 API Key`);
    openSettings(S, settingsCtx, "model");
    return;
  }
  S.review.starting = true;
  reviewRender();
  S.review.pendingKey ||= uid("rvk_");
  const r = await api.admit(checked.config, S.review.pendingKey);
  S.review.starting = false;
  if (!r.ok) {
    const code = r.data?.error?.code;
    if (code === "taot_review_daily_limit_exceeded") toast(T`今天的次数已用完，将于 ${new Date((r.reset || 0) * 1000).toLocaleString(LOCALE)} 重置。`, "err", 6000);
    else if (code === "taot_review_disabled") toast(T("科研综述暂未开放"), "err", 5000);
    else if (code === "taot_review_concurrency") toast(T("一篇综述正在进行，请等它结束"), "err", 5000);
    else if (code === "idempotency_conflict") { S.review.pendingKey = null; toast(T("无法连接本站，请稍后再试"), "err", 5000); }
    else toast(T("无法连接本站，请稍后再试"), "err", 5000);
    await refreshReviews();
    reviewRender();
    return;
  }
  S.review.pendingKey = null;
  S.review.quota = r.data.quota || S.review.quota;
  const { topic, ...last } = checked.config;
  S.review.last = last;
  storage.set("tc.review.last", last);
  const id = r.data.review.id;
  let state = await reviewStore.loadReview(id); // the same request admitted before: the same review, taken up
  if (!state) {
    const context = checked.config.memory ? memory.reviewContext(topic) : "";
    state = reviews.newState(id, checked.config, r.data.quota?.budget || {}, context, Date.now());
    await reviewStore.saveReview(state);
  }
  S.review.state = state;
  S.review.draft = null;
  if (location.hash !== `#/review/${id}`) location.hash = `#/review/${id}`;
  runReview(state);
}

/** Run (or take up) a review in this page, to its end or a stop. */
function runReview(state) {
  const api = reviewsApi();
  if (!api) return signInAgain();
  if (S.review.running) return toast(T("一篇综述正在进行，请等它结束"));
  const controller = new AbortController();
  S.review.running = state.id;
  S.review.live = state;
  S.review.controller = controller;
  if (state.status === "running") state.status = "paused";
  S.review.state = state;
  refreshReviews().then(reviewRender);
  const done = (async () => {
    let runtime = null;
    if (state.config.scope !== "modern") runtime = await turnRuntime().catch(() => null);
    await reviews.run(state, {
      model: (ask) => reviewModel(ask, state.id, controller.signal),
      literature: (body) => api.literature(state.id, body),
      tool: async (name, args) => {
        if (!runtime) throw new Error(T("运行环境不可用"));
        const out = await runtime.call(name, args, { signal: controller.signal });
        if (!out?.ok) throw new Error(out?.error || name);
        return out.result || {};
      },
      report: (x) => api.spend(state.id, x),
      save: (st) => reviewStore.saveReview(st),
      now: () => Date.now(),
      progress: () => { if (S.review.state?.id === state.id) reviewRender(); },
      signal: controller.signal,
    });
  })().catch((err) => { console.error("review", err?.name || "Error"); })
    .finally(async () => {
      S.review.running = null;
      S.review.live = null;
      S.review.controller = null;
      if (state.status === "succeeded") await api.finish(state.id, "succeeded", "assembly");
      else if (state.status === "failed") await api.finish(state.id, "failed", state.error?.stage, state.error?.code);
      await refreshReviews();
      reviewRender();
      if (state.status === "succeeded") toast(T("科研综述已完成"));
      else if (state.status === "failed") toast(T("综述没有完成：已完成的部分保留"), "err", 5000);
    });
  S.review.done = done;
  reviewRender();
}

/** The review `id` stopped in this page, and its stop awaited.  @param {string} id */
async function stopReview(id) {
  if (S.review.running !== id) return;
  S.review.controller?.abort();
  await S.review.done;
}

const reviewCtx = {
  accounts: () => account.state !== "none",
  signedIn: () => account.state === "in",
  signIn: () => signInAgain(),
  model: () => { const p = activeProvider(S.settings); return p.relay ? p.model || ASSISTANT : modelLabel(p); },
  defaultLanguage: () => (LANG === "zh" || LANG === "zh-Hant" || LANG === "ja" || LANG === "ko" || LANG === "fr" || LANG === "de" || LANG === "es" || LANG === "ru" ? LANG : "en"),
  memoryAvailable: () => memory.hasMemories(),
  running: (id) => S.review.running === id,
  toast,
  redraw: reviewRender,
  home: () => openReviews(null),
  open: (id) => openReviews(id),
  start: (config) => startReview(config),
  resume: async (id) => {
    const st = S.review.state?.id === id ? S.review.state : await reviewStore.loadReview(id);
    if (!st) return;
    if (st.status === "failed") { st.status = "paused"; st.error = null; }
    runReview(st);
  },
  stop: () => stopReview(S.review.running),
  cancel: async (id) => {
    await stopReview(id);
    await reviewsApi()?.cancel(id);
    const st = S.review.state?.id === id ? S.review.state : await reviewStore.loadReview(id);
    if (st) { st.status = "cancelled"; st.updated = Date.now(); await reviewStore.saveReview(st); }
    await refreshReviews();
    reviewRender();
  },
  remove: async (id) => {
    await stopReview(id);
    await reviewsApi()?.remove(id);
    await reviewStore.deleteReview(id);
    openReviews(null);
  },
  editSection: async (id, key, text) => {
    const st = S.review.state;
    if (!st || st.id !== id || S.review.running === id) return;
    const sec = st.sections.find((x) => x.key === key);
    if (!sec) return;
    sec.text = String(text || "").trim();
    reviews.reverify(st, [key]);
    st.updated = Date.now();
    await reviewStore.saveReview(st);
    reviewRender();
    toast(T("已保存，并重新核验"));
  },
};

main().catch((err) => {
  console.error(err);
  toast(T`启动失败：${err.message}`, "err", 8000);
});
