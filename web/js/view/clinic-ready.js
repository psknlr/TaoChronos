// TaoClin's readiness for a clinic (docs/clinic-operations.md): what a site checks before a session of real (de-identified)
// consultations, and again whenever something changed — this browser's database and whether it keeps it, a secure
// connection, the tables within their review dates, the institution's approved model answering (a synthetic request, no
// case in it), the classical corpus searchable in this browser, the storage left, and the last backup.  Each check says
// what it found and what to do; none of them blocks the workspace, which works by hand without a model or the corpus.
// The last result is kept in this browser.  And the backup: every encounter of this browser in one file, and restored.

import { download, h, icon, storage } from "../util.js";
import { T } from "../i18n.js";
import { REVIEW_BY } from "../clinic/knowledge.js";
import { UNIVERSAL_REVIEW_BY } from "../clinic/universal.js";
import { SPECIALTY_REVIEW_BY } from "../clinic/specialty.js";
import { backupJSON, readBackup } from "../clinic/exports.js";
import { askClinicalModel, clinicalProvider } from "../clinic-model.js";
import { fill, when } from "../clinic/labels.js";
import * as store from "../clinic/store.js";

// each person's own, as their encounters and their approval of a model are (store.js, clinic-model.js)
const READY = (/** @type {any} */ ctx) => `tc.clinic.ready.${ctx.user?.() || "-"}`;
const BACKUP = (/** @type {any} */ ctx) => `tc.clinic.backup.${ctx.user?.() || "-"}`;
const DAY = 86_400_000;

/** @typedef {{ id: string, status: "ok" | "warn" | "fail", detail: string }} Check */

/** A promise that gives up after `ms`.  @template T @param {Promise<T>} p @param {number} ms @returns {Promise<T>} */
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);

/**
 * The checks, run now (the person asked: persistent storage may be requested only on a gesture).
 * @param {any} ctx the clinic's context (app.js: settings, user, corpus) @returns {Promise<Check[]>}
 */
export async function runChecks(ctx) {
  /** @type {Check[]} */
  const out = [];
  const today = new Date().toISOString().slice(0, 10);
  // this browser's database, and whether the browser may clear it under pressure
  out.push(await store.lasting().then((ok) => ({ id: "database", status: ok ? "ok" : "fail", detail: ok ? "" : T("此浏览器无法长期保存（隐私模式？）：关闭页面后病例将丢失。") }),
    () => ({ id: "database", status: /** @type {const} */ ("fail"), detail: T("此浏览器无法长期保存（隐私模式？）：关闭页面后病例将丢失。") })));
  let persisted = false;
  try { persisted = Boolean(await navigator.storage?.persisted?.()) || Boolean(await navigator.storage?.persist?.()); } catch { /* not offered */ }
  out.push({ id: "persist", status: persisted ? "ok" : "warn", detail: persisted ? "" : T("浏览器可能在空间紧张时清除本地数据：请定期备份，或在浏览器设置中允许本站持久存储。") });
  // a secure connection (or this machine)
  const secure = location.protocol === "https:" || ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  out.push({ id: "https", status: secure ? "ok" : "fail", detail: secure ? "" : T("页面不是通过 HTTPS 打开：不要在此处理病例。") });
  // the tables within their review dates
  const lapsed = [["knee", REVIEW_BY], ["universal", UNIVERSAL_REVIEW_BY], ["specialty", SPECIALTY_REVIEW_BY]].filter(([, d]) => today > d);
  out.push({ id: "tables", status: lapsed.length ? "fail" : "ok",
    detail: lapsed.length ? fill(T("已过复核期：{0}。须重新核对来源后再用。"), lapsed.map(([k, d]) => `${k} (${d})`).join(", "))
      : fill(T("最早的复核期：{0}"), [REVIEW_BY, UNIVERSAL_REVIEW_BY, SPECIALTY_REVIEW_BY].sort()[0]) });
  // the clinic's model (an approved one, else the site's own Tao-R1): a synthetic request, with no case in it — of the
  // site's own model, one of the person's questions of the day
  const settings = ctx.settings?.(), user = ctx.user?.() ?? null;
  const p = settings ? clinicalProvider(settings, user) : null;
  if (!p) out.push({ id: "model", status: "warn", detail: T("AI 助手不可用（登录后自动使用 Tao-R1，或启用机构批准的模型）：其余功能正常。") });
  else {
    const t0 = performance.now();
    try {
      const headers = p.site ? await ctx.relayHeaders?.(`ready_${Date.now().toString(36)}`) : undefined;
      const r = await within(askClinicalModel({ settings, user, system: "Reply with exactly: {\"ok\":true}", text: "Readiness check of a clinical decision-support page. Synthetic: no patient data.", headers }), 90_000);
      const ms = Math.round(performance.now() - t0);
      out.push({ id: "model", status: r.text.trim() ? (ms > 30_000 ? "warn" : "ok") : "fail",
        detail: `${r.label} · ${r.model} · ${r.host} · ${fill(T("{0} 秒"), (ms / 1000).toFixed(1))}${ms > 30_000 ? ` · ${T("回答很慢：问诊中每一步都要等这么久。")}` : ""}` });
    } catch (err) {
      out.push({ id: "model", status: "fail", detail: fill(T("AI 助手没有回答：{0}"), String(/** @type {any} */ (err)?.message || err).slice(0, 160)) });
    }
  }
  // the classical corpus, searched in this browser (its first load may take a while)
  if (typeof ctx.corpus !== "function") out.push({ id: "corpus", status: "warn", detail: T("古籍检索不可用（需要本浏览器中的运行环境）：助手将不引用古籍。") });
  else {
    const t0 = performance.now();
    try {
      const r = await within(ctx.corpus("classics.search", { query: "頭痛", k: 1 }), 240_000);
      const n = Array.isArray(r?.hits) ? r.hits.length : 0;
      out.push({ id: "corpus", status: n ? "ok" : "warn", detail: n ? fill(T("{0} 秒"), ((performance.now() - t0) / 1000).toFixed(1)) : T("检索没有结果。") });
    } catch {
      out.push({ id: "corpus", status: "warn", detail: T("古籍检索不可用（需要本浏览器中的运行环境）：助手将不引用古籍。") });
    }
  }
  // the storage left
  try {
    const e = await navigator.storage?.estimate?.();
    const used = e && e.quota ? e.usage / e.quota : 0;
    out.push({ id: "space", status: used > 0.8 ? "warn" : "ok", detail: e?.quota ? fill(T("已用 {0}%"), Math.round(used * 100)) : "" });
  } catch { /* not offered */ }
  // the last backup
  const last = Number(storage.get(BACKUP(ctx), 0)) || 0;
  out.push({ id: "backup", status: last && Date.now() - last < 30 * DAY ? "ok" : "warn",
    detail: last ? fill(T("上次备份：{0}"), when(last)) : T("还没有备份：请导出全部病例，保存到本机以外的安全位置。") });
  storage.set(READY(ctx), { at: Date.now(), checks: out });
  return out;
}

