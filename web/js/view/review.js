// 小道 · 科研综述 as the person sees it (docs/taot.md): its own place, below 新对话 — the day's allowance, the person's
// reviews, a new one's form, and a review itself: its ten stages as they go, what it spent, its manuscript (each section
// editable), its evidence, its searches, its verification and what is left for its authors, and its exports.  It runs
// in this page (app.js drives web/js/review/pipeline.js); what the site keeps of it is its admission and what it spent.

import { h, icon } from "../util.js";
import { LANG, LANGUAGE, LOCALE, T } from "../i18n.js";
import { LANG_NAMES, LANGS, LENGTHS, SCOPES, STAGES, STYLES, TYPES } from "../review/config.js";
import { GATES } from "../review/gates.js";
import { base64, bibtex, docx, evidenceRows, figureSVG, fileName, labelsFor, manuscriptOf, markdown, parts, placed, referencesOf, ris, verificationReport, xlsx } from "../review/exports.js";
import { captionHead } from "../review/figures.js";
import { figureSVG as chartSVG, pngAtDpi } from "../chart.js";

// A manuscript is shown in its own language and direction (every language a review can be written in runs left to right),
// whatever the page's; the page's own words inside it keep the page's.
const own = (/** @type {string} */ lang) => ({ lang: lang === "zh" ? "zh-CN" : lang, dir: "ltr" });
const ours = () => ({ lang: LANG, dir: LANGUAGE.rtl ? "rtl" : "ltr" });

const TYPE = () => ({ narrative: T("叙述性综述"), critical: T("批判性综述"), traditional: T("中医药综述（古籍与现代证据）"), state_of_the_art: T("前沿综述") });
const SCOPE = () => ({ classical_modern: T("古籍与现代文献"), modern: T("现代文献"), classical: T("古籍") });
const STYLE = { vancouver: "Vancouver", apa: "APA 7", harvard: "Harvard", gbt7714: "GB/T 7714" };
const STAGE = () => ({ understand: T("理解问题"), protocol: T("制定检索方案"), discovery: T("检索文献"), screening: T("去重与筛选"), extraction: T("提取证据"),
  integration: T("整合证据"), outline: T("拟定提纲"), writing: T("逐节撰写"), verification: T("独立核验"), assembly: T("汇编成稿") });
const STATUS = () => ({ running: T("进行中"), paused: T("已暂停"), succeeded: T("已完成"), failed: T("未完成"), cancelled: T("已取消"), elsewhere: T("在另一台设备上") });
const GATE = () => ({ R0: T("问题与范围"), R1: T("检索策略"), R2: T("文献真实性"), R3: T("纳入与去重"), R4: T("提取准确性"), R5: T("论断与来源"), R6: T("数据核对"),
  R7: T("引文与参考文献"), R8: T("相互矛盾的证据"), R9: T("全文一致性"), R_table_sync: T("正文、表格与参考文献一致"), R_prisma_math: T("流程图数字核对"),
  R_chrono_order: T("年代顺序"), R_anachronism_safety: T("时代错置与用药安全"), R10: T("可交人工审阅") });
const GATE_STATUS = () => ({ pass: T("通过"), warn: T("提醒"), fail: T("未通过") });

const localTime = (unix) => (unix ? new Date(unix * 1000).toLocaleString(LOCALE, { hour: "2-digit", minute: "2-digit", month: "short", day: "numeric" }) : "");

/** The workspace, into `root`: the review open (S.review.state), or the form and the list.  @param {HTMLElement} root @param {any} S @param {any} ctx */
export function renderReview(root, S, ctx) {
  const r = S.review;
  root.replaceChildren(h("section.review-ws", { "aria-label": T("小道 · 科研综述") },
    header(r, ctx),
    h("div.review-body", list(r, ctx), h("div.review-main", r.state ? reviewView(r.state, r, ctx) : r.open ? elsewhere(r.open, ctx) : form(r, ctx)))));
}

