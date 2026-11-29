// 小道 · the memory as the person sees it (docs/taot.md): under a message, what it did to the memory — kept (撤销),
// forgotten (恢复, while the page is open), not kept and why, a request to forget everything (which only the person's
// click carries out) —; and 设置 → 小道: where the memory is kept, what 小道 may do, every memory to read, change, pin
// or delete, the tasks, and the person's way out (export, delete everything).

import { AGENT } from "../brand.js";
import { h, icon } from "../util.js";
import { LOCALE, T } from "../i18n.js";
import * as engine from "../taot/engine.js";
import { LIMITS } from "../taot/memory.js";
import { describe } from "../taot/preferences.js";
import { FAMILIES, nextDue } from "../taot/tasks.js";

/** The memories deleted while this page is open (their records), so that a note can bring one back. */
const recent = new Map();

const LAYER = () => ({ preference: T("偏好"), fact: T("关于你"), project: T("项目"), procedure: T("做事的方式") });
const SOURCE = () => ({ explicit: T("你说过"), inferred: T("从你的话里读出"), observed: T("从你多次的要求中推断") });
const FAMILY = () => ({ retrieval: T("检索"), study: T("治学"), knowledge: T("知识"), analytics: T("发现"), philology: T("文献"),
  validation: T("核验"), bridge: T("古今"), literature: T("现代研究"), engine: T("多智能体研究") });
const EVERY = () => [[0, T("手动运行")], [1, T("每天")], [7, T("每周")], [30, T("每月")]];
const day = (t) => (t ? new Date(t).toLocaleDateString(LOCALE) : "");

/** What a message did to the memory, under it — or nothing.  `ctx.persist(conv)`: the conversation written again once a
 * note changed (撤销).  @param {any} m @param {any} conv @param {{ persist: (conv: any) => void, toast: (s: string) => void }} ctx */
export function memoryNotes(m, conv, ctx) {
  const n = m.taot;
  if (!n || !(n.saved?.length || n.forgot?.length || n.refused?.length || n.forgetAll)) return null;
  const box = h("div.taot-notes", { role: "status" });
  const redraw = () => box.replaceWith(memoryNotes(m, conv, ctx) || h("span"));
  for (const s of n.saved || []) {
    const undone = s.undone === true;
    box.append(h("div.taot-note", { class: undone ? "undone" : "" }, icon("sparkle", "sm"),
      h("span.grow", undone ? T`已撤销：${s.text}` : s.replaced?.length ? T`小道更新了：${s.replaced.join("；")} → ${s.text}` : T`小道记住了：${s.text}`),
      undone ? null : h("button.link", { type: "button", on: { click: async () => {
        const r = engine.taot.records.get(s.id);
        if (r) recent.set(r.id, r);
        await engine.remove([s.id]);
        s.undone = true;
        ctx.persist(conv);
        redraw();
      } } }, T("撤销"))));
  }
  for (const f of n.forgot || []) {
    const back = !f.restored && recent.has(f.id);
    box.append(h("div.taot-note", icon("trash", "sm"), h("span.grow", f.restored ? T`已恢复：${f.text}` : T`小道忘掉了：${f.text}`),
      back ? h("button.link", { type: "button", on: { click: async () => {
        const r = await engine.restore(recent.get(f.id));
        if (!r) return ctx.toast(T("无法恢复：记忆已满或内容不再允许保存"));
        recent.delete(f.id);
        f.restored = true;
        ctx.persist(conv);
        redraw();
      } } }, T("恢复")) : null));
  }
  for (const r of n.refused || []) {
    box.append(h("div.taot-note.refused", icon("shield", "sm"), h("span.grow", T`小道没有记住「${r.text}」：${engine.whyNot(r.why)}`)));
  }
  if (n.forgetAll) {
    const done = n.forgetAll === "done" || n.forgetAll === "kept";
    box.append(h("div.taot-note.ask", icon("warn", "sm"),
      h("span.grow", n.forgetAll === "done" ? T("已清除小道的全部记忆。") : n.forgetAll === "kept" ? T("没有清除：小道的记忆保持原样。")
        : T("要清除小道的全部记忆吗？此操作不可撤销，你账户和其他浏览器中的副本也会删除。")),
      done ? null : h("button.btn.danger", { type: "button", on: { click: async () => {
        await engine.forgetAll();
        n.forgetAll = "done";
        ctx.persist(conv);
        redraw();
      } } }, T("全部清除")),
      done ? null : h("button.btn.secondary", { type: "button", on: { click: () => { n.forgetAll = "kept"; ctx.persist(conv); redraw(); } } }, T("不用了"))));
  }
  return box;
}

