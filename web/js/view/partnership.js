// Research enquiries on the hosted chat page. The card is the original WeChat image.
// Only an explicit open loads it. A failed counter must never prevent contact.
import { account, api } from "../account.js";
import { T } from "../i18n.js";
import { copyText, downloadBlob, h, icon, replace } from "../util.js";

const CONTACT_EMAIL = "21110860035@m.fudan.edu.cn";
const CARD = "assets/research-wechat.png";
const ENDPOINT = "/api/partnership";
let receipt = "";

function identity() {
  if (account.me) return { user: account.me.user };
  // This receipt lasts for this tab only. Storage-disabled browsers can still use the dialog.
  const key = "tc.partnership";
  if (!receipt) {
    try { receipt = sessionStorage.getItem(key) || ""; } catch { /* private window */ }
    if (!/^[0-9a-f]{32}$/.test(receipt)) {
      receipt = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
      try { sessionStorage.setItem(key, receipt); } catch { /* memory only */ }
    }
  }
  return { guest: receipt };
}

export function partnershipEntry() {
  if (globalThis.location?.hostname !== "chat.impf.ai") return null;
  return h("div.partner-links", { role: "group", "aria-label": T("联系方式") },
    h("a.partner-email", { href: `mailto:${CONTACT_EMAIL}`, "aria-label": `${T("邮箱")} ${CONTACT_EMAIL}` },
      icon("mail"), h("bdi", { dir: "ltr" }, CONTACT_EMAIL)),
    h("button.partner-entry", { type: "button", "aria-haspopup": "dialog", on: { click: openCard } },
      icon("qr"), T("科研业务合作"), h("span", "WeChat"), icon("chev", "sm")),
    account.state === "in" && account.me?.partnership_access === true ? h("button.partner-stats-entry", { type: "button", "aria-haspopup": "dialog", on: { click: openStats } },
      icon("chart", "sm"), T("合作统计")) : null);
}

function dialog(title, ...parts) {
  const dlg = h("dialog.partner-dialog", { "aria-label": title });
  const close = () => dlg.close();
  dlg.append(h("section.partner-panel",
    h("header", h("h2", title), h("button.icon-btn", { type: "button", "aria-label": T("关闭"), on: { click: close } }, icon("x"))),
    ...parts));
  document.body.append(dlg);
  dlg.onclose = () => dlg.remove();
  dlg.onclick = (event) => { if (event.target === dlg) close(); };
  dlg.showModal();
  return dlg;
}

function openCard() {
  const who = identity();
  const note = h("div.partner-note", { role: "status" });
  const code = h("bdi", { dir: "ltr" });
  const copy = h("button.partner-code", { type: "button", title: T("复制备注码"), "aria-describedby": "partner-copy-hint", on: { click: async () => {
    note.textContent = await copyText(code.textContent) ? T("已复制") : T("复制失败");
  } } }, code, icon("copy", "sm"));
  const remark = h("div.partner-remark", { hidden: true }, T("微信扫码添加好友，申请时请备注"), copy,
    h("span.sr-only#partner-copy-hint", T("复制备注码")));
  const save = h("button.btn.secondary", { type: "button", disabled: true, on: { click: async () => {
    save.disabled = true;
    try {
      const r = await fetch(CARD, { cache: "force-cache" });
      if (!r.ok || !r.headers.get("Content-Type")?.startsWith("image/png")) throw new Error("image");
      const blob = await r.blob();
      if (dlg.open) downloadBlob("TaoChronos-WeChat.png", blob);
    } catch {
      note.textContent = T("保存失败");
    } finally { save.disabled = false; }
  } } }, icon("download", "sm"), T("保存二维码"));
  const report = h("button.btn", { type: "button", disabled: true, on: { click: () => send("report") } }, T("已发送好友申请"));
  const retry = h("button.btn.secondary", { type: "button", hidden: true, on: { click: () => {
    if (!img.naturalWidth) img.src = CARD;
    else send("view");
    retry.hidden = true;
  } } }, T("重试"));
  const img = h("img.partner-card", { alt: T("科研业务合作") + " · WeChat", width: 820, height: 1229 });
  const dlg = dialog(T("科研业务合作"), img, remark, h("div.partner-actions", save, report, retry), note,
    h("p", T("查看和申请按账户或访客会话去重。"), " ", T("请勿发送患者隐私信息。")));
  img.onload = () => { save.disabled = false; if (dlg.open) send("view"); };
  img.onerror = () => { note.textContent = T("二维码加载失败，请重试。"); retry.hidden = false; };
  img.src = CARD;

  async function send(action) {
    report.disabled = true;
    note.textContent = T("加载中");
    const r = await api("POST", ENDPOINT, { action, ...who, code: code.textContent });
    if (!dlg.open) return;
    if (!r.ok || !r.code) {
      note.textContent = T("无法记录，请重试。");
      retry.hidden = action !== "view";
      report.disabled = action === "view";
      return;
    }
    code.textContent = r.code;
    remark.hidden = false;
    note.textContent = r.reported ? T("已记录申请，待微信核实") : "";
    report.disabled = Boolean(r.reported);
  }
}

function openStats() {
  const who = identity();
  const table = h("table");
  const note = h("div.partner-note", { role: "status" });
  const input = h("input.signin-input", { placeholder: "TC-XXXXXX", maxLength: 12, autocomplete: "off", dir: "ltr",
    spellcheck: false, "aria-label": T("输入微信申请中的备注码") });
  const action = (op, label, secondary = true) => h(secondary ? "button.btn.secondary" : "button.btn",
    { type: "button", on: { click: () => run(op) } }, label);
  const dlg = dialog(T("合作统计"), table, h("p", T("按备注码去重，今日按北京时间统计。")),
    h("label.signin-field", T("输入微信申请中的备注码"), input),
    h("p", T("仅在微信通过好友申请后核实。")),
    h("div.partner-actions", action("verify", T("核实添加"), false), action("undo", T("撤销核实")), action("stats", T("刷新"))), note);
  run("stats");

  async function run(op) {
    let code = input.value.trim().toUpperCase();
    if (op !== "stats") {
      if (/^[2-9A-HJ-NP-Z]{6}$/.test(code)) code = "TC-" + code;
      if (!/^TC-[2-9A-HJ-NP-Z]{6}$/.test(code)) {
        note.textContent = T("备注码不存在，请核对。");
        input.focus();
        return;
      }
    }
    const controls = dlg.querySelectorAll(".partner-actions button, input");
    controls.forEach((el) => { el.disabled = true; });
    note.textContent = T("加载中");
    const r = await api("POST", ENDPOINT, { action: op, ...who, code: op === "stats" ? "" : code });
    if (!dlg.open) return;
    controls.forEach((el) => { el.disabled = false; });
    if (!r.ok || !r.total || !r.today) {
      replace(table);
      note.textContent = r.error === "unknown_code" ? T("备注码不存在，请核对。")
        : [401, 403, 409].includes(r.status) ? T("请先重新登录。") : T("无法记录，请重试。");
      return;
    }
    const row = (label, key) => h("tr", h("th", { scope: "row" }, label), h("td", null, r.today[key]), h("td", null, r.total[key]));
    replace(table, h("thead", h("tr", h("th", "WeChat"), h("th", T("今日")), h("th", T("累计")))),
      h("tbody", row(T("查看二维码"), "views"), row(T("自报申请"), "reports"), row(T("已核实好友"), "verified")));
    note.textContent = op === "stats" ? "" : code + " · " + T("记录已更新。");
    if (op !== "stats") input.value = "";
  }
}
