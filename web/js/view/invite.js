// 邀请好友: the person's invitation link — its QR code for a friend's phone to scan, the link to copy or share —, the
// rule it follows and what it has brought (questions.js; docs/adr/0049-questions-a-day-and-invitations.md,
// docs/adr/0050-lasting-invitation-questions-and-qr.md).  Opened from the line by the composer, the notice when the
// day's questions are spent, the side panel and 设置 → 账户.

import { AGENT } from "../brand.js";
import { questions, onChange, refresh, ruleText } from "../questions.js";
import { qrCard, qrModules, qrSvg } from "../qr.js";
import { copyText, downloadBlob, h, icon, replace, toast } from "../util.js";
import { T } from "../i18n.js";

/** The invitation's dialog.  The state is read again as it opens, so that its counts are this moment's; what changes
 * while it is open (the rule, the counts, the link) is drawn again in place, the buttons kept as they are.  The QR code
 * is made here, in the page (qr.js); where it cannot be (the encoder did not load), the dialog is the link alone. */
export function openInvite() {
  if (!questions.state?.link) return;
  const dlg = document.body.appendChild(h("dialog", { "aria-label": T("邀请好友") }));
  let stop = () => {};
  const close = () => { stop(); dlg.close(); dlg.remove(); };
  dlg.oncancel = (e) => { e.preventDefault(); close(); };
  dlg.onclick = (e) => { if (e.target === dlg) close(); };

  const field = h("input.invite-url", { type: "text", readOnly: true, value: questions.state.link, "aria-label": T("邀请链接"), dir: "ltr" });
  field.addEventListener("focus", () => field.select());
  const copy = h("button.btn", { type: "button", on: { click: async () => {
    const ok = await copyText(field.value);
    if (!ok) field.select();
    toast(ok ? T("已复制") : T("复制失败"));
  } } }, icon("copy", "sm"), T("复制"));
  // the system's own sheet, where the browser has one (phones, mostly)
  const share = typeof navigator.share === "function"
    ? h("button.btn.secondary", { type: "button", on: { click: () => {
      navigator.share({ title: AGENT, text: T("一起用道乃久读中医古籍：每一条引文都可逐字核对。"), url: field.value }).catch(() => { /* closed */ });
    } } }, icon("external", "sm"), T("分享"))
    : null;
  const rule = h("p");
  const stats = h("div.invite-stats", { role: "status" });

  // the QR code of the link: a friend scans it with their phone's camera and lands on the link, to register there.  What
  // is saved or shared is a card (qr.js: qrCard) — the site's name and slogan, the code, what scanning it brings —, made
  // as soon as the code is, so that sharing it is the click's own act (a phone's share sheet opens only on one)
  /** @type {{ link: string, modules: boolean[][], card: File | null } | null} */
  let code = null;
  const picture = h("div.invite-qr-code");
  const SHARE_TEXT = T("一起用道乃久读中医古籍：每一条引文都可逐字核对。");
  const save = h("button.btn.secondary", { type: "button", disabled: true, on: { click: () => {
    if (code?.card) downloadBlob(code.card.name, code.card);
    else toast(T("保存失败"), "err");
  } } }, icon("download", "sm"), T("保存二维码"));
  // where the browser can share a picture (phones, mostly): the card itself, to a chat or a feed
  const sample = typeof File === "function" ? new File([new Uint8Array(1)], "qr.png", { type: "image/png" }) : null;
  const canShareFiles = Boolean(sample && typeof navigator.canShare === "function" && navigator.canShare({ files: [sample] }));
  const shareCard = canShareFiles
    ? h("button.btn.secondary", { type: "button", disabled: true, on: { click: () => {
      if (!code?.card) return;
      navigator.share({ files: [code.card], title: AGENT, text: `${SHARE_TEXT} ${code.link}` }).catch(() => { /* closed */ });
    } } }, icon("external", "sm"), T("分享图片"))
    : null;
  const qr = h("figure.invite-qr", { hidden: true }, picture,
    h("figcaption", h("span", T("朋友用手机扫一扫这个二维码，即可打开你的邀请链接注册。")), h("div.invite-qr-actions", save, shareCard)));
  const drawCode = async (/** @type {string} */ link) => {
    if (code?.link === link) return;
    try {
      const modules = await qrModules(link);
      if (questions.state?.link !== link || !dlg.isConnected) return; // another link meanwhile, or closed
      code = { link, modules, card: null };
      replace(picture, qrSvg(modules, T("邀请链接的二维码")));
      qr.hidden = false;
      const s = questions.state;
      const blob = await qrCard(modules, {
        headline: T("一起用道乃久读中医古籍"), subline: T("每一条引文都可逐字核对"),
        offer: T`扫码注册，即得 ${s?.welcome ?? 10} 次额外提问，永不过期`, host: new URL(link).host,
        logo: new URL("assets/logo.svg", document.baseURI).href,
      });
      if (code?.link !== link) return;
      code.card = new File([blob], `taochronos-invite-${s?.code || "qr"}.png`, { type: "image/png" });
      save.disabled = false;
      if (shareCard) shareCard.disabled = false;
    } catch (err) {
      console.error("qr", err);
      if (!code?.modules) qr.hidden = true; // no code: the link alone; a code but no card: nothing to save
    }
  };

  const draw = () => {
    const s = questions.state;
    if (!s?.link) return close(); // the site no longer counts (or the person signed out meanwhile)
    if (field.value !== s.link) field.value = s.link;
    drawCode(s.link);
    rule.textContent = ruleText(s);
    replace(stats,
      h("div", T`已邀请 ${s.invited} 位新朋友。`),
      s.unlimited ? h("div", T("你的账户提问不限次数。"))
        : (s.bonus || 0) > 0 ? h("div", T`额外提问还剩 ${s.bonus_left} 次（共 ${s.bonus} 次），永不过期。`) : null);
  };
  dlg.append(h("div.modal.invite", { role: "document" },
    h("div.modal-head", icon("gift"), h("h2", T("邀请好友")),
      h("button.icon-btn", { type: "button", "aria-label": T("关闭"), on: { click: close } }, icon("x"))),
    h("div.invite-body", rule, qr, h("div.invite-link", field, copy, share), stats),
    h("div.modal-foot", h("button.btn.secondary", { type: "button", on: { click: close } }, T("关闭")))));
  draw();
  stop = onChange(() => { if (dlg.isConnected) draw(); });
  dlg.showModal();
  copy.focus();
  refresh();
}