function header(r, ctx) {
  const q = r.quota;
  const allowance = !ctx.accounts() ? h("span.muted", T("科研综述需要登录道乃久账户"))
    : !ctx.signedIn() ? h("button.btn.secondary", { type: "button", on: { click: () => ctx.signIn() } }, T("登录后使用"))
      : !q ? h("span.muted", r.quotaError ? T("无法连接本站，请稍后再试") : "…")
        : !q.enabled ? h("span.muted", T("科研综述暂未开放"))
          : h("span.allow", { title: T("普通用户每 UTC 日可生成一次。") }, h("b", T`今日可用 ${q.remaining}/${q.limit}`), " · ",
            T`重置于 ${localTime(q.reset)}`);
  return h("header.review-head",
    h("div.review-brand", icon("scroll"), h("div", h("h1", T("小道 · 科研综述")), h("p.muted", T("有证据支撑的学术综述：从研究问题到可交作者审阅的稿件")))),
    h("div.review-allow", allowance));
}

function list(r, ctx) {
  const items = r.list || [];
  return h("aside.review-list", { "aria-label": T("我的综述") },
    h("button.btn.secondary.new", { type: "button", on: { click: () => ctx.home() }, class: !r.state && !r.open ? "on" : "" }, icon("plus", "sm"), T("新综述")),
    h("div.review-list-label", T("我的综述")),
    ...items.map((it) => h("button.review-item", { type: "button", class: r.state?.id === it.id || r.open?.id === it.id ? "on" : "", on: { click: () => ctx.open(it.id) } },
      h("span.t", { dir: "auto" }, it.title), h("span.m", `${TYPE()[it.type] || ""} · ${STATUS()[it.status] || it.status}${it.day ? ` · ${it.day}` : ""}`))),
    items.length ? null : h("p.muted.small", T("还没有综述。")));
}

// ------------------------------------------------------------------ a new review
function form(r, ctx) {
  const last = r.last || {};
  const topic = h("textarea", { rows: 3, maxLength: 600, placeholder: T("例如：人工智能驱动的中医药新药发现"), "aria-label": T("研究主题") });
  topic.value = r.draft?.topic || "";
  const select = (label, values, names, value) => {
    const el = h("select", { "aria-label": label }, ...values.map((v) => h("option", { value: String(v), selected: String(v) === String(value) }, names(v))));
    return [el, h("label.field", h("span.lb", label), el)];
  };
  const [type, typeF] = select(T("综述类型"), TYPES, (v) => TYPE()[v], last.type || "narrative");
  const [lang, langF] = select(T("输出语言"), LANGS, (v) => LANG_NAMES[v], last.language || ctx.defaultLanguage());
  const [words, wordsF] = select(T("篇幅"), LENGTHS.filter((n) => n <= (r.quota?.budget?.words || 6000)), (v) => T`${v.toLocaleString(LOCALE)} 词`, last.words || 5000);
  const [scope, scopeF] = select(T("文献范围"), SCOPES, (v) => SCOPE()[v], last.scope || "classical_modern");
  const [style, styleF] = select(T("引文格式"), STYLES, (v) => STYLE[v], last.style || "vancouver");
  const journal = h("input", { type: "text", maxLength: 120, placeholder: "Journal of Ethnopharmacology", "aria-label": T("目标期刊（可选）") });
  journal.value = last.journal || "";
  const memory = h("input", { type: "checkbox", disabled: !ctx.memoryAvailable() });
  const verify = h("input", { type: "checkbox", checked: true, disabled: true });
  const q = r.quota;
  const blocked = !ctx.accounts() || !ctx.signedIn() || !q || !q.enabled || q.remaining <= 0 || r.starting;
  const go = h("button.btn.primary.big", { type: "button", disabled: blocked, on: { click: () => {
    const config = { topic: topic.value, type: type.value, language: lang.value, journal: journal.value, words: Number(words.value), scope: scope.value,
      style: style.value, memory: memory.checked, verification: true };
    if (topic.value.trim().length < 8) return ctx.toast(T("研究主题至少 8 个字"));
    r.draft = { topic: topic.value };
    ctx.start(config);
  } } }, icon("sparkle", "sm"), r.starting ? T("正在申请…") : T("生成科研综述"));
  return h("div.review-form",
    h("label.field.wide", h("span.lb", T("研究主题")), topic),
    h("div.review-grid", typeF, langF, h("label.field", h("span.lb", T("目标期刊（可选）")), journal), wordsF, scopeF, styleF),
    h("label.check", memory, h("span", T("使用小道中与主题相关的研究记忆"), h("small.muted", ` ${T("（只把相关的几条随综述的指令发给你选择的模型服务，不发送到本站）")}`))),
    h("label.check.locked", verify, h("span", T("强制证据核验（不可关闭）"))),
    h("div.review-go", go,
      h("p.muted.small", T("普通用户每 UTC 日可生成一次。"), " ", T`撰写模型：${ctx.model()}`, " ",
        q?.remaining <= 0 && q?.enabled ? h("b", T`今天的次数已用完，将于 ${localTime(q.reset)} 重置。`) : null)),
    h("div.help", h("p", T("小道先理解问题、制定检索方案，再检索 PubMed、Europe PMC、Crossref、OpenAlex 与古籍语料，筛选并提取证据，逐节撰写，最后由独立核验检查每一条引用、数据与论断。")),
      h("p", T("检索还覆盖 Semantic Scholar 与 ClinicalTrials.gov，并追溯纳入文献的参考文献与施引文献；稿件附标准的检索流程图、研究特征表与统计图，行文经一次只改表达、不改内容的润色。")),
      h("p", T("每一条引用都指向一次真实检索返回的文献；未通过核验的句子不进入正文，列在“待解决”中交作者处理。古籍记载是历史与文献证据，不作为现代疗效的证明。")),
      h("p", T("范围综述与系统综述将在其检索与筛选有真实、完整的记录支撑时提供。"))));
}