// ------------------------------------------------------------------ 设置 → 小道
/**
 * The settings' pane for the memory.  `d`: the settings being edited (d.taot: the person's choices, saved with the rest);
 * the memories themselves change at once (as 删除全部对话 does).  `ctx.taot`: what only the page can do — whether
 * someone is signed in, an exchange now, a task run now.
 */
export function taotPane(d, S, ctx, redraw) {
  const cfg = engine.config(d);
  d.taot = { ...cfg, ...(d.taot || {}) };
  const signed = Boolean(ctx.account?.me());
  const set = (k, v) => { d.taot = { ...d.taot, [k]: v }; };
  const mode = seg([["off", T("关闭小道")], ["local", T("仅本浏览器")], ["account", T("跨设备（账户）")]], d.taot.mode, (v) => {
    if (v === "account" && !signed) return ctx.toast(T("登录后才能把记忆同步到账户"));
    set("mode", v);
    redraw();
  });
  const was = engine.config(S.settings).mode;
  const drop = h("input", { type: "checkbox", checked: Boolean(d.taotDropAccount) });
  drop.addEventListener("change", () => { d.taotDropAccount = drop.checked; });
  const check = (k, label, help) => {
    const box = h("input", { type: "checkbox", checked: d.taot[k] !== false && (k !== "tasks" || d.taot.tasks === true) });
    box.addEventListener("change", () => {
      set(k, box.checked);
      if (k === "tasks") redraw(); // the tasks' own part of the pane, shown or hidden at once
    });
    return h("label.check", box, h("span", label, help ? h("small.muted", ` ${help}`) : null));
  };
  const u = engine.usageNow();
  const where = d.taot.mode === "off" ? T("小道已关闭：不记新的内容，回答也不使用已有的记忆（已有的仍保存在本浏览器，可在下面删除）。")
    : d.taot.mode === "account" ? T("记忆保存在本浏览器，并同步到你的账户（你在其他浏览器登录后也能用上）。账户中的副本只保存，从不用来训练模型。")
      : T("记忆只保存在本浏览器，不上传到任何服务器。");
  const sync = engine.taot.sync;
  const syncLine = d.taot.mode === "account" && sync.last ? T`上次同步：${new Date(sync.last).toLocaleString(LOCALE)}` : "";
  return [
    h("h3", T("小道 · 记忆")),
    h("p.lead", T`小道（Taot）是${AGENT}的个人记忆：记住你的偏好、研究项目和做事的方式，让之后的回答更合你意，也能接着上次的研究往下做。`,
      h("br"), h("i", "Learns with you. Remembers you. Evolves with you."), " · ", h("span", "与君同行，懂友所思，伴君成长。")),
    h("div.form-grid",
      h("div.field", h("span.lb", T("保存位置")), mode, h("div.help", where),
        was === "account" && d.taot.mode !== "account" && signed
          ? h("label.check", drop, h("span", T("同时删除账户中的副本（其他浏览器下次同步时也会删除它们保存的副本）"))) : null),
      h("div.field", h("span.lb", T("小道可以做什么")),
        check("learn", T("从我的要求中学习偏好"), T("（例如多次要求简短回答；说“记住……”总会被记下）")),
        check("continuity", T("延续研究项目"), T("（把相关的对话和核对过的原文段落关联到你的项目）")),
        check("dreaming", T("在空闲时自动整理记忆"), T("（合并重复、移除过期、更新推断）")),
        check("tasks", T("允许定时任务"), T("（你设定的问题按时再问一次；只在你打开本页时运行）"))),
      h("div.field", h("span.lb", T("隐私")), h("div.help",
        h("div", T("小道只记你本人说过的话：工具结果、古籍原文和模型自己的推论都不会成为记忆；每次记住或忘掉，回答下方都会显示，可以撤销。")),
        h("div", T("小道从不保存健康状况与用药、身体数据、联系方式、证件与卡号、密码与密钥；饮食对话、涉及健康或你上传资料的对话里不记任何东西。")),
        h("div", T("回答时，只把与问题相关的几条记忆随指令发给你选择的模型服务；记忆只是参考，不是证据，也不能改变道乃久的规则。")))),
      h("div.field", h("span.lb", T("用量")),
        h("div.help", T`${u.records} 条 · ${(u.bytes / 1024).toFixed(1)} KB（上限 ${LIMITS.targetBytes / 1024} KB）`, syncLine ? ` · ${syncLine}` : "",
          engine.taot.persistent ? "" : T(" · 此浏览器无法长期保存（隐私模式？）：关闭页面后记忆将丢失"))),
      conflictsField(redraw),
      listField(ctx, redraw),
      addField(ctx, redraw),
      tasksField(d, S, ctx, redraw),
      h("div.chips",
        h("button.btn.secondary", { type: "button", on: { click: async () => {
          const r = await engine.dream();
          ctx.toast(T`已整理：合并 ${r.merged}，过期 ${r.expired + r.forgotten}，新确认的偏好 ${r.promoted}`);
          redraw();
        } } }, icon("sync", "sm"), T("立即整理")),
        h("button.btn.secondary", { type: "button", on: { click: () => ctx.download(T`小道-记忆-${new Date().toISOString().slice(0, 10)}.json`,
          JSON.stringify(engine.exportAll(), null, 1), "application/json") } }, icon("download", "sm"), T("导出全部记忆（JSON）")),
        h("button.btn.danger", { type: "button", on: { click: async () => {
          if (!confirm(T("删除小道的全部记忆？本浏览器中的记忆会删除；保存到账户的副本也会删除，你在其他浏览器上的副本下次同步时随之删除。此操作不可撤销。"))) return;
          await engine.forgetAll();
          ctx.toast(T("已删除小道的全部记忆"));
          redraw();
        } } }, icon("trash", "sm"), T("删除全部记忆")))),
  ];
}

