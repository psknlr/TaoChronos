// @ts-check
// 登录与注册 — the screen a site with accounts shows before anything else, until its reader is signed in
// (docs/adr/0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md): the account's own steps, as the console
// takes them (account.js) —
//
//   sign in     with the address and the password; or by a code sent to the address; or with a passkey.  An account a
//               passkey guards asks, after a password or a code, for a recovery code (the console's rule)
//   register    the address, its code, then a password: the account is made and signed in, the console's account too
//   forgotten   a code sent to the address, then a new password (every other signed-in browser signed out)
//
// Turnstile stands before each step that sends mail or tries a password, as on the console.  What a refusal says is
// the console's word for it, told here in the page's language.

import * as acct from "../account.js";
import { account } from "../account.js";
import { LANG, T } from "../i18n.js";
import { partnershipEntry } from "./partnership.js";
import { h, replace } from "../util.js";

/** What the console's words for a refusal mean, in the page's language. */
const WORDS = {
  email: () => T("邮箱地址的格式不对。"),
  turnstile: () => T("人机验证没有通过，请稍候重试。"),
  password: () => T("邮箱或密码不对。"),
  attempts: () => T("密码错误的次数太多：一小时内不能再用密码登录。可以改用邮箱验证码登录。"),
  network: () => T("这个网络的请求太频繁，请稍后再试。"),
  address: () => T("发往这个邮箱的邮件太多，请稍后再试。"),
  service: () => T("今天的验证邮件已发完，请明天再试。"),
  cooldown: () => T("刚刚发过验证码，请稍等再重新发送。"),
  sends: () => T("这次验证发的邮件已经够多了，请重新开始。"),
  code: () => T("验证码不对。"),
  expired: () => T("验证码已过期，请重新发送。"),
  flow: () => T("这次验证已失效，请重新开始。"),
  grant: () => T("这一步已失效，请重新开始。"),
  closed: () => T("暂未开放注册。"),
  taken: () => T("这个邮箱已有账户，请直接登录。"),
  recovery: () => T("恢复码不对。"),
  password_short: () => T("密码至少 15 个字符：一句好记的话就很好，汉字也可以。"),
  password_long: () => T("密码最多 128 个字符。"),
  password_repeated: () => T("密码不能只是同一个字符重复。"),
  password_characters: () => T("密码里不能有控制字符。"),
  password_address: () => T("密码不能是邮箱地址。"),
  password_breached: () => T("这个密码出现在公开泄露的密码里，请换一个。"),
  current: () => T("当前密码不对。"),
  fresh: () => T("为了账户安全，请输入当前密码；还没有密码的，请先退出并用邮箱验证码重新登录，十分钟内即可设置。"),
  stepup: () => T("这个账户有通行密钥：请在控制台 console.impf.ai 用通行密钥确认后修改密码。"),
  no_passkey: () => T("请先重新登录。"),
  passkey_unknown: () => T("这个通行密钥不属于任何账户。"),
  passkey_user: () => T("这个通行密钥不属于任何账户。"),
  challenge: () => T("这次通行密钥验证已失效，请重试。"),
  cancelled: () => T("已取消。"),
  session: () => T("登录已失效，请重新登录。"),
  origin: () => T("请求来源不对：请从 chat.impf.ai 打开本页。"),
  unavailable: () => T("账户服务暂时不可用，请稍后再试。"),
  accounts_off: () => T("这个网站没有账户。"),
};

/** A refusal, said: its word, and how many tries are left or how long to wait.  @param {acct.Answer} r */
export function said(r) {
  const code = String(r.error || (r.status === 0 ? "unavailable" : `HTTP ${r.status}`));
  const word = /** @type {Record<string, () => string>} */ (WORDS)[code];
  const base = word ? word() : T`出错了（${code}）。`;
  if (r.left !== null && r.left !== undefined && (code === "password" || code === "code")) return `${base} ${T`还可以再试 ${r.left} 次。`}`;
  if (r.retry) return `${base} ${T`请 ${Math.max(1, Math.ceil(Number(r.retry) / 60))} 分钟后再试。`}`;
  return base;
}

/** A field: its label, its input. */
function field(/** @type {string} */ label, /** @type {Record<string, any>} */ attrs) {
  const input = /** @type {HTMLInputElement} */ (h("input.signin-input", { required: true, ...attrs }));
  return { input, row: h("label.signin-field", h("span.signin-label", label), input) };
}