function elsewhere(item, ctx) {
  return h("div.review-view", h("h2", item.title), h("p.muted", `${TYPE()[item.type] || ""} · ${item.day || ""} · ${STATUS().elsewhere}`),
    h("p", T("这篇综述在另一台设备上生成，稿件保存在那台设备的浏览器中。")),
    h("button.btn.secondary", { type: "button", on: { click: () => ctx.remove(item.id) } }, icon("trash", "sm"), T("从列表中删除")));
}

// ------------------------------------------------------------------ a review
function reviewView(s, r, ctx) {
  const running = ctx.running(s.id);
  const stages = STAGE();
  const status = running ? "running" : s.status;
  const sp = s.spent;
  const head = h("div.review-title",
    h("h2", { dir: "auto" }, s.title || s.config.topic),
    h("p.muted", [TYPE()[s.config.type], LANG_NAMES[s.config.language], T`${s.config.words.toLocaleString(LOCALE)} 词`, STYLE[s.config.style],
      s.config.journal || null].filter(Boolean).join(" · ")),
    h("div.review-actions",
      h("span.badge", { class: `st-${status}` }, STATUS()[status] || status),
      running ? h("button.btn.secondary", { type: "button", on: { click: () => ctx.stop() } }, icon("stop", "sm"), T("停止"))
        : s.status === "paused" || (s.status === "failed" && s.error?.code !== "budget") ? h("button.btn.secondary", { type: "button", on: { click: () => ctx.resume(s.id) } }, icon("play", "sm"), T("继续")) : null,
      running || s.status === "paused" ? h("button.btn.ghost", { type: "button", on: { click: () => { if (confirm(T("取消后今天的次数不会退还。确定取消？"))) ctx.cancel(s.id); } } }, T("取消综述")) : null,
      !running ? exportMenu(s, ctx) : null,
      !running ? h("button.icon-btn", { type: "button", title: T("删除"), "aria-label": T("删除"), on: { click: () => { if (confirm(T("删除这篇综述？（今天的次数不会退还）"))) ctx.remove(s.id); } } }, icon("trash", "sm")) : null));
  const progress = h("ol.review-stages", ...STAGES.map((name, i) => h("li", { class: i < s.stage || s.status === "succeeded" ? "done" : i === s.stage && status === "running" ? "now" : "" },
    h("span.n", String(i + 1)), h("span.t", stages[name]))));
  const spent = h("p.muted.small.review-spent", T`模型 ${sp.model_calls} 次 · 输入 ${sp.input_tokens.toLocaleString(LOCALE)} / 输出 ${sp.output_tokens.toLocaleString(LOCALE)} tokens · 文献检索 ${sp.tool_calls + sp.local_tools} 次 · 候选文献 ${sp.candidates} 条`);
  const error = s.status === "failed" && s.error ? h("div.notice.warn", s.error.code === "budget" ? T("综述用完了它的预算，停在这里：已完成的部分保留，标为未完成。") : T`综述在「${stages[s.error.stage] || s.error.stage}」停下了：${s.error.message}`) : null;
  const tab = r.tab || "manuscript";
  const counts = { evidence: s.order.length, issues: s.issues.length };
  const tabs = h("div.review-tabs", { role: "tablist" }, ...[["manuscript", T("稿件")], ["evidence", T`证据（${counts.evidence}）`], ["log", T("检索记录")], ["gates", T("核验")],
    ["issues", T`待解决（${counts.issues}）`]].map(([k, label]) => h("button.tab", { type: "button", role: "tab", "aria-selected": String(tab === k), class: tab === k ? "on" : "",
    on: { click: () => { r.tab = k; ctx.redraw(); } } }, label)));
  const body = tab === "evidence" ? evidenceTab(s) : tab === "log" ? logTab(s) : tab === "gates" ? gatesTab(s) : tab === "issues" ? issuesTab(s) : manuscriptTab(s, r, ctx);
  return h("div.review-view", head, progress, spent, error, tabs, h("div.review-tab", body));
}

