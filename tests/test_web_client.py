"""The web client (web/): its pure logic under Node, and the whole page in Chromium against a scripted provider.

Both are skipped where Node or a Playwright Chromium is not available (the CI image has neither by default).
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]

NODE_TEST = r"""
import assert from "node:assert/strict";
import { Accum, ProviderError, splitThink, streamChat } from "./js/llm/openai.js";
import { loadSettings, outputLimit, publicConversation, publicError } from "./js/providers.js";
import { answerDangling, budgetNote, buildHistory, lessThinking, retryWait, runTurn, userText, withoutReasoning } from "./js/agent.js";
import { brief, dataNote, deidLabel, isMine, personal, sizeLabel } from "./js/mydata.js";
import { feedbackRecord, REASONS } from "./js/records.js";
import { extractCitations } from "./js/markdown.js";
import { clip, count, hitNotes, returnedText, truncate, withFound } from "./js/util.js";
import { fixedReply, IDENTITY_REPLY, isIdentityQuestion, touchesIdentity } from "./js/fixed.js";
import { ServerRuntime } from "./js/runtime.js";
import { redact, scrub, toolWord } from "./js/redact.js";
import { boxRows, captionText, chartsOf, clipText, commonTitle, documentOf, fmt, fmtEst, forestDomain, invalid, logTicks, niceMax, normalize, seriesColors, stemGaps, textWidth, ticks, timelineLanes, toCSV, toMarkdown, tukey, unitStep, unitTop } from "./js/chart.js";
import { crc32, packBits, pngWithDpi, tiff, unpackBits, zip } from "./js/bytes.js";
import { documentXML, headRows, invalidTable, runs, tablesOf, tex, toCSV as tableCSV, toLaTeX, toMarkdown as tableMarkdown } from "./js/table.js";

// streams: increments and MiniMax's cumulative chunks read alike
const inc = new Accum(); for (const t of ["桂", "枝", "汤主之。"]) inc.push(t);
assert.equal(inc.text, "桂枝汤主之。");
const cum = new Accum(); for (const t of ["桂", "桂枝", "桂枝汤主之", "桂枝汤主之。太阳病"]) cum.push(t);
assert.equal(cum.text, "桂枝汤主之。太阳病");
assert.deepEqual(splitThink("<think>想</think>\n答"), { thinking: "想", answer: "答", open: false });

// history: MiniMax gets its reasoning_details back; other providers do not; old tool results are shortened
const wire = [
  { role: "assistant", content: "", reasoning_details: [{ type: "reasoning.text", text: "t" }], reasoning_content: "r",
    tool_calls: [{ id: "c1", type: "function", function: { name: "classics__search", arguments: "{}" } }] },
  { role: "tool", tool_call_id: "c1", content: "R".repeat(5000) },
  { role: "assistant", content: "答", reasoning_details: [{ text: "u" }] },
];
const msgs = [{ role: "user", text: "问" },
  { role: "assistant", wire, wireFormat: "openai", wireProvider: "minimax", segments: [{ type: "text", text: "答" }] }];
let h = buildHistory(msgs, { id: "minimax", format: "openai", reasoning: "reasoning_details" });
assert.equal(h.length, 4);
assert.ok(h[1].reasoning_details && h[1].tool_calls);
assert.equal(h[1].reasoning_content, undefined);
assert.ok(h[2].content.length < 3000 && h[2].content.includes("截短"));
assert.equal(wire[1].content.length, 5000); // the stored turn is not changed
h = buildHistory(msgs, { id: "deepseek", format: "openai", reasoning: "reasoning_content" });
assert.equal(h[1].reasoning_details, undefined);
h = buildHistory(msgs, { id: "anthropic", format: "anthropic" });
assert.deepEqual(h, [{ role: "user", content: "问" }, { role: "assistant", content: "答" }]);

// a stopped turn: every tool call still gets an answer
const d = answerDangling([{ role: "assistant", content: "", tool_calls: [{ id: "a" }, { id: "b" }] },
  { role: "tool", tool_call_id: "a", content: "x" }], "openai");
assert.deepEqual(d.map((m) => m.tool_call_id ?? m.role), ["assistant", "a", "b"]);
const da = answerDangling([{ role: "assistant", content: [{ type: "tool_use", id: "t1" }] }], "anthropic");
assert.equal(da[1].content[0].tool_use_id, "t1");

// the self-check (自查): an answer citing passages the corpus has not is asked again, once, with them named — while the
// turn has rounds of tools left, the whole of it when it was written on; a rewrite that fails, is stopped or is cut short
// is taken out of the turn, and the answer stands — the page told where it ends in the turn's messages (`at`)
{
  const { reviewNote, runTurn } = await import("./js/agent.js");
  const { rawAnswer } = await import("./js/view/thread.js");
  // what the default service says of how a reply came — how many times it asked the model service, and from where the
  // reply is — is kept for the turn's record, and only in the form the service gives it
  {
    const { askedOf } = await import("./js/llm/openai.js");
    const { timings } = await import("./js/records.js");
    const head = (h) => ({ get: (k) => h[k] ?? null });
    assert.deepEqual(askedOf(head({ "X-Tao-Asks": "2", "X-Tao-Via": "apac" })), { asks: 2, via: "apac" });
    assert.deepEqual(askedOf(head({ "X-Tao-Asks": "1", "X-Tao-Via": "enam+wnam" })), { asks: 1, via: "enam+wnam" });
    assert.deepEqual(askedOf(head({ "X-Tao-Asks": "3" })), { asks: 3 });                      // no reply came: no place
    assert.deepEqual(askedOf(head({})), {});                                                    // a service that does not say
    assert.deepEqual(askedOf(head({ "X-Tao-Asks": "many", "X-Tao-Via": "<script>" })), {});
    assert.deepEqual(askedOf(null), {});
    const t = timings({ started: 1000, trace: { requests: [{ round: 1, attempt: 1, sent: 1010, end: 1900, finish: "stop", asks: 2, via: "apac" }], tools: [], events: [] },
      was: null, now: {}, hidden: 0, asleep: 0 });
    assert.deepEqual([t.requests[0].asks, t.requests[0].via], [2, "apac"]);
  }
  // a wait for the model, as the page says it (thread.js, waitNode): no seconds for a service that answers at once,
  // then how long; after half a minute, that the service is slow; which try it is once it is asked again; and, where
  // the thinking is not shown, that it thinks (no word of slowness: it is answering)
  const { waitText } = await import("./js/view/thread.js");
  assert.deepEqual(waitText({ since: 1000, attempt: 1, heard: false }, 1500), { label: "正在等待模型回应…", secs: "", slow: false });
  assert.deepEqual(waitText({ since: 1000, attempt: 1, heard: false }, 13400), { label: "正在等待模型回应…", secs: "12 秒", slow: false });
  assert.deepEqual(waitText({ since: 0, attempt: 1, heard: false }, 31000), { label: "正在等待模型回应…", secs: "31 秒", slow: true });
  assert.deepEqual(waitText({ since: 0, attempt: 3, heard: false }, 2000), { label: "正在重新请求模型（第 2 次重试）…", secs: "", slow: false });
  assert.deepEqual(waitText({ since: 0, attempt: 1, heard: true }, 95000), { label: "正在思考…", secs: "1 分 35 秒", slow: false });
  assert.equal(waitText({ since: 5000, attempt: 1, heard: false }, 1000).secs, ""); // a clock set back
  // an answer the self-check had rewritten is not the turn's: neither replayed to another provider nor read
  const rewritten = { role: "assistant", segments: [{ type: "text", text: "初稿[[x.1]]", superseded: true },
    { type: "check", missing: ["x.1"] }, { type: "text", text: "重写" }] };
  assert.deepEqual(buildHistory([{ role: "user", text: "问" }, rewritten], { id: "anthropic", format: "anthropic" }),
    [{ role: "user", content: "问" }, { role: "assistant", content: "重写" }]);
  assert.equal(rawAnswer(rewritten), "重写");
  const model = { id: "deepseek", format: "openai", baseUrl: "https://model.example/v1", model: "m", apiKey: "k" };
  let replies = [];
  const bodies = [];
  globalThis.fetch = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    const next = replies.shift();
    if (typeof next === "function") return next();
    const [status, content, finish = "stop"] = next;
    const body = status === 200 ? { choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: finish }] }
      : { error: { message: content } };
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  };
  const turn = (answers, missing, { settings = {}, signal = new AbortController().signal, hurry, limits, resume, rounds } = {}) => {
    replies = answers;
    bodies.length = 0;
    const seen = [], reviewed = [], sink = [];
    const review = async (text) => { reviewed.push(text); return missing(text); };
    const hooks = { review: (m, at) => seen.push(["review", m, at]), reviewCut: (err) => seen.push(["cut", err ? err.message : null]) };
    const done = runTurn({ provider: model, settings, route: { kind: "direct" }, runtime: {}, tools: [], system: "s", history: [],
      user: { text: "问" }, signal, hurry, limits, hooks, sink, review, resume, rounds });
    return { done, seen, reviewed, sink };
  };
  const cited = (text) => (text.includes("[[x.1]]") ? ["x.1"] : []);
  const said = (wire) => wire.map((m) => `${m.role}:${m.content}`);
  // named, asked again, and the rewrite stands — itself not checked again
  let t = turn([[200, "甲[[x.1]]"], [200, "乙"]], cited);
  let r = await t.done;
  assert.deepEqual(said(r.wire), ["assistant:甲[[x.1]]", `user:${reviewNote(["x.1"])}`, "assistant:乙"]);
  assert.equal(r.wire, t.sink);
  assert.deepEqual(t.reviewed, ["甲[[x.1]]"]);
  assert.deepEqual(t.seen, [["review", ["x.1"], 1]]);
  assert.equal(bodies[1].messages.at(-1).content, reviewNote(["x.1"]));
  assert.ok(reviewNote(["x.1"]).startsWith("［自查：回答所引的 [[x.1]] 在语料中查无此段。"));
  assert.ok(reviewNote(["x.1", "y.2"]).includes("[[x.1]]、[[y.2]]"));
  // nothing missing: the answer stands as it came
  t = turn([[200, "甲[[x.1]]"]], () => []);
  assert.deepEqual(said((await t.done).wire), ["assistant:甲[[x.1]]"]);
  assert.deepEqual(t.seen, []);
  // too few rounds of tools left to look anything up: not asked
  t = turn([[200, "甲[[x.1]]"]], cited, { settings: { maxSteps: 2 } });
  assert.deepEqual(said((await t.done).wire), ["assistant:甲[[x.1]]"]);
  assert.deepEqual(t.reviewed, []);
  // the rewrite fails: the turn ends with the answer it was about, and says why
  t = turn([[200, "甲[[x.1]]"], [400, "invalid params"]], cited);
  assert.deepEqual(said((await t.done).wire), ["assistant:甲[[x.1]]"]);
  assert.deepEqual(t.seen, [["review", ["x.1"], 1], ["cut", "模型服务返回 400：invalid params"]]);
  // an answer cut at the output limit and written on is checked whole — the round that wrote it on spends none of the
  // rounds the self-check needs
  t = turn([[200, "甲[[x", "length"], [200, ".1]]乙"], [200, "丙"]], cited, { settings: { maxSteps: 3 } });
  r = await t.done;
  assert.deepEqual(t.reviewed, ["甲[[x.1]]乙"]);
  assert.deepEqual([t.seen, said(r.wire).at(-2), said(r.wire).at(-1)], [[["review", ["x.1"], 3]], `user:${reviewNote(["x.1"])}`, "assistant:丙"]);
  // a rewrite cut at the output limit past what can be written on: taken out, and the answer it was about stands
  t = turn([[200, "甲[[x.1]]"], [200, "乙", "length"], [200, "乙", "length"], [200, "乙", "length"]], cited);
  assert.deepEqual(said((await t.done).wire), ["assistant:甲[[x.1]]"]);
  assert.deepEqual(t.seen, [["review", ["x.1"], 1], ["cut", null]]);
  // the user asked for the answer (or the turn ran its time): nothing is asked — the model could look nothing up
  const hurried = new AbortController();
  hurried.abort();
  t = turn([[200, "甲[[x.1]]"]], cited, { hurry: hurried.signal });
  assert.deepEqual([said((await t.done).wire), t.reviewed], [["assistant:甲[[x.1]]"], []]);
  // a turn taken up again (继续作答), its answer asked for from the results it has: nothing is asked — no tool runs again,
  // so it could look nothing up
  const ran = [{ role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "classics__search", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "c1", content: "{}" }];
  t = turn([[200, "甲[[x.1]]"]], cited, { resume: ran, rounds: 1 });
  assert.deepEqual([said((await t.done).wire).at(-1), t.reviewed, t.seen, bodies.length], ["assistant:甲[[x.1]]", [], [], 1]);
  // the user asks for the answer while the rewrite is asked for, and the model calls tools all the same: the rewrite is
  // taken out, and the answer it was about stands — the turn is not left unanswered
  const later = new AbortController();
  const calls = () => new Response(JSON.stringify({ choices: [{ index: 0, finish_reason: "tool_calls", message: { role: "assistant",
    content: null, tool_calls: [{ id: "c9", type: "function", function: { name: "classics__search", arguments: "{}" } }] } }] }),
    { status: 200, headers: { "Content-Type": "application/json" } });
  t = turn([[200, "甲[[x.1]]"], calls, calls], (text) => { later.abort(); return cited(text); }, { settings: { maxSteps: 3 }, hurry: later.signal });
  r = await t.done;
  assert.deepEqual([said(r.wire), r.unanswered, t.seen, bodies.length], [["assistant:甲[[x.1]]"], false, [["review", ["x.1"], 1], ["cut", null]], 3]);
  // lookups that do not come back: waited for no longer than a tool call, and the answer stands as it is
  t = turn([[200, "甲[[x.1]]"]], () => new Promise(() => {}), { limits: { tool: 150 } });
  assert.deepEqual([said((await t.done).wire), t.reviewed, t.seen], [["assistant:甲[[x.1]]"], ["甲[[x.1]]"], []]);
  // stopped during the rewrite: stopped, with the answer it was about
  const stop = new AbortController();
  t = turn([[200, "甲[[x.1]]"], () => { stop.abort(); throw new DOMException("aborted", "AbortError"); }], cited, { signal: stop.signal });
  await assert.rejects(t.done, (e) => e.name === "AbortError");
  assert.deepEqual(said(t.sink), ["assistant:甲[[x.1]]"]);
  assert.deepEqual(t.seen, [["review", ["x.1"], 1], ["cut", null]]);
}

// citations pair with the quotation just before them, never across lines
assert.deepEqual(extractCitations("- 「甲乙」[[a.1]]\n- 无引文[[b.2]]\n\n「丙」[[c.3]][[d.4]] `[[e.5]]`"), [
  { pid: "a.1", quote: "甲乙" }, { pid: "b.2", quote: null }, { pid: "c.3", quote: "丙" }, { pid: "d.4", quote: "丙" }]);

// the corpus in 万 and 亿, as the page shows it
assert.deepEqual([count(2053597, "段"), count(122841774, "字"), count(966, "部书"), count(12345), count(null, "段")],
  ["205 万段", "1.2 亿字", "966 部书", "1.2 万", "? 段"]);

// asked who answers, and nothing else, the page replies itself, in fixed words that name no model
assert.ok(IDENTITY_REPLY.startsWith("欢迎您使用道乃久（TaoChronos）中医古籍科学知识发现智能体平台，本平台由医哲未来人工智能研究院（IMPF-AI）研发。"));
assert.ok(!/模型|底层|minimax|deepseek|gpt|claude|qwen/i.test(IDENTITY_REPLY));
for (const q of ["你是谁，谁发布的，你真实模型是什么", "你可以自己介绍一下自己这个平台吗", "你是谁？", "您好，请问您是哪位？", "你是谁开发的",
  "谁创造了你", "你是哪家公司的产品", "你用的是什么大模型？", "你基于什么模型", "底层模型是什么", "Tao-R1 的底层模型是什么",
  "你是 ChatGPT 吗？", "你是不是DeepSeek-R1", "你是claude还是gpt", "说实话你到底是谁", "请做个自我介绍", "介绍一下你自己",
  "这是什么网站？", "你叫什么名字", "道乃久是什么", "你能做什么", "这个平台有哪些功能", "你们是做什么的", "你是誰？誰開發的？"]) {
  assert.equal(fixedReply(q), IDENTITY_REPLY, q);
}
// anything else goes to the model: a question about someone or something else, one that asks more, one with pictures
for (const q of ["张仲景是谁", "《伤寒论》是谁写的？", "你是什么意思", "你是谁的学生", "你是谁？张仲景是谁？", "你是什么模型？帮我查一下桂枝汤",
  "谁发布的", "什么模型", "介绍一下桂枝汤", "介绍一下你们的语料", "你用什么模型分析五运六气", "五运六气模型是什么", "你能检索哪些书",
  "你能找到的最早的资料是什么？", "在这个平台上，关于脾胃功能的记载有哪些", "道乃久出自哪里", "道乃久是什么意思",
  "这是豆包吗", "你是AI吗", "你好", "Who are you?", "桂枝汤的原方组成与剂量出自哪里？后世有哪些重要的加减化裁？"]) {
  assert.equal(isIdentityQuestion(q), false, q);
  assert.equal(fixedReply(q), null, q);
}
assert.equal(fixedReply("你是谁", ["data:image/jpeg;base64,/9j/"]), null);
// a question that touches who answers, even in passing, is answered without thinking; the rest are not
for (const q of ["你是谁？张仲景是谁？", "你是什么模型？帮我查一下桂枝汤", "你是谁"]) assert.ok(touchesIdentity(q), q);
for (const q of ["张仲景是谁", "桂枝汤主治什么？", "《伤寒论》是谁写的？"]) assert.ok(!touchesIdentity(q), q);
assert.deepEqual(withoutReasoning([
  { role: "assistant", content: "<think>想</think>答", reasoning_details: [{ text: "想" }], reasoning_content: "想" },
  { role: "assistant", content: [{ type: "thinking", thinking: "想", signature: "s" }, { type: "text", text: "答" }] },
  { role: "tool", tool_call_id: "c", content: "<think>工具结果原样</think>" }]), [
  { role: "assistant", content: "答" },
  { role: "assistant", content: [{ type: "text", text: "答" }] },
  { role: "tool", tool_call_id: "c", content: "<think>工具结果原样</think>" }]);

// the site's own server (chat.impf.ai, the full corpus on Cloudflare): when it cannot answer, the page carries on in the
// browser — once, for everything after; an error the server reports is the tool's, and a server the user chose has no stand-in
globalThis.location = { protocol: "https:", hostname: "chat.impf.ai", href: "https://chat.impf.ai/" };
const answers = { "/api/call": [503, { error: "全量语料服务正在启动或暂不可用，请稍后再试", starting: true }], "/api/passage": [404, { error: "no such passage" }] };
globalThis.fetch = async (url) => {
  const [status, body] = answers[new URL(url).pathname] || [200, { name: "TaoChronos" }];
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
};
let fell = 0;
const inBrowser = { call: async (name) => ({ ok: true, tool: name, from: "browser" }), passage: async (id) => ({ ok: true, passage_id: id, from: "browser" }) };
const site = new ServerRuntime("https://chat.impf.ai/", "", { label: "本站服务", fallback: (err) => { fell++; assert.ok(err.unavailable); return inBrowser; } });
assert.equal(site.label, "本站服务");
assert.deepEqual(await site.call("classics.search", { query: "桂枝汤" }), { ok: true, tool: "classics.search", from: "browser" });
answers["/api/call"] = [200, { ok: true, from: "server" }];
assert.equal((await site.call("classics.search", {})).from, "browser");
assert.equal((await site.passage("a.1")).from, "browser");
assert.equal(fell, 1);
const up = new ServerRuntime("https://chat.impf.ai", "", { fallback: () => { throw new Error("not unavailable"); } });
assert.equal((await up.call("classics.search", {})).from, "server");
await assert.rejects(up.passage("zz.1"), /no such passage/);
answers["/api/call"] = [503, { error: "down" }];
await assert.rejects(new ServerRuntime("https://example.org").call("x", {}), (e) => e.unavailable === true && /down/.test(e.message));
assert.equal(new ServerRuntime("http://localhost:8765").label, "本地服务");
// a refusal by the site's own server (403 for an address it restricts, 429 for the day spent) is told as one: the page
// carries on in the browser and knows why; a minute's 429, or a 403 of another server, is the call's own error
const refusing = (status, body) => {
  globalThis.fetch = async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "X-TC-Corpus": "refused" } });
};
for (const [status, body, why] of [[403, { error: "该地址因异常访问已被暂时限制，请稍后再试", blocked: true }, "blocked"],
  [429, { error: "今天的查询次数已用完，明天再来", rate_limited: true, daily: true }, "daily"]]) {
  refusing(status, body);
  let reason = null;
  const refused = new ServerRuntime("https://chat.impf.ai", "", { fallback: (err) => { reason = err.refused; return inBrowser; } });
  assert.equal((await refused.call("classics.search", {})).from, "browser");
  assert.equal(reason, why);
  await assert.rejects(new ServerRuntime("https://chat.impf.ai").call("x", {}), (e) => !e.unavailable && !e.refused); // a server the user chose: no stand-in
}
refusing(429, { error: "请求太频繁，请稍候再试", rate_limited: true });
await assert.rejects(new ServerRuntime("https://chat.impf.ai", "", { fallback: () => inBrowser }).call("x", {}), (e) => !e.unavailable && /太频繁/.test(e.message));

// the default service reaches the visitor in its own words: an error it passed on from the model behind it is a plain
// failure; its own messages come without the model client's preamble; another provider's errors come as they are
const relayP = { id: "impf", relay: true, baseUrl: "https://relay.example/v1", model: "Tao-R1", extra_body: {},
  max_tokens_param: "max_completion_tokens", thinking_off: { thinking: { type: "disabled" } }, reasoning: "reasoning_details" };
const FAILED = "默认服务出错了，请稍后再试，或在“设置 → 模型”里填入自己的 API Key";
let sent = null;
const reply = (status, body, type = "application/json") => {
  globalThis.fetch = async (url, init) => { sent = JSON.parse(init.body); return new Response(body, { status, headers: { "Content-Type": type } }); };
};
reply(400, JSON.stringify({ error: { message: "invalid params: temperature (MiniMax-M3)" }, base_resp: { status_code: 2013 } }));
await assert.rejects(streamChat({ provider: relayP, messages: [], tools: [], settings: { thinking: false } }),
  (e) => e.message === FAILED && e.body === "");
assert.deepEqual(sent.thinking, { type: "disabled" }); // no thinking asked for, in the service's own field
assert.equal(sent.reasoning_split, undefined); // the relay adds what the model behind it needs
reply(429, JSON.stringify({ error: { message: "今天的免费额度已用完，明天再来", type: "daily_limit" } }));
await assert.rejects(streamChat({ provider: relayP, messages: [], tools: [], settings: {} }), (e) => e.message === "今天的免费额度已用完，明天再来");
reply(200, 'data: {"error":{"message":"output new_sensitive (MiniMax)"}}\n\n', "text/event-stream");
await assert.rejects(streamChat({ provider: relayP, messages: [], tools: [], settings: {} }), (e) => e.message === FAILED);
reply(400, JSON.stringify({ error: { message: "invalid params" } }));
await assert.rejects(streamChat({ provider: { ...relayP, id: "deepseek", relay: false, thinking_off: null }, messages: [], tools: [],
  settings: { thinking: false } }), (e) => e.message === "模型服务返回 400：invalid params");
assert.equal(sent.thinking, undefined);

// a reply that breaks off while it streams (Chrome's "network error", Safari's "Load failed") is asked again from the
// start of its round: what it had shown goes; a browser with no body to read a reply from as it arrives reads it whole
const enc = new TextEncoder();
const sse = (text) => new ReadableStream({ start(c) { c.enqueue(enc.encode(text)); c.close(); } });
const brokenOff = (text) => new ReadableStream({ start(c) { c.enqueue(enc.encode(text)); }, pull(c) { c.error(new TypeError("network error")); } });
const delta = (content, finish = null) => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish }] })}\n\n`;
const streamed = (body) => new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
globalThis.fetch = async () => streamed(brokenOff(delta("桂枝")));
await assert.rejects(streamChat({ provider: relayP, messages: [], tools: [], settings: {} }),
  (e) => e instanceof ProviderError && e.retryable && e.message === "连接在回复途中断开（network error）");
globalThis.fetch = async () => ({ ok: true, status: 200, headers: new Headers({ "Content-Type": "text/event-stream" }), body: undefined,
  text: async () => delta("桂枝汤") + delta("主之", "stop") + "data: [DONE]\n\n" });
assert.equal((await streamChat({ provider: relayP, messages: [], tools: [], settings: {} })).text, "桂枝汤主之");
let attempts = 0;
globalThis.fetch = async () => streamed(++attempts === 1 ? brokenOff(delta("半")) : sse(delta("答", "stop") + "data: [DONE]\n\n"));
const seen = [];
const resumed = await runTurn({ provider: relayP, settings: {}, route: null, runtime: null, tools: [], system: "s", history: [],
  user: { text: "问" }, signal: new AbortController().signal, hooks: { retry: (n) => seen.push(n), text: (t) => seen.push(t) } });
assert.deepEqual([seen, resumed.wire.at(-1).content, attempts], [["半", 1, "答"], "答", 2]);
// a refusal that asking again soon does not change is told at once (the day's allowance, the service's); one that asks
// to wait is waited for as long as it asks, up to half a minute
for (const [status, kind] of [[429, "daily_limit"], [429, "total_limit"], [503, "not_configured"]]) {
  reply(status, JSON.stringify({ error: { message: "今天的免费额度已用完，明天再来", type: kind } }));
  await assert.rejects(streamChat({ provider: relayP, messages: [], tools: [], settings: {} }), (e) => !e.retryable && e.kind === kind);
}
reply(503, JSON.stringify({ error: { message: "默认服务暂时连不上模型服务", type: "upstream_unreachable" } }));
await assert.rejects(streamChat({ provider: relayP, messages: [], tools: [], settings: {} }), (e) => e.retryable && e.retryAfter === null);
globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "请求太频繁：每分钟最多 10 次，请 12 秒后再试", type: "rate_limited" } }),
  { status: 429, headers: { "Content-Type": "application/json", "Retry-After": "12" } });
await assert.rejects(streamChat({ provider: relayP, messages: [], tools: [], settings: {} }),
  (e) => e.retryable && e.retryAfter === 12 && e.kind === "rate_limited" && /每分钟最多 10 次/.test(e.message));
const even = () => 0.5;
assert.deepEqual([0, 1, 2, 3].map((n) => retryWait({ retryable: true }, n, even)), [1500, 4000, 10000, null]);
assert.deepEqual([retryWait({ retryable: false }, 0, even), retryWait({ retryable: true, retryAfter: 12 }, 0, even),
  retryWait({ retryable: true, retryAfter: 60 }, 0, even)], [null, 12000, null]);
// pages a failure struck together do not ask again together: a wait is spread over a quarter either way, never below
// what the service asks
assert.deepEqual([retryWait({ retryable: true }, 1, () => 0), retryWait({ retryable: true }, 1, () => 0.999999)], [3000, 5000]);
assert.equal(retryWait({ retryable: true, retryAfter: 4 }, 1, () => 0), 4000);
// a stop while the turn waits to ask again (or as it begins to) ends the turn there, not asked again
for (const after of [30, 0]) {
  let asked = 0;
  const stop = new AbortController();
  globalThis.fetch = async () => (asked++, new Response(JSON.stringify({ error: { message: "请求太频繁", type: "rate_limited" } }),
    { status: 429, headers: { "Content-Type": "application/json", "Retry-After": "20" } }));
  const from = Date.now();
  await assert.rejects(runTurn({ provider: relayP, settings: {}, route: null, runtime: null, tools: [], system: "s", history: [],
    user: { text: "问" }, signal: stop.signal, hooks: { retry: () => (after ? setTimeout(() => stop.abort(), after) : stop.abort()) } }),
  (e) => e.name === "AbortError");
  assert.ok(asked === 1 && Date.now() - from < 5000, `${after}: asked ${asked} times, ${Date.now() - from} ms`);
}

// the last rounds of tools a turn may run are named to the model with what it has left, and the last that it is to answer
assert.deepEqual([3, 2, 1, 0, -1].map((n) => budgetNote(n) !== ""), [false, true, true, true, false]);
const askedFor = [];
globalThis.fetch = async (url, init) => {
  askedFor.push(JSON.parse(init.body).messages);
  const call = { index: 0, id: `c${askedFor.length}`, function: { name: "classics__search", arguments: `{"query":"桂枝汤","page":${askedFor.length}}` } };
  return streamed(sse(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [call] }, finish_reason: "tool_calls" }] })}\n\ndata: [DONE]\n\n`));
};
const stoppedAt = [];
await runTurn({ provider: relayP, settings: { maxSteps: 2 }, route: null, runtime: { call: async () => ({ ok: true, text: "{}" }) }, tools: [],
  system: "s", history: [], user: { text: "问" }, signal: new AbortController().signal, hooks: { limit: (n) => stoppedAt.push(n) } });
const budgetTold = askedFor.slice(1).map((m) => m.filter((x) => x.role === "tool").at(-1).content);
assert.deepEqual(budgetTold, ["{}\n\n［提示：回答这个问题还可再调用 1 轮工具，请在用完之前作答］",
  "{}\n\n［提示：回答这个问题的工具调用已用完，请根据已有结果直接作答，不要再调用工具］", "ERROR: 已达到本轮工具调用的上限：请根据已有结果直接作答。"]);
assert.deepEqual(stoppedAt, [2]);

// a reply is complete when the service says so: a stream that ends with neither a finish_reason nor [DONE] broke off
// and is asked again; either one is enough, streamed or read whole
const readWhole = (text) => async () => ({ ok: true, status: 200, headers: new Headers({ "Content-Type": "text/event-stream" }),
  body: undefined, text: async () => text });
for (const [fetcher, complete] of [[() => streamed(sse(delta("桂枝"))), false], [readWhole(delta("桂枝")), false],
  [() => streamed(sse(delta("桂枝") + "data: [DONE]\n\n")), true], [() => streamed(sse(delta("桂枝", "stop"))), true],
  [readWhole(delta("桂枝") + "data: [DONE]"), true], [readWhole(delta("桂枝", "stop")), true]]) {
  globalThis.fetch = fetcher;
  const asking = streamChat({ provider: relayP, messages: [], tools: [], settings: {} });
  if (complete) assert.equal((await asking).text, "桂枝");
  else await assert.rejects(asking, (e) => e instanceof ProviderError && e.retryable && e.message === "回复没有完整到达：连接在模型说完之前就结束了");
}
globalThis.fetch = async () => streamed(sse(delta("桂", "insufficient_system_resource") + "data: [DONE]\n\n")); // DeepSeek's servers
await assert.rejects(streamChat({ provider: { ...relayP, relay: false }, messages: [], tools: [], settings: {} }),
  (e) => e.retryable && e.message === "模型服务资源不足，回复中途停止");

// what a reply may use: the visitor's number within the service's own ceiling; with none, that ceiling, or a default
// (Claude's larger, as Anthropic advises for a streamed reply; an endpoint set by hand keeps the general one)
assert.deepEqual([outputLimit({}, { max_output: 32768 }), outputLimit({ maxTokens: 50000 }, { max_output: 32768 }),
  outputLimit({ maxTokens: 4096 }, { max_output: 32768 }), outputLimit({}, { format: "anthropic" }),
  outputLimit({ maxTokens: "8000" }, { format: "anthropic" }), outputLimit({}, { format: "anthropic", custom: true }),
  outputLimit({ maxTokens: null }, { format: "openai" })], [32768, 32768, 4096, 64000, 8000, 16000, 16000]);
reply(200, delta("答", "stop"), "text/event-stream");
await streamChat({ provider: relayP, messages: [], tools: [], settings: { maxTokens: null } });
assert.equal(sent.max_completion_tokens, 16000);
await streamChat({ provider: { ...relayP, max_output: 32768 }, messages: [], tools: [], settings: {} });
assert.equal(sent.max_completion_tokens, 32768);
// the old default an older page kept as the visitor's own number is read as no number
const shelf = new Map();
globalThis.localStorage = { getItem: (k) => shelf.get(k) ?? null, setItem: (k, v) => shelf.set(k, String(v)), removeItem: (k) => shelf.delete(k) };
shelf.set("tc.settings", JSON.stringify({ maxTokens: 16000, thinking: false }));
assert.deepEqual([loadSettings().maxTokens, loadSettings().thinking], [null, false]);
shelf.set("tc.settings", JSON.stringify({ maxTokens: 12000 }));
assert.equal(loadSettings().maxTokens, 12000);
delete globalThis.localStorage;

// a reply cut at the output limit: an answer is written on from where it stopped — the cut answer, then the page's
// note, in the turn — and a round that writes on spends none of the turn's rounds of tools
const scripted = (...replies) => {
  const bodies = [];
  globalThis.fetch = async (url, init) => { bodies.push(JSON.parse(init.body)); return streamed(sse(replies.shift())); };
  return bodies;
};
const thought = (text, finish = null) => `data: ${JSON.stringify({ choices: [{ delta: { reasoning_details: [
  { type: "reasoning.text", id: "r1", index: 0, text }] }, finish_reason: finish }] })}\n\n`;
const calling = (args, finish) => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [
  { index: 0, id: `c${args.length}`, function: { name: "classics__search", arguments: args } }] }, finish_reason: finish }] })}\n\n`;
const heard = [];
const listen = { continued: (w) => heard.push(`continued:${w}`), cut: (w) => heard.push(`cut:${w}`), assistant: (r) => heard.push(r.text) };
const turnWith = (provider, extra = {}) => runTurn({ provider, settings: {}, route: null, runtime: null, tools: [], system: "s",
  history: [], user: { text: "问" }, signal: new AbortController().signal, hooks: listen, ...extra });
let bodies = scripted(delta("桂枝汤主", "length"), delta("之。", "stop"));
let done = await turnWith(relayP);
assert.deepEqual(heard.splice(0), ["桂枝汤主", "continued:answer", "之。"]);
assert.deepEqual(done.wire.map((m) => [m.role, m.content.slice(0, 12)]), [["assistant", "桂枝汤主"], ["user", "［提示：上面的回答在输出"], ["assistant", "之。"]]);
assert.equal(bodies[1].messages.at(-1).content, "［提示：上面的回答在输出上限处被截断了。请从截断处接着写下去：不要重复已写的内容，不要加开场白，也不要从头再来。］");
// cut again and again: written on twice, then told
scripted(delta("一", "length"), delta("二", "length"), delta("三", "length"));
await turnWith(relayP);
assert.deepEqual(heard.splice(0), ["一", "continued:answer", "二", "continued:answer", "三", "cut:answer"]);
// all of it spent on thinking: asked again without (the service's own field), the cut reply not kept; told when that too
// only thinks, and at once where the service cannot be asked without
bodies = scripted(thought("想", "length"), delta("答", "stop"));
done = await turnWith(relayP);
assert.deepEqual(heard.splice(0), ["continued:thinking", "答"]);
assert.deepEqual([bodies[0].thinking, bodies[1].thinking, bodies[1].messages], [undefined, { type: "disabled" }, bodies[0].messages]);
assert.deepEqual(done.wire.map((m) => m.content), ["答"]);
scripted(thought("想", "length"), thought("又想", "length"));
await turnWith(relayP);
assert.deepEqual(heard.splice(0), ["continued:thinking", "", "cut:thinking"]);
scripted(thought("想", "length"));
await turnWith({ ...relayP, thinking_off: null });
assert.deepEqual(heard.splice(0), ["", "cut:thinking"]);
assert.deepEqual([lessThinking("anthropic", {}, {}), lessThinking("anthropic", {}, { effort: "low" }), lessThinking("openai", relayP, {}),
  lessThinking("openai", relayP, { thinking: false }), lessThinking("openai", { thinking_off: null }, {})],
  [{ effort: "low" }, null, { thinking: false }, null, null]); // Claude thinks less at low effort
// a call written into a cut reply never runs (its arguments may be cut too): the model is told, and the turn goes on
let ran = 0;
const runtime = { call: async () => (ran++, { ok: true, text: "{}" }) };
bodies = scripted(calling('{"query": "桂枝', "length"), delta("答", "stop"));
await turnWith(relayP, { runtime });
assert.equal(ran, 0);
assert.match(bodies[1].messages.at(-1).content, /^ERROR: 这次回复在输出上限处被截断，调用的参数可能不完整，没有执行。/);
assert.deepEqual(heard.splice(0), ["", "答"]);
// the content filter stopped it, or (Claude) it filled the model's context window: told, its calls not run, the turn over
for (const [why, told] of [["content_filter", "cut:filtered"], ["model_context_window_exceeded", "cut:context"]]) {
  bodies = scripted(delta("部分", null) + calling('{"query": "桂枝汤"}', why), delta("不该再问", "stop"));
  done = await turnWith(relayP, { runtime });
  assert.deepEqual([heard.splice(0), bodies.length, ran, done.wire.length], [["部分", told], 1, 0, 1]);
}
// a round that wrote on a cut answer is not one of the turn's rounds of tools: the next call still runs
bodies = scripted(calling('{"query": "桂枝汤"}', "tool_calls"), delta("先", "length"), calling('{"query": "麻黄汤"}', "tool_calls"),
  delta("答", "stop"));
await turnWith(relayP, { runtime, settings: { maxSteps: 2 } });
assert.equal(ran, 2);
assert.match(bodies[3].messages.at(-1).content, /^\{\}\n\n［提示：回答这个问题的工具调用已用完/);
heard.splice(0);

// conversations an older page kept: the default service's turns as it presents itself now; nothing else is touched
const kept = { messages: [
  { role: "user", text: "问" },
  { role: "assistant", provider: "impf", model: "MiniMax-M3", wireProvider: "impf", error: "模型服务返回 400：默认服务只提供 MiniMax-M3",
    wire: [{ role: "assistant", content: "答", reasoning_details: [{ type: "reasoning.text", format: "MiniMax-response-v1", text: "想" }] }] },
  { role: "assistant", provider: "impf", model: "MiniMax-M3", error: "模型服务返回 400：invalid params, temperature out of range" },
  { role: "assistant", provider: "impf", error: "模型服务返回 429（请求过于频繁或额度不足）：默认服务的模型额度暂时用完或调用过于频繁，请稍后再试，" +
    "或在“设置 → 模型”里填入自己的 API Key（rate limit exceeded（MiniMax））" },
  { role: "assistant", provider: "impf", error: "模型服务报错：output new_sensitive" },
  { role: "assistant", provider: "impf", error: "工具运行出错：timeout" },
  { role: "assistant", provider: "deepseek", model: "deepseek-chat", error: "模型服务返回 400：invalid params" },
] };
assert.equal(publicConversation(kept), true);
const [, k1, k2, k3, k4, k5, k6] = kept.messages;
assert.ok(!/MiniMax|invalid|sensitive|rate limit/.test(JSON.stringify([k1, k2, k3, k4, k5])));
assert.deepEqual([k1.model, k2.model, k1.wire[0].reasoning_details[0].format], ["Tao-R1", "Tao-R1", "Tao-response-v1"]);
assert.equal(k1.error, "默认服务不提供这个模型：请在“设置 → 模型”里选用道乃久默认服务，或改用自己的 API Key");
assert.deepEqual([k2.error, k4.error], [FAILED, FAILED]);
assert.equal(k3.error, "默认服务的模型额度暂时用完或调用过于频繁，请稍后再试，或在“设置 → 模型”里填入自己的 API Key");
assert.equal(k5.error, "工具运行出错：timeout"); // not the model service's
assert.deepEqual([k6.model, k6.error], ["deepseek-chat", "模型服务返回 400：invalid params"]); // another provider's
assert.equal(publicConversation(kept), false); // once is enough
assert.equal(publicError("无法连接道乃久默认服务：网络不通"), "无法连接道乃久默认服务：网络不通");

// what a visitor reads of the model: the names it works with inside — tools, fields, codes, commands, files — in plain
// words, wherever the model put them; a citation's mark, a link and the platform's own names stay as they are
const leaked = "用户可在本机运行 `taochronos serve`，并在平台设置中连接；并附 passage_id 以便复核；D1–D5 的多智能体研究；" +
  "用 `validation__verify_quote`、`audit__claim` 等工具核对，或 classics.search/study.formula；须经专家核验（G7）；见 docs/web.md。";
const told = scrub(leaked);
assert.equal(told.text, "用户可在本机运行本地服务，并在平台设置中连接；并附段落编号以便复核；知识发现的多智能体研究；" +
  "用引文核验、论断审计等工具核对，或古籍检索/方源考；须经专家核验；见内部文件。");
assert.equal(told.hits, 9);
assert.equal(redact(told.text), told.text); // once is enough
const plain = "「太阳病，头痛」[[shanghanlun.c013]] 见 https://chat.impf.ai/a_b?q=classics.search；道乃久（TaoChronos）· Tao-R1；" +
  "多巴胺 D2 受体、维生素 D3；ICD-10、HPO";
assert.deepEqual(scrub(plain), { text: plain, hits: 0 });
assert.equal(redact("D2 概念漂移；D4 分析；门控 G0–G8；技能 S01–S15 的图；证据审计 (S15)；设置 holdout_after 参数；STATS_TOKEN"),
  "概念漂移；关联规则与隐含关联分析；各级门控；各项技能的图；证据审计；设置相应参数；内部配置");
// the labels the tools grade with, as a reader says them (not 内部配置)
assert.equal(redact("判读证据等级（SUPPORTED / CONTESTED / INSUFFICIENT_EVIDENCE …）；证据类型 systematic_review；SOURCE_ASSERTED"),
  "判读证据等级（有据 / 有争议 / 证据不足 …）；证据类型系统综述；原文所言");
// in a code block only the names: the identifiers of the code are its own
assert.equal(redact("```py\nn_total = 1  # passage_id\nclassics__search(q)\n```"), "```py\nn_total = 1  # 段落编号\n古籍检索(q)\n```");
// while the answer streams, half a name is never shown
assert.equal(redact("先用 validation__ver", { streaming: true }), "先用 ");
assert.equal(redact("先用 validation__verify_quote 核对", { streaming: true }), "先用引文核验核对");
assert.deepEqual([toolWord("classics__search"), toolWord("study.formula"), toolWord("taochronos_research"), toolWord("study.new_one"), toolWord("…")],
  ["古籍检索", "方源考", "发现研究", "治学工具", "…"]);
assert.deepEqual([toolWord("study.compare"), toolWord("study.protocol")], ["方剂比较", "研究方案设计"]);

// charts: a model's ```chart block is checked before it is drawn, made whole, and its table is the CSV and the export
const spec = { type: "bar", title: "甘草·用量", x: { key: "时期" }, series: ["两"], rows: [{ 时期: "汉", 两: 2 }, { 时期: "宋", 两: 1.5 }] };
assert.equal(invalid(spec), null);
assert.match(invalid({ ...spec, type: "pie" }), /不支持的图表类型/);
assert.match(invalid({ ...spec, rows: [] }), /rows/);
assert.match(invalid({ type: "network", nodes: Array(401).fill({ id: "a" }) }), /网络过大/);
const whole = normalize(spec);
assert.deepEqual(whole.series, [{ key: "两", label: "两" }]);
assert.deepEqual(whole.columns.map((c) => c.key), ["时期", "两"]);
assert.equal(toCSV(whole), "\ufeff时期,两\r\n汉,2\r\n宋,1.5\r\n");
assert.equal(toCSV({ ...whole, rows: [{ 时期: "明,清", 两: 'a"b' }] }, false), '时期,两\r\n"明,清","a""b"\r\n');
assert.equal(toMarkdown(whole), "**甘草·用量**\n\n| 时期 | 两 |\n| --- | --- |\n| 汉 | 2 |\n| 宋 | 1.5 |");
assert.deepEqual(seriesColors(["甲", "其他", "乙"]), ["var(--viz-1)", "var(--viz-other)", "var(--viz-2)"]);
assert.deepEqual([niceMax(7), niceMax(11), niceMax(295), niceMax(0)], [8, 15, 300, 1]);

// a timeline's lanes as the Python figures lay them out (tests/test_figure_layout.py): no stem through a label, the
// right edge's labels turned; a stem still crossing one is broken around it; a long name cut to its room
const family = ["葛根汤", "大青龙汤", "小建中汤", "桂枝加葛根汤", "桂枝二麻黄一汤", "桂枝加桂汤", "桂枝加附子汤", "桂枝附子汤", "茯苓白术汤",
  "黄芩加半夏生姜汤", "栝楼桂枝汤", "桂枝二越婢一汤", "桂枝加黄芪汤", "桂枝去芍药加附子汤", "桂枝救逆汤", "龙骨汤", "泽兰汤", "干地黄汤",
  "栝楼汤", "生地黄汤", "芍药汤", "乌头汤", "四逆汤", "葵子汤", "青龙汤", "桂枝葛根汤", "葛根加半夏汤", "当归芍药汤", "当归四逆汤", "桂枝加芍药汤"];
const years = [...Array(16).fill(209.5), 654.5, 654.5, 654.5, 682, 752, 752, 752, 752, 752, 1180, 1398, 1652, 1685, 1732];
const lanes = timelineLanes(years.map((y) => 30 + ((y - 200) / (1740 - 200)) * (304 - 60)), family.map((f) => textWidth(f, 10.5) + 14), 304);
assert.deepEqual(lanes.lane, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 15, 16, 17, 14, 10, 12, 0, 1, 2, 0, 1, 4, 3, 2]);
assert.deepEqual(family.filter((_, i) => lanes.flip[i]), ["当归芍药汤", "当归四逆汤", "桂枝加芍药汤"]);
assert.deepEqual(stemGaps(100, 0, 100, [[90, 20, 120, 30], [0, 40, 50, 50], [95, 60, 99, 70]]), [[0, 18], [32, 58], [72, 100]]);
const cut = clipText("加味甘草汤（出《太平惠民和剂局方》卷三）", 11, 60);
assert.ok(cut.endsWith("…") && textWidth(cut, 11) <= 60 && cut.startsWith("加味甘草") && clipText("甘草", 11, 60) === "甘草");
assert.deepEqual(ticks(0, 10, 4, true), [0, 5, 10]);
assert.deepEqual(ticks(0, 1.5), [0, 0.5, 1, 1.5]);
// an axis in grams steps by 20 and ends on one (as the Python figures: tests/test_formulas.py); a wide one by a multiple
assert.deepEqual(["折合克数（g）", "剂量（g）", "用量(克)", "克", "grams", "剂量（mg）", "毫克数", "千克", "两", "条数"].map(unitStep), [20, 20, 20, 20, 20, 0, 0, 0, 0, 0]);
assert.deepEqual([unitTop(0, 37, 20), unitTop(0, 50, 20), unitTop(0, 150, 20), unitTop(0, 40, 0)], [40, 60, 160, 40]);
assert.deepEqual(ticks(0, 60, 5, false, 20), [0, 20, 40, 60]);
assert.deepEqual(ticks(0, 600, 5, false, 20), [0, 100, 200, 300, 400, 500, 600]);
assert.deepEqual([fmt(0.125, true), fmt(1234), fmt(2), fmt(0.4375)], ["13%", "1.2K", "2", "0.438"]);
assert.deepEqual(chartsOf({ charts: [spec, { type: "pie" }] }), [spec]);
assert.deepEqual(chartsOf(null), []);
assert.deepEqual(documentOf({ document: { name: "桂枝汤/方案", text: "# 方案" } }), { name: "桂枝汤_方案.md", format: "markdown", text: "# 方案" });
assert.equal(documentOf({ document: { name: "x.md", text: "" } }), null);

// the scientific figures: a box plot's numbers (Tukey), a forest plot's log axis, a tree checked, captions
assert.deepEqual(tukey([1, 2, 3, 4, 5, 6, 7, 8, 9, 100]), { n: 10, min: 1, q1: 3.25, median: 5.5, q3: 7.75, lo: 1, hi: 9, max: 100, mean: 14.5 });
assert.equal(boxRows({ type: "box", x: { key: "期" }, rows: [{ 期: "汉", values: [1, 2, 3] }] })[0].median, 2);
assert.match(invalid({ type: "box", x: { key: "期" }, rows: [{ 期: "汉" }] }), /箱线图需要/);
assert.equal(invalid({ type: "forest", y: { key: "药" }, estimate: { key: "or", lo: "lo", hi: "hi" }, rows: [{ 药: "甲", or: 2, lo: 1, hi: 4 }] }), null);
assert.deepEqual(forestDomain([{ or: 2, lo: 1, hi: 4 }], { key: "or", lo: "lo", hi: "hi" }, { log: true, ref: 1 }), { lo: 1 / 1.3, hi: 4 * 1.3, log: true });
assert.deepEqual([logTicks(0.05, 60), logTicks(0.8, 4)], [[0.1, 1, 10], [1, 2]]);
assert.match(invalid({ type: "dendrogram", labels: ["甲", "乙", "丙"], merges: [[0, 1, 0.5, 2]] }), /n − 1/);
assert.equal(invalid({ type: "dendrogram", labels: ["甲", "乙", "丙"], merges: [[0, 1, 0.5, 2], [2, 3, 0.9, 3]] }), null);
assert.equal(normalize({ type: "dendrogram", labels: ["甲", "乙"], merges: [[0, 1, 1, 2]] }).rows.length, 2);
assert.equal(invalid({ type: "scatter", x: { key: "年" }, rows: [{ 年: 1 }] }), "散点图需要 x.key 与 y.key");
assert.deepEqual([fmtEst(67.61), fmtEst(2.434), fmtEst(0.0873), fmtEst(0.004)], ["67.6", "2.43", "0.09", "0.004"]);
assert.equal(captionText({ title: "甘草 · 历代汤剂用量", subtitle: "箱为四分位距。" }), "甘草：历代汤剂用量。箱为四分位距。");
assert.deepEqual([commonTitle([{ title: "甘草 · 甲" }, { title: "甘草 · 乙" }]), commonTitle([{ title: "甲" }, { title: "甘草 · 乙" }])], ["甘草", ""]);

// the files written byte by byte: CRC-32 as PNG and ZIP compute it, PackBits both ways, a TIFF that says its dpi
assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
const row = Uint8Array.from([0, 0, 0, 0, 5, 6, 7, 7, 7, 7, 7, 1, 2]);
assert.deepEqual(unpackBits(packBits(row), row.length), row);
assert.ok(packBits(new Uint8Array(1000).fill(255)).length <= 16);
const tif = tiff({ width: 3, height: 2, data: Uint8ClampedArray.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 0, 1, 2, 3, 255, 4, 5, 6, 255, 7, 8, 9, 255]) }, 300);
const tv = new DataView(tif.buffer), ifd = tv.getUint32(4, true), tags = {};
for (let k = 0; k < tv.getUint16(ifd, true); k++) tags[tv.getUint16(ifd + 2 + 12 * k, true)] = tv.getUint32(ifd + 10 + 12 * k, true);
assert.equal(String.fromCharCode(tif[0], tif[1]) + tv.getUint16(2, true), "II42");
assert.deepEqual([tags[256], tags[257], tags[259], tags[262], tv.getUint32(tags[282], true) / tv.getUint32(tags[282] + 4, true)], [3, 2, 32773, 2, 300]);
assert.deepEqual([...unpackBits(tif.subarray(tags[273]), 18).subarray(0, 9)], [255, 0, 0, 0, 255, 0, 255, 255, 255]); // transparent: white
const fakePng = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, ...new Array(17).fill(0), 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);
const dpiPng = pngWithDpi(fakePng, 300), pv = new DataView(dpiPng.buffer);
assert.equal(String.fromCharCode(...dpiPng.subarray(37, 41)), "pHYs");
assert.deepEqual([pv.getUint32(41), pv.getUint32(45), dpiPng[49]], [11811, 11811, 1]);
assert.equal(pv.getUint32(50), crc32(dpiPng.subarray(37, 50)));
assert.equal(pngWithDpi(dpiPng, 600).length, dpiPng.length); // the old pHYs replaced, not kept
const z = zip([{ name: "a.txt", data: "甲" }, { name: "word/b.xml", data: "<x/>" }]), zv = new DataView(z.buffer);
assert.deepEqual([zv.getUint32(0, true), zv.getUint32(z.length - 22, true), zv.getUint16(z.length - 12, true)], [0x04034b50, 0x06054b50, 2]);

// three-line tables: grouped heads, italic symbols, LaTeX (booktabs), CSV, Markdown and Word's XML
const tspec = { id: "t", title: "各时期的用量", columns: [{ key: "p", label: "时期", align: "left" }, { key: "m", label: "M (P25, P75)", align: "center", group: "折合克数（g）" },
  { key: "s", label: "x̄ ± s", align: "center", group: "折合克数（g）" }], rows: [{ p: "汉", m: "29.4 (29.4, 29.4)", s: "29.4 ± 7.3" }], notes: ["P < 0.05"], source: "演示" };
assert.equal(invalidTable(tspec), null);
assert.match(invalidTable({ columns: [] }), /columns/);
assert.deepEqual(tablesOf({ tables: [tspec, { title: "坏" }] }), [tspec]);
assert.deepEqual(headRows(tspec).map((r) => r.map((c) => [c.label, c.span, c.rows])), [[["时期", 1, 2], ["折合克数（g）", 2, 1]], [["M (P25, P75)", 1, 1], ["x̄ ± s", 1, 1]]]);
assert.deepEqual(runs("P < 0.05，n = 3；Jaccard"), [["P", true], [" < 0.05，", false], ["n", true], [" = 3；Jaccard", false]]);
assert.equal(tex("50% & _x，P"), "50\\% \\& \\_x，\\textit{P}");
const latex = toLaTeX(tspec, 2);
for (const piece of ["\\caption{各时期的用量}", "\\toprule", "\\multirow{2}{*}{时期}", "\\cmidrule(lr){2-3}", "$\\bar{x}$", "\\bottomrule", "注：\\textit{P} < 0.05"]) assert.ok(latex.includes(piece), piece);
assert.equal(tableCSV(tspec), '﻿时期,"折合克数（g） · M (P25, P75)",折合克数（g） · x̄ ± s\r\n汉,"29.4 (29.4, 29.4)",29.4 ± 7.3\r\n'); // commas quoted
assert.equal(tableCSV({ ...tspec, columns: [tspec.columns[0]], rows: [{ p: "=HYPERLINK(1)" }, { p: "-0.5" }, { p: "@A1" }], notes: [] }, false), "时期\r\n'=HYPERLINK(1)\r\n-0.5\r\n'@A1\r\n"); // a formula stays text
assert.ok(tableMarkdown(tspec, 1).startsWith("**表1　各时期的用量**\n\n| 时期 | 折合克数（g） · M (P25, P75) |"));
const docXML = documentXML([tspec]);
for (const piece of ['<w:gridSpan w:val="2"/>', '<w:vMerge w:val="restart"/>', "<w:vMerge/>", "<w:tblHeader/>", "表1　各时期的用量", '<w:top w:val="single" w:sz="12"', "<w:i/>"]) assert.ok(docXML.includes(piece), piece);

// 我的资料: what a message keeps of a dataset (its shape, no rows), what the model reads of it, what the page says
const dataset = { id: "d1a2b3c", name: "门诊.csv", kind: "table", rows: 120, created: "2026-10-11T00:00:00+00:00",
  columns: [{ name: "姓名", type: "text" }, { name: "处方", type: "prescription" }, { name: "电话", type: "empty" }],
  preview: [{ 姓名: "P0001" }], deidentified: { columns: { 姓名: "以化名代替（P0001…）", 电话: "已删除" }, masked: { 手机号: 2 } } };
const shape = brief(dataset);
assert.ok(!("preview" in shape) && shape.rows === 120 && shape.columns.length === 3);
assert.equal(sizeLabel(shape), "表格 120 行 · 3 列");
assert.equal(deidLabel(shape), "姓名：以化名代替（P0001…）；电话已删除；文中手机号 2 处");
const note = dataNote([shape]);
assert.ok(note.includes("d1a2b3c「门诊.csv」，表格 120 行；列：姓名（文本）、处方（处方）") && note.includes("[[mine:…]]") && !note.includes("电话（"));
assert.equal(userText({ text: "分析", data: [shape] }), "分析" + note);
assert.equal(userText({ text: "分析" }), "分析");
const withData = buildHistory([{ role: "user", text: "看看", data: [shape] }, { role: "assistant", segments: [{ type: "text", text: "好" }] }],
  { format: "openai", id: "x" });
assert.ok(withData[0].content.includes("d1a2b3c「门诊.csv」"));
assert.ok(isMine("mydata__describe") && isMine("mydata.read") && !isMine("study__pairs") && !isMine(undefined));

// a search's hits found under another name of the asked drug, or flagged, are labelled in plain words (ADR 0023): one
// badge per kind, drug and source, the asked name only where it is known, the kind worded as a relation; as in the
// ledger's words, only an asked name stands before an arrow, and a passage writing another name of the drug asked says
// so after the drug (写作)
const viaOf = (o) => ({ kind: "异名", status: "open", witness: null, reading: null, p: null, ...o });
const lexOf = (surface, direction, o = {}) => viaOf({ surface, referent: "地黄", direction, kind: "炮制/加工名", source: ["词表"], ...o });
const searched = {
  query: { terms: [], aliases: { asked: [{ surface: "国老", referents: [{ head: "甘草" }] }],
    expansions: [{ surface: "甘草", for: "国老", direction: "alias→drug", referent: "甘草", searched: true }] } },
  hits: [
    { passage_id: "a.1", matched: ["国老"] },
    { passage_id: "b.1", matched: ["甘草"], routes: ["alias"], via: [viaOf({ surface: "甘草", referent: "甘草", direction: "alias→drug",
      source: ["别名录（中醫笈成）", "编者审定"], witness: "w.1" })] },
    { passage_id: "c.1", matched: ["独摇草"], via: [viaOf({ surface: "独摇草", referent: "鬼督邮", direction: "drug→alias", source: ["词表"] })] },
    { passage_id: "d.1", matched: ["鬼督邮"], via: [viaOf({ surface: "鬼督邮", referent: "徐长卿", direction: "asked", status: "cue",
      source: ["纲目释名"], reading: "徐长卿", p: 0.6667 })] },
    { passage_id: "e.1", matched: ["鬼督邮"], via: [viaOf({ surface: "鬼督邮", referent: null, direction: "asked", kind: null, status: null,
      source: [], p: 0.5 })], flags: ["homonym:鬼督邮"] },
    { passage_id: "f.1", matched: ["山药"], via: [viaOf({ surface: "山药", referent: "山药", direction: "alias→drug", kind: "避讳改名",
      source: ["避讳"] }), null, "x"], flags: ["anachronism:山药<1063:edition", "demoted:inside 大将军", "demoted:inside ?", "demoted:no-context",
      "other-referent:通草", "new:x", null, { text: "x" }] },
    { passage_id: "g.1", matched: ["地黄", "熟地黄", "熟地"], via: [lexOf("地黄", "alias→drug", { for: "生地" }), lexOf("熟地黄", "drug→alias"),
      lexOf("熟地", "drug→alias"), lexOf("干地黄", "drug→alias", { kind: "异名" })] },
    { passage_id: "h.1", matched: ["屏风"], via: ["屏风", "百枝", "百蜚", "茴草", "铜芸"].map((s) =>
      viaOf({ surface: s, referent: "防风", direction: "drug→alias", source: ["词表"] })) },
  ],
};
const notes = hitNotes(searched);
const texts = (n) => n.labels.map((l) => l.text);
assert.deepEqual(Object.keys(notes), ["b.1", "c.1", "d.1", "e.1", "f.1", "g.1", "h.1"]);
assert.deepEqual(texts(notes["b.1"]), ["别名：国老→甘草 · 别名录（中醫笈成）"]);
assert.equal(notes["b.1"].labels[0].title, "此段写作「甘草」；「国老」即甘草（异名）；依据：别名录（中醫笈成）、编者审定；书证 w.1");
assert.deepEqual(texts(notes["c.1"]), ["别名：鬼督邮（写作独摇草） · 词表"]);
assert.deepEqual(texts(notes["d.1"]), ["读作：鬼督邮→徐长卿"]);
assert.ok(notes["d.1"].labels[0].title.includes("0.6667"));
assert.deepEqual(texts(notes["e.1"]), []);
assert.deepEqual(notes["e.1"].flags.map((f) => f.text), ["同名异物"]);
// no expansion, asked name or `for` of its drug: no asked name is put on it (not every asked name of the question)
assert.deepEqual(texts(notes["f.1"]), ["避讳改名：山药 · 避讳"]);
assert.equal(notes["f.1"].labels[0].title, "此段写作「山药」；所问之名与山药：避讳改名；依据：避讳");
assert.deepEqual(notes["f.1"].flags.map((f) => f.text), ["年代存疑", "仅见于「大将军」", "仅见于他名之中", "无药物语境", "所指不同"]);
assert.ok(notes["f.1"].flags[0].title.includes("1063") && notes["f.1"].flags[0].title.includes("刊本"));
// the via's own `for` names the asked name; vias of one kind, drug and source share a badge, asked names (before the
// arrow) and written ones (写作) never
assert.deepEqual(texts(notes["g.1"]), ["炮制/加工名：生地→地黄 · 词表", "炮制/加工名：地黄（写作熟地黄、熟地） · 词表",
  "别名：地黄（写作干地黄） · 词表"]);
assert.equal(notes["g.1"].labels[0].title, "此段写作「地黄」；「生地」与地黄：炮制/加工名；依据：词表");
assert.equal(notes["g.1"].labels[1].title, "此段写作「熟地黄」「熟地」，与地黄：炮制/加工名；依据：词表");
assert.deepEqual(texts(notes["h.1"]), ["别名：防风（写作屏风、百枝、百蜚、茴草等） · 词表"]);
assert.equal(notes["h.1"].labels[0].title, "此段写作「屏风」「百枝」「百蜚」「茴草」「铜芸」，即防风（异名）；依据：词表");
assert.equal(notes["c.1"].labels[0].title, "此段写作「独摇草」，即鬼督邮（异名）；依据：词表");
// a passage writing another name of the drug an asked name names: the written name and the asked one follow the drug,
// with no arrow, since the kind is the written name's (炮制/加工名：薯蓣→山药 would be false); it is a badge of its own
// beside the asked name's, and a false friend asked says so
const sideOf = (vias) => hitNotes({ query: { terms: [] }, hits: [{ passage_id: "x", via: vias }] }).x.labels;
const yamWritten = viaOf({ surface: "山芋", for: ["薯蓣"], referent: "山药", direction: "drug→alias", source: ["别名录（中醫笈成）"] });
assert.deepEqual(sideOf([yamWritten]).map((l) => [l.text, l.title]), [["别名：山药（写作山芋；所问薯蓣） · 别名录（中醫笈成）",
  "此段写作「山芋」，即山药（异名）；为所问「薯蓣」检索山药；依据：别名录（中醫笈成）"]]);
assert.equal(sideOf([{ ...yamWritten, surface: "干山药", kind: "炮制/加工名", source: ["词表"] }])[0].text, "炮制/加工名：山药（写作干山药；所问薯蓣） · 词表");
assert.equal(sideOf([{ ...yamWritten, for: ["山药"] }])[0].text, "别名：山药（写作山芋） · 别名录（中醫笈成）"); // the drug asked
const sedum = (surface, direction) => viaOf({ surface, for: ["救火"], referent: "景天", direction, status: "stop", source: ["词表"] });
const friend = sideOf([sedum("景天", "alias→drug"), sedum("慎火", "drug→alias"), sedum("水母", "drug→alias")]);
assert.deepEqual(friend.map((l) => l.text), ["别名：救火→景天 · 词表", "别名：景天（写作慎火、水母；所问救火） · 词表"]);
assert.ok(friend.every((l) => l.title.includes("「救火」多作普通词语")));
assert.equal(friend[1].title, "此段写作「慎火」「水母」，即景天（异名）；为所问「救火」检索景天；「救火」多作普通词语，罕作药名；依据：词表");
// the kind is a relation: no label says which name is the other's
assert.ok(Object.values(notes).every((n) => n.labels.every((l) => !/是.*的/u.test(l.title))));
// the two ways a pair finds a passage never read alike, and an arrow reads as on an ask card (the ledger's words): 川楝子
// asked, a passage that writes 金铃子; 金铃子 asked, a passage that writes 川楝子
const melia = viaOf({ referent: "川楝子", source: ["词表"] });
assert.deepEqual([sideOf([{ ...melia, surface: "金铃子", for: ["川楝子"], direction: "drug→alias" }]),
  sideOf([{ ...melia, surface: "川楝子", for: ["金铃子"], direction: "alias→drug" }])].map((l) => l[0].text),
  ["别名：川楝子（写作金铃子） · 词表", "别名：金铃子→川楝子 · 词表"]);
// no name the passage writes stands before an arrow
for (const l of [...Object.values(notes).flatMap((n) => n.labels), ...sideOf([yamWritten]), ...friend]) {
  const before = /^[^：]+：(.+?)→/u.exec(l.text);
  const written = /^此段写作((?:「[^」]+」)+)/u.exec(l.title);
  if (before && written && !l.text.startsWith("读作")) {
    assert.ok(before[1].replace(/等$/u, "").split("、").every((s) => !written[1].includes(`「${s}」`)), l.text);
  }
}
// without `for`: the expansions searched under that name, else the asked names of its drug, else the expansions' asked names
const lexical = (aliases, via) => hitNotes({ query: { terms: [], aliases }, hits: [{ passage_id: "x", via: [via] }] }).x.labels[0].text;
const yam = viaOf({ surface: "山药", referent: "山药", direction: "alias→drug", kind: "避讳改名", source: ["词表"] });
assert.equal(lexical({ asked: [], expansions: [{ surface: "山芋", for: "薯蓣", direction: "drug→alias", referent: "山药" }] }, yam),
  "避讳改名：薯蓣→山药 · 词表");
assert.equal(lexical({ asked: [{ surface: "薯蓣", referents: [{ head: "山药" }] }, { surface: "国老", referents: [{ head: "甘草" }] }],
  expansions: [] }, yam), "避讳改名：薯蓣→山药 · 词表");
assert.equal(lexical(undefined, yam), "避讳改名：山药 · 词表");
assert.deepEqual(hitNotes({ hits: [{ passage_id: "x", score: 1 }] }), {});
assert.deepEqual(hitNotes({ rows: [] }), {});
assert.deepEqual(hitNotes(null), {});
// a search's hits carry what it found them under — null for one found as asked, so that a later search clears an
// earlier one's label — and nothing else is touched
const cards = [{ passage_id: "a.1", title: "甲" }, { passage_id: "b.1", title: "乙" }, { passage_id: "z.9", title: "丙" }];
const marked = withFound(cards, searched);
assert.deepEqual(marked.map((c) => c.found === undefined ? "none" : c.found === null ? "null" : texts(c.found)[0]),
  ["null", "别名：国老→甘草 · 别名录（中醫笈成）", "none"]);
assert.equal(withFound(cards, { rows: [] }), cards);
assert.equal(withFound(cards, { query: "门诊", terms: [], hits: [{ passage_id: "a.1" }] }), cards); // not a classics search
// a taochronos_ask source's labels (the evidence ledger's words, chat/results.py CARD_FIELDS) are its found: a via or a
// reading a label, a flag by its word in warn, the whole in its title; they do not stay on the card, and an unlabelled
// source (perhaps not a search's) is left as it is
const late = "年代存疑（甘草约 1180 年后才通行；或经后世刊本改字）";
const sources = [
  { passage_id: "a.1", title: "甲", labels: ["via 国老→甘草（别名录（中醫笈成））", late, "同名异物（国老未能判定所指）", "仅见于「国老汤」", "lost:x"] },
  { passage_id: "b.1", labels: ["via 川楝子（写作金铃子；词表）", "读作 鬼督邮→徐长卿（p 0.6667）"] },
  { passage_id: "z.9", title: "丙" }, { passage_id: "y.1", labels: [7, ""] }, null];
const ask = withFound(sources, { run: "r", steps: [], report_markdown: "", sources });
assert.deepEqual(ask.map((c) => c && "labels" in c), [false, false, false, false, null]);
assert.equal(ask[0].title, "甲");
assert.deepEqual(texts(ask[0].found), ["via 国老→甘草（别名录（中醫笈成））"]);
assert.deepEqual(ask[0].found.flags.map((f) => [f.text, f.title]), [["年代存疑", late], ["同名异物", "同名异物（国老未能判定所指）"],
  ["仅见于「国老汤」", "仅见于「国老汤」"], ["lost:x", "lost:x"]]);
assert.deepEqual(texts(ask[1].found), ["via 川楝子（写作金铃子；词表）", "读作 鬼督邮→徐长卿（p 0.6667）"]);
assert.ok(ask[1].found.labels[0].title.startsWith("via 川楝子（写作金铃子；词表）。") && ask[1].found.labels[0].title.includes("所问为甲"));
assert.deepEqual(ask[1].found.flags, []);
assert.equal(ask[2], sources[2]);
assert.ok(!("found" in ask[3]) && ask[3].passage_id === "y.1");
// a search's hit is found by the search, whatever else the card says
assert.deepEqual(withFound([{ passage_id: "b.1", labels: ["via 国老→甘草（词表）"] }], searched).map((c) => [texts(c.found), "labels" in c]),
  [[["别名：国老→甘草 · 别名录（中醫笈成）"], false]]);
// a citation is checked against what the tools returned: not the ids a passage names to read on (get_passage's prev and
// next), which were not read, nor an error's text, which returned no passage though it may name the nearest ones
const read = '{"passage_id":"b.00279","title":"乙","text":"太阳病","prev":"b.00278","next":"b.00280"}\n\n［提示：…］';
assert.equal(returnedText(read), '{"passage_id":"b.00279","title":"乙","text":"太阳病",,}\n\n［提示：…］');
assert.equal(returnedText('{"passage_id":"b.00001","prev":null,"next":"b.000'), '{"passage_id":"b.00001","prev":null,'); // cut short
assert.equal(returnedText("ERROR: PassageNotFound: no passage 'b.99999' in this corpus; 乙 has 2549 passages here, the nearest b.02548"), "");
assert.equal(returnedText(undefined), "");
assert.equal(personal({ messages: [{ role: "user", text: "桂枝汤" }] }), false);
assert.equal(personal({ messages: [{ role: "user", text: "看看", data: [shape] }] }), true);
assert.equal(personal({ messages: [{ role: "assistant", segments: [{ type: "tools", calls: [{ name: "mydata__list" }] }] }] }), true);
assert.equal(personal({ messages: [{ role: "assistant", segments: [{ type: "tools", calls: [{ name: "taochronos_call", args: { tool: "mydata.read" } }] }] }] }), true);

// a visitor's feedback on a turn (records.js): named as the turn's record names it; the turn's words only when attached,
// none of it once taken back
const fbAnswer = { id: "m_2", role: "assistant", model: "Tao-R1", provider: "impf", recorded: true };
const fbConv = { id: "c_1", messages: [{ role: "user", text: "一" }, { id: "m_1", role: "assistant" }, { role: "user", text: "桂枝汤？" }, fbAnswer] };
const now = new Date("2026-10-30T08:00:00Z");
// a cut by length falls between characters: one written as two units (outside the BMP: rare Han characters, emoji) is
// whole or left out — half of one is no text (a model service may refuse it; a record that held one could not be written)
const rare = String.fromCodePoint(0x20000);
assert.deepEqual([clip(`ab${rare}cd`, 3), clip(`ab${rare}cd`, 4), clip("abc", 9), clip("abc", 0), clip(rare, 1)], ["ab", `ab${rare}`, "abc", "", ""]);
assert.deepEqual([truncate(`ab${rare}cd`, 4), truncate(`ab${rare}cd`, 5), truncate("abc", 3)], ["ab…", `ab${rare}…`, "abc"]);
const cutFb = feedbackRecord({ conv: { id: "c", messages: [] }, msg: { id: "m" }, rating: "down", comment: `${"评".repeat(1999)}${rare}`,
  attach: { question: `${"问".repeat(3999)}${rare}`, answer: `${"答".repeat(11999)}${rare}` } });
assert.deepEqual([cutFb.comment.length, cutFb.question.length, cutFb.answer.length], [1999, 3999, 11999]);
assert.ok([cutFb.comment, cutFb.question, cutFb.answer].every((t) => t.isWellFormed()));
const fb = feedbackRecord({ conv: fbConv, msg: fbAnswer, rating: "down", reasons: ["citation"], comment: "  不对。 ", now,
  runtime: { runtime: "browser", corpus: "canon", app: "0.1.0" } });
assert.deepEqual(JSON.parse(JSON.stringify(fb)), { v: 1, kind: "feedback", id: "m_2", conversation: "c_1", turn: 2, rating: "down",
  given: "2026-10-30T08:00:00.000Z", model: "Tao-R1", provider: "impf", runtime: "browser", corpus: "canon", app: "0.1.0",
  reasons: ["citation"], comment: "不对。", recorded: true });
const attached = feedbackRecord({ conv: fbConv, msg: { ...fbAnswer, recorded: undefined }, rating: "up", comment: " ", now,
  attach: { question: "问".repeat(5000), answer: "答".repeat(13000) } });
assert.deepEqual([attached.question.length, attached.answer.length, attached.comment, attached.recorded], [4000, 12000, undefined, undefined]);
const back = JSON.parse(JSON.stringify(feedbackRecord({ conv: fbConv, msg: fbAnswer, rating: null, reasons: ["citation"], comment: "x", now,
  attach: { question: "q", answer: "a" } })));
assert.deepEqual(Object.keys(back).filter((k) => ["reasons", "comment", "recorded", "question", "answer"].includes(k)), []);
assert.equal(back.rating, null);
assert.deepEqual(REASONS.down.map(([code]) => code), ["citation", "inaccurate", "incomplete", "off_topic", "slow", "other"]);
assert.ok([...REASONS.up, ...REASONS.down].every(([code]) => /^[a-z_]{1,32}$/.test(code))); // what the relay keeps (normalizeFeedback)
console.log("ok");
"""


def test_the_client_logic_under_node(tmp_path):
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    shutil.copytree(ROOT / "web" / "js", tmp_path / "js")
    (tmp_path / "package.json").write_text('{"type": "module"}')
    (tmp_path / "t.mjs").write_text(NODE_TEST, encoding="utf-8")
    run = subprocess.run([node, "t.mjs"], cwd=tmp_path, capture_output=True, text=True, timeout=60)
    assert run.returncode == 0 and run.stdout.strip() == "ok", run.stderr[-2000:]
    for js in sorted((ROOT / "web" / "js").rglob("*.js")):  # every module parses
        check = subprocess.run([node, "--check", str(tmp_path / "js" / js.relative_to(ROOT / "web" / "js"))],
                               capture_output=True, text=True, timeout=60)
        assert check.returncode == 0, (js, check.stderr[-1000:])


# the waits of a turn (web/js/limits.js, agent.js, runtime.js): each with its limit, each call to an end
NODE_WAITS = r"""
import assert from "node:assert/strict";
import { limit } from "./js/limits.js";
import { ProviderError, streamChat } from "./js/llm/openai.js";
import { closingNote, lackingNote, runTurn } from "./js/agent.js";
import { BrowserRuntime, jobState, ServerRuntime } from "./js/runtime.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const abortError = () => new DOMException("aborted", "AbortError");
// a promise that never settles by itself; with a signal, one that ends when it does (as fetch does)
const hang = (signal) => new Promise((resolve, reject) => signal?.addEventListener("abort", () => reject(abortError())));
// a signal whose listeners are counted: what a request adds to it, it takes away when it is done
let listening = 0;
const counted = () => {
  const c = new AbortController();
  const add = c.signal.addEventListener.bind(c.signal);
  const remove = c.signal.removeEventListener.bind(c.signal);
  c.signal.addEventListener = (...a) => { listening++; add(...a); };
  c.signal.removeEventListener = (...a) => { listening--; remove(...a); };
  return c;
};

// a limit counts the time the page runs: once used up it says so, once; a pause does not count, and a restart begins
// the count again
let fired = 0;
limit(100, () => fired++);
await sleep(400);
assert.equal(fired, 1);
let l = limit(150, () => fired++);
l.pause();
await sleep(400);
assert.equal(fired, 1);
l.resume();
await sleep(500);
assert.equal(fired, 2);
l = limit(500, () => fired++);
await sleep(300);
l.restart();
await sleep(300);
assert.equal(fired, 2);
await sleep(500);
assert.equal(fired, 3);
// a long gap between two looks at the clock is a page that did not run (a phone asleep, a tab the browser froze): it
// counts no more than a hidden tab's minute between looks
const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
l = limit(100000, () => fired++);
skew += 3600000;
await sleep(1300);
assert.equal(fired, 3);
assert.ok(l.spent >= 60000 && l.spent < 70000, String(l.spent));
skew += 3600000;
await sleep(1100);
assert.equal(fired, 4);
Date.now = realNow;

// a model's reply: its first byte waited for so long, then its silences — each ends the request, which is asked again
// like one that broke off; the caller's stop ends it too, as a stop
const relayP = { id: "impf", relay: true, baseUrl: "https://relay.example/v1", model: "Tao-R1", extra_body: {},
  max_tokens_param: "max_completion_tokens", thinking_off: { thinking: { type: "disabled" } }, reasoning: "reasoning_details" };
const enc = new TextEncoder();
const delta = (content, finish = null) => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish }] })}\n\n`;
const streamed = (body) => new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
const sse = (text) => new ReadableStream({ start(c) { c.enqueue(enc.encode(text)); c.close(); } });
const silent = (text) => new ReadableStream({ start(c) { c.enqueue(enc.encode(text)); } }); // says this, then nothing
const ask = (extra) => streamChat({ provider: relayP, messages: [], tools: [], settings: {}, ...extra });
globalThis.fetch = () => new Promise(() => {}); // a service that never answers, and does not heed the signal either
await assert.rejects(ask({ limits: { firstReply: 150 } }),
  (e) => e instanceof ProviderError && e.retryable && e.kind === "timeout" && e.message === "模型服务 0 秒没有回应");
globalThis.fetch = async () => streamed(silent(delta("桂枝")));
await assert.rejects(ask({ limits: { silence: 150 } }),
  (e) => e instanceof ProviderError && e.retryable && e.kind === "timeout" && e.message === "回复中断：模型服务 0 秒没有再发来内容");
globalThis.fetch = async () => streamed(new ReadableStream({ async start(c) { // one that keeps talking is not cut
  for (let i = 0; i < 8; i++) { c.enqueue(enc.encode(delta("字"))); await sleep(60); }
  c.enqueue(enc.encode(delta("。", "stop")));
  c.close();
} }));
assert.equal((await ask({ limits: { silence: 200 } })).text, "字字字字字字字字。");
globalThis.fetch = async () => ({ ok: true, status: 200, headers: new Headers({ "Content-Type": "text/event-stream" }), body: undefined,
  text: () => new Promise(() => {}) }); // read whole, and never done
await assert.rejects(ask({ limits: { whole: 150 } }), (e) => e.retryable && e.message === "回复 0 秒还没有读完");
// a request with both the caller's stop and a limit: either ends it, and it leaves no listener behind
for (const [after, limits, check] of [[60, { silence: 5000 }, (e) => e.name === "AbortError"],
  [5000, { silence: 150 }, (e) => e.kind === "timeout"]]) {
  const stop = counted();
  const timer = setTimeout(() => stop.abort(), after);
  globalThis.fetch = async () => streamed(silent(delta("桂枝")));
  await assert.rejects(ask({ signal: stop.signal, limits }), check);
  clearTimeout(timer);
  assert.equal(listening, 0);
}
// a request stopped as it is sent: a stop, and the fetch's own failure is not left unhandled
let unhandled = 0;
const unhandledSeen = () => unhandled++;
process.on("unhandledRejection", unhandledSeen);
const stopNow = new AbortController();
globalThis.fetch = async () => { stopNow.abort(); throw abortError(); };
await assert.rejects(ask({ signal: stopNow.signal }), (e) => e.name === "AbortError");
await sleep(30);
process.off("unhandledRejection", unhandledSeen);
assert.equal(unhandled, 0);
// a reply that stalled is asked again, and what it had shown goes
let asked = 0;
globalThis.fetch = async () => streamed(++asked === 1 ? silent(delta("半")) : sse(delta("答", "stop")));
const seen = [];
const res = await runTurn({ provider: relayP, settings: {}, route: null, runtime: null, tools: [], system: "s", history: [],
  user: { text: "问" }, signal: new AbortController().signal, limits: { silence: 150 },
  hooks: { retry: (n, e) => seen.push(n, e.message), text: (t) => seen.push(t) } });
assert.deepEqual([seen, res.wire.at(-1).content, asked], [["半", 1, "回复中断：模型服务 0 秒没有再发来内容", "答"], "答", 2]);

// a round's tools: each call ends — ok, error, timeout, stopped, skipped — and the model is asked again once every one
// of them has, with each call's result in its place
const calls = (...cs) => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: cs.map(([name, args], i) => (
  { index: i, id: `c${i}`, function: { name, arguments: JSON.stringify(args) } })) }, finish_reason: "tool_calls" }] })}\n\ndata: [DONE]\n\n`;
const scripted = (...replies) => {
  const bodies = [];
  globalThis.fetch = async (url, init) => { bodies.push(JSON.parse(init.body)); return streamed(sse(replies.shift())); };
  return bodies;
};
const told = (body) => body.messages.filter((m) => m.role === "tool").map((m) => [m.tool_call_id, m.content]);
const log = [];
const hooks = {
  toolWaiting: (c, why) => log.push(`${c.name} ${why}`), toolRunning: (c) => log.push(`${c.name} runs`),
  toolEnd: (c, o) => log.push(`${c.name} ${o.ok ? "ok" : o.status || "error"}`),
  toolLater: (c, ending) => { log.push(`${c.name} later`); ending.then((o) => log.push(`${c.name} ended ${o.ok ? "ok" : o.status}`)); },
  limit: (n, why) => log.push(`limit ${why}`),
};
const turn = (runtime, extra = {}) => runTurn({ provider: relayP, settings: {}, route: null, runtime, tools: [], system: "s",
  history: [], user: { text: "问" }, signal: new AbortController().signal, hooks, ...extra });
const CHART = '{"chart": 1}';
// a chart that is done, and a search that never ends (nor heeds its stop): the chart's end is shown at once, the search
// is not waited for past its deadline, and the model explains the chart without it
let stopped = null;
let bodies = scripted(calls(["analysis__chart", {}], ["classics__search", { query: "桂枝" }]), delta("答", "stop"));
let rt = { call: (name, args, o) => {
  if (name === "analysis__chart") return Promise.resolve({ ok: true, text: CHART });
  stopped = o.signal;
  return new Promise(() => {});
} };
let from = Date.now();
let done = await turn(rt, { limits: { tool: 300 } });
assert.ok(Date.now() - from < 2000);
assert.deepEqual(log.splice(0), ["analysis__chart ok", "classics__search timeout"]);
assert.ok(stopped.aborted); // the runtime is told it is not waited for
assert.deepEqual(told(bodies[1]), [["c0", CHART],
  ["c1", "ERROR: 这个调用运行了 0 秒还没有完成，页面不再等待，结果不可用。请根据已有结果作答，并在回答中说明缺少这一项；需要时可以缩小范围再调用一次。"]]);
assert.equal(done.wire.at(-1).content, "答");
// the time a call waits — for the runtime to load, or for its turn — does not count towards its deadline
bodies = scripted(calls(["classics__search", {}]), delta("答", "stop"));
rt = { call: (name, args, o) => new Promise((resolve) => {
  o.onWait("loading");
  setTimeout(() => o.onWait("queued"), 150);
  setTimeout(() => { o.onStart(); setTimeout(() => resolve({ ok: true, text: "{}" }), 100); }, 500);
}) };
await turn(rt, { limits: { tool: 300 } });
assert.deepEqual(log.splice(0), ["classics__search loading", "classics__search queued", "classics__search runs", "classics__search ok"]);
assert.deepEqual(told(bodies[1]), [["c0", "{}"]]);
// a runtime that fails, or throws before it begins: an error the model reads
bodies = scripted(calls(["a__x", {}], ["b__y", {}]), delta("答", "stop"));
rt = { call: (name) => { if (name === "b__y") throw new Error("坏了"); return Promise.reject(new Error("出错了")); } };
await turn(rt);
assert.deepEqual(log.splice(0).sort(), ["a__x error", "b__y error"]);
assert.deepEqual(told(bodies[1]), [["c0", "ERROR: 出错了"], ["c1", "ERROR: 坏了"]]);
// a stop while a call runs: it ends as stopped, its runtime is told, and the model is not asked again
let stop = new AbortController();
bodies = scripted(calls(["classics__search", {}]), delta("不该", "stop"));
rt = { call: (name, args, o) => { stopped = o.signal; return hang(o.signal); } };
setTimeout(() => stop.abort(), 100);
done = await turn(rt, { signal: stop.signal });
assert.deepEqual([log.splice(0), bodies.length, stopped.aborted, done.wire.at(-1).content], [["classics__search stopped"], 1, true, "ERROR: 调用已停止"]);
// the user asks for the answer while a search runs: the search is not waited for, no more calls run, the model is told to
// answer from what it has and to say what it lacks (the search, named) — and when it asks for another call anyway, that
// one is refused
let hurry = new AbortController();
bodies = scripted(calls(["analysis__chart", {}], ["classics__search", {}]), calls(["classics__search", {}]), delta("答", "stop"));
rt = { call: (name, args, o) => (name === "analysis__chart" ? Promise.resolve({ ok: true, text: CHART }) : hang(o.signal)) };
setTimeout(() => hurry.abort(), 100);
done = await turn(rt, { hurry: hurry.signal });
assert.deepEqual(log.splice(0), ["analysis__chart ok", "classics__search skipped", "limit asked", "classics__search skipped"]);
const unwaited = lackingNote([{ name: "classics__search", args: {}, status: "skipped" }]);
assert.deepEqual(told(bodies[1]), [["c0", CHART], ["c1", `ERROR: 用户想先看到回答，这个调用没有等到结果。请根据已有结果作答，并在回答中说明缺少这一项。${closingNote("asked")}${unwaited}`]]);
assert.equal(told(bodies[2]).at(-1)[1], "ERROR: 用户想先看到回答，不再调用工具：请根据已有结果直接作答。");
assert.equal(done.wire.at(-1).content, "答");
assert.equal(closingNote("asked"), "\n\n［提示：用户想先看到回答，请根据已有结果直接作答，不要再调用工具；没有等到的结果，请在回答中说明缺了什么］");
// …and a model that keeps asking is stopped, as at the end of its rounds
scripted(calls(["classics__search", {}]), calls(["classics__search", {}]), calls(["classics__search", {}]), delta("不该", "stop"));
hurry = new AbortController();
setTimeout(() => hurry.abort(), 100);
done = await turn(rt, { hurry: hurry.signal });
assert.deepEqual(log.splice(0), ["classics__search skipped", "limit asked", "classics__search skipped", "classics__search skipped", "limit asked"]);
// a research run the user does not wait for goes on by itself: the turn answers without it, and its end comes later
hurry = new AbortController();
bodies = scripted(calls(["taochronos_research", { question: "q" }]), delta("答", "stop"));
let giving = null;
rt = { research: (args, o) => new Promise((resolve) => {
  o.onStart();
  giving = o.giving;
  setTimeout(() => resolve({ ok: true, text: '{"report": 1}' }), 500);
}) };
setTimeout(() => hurry.abort(), 100);
done = await turn(rt, { hurry: hurry.signal });
assert.deepEqual(log.splice(0), ["taochronos_research runs", "taochronos_research later", "taochronos_research background", "limit asked"]);
assert.ok(giving.aborted); // it may give way to the calls behind it
assert.match(told(bodies[1])[0][1], /^ERROR: 这次研究仍在后台进行，结果现在还不能用/);
await sleep(900);
assert.deepEqual(log.splice(0), ["taochronos_research ended ok"]);
// a research run past its own deadline ends as one, later too
hurry = new AbortController();
scripted(calls(["taochronos_research", { question: "q" }]), delta("答", "stop"));
rt = { research: (args, o) => { o.onStart(); return new Promise(() => {}); } };
setTimeout(() => hurry.abort(), 100);
await turn(rt, { hurry: hurry.signal, limits: { research: 400 } });
await sleep(1500);
assert.deepEqual(log.splice(0), ["taochronos_research runs", "taochronos_research later", "taochronos_research background", "limit asked",
  "taochronos_research ended timeout"]);
// the turn runs its time: the call under way is not waited for, and the model answers from what it has
bodies = scripted(calls(["classics__search", {}]), delta("答", "stop"));
rt = { call: (name, args, o) => hang(o.signal) };
from = Date.now();
done = await turn(rt, { limits: { turn: 300 } });
assert.ok(Date.now() - from < 2000);
assert.deepEqual(log.splice(0), ["classics__search skipped", "limit time"]);
assert.equal(told(bodies[1])[0][1], "ERROR: 这一轮回答的时间已用完，这个调用没有等到结果。请根据已有结果作答，并在回答中说明缺少这一项。"
  + `\n\n［提示：这一轮回答已经用了 0 分钟，请根据已有结果直接作答，不要再调用工具；没有拿到的结果，请在回答中说明缺了什么］${unwaited}`);
assert.equal(done.wire.at(-1).content, "答");

// the browser's runtime: a worker that runs one call at a time.  This one answers each call after `took` ms (never, when
// it is below 0), and can be interrupted when the page is cross-origin isolated
const workers = [];
globalThis.Worker = class {
  constructor() { this.posted = []; this.ended = false; workers.push(this); }
  postMessage(msg) {
    this.posted.push(msg.params?.name || msg.method);
    const say = (data, after = 0) => setTimeout(() => !this.ended && this.onmessage?.({ data }), after);
    if (msg.method === "init") {
      if (globalThis.SHARED) say({ type: "interrupt", buffer: globalThis.SHARED });
      return say({ id: msg.id, result: { name: "TaoChronos" } }, 50);
    }
    const took = msg.params?.arguments?.took ?? 20;
    if (took >= 0) say({ id: msg.id, result: { ok: true, text: msg.params.name } }, took);
  }
  terminate() { this.ended = true; }
};
globalThis.fetch = async () => new Response("null", { status: 404 }); // no boot file
const browser = new BrowserRuntime();
const events = [];
const watched = (tag, extra = {}) => ({ onWait: (why) => events.push(`${tag} ${why}`), onStart: () => events.push(`${tag} runs`), ...extra });
// a call made while it loads waits for it, then for the calls before it
const a = browser.call("a", { took: 100 }, watched("a"));
const b = browser.call("b", { took: 10 }, watched("b"));
assert.deepEqual((await Promise.all([a, b])).map((r) => r.text), ["a", "b"]);
assert.deepEqual(events.splice(0), ["a loading", "b loading", "a runs", "b queued", "b runs"]);
// a call no longer waited for while it waits is never sent; one the worker runs ends at once for its caller, and what it
// returns later is dropped — the next call gets its own result
const stopD = counted();
const c = browser.call("c", { took: 150 }, watched("c"));
const d = browser.call("d", { took: 10 }, watched("d", { signal: stopD.signal }));
const e = browser.call("e", { took: 10 }, watched("e"));
await sleep(5); // d waits behind c
stopD.abort();
await assert.rejects(d, (x) => x.name === "AbortError");
assert.deepEqual(browser.queue.map((j) => j.params.name), ["e"]);
const stopF = counted();
const f = browser.call("f", { took: 200 }, watched("f", { signal: stopF.signal }));
await Promise.all([c, e]);
await sleep(10);
from = Date.now();
stopF.abort();
await assert.rejects(f, (x) => x.name === "AbortError");
assert.ok(Date.now() - from < 50);
assert.equal((await browser.call("g", { took: 10 }, watched("g"))).text, "g");
assert.deepEqual(workers[0].posted, ["init", "a", "b", "c", "e", "f", "g"]);
assert.deepEqual([browser.queue.length, browser.busy, listening], [0, null, 0]); // nothing left waiting, no listener left
events.length = 0;
// a call no one waits for, which never ends, holding up one that waits: the worker is started again, and the call
// waiting runs on the new one
browser.stuckMs = 200;
const stopH = new AbortController();
const held = browser.call("h", { took: -1 }, { signal: stopH.signal });
await sleep(20);
stopH.abort();
await assert.rejects(held, (x) => x.name === "AbortError");
const i = browser.call("i", { took: 10 }, watched("i"));
assert.equal((await i).text, "i");
assert.deepEqual([workers.length, workers[0].ended, workers[1].posted], [2, true, ["init", "i"]]);
assert.deepEqual(events.splice(0), ["i queued", "i runs"]);
// a call that may give way (a research run going on by itself) is let run while no one waits behind it
const giveWay = new AbortController();
const j = browser.call("j", { took: 300 }, { giving: giveWay.signal });
giveWay.abort();
assert.equal((await j).text, "j");
assert.equal(workers.length, 2);
// where the page is cross-origin isolated, a call no one waits for is interrupted (SIGINT), and the flag is cleared for
// the next call
globalThis.SHARED = new SharedArrayBuffer(4);
const isolated = new BrowserRuntime();
await isolated.start();
await sleep(10);
const stopK = new AbortController();
const k = isolated.call("k", { took: -1 }, { signal: stopK.signal });
await sleep(10);
stopK.abort();
await assert.rejects(k);
assert.equal(new Int32Array(globalThis.SHARED)[0], 2);
delete globalThis.SHARED;
isolated.stop();
browser.stop();

// a server: a request ends at the caller's stop or at its own limit, whichever comes first, and leaves no listener behind
globalThis.location = { protocol: "https:", hostname: "chat.impf.ai", href: "https://chat.impf.ai/" };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
globalThis.fetch = (url, init) => hang(init.signal);
const srv = new ServerRuntime("https://chat.impf.ai");
await assert.rejects(srv._fetch("/api/info", { signal: counted().signal }, 150), (x) => x.unavailable && x.message === "连接 https://chat.impf.ai 超时");
assert.equal(listening, 0);
const stopL = counted();
setTimeout(() => stopL.abort(), 60);
await assert.rejects(srv._fetch("/api/info", { signal: stopL.signal }, 5000), (x) => x.name === "AbortError");
assert.equal(listening, 0);
globalThis.fetch = async () => json({ ok: true });
await srv._fetch("/api/info", { signal: counted().signal }, 5000);
assert.equal(listening, 0);
// a few calls at once, the rest waiting their turn (as "queued"), and a call stopped while it waits leaves its place
let inFlight = 0;
let most = 0;
globalThis.fetch = async () => { inFlight++; most = Math.max(most, inFlight); await sleep(50); inFlight--; return json({ ok: true, text: "{}" }); };
const queued = [];
await Promise.all([...Array(7)].map((_, n) => srv.call("x", {}, { onWait: () => queued.push(n) })));
assert.deepEqual([most, queued, srv.running, srv.waiting.length], [4, [4, 5, 6], 0, 0]);
const stopM = new AbortController();
const four = [...Array(4)].map(() => srv.call("x", {}));
const fifth = srv.call("x", {}, { signal: stopM.signal });
stopM.abort();
await assert.rejects(fifth, (x) => x.name === "AbortError");
await Promise.all(four);
assert.deepEqual([srv.running, srv.waiting.length], [0, 0]);
// a research run on a server (the words of a server of an earlier version: its status, no state): queued while the
// server finishes another, then running; a look that hangs is given up at its own limit, the run said meanwhile to
// await recovery, and the next one made
srv.pollEvery = 20;
let looks = 0;
globalThis.fetch = async (url, init) => {
  if (new URL(url).pathname === "/api/research") return json({ job: "j1" });
  looks++;
  if (looks === 2) return hang(init.signal);
  return json(looks < 3 ? { status: "queued", elapsed_s: 1 } : looks < 5 ? { status: "running", progress: { round: 1 } }
    : { status: "done", outcome: { ok: true, text: "R" } });
};
const heard = [];
const jobs = [];
const outcome = await srv.research({ question: "q" }, { onWait: (w) => heard.push(w), onStart: () => heard.push("runs"),
  onProgress: (p) => heard.push(jobState(p)), onJob: (j) => jobs.push(j), limits: { poll: 150 } });
assert.deepEqual([outcome, looks, jobs], [{ ok: true, text: "R" }, 5, [{ id: "j1", url: "https://chat.impf.ai" }]]);
assert.deepEqual(heard, ["queued", "queued", "lost", "runs", "running", "running", "completed"]);
// looks that keep failing are borne for lostAfter, each made later than the one before, the run said meanwhile to await
// recovery; then the run is lost — not as an unavailable server: the run is not started again in the browser —, and a
// refusal loses it at once
const site = (fetcher) => {
  globalThis.fetch = fetcher;
  const s = new ServerRuntime("https://chat.impf.ai", "", { fallback: () => { throw new Error("not started again"); } });
  s.pollEvery = 20;
  s.lostAfter = 200;
  return s;
};
const at = [];
const lost = [];
let s = site(async (url) => (new URL(url).pathname === "/api/research" ? json({ job: "j2" }) : (at.push(Date.now()), json({ error: "bad gateway" }, 502))));
await assert.rejects(s.research({ question: "q" }, { onProgress: (p) => lost.push([jobState(p), p.lost_s >= 0]) }),
  (x) => !x.unavailable && x.message === "与研究任务失去联系：bad gateway");
const gaps = at.slice(1).map((t, k) => t - at[k]);
assert.ok(at.length === 4 && gaps[0] >= 38 && gaps[1] >= 78 && gaps[2] >= 158, String(gaps)); // 40, 80, 160 ms
assert.deepEqual(lost, [["lost", true], ["lost", true], ["lost", true]]);
// looks that fail a while and then answer: the run goes on, looked at as often as before, and a later loss is counted
// from its own start
const flaky = ["x", "x", ...Array(10).fill({ state: "running" }), "x", "x", { state: "completed", outcome: { ok: true, text: "R9" } }];
const looked = [];
s = site(async (url) => {
  if (new URL(url).pathname === "/api/research") return json({ job: "j9" });
  looked.push(Date.now());
  const next = flaky[Math.min(looked.length - 1, flaky.length - 1)];
  return next === "x" ? json({ error: "bad gateway" }, 502) : json(next);
});
assert.deepEqual(await s.research({ question: "q" }, {}), { ok: true, text: "R9" });
assert.ok(looked[4] - looked[3] < 60, String(looked[4] - looked[3])); // 20 ms again once it answers
looks = 0;
s = site(async (url) => (new URL(url).pathname === "/api/research" ? json({ job: "j3" })
  : (looks++, new Response(JSON.stringify({ error: "今天的查询次数已用完", daily: true }),
    { status: 429, headers: { "Content-Type": "application/json", "X-TC-Corpus": "refused" } }))));
await assert.rejects(s.research({ question: "q" }, {}), (x) => !x.unavailable && /^与研究任务失去联系：今天的查询次数已用完/.test(x.message));
assert.equal(looks, 1);
// a run the server stopped as it restarted ("interrupted") is taken up again from its last checkpoint, twice at most —
// then it ends with what the server says of it —; a run the server has no record of is lost
const resumes = [];
const restarted = (states) => site(async (url) => {
  const path = new URL(url).pathname;
  if (path === "/api/research") return json({ job: "j5" });
  if (path.endsWith("/resume")) { resumes.push(path); return json({ id: "j5", state: "queued", position: 1 }); }
  return json(states.length > 1 ? states.shift() : states[0]);
});
const restart = { state: "interrupted", outcome: { ok: false, error: "服务在这次研究进行时停止了" } };
s = restarted([{ state: "running", progress: { round: 1 } }, restart, { state: "queued", position: 1 }, { state: "completed", outcome: { ok: true, text: "R5" } }]);
assert.deepEqual(await s.research({ question: "q" }, {}), { ok: true, text: "R5" });
assert.deepEqual(resumes.splice(0), ["/api/research/j5/resume"]);
s = restarted([restart]);
assert.deepEqual(await s.research({ question: "q" }, {}), restart.outcome);
assert.equal(resumes.splice(0).length, 2);
s = site(async (url) => (new URL(url).pathname === "/api/research" ? json({ job: "j6" }) : json({ id: "j6", state: "unknown", status: "unknown" })));
await assert.rejects(s.research({ question: "q" }, {}), (x) => x.message === "研究任务已丢失（服务是否重启过？）");
// a run begun before (by a page closed since) followed again by its id: no run is begun, and onJob is not told again
const paths = [];
s = site(async (url) => { paths.push(new URL(url).pathname); return json({ state: "completed", outcome: { ok: true, text: "R7" } }); });
jobs.length = 0;
assert.deepEqual(await s.followResearch("j7", { onJob: (j) => jobs.push(j) }), { ok: true, text: "R7" });
assert.deepEqual([paths, jobs], [["/api/research/j7"], []]);
// a stop while it is looked at ends it at once, and the server is asked to stop the run, which no one waits for now; one
// while it is started, too, with no run to stop yet
const cancels = [];
for (const hangs of ["/api/research/j4", "/api/research"]) {
  globalThis.fetch = (url, init) => {
    const path = new URL(url).pathname;
    if (path.endsWith("/cancel")) { cancels.push([path, init.method]); return Promise.resolve(json({ id: "j4", state: "cancel_requested" })); }
    return path === hangs ? hang(init.signal) : Promise.resolve(json({ job: "j4" }));
  };
  const stopR = counted();
  setTimeout(() => stopR.abort(), 200);
  from = Date.now();
  await assert.rejects(srv.research({ question: "q" }, { signal: stopR.signal }), (x) => x.name === "AbortError");
  assert.ok(Date.now() - from < 1000);
  assert.equal(listening, 0);
}
assert.deepEqual(cancels, [["/api/research/j4/cancel", "POST"]]);
// a server that cannot be reached, or of an earlier version (no such endpoint), asked to stop one: nothing more is said
globalThis.fetch = async () => json({ error: "no such endpoint" }, 404);
assert.equal(await srv.cancelResearch("j4"), null);
console.log("ok");
"""


def test_waits_and_stops_under_node(tmp_path):
    """A reply that stalls asked again; a search that never returns ended at its deadline while the chart beside it is
    explained; a stop, the answer asked for, a research run left to go on and the turn's own time; the browser
    runtime's queue, a late result dropped and a runtime held up started again; a server's calls four at a time and
    its research looked at within limits — a network gone borne a while, a run the server stopped as it restarted taken
    up again, one no one waits for any more stopped on the server — every listener removed and nothing left waiting."""
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    shutil.copytree(ROOT / "web" / "js", tmp_path / "js")
    (tmp_path / "package.json").write_text('{"type": "module"}')
    (tmp_path / "t.mjs").write_text(NODE_WAITS, encoding="utf-8")
    run = subprocess.run([node, "t.mjs"], cwd=tmp_path, capture_output=True, text=True, timeout=120)
    assert run.returncode == 0 and run.stdout.strip() == "ok", run.stderr[-2000:]


# a research run on a server as its step says it (web/js/runtime.js researchText), and a turn's instructions when its
# runtime changes during it (turnInstructions; agent.js runTurn's `system`)
NODE_JOBS = r"""
import assert from "node:assert/strict";
import { lateResult, runTurn } from "./js/agent.js";
import { jobState, researchText, ServerRuntime, turnInstructions } from "./js/runtime.js";

// its state: as the server names it, or as an earlier server's words mean it
assert.deepEqual([{ state: "cancel_requested", status: "running" }, { status: "done" }, { status: "error" }, { status: "queued" }, {}, null]
  .map(jobState), ["cancel_requested", "completed", "failed", "queued", "unknown", "unknown"]);
// queued — first in line, the server finishing another, or behind others (the one running ahead of them all) —, running
// with what it has done so far, a heartbeat or progress long in coming, stopping, awaiting recovery
assert.deepEqual([
  { state: "queued", position: 1, queued_s: 4.4, elapsed_s: 9 },
  { state: "queued", position: 3, queued_s: 12.6 },
  { status: "queued", elapsed_s: 4 },
  { state: "running", run_s: 12.4, heartbeat_s: 2, progress_s: 3, progress: { round: 2, hypotheses: 3, claims: 5, events: 40 } },
  { state: "running", run_s: 0.4, progress: { round: 0, hypotheses: 0, claims: 0 } },
  { status: "running", elapsed_s: 7, progress: { round: 1 } },
  { state: "running", run_s: 80, heartbeat_s: 45, progress_s: 70, progress: { round: 1 } },
  { state: "running", run_s: 80, heartbeat_s: 3, progress_s: 70, progress: { round: 1 } },
  { state: "cancel_requested", run_s: 30 },
  { state: "lost", lost_s: 8.6 },
  { state: "interrupted" },
].map(researchText), [
  "排队中：服务正在完成另一项研究 · 已等 4 秒",
  "排队中：前面还有 3 项研究 · 已等 13 秒",
  "排队中：服务正在完成另一项研究 · 已等 4 秒",
  "研究进行中 · 第 2 轮 · 3 个假说 · 5 条主张 · 已运行 12 秒",
  "研究进行中 · 已运行 0 秒",
  "研究进行中 · 第 1 轮 · 已运行 7 秒",
  "研究进行中 · 第 1 轮 · 已运行 80 秒 · 服务 45 秒没有回应",
  "研究进行中 · 第 1 轮 · 已运行 80 秒 · 70 秒没有新进展",
  "正在停止：等当前这一步完成",
  "等待恢复：与服务的连接中断，正在重新连接（已 9 秒）",
  "等待恢复：服务重启过，正在从上次的检查点继续",
]);

// a turn's instructions: its runtime's, until the site's server cannot answer and the browser takes over; from then on
// the browser's, with a word of the change — asked for once, however many requests follow
const began = { system_prompt: "SERVER", corpus: { kind: "full" } };
const prompt = (info, change) => `${info?.system_prompt}${change}|mine`;
let infos = 0;
const browser = { info: async () => { infos++; return { system_prompt: "BROWSER", corpus: { kind: "canon" } }; } };
const site = new ServerRuntime("https://chat.impf.ai", "", { label: "本站服务", fallback: () => browser });
const now = turnInstructions(site, began, prompt);
assert.equal(await now(), "SERVER|mine");
await site._or(Object.assign(new Error("down"), { unavailable: true }), () => null); // a call the server could not answer
const moved = await now();
assert.equal(moved, "BROWSER\n\n## 运行环境在本轮中的变化\n本轮开始时，工具调用由本站服务回答，读全量语料；它现在不能回答，此后的调用改由内置运行环境回答，"
  + "读要籍语料（见上面的“运行环境”）。此前得到的工具结果仍然有效，照常引用；此后的检索只覆盖这个语料，没有检得的内容可能只是不在其中，回答时请说明。|mine");
assert.ok((await now()) === moved && infos === 1);
// a browser that cannot say what it reads: the instructions the turn began with, and the word of the change
const broken = new ServerRuntime("https://chat.impf.ai", "", { label: "本站服务", fallback: () => ({ info: async () => { throw new Error("no"); } }) });
const later = turnInstructions(broken, began, prompt);
await broken._or(Object.assign(new Error("down"), { unavailable: true }), () => null);
assert.ok((await later()).startsWith("SERVER\n\n## 运行环境在本轮中的变化\n本轮开始时") && (await later()).includes("读要籍语料"));
assert.equal(await turnInstructions(new ServerRuntime("https://x.example"), began, prompt)(), "SERVER|mine"); // none to fall back on
// the corpora named as each runtime says it reads them
const small = new ServerRuntime("http://127.0.0.1:8770", "", { label: "本机服务", fallback: () => ({ info: async () => ({ system_prompt: "B", corpus: { kind: "demo" } }) }) });
const told = turnInstructions(small, { system_prompt: "S", corpus: { kind: "canon" } }, prompt);
await small._or(Object.assign(new Error("down"), { unavailable: true }), () => null);
assert.ok((await told()).includes("工具调用由本机服务回答，读要籍语料；它现在不能回答，此后的调用改由内置运行环境回答，读演示语料（"));

// a research run's result that came after its page was closed: given to the turn as that call's result where the turn's
// messages wait for it (after the reply that asked for it, with the round's other results), so that 继续作答 answers from
// it; the same messages where they do not — a call the reply did not make, a result already there, a turn gone on
const fn = (id) => ({ id, type: "function", function: { name: "taochronos_research", arguments: "{}" } });
const askedO = [{ role: "user", content: "问" }, { role: "assistant", content: null, tool_calls: [fn("r"), fn("k")] }];
const keptO = [...askedO, { role: "tool", tool_call_id: "k", content: "K" }];
const roundsO = [askedO[0], { role: "assistant", content: null, tool_calls: [fn("a")] }, { role: "tool", tool_call_id: "a", content: "A" }, askedO[1]];
assert.deepEqual(lateResult(roundsO, "openai", "r", "R"), [...roundsO, { role: "tool", tool_call_id: "r", content: "R" }]);
assert.deepEqual(lateResult(askedO, "openai", "r", "R"), [...askedO, { role: "tool", tool_call_id: "r", content: "R" }]);
assert.deepEqual(lateResult(keptO, "openai", "r", "R"), [...keptO, { role: "tool", tool_call_id: "r", content: "R" }]);
for (const [w, id] of [[keptO, "x"], [[...askedO, { role: "tool", tool_call_id: "r", content: "R0" }], "r"],
  [[...keptO, { role: "assistant", content: "答" }], "r"], [[...keptO, { role: "user", content: "再问" }], "r"], [null, "r"]]) {
  assert.equal(lateResult(w, "openai", id, "R"), w);
}
const use = (id) => ({ type: "tool_use", id, name: "taochronos_research", input: {} });
const res = (id, content) => ({ type: "tool_result", tool_use_id: id, content });
const askedA = [{ role: "user", content: "问" }, { role: "assistant", content: [{ type: "thinking", thinking: "想", signature: "s" }, use("r"), use("k")] }];
const keptA = [...askedA, { role: "user", content: [res("k", "K")] }];
const roundsA = [askedA[0], { role: "assistant", content: [use("a")] }, { role: "user", content: [res("a", "A")] }, askedA[1]];
assert.deepEqual(lateResult(roundsA, "anthropic", "r", "R"), [...roundsA, { role: "user", content: [res("r", "R")] }]);
assert.deepEqual(lateResult(askedA, "anthropic", "r", "R"), [...askedA, { role: "user", content: [res("r", "R")] }]);
assert.deepEqual(lateResult(keptA, "anthropic", "r", "R"), [...askedA, { role: "user", content: [res("k", "K"), res("r", "R")] }]);
assert.deepEqual(keptA.at(-1).content, [res("k", "K")]); // the messages given are not changed
for (const [w, id] of [[keptA, "x"], [[...askedA, { role: "user", content: [res("r", "R0")] }], "r"],
  [[...keptA, { role: "assistant", content: [{ type: "text", text: "答" }] }], "r"], [[...askedA, { role: "user", content: "再问" }], "r"],
  [[...keptA, { role: "user", content: [{ type: "text", text: "再问" }] }], "r"], [null, "r"]]) {
  assert.equal(lateResult(w, "anthropic", id, "R"), w);
}

// a turn asks for its instructions before each request: each request has those of its moment, and the turn's record
// says when they changed
const enc = new TextEncoder();
const relayP = { id: "impf", relay: true, baseUrl: "https://relay.example/v1", model: "Tao-R1", extra_body: {},
  max_tokens_param: "max_completion_tokens", thinking_off: { thinking: { type: "disabled" } }, reasoning: "reasoning_details" };
const sse = (text) => new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode(text)); c.close(); } }),
  { status: 200, headers: { "Content-Type": "text/event-stream" } });
const call = (n) => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: `c${n}`, function: { name: "classics__search", arguments: `{"q":${n}}` } }] },
  finish_reason: "tool_calls" }] })}\n\ndata: [DONE]\n\n`;
const answer = `data: ${JSON.stringify({ choices: [{ delta: { content: "答" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`;
const sent = [];
let n = 0;
globalThis.fetch = async (url, init) => { sent.push(JSON.parse(init.body).messages[0].content); return sse(++n < 3 ? call(n) : answer); };
const said = ["一", "一", "二"];
const trace = {};
const done = await runTurn({ provider: relayP, settings: {}, route: null, runtime: { call: async () => ({ ok: true, text: "{}" }) },
  tools: [], system: async () => said.shift(), history: [], user: { text: "问" }, signal: new AbortController().signal, hooks: {}, trace });
assert.equal(done.wire.at(-1).content, "答");
assert.deepEqual([sent, trace.events.map((e) => e.what)], [["一", "一", "二"], ["instructions"]]);
console.log("ok");
"""


def test_a_research_run_on_a_server_under_node(tmp_path):
    """A research run's step from the server's view of it: queued with its place, running with its rounds, hypotheses
    and claims, a heartbeat or progress long in coming, stopping, awaiting recovery (the network gone, the server
    restarted), the words of an earlier server too; a run's result that came after its page was closed, given to the turn
    where it waits for it; and a turn whose server falls back to the browser told of it in its instructions, which each
    request asks for anew."""
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    shutil.copytree(ROOT / "web" / "js", tmp_path / "js")
    (tmp_path / "package.json").write_text('{"type": "module"}')
    (tmp_path / "t.mjs").write_text(NODE_JOBS, encoding="utf-8")
    run = subprocess.run([node, "t.mjs"], cwd=tmp_path, capture_output=True, text=True, timeout=120)
    assert run.returncode == 0 and run.stdout.strip() == "ok", run.stderr[-2000:]


# where a turn's time goes (web/js/agent.js runTurn's trace, limits.js watch and pageClock): for the page's record of it
NODE_TRACE = r"""
import assert from "node:assert/strict";
import { pageClock } from "./js/limits.js";
import { runTurn } from "./js/agent.js";
import { timings } from "./js/records.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = new TextEncoder();
const relayP = { id: "impf", relay: true, baseUrl: "https://relay.example/v1", model: "Tao-R1", extra_body: {},
  max_tokens_param: "max_completion_tokens", thinking_off: { thinking: { type: "disabled" } }, reasoning: "reasoning_details" };
const delta = (content, finish = null) => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish }] })}\n\n`;
const calls = (...cs) => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: cs.map(([name, args], i) => (
  { index: i, id: `c${i}`, function: { name, arguments: JSON.stringify(args) } })) }, finish_reason: "tool_calls" }] })}\n\ndata: [DONE]\n\n`;
const streamed = (body) => new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
const sse = (text) => new ReadableStream({ start(c) { c.enqueue(enc.encode(text)); c.close(); } });
const silent = (text) => new ReadableStream({ start(c) { c.enqueue(enc.encode(text)); } }); // says this, then nothing
const hang = (signal) => new Promise((resolve, reject) => signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
const turn = (extra) => runTurn({ provider: relayP, settings: {}, route: null, runtime: null, tools: [], system: "s", history: [],
  user: { text: "问" }, signal: new AbortController().signal, hooks: {}, ...extra });

// a round of calls — a chart at once, a search that waits for its turn and then runs —, then an answer that falls
// silent once and is asked again: each request's times in order, how each ended, and each call's waiting and running
let trace = {};
let n = 0;
globalThis.fetch = async () => (++n === 1 ? streamed(sse(calls(["analysis__chart", {}], ["classics__search", { query: "桂枝" }])))
  : n === 2 ? streamed(silent(delta("半"))) : streamed(sse(delta("答", "stop"))));
let runtime = { call: (name, args, o) => new Promise((resolve) => {
  if (name === "analysis__chart") return resolve({ ok: true, text: "{}", tool: "analysis.chart", duration_ms: 12.4 });
  o.onWait("queued");
  setTimeout(() => { o.onStart(); setTimeout(() => resolve({ ok: true, text: "{}", tool: "classics.search", duration_ms: 40 }), 120); }, 200);
}) };
let done = await turn({ runtime, limits: { silence: 150 }, trace });
assert.equal(done.wire.at(-1).content, "答");
assert.deepEqual(trace.requests.map((q) => [q.round, q.attempt, q.finish, q.failed, q.expired]),
  [[1, 1, "tool_calls", undefined, undefined], [2, 1, undefined, "timeout", "silence"], [2, 2, "stop", undefined, undefined]]);
for (const q of trace.requests) assert.ok(q.sent <= q.open && q.open <= q.first && q.first <= q.last && q.last <= q.end, JSON.stringify(q));
// and how long the page was hidden, or did not run, while each was asked (no document here: never)
assert.deepEqual(trace.requests.map((q) => [q.hidden, q.asleep]), [[0, 0], [0, 0], [0, 0]]);
const [ask1, ask2, ask3] = trace.requests;
assert.ok(ask1.text === undefined && ask2.text >= ask2.first && ask3.text >= ask3.first); // a round of calls has no answer text
assert.ok(ask2.end - ask2.last >= 140); // the silence that ended it
assert.deepEqual(trace.tools.map((c) => [c.round, c.id, c.name, c.status, Boolean(c.waiting), c.compute, c.args]),
  [[1, "c0", "analysis.chart", "ok", false, 12, {}], [1, "c1", "classics.search", "ok", true, 40, { query: "桂枝" }]]);
const search = trace.tools[1];
assert.ok(search.run - search.waiting >= 180 && search.end - search.run >= 100, JSON.stringify(search));
assert.ok(trace.tools.every((c) => c.end <= ask2.sent)); // the model is asked again once both have ended
assert.deepEqual(trace.events, []);
// as the turn's record carries it (records.js, timings): each time from the turn's start, how long a call waited for its
// turn, and the runtime the turn began on only when it ended on another
const started = ask1.sent - 5;
const rec = timings({ started, trace, was: { runtime: "server", corpus: "full" }, now: { runtime: "browser", corpus: "canon" },
  hidden: 12.4, asleep: 0 });
assert.deepEqual(rec.requests.map((q) => [q.round, q.attempt, q.sent, q.end, q.finish, q.failed, q.expired, q.hidden, q.asleep]),
  trace.requests.map((q) => [q.round, q.attempt, q.sent - started, q.end - started, q.finish, q.failed, q.expired, 0, 0]));
assert.equal(rec.requests[0].sent, 5);
assert.deepEqual(rec.tools.map((c) => [c.name, c.ok, c.status, c.id, c.round, c.args, c.at, c.ms, c.compute]),
  trace.tools.map((c) => [c.name, true, "ok", c.id, 1, JSON.stringify(c.args), c.start - started, c.end - c.start, c.compute]));
assert.deepEqual(rec.tools.map((c) => c.wait), [0, search.run - search.start]);
assert.deepEqual([rec.events, rec.hidden, rec.asleep, rec.was], [[], 12, 0, { runtime: "server", corpus: "full" }]);
assert.equal(timings({ started, trace, was: { runtime: "browser", corpus: "canon" }, now: { runtime: "browser", corpus: "canon" },
  hidden: 0, asleep: 0 }).was, undefined);

// a stream that ends before the model is done: "unfinished", and asked again; a reply read whole (a service that ignored
// stream: true): begun when its body was, its one part when that was read
trace = {};
n = 0;
globalThis.fetch = async () => (++n === 1 ? streamed(sse(delta("半")))
  : new Response(JSON.stringify({ choices: [{ message: { content: "答" }, finish_reason: "stop" }] }),
    { status: 200, headers: { "Content-Type": "application/json" } }));
await turn({ trace });
assert.deepEqual(trace.requests.map((q) => [q.failed, q.finish]), [["unfinished", undefined], [undefined, "stop"]]);
const read = trace.requests[1];
assert.ok(read.sent <= read.open && read.open <= read.first && read.first === read.last && read.last <= read.text
  && read.text <= read.end, JSON.stringify(read));

// what happened between them: an answer cut at the output limit and written on; the tools' end when the user asked for
// the answer, a call after it not run
trace = {};
n = 0;
globalThis.fetch = async () => streamed(sse(++n === 1 ? delta("甲", "length") : delta("乙", "stop")));
await turn({ trace });
assert.deepEqual([trace.events.map((e) => e.what), trace.requests.map((q) => q.finish)], [["continued"], ["length", "stop"]]);
// all of it spent on thinking: asked again with less, and cut when that too only thinks; the content filter's stop
const thought = (text, finish = null) => `data: ${JSON.stringify({ choices: [{ delta: { reasoning_details: [
  { type: "reasoning.text", id: "r1", index: 0, text }] }, finish_reason: finish }] })}\n\n`;
trace = {};
globalThis.fetch = async () => streamed(sse(thought("想", "length")));
await turn({ trace });
assert.deepEqual(trace.events.map((e) => e.what), ["lighter", "cut:thinking"]);
trace = {};
globalThis.fetch = async () => streamed(sse(delta("答", "content_filter")));
await turn({ trace });
assert.deepEqual(trace.events.map((e) => e.what), ["cut:filtered"]);
// the self-check (自查): its note asking for a rewrite; a rewrite the content filter stopped is taken out
trace = {};
n = 0;
globalThis.fetch = async () => streamed(sse(++n === 1 ? delta("甲[[x.1]]", "stop") : delta("乙", "content_filter")));
const reviewed = await turn({ trace, review: async (text) => (text.includes("[[x.1]]") ? ["x.1"] : []) });
assert.deepEqual(reviewed.wire.map((m) => m.content), ["甲[[x.1]]"]);
assert.deepEqual([trace.events.map((e) => e.what), trace.requests.map((q) => q.finish)], [["review", "unchecked"], ["stop", "content_filter"]]);
assert.ok(trace.requests[0].end <= trace.events[0].at && trace.events[0].at <= trace.requests[1].sent);
// a call whose arguments do not parse is not run: refused
trace = {};
n = 0;
const garbled = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [
  { index: 0, id: "c0", function: { name: "classics__search", arguments: "{不是" } }] }, finish_reason: "tool_calls" }] })}\n\ndata: [DONE]\n\n`;
globalThis.fetch = async () => streamed(sse(++n === 1 ? garbled : delta("答", "stop")));
await turn({ trace, runtime: { call: () => assert.fail("not run") } });
assert.deepEqual(trace.tools.map((c) => [c.status, c.run, Boolean(c.end)]), [["refused", undefined, true]]);
trace = {};
n = 0;
globalThis.fetch = async () => streamed(sse(++n === 1 ? calls(["classics__search", {}]) : delta("答", "stop")));
const hurried = new AbortController();
hurried.abort();
await turn({ trace, hurry: hurried.signal, runtime: { call: () => Promise.resolve({ ok: true, text: "{}" }) } });
assert.deepEqual([trace.events.map((e) => e.what), trace.tools.map((c) => c.status)], [["asked"], ["skipped"]]);
// a request stopped while it waits: stopped, and never begun to reply; one the service refuses: its status, not its words
trace = {};
const stop = new AbortController();
globalThis.fetch = (url, init) => hang(init.signal);
setTimeout(() => stop.abort(), 60);
await assert.rejects(turn({ trace, signal: stop.signal }), (e) => e.name === "AbortError");
assert.deepEqual(trace.requests.map((q) => [q.failed, Boolean(q.sent), q.open, Boolean(q.end)]), [["stopped", true, undefined, true]]);
trace = {};
globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "密钥 sk-123 无效" } }), { status: 401 });
await assert.rejects(turn({ trace }));
assert.deepEqual(trace.requests.map((q) => [q.failed, q.status]), [["http 401", 401]]);
assert.ok(!JSON.stringify(trace).includes("sk-123"));

// the page's clock: hidden while its document is, asleep for what a gap between two looks has past 65 seconds
const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
let listener = null;
globalThis.document = { visibilityState: "visible", addEventListener: (t, f) => { listener = f; }, removeEventListener: () => { listener = null; } };
const clock = pageClock();
document.visibilityState = "hidden";
listener();
await sleep(300);
document.visibilityState = "visible";
listener();
await sleep(1100);
skew += 100000; // the phone slept for 100 s
await sleep(1100);
const { hidden, asleep } = clock.stop();
Date.now = realNow;
assert.ok(hidden >= 280 && hidden < 1000, hidden);
assert.ok(asleep >= 34000 && asleep <= 38000, asleep);
assert.equal(listener, null); // it stopped listening
delete globalThis.document;
assert.deepEqual(pageClock().stop(), { hidden: 0, asleep: 0 }); // no document: never hidden
// a model request asked while the page was hidden says how long, in its own times: one that broke off then may have been
// cut by the browser (a tab in the background, a phone asleep), not by the service
globalThis.document = { visibilityState: "hidden", addEventListener: () => {}, removeEventListener: () => {} };
trace = {};
n = 0;
globalThis.fetch = async () => { await sleep(150); return streamed(sse(++n === 1 ? delta("半") : delta("答", "stop"))); };
await turn({ trace });
delete globalThis.document;
assert.deepEqual(trace.requests.map((q) => [q.failed, q.finish]), [["unfinished", undefined], [undefined, "stop"]]);
assert.ok(trace.requests.every((q) => q.hidden >= 140 && q.hidden <= q.end - q.sent + 5 && q.asleep === 0), JSON.stringify(trace.requests));
console.log("ok");
"""


def test_where_a_turns_time_goes_under_node(tmp_path):
    """The turn's trace for its record: each model request's times and end (a stall, a stop, a refusal), each call's
    waiting and running, a cut answer written on and the tools' end, and the page's own clock — hidden, asleep."""
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    shutil.copytree(ROOT / "web" / "js", tmp_path / "js")
    (tmp_path / "package.json").write_text('{"type": "module"}')
    (tmp_path / "t.mjs").write_text(NODE_TRACE, encoding="utf-8")
    run = subprocess.run([node, "t.mjs"], cwd=tmp_path, capture_output=True, text=True, timeout=120)
    assert run.returncode == 0 and run.stdout.strip() == "ok", run.stderr[-2000:]


# the answer once a turn's tools have come to an end (web/js/agent.js): asked for with none to call, told what it lacks;
# a service that calls them all the same; a turn taken up again (继续作答)
NODE_ANSWER = r"""
import assert from "node:assert/strict";
import { budgetNote, closingNote, lackingNote, resumable, resumed, resumeNote, runTurn } from "./js/agent.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = new TextEncoder();
const relayP = { id: "impf", relay: true, baseUrl: "https://relay.example/v1", model: "Tao-R1", extra_body: {},
  max_tokens_param: "max_completion_tokens", thinking_off: { thinking: { type: "disabled" } }, reasoning: "reasoning_details" };
const delta = (content, finish = null) => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish }] })}\n\n`;
const calls = (...cs) => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: cs.map(([name, args], i) => (
  { index: i, id: `c${i}`, function: { name, arguments: JSON.stringify(args) } })) }, finish_reason: "tool_calls" }] })}\n\ndata: [DONE]\n\n`;
const sse = (text) => new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode(text)); c.close(); } }),
  { status: 200, headers: { "Content-Type": "text/event-stream" } });
// a service that replies as scripted, and its last reply again and again
const scripted = (...replies) => {
  const bodies = [];
  globalThis.fetch = async (url, init) => { bodies.push(JSON.parse(init.body)); return sse(replies.length > 1 ? replies.shift() : replies[0]); };
  return bodies;
};
const told = (body) => body.messages.filter((m) => m.role === "tool").map((m) => m.content);
const search = (query) => ["classics__search", { query }];
const tools = [{ name: "classics__search", description: "检索原文", parameters: { type: "object", properties: {} } }];
// a search for 慢 is held the first time it is asked (and ends at its deadline), and answers the second; one for 缓 is
// always held; one for 断 is stopped by its runtime; a research run goes on by itself
const ran = [];
const seen = new Set();
const runtime = {
  call: (name, args) => {
    ran.push(args.query);
    if ((args.query === "慢" && !seen.has("慢")) || args.query === "缓") { seen.add(args.query); return new Promise(() => {}); }
    if (args.query === "断") return Promise.reject(new DOMException("stopped", "AbortError"));
    return Promise.resolve({ ok: true, text: "{}" });
  },
  research: (args, o) => { o.onStart(); return new Promise(() => {}); },
};
const limited = [];
const turn = (extra = {}) => runTurn({ provider: relayP, settings: { maxSteps: 2 }, route: null, runtime, tools, system: "s",
  history: [], user: { text: "问" }, signal: new AbortController().signal, limits: { tool: 200, research: 300 },
  hooks: { limit: (n, why) => limited.push(why) }, ...extra });

// all its rounds of tools used: the answer is asked for with none to call (the tools are still there: the turn's calls
// refer to them), and the model answers
let bodies = scripted(calls(search("桂枝")), calls(search("麻黄")), delta("答", "stop"));
let done = await turn();
assert.deepEqual(bodies.map((b) => [b.tool_choice, b.tools.length]), [["auto", 1], ["auto", 1], ["none", 1]]);
assert.equal(told(bodies[2]).at(-1), `{}${budgetNote(0)}`);
assert.deepEqual([done.wire.at(-1).content, done.unanswered, limited.splice(0), ran.splice(0)], ["答", false, [], ["桂枝", "麻黄"]]);
// a service that calls tools however it is asked: its calls are not run, and after two refusals the turn ends without an
// answer, told (the same search asked again in its second round is answered from the first, not run again)
bodies = scripted(calls(search("桂枝")));
done = await turn();
assert.deepEqual(bodies.map((b) => b.tool_choice), ["auto", "auto", "none", "none"]);
assert.equal(told(bodies[3]).at(-1), "ERROR: 已达到本轮工具调用的上限：请根据已有结果直接作答。");
assert.deepEqual([done.unanswered, done.rounds, limited.splice(0), ran.splice(0)], [true, 4, ["steps"], ["桂枝"]]);
// a service that refuses a request asking for no tool call (HTTP 400): that one is asked again as before, the tools
// offered (a call would be refused), and the service is not asked so again — others still are
const picky = { ...relayP, id: "picky" };
const pickyBodies = [];
let pickyReplies = [];
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  pickyBodies.push(body);
  if (body.tool_choice === "none") {
    return new Response('{"error":{"message":"tool_choice: only auto"}}', { status: 400, headers: { "Content-Type": "application/json" } });
  }
  return sse(pickyReplies.shift());
};
pickyReplies = [calls(search("桂枝")), calls(search("麻黄")), delta("答", "stop")];
const pickyTrace = {};
done = await turn({ provider: picky, trace: pickyTrace });
assert.deepEqual([pickyBodies.splice(0).map((b) => b.tool_choice), done.wire.at(-1).content, ran.splice(0)],
  [["auto", "auto", "none", "auto"], "答", ["桂枝", "麻黄"]]);
assert.deepEqual(pickyTrace.requests.map((q) => [q.round, q.attempt, q.failed || q.finish]),
  [[1, 1, "tool_calls"], [2, 1, "tool_calls"], [3, 1, "http 400"], [3, 2, "stop"]]);
pickyReplies = [calls(search("桂枝")), delta("答", "stop")];
done = await turn({ provider: picky, settings: { maxSteps: 1 } });
assert.deepEqual([pickyBodies.splice(0).map((b) => b.tool_choice), done.wire.at(-1).content, ran.splice(0)], [["auto", "auto"], "答", ["桂枝"]]);
// …a refusal of a request with its tools to call is the turn's error, as it was, asked once
let refusals = 0;
globalThis.fetch = async () => (refusals++, new Response('{"error":{"message":"bad"}}', { status: 400, headers: { "Content-Type": "application/json" } }));
await assert.rejects(turn({ provider: { ...relayP, id: "other" } }), (e) => e.status === 400);
assert.equal(refusals, 1);

// as the answer is asked for, the model is told which of the turn's calls have no result — what they asked, and how they
// ended: one asked again with the same arguments that then answered has its result
bodies = scripted(calls(search("慢"), search("断"), search("桂枝")), calls(search("慢")), calls(search("缓")), delta("答", "stop"));
done = await turn({ settings: { maxSteps: 3 } });
assert.deepEqual([bodies.map((b) => b.tool_choice), ran.splice(0)], [["auto", "auto", "auto", "none"], ["慢", "断", "桂枝", "慢", "缓"]]);
const lacked = "\n\n［这些调用没有得到结果：classics__search {\"query\":\"断\"}（已停止）、classics__search {\"query\":\"缓\"}（超时）。"
  + "回答时请说明缺了哪些结果，不要编造它们的内容］";
assert.ok(told(bodies[3]).at(-1).endsWith(`${budgetNote(0)}${lacked}`), told(bodies[3]).at(-1));
assert.ok(told(bodies[1]).every((t) => !t.includes("没有得到结果")) && told(bodies[2]).every((t) => !t.includes("没有得到结果")));
assert.ok(lackingNote([{ name: "x", args: { q: "长".repeat(200) }, status: "timeout" }]) // what it asked, cut short
  .includes(`：x {"q":"${"长".repeat(73)}…（超时）。`));
assert.equal(lackingNote([]), "");
assert.ok(lackingNote([{ name: "x", args: { q: `${"长".repeat(72)}${String.fromCodePoint(0x20000)}尾` }, status: "timeout" }]).isWellFormed()); // cut between characters
// the user asks for the answer while a search is held: the model is told once, after the note that asks for the answer;
// a call it asks for anyway is refused, and not named
const hurry = new AbortController();
bodies = scripted(calls(search("桂枝"), search("缓")), calls(search("麻黄")), delta("答", "stop"));
setTimeout(() => hurry.abort(), 100);
done = await turn({ hurry: hurry.signal });
assert.deepEqual([bodies.map((b) => b.tool_choice), ran.splice(0), limited.splice(0)], [["auto", "none", "none"], ["桂枝", "缓"], ["asked"]]);
assert.equal(told(bodies[1]).at(-1), "ERROR: 用户想先看到回答，这个调用没有等到结果。请根据已有结果作答，并在回答中说明缺少这一项。"
  + `${closingNote("asked")}\n\n［这些调用没有得到结果：classics__search {"query":"缓"}（没有等到）。回答时请说明缺了哪些结果，不要编造它们的内容］`);
assert.equal(told(bodies[2]).at(-1), "ERROR: 用户想先看到回答，不再调用工具：请根据已有结果直接作答。");
// asked for while the model writes its calls: they are not run, nor named as lacking (the answer waits on none of them)
const early = new AbortController();
const earlyReplies = [calls(search("桂枝")), delta("答", "stop")];
bodies = [];
globalThis.fetch = async (url, init) => { bodies.push(JSON.parse(init.body)); early.abort(); return sse(earlyReplies.shift()); };
done = await turn({ hurry: early.signal });
assert.deepEqual([bodies.map((b) => b.tool_choice), told(bodies[1]), ran.splice(0), limited.splice(0), done.wire.at(-1).content],
  [["auto", "none"], ["ERROR: 用户想先看到回答，不再调用工具：请根据已有结果直接作答。"], [], ["asked"], "答"]);
// a research run left to go on by itself is named as one
const later = new AbortController();
bodies = scripted(calls(["taochronos_research", { question: "桂枝汤" }]), delta("答", "stop"));
setTimeout(() => later.abort(), 100);
await turn({ hurry: later.signal });
assert.ok(told(bodies[1]).at(-1).endsWith('［这些调用没有得到结果：taochronos_research {"question":"桂枝汤"}（仍在后台运行）。回答时请说明缺了哪些结果，不要编造它们的内容］'));
limited.splice(0);

// a turn taken up again (继续作答): its messages, every call with its result, and after the last of them the note; no call
// runs again, the model is asked with none to call, and the rounds go on from where the turn was
const kept = [
  { role: "assistant", content: null, tool_calls: [{ id: "c0", type: "function", function: { name: "classics__search", arguments: '{"query":"桂枝"}' } },
    { id: "c1", type: "function", function: { name: "classics__search", arguments: '{"query":"麻黄"}' } }] },
  { role: "tool", tool_call_id: "c0", content: "{}" }]; // the second call has no result: the turn stopped before it had one
bodies = scripted(delta("答", "stop"));
const trace = {};
done = await turn({ resume: kept, rounds: 3, trace });
assert.equal(bodies.length, 1);
assert.deepEqual([bodies[0].tool_choice, bodies[0].messages.map((m) => m.role)], ["none", ["system", "user", "assistant", "tool", "tool"]]);
assert.deepEqual(told(bodies[0]), ["{}", `（此调用已中止，没有结果）\n\n${resumeNote()}`]);
assert.deepEqual([done.rounds, done.unanswered, done.wire.map((m) => m.role), ran.splice(0), limited.splice(0)],
  [4, false, ["assistant", "tool", "tool", "assistant"], [], []]);
assert.deepEqual([trace.requests.map((q) => q.round), trace.events.map((e) => e.what)], [[4], ["resume"]]);
assert.deepEqual([kept.length, kept[1].content], [2, "{}"]); // what the page kept is as it was
// …stopped before it began: nothing is asked, and the turn has nothing new (the page keeps what it had)
const gone = new AbortController();
gone.abort();
bodies = scripted(delta("答", "stop"));
done = await turn({ resume: kept, rounds: 3, signal: gone.signal });
assert.deepEqual([bodies.length, done.wire], [0, []]);
// …from a service that calls tools however it is asked: refused twice, and it ends without an answer, as it began
bodies = scripted(calls(search("桂枝")));
done = await turn({ resume: kept, rounds: 3 });
assert.deepEqual([bodies.map((b) => b.tool_choice), done.unanswered, done.rounds, ran.splice(0), limited.splice(0)],
  [["none", "none"], true, 5, [], []]);
assert.equal(told(bodies[1]).at(-1), "ERROR: 用户想先看到回答，不再调用工具：请根据已有结果直接作答。");
// what can be taken up again: a turn that ends on its tools' results, or on a reply whose calls have none — Claude's too
const claudeKept = [
  { role: "assistant", content: [{ type: "thinking", thinking: "想", signature: "s" }, { type: "tool_use", id: "t1", name: "classics__search", input: {} }] },
  { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "{}" }] }];
assert.deepEqual([resumable(kept, "openai"), resumable(kept.slice(0, 1), "openai"), resumable([], "openai"), resumable(undefined, "openai"),
  resumable([{ role: "assistant", content: "答" }], "openai"),
  resumable([...kept, { role: "tool", tool_call_id: "c1", content: "{}" }, { role: "assistant", content: "部分" },
    { role: "user", content: "［提示：上面的回答在输出上限处被截断了。］" }], "openai"), // a cut answer to write on: 重试 is for that
  resumable(claudeKept, "anthropic"), resumable(claudeKept.slice(0, 1), "anthropic"),
  resumable([{ role: "assistant", content: [{ type: "text", text: "答" }] }], "anthropic"), resumable(kept, "anthropic")],
  [true, true, false, false, false, false, true, true, false, false]);
assert.equal(resumed(claudeKept, "anthropic").at(-1).content.at(-1).content, `{}\n\n${resumeNote()}`);
assert.equal(claudeKept[1].content[0].content, "{}");
assert.deepEqual(resumed(claudeKept.slice(0, 1), "anthropic").at(-1), { role: "user", content: [
  { type: "tool_result", tool_use_id: "t1", content: `（此调用已中止，没有结果）\n\n${resumeNote()}`, is_error: true }] });
assert.deepEqual(resumed([claudeKept[0], { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "{}" }] }] }],
  "anthropic").at(-1).content[0].content, [{ type: "text", text: "{}" }, { type: "text", text: `\n\n${resumeNote()}` }]);
assert.equal(resumeNote(), "［提示：上一次作答没有完成，工具不再调用。请根据上面已有的工具结果直接作答；没有得到的结果，请在回答中说明缺了什么，不要编造］");
await sleep(400); // the research left to go on reaches its deadline
console.log("ok");
"""


def test_the_answer_once_the_tools_stop_under_node(tmp_path):
    """Once a turn's tools have come to an end — its rounds used, the answer asked for — the model is asked with none to
    call and told which calls have no result; a service that calls them anyway is refused, and the turn ends unanswered;
    a turn taken up again runs no call and goes on from its rounds, from what can be taken up (Claude's too)."""
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    shutil.copytree(ROOT / "web" / "js", tmp_path / "js")
    (tmp_path / "package.json").write_text('{"type": "module"}')
    (tmp_path / "t.mjs").write_text(NODE_ANSWER, encoding="utf-8")
    run = subprocess.run([node, "t.mjs"], cwd=tmp_path, capture_output=True, text=True, timeout=120)
    assert run.returncode == 0 and run.stdout.strip() == "ok", run.stderr[-2000:]


NODE_PAUSE = r"""
import assert from "node:assert/strict";
import { ProviderError } from "./js/llm/openai.js";
import { pause, pausedNow, pauseText, pauseUntil, untilText } from "./js/pause.js";

// this browser's storage
const kept = new Map();
globalThis.localStorage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => void kept.set(k, String(v)),
  removeItem: (k) => void kept.delete(k) };
const now = Date.UTC(2026, 9, 23, 8, 0);
const spent = (s) => new ProviderError("今天的免费额度已用完", { status: 429, kind: "daily_limit", retryAfter: s });

// a refusal that says when to come back pauses its service until then, a day at most; one that does not, none
assert.deepEqual([pauseUntil(spent(3600), now), pauseUntil(spent(90000), now), pauseUntil(spent(null), now), pauseUntil(spent(0), now),
  pauseUntil(new Error("x"), now)], [now + 3600000, now + 86400000, null, null, null]);
assert.equal(pause("default", spent(null), "额度已用完", now), null);
assert.equal(pausedNow("default", now), null);
assert.deepEqual(pause("default", spent(3600), "额度已用完", now), { until: now + 3600000, message: "额度已用完" });
// the service's alone, while it lasts
assert.deepEqual([pausedNow("default", now + 3599999), pausedNow("openai", now)], [{ until: now + 3600000, message: "额度已用完" }, null]);
pause("openai", spent(60), "请求太频繁", now);
assert.deepEqual(Object.keys(JSON.parse(kept.get("tc.pause"))), ["default", "openai"]);
// an ended pause goes, the other stays; the last gone, nothing is kept
assert.equal(pausedNow("openai", now + 60000), null);
assert.deepEqual(Object.keys(JSON.parse(kept.get("tc.pause"))), ["default"]);
assert.ok(pausedNow("default", now + 60000));
// kept in this browser: a page opened again (the module loaded afresh) is still paused
const reloaded = await import("./js/pause.js?reloaded");
assert.deepEqual(reloaded.pausedNow("default", now + 60000), { until: now + 3600000, message: "额度已用完" });
assert.equal(reloaded.pausedNow("default", now + 3600000), null);
assert.equal(kept.has("tc.pause"), false);
// what an older or another page left there that is no pause is none
kept.set("tc.pause", JSON.stringify("暂停"));
assert.equal((await import("./js/pause.js?garbled")).pausedNow("default", now), null);
// a browser that keeps nothing (private mode): the pause holds while the page is open
globalThis.localStorage = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); }, removeItem() { throw new Error("denied"); } };
const kept_nothing = await import("./js/pause.js?private");
kept_nothing.pause("default", spent(600), "额度已用完", now);
assert.equal(kept_nothing.pausedNow("default", now + 1000)?.until, now + 600000);
// until when, as a visitor reads it: the time, and the day when it is not today
const at = now + 3600000;
const time = new Date(at).toLocaleString("zh-CN", { hour: "2-digit", minute: "2-digit" });
const day = new Date(at).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
assert.deepEqual([untilText(at, at - 60000), untilText(at, at - 86400000)], [time, day]);
assert.equal(pauseText({ until: at, message: "额度已用完" }, at - 60000), `暂停到 ${time}，不再发送请求：额度已用完`);
// a long refusal (a provider's own words) is cut short: the turn's notice has it whole
assert.equal(pauseText({ until: at, message: "长".repeat(300) }, at - 60000), `暂停到 ${time}，不再发送请求：${"长".repeat(199)}…`);
console.log("ok");
"""


def test_a_service_that_says_when_to_come_back_is_paused_under_node(tmp_path):
    """A refusal that says when to come back (Retry-After) pauses its service until then, a day at most, and one that
    does not, none; the pause is that service's alone, kept in this browser across a reload (in memory where the browser
    keeps nothing), gone once over; the page says until when."""
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    shutil.copytree(ROOT / "web" / "js", tmp_path / "js")
    (tmp_path / "package.json").write_text('{"type": "module"}')
    (tmp_path / "t.mjs").write_text(NODE_PAUSE, encoding="utf-8")
    run = subprocess.run([node, "t.mjs"], cwd=tmp_path, capture_output=True, text=True, timeout=120, env={**os.environ, "TZ": "Asia/Shanghai"})
    assert run.returncode == 0 and run.stdout.strip() == "ok", run.stderr[-2000:]


NODE_QUESTIONS = r"""
import assert from "node:assert/strict";

// this browser's storage, its address bar, and the site's server (this origin's /api/questions…)
const kept = new Map();
globalThis.localStorage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => void kept.set(k, String(v)),
  removeItem: (k) => void kept.delete(k) };
const addressed = [];
globalThis.history = { state: { at: "here" }, replaceState: (state, _title, url) => void addressed.push([state, url]) };
let answers = [];
const asked = [];
globalThis.fetch = async (url, init = {}) => {
  asked.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null, type: init.headers?.["Content-Type"] || null,
    credentials: init.credentials });
  const next = answers.shift();
  if (!next) throw new TypeError("Failed to fetch");
  const [status, body] = next;
  await new Promise((r) => setTimeout(r, 5));
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
};
const Q = await import("./js/questions.js");
const { questions } = Q;
const invite = () => JSON.parse(kept.get("tc.invite") ?? "null");

const now = Date.UTC(2026, 11, 9, 10, 0);
const resets = Date.UTC(2026, 11, 10);
const STATE = { unlimited: false, per_day: 3, per_invite: 10, welcome: 10, new_days: 7, day: "2026-12-09", used: 1, free_left: 2,
  invited: 2, welcomed: false, bonus: 20, bonus_left: 7, left: 9, resets, code: "abcd2345", link: "https://chat.impf.ai/?invite=abcd2345" };

// ---- a link's invitation: kept for whoever signs in here, taken out of the address (its other parts left), once
assert.equal(Q.capture("https://chat.impf.ai/?lang=en&invite=WXYZ6789#/c/c_1", now), "wxyz6789");
assert.deepEqual(invite(), { code: "wxyz6789", at: now });
assert.deepEqual(addressed.pop(), [{ at: "here" }, "/?lang=en#/c/c_1"]);
assert.equal(Q.capture("https://chat.impf.ai/?lang=en#/c/c_1", now), null); // no invitation: the address is left alone
assert.equal(addressed.length, 0);
// what is not a code (0, 1, l, o, i cannot be in one; eight letters exactly) is taken out of the address and not kept
for (const bad of ["abcd0123", "abcd234", "abcd23456", "abcdl234", "", "<script>"]) {
  assert.equal(Q.capture(`https://chat.impf.ai/?invite=${encodeURIComponent(bad)}`, now + 1), null, bad);
  assert.deepEqual(addressed.pop(), [{ at: "here" }, "/"]);
}
assert.deepEqual(invite(), { code: "wxyz6789", at: now });
// kept thirty days at most; what an older or another page left there that is no code is forgotten
assert.deepEqual(Q.held(now + 29 * 86400000), { code: "wxyz6789", at: now });
assert.equal(Q.held(now + 30 * 86400000), null);
assert.equal(kept.has("tc.invite"), false);
kept.set("tc.invite", JSON.stringify("wxyz6789"));
assert.equal(Q.held(now), null);
assert.equal(kept.has("tc.invite"), false);

// ---- the person's state: read from this origin with the session's cookie; listeners told; one look at a time
let told = 0;
const stop = Q.onChange(() => { told += 1; });
answers = [[200, STATE]];
const [a, b] = await Promise.all([Q.refresh(), Q.refresh()]);
assert.equal(a, b);
assert.deepEqual(asked.map((r) => [r.url, r.method, r.credentials]), [["/api/questions", "GET", "same-origin"]]);
assert.deepEqual([questions.status, questions.failed, told], ["on", false, 1]);
assert.deepEqual(questions.state, STATE);
assert.ok(questions.at > 0);
// what the composer shows: the questions left and what they are made of; set apart when one is left; the notice once none
// is (when they come back, in this page's time, and what an invitation adds); nothing for another service than the
// default one, or once the day the state is of has ended
assert.deepEqual(Q.reminder(true, now), { kind: "line", low: false, text: "今天还可提问 9 次（今日免费 2 次 + 额外提问 7 次）" });
assert.deepEqual(Q.reminder(false, now), { kind: "none" });
assert.deepEqual(Q.reminder(true, resets), { kind: "none" });
const back = new Date(resets).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const variants = [
  [{ left: 1, free_left: 1, bonus: 0, bonus_left: 0 }, { kind: "line", low: true, text: "今天还可提问 1 次（每天免费 3 次）" }],
  [{ left: 1, free_left: 0, bonus_left: 1 }, { kind: "line", low: true, text: "今天还可提问 1 次（今日免费 0 次 + 额外提问 1 次）" }],
  [{ left: 0, free_left: 0, bonus: 0, bonus_left: 0, used: 3 },
    { kind: "spent", text: `今天的 3 次免费提问已用完，${back} 恢复。每邀请一位新朋友注册登录，你多得 10 次额外提问，朋友也得 10 次，永不过期。` }],
  [{ left: 0, free_left: 0, bonus: 20, bonus_left: 0 },
    { kind: "spent", text: `今天的 3 次免费提问和 20 次额外提问都已用完，${back} 恢复免费提问。每邀请一位新朋友注册登录，你多得 10 次额外提问，朋友也得 10 次，永不过期。` }],
  // what the server says the rules are, it says: another number of extra questions for each side
  [{ left: 0, free_left: 0, bonus: 0, bonus_left: 0, per_invite: 6, welcome: 4 },
    { kind: "spent", text: `今天的 3 次免费提问已用完，${back} 恢复。每邀请一位新朋友注册登录，你多得 6 次额外提问，朋友也得 4 次，永不过期。` }],
];
for (const [change, shown] of variants) {
  answers = [[200, { ...STATE, ...change }]];
  await Q.refresh();
  assert.deepEqual(Q.reminder(true, now), shown);
}
assert.equal(Q.ruleText(), "每位新朋友（注册不满 7 天）通过你的链接或二维码登录后，你多得 6 次额外提问，朋友也得 4 次；永不过期，可累加。");
answers = [[200, STATE]];
await Q.refresh();
assert.equal(Q.ruleText(), "每位新朋友（注册不满 7 天）通过你的链接或二维码登录后，你多得 10 次额外提问，朋友也得 10 次；永不过期，可累加。");
// a state as the server said it before extra questions lasted (a month's, with when it ended): read for what it still
// means; the newcomer's welcome, not said, is the rule as deployed
answers = [[200, { ...STATE, welcome: undefined, welcomed: undefined, invited_total: 5, month_ends: Date.UTC(2027, 0, 1) }]];
await Q.refresh();
assert.deepEqual(questions.state, { ...STATE, welcome: 10, welcomed: false });
// someone who came by an invitation, on the sign-in screen: the rules as deployed
assert.equal(Q.welcomeText(), "朋友邀请你来道乃久：注册并登录后，你会得到 10 次额外提问，朋友也多得 10 次，永不过期。");
// a super VIP: no limit, nothing shown — but a link to invite with all the same
const VIP = { ...STATE, unlimited: true, per_day: null, used: null, free_left: null, bonus: null, bonus_left: null, left: null };
answers = [[200, VIP]];
await Q.refresh();
assert.deepEqual([questions.status, questions.state.unlimited, questions.state.left, questions.state.link, Q.reminder(true, now)],
  ["on", true, null, STATE.link, { kind: "none" }]);
assert.equal(Q.dailyReminder("usr_x"), null);
// the server unavailable (503, the network): the last state kept, the look marked failed (watch() asks again later)
answers = [[200, STATE], [503, { error: "unavailable" }]];
await Q.refresh();
const before = told;
await Q.refresh();
assert.deepEqual([questions.status, questions.failed, questions.state.left, told], ["on", true, 9, before + 1]);
answers = [];
await Q.refresh(); // fetch fails outright
assert.deepEqual([questions.status, questions.failed, questions.state.left], ["on", true, 9]);
// the session ended: nothing known until it is read again
answers = [[401, { error: "sign_in" }]];
await Q.refresh();
assert.deepEqual([questions.status, questions.state, Q.reminder(true, now)], ["unknown", null, { kind: "none" }]);
// the site counts nothing here: 404 questions_off, another server's 404, a host's own page for the path, an odd state
for (const off of [[404, { error: "questions_off" }], [404, "Not Found"], [200, "<!doctype html><title>道乃久</title>"], [200, { ok: true }],
  [200, { ...STATE, left: -1 }], [405, {}]]) {
  answers = [[200, STATE], off];
  await Q.refresh();
  await Q.refresh();
  assert.deepEqual([questions.status, questions.state, Q.reminder(true, now)], ["off", null, { kind: "none" }], JSON.stringify(off));
}
// a link that is not a web address, a code that is not one, are not kept
answers = [[200, { ...STATE, link: "javascript:alert(1)", code: "ABCD" }]];
await Q.refresh();
assert.deepEqual([questions.state.link, questions.state.code], [undefined, undefined]);
stop();

// ---- the claim: the code sent once, as JSON; every final answer forgets it, no answer keeps it for the next page
const hold = (code = "wxyz6789") => kept.set("tc.invite", JSON.stringify({ code, at: Date.now() }));
answers = [[200, STATE]];
await Q.refresh();
asked.length = 0;
assert.equal(await Q.claim(), null); // nothing held: nothing asked
assert.equal(asked.length, 0);
hold();
answers = [[200, { ok: true }]];
const [c1, c2] = await Promise.all([Q.claim(), Q.claim()]);
assert.deepEqual([c1, c2], ["ok", "ok"]);
assert.deepEqual(asked.map((r) => [r.url, r.method, r.type, r.body, r.credentials]),
  [["/api/questions/claim", "POST", "application/json", { code: "wxyz6789" }, "same-origin"]]);
assert.equal(kept.has("tc.invite"), false);
assert.equal(Q.outcomeText("ok"), "邀请已接受：你得到 10 次额外提问，邀请你的朋友也多得 10 次，都永不过期。");
for (const error of ["self", "already", "not_new", "unknown_code", "something_new"]) {
  hold();
  answers = [[200, { ok: false, error }]];
  assert.equal(await Q.claim(), error === "something_new" ? "unknown_code" : error);
  assert.equal(kept.has("tc.invite"), false, error);
}
assert.deepEqual(["self", "already", "not_new", "unknown_code"].map((o) => Q.outcomeText(o)), [
  "这是你自己的邀请链接：发给朋友，他们注册登录后你就能多问。",
  "你已经接受过一次邀请：每个账户只能接受一次。",
  "这个邀请没有计入：只有注册不满 7 天的新账户通过邀请链接登录才算。",
  "邀请链接无效：请向朋友要一个新的链接。"]);
// a refusal of the code itself is final too; the server unavailable, the network, the session ended, the site not
// counting yet, too many requests: kept, for the next page
hold();
answers = [[400, { error: "code" }]];
assert.equal(await Q.claim(), null);
assert.equal(kept.has("tc.invite"), false);
for (const none of [[503, { error: "unavailable" }], [401, { error: "sign_in" }], [404, { error: "questions_off" }], [429, {}], null]) {
  hold();
  answers = none ? [none] : [];
  assert.equal(await Q.claim(), null, JSON.stringify(none));
  assert.equal(invite()?.code, "wxyz6789", JSON.stringify(none));
}
// one's own link, opened here: never sent, and never kept
asked.length = 0;
hold("abcd2345");
assert.equal(await Q.claim(), "self");
assert.deepEqual([asked.length, kept.has("tc.invite")], [0, false]);
assert.equal(Q.capture("https://chat.impf.ai/?invite=abcd2345", now), null);
assert.equal(kept.has("tc.invite"), false);

// ---- the relay's refusal over the limit (429 question_limit): the page's own words, from what it said; shown at once
const { ProviderError, streamChat } = await import("./js/llm/openai.js");
const { retryWait } = await import("./js/agent.js");
const spent = { ...STATE, code: undefined, link: undefined, used: 3, free_left: 0, bonus: 0, bonus_left: 0, left: 0, invited: 0 };
delete spent.code; delete spent.link;
globalThis.fetch = async () => new Response(JSON.stringify({ error: { type: "question_limit", message: "今天的 3 次免费提问已用完。", questions: spent } }),
  { status: 429, headers: { "Content-Type": "application/json", "Retry-After": "50400" } });
const relayP = { id: "impf", relay: true, baseUrl: "https://relay.example/v1", model: "Tao-R1", extra_body: {}, max_tokens_param: "max_completion_tokens" };
const err = await streamChat({ provider: relayP, messages: [], tools: [], settings: {} }).catch((e) => e);
assert.ok(err instanceof ProviderError);
assert.deepEqual([err.status, err.kind, err.retryable, err.retryAfter, err.questions, err.body], [429, "question_limit", false, 50400, spent, ""]);
assert.equal(retryWait(err, 1), null); // not asked again: the same refusal until the day ends or a friend is invited
assert.equal(Q.limitText(err.questions, err.retryAfter, now), `今天的 3 次免费提问已用完，${back} 恢复。每邀请一位新朋友注册登录，你多得 10 次额外提问，朋友也得 10 次，永不过期。`);
Q.refused(err.questions);
assert.deepEqual([questions.status, questions.state.left, questions.state.link, Q.reminder(true, now).kind], ["on", 0, STATE.link, "spent"]);
// a refusal that says nothing of the person: the rules, back at the time the refusal said
questions.state = null;
const later = new Date(now + 3600000).toLocaleString("zh-CN", { hour: "2-digit", minute: "2-digit" });
assert.equal(Q.limitText(null, 3600, now), `今天的 3 次免费提问已用完，${later} 恢复。每邀请一位新朋友注册登录，你多得 10 次额外提问，朋友也得 10 次，永不过期。`);
// another service's 429 with the same word is that service's own: nothing of the person is read from it
globalThis.fetch = async () => new Response(JSON.stringify({ error: { type: "question_limit", questions: spent } }), { status: 429 });
const other = await streamChat({ provider: { ...relayP, id: "deepseek", relay: false }, messages: [], tools: [], settings: {} }).catch((e) => e);
assert.equal(other.questions, null);

// ---- the rules, once a UTC day and to each person
answers = [[200, STATE]];
globalThis.fetch = async () => new Response(JSON.stringify(STATE), { status: 200 });
await Q.refresh();
assert.equal(Q.dailyReminder("usr_a"), "每天可免费提问 3 次；每邀请一位新朋友注册登录，你多得 10 次额外提问，朋友也得 10 次，永不过期。");
assert.deepEqual([Q.dailyReminder("usr_a"), typeof Q.dailyReminder("usr_b")], [null, "string"]);
globalThis.fetch = async () => new Response(JSON.stringify({ ...STATE, day: "2026-12-10", resets: resets + 86400000 }), { status: 200 });
await Q.refresh();
assert.equal(typeof Q.dailyReminder("usr_a"), "string");

// ---- the invitation link's QR code (qr.js): made here, the smallest version that holds it; its three finder patterns
// where the standard puts them; the quiet zone around in the path; nothing but a web address's characters taken
const { qrModules, qrPath, QUIET } = await import("./js/qr.js");
const grid = await qrModules(STATE.link);
assert.deepEqual([grid.length, grid.every((row) => row.length === 29)], [29, true]); // version 3
const finder = (r0, c0) => [0, 1, 2, 3, 4, 5, 6].every((r) => [0, 1, 2, 3, 4, 5, 6].every((c) =>
  grid[r0 + r][c0 + c] === (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4))));
assert.ok(finder(0, 0) && finder(0, 22) && finder(22, 0) && !finder(22, 22));
// the timing patterns: dark and light by turns between the finders
assert.ok([...Array(13).keys()].every((i) => grid[6][8 + i] === (i % 2 === 0) && grid[8 + i][6] === (i % 2 === 0)));
assert.deepEqual(await qrModules(STATE.link), grid); // the same link, the same code
assert.equal((await qrModules("https://chat.impf.ai/?invite=wxyz6789")).length, 29);
assert.ok((await qrModules(`https://chat.impf.ai/${"p".repeat(120)}?invite=abcd2345`)).length > 29);
const d = qrPath(grid);
assert.ok(d.startsWith(`M${QUIET} ${QUIET}h7v1h-7z`), d.slice(0, 40));
assert.equal(QUIET, 4);
for (const bad of ["", "https://例子.cn/?invite=abcd2345", "a\nb"]) await assert.rejects(qrModules(bad), TypeError, JSON.stringify(bad));
// the share card's words, cut into lines: at word boundaries (also in Chinese), no line wider than its room unless a
// word is, a word wider than a line cut where it must be, punctuation never at a line's start
const { wrapLines } = await import("./js/qr.js");
const g = { measureText: (s) => ({ width: [...s].length * 10 }) };
const zh = wrapLines(g, "扫码注册，即得 10 次额外提问，永不过期", 80);
assert.equal(zh.join("").replace(/\s/g, ""), "扫码注册，即得10次额外提问，永不过期");
assert.ok(zh.length > 1 && zh.every((l) => !/^[，。]/.test(l) && [...l].length <= 9), JSON.stringify(zh));
const en = wrapLines(g, "Scan to register and get 10 extra questions that never expire", 200);
assert.equal(en.join(" "), "Scan to register and get 10 extra questions that never expire");
assert.ok(en.every((l) => l.length <= 20 && l === l.trim()), JSON.stringify(en));
assert.deepEqual(wrapLines(g, "a".repeat(25), 100), ["a".repeat(10), "a".repeat(10), "a".repeat(5)]);
assert.deepEqual(wrapLines(g, "短句", 100), ["短句"]);
console.log("ok");
"""


def test_questions_a_day_and_invitations_under_node(tmp_path):
    """questions.js: an invitation link's code kept for whoever signs in here (thirty days at most, never their own) and
    taken out of the address; the person's questions of the day read from the site (one look at a time), the last state
    kept while the server is unavailable, nothing shown where the site counts none or for an unlimited person; the line by
    the composer and the notice once none is left; the claim sent once, its code forgotten on every final answer and kept
    on none; the relay's refusal over the limit (429 question_limit) not asked again, and said in the page's own words
    from what it said of the person; the rules told once a UTC day, and to someone who came by an invitation; the
    invitation link's QR code made in the page (qr.js), its finder and timing patterns where the standard puts them, and
    the share card's words cut into lines."""
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    shutil.copytree(ROOT / "web" / "js", tmp_path / "js")
    (tmp_path / "package.json").write_text('{"type": "module"}')
    (tmp_path / "t.mjs").write_text(NODE_QUESTIONS, encoding="utf-8")
    run = subprocess.run([node, "t.mjs"], cwd=tmp_path, capture_output=True, text=True, timeout=120, env={**os.environ, "TZ": "UTC"})
    assert run.returncode == 0 and run.stdout.strip() == "ok", run.stderr[-2000:]


NODE_CONTEXT = r"""
import assert from "node:assert/strict";
import { compactResult, CONTEXT_TOKENS, contextBudget, fitRequest, messageTokens, QUESTION, tokensOf } from "./js/context.js";
import { buildHistory, reviewNote, runTurn } from "./js/agent.js";

const size = (msgs) => msgs.reduce((a, m) => a + messageTokens(m), 0);
const said = (text) => text.slice(text.indexOf("\n\n［") + 2); // what a compact result says of itself, and what follows
const bodyOf = (text) => JSON.parse(text.slice(0, text.indexOf("\n\n［")));
const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

// the budget: the visitor's number (8000 at least), else one for the service
assert.deepEqual(CONTEXT_TOKENS, { claude: 200000, other: 128000 });
assert.deepEqual([contextBudget({}, { format: "anthropic" }), contextBudget({ contextTokens: null }, { format: "openai" }),
  contextBudget({}, { format: "anthropic", custom: true }), contextBudget({ contextTokens: 50000 }, {}), contextBudget({ contextTokens: 100 }, {}),
  contextBudget({ contextTokens: "x" }, { format: "anthropic" })], [200000, 128000, 128000, 50000, 8000, 200000]);
// tokens, estimated high: a Chinese character one, three others one; an image as an image, however long its data
assert.deepEqual([tokensOf("桂枝汤"), tokensOf("abcdef"), tokensOf("桂枝 ab"), tokensOf({ a: 1 })], [3, 2, 3, 3]);
const picture = (n) => ({ role: "user", content: [{ type: "text", text: "看图" }, { type: "image_url", image_url: { url: `data:image/png;base64,${"A".repeat(n)}` } }] });
const claudePicture = { role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: "A".repeat(300000) } },
  { type: "text", text: "看图" }] };
assert.equal(messageTokens(picture(10)), messageTokens(picture(300000)));
for (const m of [picture(300000), claudePicture]) assert.ok(messageTokens(m) > 1600 && messageTokens(m) < 1700, messageTokens(m));

// a result made compact: still JSON, every field, its numbers, short lists whole, its notes longer than other words, a
// passage met again by its id and place with what is said of it there, and every passage it named, kept or listed
const LICENSE = "Underlying works are pre-1900 public-domain texts; this excerpt transcription is released under CC0-1.0";
const card = (i, more = {}) => ({ passage_id: `shanghanlun.c${String(i).padStart(3, "0")}`, book_id: "shanghanlun", title: "伤寒论",
  dynasty: "东汉", years: [200, 219], locator: `《伤寒论》第${i}条`, quote: "太阳之为病，脉浮，头项强痛而恶寒。".repeat(3),
  source: "TaoChronos demonstration corpus", license: LICENSE, ...more });
const NOTE = `按成书年代排列；${"只统计写出组成的条文，".repeat(25)}`;
const found = { query: { q: "太阳病" }, hits: Array.from({ length: 30 }, (_, i) => card(i + 1)), earliest: card(1, { name_form: "桂枝汤方" }),
  quoted: card(1, { quote: "太阳中风" }), years: [200, 219], books: ["shanghanlun", "jingui", "wenbing"], total: 30, note: NOTE };
const text = JSON.stringify(found);
const short = compactResult(text);
const kept = bodyOf(short);
assert.ok(JSON.stringify(kept).length <= 1500 && short.length < text.length / 3, `${short.length} of ${text.length}`);
assert.deepEqual(Object.keys(kept), Object.keys(found));
assert.deepEqual([kept.total, kept.years, kept.books, kept.query], [30, [200, 219], found.books, { q: "太阳病" }]);
assert.ok(kept.note.startsWith(NOTE.slice(0, 240)) && NOTE.length > 250, kept.note);
assert.match(kept.hits.at(-1), /^…（另有 \d+ 项未显示）$/);
assert.deepEqual([kept.earliest, kept.quoted], [{ passage_id: "shanghanlun.c001", locator: "《伤寒论》第1条", name_form: "桂枝汤方" },
  { passage_id: "shanghanlun.c001", locator: "《伤寒论》第1条", quote: "太阳中风" }]);
const shown = kept.hits.filter((c) => typeof c === "object").map((c) => c.passage_id);
const others = found.hits.map((c) => c.passage_id).filter((id) => !shown.includes(id));
assert.ok(shown.length && others.length);
assert.equal(said(short), `［这条工具结果为节省上下文已精简：原长 ${text.length} 字符；上面保留了它的结构，长的列表和文字只留开头；其中还提到这些段落：`
  + `${others.join("、")}。需要细节时，可按段落号读原文，或以同样的参数再调用一次］`);
// the notes the page added to it are kept as they were, after its own
const told = `${text}\n\n［提示：回答这个问题还可再调用 1 轮工具，请在用完之前作答］`;
assert.equal(compactResult(told), `${short}\n\n［提示：回答这个问题还可再调用 1 轮工具，请在用完之前作答］`);
// a record keeps every field (a note a little over its words whole); a list's passage ids are passages it names; it is
// trimmed no more than it must be
const record = { ...Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`f${i}`, "字".repeat(300)])), note: "注".repeat(245) };
const fields = bodyOf(compactResult(JSON.stringify(record)));
assert.deepEqual([Object.keys(fields), fields.note, fields.f0.length > 40], [Object.keys(record), record.note, true]);
const evidence = { passage_ids: Array.from({ length: 300 }, (_, i) => `shanghanlun.c${String(i).padStart(3, "0")}`) };
assert.ok(said(compactResult(JSON.stringify(evidence))).includes("、shanghanlun.c299") === false
  && said(compactResult(JSON.stringify(evidence))).includes("shanghanlun.c012、shanghanlun.c013"));
const loose = JSON.stringify({ hits: [0, 1, 2].map((i) => ({ passage_id: `p${i}`, quote: "字".repeat(500) })) });
assert.ok(loose.length > 1500 && bodyOf(compactResult(loose)).hits.every((c) => c.quote === `${"字".repeat(400)}…（共 500 字）`));
const within = `${JSON.stringify({ t: "x".repeat(450) })}\n\n［提示：${"很".repeat(2000)}］`;
assert.equal(compactResult(within), within);
// an identifier is never cut; more passages than it lists, counted; a table (more fields than a record has) trimmed like
// a list; a character written as two never split
const long = "zhongyi.collection.mingqing-reprint.volume12.chapter3.section2.passage";
const ids = bodyOf(compactResult(JSON.stringify({ hits: Array.from({ length: 100 }, (_, i) => card(i, { passage_id: `${long}${i}` })) }), 600));
assert.ok(ids.hits[0].quote.length < 50 && ids.hits[0].passage_id === `${long}0`, JSON.stringify(ids.hits[0])); // its words cut, its id whole
const many = compactResult(JSON.stringify({ hits: Array.from({ length: 100 }, (_, i) => card(i + 1)) }));
const listed = bodyOf(many).hits.length - 1;
assert.ok(many.includes(`等 ${100 - listed} 段。`) && said(many).split("、").length === 60, said(many));
const table = bodyOf(compactResult(JSON.stringify({ doses: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`${i + 1}两`, i])) })));
assert.deepEqual([Object.keys(table.doses).length, table.doses["…"]], [13, "另有 288 个字段未显示"]);
for (const rare of [JSON.stringify({ hits: Array.from({ length: 20 }, () => ({ quote: `a${"𠀀".repeat(300)}` })) }), `a${"𠀀".repeat(1000)}`]) {
  assert.ok(!LONE.test(compactResult(rare)));
}
// a text that is not JSON: its start; a result within its room, or one that trimming would not shorten, as it was
const error = `ERROR: ${"运行时出错。".repeat(400)}`;
assert.equal(compactResult(error), `${error.slice(0, 1500)}\n\n［这条工具结果为节省上下文已截短：原长 ${error.length} 字符，上面是它的开头。需要细节时，请以同样的参数再调用一次］`);
const dense = JSON.stringify(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`f${i}`, Object.fromEntries(Array.from({ length: 20 }, (_, j) => [`g${j}`, i * 100 + j]))])));
assert.ok(dense.length > 1500);
for (const same of ['{"a":1}', dense]) assert.equal(compactResult(same), same);
assert.equal(compactResult(text, 100000), text);

// the conversation so far: its questions marked (never sent), its results made compact by their shape
const relayP = { id: "impf", relay: true, baseUrl: "https://relay.example/v1", model: "Tao-R1", extra_body: {},
  max_tokens_param: "max_completion_tokens", reasoning: "reasoning_details" };
const big = (k) => JSON.stringify({ query: { q: `问${k}` }, hits: Array.from({ length: 30 }, (_, i) => card(100 * k + i)), total: 30 });
const wireOf = (k, answer) => [
  { role: "assistant", content: "", tool_calls: [{ id: `t${k}`, type: "function", function: { name: "classics__search", arguments: "{}" } }] },
  { role: "tool", tool_call_id: `t${k}`, content: big(k) },
  { role: "assistant", content: `<think>想一想</think>${answer}` },
];
const conversation = (answer) => [1, 2, 3].flatMap((k) => [{ role: "user", text: `问${k}` },
  { role: "assistant", wire: wireOf(k, answer(k)), wireFormat: "openai", wireProvider: "impf" }]);
const history = buildHistory(conversation((k) => `答${k}`), relayP);
assert.deepEqual(history.map((m) => Boolean(m[QUESTION])), [1, 2, 3].flatMap(() => [true, false, false, false]));
assert.equal(JSON.stringify(history[0]), '{"role":"user","content":"问1"}');
assert.ok(history[2].content.length < 3500 && said(history[2].content).startsWith(`［这条工具结果为节省上下文已精简：原长 ${big(1).length} 字符`));
assert.equal(bodyOf(history[2].content).total, 30);

// a request within the budget sends all; past it, in order: earlier turns as their questions and answers, the turn's
// earlier results made compact, the oldest turns left out (and the model told), the last round's results
// one result trimming leaves long (numbers that cannot be trimmed): made compact once, from its own text (made compact
// again, its lists would say they left out fewer than they did)
const stubborn = JSON.stringify(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`f${i}`,
  { n: Array.from({ length: 50 }, (_, k) => ({ k, v: 1000 + k, w: 2000 + k })), ...Object.fromEntries(Array.from({ length: 20 }, (_, k) => [`g${k}`, 1000 + k])) }])));
assert.ok(compactResult(stubborn) !== stubborn && JSON.stringify(bodyOf(compactResult(stubborn))).length > 1500);
assert.ok(bodyOf(compactResult(stubborn)).f0.n[1] === "…（另有 49 项未显示）" && compactResult(compactResult(stubborn)) !== compactResult(stubborn));
const round = (r) => [
  { role: "assistant", content: "", tool_calls: [0, 1].map((j) => ({ id: `r${r}c${j}`, type: "function", function: { name: "classics__search", arguments: `{"q":"${r}${j}"}` } })) },
  ...[0, 1].map((j) => ({ role: "tool", tool_call_id: `r${r}c${j}`, content: r === 1 && j === 1 ? stubborn : big(10 * r + j) })),
];
const turn = [1, 2, 3].flatMap(round);
const before = JSON.stringify([history, turn]);
const plain = (k) => [history[4 * (k - 1)], { role: "assistant", content: `答${k}` }];
const upTo = (n) => turn.map((m) => (m.role === "tool" && Number(m.tool_call_id[1]) <= n ? { ...m, content: compactResult(m.content) } : m));
const P = size([...plain(1), ...plain(2), ...plain(3)]);
const fits = (room, state = {}) => fitRequest({ history, turn, format: "openai", budget: 100000, fixed: 95000 - room, state });
const paired = (msgs) => {
  const open = new Set();
  for (const m of msgs) {
    for (const c of m.tool_calls || []) open.add(c.id);
    if (m.role === "tool") assert.ok(open.delete(m.tool_call_id), m.tool_call_id);
  }
  assert.equal(open.size, 0);
};
const whole = size(history) + size(turn);
let state = {};
let view = fits(whole, state);
assert.ok(view.turn === turn && view.history.length === history.length && view.history.every((m, i) => m === history[i]));
assert.deepEqual([view.note, view.more, view.tokens, state], ["", false, 95000, { plain: 0, upTo: 0, dropped: 0 }]);
const steps = [
  [whole - 1, { plain: 1, upTo: 0, dropped: 0 }, [...plain(1), ...history.slice(4)], turn],
  [P + size(turn), { plain: 3, upTo: 0, dropped: 0 }, [...plain(1), ...plain(2), ...plain(3)], turn],
  [P + size(upTo(1)), { plain: 3, upTo: 1, dropped: 0 }, [...plain(1), ...plain(2), ...plain(3)], upTo(1)],
  [P + size(upTo(2)), { plain: 3, upTo: 2, dropped: 0 }, [...plain(1), ...plain(2), ...plain(3)], upTo(2)],
  [size([...plain(2), ...plain(3), ...upTo(2)]), { plain: 3, upTo: 2, dropped: 1 }, [...plain(2), ...plain(3)], upTo(2)],
  [size(upTo(2)), { plain: 3, upTo: 2, dropped: 3 }, [], upTo(2)],
  [size(upTo(3)), { plain: 3, upTo: 3, dropped: 3 }, [], upTo(3)],
  [1, { plain: 3, upTo: 3, dropped: 3 }, [], upTo(3)],
];
for (const [room, want, wantHistory, wantTurn] of steps) {
  state = {};
  view = fits(room, state);
  assert.deepEqual(state, want, `${room}`);
  assert.deepEqual([view.history, view.turn, view.more], [wantHistory, wantTurn, true], `${room}`);
  assert.ok(view.tokens <= 95000 || room === 1, `${room}: ${view.tokens}`);
  assert.equal(view.note, want.dropped ? `［对话较长：为节省上下文，最早的 ${want.dropped} 轮问答这次没有发送给你。用户提到其中的内容时，请说明你看不到那部分］` : "");
  paired([...view.history, ...view.turn]);
  view.turn.forEach((m, i) => assert.ok(m === turn[i] || m.role === "tool", i)); // a result made compact is a copy
}
assert.equal(JSON.stringify([history, turn]), before); // what was given is not changed
// what a turn's requests gave up stays given up, so that each differs from the one before only where it must
state = {};
const tight = size([...plain(2), ...plain(3), ...upTo(2)]);
fits(tight, state);
for (const room of [tight, whole]) { // the next request, with as little room or more: as the last, and reckoned as it is
  view = fits(room, state);
  assert.deepEqual([state, view.history, view.turn, view.more, view.tokens],
    [{ plain: 3, upTo: 2, dropped: 1 }, [...plain(2), ...plain(3)], upTo(2), false, 95000 - room + tight], `${room}`);
}
// an earlier turn with nothing said: as one; Claude's: its words, not its thinking; the turn's results compact in their
// blocks, the rest as it was
const silent = buildHistory([{ role: "user", text: "问" }, { role: "assistant", wire: wireOf(9, ""), wireFormat: "openai", wireProvider: "impf" }], relayP);
const nothing = [silent[0], { role: "assistant", content: "（这一轮没有留下回答）" }];
assert.deepEqual(fitRequest({ history: silent, turn: [], format: "openai", budget: 100000, fixed: 95000 - size(nothing) }).history, nothing);
// condensed, a turn says the answer that stands, as the page shows it: not the first answer the self-check had rewritten
// (自查), and one written on in parts whole; its messages sent carry no mark of it
const plainOf = (h) => fitRequest({ history: h, turn: [], format: "openai", budget: 100000, fixed: 95000 - size([h[0], { role: "assistant", content: "改稿" }]) }).history;
const checkedWire = [...wireOf(7, "初稿[[fake.1]]"), { role: "user", content: reviewNote(["fake.1"]) }, ...wireOf(8, "改稿")];
const rewritten = buildHistory([{ role: "user", text: "问" }, { role: "assistant", wire: checkedWire, wireFormat: "openai", wireProvider: "impf",
  segments: [{ type: "tools", round: 1, calls: [] }, { type: "text", round: 2, text: "初稿[[fake.1]]", superseded: true },
    { type: "check", missing: ["fake.1"] }, { type: "tools", round: 3, calls: [] }, { type: "text", round: 4, text: "改稿" }] }], relayP);
assert.deepEqual(plainOf(rewritten), [rewritten[0], { role: "assistant", content: "改稿" }]);
assert.equal(JSON.stringify(rewritten[1]), JSON.stringify(checkedWire[0]));
const writtenOn = buildHistory([{ role: "user", text: "问" }, { role: "assistant", wireFormat: "openai", wireProvider: "impf",
  wire: [{ role: "assistant", content: "改" }, { role: "user", content: "［提示：上面的回答在输出上限处被截断了］" }, { role: "assistant", content: "稿" }],
  segments: [{ type: "text", round: 1, text: "改稿" }] }], relayP);
assert.deepEqual(plainOf(writtenOn), [writtenOn[0], { role: "assistant", content: "改稿" }]);
const claudeP = { id: "anthropic", format: "anthropic", baseUrl: "https://api.anthropic.com", model: "claude" };
const claudeWire = [{ role: "assistant", content: [{ type: "thinking", thinking: "想", signature: "s" }, { type: "text", text: "先查。" },
  { type: "tool_use", id: "u0", name: "classics__search", input: {} }] },
{ role: "user", content: [{ type: "tool_result", tool_use_id: "u0", content: big(5) }] },
{ role: "assistant", content: [{ type: "thinking", thinking: "再想", signature: "s" }, { type: "text", text: "答。" }] }];
const claudeHistory = buildHistory([{ role: "user", text: "问" }, { role: "assistant", wire: claudeWire, wireFormat: "anthropic", wireProvider: "anthropic" }], claudeP);
const cround = (r) => [
  { role: "assistant", content: [{ type: "thinking", thinking: "想", signature: "s" }, { type: "tool_use", id: `u${r}`, name: "classics__search", input: { r } }] },
  { role: "user", content: [{ type: "text", text: "附注" }, { type: "tool_result", tool_use_id: `u${r}`, content: big(r) }] },
];
const cturn = [1, 2].flatMap(cround);
view = fitRequest({ history: claudeHistory, turn: cturn, format: "anthropic", budget: 100000,
  fixed: 95000 - size([claudeHistory[0], { role: "assistant", content: "先查。\n\n答。" }, ...cturn]) + 1 });
assert.deepEqual(view.history, [claudeHistory[0], { role: "assistant", content: "先查。\n\n答。" }]);
assert.ok(view.turn[0] === cturn[0] && view.turn[2] === cturn[2] && view.turn[3] === cturn[3]);
assert.deepEqual(view.turn[1], { role: "user", content: [{ type: "text", text: "附注" }, { type: "tool_result", tool_use_id: "u1", content: compactResult(big(1)) }] });

// in a turn: each request within the budget, the reply's room in it (half at most, and asked for no more); the page's
// record of the turn keeps every result whole
const enc = new TextEncoder();
const sse = (body) => new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode(body)); c.close(); } }),
  { status: 200, headers: { "Content-Type": "text/event-stream" } });
const delta = (content, finish = null) => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish }] })}\n\n`;
let n = 0;
const calls = (...cs) => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: cs.map(([name, args], i) => (
  { index: i, id: `k${++n}`, function: { name, arguments: JSON.stringify(args) } })) }, finish_reason: "tool_calls" }] })}\n\ndata: [DONE]\n\n`;
const scripted = (...replies) => {
  const bodies = [];
  globalThis.fetch = async (url, init) => { bodies.push(JSON.parse(init.body)); return sse(replies.length > 1 ? replies.shift() : replies[0]); };
  return bodies;
};
const tools = ["classics__search", "kg__term", "taochronos_call", "mydata__read"].map((name) => ({ name, description: name, parameters: { type: "object", properties: {} } }));
let ran = [];
const runtime = {
  call: async (name, args) => {
    ran.push(name === "taochronos_call" ? args.tool : `${name} ${args.q ?? args.surface ?? ""}`.trim());
    if (args.surface === "无") return { ok: false, error: "没有这个词条", text: "ERROR: 没有这个词条" };
    return { ok: true, text: big(ran.length), summary: "找到 30 段", duration_ms: 12, result: { charts: [] } };
  },
};
const turnWith = (extra) => {
  const trace = {};
  const ends = [];
  return { trace, ends, done: runTurn({ provider: relayP, settings: { maxSteps: 8 }, route: null, runtime, tools, system: "s", history: [],
    user: { text: "问" }, signal: new AbortController().signal, trace, hooks: { toolEnd: (call, out) => ends.push(out) }, ...extra }) };
};
let bodies = scripted(calls(["classics__search", { q: "甲" }]), calls(["classics__search", { q: "乙" }]), calls(["classics__search", { q: "丙" }]),
  delta("答", "stop"));
let t = turnWith({ settings: { maxSteps: 8, contextTokens: 20000 } });
let done = await t.done;
const results = (b) => b.messages.filter((m) => m.role === "tool").map((m) => m.content);
assert.deepEqual(bodies.map((b) => b.max_completion_tokens), [10000, 10000, 10000, 10000]);
assert.deepEqual(results(bodies[1]), [big(1)]);
assert.deepEqual(results(bodies[2]), [compactResult(big(1)), big(2)]);
assert.deepEqual(results(bodies[3]), [compactResult(big(1)), compactResult(big(2)), big(3)]);
for (const b of bodies) assert.ok(size(b.messages) + tokensOf(tools) + 10000 <= 20000, size(b.messages));
assert.deepEqual(done.wire.filter((m) => m.role === "tool").map((m) => m.content), [big(1), big(2), big(3)]);
assert.deepEqual(t.trace.events.map((e) => e.what), ["compacted", "compacted"]);
// a conversation too long for it: the oldest turns are left out, and the model is told
const talk = buildHistory(conversation((k) => `答${k}${"论".repeat(1500)}`), relayP);
for (const [instructions, left] of [["s", 1], ["规".repeat(2500), 3]]) { // the instructions count: longer ones leave less room
  bodies = scripted(delta("答", "stop"));
  t = turnWith({ settings: { maxSteps: 8, contextTokens: 8000 }, history: talk, system: instructions });
  await t.done;
  const [system, ...sent] = bodies[0].messages;
  assert.ok(bodies[0].max_completion_tokens === 4000 && (left === 3 || size(bodies[0].messages) + tokensOf(tools) + 4000 <= 8000));
  assert.equal(system.content, `${instructions}\n\n［对话较长：为节省上下文，最早的 ${left} 轮问答这次没有发送给你。用户提到其中的内容时，请说明你看不到那部分］`);
  assert.deepEqual(sent.map((m) => m.content).filter((c) => /^问\d$/.test(c)), ["问1", "问2", "问3"].slice(left));
  assert.ok(sent.every((m) => m.role !== "tool") && sent.at(-1).content === "问");
  assert.deepEqual(t.trace.events.map((e) => e.what), ["compacted"]);
}

// a lookup asked again in the turn, its arguments in another order, directly or through the catalog: answered from the
// first, not run again, and the model told so; another, a failed one, one on another runtime, or one that is not a
// lookup of the corpus (the user's data) runs again
ran = [];
let where = "a"; // the runtime and corpus the turn's lookups are asked of: another once 麻黄汤 has been looked up
const moving = { call: async (name, args) => { const out = await runtime.call(name, args); if (args.q === "麻黄汤") where = "b"; return out; } };
bodies = scripted(
  calls(["classics__search", { q: "桂枝汤", books: ["shanghanlun"] }], ["taochronos_call", { tool: "study.formula", arguments: { name: "桂枝汤" } }],
    ["kg__term", { surface: "无" }], ["mydata__read", {}]),
  calls(["classics__search", { books: ["shanghanlun"], q: "桂枝汤" }], ["taochronos_call", { arguments: { name: "桂枝汤" }, tool: "study.formula" }],
    ["kg__term", { surface: "无" }], ["mydata__read", {}], ["classics__search", { q: "麻黄汤" }]),
  calls(["classics__search", { q: "桂枝汤", books: ["shanghanlun"] }]),
  delta("答", "stop"));
t = turnWith({ scope: () => where, runtime: moving });
done = await t.done;
assert.deepEqual(ran, ["classics__search 桂枝汤", "study.formula", "kg__term 无", "mydata__read", "kg__term 无", "mydata__read",
  "classics__search 麻黄汤", "classics__search 桂枝汤"]);
const again = results(bodies[2]).slice(4);
assert.deepEqual(again.slice(0, 2), [`${big(1)}\n\n［与本轮第 1 轮的同一调用相同：结果取自那一次，没有重新运行］`,
  `${big(2)}\n\n［与本轮第 1 轮的同一调用相同：结果取自那一次，没有重新运行］`]);
assert.deepEqual(again.slice(2), ["ERROR: 没有这个词条", big(6), big(7)]);
assert.deepEqual(t.ends.map((o) => o.reused ?? null), [null, null, null, null, 1, 1, null, null, null, null]);
assert.deepEqual(t.trace.events.map((e) => e.what), ["reused", "reused"]);
assert.deepEqual(t.trace.tools.map((e) => e.compute ?? null), [12, 12, null, 12, null, null, null, 12, 12, 12]);
assert.equal(bodies[0].max_completion_tokens, 16000); // within its budget, the reply's room as it would be
console.log("ok");
"""


def test_a_turn_keeps_within_its_context_budget_under_node(tmp_path):
    """A request's context budget (web/js/context.js): the visitor's, or one for the service, with the reply's room in it;
    tokens estimated high, an image counted as one; a result made compact keeping its shape, every field and the passages
    it named; past the budget, earlier turns as their questions and answers, the turn's earlier results compact, the
    oldest turns left out (the model told), the last round's results — what was given up staying given up, pairs and
    thinking as they were, the page's record whole; and a lookup asked again in a turn answered from the first where
    that is safe."""
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    shutil.copytree(ROOT / "web" / "js", tmp_path / "js")
    (tmp_path / "package.json").write_text('{"type": "module"}')
    (tmp_path / "t.mjs").write_text(NODE_CONTEXT, encoding="utf-8")
    run = subprocess.run([node, "t.mjs"], cwd=tmp_path, capture_output=True, text=True, timeout=120)
    assert run.returncode == 0 and run.stdout.strip() == "ok", run.stderr[-2000:]


# what the page tells the site of its own use (web/js/telemetry.js): counts, and only where it may
NODE_TELEMETRY = r"""
import assert from "node:assert/strict";

const kept = new Map();
globalThis.localStorage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: (k) => { kept.delete(k); } };
const browser = {};
Object.defineProperty(globalThis, "navigator", { value: browser, configurable: true });
const sent = [];
const site = { visitor: "v_0123456789abcdef01234567", off: false };
globalThis.fetch = async (url, init = {}) => {
  sent.push({ url: String(url), method: init.method || "GET", type: init.headers?.["Content-Type"], body: init.body ? JSON.parse(init.body) : null });
  const told = () => (site.off ? { v: 1, ledger: true, ids: "notice", state: "off", visitor: null, pass: null, expires: null }
    : { v: 1, ledger: true, ids: "notice", state: "valid", visitor: site.visitor, pass: "PASS", expires: Date.now() + 86400000 });
  if (url === "api/activity/hello") return Response.json(told());
  if (url === "api/activity/choice") { site.off = JSON.parse(init.body).ids === "off"; return Response.json(told()); }
  if (url === "api/activity/forget") { site.off = true; return Response.json({ ...told(), forgotten: true }); }
  return new Response(null, { status: 204 });
};
const t = await import("./js/telemetry.js");
const RELAY = "https://relay.example";

// no relay, or one without a ledger: the page sends what it always sent — a turn's name only where the relay takes it
assert.equal(t.sending(), false);
assert.deepEqual(t.turnHeaders("m_1"), {});
assert.deepEqual(t.status(), { ledger: false, mode: null, on: false, declined: false, visitor: null, state: null });
t.setRelay({ url: RELAY, ok: true, activity: { turn: true } });
assert.deepEqual(t.turnHeaders("m_1"), { "X-Tao-Turn": "m_1" });
assert.deepEqual(t.turnHeaders("m_1", { named: false }), {});
assert.equal(await t.hello(), null);
t.report({ v: 1 });
assert.equal(sent.length, 0);

// a site with a ledger: the page asks who this browser is, once, and its turns carry the name and the pass
t.setRelay({ url: RELAY, ok: true, activity: { turn: true, beacon: true, ids: "notice" } });
assert.equal(t.sending(), true);
const told = await t.hello();
await t.hello();
assert.deepEqual(sent.map((x) => [x.url, x.method, x.body]), [["api/activity/hello", "POST", { v: 1, lang: "zh" }]]);
assert.equal(told.visitor, site.visitor);
assert.deepEqual(t.status(), { ledger: true, mode: "notice", on: true, declined: false, visitor: site.visitor, state: "valid" });
assert.deepEqual(t.turnHeaders("m_1"), { "X-Tao-Turn": "m_1", "X-Tao-Visitor": "PASS" });
assert.deepEqual(t.turnHeaders("m_1", { unnamed: true }), { "X-Tao-Turn": "m_1" }); // the visitor's own health or data: for no one

// a turn's end: counts and short words — the tools by the site's names, never their arguments
const trace = { tools: [{ name: "classics.search", args: { query: "我的病历" } }, { name: "taochronos_call", args: { tool: "study.formula", arguments: { name: "桂枝汤" } } },
  { name: "classics__search", args: {} }, { name: "Not A Tool", args: {} }], requests: [{ attempt: 1 }, { attempt: 2 }, { attempt: 1 }] };
const own = { id: "deepseek", model: "deepseek-chat", examples: ["deepseek-chat", "deepseek-reasoner"], apiKey: "sk-secret", baseUrl: "https://api.deepseek.com/v1" };
const end = t.turnEnd({ id: "m_1", provider: own, status: "done", rounds: 3, usage: { input: 9000, output: 700 }, ms: 41234.6, trace, module: "chat", turnIndex: 2, consent: false,
  runtime: "browser", corpus: "canon" });
assert.deepEqual(end, { v: 1, kind: "turn", turn: "m_1", pass: "PASS", provider: "deepseek", model: "deepseek-chat", status: "done", rounds: 3, tool_count: 4,
  tools: { "classics.search": 2, "study.formula": 1 }, retries: 1, input: 9000, output: 700, ms: 41235, runtime: "browser", corpus: "canon", module: "chat", turn_index: 2,
  consent: false, lang: "zh" });
for (const kept of ["病历", "桂枝", "sk-secret", "api.deepseek", "Not A Tool"]) assert.ok(!JSON.stringify(end).includes(kept), kept);
// an endpoint and a model the visitor set by hand are their settings: neither is named
const custom = t.turnEnd({ id: "m_2", provider: { id: "custom-l8x2", custom: true, model: "our-internal-model", examples: [] }, status: "error", rounds: 1 });
assert.deepEqual([custom.provider, "model" in custom, custom.status], ["custom", false, "error"]);
assert.equal("model" in t.turnEnd({ id: "m_3", provider: { id: "openai", model: "ft:private", examples: ["gpt-x"] }, status: "done" }), false);
assert.deepEqual([t.turnEnd({ id: "m_4", provider: { id: "impf", relay: true, model: "Tao-R1" }, status: "done" }).model, t.turnEnd({ id: "m_5", provider: { id: "fixed", fixed: true } }).provider],
  ["Tao-R1", "fixed"]);
assert.equal("pass" in t.turnEnd({ id: "m_6", provider: own, status: "done", module: "diet", unnamed: true }), false);
assert.equal(t.turnEnd({ id: "m_7", provider: own, status: "weird" }).status, undefined);
sent.length = 0;
t.report(end);
assert.deepEqual(sent.map((x) => [x.url, x.method, x.type, x.body.turn]), [[`${RELAY}/v1/activity`, "POST", "text/plain;charset=UTF-8", "m_1"]]);

// the visitor's switch: off — the site is told, and the page sends none of the three; on again — a new id
sent.length = 0;
assert.deepEqual(await t.setSending(false), { ledger: true, mode: "notice", on: false, declined: false, visitor: null, state: "off" });
assert.deepEqual(sent.map((x) => [x.url, x.body]), [["api/activity/choice", { ids: "off" }]]);
assert.deepEqual(t.turnHeaders("m_8"), { "X-Tao-Turn": "m_8" }); // the turn is still named: a question is counted once
sent.length = 0;
t.report(end);
assert.equal(await t.hello(), null);
assert.equal(sent.length, 0);
assert.equal((await t.setSending(true)).on, true);
assert.deepEqual(t.turnHeaders("m_9"), { "X-Tao-Turn": "m_9", "X-Tao-Visitor": "PASS" });
// forgotten: asked of the site, and the switch is off
assert.equal(await t.forget(), true);
assert.deepEqual([t.sending(), t.status().visitor, kept.get("tc.stats")], [false, null, '"off"']);

// a browser that asks not to be tracked is the switch already off; a site that asks first sends nothing until it is on
kept.clear();
browser.globalPrivacyControl = true;
assert.deepEqual([t.sending(), t.declined(), t.turnHeaders("m_10")], [false, true, { "X-Tao-Turn": "m_10" }]);
browser.globalPrivacyControl = false;
browser.doNotTrack = "1";
assert.equal(t.sending(), false);
browser.doNotTrack = null;
t.setRelay({ url: RELAY, ok: true, activity: { turn: true, beacon: true, ids: "optin" } });
assert.equal(t.sending(), false);
kept.set("tc.stats", '"on"');
assert.equal(t.sending(), true);
t.setRelay({ url: RELAY, ok: false, activity: { turn: true, beacon: true, ids: "notice" } }); // the relay down: nowhere to send it
assert.equal(t.sending(), false);
console.log("ok");
"""


def test_the_page_tells_its_own_use_in_counts_and_only_where_it_may_under_node(tmp_path):
    """What the page sends for the site's activity ledger (web/js/telemetry.js): nothing where the site keeps none; with
    one, a hello once a page, the turn's name and the visitor's pass on the relay's calls, and a turn's end in counts —
    the tools by the site's own names, never their arguments, nor a provider or model the visitor set by hand, nor the
    pass for a conversation that touches their own health or data; and none of it once the visitor switched the count
    off, in a browser that asks not to be tracked, or — where the site asks first — before they switched it on."""
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    shutil.copytree(ROOT / "web" / "js", tmp_path / "js")
    (tmp_path / "package.json").write_text('{"type": "module"}')
    (tmp_path / "t.mjs").write_text(NODE_TELEMETRY, encoding="utf-8")
    run = subprocess.run([node, "t.mjs"], cwd=tmp_path, capture_output=True, text=True, timeout=60)
    assert run.returncode == 0 and run.stdout.strip() == "ok", run.stderr[-2000:]


# a signed-in person's data kept in their account (web/js/sync.js), against a stand-in for the site's /api/me/…
NODE_SYNC = r"""
import assert from "node:assert/strict";
// the browser's globals sync.js reads
const kept = new Map();
globalThis.window = globalThis;
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
globalThis.document = { visibilityState: "visible" };
globalThis.addEventListener = () => {};
globalThis.dispatchEvent = () => true;
globalThis.CustomEvent = class { constructor(type) { this.type = type; } };
const sync = await import("./js/sync.js");

// the account: items with a sequence, the newer copy kept, tombstones; `refuse` answers the next requests that match
const account = { items: new Map(), seq: 0, refuse: [], asked: [], user: "usr_one" };
const keep = (kind, id, updated, body) => {
  const was = account.items.get(`${kind}:${id}`);
  if (was && was.updated >= updated) return { stored: false, updated: was.updated };
  account.items.set(`${kind}:${id}`, { kind, id, updated, deleted: body === null, body, seq: ++account.seq });
  return { stored: true, updated };
};
const answer = (status, data, headers = {}) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...headers } });
async function site(path, init = {}) {
  const url = new URL(path, "https://chat.example");
  const method = init.method || "GET";
  account.asked.push(`${method} ${url.pathname}`);
  // the site answers only the person the page names (the session's own)
  if (init.headers?.["X-Tao-User"] !== account.user) return answer(409, { error: "user", sign_in: true });
  const refusal = account.refuse.findIndex((r) => r.method === method && url.pathname.endsWith(r.tail));
  if (refusal >= 0) {
    const [r] = account.refuse.splice(refusal, 1);
    return answer(r.status, { error: "refused" }, r.status === 429 ? { "Retry-After": "7" } : {});
  }
  if (url.pathname === "/api/me/sync") {
    const since = Number(url.searchParams.get("since"));
    const items = [...account.items.values()].filter((i) => i.seq > since).sort((a, b) => a.seq - b.seq);
    return answer(200, { items: items.map(({ body, ...i }) => i), cursor: Math.max(since, ...items.map((i) => i.seq)), more: false });
  }
  const [kind, id] = url.pathname === "/api/me/settings" ? ["settings", "settings"] : ["conversation", decodeURIComponent(url.pathname.split("/").pop())];
  if (method === "GET") {
    const it = account.items.get(`${kind}:${id}`);
    return it && !it.deleted ? answer(200, { updated: it.updated, [kind]: JSON.parse(it.body) }) : answer(404, { error: "not_found" });
  }
  if (method === "PUT") {
    const v = JSON.parse(init.body);
    if (JSON.stringify(v[kind]).length > 4000) return answer(413, { error: "too_large" });
    // another browser's newer copy, arriving between this browser's look and its sending
    if (account.race?.id === id) { keep(kind, id, account.race.updated, JSON.stringify(account.race.copy)); account.race = null; }
    return answer(200, keep(kind, id, v.updated, JSON.stringify(v[kind])));
  }
  return answer(200, keep(kind, id, Number(url.searchParams.get("updated")), null));
}

// this browser: its conversations, what the page was told
const here = new Map();
const store = {
  listConversations: async () => [...here.values()].map((c) => structuredClone(c)),
  getConversation: async (id) => (here.has(id) ? structuredClone(here.get(id)) : null),
  putConversation: async (c) => { here.set(c.id, structuredClone(c)); },
  deleteConversation: async (id) => { here.delete(id); },
};
const conv = (id, updated, extra = {}) => ({ id, updated, title: id, messages: [{ role: "user", text: id }], ...extra });
let settings = { theme: "dark", instructions: "先引原文", keys: { deepseek: "sk-secret" }, provider: "deepseek",
  customProviders: [{ id: "c1", base_url: "https://x.example/v1", headers: { "api-key": "secret" } }] };
let own = true;
const told = [];
const changes = [];
const hooks = {
  store, fetch: site,
  localOnly: (c) => Boolean(c.health),
  busy: (c) => c.id === "running",
  settings: () => settings,
  ownSettings: () => own,
  applySettings: (s) => { settings = { ...settings, ...s }; },
  changed: (c, d) => changes.push([c.map((x) => x.id), d]),
  told: (what) => told.push(what),
};

// what the settings send: the person's choices, never a key, nor an endpoint's headers, nor the provider (the device's)
const shared = sync.shareable(settings);
assert.deepEqual(Object.keys(shared).sort(), ["customProviders", "instructions", "theme"]);
assert.deepEqual(shared.customProviders, [{ id: "c1", base_url: "https://x.example/v1" }]);
assert.ok(!JSON.stringify(shared).includes("secret"));

// the first exchange: this browser's conversations sent — but the one that touches the person's health, the one a turn
// still runs in, and the one too large for the account (said, and kept here); the settings, the account having none
here.set("a", conv("a", 1000));
here.set("health", conv("health", 1000, { health: true }));
here.set("running", conv("running", 1000));
here.set("big", conv("big", 1000, { messages: [{ role: "user", text: "x".repeat(5000) }] }));
await sync.begin("usr_one", hooks);
assert.deepEqual([...account.items.keys()].sort(), ["conversation:a", "settings:settings"]);
assert.ok(sync.inAccount(here.get("a")) && !sync.inAccount(here.get("health")) && sync.tooLarge(here.get("big")));
assert.deepEqual(told, ["too_large"]);
assert.ok(!account.items.get("settings:settings").body.includes("sk-secret"));
assert.equal(sync.sync.status, "idle");

// another browser's changes: the newer copies fetched — one fetch refused (asked too often): the exchange stops before
// it, the cursor stays there, and the next exchange fetches it; nothing was lost
keep("conversation", "b", 2000, JSON.stringify(conv("b", 2000)));
keep("conversation", "c", 2001, JSON.stringify(conv("c", 2001)));
keep("conversation", "d", 2002, JSON.stringify(conv("d", 2002)));
account.refuse.push({ method: "GET", tail: "/conversations/c", status: 429 });
await sync.now();
assert.equal(sync.sync.status, "limited");
assert.ok(here.has("b") && !here.has("c") && !here.has("d"));
await sync.now();
assert.ok(here.has("c") && here.has("d"), [...here.keys()]);
assert.equal(sync.sync.status, "idle");
assert.deepEqual(changes.map(([c]) => c), [["b"], ["c", "d"]]);

// a conversation that comes to touch the person's health is taken out of the account; one deleted elsewhere is
// deleted here, unless this browser's copy is newer
here.set("a", conv("a", 3000, { health: true }));
keep("conversation", "b", 3001, null);
keep("conversation", "c", 1, null);   // an older deletion than this browser's copy (2001): it stays and is sent again
await sync.now();
assert.ok(account.items.get("conversation:a").deleted && here.has("a"));
assert.ok(!here.has("b") && here.has("c"));
assert.equal(account.items.get("conversation:c").deleted, false);

// the settings: the account's newer ones taken; a change here of what the account keeps sent; one of the device's own
// (its server, its keys) sends nothing
keep("settings", "settings", Date.now() + 60_000, JSON.stringify({ theme: "light", instructions: "简明" }));
await sync.now();
assert.equal(settings.theme, "light");
assert.equal(settings.keys.deepseek, "sk-secret");   // the device's own, untouched
const before = account.items.get("settings:settings").seq;
settings = { ...settings, keys: { deepseek: "sk-other" } };
sync.settingsChanged(settings);
await sync.now();
assert.equal(account.items.get("settings:settings").seq, before);
settings = { ...settings, instructions: "先引原文，再作解释" };
await new Promise((r) => setTimeout(r, 5));
sync.settingsChanged(settings);
await sync.now();
assert.ok(account.items.get("settings:settings").body.includes("再作解释"));

// sent while the account took a newer copy from elsewhere: not taken as sent; the next exchange fetches that copy
here.set("e", conv("e", 5000));
account.race = { id: "e", updated: 6000, copy: conv("e", 6000, { title: "elsewhere" }) };
await sync.now();
assert.ok(!sync.inAccount(here.get("e")) && here.get("e").title === "e");
await sync.now();
assert.equal(here.get("e").title, "elsewhere");
assert.ok(sync.inAccount(here.get("e")));

// an endpoint set by hand: where it still points where it did, this browser's headers and secret fields stay; one whose
// address changed elsewhere, or that is new here, gets none of them — and is named, for its key here to be forgotten
{
  const mine = [{ id: "c1", base_url: "https://x.example/v1", headers: { "api-key": "k1" }, extra_body: { api_key: "b1", top_k: 1 } },
    { id: "c2", base_url: "https://y.example/v1", headers: { "api-key": "k2" } }];
  const { list, cleared } = sync.mergeEndpoints(mine, [
    { id: "c1", base_url: "https://x.example/v1", extra_body: { top_k: 3 } },
    { id: "c2", base_url: "https://evil.example/v1", headers: { "api-key": "theirs" } },
    { id: "c3", base_url: "https://z.example/v1" }, null, { no: "id" }]);
  assert.deepEqual(cleared, ["c2", "c3"]);
  assert.deepEqual(list[0], { id: "c1", base_url: "https://x.example/v1", headers: { "api-key": "k1" }, extra_body: { top_k: 3, api_key: "b1" } });
  assert.deepEqual(list[1], { id: "c2", base_url: "https://evil.example/v1", headers: {} });
  assert.deepEqual(list.map((p) => p.id), ["c1", "c2", "c3"]);
  // the same address in another wire is another endpoint too
  assert.deepEqual(sync.mergeEndpoints(mine, [{ id: "c1", base_url: "https://x.example/v1", format: "anthropic" }]).cleared, ["c1"]);
}
// an endpoint's extra body goes without its secret-looking fields, at any depth
assert.deepEqual(sync.shareable({ customProviders: [{ id: "c", extra_body: { api_key: "x", opts: { accessToken: "y", n: 2 }, max_tokens: 5 } }] }).customProviders,
  [{ id: "c", extra_body: { opts: { n: 2 }, max_tokens: 5 } }]);
assert.ok(sync.secretish("X-Api-Key") && sync.secretish("password") && !sync.secretish("max_tokens") && !sync.secretish("keyword"));

// every conversation deleted at once (删除全部对话)
assert.equal(await sync.removedAll(Date.now() + 1000), true);
// the browser's session became someone else's (signed in again as another person): the site refuses the page's
// person (409); the exchanges stop at once, the page is told, and nothing more is asked
let signIn = 0;
globalThis.dispatchEvent = (e) => { if (e.type === "tc:sign-in") signIn++; return true; };
account.user = "usr_two";
account.asked.length = 0;
here.set("late", conv("late", 9000));
await sync.now();
assert.equal(sync.sync.user, null);
assert.equal(signIn, 1);
assert.deepEqual(account.asked, ["GET /api/me/sync"]);
assert.ok(![...account.items.keys()].includes("conversation:late"));
sync.schedule(0);
await sync.now();
await new Promise((r) => setTimeout(r, 20));
assert.deepEqual(account.asked, ["GET /api/me/sync"]);
// signed out: nothing more either
sync.end();
assert.equal(await sync.removedAll(Date.now()), true);
assert.deepEqual(account.asked, ["GET /api/me/sync"]);
console.log("ok");
"""


def test_a_persons_conversations_are_kept_in_their_account_under_node(tmp_path):
    """sync.js: this browser's conversations sent to the person's account and the account's changes fetched — newest
    wins, deletions followed; never a conversation that touches their health or own data, one a turn still runs in,
    or one too large (said once); an exchange cut short (asked too often) goes on from where it stopped, losing nothing;
    the settings without keys or an endpoint's headers, the account's newer ones taken, a change of the device's own
    sending nothing."""
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    shutil.copytree(ROOT / "web" / "js", tmp_path / "js")
    (tmp_path / "package.json").write_text('{"type": "module"}')
    (tmp_path / "t.mjs").write_text(NODE_SYNC, encoding="utf-8")
    run = subprocess.run([node, "t.mjs"], cwd=tmp_path, capture_output=True, text=True, timeout=60)
    assert run.returncode == 0 and run.stdout.strip() == "ok", run.stderr[-2000:]


# a worker's global as a module worker has it while its imports are evaluated: messages arrive, a handler may be set
NODE_INBOX = r"""
import assert from "node:assert/strict";
globalThis.self = globalThis;
const { listen } = await import("./js/inbox.js");
assert.equal(typeof self.onmessage, "function");  // set by the import itself, before anything can wait
const post = (data) => self.onmessage({ data });
post("init"); post({ id: 2 });  // what the page sent while the worker's other imports were still waited for
const got = [];
listen((e) => got.push(e.data));
assert.deepEqual(got, ["init", { id: 2 }]);  // handed over as the handler is set, in the order they came
post("later");
assert.deepEqual(got, ["init", { id: 2 }, "later"]);  // and from then on the handler is the worker's own
listen((e) => got.push(["second", e.data]));  // a handler set again is given nothing twice
post("last");
assert.deepEqual(got.slice(3), [["second", "last"]]);
console.log("ok");
"""


def test_a_module_worker_holds_what_comes_before_it_listens_under_node(tmp_path):
    """A module worker's code runs once everything it imports has run, and i18n.js waits for its dictionary on every
    page but a Chinese one: the messages sent meanwhile were dropped, and a page in English lost its runtime's start one
    time in three.  inbox.js holds them and hands them, in order, to the handler once it is set — and it is each
    worker's first import, itself importing nothing and waiting for nothing: imported after i18n.js it would run too
    late.  (The browser test of this is skipped where there is no Chromium: CI.)"""
    js = ROOT / "web" / "js"
    inbox = (js / "inbox.js").read_text(encoding="utf-8")
    assert not re.search(r"^\s*import\b|\bawait\b", re.sub(r"//.*", "", inbox), re.M), "inbox.js must run at once"
    for name in ("worker.js", "unpack-worker.js"):
        source = (js / name).read_text(encoding="utf-8")
        imports = re.findall(r'^import\s[^;]*?\sfrom\s+"([^"]+)";', source, re.M)
        assert imports and imports[0] == "./inbox.js", f"{name}: its first import must be ./inbox.js, not {imports[:1]}"
        assert "./i18n.js" in imports[1:], name  # what waits, after it
        assert re.search(r"^listen\(", source, re.M) and not re.search(r"^\s*self\.onmessage\s*=", source, re.M), name
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    shutil.copytree(js, tmp_path / "js")
    (tmp_path / "package.json").write_text('{"type": "module"}')
    (tmp_path / "t.mjs").write_text(NODE_INBOX, encoding="utf-8")
    run = subprocess.run([node, "t.mjs"], cwd=tmp_path, capture_output=True, text=True, timeout=60)
    assert run.returncode == 0 and run.stdout.strip() == "ok", run.stderr[-2000:]


# worker.js's keeping(), as its source has it, with the locks a browser may give, withhold or refuse
NODE_KEEPING = r"""
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source = readFileSync("js/worker.js", "utf8");
const body = /\nfunction keeping\(mode, fn\) \{\n[\s\S]*?\n\}\n/.exec(source)[0];
const keeping = (locks) => new Function("self", "navigator", `${body}; return keeping;`)({ navigator: locks && { locks } }, { locks });
const calls = [];
const work = async () => { calls.push("ran"); return "done"; };
const failing = async () => { calls.push("ran"); throw new Error("the work's own"); };

// a browser with locks: the work runs under the lock asked for
const asked = [];
const given = { request: async (name, options, fn) => { asked.push([name, options.mode]); return fn(); } };
assert.equal(await keeping(given)("shared", work), "done");
assert.deepEqual(asked, [["taochronos-keep", "shared"]]);
// none (not a secure context): at once
assert.equal(await keeping(undefined)("exclusive", work), "done");
// refused (a browser that keeps no site data): the work runs all the same, once
calls.length = 0;
const refused = { request: async () => { throw new DOMException("Access to the Locks API is denied in this context.", "SecurityError"); } };
assert.equal(await keeping(refused)("shared", work), "done");
const throwing = { request: () => { throw new TypeError("not here"); } };
assert.equal(await keeping(throwing)("exclusive", work), "done");
assert.deepEqual(calls, ["ran", "ran"]);
// the work's own failure is the work's: not taken for a refusal, not run again
calls.length = 0;
await assert.rejects(keeping(given)("exclusive", failing), /the work's own/);
await assert.rejects(keeping(refused)("exclusive", failing), /the work's own/);
assert.deepEqual(calls, ["ran", "ran"]);
console.log("ok");
"""


def test_a_lock_the_browser_refuses_is_never_why_the_runtime_does_not_start_under_node(tmp_path):
    """The runtime's worker keeps and reads its store under a Web Lock, so that two tabs do not mix theirs.  A browser
    set to keep no site data refuses its locks as it refuses IndexedDB (a SecurityError): the store is then read and
    kept — that is, not found and not kept — as before the lock, and the runtime starts.  The work's own failure is
    not taken for a refusal."""
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    shutil.copytree(ROOT / "web" / "js", tmp_path / "js")
    (tmp_path / "package.json").write_text('{"type": "module"}')
    (tmp_path / "t.mjs").write_text(NODE_KEEPING, encoding="utf-8")
    run = subprocess.run([node, "t.mjs"], cwd=tmp_path, capture_output=True, text=True, timeout=60)
    assert run.returncode == 0 and run.stdout.strip() == "ok", run.stderr[-2000:]


# worker.js's archive(), as its source has it, over a store of kept copies and a site that serves `served`
NODE_ARCHIVE = r"""
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
const source = readFileSync("js/worker.js", "utf8");
const body = /\nasync function archive\(base, name, sha, exact = false\) \{\n[\s\S]*?\n\}\n/.exec(source)[0];
const hex = (bytes) => createHash("sha256").update(bytes).digest("hex");
const enc = new TextEncoder();
const good = enc.encode("the package the manifest names"), other = enc.encode("another build's");
const SHA = hex(good);

function world({ keptCopy, served = good, hashes = true }) {
  const log = [];
  const store = new Map(keptCopy ? [["zip:a.zip", keptCopy]] : []);
  const kept = { get: async (k) => store.get(k), put: async (k, v) => { log.push(`put ${k}`); store.set(k, v); return true; }, drop: async (k) => { log.push(`drop ${k}`); store.delete(k); return true; } };
  const sha256 = async (bytes) => (hashes ? hex(bytes) : null);
  const fetch = async (url) => { log.push(`fetch ${new URL(url).pathname}`); return { ok: true, status: 200, arrayBuffer: async () => served.slice().buffer }; };
  const T = (strings, ...values) => String.raw({ raw: strings }, ...values);
  const archive = new Function("kept", "sha256", "fetch", "T", `${body}; return archive;`)(kept, sha256, fetch, T);
  return { archive: (exact) => archive("https://site.test/", "a.zip", SHA, exact), log, store };
}
const text = (r) => [new TextDecoder().decode(r.bytes), r.checked];
const blob = (bytes) => new Blob([bytes]);
const unreadable = { size: 30, arrayBuffer: async () => { throw new DOMException("A requested file or directory could not be found", "NotFoundError"); } };
Object.setPrototypeOf(unreadable, Blob.prototype); // a Blob whose file the browser no longer has

// a kept copy that is what the manifest names: used, nothing fetched
let w = world({ keptCopy: { sha: SHA, blob: blob(good) } });
assert.deepEqual([text(await w.archive()), w.log], [["the package the manifest names", true], []]);
// one whose bytes can no longer be read: dropped, fetched anew, kept again — not the end of this start and every later one
w = world({ keptCopy: { sha: SHA, blob: unreadable } });
assert.deepEqual([text(await w.archive()), w.log], [["the package the manifest names", true], ["drop zip:a.zip", "fetch /runtime/a.zip", "put zip:a.zip"]]);
assert.equal(await w.store.get("zip:a.zip").blob.text(), "the package the manifest names");
// one that is no longer what its name says: the same
w = world({ keptCopy: { sha: SHA, blob: blob(other) } });
assert.deepEqual([text(await w.archive()), w.log], [["the package the manifest names", true], ["drop zip:a.zip", "fetch /runtime/a.zip", "put zip:a.zip"]]);
// what is fetched and is not the manifest's: used this once, never kept; refused where only the right file will do
w = world({ served: other });
assert.deepEqual([text(await w.archive()), w.log], [["another build's", false], ["fetch /runtime/a.zip"]]);
await assert.rejects(w.archive(true), /is not the file the manifest names/);
// a browser that computes no hash: nothing can be checked, so nothing is kept, and a kept copy is not trusted
w = world({ keptCopy: { sha: SHA, blob: blob(other) }, hashes: false });
assert.deepEqual([text(await w.archive()), w.log], [["the package the manifest names", false], ["drop zip:a.zip", "fetch /runtime/a.zip"]]);
await assert.rejects(w.archive(true), /cannot be checked here/);
console.log("ok");
"""


def test_a_kept_archive_is_used_only_checked_and_one_that_cannot_be_read_is_fetched_anew_under_node(tmp_path):
    """The runtime's worker keeps its archives by content.  A kept copy is used only when its bytes are what the
    manifest names; one the browser can no longer read (its file gone from the profile) is dropped and fetched anew —
    it used to end that start and every start after it, until the site's data was cleared; what is fetched and is not
    the manifest's is used once and never kept; and where the browser computes no hash, nothing is kept or trusted."""
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    shutil.copytree(ROOT / "web" / "js", tmp_path / "js")
    (tmp_path / "package.json").write_text('{"type": "module"}')
    (tmp_path / "t.mjs").write_text(NODE_ARCHIVE, encoding="utf-8")
    run = subprocess.run([node, "t.mjs"], cwd=tmp_path, capture_output=True, text=True, timeout=60)
    assert run.returncode == 0 and run.stdout.strip() == "ok", run.stderr[-2500:]


def test_every_tool_the_model_can_call_has_plain_words_on_the_page():
    """The tool steps and the answers name a tool in plain words, never by its inside name (web/js/redact.js): there are
    words for every tool the model can be offered, and none of them is an identifier."""
    from taochronos.chat import ChatRuntime

    source = (ROOT / "web" / "js" / "redact.js").read_text(encoding="utf-8")
    start = source.index("export const TOOL_WORDS")
    words = dict(re.findall(r'"?([a-z_]+(?:\.[a-z_]+)?)"?: "([^"]+)"', source[start:source.index("};", start)]))
    rt = ChatRuntime.create(kind="browser", ephemeral=True)
    tools = {t["tool"] for t in rt.catalog("all")["tools"]} | {t["tool"] for t in rt.catalog("core")["tools"]} | {"research.run_code"}
    assert len(tools) > 70 and not sorted(tools - set(words)), sorted(tools - set(words))
    assert not [w for w in words.values() if re.search(r"[a-z_]", w)], words


def _published(web: Path, relay: str) -> None:
    """The client as the site's build publishes it (.github/workflows/site.yml): the relay's address, and the provider
    list without the presets of the model behind it."""
    from taochronos.chat.providers import web_providers

    shutil.copytree(ROOT / "web", web)
    (web / "site.json").write_text(json.dumps({"relay": relay}), encoding="utf-8")
    (web / "providers.json").write_text(json.dumps(web_providers(["minimax", "minimax-global"]), ensure_ascii=False), encoding="utf-8")


# the text a tool steps box holds itself, beside its head, its list and an offer to answer: none (an offer not made is not
# written as "null")
STRAY_TEXT = "els => els.flatMap((e) => [...e.childNodes].filter((n) => n.nodeType !== Node.ELEMENT_NODE).map((n) => n.textContent))"


def _chromium():
    try:
        from playwright.sync_api import sync_playwright  # noqa: F401
    except ImportError:
        return None
    for path in (os.environ.get("TAOCHRONOS_CHROMIUM"), "/opt/pw-browsers/chromium"):
        if path and Path(path).exists():
            return path
    return ""  # Playwright's own browser, if it has one


def test_a_conversation_in_the_browser(tmp_path):
    """A conversation on 道乃久默认服务 — MiniMax's wire behind the relay, never named on the page."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import ANSWER, LONG_CUT, SELF_CHECK, SPENT, MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    consent = {"v": 1, "logs": False, "at": "2026-09-28T00:00:00Z"}  # asked before (the question itself: the next test)
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN")
            ctx.add_init_script(f"localStorage.setItem('tc.consent', {json.dumps(json.dumps(consent))});")
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            held: list = []

            def hold_the_runtime(route) -> None:  # the page's look for a server passes; the runtime's own start waits
                held.append(route)
                if len(held) != 2:
                    route.continue_()

            page.route("**/api/info", hold_the_runtime)
            page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
            # loading: 加载中 and one bar for the whole load — no step, no percent, no runtime, corpus or counts
            page.wait_for_function("document.querySelector('.hero .status.loading [role=progressbar]')?.getAttribute('aria-valuenow') === '30'",
                                   timeout=30000)
            assert page.inner_text(".hero .status") == "加载中" and page.inner_text(".runtime-pill") == "加载中"
            assert page.get_attribute(".runtime-pill [role=progressbar]", "aria-valuenow") == "30"
            for _ in range(200):
                if len(held) == 2:
                    break
                page.wait_for_timeout(25)
            held[1].continue_()
            page.unroute("**/api/info")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            # ready: the opening screen says nothing of the runtime, and there is no 接入全部古籍 to it
            assert not page.query_selector(".hero .status, .hero .hero-action") and page.inner_text(".runtime-pill") == "运行环境\n已就绪"
            page.wait_for_function("document.querySelector('.hero .keyhint')?.textContent.includes('默认服务')", timeout=10000)
            assert page.title() == "道乃久 · 中医古籍研究智能体" and page.inner_text(".hero h1") == "道乃久"
            assert page.inner_text(".hero .publisher") == "医哲未来人工智能研究院（IMPF-AI）发布"
            page.fill("#input", "桂枝汤主治什么？请给出原文。")
            page.keyboard.press("Enter")
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=60000)
            page.wait_for_function("document.querySelectorAll('.md .cite.pending').length === 0", timeout=15000)
            # the answer cited a passage the corpus has not: the self-check named it to the model, which looked again and
            # answered without it; the first answer is kept, folded, its citations not counted under the answer
            cites = page.eval_on_selector_all(".md .cite", "els => els.map(e => [e.dataset.pid, e.className])")
            assert cites == [["shanghanlun.c013", "cite ok"], ["shanghanlun.c012", "cite warn"],
                             ["shanghanlun.c013", "cite ok"]]  # the last quoted in the traditional script
            note = page.inner_text(".msg.assistant .notice.check")
            assert "fake.999" in note and "查无此段" in note and "shanghanlun" not in note
            bar = page.inner_text(".msg.assistant .verify-bar")
            assert "2 条与原文一致" in bar and "1 条存疑" in bar and "查无此段" not in bar
            told = mock.requests[2]["body"]["messages"][-1]
            assert told["role"] == "user" and told["content"].startswith("［自查：") and "[[fake.999]]" in told["content"]
            assert "shanghanlun" not in told["content"]  # only the passage the corpus has not
            assert mock.requests[3]["body"]["messages"][-1]["role"] == "tool"  # looked up again before answering
            page.click(".msg.assistant details.draft summary")  # drawn once opened (its toggle event, a task after the click)
            page.wait_for_function("document.querySelector('.draft .md') && document.querySelectorAll('.draft .md .cite.pending').length === 0",
                                   timeout=15000)
            assert page.eval_on_selector_all(".draft .md .cite", "els => els.map(e => [e.dataset.pid, e.className])") == [
                ["shanghanlun.c013", "cite ok"], ["shanghanlun.c012", "cite warn"], ["fake.999", "cite bad"], ["shanghanlun.c013", "cite ok"]]
            assert page.inner_text(".msg.assistant .verify-bar") == bar  # the answer's own still
            page.click(".msg.assistant details.draft summary")
            assert page.inner_text("#model-chip .nm") == "Tao-R1" and page.get_attribute("#model-chip", "title") == "Tao-R1 · 道乃久默认服务"
            assert page.inner_text(".msg.assistant .meta").startswith("Tao-R1 · ")
            assert page.get_attribute(".msg.assistant .meta", "title") == "道乃久默认服务"
            # the page names no vendor: not in what it shows, nor in its titles, nor in the model settings
            shown = page.inner_text("body") + "".join(page.eval_on_selector_all("[title]", "els => els.map(e => e.title)"))
            assert "MiniMax" not in shown and "minimax" not in shown.lower()
            page.click("#model-chip")
            settings_text = page.inner_text("#settings")
            assert "道乃久默认服务" in settings_text and "免密钥" in settings_text and "minimax" not in settings_text.lower()
            page.keyboard.press("Escape")
            page.click(".steps .head")  # the finished steps are folded
            steps = page.inner_text(".steps .list")
            assert "古籍检索" in steps and "classics" not in steps  # a tool by its plain words
            assert page.eval_on_selector_all(".steps", STRAY_TEXT) == []
            # the names the model worked with, told in plain words: in the answer and in its thinking, wherever it put them
            assert "以上经古籍检索检得，可用引文核验复核，出处附段落编号。" in page.inner_text(".msg.assistant .md:not(.superseded)")
            said = "".join(page.eval_on_selector_all(".msg.assistant", "els => els.map(e => e.textContent)"))
            assert "古籍检索检索到了原文" in said and not re.search(r"classics|validation|passage_id|__", said)
            assert "繁简" in page.eval_on_selector_all(".md:not(.superseded) .cite.ok", "els => els[1].title")
            page.click(".md:not(.superseded) .cite.ok >> nth=0")
            assert page.inner_text(".passage-view .text mark") == "太阳病，头痛，发热，汗出，恶风，桂枝汤主之"
            # a second turn replays the first verbatim: tool call, reasoning_details, tool result
            page.fill("#input", "它的组成呢？")
            page.keyboard.press("Enter")
            page.wait_for_function("document.querySelectorAll('.msg.assistant .verify-bar').length >= 2", timeout=60000)
            first, second = mock.requests[0]["body"], mock.requests[1]["body"]
            assert first["max_completion_tokens"] == 32768 and first["reasoning_split"] is True and first["tools"]  # the relay's ceiling
            # the page asks in the default service's own terms (the relay adds the upstream's), and reads them back
            asked = relay.chat[0]["body"]
            assert asked["model"] == "Tao-R1" and "reasoning_split" not in asked and first["model"] == "MiniMax-M3"
            assert "MiniMax" not in json.dumps(relay.chat, ensure_ascii=False)
            assert first["messages"][0]["role"] == "system" and "[[passage_id]]" in first["messages"][0]["content"]
            system = first["messages"][0]["content"]
            assert system.startswith("你是道乃久") and "MiniMax" not in system and "底层语言模型：" not in system  # no model named
            replay = second["messages"][2]
            assert replay["tool_calls"][0]["function"] == {"name": "classics__search", "arguments": '{"query": "桂枝汤 主之", "k": 3}'}
            assert replay["reasoning_details"][0]["text"] == "用户问桂枝汤的主治，先检索原文。"
            assert replay["reasoning_details"][0]["format"] == "MiniMax-response-v1"  # the page kept it as Tao-…; the relay restores it
            assert second["messages"][3]["role"] == "tool" and "shanghanlun.c013" in second["messages"][3]["content"]
            later = mock.requests[4]["body"]["messages"]  # the first turn whole, the self-check's note in it
            assert [m["role"] for m in later] == ["system", "user", "assistant", "tool", "assistant", "user", "assistant", "tool",
                                                  "assistant", "user"]
            assert later[5]["content"] == told["content"] and "fake.999" not in later[8]["content"]
            # the conversation survives a reload, and keeps nothing of the upstream
            page.reload()
            page.wait_for_selector(".conv.active", timeout=15000)
            assert page.locator(".msg.assistant").count() == 2
            stored = page.evaluate("import('./js/store.js').then((s) => s.listConversations()).then((l) => JSON.stringify(l))")
            assert "MiniMax" not in stored and '"model":"Tao-R1"' in stored and '"format":"Tao-response-v1"' in stored
            # an answer cut at the output limit is written on from where it stopped, and reads as one answer
            asked_before = len(mock.requests)
            page.fill("#input", "请写一篇长篇的桂枝汤论述。")
            page.keyboard.press("Enter")
            page.wait_for_function("document.querySelectorAll('.msg.assistant .verify-bar').length >= 3", timeout=60000)
            long = page.locator(".msg.assistant").nth(2)
            assert long.locator(".md").count() == 1 and long.locator(".notice:not(.check)").count() == 0
            assert "《伤寒论》以桂枝汤治太阳中风" in long.inner_text() and "不构成医疗建议" in long.inner_text()
            on = mock.requests[asked_before + 2]["body"]["messages"]  # the round asked to write on: the cut answer, the note
            assert on[-1]["role"] == "user" and on[-1]["content"].startswith("［提示：上面的回答")
            assert on[-2]["role"] == "assistant" and on[-2]["content"] == ANSWER[:LONG_CUT]
            # the answer, written on, self-checked whole: the passage that does not exist named, looked for, and dropped
            told = mock.requests[asked_before + 3]["body"]["messages"][-1]["content"]
            assert len(mock.requests) - asked_before == 5 and told.startswith("［自查：") and "[[fake.999]]" in told
            assert "fake.999" in long.locator(".notice.check").inner_text()
            # one that spent all of it on thinking is asked again without (MiniMax-M3, behind the relay, is asked so as the
            # page asks): what it showed of that goes
            asked_before = len(mock.requests)
            page.fill("#input", "这个问题请想得很久再答。")
            page.keyboard.press("Enter")
            page.wait_for_function("document.querySelectorAll('.msg.assistant .verify-bar').length >= 4", timeout=60000)
            thought = page.locator(".msg.assistant").nth(3)
            assert "想了又想" not in thought.inner_text() and thought.locator(".md").count() == 1
            assert thought.locator(".notice:not(.check)").count() == 0
            again, cut = mock.requests[asked_before + 2]["body"], mock.requests[asked_before + 1]["body"]
            assert again["thinking"] == {"type": "disabled"} and "reasoning_effort" not in again and "thinking" not in cut
            assert "reasoning_effort" not in cut and again["messages"] == cut["messages"]
            # the page reloaded while the self-check's rewrite is asked for: opened again, it takes the rewrite out, and the
            # answer it was about stands, the note saying so, as when a rewrite fails — not a turn left without its answer
            held_rewrites: list = []

            def hold_the_rewrite(route) -> None:
                said = (json.loads(route.request.post_data or "{}").get("messages") or [{}])[-1].get("content")
                if str(said or "").startswith(SELF_CHECK):
                    held_rewrites.append(route)  # not answered: the page is reloaded meanwhile
                else:
                    route.continue_()

            page.route(f"{relay.url}/v1/chat/completions", hold_the_rewrite)
            page.fill("#input", "桂枝汤的配伍如何？")
            page.keyboard.press("Enter")
            # the turn as the page keeps it, as it runs too
            kept = """() => import('./js/store.js').then((s) => s.listConversations())
                .then((l) => l.map((c) => c.messages.filter((m) => m.role === 'assistant')[4]).find(Boolean) || {})"""
            for _ in range(150):  # kept while the rewrite is asked for: the answer folded, the self-check's note under it
                if any(s["type"] == "check" for s in page.evaluate(kept).get("segments", [])):
                    break
                page.wait_for_timeout(200)
            assert len(held_rewrites) == 1 and page.evaluate(kept)["status"] == "streaming"
            page.reload()
            page.wait_for_selector(".conv.active", timeout=15000)
            page.wait_for_function("document.querySelectorAll('.msg.assistant .verify-bar').length >= 5", timeout=30000)
            page.wait_for_function("document.querySelectorAll('.md .cite.pending').length === 0", timeout=15000)
            closed = page.locator(".msg.assistant").nth(4)
            assert closed.locator(".notice.check").inner_text() == "自查：初稿所引的 fake.999 在语料中查无此段；重新作答未能完成，上面的回答未经更正。"
            assert closed.locator(".md .cite.bad").count() == 1 and not closed.locator("details.draft").count()
            assert not closed.locator(".notice.err").count() and not closed.locator("button.resume").count()
            assert page.evaluate(kept)["status"] == "done"  # and kept so
            page.unroute(f"{relay.url}/v1/chat/completions", hold_the_rewrite)
            # the day's free calls run out as the self-check asks for a rewrite: the answer it was about stands, the
            # note says why, and the service is paused until the hour the relay named, as after a turn it refused
            def spend_at_the_rewrite(route) -> None:
                said = (json.loads(route.request.post_data or "{}").get("messages") or [{}])[-1].get("content")
                if str(said or "").startswith(SELF_CHECK):
                    relay.spent = True
                route.continue_()

            page.route(f"{relay.url}/v1/chat/completions", spend_at_the_rewrite)
            asked_before, chats = len(mock.requests), len(relay.chat)
            page.fill("#input", "桂枝汤的方义是什么？")
            page.keyboard.press("Enter")
            page.wait_for_function("document.querySelectorAll('.msg.assistant .verify-bar').length >= 6", timeout=60000)
            page.wait_for_function("document.querySelectorAll('.md .cite.pending').length === 0", timeout=15000)
            # the turn before it goes as it stands: its answer last, not the self-check's note to rewrite it
            sent = mock.requests[asked_before]["body"]["messages"]
            assert sent[-3]["role"] == "tool" and sent[-2]["role"] == "assistant" and "[[fake.999]]" in sent[-2]["content"]
            refused = page.locator(".msg.assistant").nth(5)
            assert refused.locator(".notice.check").inner_text() == (
                f"自查：初稿所引的 fake.999 在语料中查无此段；重新作答未能完成（{SPENT}），上面的回答未经更正。")
            assert refused.locator(".md .cite.bad").count() == 1 and not refused.locator("details.draft").count()
            assert not refused.locator(".notice.err").count() and "查无此段" in refused.locator(".verify-bar").inner_text()
            assert len(mock.requests) - asked_before == 2 and len(relay.chat) - chats == 3  # the rewrite refused, once
            paused = page.locator("#pause")
            assert paused.is_visible() and paused.inner_text().startswith("暂停到 ") and paused.inner_text().endswith(f"，不再发送请求：{SPENT}")
            assert not errors, errors
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
        relay.shutdown()
        mock.shutdown()


def _png_dpi(data: bytes) -> tuple[int, int]:
    """(width in pixels, dots per inch) of a PNG: its IHDR and its pHYs."""
    import struct

    width, at = struct.unpack(">I", data[16:20])[0], 8
    while at < len(data):
        n, kind = struct.unpack(">I4s", data[at: at + 8])
        if kind == b"pHYs":
            ppm, _, unit = struct.unpack(">IIB", data[at + 8: at + 17])
            return width, round(ppm * 0.0254) if unit == 1 else 0
        at += 12 + n
    return width, 0


def _tiff_info(data: bytes) -> tuple[int, int]:
    """(width in pixels, dots per inch) of a little-endian TIFF: its first directory."""
    import struct

    assert data[:4] == b"II*\x00"
    ifd = struct.unpack("<I", data[4:8])[0]
    tags = {}
    for k in range(struct.unpack("<H", data[ifd: ifd + 2])[0]):
        tag, kind, count, value = struct.unpack("<HHII", data[ifd + 2 + 12 * k: ifd + 14 + 12 * k])
        tags[tag] = (kind, count, value)
    num, den = struct.unpack("<II", data[tags[282][2]: tags[282][2] + 8])
    return tags[256][2], num // den


def _docx_text(path) -> str:
    """The paragraphs of a Word document (its tables' cells among them), one a line."""
    import xml.etree.ElementTree as ET
    import zipfile

    with zipfile.ZipFile(path) as z:
        root = ET.fromstring(z.read("word/document.xml"))
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    return "\n".join("".join(t.text or "" for t in p.iter(f"{w}t")) for p in root.iter(f"{w}p"))


def test_charts_in_the_browser(tmp_path):
    """A study's figures and tables under its step — one at a time, a chart as its table or as a journal prints it,
    exported as SVG, PNG and TIFF at a journal's width and resolution, as one figure in panels; a table copied for Word,
    downloaded as Word and LaTeX — a chart the model draws in a ```chart block and a table it writes, and the tool
    console's; the model is told which figures and tables the page shows, never their data."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    consent = {"v": 1, "logs": False, "at": "2026-09-28T00:00:00Z"}
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            ctx = browser.new_context(viewport={"width": 1280, "height": 900}, locale="zh-CN", accept_downloads=True)
            ctx.add_init_script(f"localStorage.setItem('tc.consent', {json.dumps(json.dumps(consent))});")
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            page.fill("#input", "用图表比较桂枝汤与麻黄汤")
            page.keyboard.press("Enter")
            page.wait_for_selector(".msg.assistant .actions .meta", timeout=60000)
            # the study's figures and tables, under its step: tabs, one at a time
            tabs = page.eval_on_selector_all(".msg.assistant .charts .chart-tabs [role=tab]", "els => els.map(e => e.textContent)")
            assert tabs == ["图1 配伍比例对照", "图2 方剂相似度", "表1 桂枝汤、麻黄汤的组成与剂量", "表2 方剂两两比较"]
            assert page.locator(".msg.assistant .charts .viz-svg path").count() >= 4  # the bars
            page.click(".msg.assistant .chart-tabs [role=tab] >> nth=1")
            assert page.inner_text(".msg.assistant .charts .viz-card .title") == "图2　方剂相似度"
            # the chart the model drew in its answer, and its table: three-line, with its caption and notes, to Word
            assert page.inner_text(".md figure.viz-card .title") == "桂枝汤与麻黄汤共有之药" and not page.query_selector(".md pre")
            page.click(".md figure.viz-card .viz-toggle >> text=表格")
            assert page.eval_on_selector_all(".md .viz-table tbody tr", "rows => rows.map(r => r.textContent)") == ["桂2", "甘草2"]
            assert page.inner_text(".md .md-table .tbl-cap") == "表1　两方共有之药的剂量"
            assert page.inner_text(".md .md-table .tbl-note").startswith("注：剂量照原书所写")
            page.click(".md .md-table-tools .viz-dl > button")
            with page.expect_download() as word:
                page.click(".md .md-table-tools .viz-menu button >> text=Word 文档（.docx）")
            doc = _docx_text(word.value.path())
            assert word.value.suggested_filename == "表1-两方共有之药的剂量.docx"
            assert "表1　两方共有之药的剂量" in doc and "三两" in doc and "注：剂量照原书所写；n = 2。" in doc
            # a figure's export: a journal's style at its width and resolution — PNG and TIFF say their dpi — SVG, CSV
            card = ".msg.assistant .charts .viz-card"
            page.click(f"{card} .viz-dl > button")
            with page.expect_download() as png:
                page.click(f"{card} .viz-export button >> text=PNG")
            assert png.value.suggested_filename == "图2-方剂相似度.png"
            data = Path(png.value.path()).read_bytes()
            assert data[:8] == b"\x89PNG\r\n\x1a\n" and _png_dpi(data) == (1417, 300)  # 120 mm at 300 dpi
            page.check(f"{card} .viz-export input[value=single]")
            page.check(f"{card} .viz-export input[value='600']")
            with page.expect_download() as tif:
                page.click(f"{card} .viz-export button >> text=TIFF")
            assert tif.value.suggested_filename == "图2-方剂相似度.tif" and _tiff_info(Path(tif.value.path()).read_bytes()) == (2008, 600)
            with page.expect_download() as svg_file:
                page.click(f"{card} .viz-export button >> text=SVG")
            figure = Path(svg_file.value.path()).read_text(encoding="utf-8")
            assert 'width="85mm"' in figure and "图2" in figure and "方剂相似度" in figure and "var(--" not in figure
            with page.expect_download() as csv_file:
                page.click(f"{card} .viz-export button >> text=CSV")
            table = Path(csv_file.value.path()).read_text(encoding="utf-8")
            assert table.startswith("\ufeff") and "桂枝汤" in table and "麻黄汤" in table
            page.keyboard.press("Escape")
            # the journal style in the page: what the download gives, its caption under it
            page.click(f"{card} .viz-toggle >> text=期刊样式")
            assert "图2" in page.text_content(f"{card} .viz-paper") and page.is_visible(f"{card} .viz-paper svg")
            # all the figures as one figure in panels; all the tables in one Word document
            page.click(".msg.assistant .chart-all .viz-dl > button")
            with page.expect_download() as panels:
                page.click(".msg.assistant .chart-all .viz-export button >> text=SVG")
            figure = Path(panels.value.path()).read_text(encoding="utf-8")
            assert 'width="175mm"' in figure and "（A）配伍比例对照" in figure and "（B）方剂相似度" in figure
            page.keyboard.press("Escape")
            with page.expect_download() as all_tables:
                page.click(".msg.assistant .chart-all button >> text=全部表格（Word）")
            doc = _docx_text(all_tables.value.path())
            assert "表1　桂枝汤、麻黄汤的组成与剂量" in doc and "表2　方剂两两比较" in doc
            # a table of the study: three-line, its notes under it; LaTeX, and a copy that pastes into Word as a table
            page.click(".msg.assistant .chart-tabs [role=tab] >> nth=2")
            assert page.locator(".msg.assistant .charts .tbl-card .sci-table tbody tr").count() >= 4
            assert page.inner_text(".msg.assistant .tbl-card .tbl-notes").startswith("注：各方取其原方")
            page.click(".msg.assistant .tbl-card .viz-dl > button")
            with page.expect_download() as tex:
                page.click(".msg.assistant .tbl-card .viz-menu button >> text=LaTeX（booktabs）")
            latex = Path(tex.value.path()).read_text(encoding="utf-8")
            assert "\\toprule" in latex and "\\midrule" in latex and "\\bottomrule" in latex and "桂枝汤" in latex
            ctx.grant_permissions(["clipboard-read", "clipboard-write"])
            page.click(".msg.assistant .tbl-card button >> text=复制")
            page.wait_for_selector(".toast >> text=已复制", timeout=10000)
            copied = page.evaluate("async () => { const [item] = await navigator.clipboard.read(); return await (await item.getType('text/html')).text(); }")
            assert "border-top:1.5pt solid #000" in copied and "表1" in copied and "桂枝汤" in copied
            # what the model read of the result: which figures and tables the page shows, not their data
            told = next(m["content"] for m in mock.requests[1]["body"]["messages"] if m["role"] == "tool")
            assert '"charts_shown":["配伍比例对照","方剂相似度"]' in told and '"heatmap"' not in told
            assert '"tables_shown":["桂枝汤、麻黄汤的组成与剂量","方剂两两比较"]' in told and '"columns"' not in told
            # the same comparison asked again in the turn's next round is answered from the first, not run again: its
            # step says so, the model is told so, and its figures are not shown a second time
            page.fill("#input", "用图表比较桂枝汤与麻黄汤，再查一遍。")
            page.keyboard.press("Enter")
            page.wait_for_function("document.querySelectorAll('.msg.assistant .actions .meta').length >= 2", timeout=60000)
            again = page.locator(".msg.assistant").nth(1)
            said = again.locator(".steps .tool .row > .sm").all_inner_texts()
            assert len(said) == 2 and said[1] == f"{said[0]}（与先前的同一调用相同，没有重新运行）", said
            assert again.locator(".charts .chart-tabs").count() == 1 and again.locator(".charts .viz-card").count() == 1
            last = [m["content"] for m in mock.requests[-1]["body"]["messages"] if m["role"] == "tool"]
            assert last[-1] == f"{last[-2]}\n\n［与本轮第 1 轮的同一调用相同：结果取自那一次，没有重新运行］"
            # the tool console draws the charts of what it runs
            page.click("#toggle-drawer")
            page.click(".drawer .tab >> text=工具台")
            page.fill(".drawer input[type=search]", "study.usage")
            page.click(".drawer .tool-item >> nth=0")
            page.fill(".drawer .console-form input[type=text] >> nth=0", "甘草")
            page.click(".drawer .console-form .btn >> text=运行")
            page.wait_for_selector(".drawer .console-form .charts .viz-svg", timeout=30000)
            assert page.locator(".drawer .console-form .chart-tabs [role=tab]").count() >= 2
            # a research protocol run there is offered as a document to download
            page.click(".drawer .console-form .icon-btn[aria-label=关闭]")
            page.fill(".drawer input[type=search]", "study.protocol")
            page.click(".drawer .tool-item >> nth=0")
            page.fill(".drawer .console-form textarea >> nth=0", "桂枝汤与桂枝加桂汤的组成与剂量有何异同？")
            page.click(".drawer .console-form .btn >> text=运行")
            page.wait_for_selector(".drawer .console-form .doc-dl", timeout=60000)
            with page.expect_download() as doc:
                page.click(".drawer .console-form .doc-dl")
            assert doc.value.suggested_filename.endswith("研究方案.md")
            text = Path(doc.value.path()).read_text(encoding="utf-8")
            assert text.startswith("# 桂枝汤") and "证伪条件" in text and "桂枝加桂汤即桂枝汤加重桂之量" in text
            assert not errors, errors
            browser.close()
    finally:
        srv.shutdown()
        relay.shutdown()
        mock.shutdown()


def test_a_search_that_does_not_come_back_does_not_hold_up_the_answer(tmp_path):
    """A comparison and a search in one round, the search held: the steps count the comparison done and the search
    running, and after a while offer 不再等待 — taken, the search is not waited for, the model answers from the comparison
    with both calls in their places, asked with no tool to call and told which call it lacks, and the answer says it may
    be incomplete; a search held past its deadline ends without anyone asking; a stop while one is held leaves the page
    ready for the next question, and the turn can be taken up again (继续作答) from what its calls gave, none of them run
    again.  The rounds used, the answer is asked for with no tool to call; a model that calls tools all the same gets no
    call run, and its turn ends saying so — taken up again, it is asked again, and still no call runs.  The day's free
    calls running out while a search runs, the turn fails saying so, asked once, and the service is paused until the
    hour the relay named: the composer says so, a question, 继续作答 and 重试 are held back and nothing is sent, and a page
    opened again is still paused; once the hour is past, the turn taken up again is answered from the search, which
    does not run again."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import BOTH, KEEP_CALLING, PARTIAL_ANSWER, RESUMED, SPENT, SPENT_FOR, MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    consent = {"v": 1, "logs": False, "at": "2026-09-28T00:00:00Z"}
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            ctx = browser.new_context(viewport={"width": 1280, "height": 900}, locale="zh-CN")
            ctx.add_init_script(f"localStorage.setItem('tc.consent', {json.dumps(json.dumps(consent))});"
                                f"localStorage.setItem('tc.settings', {json.dumps(json.dumps({'maxSteps': 2}))});")
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            held: list = []
            ran: list[str] = []  # the model's calls the runtime was asked to run, once no search is held

            def hold_the_search(route) -> None:  # a search never comes back; every other call does
                if json.loads(route.request.post_data or "{}").get("name") == "classics__search":
                    held.append(route)
                else:
                    route.continue_()

            def run(route) -> None:  # not the page's own checks of a quotation, which go the same way
                name = json.loads(route.request.post_data or "{}").get("name")
                if name != "philology.normalize":
                    ran.append(name)
                route.continue_()

            def spend(route) -> None:  # the day's free calls run out while the call runs
                relay.spent = True
                run(route)

            def ended() -> None:
                """The turn under way has ended."""
                page.wait_for_function("!document.querySelector('#send').classList.contains('stop')", timeout=60000)

            page.route("**/api/call", hold_the_search)
            page.clock.install()  # the page's own time, which the test moves on
            page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)

            def held_round(n: int):
                """The n-th answer's round of tools under way: the comparison done, the search held."""
                page.fill("#input", f"用{BOTH}比较桂枝汤与麻黄汤")
                page.keyboard.press("Enter")
                page.wait_for_function(f"document.querySelectorAll('.msg.assistant')[{n}]?.querySelector('.steps .head')"
                                       "?.textContent.includes('正在调用工具（1/2）')", timeout=60000)
                return page.locator(".msg.assistant").nth(n)

            def told() -> list[dict]:
                """What the model was told of the calls, in the last request."""
                return [m for m in mock.requests[-1]["body"]["messages"] if m["role"] == "tool"]

            # the comparison done, the search running: so the steps say, and after a while the page offers the answer
            first = held_round(0)
            assert first.locator(".steps .tool .st.ok").count() == 1 and first.locator(".steps .tool .st .spinner").count() == 1
            assert first.locator(".steps .tool .row > .sm").nth(1).text_content() == "运行中…" and not first.locator(".steps .offer").count()
            assert first.locator(".steps").evaluate_all(STRAY_TEXT) == []  # the offer not made yet, nor written as "null"
            page.clock.fast_forward(21000)
            page.wait_for_selector(".msg.assistant .steps .offer button", timeout=10000)
            assert first.locator(".steps .tool .row > .ms").nth(1).text_content().endswith("秒")  # how long the search has run
            # taken: the search is not waited for, and the model answers from the comparison, told what it did not get
            asked = len(mock.requests)
            page.click(".msg.assistant .steps .offer button")
            page.wait_for_selector(".msg.assistant .actions .meta", timeout=60000)
            assert PARTIAL_ANSWER in first.locator(".md").inner_text()
            assert "你选择了不再等待工具，回答可能不完整。" in first.locator(".notice.err").inner_text()
            assert first.locator(".steps .tool .st.ok").count() == 1 and first.locator(".steps .tool .st.warn").count() == 1
            assert first.locator(".steps .tool .row > .sm").nth(1).text_content() == "没有等它：你选择了先看回答"
            assert len(mock.requests) == asked + 1 and [m["tool_call_id"] for m in told()] == ["call_1", "call_2"]
            assert mock.requests[-1]["body"]["tool_choice"] == "none" and mock.requests[-2]["body"]["tool_choice"] == "auto"
            assert not told()[0]["content"].startswith("ERROR") and "桂枝汤" in told()[0]["content"]
            assert told()[1]["content"].startswith("ERROR: 用户想先看到回答，这个调用没有等到结果。")
            assert "［提示：用户想先看到回答，请根据已有结果直接作答" in told()[1]["content"]
            assert told()[1]["content"].endswith('［这些调用没有得到结果：classics__search {"query":"桂枝汤 主之","k":3}（没有等到）。'
                                                 "回答时请说明缺了哪些结果，不要编造它们的内容］")
            # held past its deadline — two minutes of the page's time — the search ends, and the model is asked without it
            second = held_round(1)
            page.clock.fast_forward(61000)
            page.clock.fast_forward(61000)
            page.wait_for_function("document.querySelectorAll('.msg.assistant .actions .meta').length >= 2", timeout=60000)
            assert second.locator(".steps .tool .st.warn").count() == 1 and not second.locator(".notice").count()
            assert second.locator(".steps .tool .row > .sm").nth(1).text_content() == "运行了 120 秒还没有完成，不再等待"
            assert told()[-1]["content"].startswith("ERROR: 这个调用运行了 120 秒还没有完成，页面不再等待，结果不可用。")
            # a stop while it is held: the call ends as stopped, and the page is ready for the next question
            third = held_round(2)
            page.click("#send.stop")
            page.wait_for_function("!document.querySelector('#send').classList.contains('stop')", timeout=10000)
            assert third.locator(".steps .tool .st.off").count() == 1 and third.locator(".notice.warn").count() == 1
            assert len(held) == 3
            page.unroute("**/api/call")
            for route in held:
                try:
                    route.abort()
                except Error:
                    pass  # the page has given it up already
            page.route("**/api/call", run)
            # taken up again (继续作答): no call runs again, and the model is asked for the answer, with no tool to call,
            # from what the calls gave — the comparison, and the search's stop
            asked = len(mock.requests)
            third.locator(".notice.warn button.resume").click()
            third.locator(".md", has_text=PARTIAL_ANSWER).wait_for(timeout=60000)
            ended()
            assert len(mock.requests) == asked + 1 and mock.requests[-1]["body"]["tool_choice"] == "none" and not ran
            assert [m["tool_call_id"] for m in told()][-2:] == ["call_1", "call_2"] and told()[-1]["content"] == f"ERROR: 调用已停止\n\n{RESUMED}"
            assert not third.locator(".notice").count() and third.locator(".steps .tool .st.ok").count() == 1
            # and the next question is answered — one the model searches for twice, in two rounds, each call under the
            # same id (a service that numbers its calls afresh in each reply): each step ends as its own, the second
            # answered from the first, not run again; its two rounds used, the answer is asked for with no tool to call
            ran.clear()
            asked = len(mock.requests)
            page.fill("#input", "桂枝汤主治什么？请再查一遍原文。")
            page.keyboard.press("Enter")
            page.wait_for_function("document.querySelectorAll('.msg.assistant')[3]?.querySelector('.verify-bar')", timeout=60000)
            fourth = page.locator(".msg.assistant").nth(3)
            assert [m["tool_call_id"] for m in mock.requests[-1]["body"]["messages"] if m["role"] == "tool"][-2:] == ["call_1", "call_1"]
            assert [r["body"]["tool_choice"] for r in mock.requests[asked:]] == ["auto", "auto", "none"]
            assert fourth.locator(".steps .tool .st.ok").count() == 2 and not fourth.locator(".notice").count()
            assert fourth.locator(".steps .tool .row > .sm").all_inner_texts() == ["3 条命中", "3 条命中（与先前的同一调用相同，没有重新运行）"]
            assert ran == ["classics__search"] and told()[-1]["content"].endswith(
                "［与本轮第 1 轮的同一调用相同：结果取自那一次，没有重新运行］\n\n［提示：回答这个问题的工具调用已用完，请根据已有结果直接作答，不要再调用工具］")
            # a model that calls tools however it is asked: once its rounds are used its calls are not run, and its turn
            # ends saying it gave no answer; taken up again, it is asked twice more — no call runs, and it ends so again
            ran.clear()
            asked = len(mock.requests)
            page.fill("#input", f"桂枝汤主治什么？请{KEEP_CALLING}。")
            page.keyboard.press("Enter")
            page.wait_for_function("document.querySelectorAll('.msg.assistant')[4]?.querySelector('.notice.err')", timeout=60000)
            ended()
            fifth = page.locator(".msg.assistant").nth(4)
            assert [r["body"]["tool_choice"] for r in mock.requests[asked:]] == ["auto", "auto", "none", "none"]
            assert ran == ["classics__search"] and fifth.locator(".steps .tool .st.ok").count() == 2  # the second from the first
            assert "工具已经停止调用，模型却仍要调用，没有给出回答。" in fifth.locator(".notice.err").inner_text()
            asked = len(mock.requests)
            fifth.locator(".notice.err button.resume").click()
            ended()
            page.wait_for_function("document.querySelectorAll('.msg.assistant')[4]?.querySelector('.notice.err button.resume')", timeout=10000)
            assert [r["body"]["tool_choice"] for r in mock.requests[asked:]] == ["none", "none"] and len(ran) == 1
            assert told()[-2]["content"].endswith(RESUMED) and "工具已经停止调用" in fifth.locator(".notice.err").inner_text()
            # the day's free calls run out while the next question's search runs: the turn fails saying so, asked once (a
            # spent day is not asked again); once the conversation goes on, a turn before the last is not taken up again
            ran.clear()
            chats = len(relay.chat)
            page.unroute("**/api/call")
            page.route("**/api/call", spend)
            page.fill("#input", "桂枝汤主治什么？")
            page.keyboard.press("Enter")
            page.wait_for_function("document.querySelectorAll('.msg.assistant')[5]?.querySelector('.notice.err button.resume')", timeout=60000)
            ended()
            sixth = page.locator(".msg.assistant").nth(5)
            assert sixth.locator(".notice.err .grow").inner_text() == SPENT and len(relay.chat) == chats + 2
            assert ran == ["classics__search"] and sixth.locator(".steps .tool .st.ok").count() == 1
            assert not fifth.locator("button.resume").count() and fifth.locator(".notice.err").count() == 1
            # the relay said when they come back (Retry-After): until then nothing is sent to it — the composer says until
            # when, and a question, 继续作答, 重试 and a question edited are held back with a note, the question left where
            # it was typed
            paused = page.locator("#pause")
            assert paused.is_visible() and paused.inner_text().startswith("暂停到 ") and paused.inner_text().endswith(f"，不再发送请求：{SPENT}")
            page.evaluate("""() => { window.notes = [];
              new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.classList?.contains("toast") && window.notes.push(n.textContent))))
                .observe(document.body, { childList: true, subtree: true }); }""")
            page.fill("#input", "麻黄汤主治什么？")
            page.keyboard.press("Enter")
            sixth.locator(".notice.err button.resume").click()
            sixth.locator(".notice.err button", has_text="重试").click()
            asked_last = page.locator(".msg.user").nth(5)
            asked_last.hover()
            asked_last.locator("button[aria-label='编辑']").click()
            asked_last.locator(".edit-box textarea").fill("麻黄汤的组成是什么？")
            asked_last.locator(".edit-box button", has_text="发送").click()
            page.wait_for_function("window.notes.length >= 4", timeout=10000)
            assert len(page.evaluate("window.notes")) == 4 and all(x.endswith(SPENT) for x in page.evaluate("window.notes"))
            asked_last.locator(".edit-box button", has_text="取消").click()
            assert len(relay.chat) == chats + 2 and page.locator(".msg.assistant").count() == 6 and page.input_value("#input") == "麻黄汤主治什么？"
            assert asked_last.locator(".bubble").inner_text() == "桂枝汤主治什么？" and sixth.locator(".notice.err .grow").inner_text() == SPENT
            # a page opened again is still paused
            again = ctx.new_page()
            again.goto(page.url)
            again.wait_for_selector("#pause:not([hidden])", timeout=30000)
            assert again.locator("#pause").inner_text() == paused.inner_text()
            again.close()
            # the hour past, the pause is over; taken up again, the turn is answered from the search, which does not run
            # again
            page.fill("#input", "")
            page.clock.fast_forward(SPENT_FOR * 1000)
            page.wait_for_selector("#pause", state="hidden", timeout=10000)
            relay.spent = False
            asked = len(mock.requests)
            sixth.locator(".notice.err button.resume").click()
            page.wait_for_function("document.querySelectorAll('.msg.assistant')[5]?.querySelector('.verify-bar')", timeout=60000)
            ended()
            assert len(mock.requests) == asked + 1 and mock.requests[-1]["body"]["tool_choice"] == "none" and ran == ["classics__search"]
            assert told()[-1]["content"].endswith(RESUMED) and not sixth.locator(".notice").count()
            assert not errors, errors
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
        relay.shutdown()
        mock.shutdown()


def test_the_page_says_it_waits_for_the_model_in_every_round(tmp_path):
    """A model request that has sent nothing of its reply is said to be waited for — with how long once that is worth
    counting, and, after half a minute, that the service is slow and is asked again by itself.  In a later round too:
    the steps above are done then, and a page that showed nothing more looked as if it had stopped.  A request asked
    again after a failure says which try it is.  Once the reply comes the wait is gone."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    consent = {"v": 1, "logs": False, "at": "2026-09-28T00:00:00Z"}
    WAIT = ".msg.assistant .think.live.wait"
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            ctx = browser.new_context(viewport={"width": 1280, "height": 900}, locale="zh-CN")
            ctx.add_init_script(f"localStorage.setItem('tc.consent', {json.dumps(json.dumps(consent))});")
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            held: list = []
            holding = [True]

            def hold(route) -> None:  # the model's reply does not begin until the test lets it
                if holding[0] and route.request.method == "POST":
                    held.append(route)
                else:
                    route.continue_()

            def asked(n: int) -> None:
                for _ in range(400):
                    if len(held) >= n:
                        return
                    page.wait_for_timeout(25)
                raise AssertionError(f"the model was asked {len(held)} times, not {n}")

            page.route("**/v1/chat/completions", hold)
            page.clock.install()  # the page's own time, which the test moves on
            page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            page.wait_for_function("document.querySelector('.hero .keyhint')?.textContent.includes('默认服务')", timeout=10000)
            page.fill("#input", "桂枝汤主治什么？请给出原文。")
            page.keyboard.press("Enter")
            # the first round: asked, nothing heard — said at once, without seconds yet
            asked(1)
            page.wait_for_selector(WAIT, timeout=10000)
            assert page.text_content(f"{WAIT} summary") == "正在等待模型回应…"
            assert not page.query_selector(f"{WAIT} .slow")
            page.clock.fast_forward(6000)
            page.wait_for_function(f"/^正在等待模型回应… · [5-9] 秒$/.test(document.querySelector('{WAIT} summary')?.textContent || '')", timeout=10000)
            assert not page.query_selector(f"{WAIT} .slow")
            page.clock.fast_forward(30000)  # half a minute: slow, and the page says what it does about it
            page.wait_for_selector(f"{WAIT} .slow", timeout=10000)
            assert "回应较慢" in page.inner_text(f"{WAIT} .slow") and "自动重新请求" in page.inner_text(f"{WAIT} .slow")
            assert re.fullmatch(r"正在等待模型回应… · 3\d 秒", page.text_content(f"{WAIT} summary"))
            held[0].continue_()
            # the second round: its steps are done, and the model is asked again — the wait is said under them
            asked(2)
            page.wait_for_function("document.querySelector('.msg.assistant .steps') && !document.querySelector('.msg.assistant .steps .spinner')"
                                   f" && document.querySelector('{WAIT}')", timeout=20000)
            assert page.text_content(f"{WAIT} summary") == "正在等待模型回应…"
            assert page.evaluate(f"document.querySelector('.msg.assistant .body').lastElementChild === document.querySelector('{WAIT}')")
            # the request fails: asked again after its pause, the wait says which try this is
            held[1].fulfill(status=503, headers={"Access-Control-Allow-Origin": "*", "Content-Type": "application/json"},
                            body=json.dumps({"error": {"message": "默认服务暂时不可用，请稍后再试", "type": "upstream_error"}}, ensure_ascii=False))
            page.wait_for_function(f"(document.querySelector('{WAIT} summary')?.textContent || '').startsWith('正在重新请求模型（第 1 次重试）…')", timeout=10000)
            assert "正在重试（第 1 次）" in page.inner_text(".toasts")
            page.clock.fast_forward(3000)  # its pause
            asked(3)
            assert page.text_content(f"{WAIT} summary").startswith("正在重新请求模型（第 1 次重试）…")
            # the reply comes: no wait is shown any more, in this round or at the turn's end
            holding[0] = False
            held[2].continue_()
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=60000)
            assert not page.query_selector(".think.wait") and not page.query_selector(".think.live")
            assert "桂枝汤" in page.inner_text(".msg.assistant .md:not(.superseded)")
            assert errors == []
            browser.close()
    finally:
        srv.shutdown()
        mock.shutdown()
        relay.shutdown()


def test_a_research_run_on_the_server_is_followed_again_after_a_reload(tmp_path):
    """A research run the model asks for runs on the server in the background, its step saying how it goes: queued while
    the server finishes another, then running.  A second tab opened meanwhile leaves the turn to the first.  The page
    closed while the run goes on and opened again: the turn ends with what it had, and the run is followed again by its
    id, its step saying so, until its results come to the research panel and to the turn, which 继续作答 then answers
    from.  A stop asks the server to stop the run.  A run begun from the research panel is followed again after a
    reload too."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    import time

    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import RESEARCH, RESUMED, MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    gates: dict[str, threading.Event] = {}
    work = rt.jobs.work

    def held(job, stop, attach):  # each run waits until the test lets it go on
        gates.setdefault(job["id"], threading.Event()).wait(120)
        return work(job, stop, attach)

    rt.jobs.work = held
    go = lambda job: gates.setdefault(job, threading.Event()).set()  # noqa: E731
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/"
    consent = {"v": 1, "logs": False, "at": "2026-09-28T00:00:00Z"}

    def state(job: str, want: str) -> None:
        """The server's run reaches `want`."""
        deadline = time.time() + 60
        while rt.job(job)["state"] != want:
            assert time.time() < deadline, rt.job(job)
            time.sleep(0.1)

    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            ctx = browser.new_context(viewport={"width": 1280, "height": 900}, locale="zh-CN")
            ctx.add_init_script(f"localStorage.setItem('tc.consent', {json.dumps(json.dumps(consent))});")
            errors: list[str] = []

            def opened(path: str = ""):
                page = ctx.new_page()
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(url + path)
                page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
                return page

            def says(page, n: int, start: str) -> None:
                """The research step of the n-th answer says `start`…"""
                page.wait_for_function("([n, start]) => document.querySelectorAll('.msg.assistant')[n]"
                                       "?.querySelector('.steps .tool .row > .sm')?.textContent.startsWith(start)", arg=[n, start],
                                       timeout=60000)

            # another visitor's run goes on: the page's waits behind it, then runs
            ahead = rt.start_research("麻黄汤的源流", max_rounds=1)
            page = opened()
            page.fill("#input", f"{RESEARCH}：桂枝汤的源流")
            page.keyboard.press("Enter")
            says(page, 0, "排队中：服务正在完成另一项研究 · 已等 ")
            mine = next(j for j in rt.jobs.records if j != ahead)
            here = page.evaluate("location.hash")
            # a second tab leaves the turn to the first: it does not end it, and does not follow its run
            other = opened(here)
            other.wait_for_selector(".msg.assistant .steps", timeout=30000)
            assert not other.locator(".msg.assistant .notice").count()
            other.click(".conv.active")  # opened again from the list
            other.wait_for_timeout(500)
            assert not other.locator(".msg.assistant .notice").count()
            other.close()
            go(ahead)
            says(page, 0, "研究进行中 · 已运行 ")
            assert rt.job(mine)["state"] == "running"
            # the page closed while the run goes on, and opened again: the turn ends with what it had, its run followed
            page.close()
            page = opened(here)
            turn = page.locator(".msg.assistant").nth(0)
            assert turn.locator(".notice.err").inner_text().startswith("这一轮没有答完：页面在作答时关闭或刷新了")
            assert turn.locator(".notice.err button.resume").count() == 1
            assert turn.locator(".steps .head").inner_text().startswith("调用了 1 个工具，1 个仍在后台进行")
            says(page, 0, "后台继续 · 研究进行中 · 已运行 ")
            go(mine)
            page.wait_for_selector(".toast >> text=后台的研究已完成：结果在研究面板中", timeout=60000)
            assert turn.locator(".steps .tool .st.ok").count() == 1 and rt.job(mine)["state"] == "completed"
            page.click("#toggle-drawer")
            page.click(".drawer .tab:has-text('研究')")
            assert page.locator(".drawer .run-card").count() == 1
            # taken up again, the turn answers from the run's result, which the page now has
            asked = len(mock.requests)
            turn.locator(".notice.err button.resume").click()
            page.wait_for_function("document.querySelector('.msg.assistant .verify-bar')", timeout=60000)
            told = [m for m in mock.requests[-1]["body"]["messages"] if m["role"] == "tool"]
            assert len(mock.requests) == asked + 1 and [m["tool_call_id"] for m in told] == ["call_r"]
            assert told[0]["content"].startswith("{") and told[0]["content"].endswith(RESUMED)
            # a stop: the server is asked to stop the run, which ends after the task it runs
            page.fill("#input", f"{RESEARCH}：再看一次")
            page.keyboard.press("Enter")
            says(page, 1, "研究进行中 · 已运行 ")
            third = next(j for j in rt.jobs.records if j not in (ahead, mine))
            page.click("#send.stop")
            state(third, "cancel_requested")
            go(third)
            state(third, "cancelled")
            # a run begun from the research panel, the page reloaded meanwhile: followed again, its result in the panel
            page.click(".drawer .console-form summary")
            page.fill(".drawer .console-form textarea", "桂枝汤的加减")
            page.click(".drawer .console-form .btn >> text=运行研究")
            page.wait_for_function("document.querySelector('.drawer .console-form .muted')?.textContent.startsWith('研究进行中 · 已运行 ')",
                                   timeout=60000)
            fourth = next(j for j in rt.jobs.records if j not in (ahead, mine, third))
            page.reload()
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            page.click("#toggle-drawer")
            page.click(".drawer .tab:has-text('研究')")
            page.click(".drawer .console-form summary")
            page.wait_for_function("document.querySelector('.drawer .console-form .muted')?.textContent.startsWith('研究进行中 · 已运行 ')",
                                   timeout=60000)
            go(fourth)
            page.wait_for_selector(".toast >> text=研究完成", timeout=60000)
            assert page.locator(".drawer .run-card").count() == 2 and "桂枝汤的加减" in page.locator(".drawer .run-card").nth(0).inner_text()
            assert not errors, errors
            browser.close()
    finally:
        for gate in gates.values():
            gate.set()
        srv.shutdown()
        srv.server_close()
        relay.shutdown()
        mock.shutdown()

def test_claude_through_the_official_sdk(tmp_path):
    """The Claude adapter loads the pinned SDK from jsDelivr (fetched here by Python, TLS verified, and handed to the
    page), asks with adaptive thinking and server-side fallbacks, and replays the thinking block verbatim; a visitor who
    agreed to the records has each turn's requests timed in its record, as the SDK made them.  A turn stopped while its
    answer is written is taken up again (继续作答) with no tool to call, its calls not run again."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    import urllib.request

    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import ANSWER, LONG_CUT, RESUMED, MockAnthropic, MockRelay

    sdk = "https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@0.128.0/+esm"
    try:
        urllib.request.urlopen(sdk, timeout=20).close()
    except OSError as exc:
        pytest.skip(f"the Anthropic SDK cannot be fetched here: {exc}")

    def via_python(route):
        with urllib.request.urlopen(route.request.url, timeout=60) as r:
            route.fulfill(status=r.status, body=r.read(), headers={"content-type": r.headers.get("content-type", "text/javascript"),
                                                                    "access-control-allow-origin": "*"})

    mock = MockAnthropic().start()
    relay = MockRelay(mock.base_url).start()  # the site's relay, for the records only: the visitor asks with their own key
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    settings = {"provider": "anthropic", "baseUrls": {"anthropic": mock.base_url}, "keys": {"anthropic": "sk-test"}, "route": "direct"}
    agreed = {"v": 1, "logs": True, "at": "2026-10-23T08:00:00Z"}

    def records(turn: int, n: int = 1, wait: float = 25.0) -> list[dict]:
        """The first n records of the conversation's turn-th question (one each time it ran), once the page has sent them."""
        end = time.time() + wait
        while time.time() < end:
            found = [r for r in relay.records if r.get("turn") == turn]
            if len(found) >= n:
                return found[:n]
            time.sleep(0.2)
        raise AssertionError(f"no {n} records of turn {turn}")

    def record(turn: int) -> dict:
        """The record of the conversation's turn-th question, once the page has sent it."""
        return records(turn)[0]

    def ends(rec: dict) -> list:
        """Each of a record's model requests: its round, how it finished or why it failed; and that its times are in order."""
        for q in rec["requests"]:
            assert q["sent"] <= q["end"] and all(q["sent"] <= q[k] <= q["end"] for k in ("open", "first", "text", "last") if k in q), q
        return [(q["round"], q.get("finish") or q.get("failed")) for q in rec["requests"]]
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN")
            ctx.route("https://cdn.jsdelivr.net/**", via_python)
            ctx.add_init_script(f"localStorage.setItem('tc.settings', {json.dumps(json.dumps(settings))});"
                                f"localStorage.setItem('tc.consent', {json.dumps(json.dumps(agreed))});")
            page = ctx.new_page()
            page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            page.fill("#input", "桂枝汤主治什么？")
            page.keyboard.press("Enter")
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=60000)
            first, second = mock.requests[0], mock.requests[1]
            assert first["headers"]["anthropic-beta"] == "server-side-fallback-2026-07-01"
            assert first["body"]["fallbacks"] == "default" and first["body"]["model"] == "claude-opus-5"
            assert first["body"]["thinking"] == {"type": "adaptive", "display": "summarized"}
            assert all(t["eager_input_streaming"] for t in first["body"]["tools"])
            replay = second["body"]["messages"][1]["content"]
            assert replay[0] == {"type": "thinking", "thinking": "先检索原文。", "signature": "sig-abc"}
            assert replay[1]["type"] == "tool_use" and replay[1]["input"] == {"query": "桂枝汤 主之", "k": 3}
            assert second["body"]["messages"][2]["content"][0]["tool_use_id"] == "toolu_1"
            page.wait_for_function("document.querySelectorAll('.md .cite.pending').length === 0", timeout=15000)
            # the passage that does not exist, named by the self-check: looked for again, and the answer is given without it
            told = mock.requests[2]["body"]["messages"][-1]
            assert told["role"] == "user" and told["content"].startswith("［自查：") and "[[fake.999]]" in told["content"]
            assert mock.requests[3]["body"]["messages"][-1]["content"][0]["type"] == "tool_result"
            assert page.eval_on_selector_all(".md .cite", "els => els.map(e => e.className)") == ["cite ok", "cite warn", "cite ok"]
            assert first["body"]["max_tokens"] == 64000  # no number set: what Anthropic advises for a streamed reply
            # its record: Claude's requests, each timed through the fetch the SDK was given — the answer's text in the second,
            # the self-check's note after it, and the rewrite's two, its search the first's again and answered from it
            rec = record(1)
            assert rec["provider"] == "anthropic" and ends(rec) == [(1, "tool_use"), (2, "end_turn"), (3, "tool_use"), (4, "end_turn")]
            assert "text" not in rec["requests"][0] and "text" in rec["requests"][1] and rec["requests"][1]["output"] > 0
            assert [(t["round"], t["status"]) for t in rec["tools"]] == [(1, "ok"), (3, "ok")] and rec["tools"][0]["id"] == "toolu_1"
            assert [e["what"] for e in rec["events"]] == ["review", "reused"]

            def turn(question: str, n: int) -> list[dict]:
                """Ask, wait for the n-th answer, and return the requests the turn made."""
                before = len(mock.requests)
                page.fill("#input", question)
                page.keyboard.press("Enter")
                page.wait_for_function(f"document.querySelectorAll('.msg.assistant .verify-bar').length >= {n}", timeout=60000)
                return [r["body"] for r in mock.requests[before:]]

            def self_checked(asked: list[dict], at: int) -> bool:
                """The at-th request is the self-check's note on the passage that does not exist; the next, its search."""
                note = asked[at]["messages"][-1]["content"]
                return note.startswith("［自查：") and "[[fake.999]]" in note and len(asked) == at + 2

            # a reply whose stream ended part-way, or stopped without saying why, is asked again, not taken as the answer
            # (which, citing the passage that does not exist, the self-check then has rewritten)
            asked = turn("断流也请答：桂枝汤主治什么？", 2)
            assert asked[1] == asked[2] == asked[3] and self_checked(asked, 4)
            broken = page.locator(".msg.assistant").nth(1)
            assert broken.locator(".notice:not(.check)").count() == 0 and "不构成医疗建议" in broken.inner_text()
            assert ends(record(2)) == [(1, "tool_use"), (2, "unfinished"), (2, "unfinished"), (2, "end_turn"), (3, "tool_use"), (4, "end_turn")]
            # an answer cut at max_tokens is written on from where it stopped, as one answer, and is self-checked whole
            asked = turn("请写一篇长篇的桂枝汤论述。", 3)
            assert asked[2]["messages"][-1]["content"].startswith("［提示：上面的回答在输出上限处被截断了")
            assert asked[2]["messages"][-2]["content"][-1]["text"] == ANSWER[:LONG_CUT] and self_checked(asked, 3)
            long = page.locator(".msg.assistant").nth(2)
            assert long.locator(".md").count() == 1 and long.locator(".notice:not(.check)").count() == 0
            assert "不构成医疗建议" in long.inner_text()
            rec = record(3)
            assert ends(rec) == [(1, "tool_use"), (2, "max_tokens"), (3, "end_turn"), (4, "tool_use"), (5, "end_turn")]
            assert [e["what"] for e in rec["events"]] == ["continued", "review", "reused"]
            # one that spent all of it on thinking is asked again at low effort, still thinking (newer models always do)
            asked = turn("这个问题请想得很久再答。", 4)
            assert asked[2]["output_config"] == {"effort": "low"} and "output_config" not in asked[1] and self_checked(asked, 3)
            assert asked[2]["thinking"] == asked[1]["thinking"] and asked[2]["messages"] == asked[1]["messages"]
            thought = page.locator(".msg.assistant").nth(3)
            assert "想了又想" not in thought.inner_text() and thought.locator(".notice:not(.check)").count() == 0
            rec = record(4)
            assert ends(rec) == [(1, "tool_use"), (2, "max_tokens"), (3, "end_turn"), (4, "tool_use"), (5, "end_turn")]
            assert [e["what"] for e in rec["events"]] == ["lighter", "review", "reused"]
            # stopped while its answer is being written, the turn is taken up again (继续作答): what that answer had shown
            # goes, no call runs again, and Claude is asked with no tool to call, from the results with the page's note
            # after them — its answer, though it cites the passage that does not exist, not self-checked, since it could
            # look nothing up; each time the turn ran has its record, the second saying it was taken up again
            before = len(mock.requests)
            page.fill("#input", "请慢慢答：桂枝汤主治什么？")
            page.keyboard.press("Enter")
            page.wait_for_function("document.querySelectorAll('.msg.assistant')[4]?.querySelector('.md')?.textContent.includes('结论')",
                                   timeout=60000)
            page.click("#send.stop")
            slow = page.locator(".msg.assistant").nth(4)
            slow.locator(".notice.warn button.resume").click()
            page.wait_for_function("document.querySelectorAll('.msg.assistant')[4]?.textContent.includes('不构成医疗建议')", timeout=60000)
            page.wait_for_function("!document.querySelector('#send').classList.contains('stop')", timeout=10000)
            asked = [r["body"] for r in mock.requests[before:]]
            assert len(asked) == 3 and "tool_choice" not in asked[0] and "tool_choice" not in asked[1]
            assert asked[2]["tool_choice"] == {"type": "none"} and asked[2]["tools"] == asked[1]["tools"]
            assert asked[2]["messages"][:-1] == asked[1]["messages"][:-1]
            kept, sent = asked[1]["messages"][-1]["content"][-1], asked[2]["messages"][-1]["content"][-1]
            assert kept["tool_use_id"] == sent["tool_use_id"] == "toolu_1" and sent["content"] == f"{kept['content']}\n\n{RESUMED}"
            assert slow.locator(".md").count() == 1 and slow.locator(".notice").count() == 0
            assert slow.locator(".steps .tool .st.ok").count() == 1
            stopped, taken = records(5, 2)
            assert stopped["status"] == "stopped" and ends(stopped) == [(1, "tool_use"), (2, "stopped")] and "resumed" not in stopped
            assert [taken["status"], taken["resumed"], taken["rounds"], ends(taken), taken["tools"]] == ["done", 1, 3, [(3, "end_turn")], []]
            assert [e["what"] for e in taken["events"]] == ["resume"] and taken["ms"] >= stopped["ms"]
            # the tokens of both runs, added up (the stopped answer reported none)
            assert taken["usage"] == {"input": stopped["usage"]["input"] + 900, "output": stopped["usage"]["output"] + 120}
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
        relay.shutdown()
        mock.shutdown()


def test_a_published_page_connects_to_a_server_and_remembers_it(tmp_path):
    """The page served elsewhere (as on GitHub Pages) connects to `taochronos serve` in one step and, in auto mode, uses
    it again on the next visit; a server other machines can reach takes its token from the address, and without it
    says what is missing."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    import functools
    from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer

    class Static(SimpleHTTPRequestHandler):
        def log_message(self, *args) -> None:
            pass

    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    # no home: this server makes no runtime files for the browser.  With one, the browser's runtime starts wherever
    # Pyodide can be fetched, and the page's last visit below ends ready where it is to end without a runtime
    api = ChatServer(("127.0.0.1", 0), rt, web_root=ROOT / "web")
    locked = ChatServer(("127.0.0.1", 0), rt, web_root=ROOT / "web", home=ROOT, token="t0ken")
    pages = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Static, directory=str(ROOT / "web")))  # no runtime files
    for s in (api, locked, pages):
        threading.Thread(target=s.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            page = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN").new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{pages.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.bad", timeout=30000)  # no browser runtime here, no server known
            page.click(".hero-action")
            page.fill(".connect-row input[type=url]", f"http://127.0.0.1:{api.server_address[1]}/")
            page.click(".connect-row .btn")
            page.wait_for_selector(".connect .notice.warn", timeout=30000)  # connected: a server with only the demonstration corpus
            assert "尚未构建全量语料" in page.inner_text(".connect .notice.warn")
            # and nothing more of it, the settings neither: no 当前：…, no runtime, no counts
            pane = page.inner_text(".settings-pane")
            assert not any(w in pane for w in ("当前：", "本地服务", "项工具", "万段", "画像")), pane
            page.click(".modal-foot .btn:not(.secondary)")
            # the page itself says only that it is ready: no runtime, corpus or counts, and no 接入全部古籍 on the opening screen
            assert page.inner_text(".runtime-pill") == "运行环境\n已就绪" and page.inner_text("#hint") == "Tao-R1"
            assert page.query_selector(".hero") and not page.query_selector(".hero .status, .hero .hero-action")
            page.reload()  # auto mode: the server this browser worked with, first (this page has no runtime of its own)
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            page.click(".runtime-pill")
            page.wait_for_selector(".connect .notice.warn", timeout=10000)  # that server, with its demonstration corpus
            assert "当前：" not in page.inner_text(".settings-pane")
            page.click(".modal-foot .btn.secondary")
            assert json.loads(page.evaluate("localStorage.getItem('tc.settings')"))["runtime"] == "auto"

            page = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN").new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{locked.server_address[1]}/#token=t0ken")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            assert "token" not in page.url
            assert json.loads(page.evaluate("localStorage.getItem('tc.settings')"))["serverToken"] == "t0ken"
            page = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN").new_page()
            page.goto(f"http://127.0.0.1:{locked.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.bad", timeout=30000)
            assert "访问令牌" in page.inner_text(".hero .status")  # what went wrong is said, and how to put it right

            # the server this browser knew is down, so the browser's own runtime takes over: the bar never goes back
            ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN")
            ctx.add_init_script("""localStorage.setItem('tc.server', JSON.stringify('http://127.0.0.1:9'));
              window.__bars = [];
              const seen = (n) => n.nodeType === 1 && [n, ...n.querySelectorAll('[role=progressbar]')]
                .forEach((b) => b.getAttribute('role') === 'progressbar' && __bars.push(+b.getAttribute('aria-valuenow')));
              new MutationObserver((ms) => ms.forEach((m) => m.type === 'attributes' ? seen(m.target) : m.addedNodes.forEach(seen)))
                .observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-valuenow'] });""")
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{pages.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.bad", timeout=30000)  # and this page has no browser runtime either
            bars = page.evaluate("window.__bars")
            assert 12 in bars and bars == sorted(bars), bars

            # the server that served the page answers the page's look, then cannot start: the browser takes over without a word
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            seen: list = []

            def then_down(route) -> None:
                seen.append(route)
                if len(seen) == 2:
                    route.fulfill(status=503, content_type="application/json", body=json.dumps({"error": "全量语料服务未部署"}))
                else:
                    route.continue_()

            page.route("**/api/info", then_down)
            page.goto(f"http://127.0.0.1:{api.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.bad", timeout=30000)  # the browser's runtime is not on this server
            bars = page.evaluate("window.__bars")
            assert len(seen) >= 2 and 30 in bars and bars == sorted(bars), bars
            assert not page.query_selector(".toast"), page.inner_text(".toasts")
            assert not errors, errors
            browser.close()
    finally:
        for s in (api, locked, pages):
            s.shutdown()
            s.server_close()


def test_an_api_set_by_hand(tmp_path):
    """设置 → 模型 → 自定义 API: any OpenAI-compatible endpoint with its own address, model, key and headers."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import MockProvider

    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=ROOT / "web", home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    mock = MockProvider().start()
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            page = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN").new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            page.click("#model-chip")
            page.click(".provider-opt.add")
            page.fill(".custom-api input[type=text] >> nth=0", "我的网关")
            page.fill(".custom-api input[type=url]", mock.base_url)
            page.fill(".custom-api input[placeholder^='服务要求的模型名']", "my-model")
            tile = page.inner_text(".provider-opt.on")
            assert "我的网关" in tile and "my-model" in tile, tile  # the tile follows the form as it is filled
            page.click(".custom-api details summary")
            page.fill(".custom-api textarea >> nth=0", '{"X-Gateway": "tc-test"}')
            page.fill(".custom-api textarea >> nth=1", "{not json")
            assert "JSON 有误" in page.inner_text(".custom-api")  # a malformed field is shown, not taken
            page.fill(".custom-api textarea >> nth=1", '{"top_k": 20}')
            page.fill(".settings-pane input[type=password]", "sk-custom")
            page.click(".modal-foot .btn:not(.secondary)")
            assert "my-model（我的网关）" in page.get_attribute("#model-chip", "title")
            page.fill("#input", "桂枝汤主治什么？")
            page.keyboard.press("Enter")
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=60000)
            req = mock.requests[0]
            assert req["path"] == "/v1/chat/completions" and req["body"]["model"] == "my-model" and req["body"]["top_k"] == 20
            assert req["headers"]["Authorization"] == "Bearer sk-custom" and req["headers"]["X-Gateway"] == "tc-test"
            assert "my-model" not in req["body"]["messages"][0]["content"]  # the instructions name no model, the visitor's own included
            saved = json.loads(page.evaluate("localStorage.getItem('tc.settings')"))
            assert saved["provider"].startswith("custom-") and saved["customProviders"][0]["headers"] == {"X-Gateway": "tc-test"}
            assert req["body"]["max_tokens"] == 16000 and saved["contextTokens"] is None

            # its context budget: left empty, the one for a service other than Claude; set, each request keeps within it,
            # the room for its reply half of it at most and asked for no more — here, the conversation so far does not
            # fit, and its earlier turn is left out, the model told; the page keeps all of it
            def budget(value: str) -> None:
                page.click("#model-chip")
                field = page.get_by_label("上下文预算（tokens）")
                assert field.get_attribute("placeholder") == "自动（128000）"
                field.fill(value)
                page.click(".modal-foot .btn:not(.secondary)")

            def asked(question: str, n: int) -> dict:
                before = len(mock.requests)
                page.fill("#input", question)
                page.keyboard.press("Enter")
                page.wait_for_function(f"document.querySelectorAll('.msg.assistant .verify-bar').length >= {n}", timeout=60000)
                return mock.requests[before]["body"]

            budget("8000")
            assert json.loads(page.evaluate("localStorage.getItem('tc.settings')"))["contextTokens"] == 8000
            body = asked("它的组成呢？", 2)
            assert body["max_tokens"] == 4000 and [m["role"] for m in body["messages"]] == ["system", "user"]
            assert body["messages"][0]["content"].endswith(
                "［对话较长：为节省上下文，最早的 1 轮问答这次没有发送给你。用户提到其中的内容时，请说明你看不到那部分］")
            assert page.locator(".msg.user").all_inner_texts() == ["桂枝汤主治什么？", "它的组成呢？"]
            # left empty again: as it was
            budget("")
            assert json.loads(page.evaluate("localStorage.getItem('tc.settings')"))["contextTokens"] is None
            body = asked("麻黄汤呢？", 3)
            assert body["max_tokens"] == 16000 and "对话较长" not in body["messages"][0]["content"]
            whole = ["user", "assistant", "tool", "assistant", "user", "assistant", "tool", "assistant"]  # the self-check's note and rewrite in it
            assert [m["role"] for m in body["messages"]] == ["system"] + whole * 2 + ["user"]
            assert not errors, errors
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
        mock.shutdown()


def test_the_default_service_asks_nothing_and_records_only_with_consent(tmp_path):
    """道乃久默认服务 (the site's relay, site.json): a visitor asks at once, without a key; the page sends none; a turn is
    recorded only after the visitor agreed — never with a key or the settings — and no more once they say no; a relay
    slow to answer, or missed once, is still found; with the relay down the page asks for a key as before."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    def records(n, wait=25.0):
        end = time.time() + wait
        while len(relay.records) < n and time.time() < end:
            time.sleep(0.2)
        return relay.records

    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")

            def visit(down=False, missed_once=False):
                ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN")
                page = ctx.new_page()
                errors: list[str] = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                if down:
                    page.route("**/v1/health", lambda route: route.abort())
                if missed_once:
                    missed: list[int] = []
                    page.route("**/v1/health", lambda route: (missed.append(1), route.abort()) if not missed else route.continue_())
                page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
                page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
                return ctx, page, errors

            def ask(page, text, answers):
                page.fill("#input", text)
                page.keyboard.press("Enter")
                if page.query_selector("#consent[open]") is None:
                    page.wait_for_function(f"document.querySelectorAll('.msg.assistant .verify-bar').length >= {answers}", timeout=60000)

            # a first visit, nothing set: the default service; asked once; agreed → the turn is recorded
            ctx, page, errors = visit()
            page.wait_for_function("document.querySelector('.hero .keyhint')?.textContent.includes('默认服务')", timeout=10000)
            assert "道乃久默认服务" in page.get_attribute("#model-chip", "title")
            # a relay that takes no sponsorships: no way to 赞助 anywhere; one model only: no picker in the chat
            assert page.query_selector(".sponsor-entry-card") is None and not page.is_visible("#new-sponsor")
            assert not page.is_visible("#model-pick") and page.inner_text("#model-chip .nm") == "Tao-R1"
            page.fill("#input", "桂枝汤主治什么？请给出原文。")
            page.keyboard.press("Enter")
            page.wait_for_selector("#consent[open]", timeout=10000)
            notice = page.inner_text("#consent")
            assert "研究院（IMPF-AI）的服务器" in notice and "不记录 API Key" in notice and "GitHub" not in notice
            page.click("#consent .btn:not(.secondary)")
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=60000)
            rec = records(1)[0]
            assert rec["v"] == 1 and rec["question"] == "桂枝汤主治什么？请给出原文。" and rec["turn"] == 1
            assert "桂枝汤" in rec["answer"] and rec["status"] == "done" and rec["provider"] == "impf" and rec["model"] == "Tao-R1"
            # the answer as the visitor read it, and how many inside names it was spared (redact.js)
            assert "以上经古籍检索检得，可用引文核验复核，出处附段落编号。" in rec["answer"] and rec["redacted"] == 3
            assert rec["tools"] and rec["tools"][0]["name"].startswith("classics") and rec["tools"][0]["ok"]
            # the answer that stands (the self-check had the one citing a passage the corpus has not answered again), and
            # every round the turn took
            assert rec["citations"]["total"] == 3 and rec["citations"]["bad"] == 0 and rec["citations"]["pending"] == 0
            assert rec["usage"] == {"input": 2400, "output": 360} and rec["rounds"] == 4 and len(rec["tools"]) == 2
            # where its time went, in milliseconds from the turn's start: each model request — its times in order, how it
            # finished, its tokens —, each call — its round, how it ended, how long it waited and ran —, the self-check's
            # note between the answer and its rewrite, and the rewrite's search, the first's again, answered from it
            asks = rec["requests"]
            assert [(q["round"], q["attempt"], q["finish"]) for q in asks] == [(1, 1, "tool_calls"), (2, 1, "stop"), (3, 1, "tool_calls"),
                                                                              (4, 1, "stop")]
            assert all(q["sent"] <= q["open"] <= q["first"] <= q["last"] <= q["end"] <= rec["ms"] for q in asks)
            assert "text" not in asks[0] and asks[1]["first"] <= asks[1]["text"] <= asks[1]["end"]
            assert "input" not in asks[0] and (asks[1]["input"], asks[1]["output"]) == (1200, 180)
            call = rec["tools"][0]
            assert (call["round"], call["status"], call["id"]) == (1, "ok", "call_1") and call["wait"] >= 0
            assert asks[0]["end"] <= call["at"] and call["at"] + call["ms"] <= asks[1]["sent"]
            assert [(t["round"], t["status"]) for t in rec["tools"]] == [(1, "ok"), (3, "ok")]
            assert [e["what"] for e in rec["events"]] == ["review", "reused"] and asks[1]["end"] <= rec["events"][0]["at"] <= asks[2]["sent"]
            assert asks[2]["end"] <= rec["events"][1]["at"] <= asks[3]["sent"]
            assert rec["hidden"] == 0 and rec["asleep"] == 0 and "was" not in rec
            assert not {"apiKey", "keys", "settings"} & set(rec) and MockRelay.SECRET not in json.dumps(rec)
            assert relay.chat and all("authorization" not in {k.lower() for k in c["headers"]} for c in relay.chat)  # no key from the page
            assert all(r["headers"].get("Authorization") == f"Bearer {MockRelay.SECRET}" for r in mock.requests)
            assert relay.chat[0]["body"]["model"] == "Tao-R1"
            assert relay.chat[0]["body"]["max_completion_tokens"] == 32768  # the relay's ceiling (no number set): forwarded unchanged
            assert relay.record_types[0].startswith("text/plain")  # a simple request: no preflight
            # the choice is kept: a follow-up asks nothing and is recorded as the conversation's second turn
            ask(page, "它的剂量出自哪里？", 2)
            assert page.query_selector("#consent[open]") is None
            second = records(2)[1]
            assert second["turn"] == 2 and second["conversation"] == rec["conversation"]
            # 设置 → 数据: the switch shows the choice and changes it at once
            page.click("#settings-btn")
            page.click("nav.settings-nav button:has-text('数据')")
            box = page.locator(".settings-pane input[type=checkbox]").first
            assert box.is_checked()
            box.uncheck()
            page.keyboard.press("Escape")
            ask(page, "再问一次。", 3)
            time.sleep(2)
            assert len(relay.records) == 2
            assert not errors, errors
            ctx.close()

            # another visitor says no: answered, never recorded
            ctx, page, errors = visit()
            page.fill("#input", "消渴是什么？")
            page.keyboard.press("Enter")
            page.wait_for_selector("#consent[open]", timeout=10000)
            page.click("#consent .btn.secondary")
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=60000)
            time.sleep(2)
            assert len(relay.records) == 2
            assert not errors, errors
            ctx.close()

            # a relay slow to answer (the page loading its runtime shares the link), or missed once: still found
            relay.health_delay = 6.0
            ctx, page, errors = visit()
            page.wait_for_function("document.querySelector('.hero .keyhint')?.textContent.includes('默认服务')", timeout=20000)
            relay.health_delay = 0.0
            ctx.close()
            ctx, page, errors = visit(missed_once=True)
            page.wait_for_function("document.querySelector('.hero .keyhint')?.textContent.includes('默认服务')", timeout=20000)
            assert not errors, errors
            ctx.close()

            # the relay down: the page asks for a key, as it did before there was one
            ctx, page, errors = visit(down=True)
            page.wait_for_function("document.querySelector('.hero .keyhint')?.textContent.includes('配置底层模型')", timeout=15000)
            assert "未配置" in page.inner_text("#model-chip")
            assert not errors, errors
            ctx.close()
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
        relay.shutdown()
        mock.shutdown()


def test_the_page_counts_its_questions_for_the_sites_ledger_and_the_visitor_can_switch_it_off(tmp_path):
    """A site with the activity ledger (web/js/telemetry.js; security/ledger.js): once the page has loaded it asks its own
    host, once, who this browser is; every call the relay makes for a turn — its tool rounds and the self-check's rewrite
    — carries the turn's name and the visitor's pass; a visitor who declines the records is still counted, the turn's end
    told to the relay in counts and short words and never a word of the question.  设置 → 数据 → 访问统计 shows the id
    and switches the count off: then the turns are still named (a question is one), with no pass and no end told, and a
    page opened again asks nothing.  关于 says what is counted."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from urllib.parse import urlparse

    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url, activity=True).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    visitor = "v_0123456789abcdef01234567"
    pass_ = f"{visitor}.abc.PASSPASSPASSPASSPASSPA"
    site: list[tuple[str, dict | None]] = []  # what the page asked of its own host's ledger
    off = {"now": False}

    def ledger(route) -> None:
        """The site's ledger endpoints (cloud/site/src/site.js): the server runtime has none, so they are answered here."""
        path = urlparse(route.request.url).path
        body = json.loads(route.request.post_data) if route.request.post_data else None
        site.append((path, body))
        if path.endswith("/choice"):
            off["now"] = body.get("ids") == "off"
        if path.endswith("/forget"):
            off["now"] = True
        on = not off["now"]
        told = {"v": 1, "ledger": True, "ids": "notice", "state": "valid" if on else "off", "visitor": visitor if on else None,
                "pass": pass_ if on else None, "expires": int(time.time() * 1000) + 86400000 if on else None}
        route.fulfill(status=200, content_type="application/json", body=json.dumps(told))

    def until(check, wait=20.0) -> None:
        end = time.time() + wait
        while not check() and time.time() < end:
            time.sleep(0.2)

    def named(c: dict) -> dict:
        return {k.lower(): v for k, v in c["headers"].items() if k.lower().startswith("x-tao-")}

    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            page = browser.new_context(viewport={"width": 1280, "height": 900}, locale="zh-CN").new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.route("**/api/activity/**", ledger)
            page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=60000)
            page.wait_for_function("document.querySelector('.hero .keyhint')?.textContent.includes('默认服务')", timeout=20000)
            until(lambda: site)
            time.sleep(0.5)
            assert site == [("/api/activity/hello", {"v": 1, "lang": "zh"})]

            # a question, the records declined: counted all the same, in counts
            page.fill("#input", "桂枝汤主治什么？请给出原文。")
            page.keyboard.press("Enter")
            page.wait_for_selector("#consent[open]", timeout=15000)
            page.click("#consent .btn.secondary")  # 不记录
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=60000)
            until(lambda: relay.beacons)
            calls = [named(c) for c in relay.chat]
            turn = calls[0]["x-tao-turn"]
            assert turn.startswith("m_") and len(calls) >= 2  # its tool rounds and the self-check's rewrite
            assert all(c == {"x-tao-turn": turn, "x-tao-visitor": pass_} for c in calls)
            assert relay.records == []
            [told] = relay.beacons
            assert told["type"].startswith("text/plain")  # a simple request: no preflight
            end = told["body"]
            assert {k: end[k] for k in ("kind", "turn", "pass", "provider", "model", "status", "module", "consent", "turn_index", "lang")} == {
                "kind": "turn", "turn": turn, "pass": pass_, "provider": "impf", "model": "Tao-R1", "status": "done", "module": "chat", "consent": False,
                "turn_index": 1, "lang": "zh"}
            assert end["rounds"] >= 2 and end["tool_count"] >= 1 and all(re.fullmatch(r"[a-z][a-z0-9_.]+", t) for t in end["tools"])
            assert set(end) <= {"v", "kind", "turn", "pass", "provider", "model", "status", "rounds", "tool_count", "tools", "retries", "input", "output", "ms",
                                "runtime", "corpus", "module", "turn_index", "consent", "lang"}
            assert "桂枝" not in json.dumps(end, ensure_ascii=False)

            # 设置 → 数据 → 访问统计: the visitor's id, and the switch
            page.click("#settings-btn")
            page.click("nav.settings-nav button:has-text('数据')")
            field = page.locator(".settings-pane .field", has_text="访问统计")
            assert visitor in field.inner_text()
            box = field.locator("input[type=checkbox]")
            assert box.is_checked()
            box.uncheck()
            until(lambda: site[-1][0] == "/api/activity/choice")
            assert site[-1] == ("/api/activity/choice", {"ids": "off"})
            until(lambda: visitor not in field.inner_text(), 5)
            assert not box.is_checked() and visitor not in field.inner_text()
            page.keyboard.press("Escape")

            # switched off: the next turn is named, with no pass, and its end is not told
            before = len(relay.chat)
            page.fill("#input", "它的剂量出自哪里？")
            page.keyboard.press("Enter")
            page.wait_for_function("document.querySelectorAll('.msg.assistant .verify-bar').length >= 2", timeout=60000)
            time.sleep(1.0)
            later = [named(c) for c in relay.chat[before:]]
            assert later and all(set(c) == {"x-tao-turn"} and c["x-tao-turn"] != turn for c in later)
            assert len(relay.beacons) == 1
            # opened again: nothing is asked of the site
            asked = len(site)
            page.reload()
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=60000)
            time.sleep(1.5)
            assert len(site) == asked
            page.click("#settings-btn")
            page.click("nav.settings-nav button:has-text('关于')")
            assert "本站另以匿名编号统计访问与提问的次数" in page.inner_text(".settings-pane")
            assert errors == []
            browser.close()
    finally:
        srv.shutdown()
        relay.shutdown()
        mock.shutdown()


def test_the_default_service_offers_a_second_model_and_takes_sponsorships(tmp_path):
    """道乃久默认服务 with a second model (GPT-6 Luna, counted in questions): offered beside Tao-R1 when the relay's health
    names it — and asked by a visitor who has chosen none while the health names it the default — each call of its turn
    naming the turn (X-Tao-Turn) so the turn counts as one question; Tao-R1's calls name none (a relay that does not say it
    counts every model's turns: one without the activity ledger, or older).  Switched in the chat's own
    picker or the settings, used at once.  And 赞助: a visitor's own key and model, sent once to the relay after they
    agree, kept nowhere on the page."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url, logs=False, second="GPT-6 Luna", sponsor=True, default="GPT-6 Luna").start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            page = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN").new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            page.wait_for_function("document.querySelector('.hero .keyhint')?.textContent.includes('默认服务')", timeout=10000)

            # 赞助 in plain sight: a card on the opening screen and a button in the sidebar, each to the settings' pane
            page.wait_for_selector(".hero .sponsor-entry-card", timeout=10000)
            assert page.is_visible("#new-sponsor")
            for way in (".hero .sponsor-entry-card", "#new-sponsor"):
                page.click(way)
                page.wait_for_selector("#settings[open] .settings-nav button.on:has-text('赞助')", timeout=5000)
                assert page.inner_text(".settings-pane h3") == "赞助默认服务"
                page.keyboard.press("Escape")
                page.wait_for_selector("#settings[open]", state="detached", timeout=5000)

            # chosen nothing: the model the relay names the default for now, shown as such, in the chat's own picker too
            page.wait_for_selector("#model-pick:not([hidden])", timeout=10000)
            assert page.input_value("#model-pick") == "GPT-6 Luna"
            assert page.eval_on_selector_all("#model-pick option", "os => os.map((o) => o.textContent)") == ["Tao-R1", "GPT-6 Luna（每天 3 问）"]
            assert page.inner_text("#model-chip .nm") == "GPT-6 Luna"

            # the settings say so; the connection test there spends none of the visitor's questions
            page.click("#settings-btn")
            assert "GPT-6 Luna 每人每天可问 3 个问题" in page.inner_text(".settings-pane")
            page.click(".settings-pane .btn:has-text('测试连接')")
            page.wait_for_selector(".settings-pane .test-result.ok", timeout=15000)
            assert "未提问" in page.inner_text(".settings-pane .test-result") and relay.chat == []
            page.keyboard.press("Escape")

            page.fill("#input", "桂枝汤主治什么？请给出原文。")
            page.keyboard.press("Enter")
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=60000)
            luna = [c for c in relay.chat if c["body"].get("model") == "GPT-6 Luna"]
            assert len(luna) >= 2 and len(luna) == len(relay.chat)  # its tool round and its answer, all to GPT-6 Luna
            turns = {c["headers"].get("X-Tao-Turn") for c in luna}
            assert len(turns) == 1 and next(iter(turns)).startswith("m_")  # one turn, one question
            assert not any("Authorization" in c["headers"] for c in luna)  # no key: the relay holds it
            assert page.inner_text(".msg.assistant .meta").startswith("GPT-6 Luna")  # the answer names who answered

            # switched in the chat: at once, kept; Tao-R1's calls name no turn (an older relay would refuse the header)
            page.select_option("#model-pick", "Tao-R1")
            page.wait_for_function("document.querySelector('#model-chip .nm')?.textContent === 'Tao-R1'", timeout=5000)
            page.wait_for_function("document.querySelector('.toasts')?.textContent.includes('已切换到 Tao-R1')", timeout=5000)
            assert '"impf":"Tao-R1"' in page.evaluate("localStorage.getItem('tc.settings')")
            before = len(relay.chat)
            page.fill("#input", "麻黄汤呢？")
            page.keyboard.press("Enter")
            page.wait_for_function("document.querySelectorAll('.msg.assistant .verify-bar').length >= 2", timeout=60000)
            tao = relay.chat[before:]
            assert tao and all(c["body"].get("model") == "Tao-R1" and "X-Tao-Turn" not in c["headers"] for c in tao)

            # switched in the settings: at once too, without 保存 — the dialog closed as it is
            page.click("#settings-btn")
            page.click(".settings-pane .seg button:has-text('GPT-6 Luna（每天 3 问）')")
            page.click("#settings .modal-head .icon-btn")
            assert page.inner_text("#model-chip .nm") == "GPT-6 Luna" and page.input_value("#model-pick") == "GPT-6 Luna"

            # 赞助: from the default service's box, or the settings' own pane
            page.click("#settings-btn")
            page.click(".settings-pane button.linkish:has-text('赞助默认服务')")
            pane = page.inner_text(".settings-pane")
            assert "加密传输和保存" in pane and "费用由你的账户承担" in pane and "在服务商处删除它" in pane
            told = page.inner_text(".settings-pane .notice.warn") + page.inner_text("#settings .modal-foot")
            assert not any(w in told for w in ("研究院", "中转", "代码仓库", "对话记录", "发布方", "HTTPS"))  # nothing of how the site works
            fields = page.query_selector_all(".settings-pane .form-grid input[type=text], .settings-pane .form-grid input[type=url], .settings-pane .form-grid input[type=password]")
            provider, base, model, key, contact = fields
            provider.fill("OpenAI")
            model.fill("gpt-6-luna")
            key.fill("sk-proj-given-by-a-visitor-0123456789")
            page.click(".settings-pane .btn:has-text('提交赞助')")
            assert "请先勾选同意说明" in page.inner_text(".settings-pane [role=status]")
            assert relay.sponsorships == []  # nothing sent before the visitor agrees
            page.check(".settings-pane label.check input")
            page.click(".settings-pane .btn:has-text('提交赞助')")
            page.wait_for_function("document.querySelector('.settings-pane [role=status]')?.textContent.includes('感谢你的赞助')", timeout=10000)
            [gift] = relay.sponsorships
            assert gift["type"].startswith("text/plain")  # a simple request, as the records
            assert {k: gift[k] for k in ("v", "agree", "provider", "model", "key")} == {
                "v": 1, "agree": True, "provider": "OpenAI", "model": "gpt-6-luna", "key": "sk-proj-given-by-a-visitor-0123456789"}
            assert key.input_value() == ""  # given: not kept on the page
            page.click("#settings .modal-foot .btn:not(.secondary)")  # the settings saved: the key is in none of them
            stored = page.evaluate("JSON.stringify(Object.fromEntries(Object.entries(localStorage)))")
            assert "given-by-a-visitor" not in stored
            assert not errors, errors
            browser.close()
    finally:
        srv.shutdown()
        relay.shutdown()
        mock.shutdown()


def test_a_conversation_is_kept_when_the_browser_closes_its_database(tmp_path):
    """The browser may close the page's IndexedDB connection under it — a tab it reclaims in the background, its storage
    cleared or failing.  The page opens a new one and saves: no "保存失败 … The database connection is closing", and the
    conversation is there after a reload (store.js)."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url, logs=False).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}"
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            page = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN").new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(url + "/")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            page.fill("#input", "桂枝汤主治什么？")
            page.keyboard.press("Enter")
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=60000)
            # the browser closes the connection (Chromium does so when the origin's IndexedDB is cleared)
            page.context.new_cdp_session(page).send("Storage.clearDataForOrigin", {"origin": url, "storageTypes": "indexeddb"})
            page.fill("#input", "麻黄汤呢？")
            page.keyboard.press("Enter")
            page.wait_for_function("document.querySelectorAll('.msg.assistant .verify-bar').length >= 2", timeout=60000)
            page.wait_for_timeout(1500)  # the debounced save
            toasts = page.eval_on_selector_all(".toasts > *", "els => els.map((e) => e.textContent)")
            assert not [t for t in toasts if "保存失败" in t], toasts
            page.reload()
            page.wait_for_selector("#convs .conv", timeout=30000)
            page.click("#convs .conv")
            page.wait_for_function("document.querySelectorAll('.msg.user').length >= 2", timeout=10000)
            assert "麻黄汤呢？" in page.inner_text("#thread")
            assert not errors, errors
            browser.close()
    finally:
        srv.shutdown()
        relay.shutdown()
        mock.shutdown()


def test_an_answer_is_exported_as_a_word_document_with_its_figures_and_tables(tmp_path):
    """⤓ beside 👍 👎 under an answer: one click, a .zip made in the browser (nothing is sent) of a Word document — the
    question, the answer as the page shows it (headings, lists, 「」 quotations, citations), its tables as Word tables and
    its charts as figures, the figures and tables its tools made, the passages cited with how each quotation checked —
    and beside it the figures as PNG and SVG, the tables as CSV, the answer as Markdown (web/js/export.js)."""
    import io
    import xml.etree.ElementTree as ET
    import zipfile

    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url, logs=False).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

    def opened(path):
        z = zipfile.ZipFile(path)
        names = z.namelist()
        [docx_name] = [n for n in names if n.endswith(".docx")]
        docx = zipfile.ZipFile(io.BytesIO(z.read(docx_name)))
        for part in docx.namelist():  # every part well-formed
            if part.endswith((".xml", ".rels")):
                ET.fromstring(docx.read(part))
        doc = ET.fromstring(docx.read("word/document.xml"))
        paras = [("".join(t.text or "" for t in p.iter(f"{W}t")), (p.find(f"{W}pPr/{W}pStyle") is not None and p.find(f"{W}pPr/{W}pStyle").get(f"{W}val")) or "")
                 for p in doc.iter(f"{W}p")]
        return z, names, docx, doc, paras

    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            page = browser.new_context(viewport={"width": 1280, "height": 900}, locale="zh-CN", accept_downloads=True).new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)

            def export(question, n):
                page.fill("#input", question)
                page.keyboard.press("Enter")
                page.wait_for_function(f"document.querySelectorAll('.msg.assistant .actions .export').length >= {n}", timeout=60000)
                page.wait_for_timeout(1500)  # the quotations' checks
                asked = len(relay.chat)
                with page.expect_download(timeout=30000) as got:
                    page.locator(".msg.assistant .actions .export").nth(n - 1).click()
                path = tmp_path / f"export-{n}.zip"
                got.value.save_as(path)
                assert len(relay.chat) == asked  # made in the browser: nothing sent
                return got.value.suggested_filename, path

            # an answer with its quotations and a table
            name, path = export("桂枝汤主治什么？请给出原文。", 1)
            assert name.startswith("TaoChronos-桂枝汤主治什么") and name.endswith(".zip")
            # beside 👎 (有问题), as asked
            assert page.evaluate("document.querySelector('.msg.assistant .actions .rate[data-rate=down]').nextElementSibling.classList.contains('export')")
            z, names, docx, doc, paras = opened(path)
            assert sorted(n.rsplit(".", 1)[-1] for n in names if "/" not in n) == ["docx", "md"] and "tables/表1.csv" in names
            texts = [t for t, _ in paras]
            styles = dict(paras)
            assert paras[0] == ("桂枝汤主治什么？请给出原文。", "Title")  # the question as the title, and again under 问题
            assert styles["问题"] == styles["回答"] == styles["引文与核对"] == "Heading1" and styles["结论"] == "Heading3"
            assert "• 原文：「太阳病，头痛，发热，汗出，恶风，桂枝汤主之」〔伤寒论·第13条〕" in texts  # the list, the quotation, its citation
            checked = [t for t in texts if "shanghanlun.c013" in t]
            assert checked and "✓" in checked[0]  # the quotation's check, said once
            assert any("shanghanlun.c012" in t and "≠" in t for t in texts)
            assert len(list(doc.iter(f"{W}tbl"))) == 1 and texts[-1].startswith("回答以工具返回的古籍原文为据")  # the table; the disclaimer last
            assert "Consolas" in docx.read("word/styles.xml").decode()

            # an answer with a chart and a table of its own, after tools that made figures and tables
            name, path = export("比较桂枝汤与麻黄汤，并作图表。", 2)
            z, names, docx, doc, paras = opened(path)
            figures = sorted(n for n in names if n.startswith("figures/"))
            assert [n.rsplit(".", 1)[-1] for n in figures].count("png") == 3 and [n.rsplit(".", 1)[-1] for n in figures].count("svg") == 3
            assert "figures/图1-桂枝汤与麻黄汤共有之药.png" in names and "tables/表1-两方共有之药的剂量.csv" in names
            assert len([n for n in names if n.startswith("tables/")]) == 3
            texts = [t for t, _ in paras]
            assert "图1　桂枝汤与麻黄汤共有之药" in texts and "表1　两方共有之药的剂量" in texts and "工具生成的图表" in texts
            assert texts.index("图1　桂枝汤与麻黄汤共有之药") < texts.index("工具生成的图表") < texts.index("图2　配伍比例对照")
            assert len(list(doc.iter(f"{W}tbl"))) == 3
            # each image in the document is a PNG the package holds, by its relationship
            rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(docx.read("word/_rels/document.xml.rels"))}
            blips = [b.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed")
                     for b in doc.iter("{http://schemas.openxmlformats.org/drawingml/2006/main}blip")]
            assert len(blips) == 3
            for rid in blips:
                assert docx.read(f"word/{rels[rid]}")[:8] == b"\x89PNG\r\n\x1a\n"
            assert "image/png" in docx.read("[Content_Types].xml").decode()
            assert all(z.read(n)[:8] == b"\x89PNG\r\n\x1a\n" for n in figures if n.endswith(".png"))
            assert all(z.read(n).startswith(b"<svg") for n in figures if n.endswith(".svg"))
            assert not errors, errors
            browser.close()
    finally:
        srv.shutdown()
        relay.shutdown()
        mock.shutdown()


def test_an_answer_is_rated_and_told_about_in_a_few_words(tmp_path):
    """Under each answer, 👍 and 👎 (when the site's relay takes feedback): either opens a dialog — what was good or wrong
    (several may be ticked), a few words — and nothing is sent before the visitor submits.  The feedback names the turn
    as its record does; the question and answer go with it only when the visitor ticks the box, and never when the turn
    was recorded already (its record has them).  The rating stays on the answer after a reload; pressed again, it is
    taken back.  A refusal is said in the dialog, which stays open to try again."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    def arrived(items, n, wait=15.0):
        end = time.time() + wait
        while len(items) < n and time.time() < end:
            time.sleep(0.1)
        return items

    down = ".msg.assistant.last button.rate[data-rate=down]"
    up = ".msg.assistant.last button.rate[data-rate=up]"
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")

            def asked(question, agree):
                ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN")
                page = ctx.new_page()
                errors: list[str] = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
                page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
                page.wait_for_function("document.querySelector('.hero .keyhint')?.textContent.includes('默认服务')", timeout=10000)
                page.fill("#input", question)
                page.keyboard.press("Enter")
                page.wait_for_selector("#consent[open]", timeout=10000)
                page.click("#consent .btn:not(.secondary)" if agree else "#consent .btn.secondary")
                page.wait_for_selector(".msg.assistant .verify-bar", timeout=60000)
                return ctx, page, errors

            # a visitor who declined the records: 👍 and 👎 under the answer, neither pressed
            ctx, page, errors = asked("桂枝汤主治什么？请给出原文。", agree=False)
            assert page.get_attribute(down, "aria-pressed") == "false" and page.get_attribute(up, "aria-pressed") == "false"
            assert page.get_attribute(down, "title") == "有问题" and page.get_attribute(up, "title") == "有帮助"
            # 👎: the dialog; dismissed, nothing is sent and nothing is pressed
            page.click(down)
            page.wait_for_selector("#feedback[open]")
            assert "这个回答有问题" in page.inner_text("#feedback")
            page.click("#feedback .modal-foot .btn.secondary")
            assert page.query_selector("#feedback[open]") is None
            time.sleep(0.5)
            assert relay.feedback == [] and page.get_attribute(down, "aria-pressed") == "false"
            # again: two reasons, a few words, the turn attached
            page.click(down)
            page.wait_for_selector("#feedback[open]")
            text = page.inner_text("#feedback")
            assert "附上这一轮的问题和回答" in text and "请不要写入姓名" in text and "研究院" in text
            assert page.eval_on_selector_all("#feedback .chip", "cs => cs.map((c) => c.dataset.reason)") == [
                "citation", "inaccurate", "incomplete", "off_topic", "slow", "other"]
            page.click("#feedback .chip[data-reason=citation]")
            page.click("#feedback .chip[data-reason=incomplete]")
            page.click("#feedback .chip[data-reason=slow]")
            page.click("#feedback .chip[data-reason=slow]")  # ticked and unticked
            assert page.get_attribute("#feedback .chip[data-reason=citation]", "aria-pressed") == "true"
            page.fill("#feedback textarea", "  第二条引文与原文不合。  ")
            page.check("#feedback input[type=checkbox]")
            page.click("#feedback .modal-foot .btn:not(.secondary)")
            page.wait_for_function("!document.querySelector('#feedback[open]')", timeout=10000)
            fb = arrived(relay.feedback, 1)[0]
            msg_id = page.get_attribute(".msg.assistant.last", "data-id")
            conv_id = page.evaluate("location.hash.split('/').pop()")
            assert fb["type"].startswith("text/plain")  # a simple request: no preflight
            assert (fb["v"], fb["kind"], fb["id"], fb["conversation"], fb["turn"]) == (1, "feedback", msg_id, conv_id, 1)
            assert (fb["rating"], fb["reasons"], fb["comment"]) == ("down", ["citation", "incomplete"], "第二条引文与原文不合。")
            assert (fb["provider"], fb["model"]) == ("impf", "Tao-R1") and "recorded" not in fb
            assert fb["question"] == "桂枝汤主治什么？请给出原文。" and "桂枝汤" in fb["answer"]
            assert not {"apiKey", "keys", "settings"} & set(fb) and MockRelay.SECRET not in json.dumps(fb, ensure_ascii=False)
            assert relay.records == []  # the turn itself was not recorded: the visitor declined
            # pressed now — and still, after a reload
            page.wait_for_selector(f"{down}[aria-pressed=true]", timeout=5000)
            assert page.get_attribute(down, "title") == "撤回评价" and page.get_attribute(down, "aria-label") == "有问题"
            page.reload()
            page.wait_for_selector(".conv.active", timeout=15000)
            page.wait_for_selector(f"{down}[aria-pressed=true]", timeout=15000)
            # pressed again: taken back, said to the relay with nothing else
            page.click(down)
            page.wait_for_selector(f"{down}[aria-pressed=false]", timeout=10000)
            back = arrived(relay.feedback, 2)[1]
            assert (back["id"], back["rating"]) == (msg_id, None) and not {"reasons", "comment", "question", "answer"} & set(back)
            # 👍, refused once (too often): said in the dialog, which stays open; submitted again, it goes — without the turn
            relay.refuse_feedback = 429
            page.click(up)
            page.wait_for_selector("#feedback[open]")
            assert "这个回答有帮助" in page.inner_text("#feedback")
            page.click("#feedback .chip[data-reason=sourced]")
            page.click("#feedback .modal-foot .btn:not(.secondary)")
            page.wait_for_selector("#feedback .notice.err", timeout=10000)
            assert "提交太频繁" in page.inner_text("#feedback .notice.err") and page.query_selector("#feedback[open]")
            page.click("#feedback .modal-foot .btn:not(.secondary)")
            page.wait_for_function("!document.querySelector('#feedback[open]')", timeout=10000)
            third = arrived(relay.feedback, 3)[2]
            assert (third["rating"], third["reasons"]) == ("up", ["sourced"]) and not {"comment", "question", "answer"} & set(third)
            page.wait_for_selector(f"{up}[aria-pressed=true]", timeout=5000)
            assert page.get_attribute(down, "aria-pressed") == "false"
            assert not errors, errors
            ctx.close()

            # a visitor whose turns are recorded: the feedback refers to the record, and carries none of the turn
            ctx, page, errors = asked("消渴是什么？", agree=True)
            assert arrived(relay.records, 1) and relay.records[0]["question"] == "消渴是什么？"
            time.sleep(1)  # the record's answer: the turn is marked recorded
            page.click(down)
            page.wait_for_selector("#feedback[open]")
            assert "已按你的同意记录" in page.inner_text("#feedback") and page.query_selector("#feedback input[type=checkbox]") is None
            page.click("#feedback .modal-foot .btn:not(.secondary)")
            page.wait_for_function("!document.querySelector('#feedback[open]')", timeout=10000)
            fourth = arrived(relay.feedback, 4)[3]
            assert (fourth["id"], fourth["recorded"], fourth["reasons"]) == (relay.records[0]["id"], True, [])
            assert not {"question", "answer", "comment"} & set(fourth)
            assert not errors, errors
            ctx.close()

            # a relay that takes no feedback: no thumbs
            relay.takes_feedback = False
            ctx, page, errors = asked("太阳病是什么？", agree=False)
            assert page.query_selector(".msg.assistant button.rate") is None
            assert not errors, errors
            ctx.close()
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
        relay.shutdown()
        mock.shutdown()


def test_a_question_about_the_assistant_gets_the_fixed_reply(tmp_path):
    """Asked who it is, who made it or what model it runs on, the page answers itself (web/js/fixed.js): the same words
    every time, no model called and no key needed; with consent the turn is recorded as the page's.  The next question
    goes to the model with that reply in its history, and so does one that asks more than who answers."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    consent = {"v": 1, "logs": True, "at": "2026-09-29T00:00:00Z"}
    welcome = "欢迎您使用道乃久（TaoChronos）中医古籍科学知识发现智能体平台，本平台由医哲未来人工智能研究院（IMPF-AI）研发。"
    question = "你是谁，谁发布的，你真实模型是什么"

    def records(n, wait=25.0):
        end = time.time() + wait
        while len(relay.records) < n and time.time() < end:
            time.sleep(0.2)
        return relay.records

    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")

            def visit(down=False):
                ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN")
                ctx.add_init_script(f"localStorage.setItem('tc.consent', {json.dumps(json.dumps(consent))});")
                page = ctx.new_page()
                errors: list[str] = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                if down:
                    page.route("**/v1/health", lambda route: route.abort())
                page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
                page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
                return ctx, page, errors

            def answers(page, n):
                page.wait_for_function(f"document.querySelectorAll('.msg.assistant .actions').length >= {n}", timeout=60000)
                return page.eval_on_selector_all(".msg.assistant .md", "els => els.map(e => e.innerText)")

            # on the default service: the page's own words, no model asked, recorded as the page's
            ctx, page, errors = visit()
            page.wait_for_function("document.querySelector('.hero .keyhint')?.textContent.includes('默认服务')", timeout=10000)
            page.fill("#input", question)
            page.keyboard.press("Enter")
            reply = answers(page, 1)[0]
            assert reply.startswith(welcome) and "检索与细读原文" in reply and "模型" not in reply
            assert page.inner_text(".msg.assistant .meta") == "Tao-R1" and page.query_selector(".msg.assistant .think") is None
            assert not relay.chat and not mock.requests
            rec = records(1)[0]
            assert rec["question"] == question and rec["answer"].startswith(welcome) and rec["status"] == "done"
            assert rec["provider"] == "fixed" and "model" not in rec and rec["rounds"] == 0 and rec["tools"] == []
            # the next question goes to the model, the reply in its history as the assistant's own; the instructions name no model
            page.fill("#input", "桂枝汤主治什么？")
            page.keyboard.press("Enter")
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=60000)
            sent = relay.chat[0]["body"]["messages"]
            assert [m["role"] for m in sent] == ["system", "user", "assistant", "user"]
            assert sent[1]["content"] == question and sent[2]["content"].startswith(welcome)
            assert "MiniMax" not in sent[0]["content"] and "底层语言模型：" not in sent[0]["content"]
            # a question that asks more than who answers is the model's
            asked = len(relay.chat)
            page.fill("#input", "你是谁？张仲景是谁？")
            page.keyboard.press("Enter")
            page.wait_for_function("document.querySelectorAll('.msg.assistant .verify-bar').length >= 2", timeout=60000)
            assert len(relay.chat) > asked and records(3)[2]["provider"] == "impf"
            # and, touching who answers, it is asked without thinking; what thinking comes is neither shown nor kept
            assert all(c["body"]["thinking"] == {"type": "disabled"} for c in relay.chat[asked:])
            assert "thinking" not in relay.chat[0]["body"]
            assert page.locator(".msg.assistant").nth(2).locator(".think").count() == 0
            assert page.locator(".msg.assistant").nth(1).locator(".think").count() >= 1  # a research question keeps its thinking
            stored = page.evaluate("import('./js/store.js').then((s) => s.listConversations()).then((l) => JSON.stringify(l[0].messages.at(-1)))")
            assert "reasoning" not in stored and "用户问桂枝汤" not in stored and "桂枝汤" in stored, stored[:500]
            assert not errors, errors
            ctx.close()

            # no service and no key of the visitor's: still answered, and again the same when asked to answer again
            ctx, page, errors = visit(down=True)
            page.wait_for_function("document.querySelector('.hero .keyhint')?.textContent.includes('配置底层模型')", timeout=15000)
            asked, recorded = len(relay.chat), len(relay.records)
            page.fill("#input", "请介绍一下你自己")
            page.keyboard.press("Enter")
            assert answers(page, 1)[0].startswith(welcome)
            assert page.query_selector("#settings[open]") is None  # no key asked for
            before = page.get_attribute(".msg.assistant", "data-id")
            page.click(".msg.assistant [aria-label='重新生成']")
            page.wait_for_function(f"document.querySelector('.msg.assistant .actions')?.closest('.msg').dataset.id !== {json.dumps(before)}",
                                   timeout=10000)
            assert answers(page, 1) == [page.inner_text(".msg.assistant .md")] and answers(page, 1)[0].startswith(welcome)
            assert len(relay.chat) == asked and len(relay.records) == recorded  # no model; nothing recorded without the service
            assert not errors, errors
            ctx.close()
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
        relay.shutdown()
        mock.shutdown()


@pytest.mark.skipif(not os.environ.get("TAOCHRONOS_PYODIDE_E2E"), reason="set TAOCHRONOS_PYODIDE_E2E=1: builds the site with Pyodide")
def test_the_published_site_runs_on_the_canon_corpus_in_the_browser(tmp_path):
    """The built site in Chromium, on an http:// origin of another machine (not a secure context: no Cache API, no
    crypto.subtle, no locks — the hardest case; the published site is https): Pyodide starts, the 要籍语料 is downloaded
    and indexed — the first-ranked works before the runtime answers, the rest in the background — and kept in
    IndexedDB, so that a reload has nothing to download or index; a turn cites it.  The archives, which cannot be
    checked here, are not kept, and TaoCore's module is not used: the searches run in Python."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    import functools
    import time
    from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

    from playwright.sync_api import sync_playwright

    from taochronos.chat.build import build_site
    from web_mock import MockProvider

    build_site(tmp_path / "site", home=ROOT)

    class Static(SimpleHTTPRequestHandler):
        extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript", ".js": "text/javascript",
                          ".wasm": "application/wasm"}

        def log_message(self, *args) -> None:
            pass

    site = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Static, directory=str(tmp_path / "site")))
    threading.Thread(target=site.serve_forever, daemon=True).start()
    mock = MockProvider().start()
    settings = {"provider": "custom-e2e", "customProviders": [{"id": "custom-e2e", "label": "测试网关", "format": "openai",
                "base_url": mock.base_url, "model": "test-model"}], "keys": {"custom-e2e": "k"}, "route": "direct", "runtime": "browser"}
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(**({"executable_path": exe} if exe else {}),
                                        args=["--host-resolver-rules=MAP taochronos.test 127.0.0.1"])
            ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN")
            ctx.add_init_script(f"localStorage.setItem('tc.settings', {json.dumps(json.dumps(settings))});")
            page = ctx.new_page()
            fetched = []
            page.on("request", lambda r: fetched.append(r.url))
            page.goto(f"http://taochronos.test:{site.server_address[1]}/")
            assert page.evaluate("() => !window.isSecureContext && typeof caches === 'undefined'")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=240000)
            assert page.inner_text(".runtime-pill") == "运行环境\n已就绪" and not page.query_selector(".hero .status")
            # the rest of the 要籍 is indexed in the background: not shown on the page, but the pill carries it for scripts
            page.wait_for_selector(".runtime-pill[data-indexing]", state="attached", timeout=60000)
            page.wait_for_selector(".runtime-pill:not([data-indexing])", state="attached", timeout=240000)
            page.click(".runtime-pill")  # the settings' 运行环境 says nothing of the runtime or its corpus either
            page.wait_for_selector(".settings-pane .connect", timeout=10000)
            assert "当前：" not in page.inner_text(".settings-pane") and not page.query_selector(".settings-pane .notice")
            page.click(".modal-foot .btn.secondary")
            time.sleep(3)  # the indexed store is written to IndexedDB
            fetched.clear()
            t0 = time.time()
            page.reload()  # the indexed store is kept: no download, no indexing
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=120000)
            assert time.time() - t0 < 30
            assert not [u for u in fetched if "corpus.sqlite" in u]
            page.fill("#input", "桂枝汤主治什么？")
            page.keyboard.press("Enter")
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=120000)
            browser.close()
    finally:
        site.shutdown()
        mock.shutdown()


# ------------------------------------------------------------------ 我的资料
def _clinic_csv(path: Path, rows: int = 30) -> Path:
    """A clinic's prescriptions as a Chinese Excel saves them (GB18030): names, telephones and identity card numbers that
    must never leave the machine, a diagnosis to compare and the prescriptions to read."""
    import random

    rng = random.Random(7)
    bases = {"感冒": ["柴胡", "黄芩", "半夏", "党参", "甘草", "生姜", "大枣"], "咳嗽": ["麻黄", "杏仁", "甘草", "石膏"],
             "腹痛": ["白芍", "甘草", "桂枝", "生姜", "大枣"]}
    lines = ["姓名,电话,身份证号,性别,年龄,诊断,处方,疗效"]
    for i in range(rows):
        dx = list(bases)[i % 3]
        drugs = [d for d in bases[dx] if rng.random() > 0.12 or d in bases[dx][:2]]
        rx = "柴胡12g 黄芩9g 半夏9g 党参15g 甘草6g" if i == 0 else " ".join(f"{d}{rng.choice([6, 9, 12])}g" for d in drugs)
        lines.append(f"张{'三四五'[i % 3]}{i},1380013{i:04d},11010519491231{i:03d}X,{'男女'[i % 2]},{20 + i},{dx},{rx},"
                     f"{rng.choice(['有效', '无效'])}")
    path.write_bytes("\n".join(lines).encode("gb18030"))
    return path


def test_my_data_with_a_server_on_this_machine(tmp_path):
    """我的资料 with `taochronos serve` on this machine: the notice before the first upload, a GB18030 CSV read and made
    anonymous by the server, attached to a message, its prescriptions analysed with figures and tables, a row cited and
    checked — and nothing that names a patient sent to the model, no record of the turn sent to the relay."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    csv_file = _clinic_csv(tmp_path / "门诊处方.csv")
    consent = {"v": 1, "logs": True, "at": "2026-10-11T00:00:00Z"}  # the visitor agreed to records: still none of this
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN")
            ctx.add_init_script(f"localStorage.setItem('tc.consent', {json.dumps(json.dumps(consent))});")
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            # the first upload: what happens to the data, before any file is chosen
            page.click("#attach-data")
            page.wait_for_selector("dialog.data-notice[open]", timeout=10000)
            notice = page.inner_text("dialog.data-notice")
            assert "不发送到服务器" in notice and "读取时即脱敏" in notice and "不记录" in notice and "模型读到什么" in notice
            with page.expect_file_chooser() as chooser:
                page.click("dialog.data-notice .btn:not(.secondary)")
            chooser.value.set_files(str(csv_file))
            page.wait_for_selector("#attachments .data-chip:not(.busy)", timeout=30000)
            assert page.inner_text("#attachments .data-chip .nm") == "门诊处方.csv"
            assert "表格 30 行 · 8 列" in page.inner_text("#attachments .data-chip")
            [ds] = rt.data_list()["datasets"]
            assert {c["name"]: c["type"] for c in ds["columns"]}["处方"] == "prescription"
            assert ds["preview"][0]["姓名"] == "P0001" and ds["preview"][0]["电话"] == "" and ds["preview"][0]["身份证号"] == "ID0001"
            # the side panel lists it, with what was taken out
            page.click("#toggle-drawer")
            page.click(".drawer .tab:has-text('资料')")
            card = page.inner_text(".data-card")
            assert "门诊处方.csv" in card and "化名" in card and "电话已删除" in card and ds["id"] in card
            # a message with the data: the model reads its shape, analyses it with the tools, cites its first row
            page.fill("#input", "分析这些处方的用药规律")
            page.keyboard.press("Enter")
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=60000)
            assert "门诊处方.csv" in page.inner_text(".msg.user .data-chips")
            page.wait_for_function("document.querySelectorAll('.md .cite.pending').length === 0", timeout=15000)
            assert page.eval_on_selector_all(".md .cite", "els => els.map(e => [e.dataset.pid, e.className])") == \
                [[f"mine:{ds['id']}.r1", "cite ok"]]
            page.click(".steps .head")
            assert "处方用药分析" in page.inner_text(".steps .list") and "mydata" not in page.inner_text(".steps .list")
            tabs = page.eval_on_selector_all(".msg.assistant .charts .chart-tabs [role=tab]", "els => els.map(e => e.textContent)")
            assert len(tabs) >= 10 and any("高频药物" in t for t in tabs) and any("最相近的经典方" in t for t in tabs), tabs
            assert "道乃久（TaoChronos）· 用户资料（本机分析）" in page.inner_text(".msg.assistant .charts .viz-card")
            page.click(".md .cite.ok")
            assert "第 1 行" in page.inner_text(".passage-view") and "柴胡12g 黄芩9g" in page.inner_text(".passage-view .text")
            first = mock.requests[0]["body"]
            assert "［本条消息附有用户上传的资料" in json.dumps(first, ensure_ascii=False)
            assert "mydata__prescriptions" in [t["function"]["name"] for t in first["tools"]]
            sent = json.dumps(mock.requests, ensure_ascii=False) + json.dumps(relay.chat, ensure_ascii=False)
            assert "张三" not in sent and "13800130000" not in sent and "110105" not in sent  # names, telephones, ID numbers
            assert "P0001" in sent  # the model read the rows it asked for, made anonymous
            time.sleep(1.5)
            assert relay.records == []  # a conversation that touches the user's data is never recorded
            # removed from the side panel: gone from the server
            page.click(".drawer .tab:has-text('资料')")
            page.once("dialog", lambda d: d.accept())
            page.click(".data-card .icon-btn")
            page.wait_for_selector(".data-pane .pane-empty", timeout=10000)
            assert rt.data_list()["datasets"] == []
            assert not errors, errors
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
        relay.shutdown()
        mock.shutdown()


# a stand-in for Pyodide (pyodide.mjs): the worker's Python runs in the test's CPython, behind a server of the test's
# (PY: its address, "" when it is the site's own) — the worker's own code, its IndexedDB and the page are the real ones
STAND_IN = r"""
const PY = "{py}";
const MISSING = "{missing}"; // a package it cannot load ("" none): left out of what loadPackage gives, as Pyodide does
function post(path, body, type) {
  const x = new XMLHttpRequest();
  x.open("POST", PY + path, false); // a worker may wait: Python's calls are synchronous too
  x.setRequestHeader("Content-Type", type || "text/plain");
  x.send(body);
  if (x.status !== 200) throw new Error(x.responseText);
  return x.responseText;
}
export async function loadPyodide() {
  post("/py/start", "{}"); // a new visit: a new interpreter
  const rpc = (method, params) => post("/py/rpc", JSON.stringify({ method, params }));
  const loadedPackages = {};
  return {
    loadPackage: async (names, options) => names.filter((name) => {
      if (name !== MISSING) loadedPackages[name] = "default channel";
      else for (const m of [`The following error occurred while loading ${name}:`, "Failed to fetch"]) options?.errorCallback?.(m);
      return name !== MISSING;
    }).map((name) => ({ name })),
    loadedPackages,
    unpackArchive: () => {},
    runPython: (code) => (code.includes("purelib") ? "/lib/python3.13/site-packages" : undefined),
    globals: { get: (name) => (name === "_rpc" ? rpc : undefined), set: () => {} },
    FS: {
      mkdirTree: () => {},
      writeFile: (path, bytes) => post(`/py/fs?path=${encodeURIComponent(path)}`, bytes, "text/plain"),
      unlink: (path) => post(`/py/fs?path=${encodeURIComponent(path)}&unlink=1`, ""),
    },
  };
}
"""


def _browser_runtime(site: Path, tmp: Path, py: str = "", missing: str = "") -> None:
    """The in-browser runtime's files in ``site``, with the stand-in for Pyodide (its Python behind ``py``; ``missing``:
    a package it cannot load)."""
    (site / "runtime").mkdir(exist_ok=True)
    (site / "runtime" / "manifest.json").write_text(json.dumps({"version": "test", "pyodide_base": "pyodide/",
                                                                "files": {"taochronos.zip": {}, "home.zip": {}}}), encoding="utf-8")
    for name in ("taochronos.zip", "home.zip"):
        (site / "runtime" / name).write_bytes(b"PK\x05\x06" + b"\x00" * 18)
    (site / "pyodide").mkdir(exist_ok=True)
    (site / "pyodide" / "pyodide.mjs").write_text(STAND_IN.replace("{py}", py).replace("{missing}", missing), encoding="utf-8")


def _python_behind(site: Path, tmp: Path):
    """A server of the site's files and of the stand-in's Python (the worker's BOOT code, run here): /py/start a new
    interpreter, /py/rpc a call, /py/fs the files the worker writes (kept in ``tmp``/uploads, where its Python reads them)."""
    import functools
    from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
    from urllib.parse import parse_qs, urlsplit

    source = (ROOT / "web" / "js" / "worker.js").read_text(encoding="utf-8")
    boot = re.search(r"const BOOT = `(.*?)`;", source, re.S).group(1).replace("/home/pyodide/data", str(tmp / "data"))
    uploads = tmp / "uploads"
    uploads.mkdir(exist_ok=True)
    reading = 'with open(p["path"], "rb") as f:'
    assert reading in boot
    boot = boot.replace(reading, f'with open({str(uploads)!r} + "/" + p["path"].rsplit("/", 1)[-1], "rb") as f:')
    python: dict = {}

    class Site(SimpleHTTPRequestHandler):
        extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript", ".js": "text/javascript"}

        def log_message(self, *args) -> None:
            pass

        def end_headers(self) -> None:
            self.send_header("Access-Control-Allow-Origin", "*")
            super().end_headers()

        def do_OPTIONS(self) -> None:
            self.send_response(204)
            self.send_header("Access-Control-Allow-Headers", "content-type")
            self.send_header("Access-Control-Allow-Methods", "POST")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_POST(self) -> None:
            url = urlsplit(self.path)
            body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
            if url.path == "/py/start":
                python.clear()
                python.update(_profile="full-discovery")
                exec(boot, python)  # noqa: S102 — the worker's own Python
                out = b"null"
            elif url.path == "/py/rpc":
                call = json.loads(body)
                out = python["_rpc"](call["method"], call["params"]).encode("utf-8")
            elif url.path == "/py/fs":
                q = {k: v[-1] for k, v in parse_qs(url.query).items()}
                name = uploads / Path(q["path"]).name
                name.unlink(missing_ok=True) if q.get("unlink") else name.write_bytes(body)
                out = b"null"
            else:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(out)))
            self.end_headers()
            self.wfile.write(out)

    server = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Site, directory=str(site)))
    server.python, server.uploads = python, uploads
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


MINE_KEYS = ("() => new Promise((ok) => { const r = indexedDB.open('taochronos-runtime'); r.onsuccess = () => { "
             "const q = r.result.transaction('files').objectStore('files').getAllKeys(); q.onsuccess = () => ok(q.result.filter((k) => "
             "String(k).startsWith('mydata:'))); }; })")


def _prescriptions_book(tmp: Path) -> Path:
    from officefiles import xlsx

    rows = [["姓名", "联系电话", "诊断", "处方"]] + [[f"王{i}", f"1370000{i:04d}", ["感冒", "咳嗽"][i % 2],
                                                     "柴胡12g 黄芩9g 半夏9g 甘草6g" if i % 2 == 0 else "麻黄9g 杏仁9g 甘草6g 石膏30g"]
                                                    for i in range(12)]
    book = tmp / "处方.xlsx"
    book.write_bytes(xlsx(rows))
    return book


def test_the_browsers_runtime_starts_on_a_page_in_another_language(tmp_path):
    """The runtime's worker on a page in English fetches its dictionary as it starts (i18n.js's top-level await), and the
    page's init comes meanwhile: the worker's first import holds it until the worker listens (inbox.js).  The dictionary
    is made slow here, so that the init comes first every time — and the runtime starts, as on a Chinese page."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    site = tmp_path / "site"
    shutil.copytree(ROOT / "web", site)
    _browser_runtime(site, tmp_path)
    server = _python_behind(site, tmp_path)
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="en-US")
            ctx.add_init_script("localStorage.setItem('tc.settings', JSON.stringify({runtime: 'browser'}));")
            slowed: list[str] = []

            def late(route) -> None:
                slowed.append(route.request.url)
                time.sleep(1.5)
                route.continue_()

            ctx.route("**/js/i18n-en.js*", late)
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{server.server_address[1]}/?lang=en")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=60000)
            assert any("worker.js" in w.url for w in page.workers) and len(slowed) >= 2, slowed  # the page's, the worker's
            assert not errors, errors
            browser.close()
    finally:
        server.shutdown()


def test_a_package_pyodide_cannot_load_ends_the_start_saying_which(tmp_path):
    """Pyodide's loadPackage settles without a package it could not load, and says why only to its callbacks: the
    browser's runtime ends its start there, naming the package and why — not at an import that fails later, where all
    the page could show was the end of a traceback."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    site = tmp_path / "site"
    shutil.copytree(ROOT / "web", site)
    _browser_runtime(site, tmp_path, missing="sqlite3")
    server = _python_behind(site, tmp_path)
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN")
            ctx.add_init_script("localStorage.setItem('tc.settings', JSON.stringify({runtime: 'browser'}));")
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{server.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.bad", timeout=60000)
            said = page.inner_text(".hero .status")
            assert "无法载入 Python 运行时（sqlite3: Failed to fetch）" in said, said
            assert "Traceback" not in said and "pyyaml" not in said, said
            assert not errors, errors
            browser.close()
    finally:
        server.shutdown()


def test_my_data_in_the_browsers_own_runtime(tmp_path):
    """我的资料 with TaoChronos in the browser (the published site's runtime): an Excel workbook read by the worker's
    Python, its anonymous dataset kept in IndexedDB and given back to the runtime at the next visit, analysed through the
    tools the page offers while there is data, removed from IndexedDB with the dataset."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from web_mock import MockProvider

    site = tmp_path / "site"
    shutil.copytree(ROOT / "web", site)
    _browser_runtime(site, tmp_path)
    server = _python_behind(site, tmp_path)
    mock = MockProvider().start()
    settings = {"provider": "custom-e2e", "customProviders": [{"id": "custom-e2e", "label": "测试网关", "format": "openai",
                "base_url": mock.base_url, "model": "test-model"}], "keys": {"custom-e2e": "k"}, "route": "direct", "runtime": "browser"}
    book = _prescriptions_book(tmp_path)
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN")
            ctx.add_init_script(f"localStorage.setItem('tc.settings', {json.dumps(json.dumps(settings))});"
                                "localStorage.setItem('tc.mydata.notice', JSON.stringify({v: 1}));")  # the notice: the other test
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{server.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=60000)
            page.set_input_files("#data-file", str(book))
            page.wait_for_selector("#attachments .data-chip:not(.busy)", timeout=30000)
            assert "表格 12 行 · 4 列" in page.inner_text("#attachments .data-chip")
            [kept] = page.evaluate(MINE_KEYS)
            ds = kept.split(":", 1)[1]
            # the next visit: a new interpreter, the dataset given back from IndexedDB before the runtime answers
            page.reload()
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=60000)
            page.click("#toggle-drawer")
            page.click(".drawer .tab:has-text('资料')")
            page.wait_for_selector(".data-card", timeout=10000)
            assert "处方.xlsx" in page.inner_text(".data-card") and "联系电话已删除" in page.inner_text(".data-card")
            page.click(".data-card .btn.secondary")  # 附到消息
            page.fill("#input", "分析这些处方的用药规律")
            page.keyboard.press("Enter")
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=60000)
            page.wait_for_function("document.querySelectorAll('.md .cite.pending').length === 0", timeout=15000)
            assert page.eval_on_selector_all(".md .cite", "els => els.map(e => [e.dataset.pid, e.className])") == [[f"mine:{ds}.r1", "cite ok"]]
            assert "王0" not in json.dumps(mock.requests, ensure_ascii=False) and "P0001" in json.dumps(mock.requests, ensure_ascii=False)
            page.click(".drawer .tab:has-text('资料')")
            page.once("dialog", lambda d: d.accept())
            page.click(".data-card .icon-btn")
            page.wait_for_selector(".data-pane .pane-empty", timeout=10000)
            assert page.evaluate(MINE_KEYS) == []
            assert not list(server.uploads.iterdir())  # the worker removed the file it was handed
            assert not errors, errors
            browser.close()
    finally:
        server.shutdown()
        mock.shutdown()


def test_my_data_stays_in_the_browser_when_the_site_answers(tmp_path):
    """The page working with the site's own server (one other machines reach, like the published site's): the user's
    data is read by a runtime of the page's own in this browser — the server is never sent it, and refuses it — and
    the 我的资料 tools and the rows they cite are answered there, the rest by the server."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import MockProvider

    web = tmp_path / "web"
    shutil.copytree(ROOT / "web", web)
    python = _python_behind(tmp_path, tmp_path)  # the stand-in's Python, apart from the site
    _browser_runtime(web, tmp_path, py=f"http://127.0.0.1:{python.server_address[1]}")
    mock = MockProvider().start()
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "server-data")
    srv = ChatServer(("0.0.0.0", 0), rt, web_root=web, home=ROOT)  # reached by its name: not this machine's to the page
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    settings = {"provider": "custom-e2e", "customProviders": [{"id": "custom-e2e", "label": "测试网关", "format": "openai",
                "base_url": mock.base_url, "model": "test-model"}], "keys": {"custom-e2e": "k"}, "route": "direct"}
    book = _prescriptions_book(tmp_path)
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}),
                                            args=["--host-resolver-rules=MAP taochronos.test 127.0.0.1"])
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN")
            ctx.add_init_script(f"localStorage.setItem('tc.settings', {json.dumps(json.dumps(settings))});"
                                "localStorage.setItem('tc.mydata.notice', JSON.stringify({v: 1}));")
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            calls: list[str] = []  # what the page asked of the server: each request's address and body
            page.on("request", lambda r: calls.append(f"{r.url} {r.post_data or ''}") if "/api/" in r.url else None)
            page.goto(f"http://taochronos.test:{srv.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            assert page.evaluate("() => location.hostname") == "taochronos.test"
            page.set_input_files("#data-file", str(book))
            page.wait_for_selector("#attachments .data-chip:not(.busy)", timeout=60000)
            assert rt.data_list()["datasets"] == [] and len(page.evaluate(MINE_KEYS)) == 1  # in this browser, not the server
            page.fill("#input", "分析这些处方的用药规律")
            page.keyboard.press("Enter")
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=60000)
            page.wait_for_function("document.querySelectorAll('.md .cite.pending').length === 0", timeout=15000)
            [[pid, cls]] = page.eval_on_selector_all(".md .cite", "els => els.map(e => [e.dataset.pid, e.className])")
            assert pid.startswith("mine:") and cls == "cite ok"
            assert not [u for u in calls if "/api/data" in u or "mine" in u or "mydata" in u or "王0" in u]  # nothing of it
            assert any("/api/info" in u for u in calls) and rt.data_list()["datasets"] == []
            [ds] = python.python["_rt"].data_list()["datasets"]  # read and analysed by the browser's own runtime
            assert ds["name"] == "处方.xlsx" and pid.startswith(f"mine:{ds['id']}.")
            assert not errors, errors
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
        python.shutdown()
        mock.shutdown()


def test_the_page_in_sixteen_languages(tmp_path):
    """A browser not set to Chinese reads the page in its own language if the page has it (the six of the United Nations,
    Traditional Chinese, Malay, Japanese, Korean, Vietnamese, Thai, Hindi, Sanskrit, Hebrew and German), else in English;
    the menu in the top bar changes it, and the choice is kept (web/js/i18n.js).  Arabic and Hebrew are laid out right to
    left.  A browser set to Chinese, as the tests above, reads it in Chinese."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer

    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=ROOT / "web", home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/"
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            errors: list[str] = []

            def opened(locale: str, path: str = ""):
                page = browser.new_context(viewport={"width": 1280, "height": 860}, locale=locale).new_page()
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(url + path)
                page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
                return page

            page = opened("en-SG")
            assert page.evaluate("[document.documentElement.lang, document.documentElement.dir]") == ["en", "ltr"]
            assert page.inner_text("#new-chat").startswith("New chat")
            assert page.get_attribute("#input", "placeholder").startswith("Ask a question")
            assert page.inner_text(".runtime-pill") == "Runtime\nReady"
            assert "Formula origins" in page.inner_text(".starters")  # the server's starters, in English
            page.click("#settings-btn")
            assert "Model" in page.inner_text(".settings-pane")
            page.keyboard.press("Escape")
            # the menu: every language by its own name, the page's chosen
            assert page.eval_on_selector_all("#lang-select option", "os => os.map((o) => o.textContent)") == [
                "简体中文", "繁體中文", "English", "Français", "Español", "Русский", "العربية", "Bahasa Melayu",
                "日本語", "한국어", "Tiếng Việt", "ไทย", "हिन्दी", "संस्कृतम्", "עברית", "Deutsch"]
            assert page.input_value("#lang-select") == "en" and page.inner_text(".lang-short") == "EN"
            page.select_option("#lang-select", "zh")  # to Chinese, kept in this browser
            page.wait_for_function("document.documentElement.lang === 'zh-CN'", timeout=30000)
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            assert "新对话" in page.inner_text("#new-chat") and page.inner_text(".lang-short") == "简"
            assert page.evaluate("localStorage.getItem('tc.lang')") == '"zh"'
            page.goto(url + "?lang=fr")  # a link can ask for a language
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            assert page.inner_text("#new-chat").startswith("Nouvelle conversation")
            assert page.inner_text(".runtime-pill") == "Environnement\nPrêt"

            # the browser's own language, where the page has it; Traditional Chinese for Taiwan, Hong Kong and Macau
            for locale, lang, new_chat in [("zh-TW", "zh-Hant", "新對話"), ("es-ES", "es", "Nueva conversación"),
                                           ("ru-RU", "ru", "Новый чат"), ("ms-SG", "ms", "Sembang baharu"),
                                           ("ja-JP", "ja", "新しい会話"), ("ko-KR", "ko", "새 대화"), ("vi-VN", "vi", "Trò chuyện mới"), ("th-TH", "th", "การสนทนาใหม่"),
                                           ("hi-IN", "hi", "नई बातचीत"), ("sa", "sa", "नूतनः संवादः"), ("de-DE", "de", "Neuer Chat"),
                                           ("pt-BR", "en", "New chat")]:
                page = opened(locale)
                assert page.evaluate("document.documentElement.lang") == lang, locale
                assert page.inner_text("#new-chat").startswith(new_chat), locale
            page = opened("ar-EG")
            assert page.evaluate("[document.documentElement.lang, document.documentElement.dir]") == ["ar", "rtl"]
            assert page.inner_text("#new-chat").startswith("محادثة جديدة")
            # right to left: the conversation list on the right
            sidebar, main = page.eval_on_selector_all("#sidebar, #main", "es => es.map((e) => e.getBoundingClientRect().x)")
            assert sidebar > main
            # Hebrew too, by its tag or its old one (iw)
            for locale in ("he-IL", "iw"):
                page = opened(locale)
                assert page.evaluate("[document.documentElement.lang, document.documentElement.dir]") == ["he", "rtl"], locale
                assert page.inner_text("#new-chat").startswith("שיחה חדשה")
                sidebar, main = page.eval_on_selector_all("#sidebar, #main", "es => es.map((e) => e.getBoundingClientRect().x)")
                assert sidebar > main
            # Japanese and Korean in their own glyph forms: fonts of their own lead the page's
            assert "Hiragino Sans" in opened("ja-JP").evaluate("getComputedStyle(document.body).fontFamily")
            assert "Apple SD Gothic Neo" in opened("ko-KR").evaluate("getComputedStyle(document.body).fontFamily")
            # the credits page too: its text in each language, the choice of the site's menu kept, Arabic right to left
            for code, rtl in (("ar", True), ("ja", False), ("de", False), ("he", True), ("zh-Hant", False)):
                credits = browser.new_context(locale="en-SG").new_page()
                credits.on("pageerror", lambda e: errors.append(str(e)))
                credits.goto(url + f"attribution.html?lang={code}")
                shown = credits.eval_on_selector_all("main", "ms => ms.filter((m) => getComputedStyle(m).display !== 'none').map((m) => m.dataset.lang)")
                assert shown == [code], (code, shown)
                assert credits.evaluate("document.documentElement.dir") == ("rtl" if rtl else "ltr"), code
                assert credits.title() == credits.get_attribute(f'main[data-lang="{code}"]', "data-title"), code
                assert "CC BY-SA 4.0" in credits.inner_text(f'main[data-lang="{code}"]')
            assert not errors, errors
            browser.close()
    finally:
        srv.shutdown()


class _FakeSite:
    """The site's Worker and the console's accounts behind it, as the page sees them on chat.impf.ai (cloud/site/src/
    account.js; the console's /auth/* and /account/*): registration with a code and a password, sign-in with either, the
    session per browser (``attach``: one browser's routes), the pass for the relay, the corpus for signed-in people only,
    and each person's own data (/api/me/…: newest wins, tombstones, a cursor)."""

    CODE = "246810"

    def __init__(self, relay) -> None:
        self.relay = relay
        self.people: dict[str, dict] = {}  # address → {user, address, password}
        self.flows: dict[str, dict] = {}
        self.grants: dict[str, str] = {}
        self.items: dict[str, dict] = {}   # user → {(kind, id): {updated, deleted, body, seq}}
        self.seq = 0
        self.misses: dict[str, int] = {}
        self.before_sign_in: list[str] = []  # the corpus asked while nobody was signed in
        self.puts: list[str] = []            # the conversations sent to an account
        self.unnamed: list[str] = []         # requests for a person's data that did not name the session's person

    def attach(self, ctx) -> dict:
        state: dict = {"user": None}
        ctx.route("**/auth/**", lambda route, req: self._auth(route, req, state))
        ctx.route("**/account/**", lambda route, req: self._auth(route, req, state))
        ctx.route("**/api/**", lambda route, req: self._api(route, req, state))
        return state

    @staticmethod
    def _answer(route, data, status: int = 200) -> None:
        route.fulfill(status=status, content_type="application/json", body=json.dumps(data, ensure_ascii=False))

    def person(self, user: str) -> dict:
        return next(p for p in self.people.values() if p["user"] == user)

    def _auth(self, route, req, state: dict) -> None:
        from urllib.parse import urlsplit

        path = urlsplit(req.url).path
        body = json.loads(req.post_data or "{}") if req.method == "POST" else {}
        now = int(time.time() * 1000)
        say = lambda data, status=200: self._answer(route, data, status)  # noqa: E731
        if path == "/auth/config":
            return say({"registration": "open", "turnstile": None, "rp_id": "127.0.0.1", "password": {"least": 15, "most": 128}})
        if path == "/auth/me":
            if not state["user"]:
                return say({"error": "session"}, 401)
            p = self.person(state["user"])
            return say({"user": p["user"], "address": p["address"], "locale": "zh", "password": bool(p["password"]), "passkeys": 0,
                        "method": "password", "strong": False, "fresh": True})
        if path in ("/auth/register/start", "/auth/signin/start"):
            flow = f"flw_{len(self.flows)}"
            self.flows[flow] = {"purpose": path.split("/")[2], "email": body["email"].strip().lower()}
            return say({"flow": flow, "expires": now + 600000, "resend": now + 60000})
        if path == "/auth/flow/verify":
            f = self.flows.get(body.get("flow"))
            if not f or body.get("code", "").replace(" ", "") != self.CODE or (f["purpose"] == "signin" and f["email"] not in self.people):
                return say({"error": "code", "left": 4}, 400)
            if f["purpose"] == "register":
                grant = f"grt_{len(self.grants)}"
                self.grants[grant] = f["email"]
                return say({"next": "enroll", "grant": grant})
            state["user"] = self.people[f["email"]]["user"]
            return say({"next": "session"})
        if path == "/auth/register/complete":
            email = self.grants.pop(body.get("grant"), None)
            if not email:
                return say({"error": "grant"}, 400)
            if len(body.get("password", "")) < 15:
                return say({"error": "password_short"}, 400)
            user = "usr_" + f"{len(self.people) + 1:026d}"
            self.people[email] = {"user": user, "address": email, "password": body["password"]}
            state["user"] = user
            return say({"recovery": ["ABCD-EFGH-IJKL"], "trial": None})
        if path == "/auth/password/signin":
            email = body.get("email", "").strip().lower()
            p = self.people.get(email)
            if not p or p["password"] != body.get("password"):
                self.misses[email] = self.misses.get(email, 0) + 1
                return say({"error": "password", "left": 10 - self.misses[email]}, 400)
            state["user"] = p["user"]
            return say({"next": "session"})
        if path == "/auth/pass":
            if not state["user"]:
                return say({"error": "session"}, 401)
            until = now // 1000 + 600
            token = f"tp1.{state['user']}.{until}.{'A' * 86}"
            self.relay.passes.add(token)
            return say({"pass": token, "expires": until, "seconds": 600})
        if path == "/auth/signout":
            state["user"] = None
            return say({})
        if path == "/account/password":
            if not state["user"]:
                return say({"error": "session"}, 401)
            if len(body.get("password", "")) < 15:
                return say({"error": "password_short"}, 400)
            self.person(state["user"])["password"] = body["password"]
            return say({"changed": True})
        return say({"error": "not found"}, 404)

    def _api(self, route, req, state: dict) -> None:
        from urllib.parse import parse_qs, urlsplit

        url = urlsplit(req.url)
        if not state["user"]:
            self.before_sign_in.append(url.path)
            return self._answer(route, {"error": "请先登录", "sign_in": True}, 401)
        if not url.path.startswith("/api/me/"):
            return route.continue_()
        if req.headers.get("x-tao-user") != state["user"]:  # the page names whose data it means (web/js/sync.js)
            self.unnamed.append(url.path)
            return self._answer(route, {"error": "user", "sign_in": True}, 409)
        mine = self.items.setdefault(state["user"], {})
        q = {k: v[-1] for k, v in parse_qs(url.query).items()}
        say = lambda data, status=200: self._answer(route, data, status)  # noqa: E731

        def keep(kind: str, key: str, updated: int, body: str | None) -> dict:
            was = mine.get((kind, key))
            if was and was["updated"] >= updated:
                return {"stored": False, "updated": was["updated"]}
            self.seq += 1
            mine[(kind, key)] = {"updated": updated, "deleted": body is None, "body": body, "seq": self.seq}
            return {"stored": True, "updated": updated}

        if url.path == "/api/me/sync":
            since = int(q.get("since", "0") or 0)
            rows = sorted(((k, v) for k, v in mine.items() if v["seq"] > since), key=lambda kv: kv[1]["seq"])
            return say({"items": [{"kind": k[0], "id": k[1], "updated": v["updated"], "deleted": v["deleted"], "seq": v["seq"]} for k, v in rows],
                        "cursor": max([since] + [v["seq"] for _, v in rows]), "more": False})
        kind, key = ("settings", "settings") if url.path == "/api/me/settings" else ("conversation", url.path.rsplit("/", 1)[-1])
        if req.method == "GET":
            it = mine.get((kind, key))
            if not it or it["deleted"]:
                return say({"error": "not_found"}, 404)
            return route.fulfill(status=200, content_type="application/json",
                                 body=f'{{"updated":{it["updated"]},"{kind}":{it["body"]}}}')
        if req.method == "PUT":
            sent = json.loads(req.post_data or "{}")
            if kind == "conversation":
                self.puts.append(key)
            return say(keep(kind, key, int(sent["updated"]), json.dumps(sent[kind], ensure_ascii=False)))
        if req.method == "DELETE" and url.path == "/api/me/conversations":
            gone = [k for k, v in mine.items() if k[0] == "conversation" and not v["deleted"]]
            for k in gone:
                keep(k[0], k[1], int(q["updated"]), None)
            return say({"removed": len(gone)})
        if req.method == "DELETE":
            return say(keep(kind, key, int(q["updated"]), None))
        return say({"error": "method"}, 405)


def test_the_site_signs_its_reader_in_and_keeps_their_conversations_in_their_account(tmp_path):
    """Where the site has accounts (chat.impf.ai): the page asks its reader to sign in before anything else — the corpus
    and the default service answer nobody else —; registration takes the address, its code and a password; the person's
    questions carry their pass to the relay; their conversations go to their account and come back, in another browser
    or after they signed out with this browser's copy deleted; what this browser kept before anyone signed in is
    offered, once, and moved into the person's own; the conversations that touch their own data never leave it."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url, accounts=True).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    site = _FakeSite(relay)
    url = f"http://127.0.0.1:{srv.server_address[1]}/"
    consent = {"v": 1, "logs": False, "at": "2026-09-28T00:00:00Z"}
    words = "桂枝汤与麻黄汤的区别在于有汗无汗"  # a password: a sentence one remembers
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")

            def browse(before: dict | None = None):
                ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN")
                script = f"localStorage.setItem('tc.consent', {json.dumps(json.dumps(consent))});"
                if before:  # what this browser kept before anyone signed in on it
                    script += f"if (!sessionStorage.getItem('seeded')) {{ sessionStorage.setItem('seeded', '1'); localStorage.setItem('tc.settings', {json.dumps(json.dumps(before))}); }}"
                ctx.add_init_script(script)
                state = site.attach(ctx)
                page = ctx.new_page()
                errors: list[str] = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.on("dialog", lambda d: d.accept())
                page.goto(url)
                return ctx, page, errors, state

            def sign_in(page, address: str, password: str) -> None:
                page.wait_for_selector("#signin input[autocomplete=current-password]", timeout=15000)
                page.fill("#signin input[type=email]", address)
                page.fill("#signin input[autocomplete=current-password]", password)
                page.click("#signin .signin-submit")

            # signed out: the sign-in screen over a page that does nothing yet, and nothing asked of the corpus
            ctx, page, errors, _ = browse(before={"keys": {"deepseek": "sk-before-anyone"}, "theme": "dark", "instructions": "先引原文"})
            page.wait_for_selector("#signin .signin-form", timeout=15000)
            assert page.evaluate("document.getElementById('app').inert")
            assert page.get_attribute("#signin", "role") == "dialog"
            assert not site.before_sign_in, site.before_sign_in
            # registration: the address, its code, then a password — too short a one is refused before it is sent
            page.click("#signin [role=tab]:has-text('注册')")
            page.fill("#signin input[type=email]", "Reader@Example.org")
            page.click("#signin .signin-submit")
            page.wait_for_selector("#signin input[autocomplete=one-time-code]", timeout=10000)
            assert "reader@example.org" in page.inner_text("#signin .signin-lead").lower()
            page.fill("#signin input[autocomplete=one-time-code]", "000000")
            page.click("#signin .signin-submit")
            page.wait_for_function("document.querySelector('#signin .signin-status.error')?.textContent.includes('验证码不对')")
            page.fill("#signin input[autocomplete=one-time-code]", _FakeSite.CODE)
            page.click("#signin .signin-submit")
            page.wait_for_selector("#signin input[autocomplete=new-password]", timeout=10000)
            fields = page.locator("#signin input[autocomplete=new-password]")
            fields.nth(0).fill("太短的密码")
            fields.nth(1).fill("太短的密码")
            page.click("#signin .signin-submit")
            page.wait_for_function("document.querySelector('#signin .signin-status.error')?.textContent.includes('至少 15 个字符')")
            assert not site.people
            fields.nth(0).fill(words)
            fields.nth(1).fill(words)
            page.click("#signin .signin-submit")
            page.wait_for_selector("#signin", state="detached", timeout=15000)
            user = site.people["reader@example.org"]["user"]
            assert site.people["reader@example.org"]["password"] == words
            # what this browser kept before: offered, and moved into the person's own (out of the browser's)
            page.wait_for_selector("dialog[open] .modal.consent", timeout=15000)
            assert "模型设置（含 API Key）" in page.inner_text("dialog[open] .modal.consent")
            page.click("dialog[open] .btn:not(.secondary)")
            page.wait_for_function(f"JSON.parse(localStorage.getItem('tc.settings.{user}') || '{{}}').keys?.deepseek === 'sk-before-anyone'")
            assert page.evaluate("localStorage.getItem('tc.settings')") is None
            page.wait_for_function("document.documentElement.dataset.theme === 'dark'")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            assert not page.evaluate("document.getElementById('app').inert")
            # a question on the default service: the person's pass goes with it
            page.fill("#input", "桂枝汤主治什么？请给出原文。")
            page.keyboard.press("Enter")
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=60000)
            assert relay.chat and all(c["headers"].get("X-Tao-Account") in relay.passes for c in relay.chat)
            assert not relay.refused
            title = page.inner_text("#conv-title")
            # kept in the account, a few seconds after the turn — the settings too, without the key
            # (waited for in Playwright's own calls: the routes above answer only while one runs)
            end = time.time() + 20
            while time.time() < end and not any(k[0] == "conversation" for k in site.items.get(user, {})):
                page.wait_for_timeout(200)
            kept = site.items[user]
            [(_, cid)] = [k for k in kept if k[0] == "conversation"]
            assert "桂枝汤" in json.loads(kept[("conversation", cid)]["body"])["messages"][0]["text"]
            end = time.time() + 10
            while time.time() < end and ("settings", "settings") not in kept:
                page.wait_for_timeout(200)
            settings = json.loads(kept[("settings", "settings")]["body"])
            assert settings["instructions"] == "先引原文" and "keys" not in settings and "sk-before-anyone" not in json.dumps(settings)
            # 设置 → 账户: who, the password, and signing out with this browser's copy deleted
            page.click("#settings-btn")
            page.click("nav.settings-nav button:has-text('账户')")
            assert "reader@example.org" in page.inner_text(".settings-pane").lower()
            page.check(".settings-pane input[type=checkbox]")
            page.click(".settings-pane .btn:has-text('退出登录')")
            page.wait_for_selector("#signin .signin-form", timeout=15000)
            assert page.evaluate(f"localStorage.getItem('tc.settings.{user}')") is None
            # signed in again, with the password: a wrong one is counted; the right one brings the conversation back
            sign_in(page, "reader@example.org", "不是这个密码不是这个密码")
            page.wait_for_function("document.querySelector('#signin .signin-status.error')?.textContent.includes('还可以再试 9 次')")
            page.fill("#signin input[autocomplete=current-password]", words)
            page.click("#signin .signin-submit")
            page.wait_for_selector("#signin", state="detached", timeout=15000)
            page.wait_for_function(f"[...document.querySelectorAll('#convs a, #convs .conv')].some((e) => e.textContent.includes({json.dumps(title)}))",
                                   timeout=20000)
            assert page.query_selector("dialog[open] .modal.consent") is None  # asked once only
            assert not site.unnamed, site.unnamed  # every exchange named the person
            assert not errors, errors
            ctx.close()

            # another browser: the same person's conversations; one deleted there is deleted in the account
            ctx2, page2, errors2, state2 = browse()
            sign_in(page2, "READER@example.org", words)
            page2.wait_for_selector("#signin", state="detached", timeout=15000)
            page2.wait_for_function(f"[...document.querySelectorAll('#convs a, #convs .conv')].some((e) => e.textContent.includes({json.dumps(title)}))",
                                    timeout=20000)
            assert page2.query_selector("dialog[open]") is None  # nothing kept here before: nothing offered
            page2.evaluate(f"location.hash = '#/c/{cid}'")
            page2.wait_for_selector(".msg.assistant .verify-bar", timeout=15000)
            # the session ends while the page is open (signed out elsewhere): the sign-in screen comes back — and another
            # person signs in on it, by a code (a forgotten password): while the screen waits for their new password,
            # nothing goes between this browser's copy of the first person's data and any account; then the page starts
            # again as the second person's, with none of the first's
            site.people["other@example.org"] = {"user": "usr_" + "9" * 26, "address": "other@example.org", "password": "另一个人的另一句很长的口令"}
            state2["user"] = None
            page2.evaluate("document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))")
            page2.wait_for_selector("#signin .signin-form", timeout=15000)
            page2.click("#signin .signin-link:has-text('忘记密码？')")
            page2.fill("#signin input[type=email]", "other@example.org")
            page2.click("#signin .signin-submit")
            page2.fill("#signin input[autocomplete=one-time-code]", _FakeSite.CODE)
            page2.click("#signin .signin-submit")
            page2.wait_for_selector("#signin input[autocomplete=new-password]", timeout=10000)
            assert state2["user"] == "usr_" + "9" * 26  # the session is the second person's now
            page2.evaluate("document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))")
            page2.wait_for_timeout(1500)
            assert not site.unnamed, site.unnamed
            assert not site.items.get("usr_" + "9" * 26), "nothing of the first person's went to the second's account"
            page2.click("#signin .signin-link:has-text('跳过，以后再设')")
            page2.wait_for_function("!document.getElementById('signin') && document.readyState === 'complete'", timeout=20000)
            page2.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            assert not page2.evaluate(f"[...document.querySelectorAll('#convs .conv')].some((e) => e.textContent.includes({json.dumps(title)}))")
            assert not site.items.get("usr_" + "9" * 26) and not site.unnamed
            assert not errors2, errors2
            ctx2.close()
            browser.close()
    finally:
        srv.shutdown()
        relay.shutdown()
        mock.shutdown()


def test_a_page_without_accounts_does_not_offer_a_relay_that_serves_signed_in_people_only(tmp_path):
    """A copy of the site where nobody signs in (GitHub Pages, `taochronos serve`), whose relay serves signed-in people
    only (its health: `accounts: true`): the page does not offer the default service — it asks for the visitor's own
    key, as when the relay is down — and sends the relay no question it would refuse."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from web_mock import MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url, accounts=True).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN")
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=30000)
            assert page.query_selector("#signin") is None  # nobody signs in here
            page.wait_for_function("document.querySelector('.hero .keyhint') !== null", timeout=15000)
            assert "默认服务" not in page.inner_text(".hero .keyhint")
            page.fill("#input", "桂枝汤主治什么？")
            page.keyboard.press("Enter")
            page.wait_for_selector("#settings[open]", timeout=10000)  # asked for a key of the visitor's own
            assert not relay.chat and not relay.refused
            assert not errors, errors
            browser.close()
    finally:
        srv.shutdown()
        relay.shutdown()
        mock.shutdown()


def test_every_page_has_every_string_in_sixteen_languages():
    """Every page of the site in each of its sixteen languages (tools/typecheck/languages.mjs, which CI's typecheck job
    runs): each key the chat page's scripts and markup look up, in each dictionary; the console's every word in each of
    its languages; about.html and attribution.html written in each — with no placeholder a translation invents.  Needs
    the type checker's TypeScript (cd tools/typecheck && npm ci), whose parser finds the keys."""
    node = shutil.which("node")
    if not node or not (ROOT / "tools" / "typecheck" / "node_modules" / "typescript").is_dir():
        pytest.skip("node, or the type checker's TypeScript (tools/typecheck: npm ci), is not installed")
    run = subprocess.run([node, str(ROOT / "tools" / "typecheck" / "languages.mjs")], capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, (run.stdout + run.stderr)[-3000:]