function seg(options, value, onChange) {
  const box = h("div.seg", { role: "radiogroup" });
  for (const [v, label] of options) {
    const b = h("button", { type: "button", role: "radio", "aria-checked": String(v === value), class: v === value ? "on" : "" }, label);
    b.addEventListener("click", () => onChange(v));
    box.append(b);
  }
  return box;
}

/** Explicit preferences the person's requests have come to disagree with (dreaming.js): asked about, never changed alone. */
function conflictsField(redraw) {
  const list = engine.taot.meta.conflicts || [];
  if (!list.length) return null;
  return h("div.field", h("span.lb", T("要更新偏好吗？")), ...list.map((c) => h("div.taot-conflict",
    h("span.grow", T`你设定的是“${describe(c.key, c.explicit)}”，但最近多次要求“${describe(c.key, c.observed)}”。`),
    h("button.btn.secondary", { type: "button", on: { click: async () => { await engine.settleConflict(c.key, true); redraw(); } } }, T("改为后者")),
    h("button.btn.secondary", { type: "button", on: { click: async () => { await engine.settleConflict(c.key, false); redraw(); } } }, T("保持原样")))));
}

/** Every memory, by layer: its words, how it is known and since when; pinned, changed, deleted here. */
function listField(ctx, redraw) {
  const all = engine.memories(true);
  if (!all.length) return h("div.field", h("span.lb", T("记忆")), h("div.help", T("还没有记忆。在对话里说“记住……”，或在下面添加。")));
  const layers = LAYER();
  const sources = SOURCE();
  const groups = Object.keys(layers).map((layer) => [layer, all.filter((r) => r.layer === layer).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated)])
    .filter(([, of]) => of.length);
  return h("div.field", h("span.lb", T`记忆（${all.length}）`), ...groups.map(([layer, of]) => h("div.taot-group",
    h("div.taot-group-head", layers[layer]),
    ...of.map((r) => row(r, sources, ctx, redraw)))));
}