const NAMES = () => ({ database: T("本浏览器数据库"), persist: T("长期保存"), https: T("安全连接（HTTPS）"), tables: T("知识表复核期"), model: T("AI 助手的模型"),
  corpus: T("古籍检索（本浏览器）"), space: T("存储空间"), backup: T("备份") });

/**
 * The readiness card of the workspace's start: the last result, and the checks run again on a click.
 * @param {any} c S.clinic @param {any} ctx
 */
export function readyCard(c, ctx) {
  const mine = ctx.user?.() || "-";
  const last = (c.ready?.owner === mine ? c.ready : null) || storage.get(READY(ctx), null);
  const names = NAMES();
  const mark = (/** @type {string} */ st) => icon(st === "ok" ? "check" : st === "warn" ? "info" : "warn", "sm"); // one icon a row: a node is in one place
  return h("article.clinic-card.ready",
    h("h2", icon("shield", "sm"), T("上线前检查")),
    h("p", T("在用于真实（已去标识）病例之前，以及环境有变化时，检查本浏览器、模型、古籍检索与备份。")),
    last?.checks?.length ? h("ul.cg-ready", ...last.checks.map((/** @type {Check} */ x) => h("li", { class: `st-${x.status}` }, mark(x.status), " ", h("b", names[x.id] || x.id),
      x.detail ? h("small.muted", ` — ${x.detail}`) : null))) : null,
    last?.at ? h("p.small.muted", fill(T("检查于 {0}"), when(last.at))) : null,
    h("button.btn.secondary", { type: "button", "data-k": "ready-run", disabled: Boolean(c.checking), on: { click: async () => {
      c.checking = true;
      ctx.redraw();
      try { c.ready = { owner: mine, at: Date.now(), checks: await runChecks(ctx) }; } finally { c.checking = false; ctx.redraw(); }
    } } }, c.checking ? T("正在检查…") : T("开始检查")));
}

/**
 * The backup card: every encounter of this browser in one file; restored from one (an encounter this browser already
 * holds is left as it is).
 * @param {any} c S.clinic @param {any} ctx @param {(list: any[]) => Promise<number>} restore keeps the restored ones, saying how many it kept (view/clinic.js)
 */
export function backupCard(c, ctx, restore) {
  const last = Number(storage.get(BACKUP(ctx), 0)) || 0;
  return h("article.clinic-card.backup",
    h("h2", icon("download", "sm"), T("备份与恢复")),
    h("p", T("把本浏览器中的全部病例导出为一个文件，保存到本机以外的安全位置；换电脑或清除浏览器数据后可从中恢复。")),
    h("p.small.muted", last ? fill(T("上次备份：{0}"), when(last)) : T("还没有备份：请导出全部病例，保存到本机以外的安全位置。")),
    h("div.row",
      h("button.btn.secondary", { type: "button", "data-k": "backup-all", disabled: !c.list.length, on: { click: () => {
        const { text, left } = backupJSON(c.list, Date.now());
        download(`taoclin-backup-${new Date().toISOString().slice(0, 10)}.json`, text, "application/json");
        // a backup that left cases out is not the backup of every case
        if (left.length) ctx.toast(fill(T("{0} 个病例含有身份信息，未导出"), left.length), "err", 6000);
        else storage.set(BACKUP(ctx), Date.now());
        ctx.redraw();
      } } }, icon("download", "sm"), fill(T("导出全部病例（{0}）"), c.list.length)),
      h("label.btn.secondary.file", icon("upload", "sm"), h("span", T("从备份恢复")),
        h("input", { type: "file", accept: ".json,application/json", "data-k": "backup-restore", on: { change: async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const r = readBackup(await file.text(), new Set(c.list.map((x) => x.id)), Date.now());
          if (r.problem) { ctx.toast(T("不是本工作区的备份文件"), "err", 5000); return; }
          const saved = await restore(r.restored);
          ctx.toast(fill(T("已恢复 {0} 个病例；已有 {1} 个保持不变；{2} 个无效或含身份信息，未恢复"), saved, r.kept, r.refused + r.restored.length - saved), "", 7000);
        } } }))));
}