/** A figure's drawing: the flow diagram's own SVG, a chart drawn as a journal prints it (../chart.js), its caption apart. */
function svgOf(f, lang) {
  if (f.flow) return figureSVG(f, lang);
  try { return chartSVG(f.spec, { style: "journal", caption: false, width: "onehalf" }); } catch { return ""; }
}

/** A figure in the manuscript: its drawing, its number and caption under it. */
function figureBlock(f, lang) {
  const svg = svgOf(f, lang);
  return h("figure.ms-figure", svg ? h("img", { src: `data:image/svg+xml;base64,${base64(svg)}`, alt: `${captionHead("figure", f.n, lang)} ${f.caption}` }) : null,
    h("figcaption", h("b", captionHead("figure", f.n, lang)), " ", f.caption));
}

/** A table in the manuscript, as a journal sets it (three rules), its number and caption above it. */
function tableBlock(t, lang) {
  return h("div.ms-table-wrap", h("p.ms-caption", h("b", captionHead("table", t.n, lang)), " ", t.caption),
    h("div.table-wrap", h("table.ms-table", h("thead", h("tr", ...t.head.map((x) => h("th", x)))), h("tbody", ...t.rows.map((row) => h("tr", ...row.map((c) => h("td", c))))))));
}

/** A section's text, its subheadings numbered, and the figures and tables placed after it. */
function sectionBody(m, sec, sub = "h5.ms-sub") {
  return [...parts(sec).map((b) => (b.kind === "heading" ? h(sub, `${b.number} ${b.text}`) : h("p", b.text))),
    ...placed(m, sec.key).map((x) => (x.kind === "table" ? tableBlock(x, m.language) : figureBlock(x, m.language)))];
}

/** The charts' drawings, by figure id, for an export that embeds them. */
function chartsOf(m) {
  return Object.fromEntries(m.figures.filter((f) => f.spec).map((f) => [f.id, svgOf(f, m.language)]).filter(([, svg]) => svg));
}

/** Every figure as a picture for Word (a PNG at 160 mm, 200 dpi), by figure id. */
async function picturesOf(m) {
  const out = {};
  for (const f of m.figures) {
    const svg = svgOf(f, m.language);
    const box = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
    if (!svg || !box) continue;
    try {
      const blob = await pngAtDpi(svg, 160, 200);
      out[f.id] = { png: new Uint8Array(await blob.arrayBuffer()), width: Number(box[1]), height: Number(box[2]) };
    } catch { /* the figure's data stands in for it */ }
  }
  return out;
}