/**
 * The sign-in screen, over the page, until its reader is signed in: resolves with who they are (account.me).
 * @param {{ note?: string, register?: boolean }} [opts]  a word to show first (a session that ended, an invitation);
 *   `register`: open on 注册 (someone who came by a friend's invitation is, most likely, new here)
 * @returns {Promise<acct.Me | null>}
 */
export function showSignIn(opts = {}) {
  return new Promise((resolve) => {
    document.getElementById("signin")?.remove();
    const root = h("div#signin.signin", { role: "dialog", "aria-modal": "true", "aria-labelledby": "signin-title" });
    const card = h("div.signin-card");
    root.append(card);
    document.body.append(root);
    const app = document.getElementById("app");
    if (app) app.inert = true;

    const finish = async () => {
      await acct.probe();
      if (account.state !== "in") return show(T("登录没有完成，请重试。"), "error");
      root.remove();
      if (app) app.inert = false;
      resolve(account.me);
    };

    const status = h("p.signin-status", { role: "status", "aria-live": "polite" });
    /** @param {string} text @param {"error" | "note" | ""} [kind] */
    function show(text, kind = "") {
      status.textContent = text;
      status.className = `signin-status${kind ? ` ${kind}` : ""}`;
    }

    /** One step's screen: its title, what it asks, its links. @param {string} title @param {...any} parts */
    function screen(title, ...parts) {
      replace(card,
        h("div.signin-brand", h("img", { src: "assets/logo.svg", alt: "" }), h("span.name", "道乃久", h("small", "TaoChronos · IMPF-AI"))),
        h("h1#signin-title.signin-title", title),
        ...parts,
        status,
        partnershipEntry(),
        h("p.signin-foot", T("同一个账户也用于开发者控制台 console.impf.ai。登录后，你的对话保存在账户中，换个浏览器也能接着用；涉及你自己的资料或健康的对话只留在本机。")));
      show(opts.note || "", opts.note ? "note" : "");
      opts.note = "";
      // Not on a touch screen: iOS Safari ignores a focus() that no tap asked for (no keyboard comes up) and can then
      // leave a tap on that field without one too; there the reader taps the field they want.
      if (!matchMedia("(pointer: coarse)").matches) /** @type {HTMLInputElement | null} */ (card.querySelector("input.signin-input"))?.focus();
    }

    /** A Turnstile widget for `action`, under its form (when the site has Turnstile): its box, what reads its token
     * (empty until it has one), and what resets it for the next try (a token is good once).  Each form has its own: one
     * that comes late cannot answer for another step.  @param {string} action */
    function guard(action) {
      const box = h("div.signin-turnstile");
      /** @type {{ token: () => string, reset: () => void } | null} */
      let w = null;
      acct.widget(box, action, LANG).then((got) => { w = got; });
      return { box, token: () => (w ? w.token() : ""), reset: () => w?.reset() };
    }

    /** A form whose button is busy while its step runs. @param {string} label @param {(form: HTMLFormElement) => Promise<void>} go @param {...any} rows */
    function form(label, go, ...rows) {
      const button = /** @type {HTMLButtonElement} */ (h("button.btn.signin-submit", { type: "submit" }, label));
      const f = /** @type {HTMLFormElement} */ (h("form.signin-form", { novalidate: true }, ...rows, button));
      f.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (button.disabled) return;
        button.disabled = true;
        show(T("请稍候…"));
        try {
          await go(f);
        } finally {
          button.disabled = false;
        }
      });
      return f;
    }

    const link = (/** @type {string} */ label, /** @type {() => void} */ fn) => h("button.signin-link", { type: "button", on: { click: fn } }, label);
    const tabs = (/** @type {"signin" | "register"} */ on) => h("div.signin-tabs", { role: "tablist" },
      h("button", { type: "button", role: "tab", "aria-selected": String(on === "signin"), on: { click: () => signIn() } }, T("登录")),
      h("button", { type: "button", role: "tab", "aria-selected": String(on === "register"), on: { click: () => register() } }, T("注册")));
    let remembered = "";

    // ---------------------------------------------------------------- sign in
    function signIn() {
      const email = field(T("邮箱"), { type: "email", autocomplete: "username", value: remembered, maxlength: 254 });
      const password = field(T("密码"), { type: "password", autocomplete: "current-password", maxlength: 512 });
      const ts = guard("password");
      screen(T("登录道乃久"), tabs("signin"),
        form(T("登录"), async () => {
          remembered = email.input.value.trim();
          const r = await acct.passwordSignIn(remembered, password.input.value, ts.token());
          ts.reset();
          if (r.ok && r.next === "second") return recovery(String(r.grant), false);
          if (r.ok) return finish();
          show(said(r), "error");
        }, email.row, password.row, ts.box),
        h("div.signin-links",
          link(T("用邮箱验证码登录"), () => { remembered = email.input.value.trim(); byCode(false); }),
          link(T("忘记密码？"), () => { remembered = email.input.value.trim(); byCode(true); }),
          acct.passkeysWork() ? link(T("用通行密钥登录"), async () => {
            show(T("请按浏览器的提示使用通行密钥…"));
            const r = await acct.passkeySignIn();
            if (r.ok) return finish();
            show(said(r), "error");
          }) : null));
    }

    // ---------------------------------------------------------------- a code to the address: to sign in, or to set a forgotten password
    /** @param {boolean} reset */
    function byCode(reset) {
      const email = field(T("邮箱"), { type: "email", autocomplete: "username", value: remembered, maxlength: 254 });
      const ts = guard("signin");
      screen(reset ? T("重设密码") : T("用验证码登录"),
        h("p.signin-lead", reset ? T("我们会给你的邮箱发一个验证码；确认后即可设置新密码。") : T("我们会给你的邮箱发一个验证码。")),
        form(T("发送验证码"), async () => {
          remembered = email.input.value.trim();
          const r = await acct.start("signin", remembered, ts.token(), LANG);
          ts.reset();
          if (!r.ok) return show(said(r), "error");
          code("signin", String(r.flow), reset, Number(r.resend) || 0);
        }, email.row, ts.box),
        h("div.signin-links", link(T("返回登录"), signIn)));
    }

    // ---------------------------------------------------------------- register
    function register() {
      if (account.config?.registration !== "open") {
        return screen(T("注册"), tabs("register"), h("p.signin-lead", T("暂未开放注册。已有账户可以直接登录。")));
      }
      const email = field(T("邮箱"), { type: "email", autocomplete: "email", value: remembered, maxlength: 254 });
      const ts = guard("register");
      screen(T("注册道乃久账户"), tabs("register"),
        h("p.signin-lead", T("先确认邮箱，再设置密码。")),
        form(T("发送验证码"), async () => {
          remembered = email.input.value.trim();
          const r = await acct.start("register", remembered, ts.token(), LANG);
          ts.reset();
          if (!r.ok) return show(said(r), "error");
          code("register", String(r.flow), false, Number(r.resend) || 0);
        }, email.row, ts.box));
    }

    // ---------------------------------------------------------------- the code
    /** @param {"register" | "signin"} purpose @param {string} flow @param {boolean} reset @param {number} resendAt */
    function code(purpose, flow, reset, resendAt) {
      const input = field(T("验证码"), { type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: 12, pattern: "[0-9 -]*" });
      const again = /** @type {HTMLButtonElement} */ (link(T("重新发送"), async () => {
        const r = await acct.resend(flow);
        if (!r.ok) return show(said(r), "error");
        show(T("已重新发送，请查收最新的一封。"), "note");
        resendAt = Number(r.resend) || Date.now() + 60_000;
        wait();
      }));
      const wait = () => {
        const left = Math.ceil((resendAt - Date.now()) / 1000);
        again.disabled = left > 0;
        again.textContent = left > 0 ? T`重新发送（${left} 秒）` : T("重新发送");
        if (left > 0 && again.isConnected) setTimeout(wait, 1000);
      };
      screen(T("输入验证码"),
        h("p.signin-lead", purpose === "register"
          ? T`验证码已发到 ${remembered}（10 分钟内有效）。如果这个邮箱已有账户，邮件里会说明，不会有验证码。`
          : T`如果 ${remembered} 有账户，验证码已经发到这个邮箱（10 分钟内有效）。`),
        form(T("确认"), async () => {
          const r = await acct.verify(flow, input.input.value);
          if (!r.ok) return show(said(r), "error");
          if (r.next === "enroll") return choosePassword(String(r.grant));
          if (r.next === "second") return recovery(String(r.grant), reset);
          if (reset) return newPassword();
          return finish();
        }, input.row),
        h("div.signin-links", again, link(T("返回"), signIn)));
      wait();
    }

    // ---------------------------------------------------------------- a password: a new account's, or a new one
    /** Two fields, the same password twice, and what a password may be.  @param {string} autocomplete */
    function twice(autocomplete) {
      // passwordrules: what Safari's suggested ("Strong") password must be, so the one it offers is one we take
      const rules = "minlength: 15; maxlength: 128;";
      const first = field(T("密码"), { type: "password", autocomplete, minlength: 15, maxlength: 128, passwordrules: rules, autocapitalize: "off", autocorrect: "off", spellcheck: "false" });
      const second = field(T("再输入一次"), { type: "password", autocomplete, minlength: 15, maxlength: 128, passwordrules: rules, autocapitalize: "off", autocorrect: "off", spellcheck: "false" });
      // The account's address in the same form, as iOS's Passwords (iCloud Keychain) needs to tie a new password to an
      // account: without it, Safari's suggested password can take over the fields with nothing to save it under.  Not
      // display:none (Safari skips a field it cannot see), but out of sight and out of the tab order.
      const who = h("input.signin-username", { type: "text", name: "username", autocomplete: "username", value: remembered,
        readOnly: true, tabindex: "-1", "aria-hidden": "true" });
      // A password field takes no input method: on an iPhone no Chinese (or other IME) keyboard can type into one, though
      // a password of 汉字 is allowed.  Shown as text, it takes any keyboard (and leaves Safari's suggestion behind).
      const reveal = /** @type {HTMLInputElement} */ (h("input", { type: "checkbox" }));
      reveal.addEventListener("change", () => {
        for (const f of [first.input, second.input]) f.type = reveal.checked ? "text" : "password";
      });
      const shown = h("label.signin-reveal", reveal, h("span", T("显示密码")));
      const count = h("span.signin-count");
      const update = () => { count.textContent = T`${[...acct.normal(first.input.value)].length} / 至少 15 个字符`; };
      first.input.addEventListener("input", update);
      update();
      const check = () => {
        if (acct.normal(first.input.value) !== acct.normal(second.input.value)) return T("两次输入的密码不一样。");
        if ([...acct.normal(first.input.value)].length < 15) return /** @type {any} */ (WORDS).password_short();
        return "";
      };
      return { first, rows: [who, first.row, h("p.signin-hint", T("至少 15 个字符，可以是一句好记的话（汉字也可以）；不要用在别处用过的密码。"), " ", count), second.row, shown], check };
    }

    /** @param {string} grant */
    function choosePassword(grant) {
      const pw = twice("new-password");
      screen(T("设置密码"),
        h("p.signin-lead", T`邮箱 ${remembered} 已确认。设置密码后账户即建立。`),
        form(T("建立账户"), async () => {
          const wrong = pw.check();
          if (wrong) return show(wrong, "error");
          const r = await acct.complete(grant, remembered, pw.first.input.value);
          if (r.ok) return finish();
          show(said(r), "error");
        }, ...pw.rows));
    }

    function newPassword() {
      const pw = twice("new-password");
      screen(T("设置新密码"),
        h("p.signin-lead", T("你已登录。设置新密码后，其他浏览器上的登录都会退出。")),
        form(T("保存新密码"), async () => {
          const wrong = pw.check();
          if (wrong) return show(wrong, "error");
          const r = await acct.setPassword(pw.first.input.value);
          if (r.ok) return finish();
          show(said(r), "error");
        }, ...pw.rows),
        h("div.signin-links", link(T("跳过，以后再设"), () => finish())));
    }

    // ---------------------------------------------------------------- the second step of an account a passkey guards
    /** @param {string} grant @param {boolean} reset */
    function recovery(grant, reset) {
      const input = field(T("恢复码"), { type: "text", autocomplete: "off", maxlength: 40, spellcheck: "false", autocapitalize: "off" });
      screen(T("输入一个恢复码"),
        h("p.signin-lead", T("这个账户有通行密钥保护：用密码或验证码登录时，还需要一个恢复码（每个只能用一次）。也可以返回，直接用通行密钥登录。")),
        form(T("登录"), async () => {
          const r = await acct.second(grant, input.input.value);
          if (!r.ok) return show(said(r), "error");
          if (reset) return newPassword();
          return finish();
        }, input.row),
        h("div.signin-links", link(T("返回登录"), signIn)));
    }

    acct.loadConfig().finally(() => (opts.register ? register() : signIn()));
  });
}
