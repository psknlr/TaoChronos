// 邀请好友: the person's invitation link, to copy or share, the rule it follows and what it has brought this month
// (questions.js; docs/adr/0049-questions-a-day-and-invitations.md).  Opened from the line by the composer, the notice
// when the day's questions are spent, the side panel and 设置 → 账户.

import { AGENT } from "../brand.js";
import { questions, onChange, refresh, ruleText } from "../questions.js";
import { untilText } from "../pause.js";
import { copyText, h, icon, replace, toast } from "../util.js";
import { T } from "../i18n.js";

/** The invitation's dialog.  The state is read again as it opens, so that its counts are this moment's; what changes
 * while it is open (the rule, the counts) is drawn again in place, the link and its buttons kept as they are. */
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
  const draw = () => {
    const s = questions.state;
    if (!s?.link) return close(); // the site no longer counts (or the person signed out meanwhile)
    if (field.value !== s.link) field.value = s.link;
    rule.textContent = ruleText(s);
    replace(stats,
      h("div", T`本月已邀请 ${s.invited} 位新朋友，累计 ${s.invited_total} 位。`),
      s.unlimited ? h("div", T("你的账户提问不限次数。"))
        : (s.bonus || 0) > 0 ? h("div", T`本月邀请奖励还剩 ${s.bonus_left} 次（共 ${s.bonus} 次），${untilText(s.month_ends)} 清零。`) : null);
  };
  dlg.append(h("div.modal.invite", { role: "document" },
    h("div.modal-head", icon("gift"), h("h2", T("邀请好友")),
      h("button.icon-btn", { type: "button", "aria-label": T("关闭"), on: { click: close } }, icon("x"))),
    h("div.invite-body", rule, h("div.invite-link", field, copy, share), stats),
    h("div.modal-foot", h("button.btn.secondary", { type: "button", on: { click: close } }, T("关闭")))));
  draw();
  stop = onChange(() => { if (dlg.isConnected) draw(); });
  dlg.showModal();
  copy.focus();
  refresh();
}