function row(r, sources, ctx, redraw) {
  const words = r.key && r.source === "observed" ? describe(r.key, r.value) : r.text;
  const how = r.source === "observed"
    ? (r.status === "active" ? T`${sources.observed} · 约 ${Math.round(r.confidence * 100)}%` : T`观察中（${Math.round(r.confidence * 100)}%）：多次、在不同对话里出现后才会使用`)
    : `${sources[r.source]} · ${day(r.created)}${r.key ? ` · ${describe(r.key, r.value)}` : ""}`;
  const extra = r.layer === "project" && r.data
    ? T`关联对话 ${r.data.links.length} · 核对过的段落 ${r.data.passages.length}${r.data.questions.length ? T` · 待解决 ${r.data.questions.length}` : ""}` : "";
  const text = h("div.taot-text", words);
  const el = h("div.taot-row", { class: [r.pinned ? "pinned" : "", r.status === "candidate" ? "candidate" : ""].join(" ").trim() },
    h("div.grow", text, h("div.taot-meta", how, extra ? ` · ${extra}` : "")),
    h("button.icon-btn", { type: "button", title: r.pinned ? T("取消固定") : T("固定（不会被自动整理移除）"), "aria-label": T("固定"),
      on: { click: async () => { await engine.edit(r.id, { pinned: !r.pinned }); redraw(); } } }, icon("pin", "sm")),
    r.source === "observed" ? null : h("button.icon-btn", { type: "button", title: T("修改"), "aria-label": T("修改"), on: { click: () => {
      const input = h("input", { type: "text", value: r.text, maxLength: LIMITS.text, "aria-label": T("记忆内容") });
      const save = h("button.btn", { type: "button", on: { click: async () => {
        const out = await engine.edit(r.id, { text: input.value });
        if (!out.ok) return ctx.toast(T`未能保存：${engine.whyNot(out.why)}`);
        redraw();
      } } }, T("保存"));
      text.replaceChildren(h("div.inline", input, save));
      input.focus();
    } } }, icon("edit", "sm")),
    h("button.icon-btn", { type: "button", title: T("删除"), "aria-label": T("删除"), on: { click: async () => {
      recent.set(r.id, r);
      await engine.remove([r.id]);
      redraw();
    } } }, icon("trash", "sm")));
  return el;
}

/** A memory the person writes themselves. */
function addField(ctx, redraw) {
  const layers = LAYER();
  const kind = h("select", { "aria-label": T("类别") }, ...Object.entries(layers).map(([v, label]) => h("option", { value: v }, label)));
  const input = h("input", { type: "text", maxLength: LIMITS.text, placeholder: T("例如：我在写温病学的硕士论文；回答请先给结论"), "aria-label": T("新的记忆") });
  const add = h("button.btn.secondary", { type: "button", on: { click: async () => {
    if (!input.value.trim()) return;
    const out = await engine.add({ layer: /** @type {any} */ (kind.value), text: input.value });
    if (!out.ok) return ctx.toast(T`未能添加：${engine.whyNot(out.why)}`);
    input.value = "";
    redraw();
  } } }, icon("plus", "sm"), T("添加"));
  return h("div.field", h("span.lb", T("添加记忆")), h("div.inline", kind, input, add));
}