function manuscriptTab(s, r, ctx) {
  if (!s.sections.some((x) => x.text)) return h("p.muted", s.stage < 7 ? T("稿件会在拟定提纲之后逐节出现。") : "…");
  const m = manuscriptOf(s, ctx.model());
  const l = labelsFor(m.language); // the manuscript's own headings and punctuation, as it is exported; the page's around it
  const out = [h("h3.ms-title", m.title)];
  if (m.abstract) out.push(h("p.ms-abstract", h("b", l.abstract + l.stop), m.abstract));
  if (m.keywords.length) out.push(h("p.small.muted", l.keywords + l.colon + m.keywords.join(l.sep)));
  if (m.withheld.length) out.push(h("div.notice", ours(), T`${m.withheld.length} 句未能通过核验，已从正文中移出，列在“待解决”中，由作者处理。`));
  if (!m.release.ok) out.push(h("div.notice.err", ours(), h("p", T("稿件含有不应出现在正文里的内容（证据编号、核验标记、内部标识或指令），改正之前不能导出正文：")),
    h("ul.small", ...m.release.leaks.slice(0, 8).map((x) => h("li", `${x.where} — ${x.kind}: “${x.excerpt}”`)))));
  m.sections.forEach((sec, i) => {
    const raw = s.sections[i];
    const editing = r.editing === raw.key;
    const area = h("textarea.ms-edit", { rows: 12, "aria-label": sec.heading });
    area.value = raw.text;
    out.push(h("section.ms-sec",
      h("div.ms-head", h("h4", `${sec.number}. ${sec.heading}`),
        !ctx.running(s.id) ? (editing
          ? h("span", h("button.btn.secondary.small", { type: "button", on: { click: () => { r.editing = null; ctx.editSection(s.id, raw.key, area.value); } } }, T("保存")),
            h("button.btn.ghost.small", { type: "button", on: { click: () => { r.editing = null; ctx.redraw(); } } }, T("放弃修改")))
          : h("button.icon-btn", { type: "button", title: T("编辑"), "aria-label": T("编辑"), on: { click: () => { r.editing = raw.key; ctx.redraw(); } } }, icon("edit", "sm"))) : null),
      editing ? area : sec.text ? h("div.ms-text", ...sectionBody(m, sec)) : h("p.muted", "…")));
  });
  if (m.references.length) out.push(h("h4", l.references), h("ol.ms-refs", { class: s.config.style === "vancouver" || s.config.style === "gbt7714" ? "" : "plain" },
    ...m.references.map((x) => h("li", x.text))));
  if (s.status === "succeeded") out.push(h("div.ms-disclosure", ...m.disclosure.map((t) => h("p.small.muted", t))));
  return h("article.ms", own(m.language), ...out);
}

function evidenceTab(s) {
  if (!s.order.length) return h("p.muted", T("检索之后，这里列出找到的每一条文献和它的去向。"));
  const decision = (id) => s.screening[id]?.decision === "include" ? T("纳入") : s.screening[id]?.decision === "exclude" ? T("排除") : "—";
  const link = (r) => r.source_locations.find((l) => l.url)?.url || null;
  return h("div.table-wrap", h("table.review-table",
    h("thead", h("tr", ...[T("编号"), T("去向"), T("标题"), T("年份"), T("设计"), T("样本"), T("核验")].map((x) => h("th", x)))),
    h("tbody", ...s.order.map((id) => {
      const r = s.evidence[id];
      const badges = [r.metadata_verified ? T("元数据已核对") : null, r.full_text_access ? T("已读全文") : r.source_type !== "classical_text" ? T("仅摘要") : null,
        r.retraction_status === "retracted" ? T("已撤稿") : null].filter(Boolean).join(" · ");
      const url = link(r);
      return h("tr", { class: s.screening[id]?.decision === "include" ? "in" : "out" },
        h("td", id), h("td", { title: s.screening[id]?.reason || "" }, decision(id)),
        h("td", { dir: "auto" }, url ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, r.title || "—") : r.title || "—",
          r.key_findings.length ? h("ul.small", ...r.key_findings.map((f) => h("li", `“${f.quote}”`,
            f.match === "approximate" ? h("span.badge", T("近似引文：与原文仅空格不同，待人工核对")) : null))) : null),
        h("td", r.publication_year ?? r.dynasty ?? "—"), h("td", r.study_design || "—"), h("td", r.sample_size ?? "—"), h("td.small", badges));
    }))));
}

function logTab(s) {
  const included = Object.values(s.screening).filter((x) => x.decision === "include").length;
  const excluded = Object.values(s.screening).filter((x) => x.decision === "exclude").length;
  return h("div",
    h("p", T`检得 ${s.searches.reduce((a, x) => a + x.count, 0)} 条 · 去重后 ${s.order.length} 条 · 排除 ${excluded} 条 · 纳入 ${included} 条`),
    h("div.table-wrap", h("table.review-table", h("thead", h("tr", ...[T("数据库"), T("检索式"), T("结果"), T("状态")].map((x) => h("th", x)))),
      h("tbody", ...s.searches.map((x) => h("tr", h("td", x.source), h("td.mono.small", x.query), h("td", String(x.count)), h("td", x.status === "ok" ? "✓" : x.status)))))),
    s.protocol ? h("div.small",
      h("p", h("b", T("纳入标准") + T("：")), s.protocol.inclusion.join(T("；"))),
      h("p", h("b", T("排除标准") + T("：")), s.protocol.exclusion.join(T("；")))) : null);
}