/** The person's tasks (tasks.js): each with its schedule, its limits, its last runs; made, paused, run and deleted here. */
function tasksField(d, S, ctx, redraw) {
  if (!d.taot.tasks) return null;
  const list = engine.taskList();
  const families = FAMILY();
  const now = Date.now();
  const rows = list.map((t) => {
    const next = nextDue(t, now);
    const last = t.data.runs.at(-1);
    const state = t.data.state === "paused" ? T("已暂停") : !t.data.every ? T("手动运行")
      : next <= now ? T("到期") : T`下次：${day(next)}`;
    return h("div.taot-row",
      h("div.grow", h("div.taot-text", t.text),
        h("div.taot-meta", `${EVERY().find(([v]) => v === t.data.every)?.[1] || ""} · ${state} · ${t.data.families.map((f) => families[f] || f).join("、")}`
          + T` · 最多 ${t.data.steps} 轮、${t.data.tokens} tokens` + (t.data.auto ? T(" · 到期自动运行") : "")
          + (last ? T` · 上次：${day(last.at)} ${runWord(last.status)}` : ""))),
      h("button.icon-btn", { type: "button", title: T("立即运行"), "aria-label": T("立即运行"), on: { click: () => ctx.taot.runTask(t) } }, icon("play", "sm")),
      h("button.icon-btn", { type: "button", title: t.data.state === "paused" ? T("继续") : T("暂停"), "aria-label": T("暂停或继续"),
        on: { click: async () => { await engine.editTask(t.id, { state: t.data.state === "paused" ? "active" : "paused" }); redraw(); } } }, icon(t.data.state === "paused" ? "play" : "stop", "sm")),
      h("button.icon-btn", { type: "button", title: T("删除任务"), "aria-label": T("删除任务"), on: { click: async () => { await engine.remove([t.id]); redraw(); } } }, icon("trash", "sm")));
  });
  // a new task
  const title = h("input", { type: "text", maxLength: LIMITS.title, placeholder: T("名称，例如：每周温病文献"), "aria-label": T("任务名称") });
  const prompt = h("textarea", { rows: 2, maxLength: LIMITS.prompt, placeholder: T("要问的问题，例如：检索叶天士论卫分证的原文，并与我上次整理的做比较"), "aria-label": T("任务的问题") });
  const every = h("select", { "aria-label": T("频率") }, ...EVERY().map(([v, label]) => h("option", { value: String(v), selected: v === 7 }, label)));
  const picked = new Set(["retrieval", "study"]);
  const fams = h("div.chips", ...FAMILIES.map((f) => {
    const chip = h("button.chip", { type: "button", class: picked.has(f) ? "on" : "", "aria-pressed": String(picked.has(f)) }, families[f] || f);
    chip.addEventListener("click", () => {
      if (picked.has(f)) picked.delete(f); else picked.add(f);
      chip.classList.toggle("on", picked.has(f));
      chip.setAttribute("aria-pressed", String(picked.has(f)));
    });
    return chip;
  }));
  const steps = h("input", { type: "number", min: 1, max: 20, value: 8, "aria-label": T("最多轮数") });
  const tokens = h("input", { type: "number", min: 2000, max: 30000, step: 1000, value: 20000, "aria-label": T("最多 tokens") });
  const autoBox = h("input", { type: "checkbox" });
  const make = h("button.btn.secondary", { type: "button", on: { click: async () => {
    if (!prompt.value.trim()) return ctx.toast(T("请写下任务要问的问题"));
    if (!picked.size) return ctx.toast(T("请至少选择一类工具"));
    const out = await engine.addTask({ title: title.value, prompt: prompt.value, every: Number(every.value), families: [...picked],
      steps: Number(steps.value), tokens: Number(tokens.value), auto: autoBox.checked });
    if (!out.ok) return ctx.toast(out.why === "too_many" ? T("最多 8 个任务") : T`未能添加：${engine.whyNot(out.why)}`);
    redraw();
  } } }, icon("plus", "sm"), T("添加任务"));
  return h("div.field", h("span.lb", T`定时任务（${list.length}）`),
    h("div.help", T("任务在你打开本页时运行，像一次普通的提问：只能用你勾选的工具，到达轮数或 tokens 上限即停止，结果放在一段新的对话里。任务不会写入记忆，也不能发送消息或做任何不可撤销的操作。")),
    ...rows,
    h("div.taot-task-form", title, prompt,
      h("div.inline", every, h("label.inline-label", T("最多轮数"), steps), h("label.inline-label", T("最多 tokens"), tokens)),
      fams,
      h("label.check", autoBox, h("span", T("到期时自动运行（需使用你自己的 API Key；默认服务的每日额度不会被自动使用）"))),
      make));
}

const runWord = (s) => ({ done: T("完成"), stopped: T("已停止"), error: T("出错"), budget: T("达到上限"), running: T("运行中") })[s] || s;