function gatesTab(s) {
  if (!Object.keys(s.gates).length) return h("p.muted", T("核验在撰写之后进行。"));
  const names = GATE();
  const st = GATE_STATUS();
  const label = (g) => (g.startsWith("R_") ? names[g] : `${g} ${names[g]}`);
  const release = s.release ? h("li", { class: `g-${s.release.ok ? "pass" : "fail"}` }, h("b", T("发布检查")), h("span.badge", st[s.release.ok ? "pass" : "fail"]),
    s.release.leaks.length ? h("ul.small", ...s.release.leaks.slice(0, 8).map((x) => h("li", `${x.where} — ${x.kind}: “${x.excerpt}”`))) : null) : null;
  return h("ul.review-gates", ...GATES.map((g) => {
    const r = s.gates[g];
    if (!r) return null;
    return h("li", { class: `g-${r.status}` }, h("b", label(g)), h("span.badge", st[r.status]), r.problems.length ? h("ul.small", ...r.problems.slice(0, 8).map((p) => h("li", p))) : null);
  }), release);
}

function issuesTab(s) {
  if (!s.issues.length) return h("p.muted", T("没有待解决的问题。"));
  return h("ul.review-issues", ...s.issues.map((i) => h("li", { class: `sev-${i.severity}` }, h("b", i.gate), " ", i.message)));
}

// ------------------------------------------------------------------ exports
function save(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function exportMenu(s, ctx) {
  if (!s.sections.some((x) => x.text) && !s.order.length) return null;
  const m = () => manuscriptOf(s, ctx.model());
  const title = s.title || s.config.topic;
  // the release gate: a manuscript holding what is not its own (an evidence id, a verification mark, an instruction) is not exported
  const released = (fn) => () => { const x = m(); if (!x.release.ok) { ctx.toast(T("稿件没有通过发布检查，改正之前不能导出正文。"), "err", 6000); return; } return fn(x); };
  const kinds = [
    ["Markdown", released((x) => save(fileName(title, "md"), markdown(x, s, chartsOf(x)), "text/markdown;charset=utf-8"))],
    ["Word", released(async (x) => save(fileName(title, "docx"), docx(x, s, await picturesOf(x)), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"))],
    [T("PDF（打印）"), released((x) => printReview(x, s))],
    ["BibTeX", () => save(fileName(title, "bib"), bibtex(referencesOf(m(), s)), "application/x-bibtex;charset=utf-8")],
    ["RIS", () => save(fileName(title, "ris"), ris(referencesOf(m(), s)), "application/x-research-info-systems;charset=utf-8")],
    [T("Excel（证据表）"), () => save(fileName(`${title} evidence`, "xlsx"), xlsx(evidenceRows(s)), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")],
    // the audit's record, apart from the manuscript: the gates, the sentences withheld and why, what is left to resolve
    [T("核验报告（Markdown）"), () => save(fileName(`${title} verification`, "md"), verificationReport(m(), s), "text/markdown;charset=utf-8")],
  ];
  const pick = h("select.review-export", { "aria-label": T("导出"), on: { change: (e) => { const k = kinds[Number(e.target.value)]; e.target.value = ""; if (k) k[1](); } } },
    h("option", { value: "", selected: true }, T("导出…")), ...kinds.map(([label], i) => h("option", { value: String(i) }, label)));
  return pick;
}

/** The manuscript printed (or saved as PDF by the browser's print): this page, showing it alone, in its own language. */
function printReview(m, s) {
  const l = labelsFor(m.language);
  const numbered = s.config.style === "vancouver" || s.config.style === "gbt7714";
  const holder = h("div#review-print", h("article.review-print", own(m.language),
    h("h1", m.title), h("p", h("b", l.abstract + l.stop), m.abstract), h("p", h("b", l.keywords + l.colon), m.keywords.join(l.sep)),
    ...m.sections.flatMap((x) => [h("h2", `${x.number}. ${x.heading}`), ...sectionBody(m, x, "h3")]),
    h("h2", l.references), h(numbered ? "ol.refs" : "ul.refs.plain", ...m.references.map((x) => h("li", x.text))),
    h("h2", l.disclosure), ...m.disclosure.map((t) => h("p.note", t))));
  document.body.append(holder);
  document.body.classList.add("printing-review");
  const done = () => { document.body.classList.remove("printing-review"); holder.remove(); removeEventListener("afterprint", done); };
  addEventListener("afterprint", done);
  setTimeout(() => { window.print(); setTimeout(done, 1000); }, 50);
}
