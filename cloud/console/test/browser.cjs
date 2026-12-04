// The console in a real browser (cloud/console/test/run.sh): register with an email code and a passkey (Chromium's
// virtual authenticator, through the DevTools protocol), keep the recovery codes, make a live key, sign out, sign in with
// the passkey alone, look at the security page; another person registers with a password instead, signs in with it (a
// wrong one counted) and changes it; sign in by the mailbox and a recovery code, try to move the account to
// an address another person has (answered as any other: only that address's owner learns it, by mail), move it to a new
// one; and be refused from another origin.  Each code is read from the mail local workerd wrote (its Email Service
// stand-in), as a person reads it from their inbox.  The key it made is written to OUT, for run.sh to use against the
// API.  Needs Playwright with Chromium (not pinned here: a developer's check).
const { chromium } = require("playwright");
const fs = require("fs");
const [LOG, OUT] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (what, cond, detail = "") => { console.log(cond ? "ok  " : "FAIL", what, cond ? "" : detail); if (!cond) failed++; };

// the newest mail to an address, not read before, that `test` accepts (a mail leaves from the outbox a moment after
// the step that wrote it): its text
async function mailFor(address, after, test = () => true) {
  for (let i = 0; i < 40; i++) {
    const log = fs.readFileSync(LOG, "utf8");
    const blocks = log.split("send_email binding called with MessageBuilder:").slice(1).filter((b) => b.includes(`To: ${address}`));
    const files = blocks.map((b) => /Text: (\S+)/.exec(b)?.[1]).filter(Boolean).filter((f) => !after.includes(f));
    for (const file of files.reverse()) {
      const text = fs.readFileSync(file, "utf8");
      if (test(text)) { after.push(file); return text; }
    }
    await sleep(250);
  }
  return null;
}
const CODE = /^ {4}(\d{8})$/m;
const codeFor = async (address, after) => CODE.exec((await mailFor(address, after, (t) => CODE.test(t))) || "")?.[1] || null;

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ locale: "en-US" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // (a 4xx the page asked for and handled — the signed-out check, the wrong code — is logged by the browser as a
  // failed resource: not an error of the page's)
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal",
    hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  const seen = [];
  await page.goto(process.env.CONSOLE || "http://localhost:8788/");
  // the console in the site's sixteen languages: a browser in English reads it in English; the menu changes it, Arabic
  // right to left, and the choice is kept
  await page.waitForSelector("#lang option", { state: "attached" });
  check("the language menu lists the sixteen languages", (await page.$$eval("#lang option", (o) => o.length)) === 16);
  // a guest's one question on the website (docs/adr/0045-a-guests-first-question.md): the config says guests may ask, and
  // a guest's pass is given (Turnstile off here) — a random guest's, half an hour long
  const guest = await page.evaluate(async () => {
    const config = await (await fetch("/auth/config")).json();
    const r = await fetch("/auth/guest", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    return { guest: config.guest, status: r.status, ...(await r.json()) };
  });
  check("a guest's pass for one question: the console signs one", guest.guest === true && guest.status === 200 && guest.seconds === 1800
    && /^tg1\.gst_[0-9a-z]{26}\.\d{10}\.[A-Za-z0-9_-]{86}$/.test(guest.pass || ""), guest);
  for (const [code, rtl] of [["ja", false], ["ar", true], ["de", false]]) {
    await page.selectOption("#lang", code);
    const want = await page.evaluate((c) => globalThis.TC_CONSOLE_LANGS[c].register, code);
    await page.waitForFunction((w) => [...document.querySelectorAll('[role="tab"]')].some((b) => b.textContent === w), want);
    check(`the console in ${code}`, (await page.evaluate(() => [document.documentElement.lang, document.documentElement.dir])).join() === `${code},${rtl ? "rtl" : "ltr"}`);
  }
  await page.reload();
  await page.waitForSelector("#lang option", { state: "attached" });
  check("the language chosen is kept", (await page.$eval("#lang", (m) => m.value)) === "de");
  await page.selectOption("#lang", "en");
  await page.getByRole("tab", { name: "Register" }).click();
  await page.fill("#email", "li.wei@example.org");
  await page.getByRole("button", { name: "Send code" }).click();
  await page.waitForSelector("#code");
  const code = await codeFor("li.wei@example.org", seen);
  check("the code arrived by mail", /^\d{8}$/.test(code || ""), code);
  await page.fill("#code", "00000000" === code ? "11111111" : "00000000");
  await page.getByRole("button", { name: "Confirm" }).click();
  await page.waitForSelector(".msg.error");
  check("a wrong code says how many attempts are left", /4 attempts left/.test(await page.textContent(".msg.error")), await page.textContent(".msg.error"));
  await page.fill("#code", code);
  await page.getByRole("button", { name: "Confirm" }).click();
  await page.getByRole("button", { name: "Create a passkey" }).click();
  await page.waitForSelector(".codes");
  const codes = await page.$$eval(".codes span", (s) => s.map((x) => x.textContent));
  check("ten recovery codes, shown once", codes.length === 10 && codes.every((c) => /^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/.test(c)), codes);
  const creds = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
  check("the authenticator holds one discoverable passkey for localhost", creds.credentials.length === 1 && creds.credentials[0].isResidentCredential && creds.credentials[0].rpId === "localhost", creds);
  await page.getByRole("button", { name: "I have saved them" }).click();
  await page.waitForSelector(".stat");
  const stats = await page.$$eval("section:has(#org-id) .stat b", (b) => b.map((x) => x.textContent));
  check("the organisation was provisioned with its trial: 40 credits", stats[0] === "40", stats);
  const allowance = await page.$$eval("#allowance .stat b", (b) => b.map((x) => x.textContent));
  check("the overview shows the person's daily allowance: none used of five", allowance[0] === "0 / 5" && allowance[2] === "5", allowance);
  check("the page shows the organisation's id, to quote when asking for credits", /Organisation id: org_[0-9a-z]{26} /.test(await page.textContent("#org-id")), await page.textContent("#org-id"));
  const cookies = await context.cookies();
  const session = cookies.find((c) => c.name === "__Host-tcs");
  check("the session is an HttpOnly, Secure, host-only cookie the page cannot read", session && session.httpOnly && session.secure && !session.domain.startsWith("."), session);
  check("no script sees it", (await page.evaluate(() => document.cookie)) === "");
  // a live key: made within the passkey's five minutes, shown once
  await page.getByRole("tab", { name: "API keys" }).click();
  await page.selectOption("#key-env", "live");
  await page.fill("#key-name", "lab server");
  await page.getByRole("button", { name: "Create" }).click();
  await page.waitForSelector(".secret");
  const key = (await page.textContent(".secret")).trim();
  check("a live key, shown once", /^tao_live_[0-9a-z]{26}_[0-9a-z]{46}$/.test(key), key);
  check("it is listed by its shown form only", (await page.textContent("table")).includes(`tao_live_…${key.slice(-4)}`) && !(await page.textContent("table")).includes(key.slice(9, 40)));
  const owners = await page.$$eval("table tbody tr td:nth-child(4)", (td) => td.map((x) => x.textContent));
  check("and as the person's own: its owner is you", owners[0] === "you", owners);
  fs.writeFileSync(OUT, key);
  // sign out; sign in with the passkey alone
  await page.click("#signout");
  await page.waitForSelector("text=Sign in with a passkey");
  check("signed out: the account is not readable", (await (await context.request.get(new URL("/account", page.url()).href)).status()) === 401);
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await page.waitForSelector(".stat");
  check("signed in again with the passkey alone", (await page.textContent("#who")) === "li.wei@example.org");
  check("a person the lists do not name has no Admin tab", (await page.getByRole("tab", { name: "Admin" }).count()) === 0);
  check("and the administrators' endpoints refuse her", (await (await context.request.get(new URL("/console/admin/overview", page.url()).href)).status()) === 403);
  await page.getByRole("tab", { name: "Security" }).click();
  await page.waitForSelector("text=Signed-in devices");
  const sec = await page.textContent("main");
  check("the security page: the passkey, ten recovery codes, this device, the events", /Recovery codes left: 10/.test(sec) && /this device/.test(sec) && /Passkey added/.test(sec) && /Registered/.test(sec), sec.slice(0, 600));
  check("and the account's id, to quote when the owner assigns a key", /Account id: usr_[0-9a-z]{26}/.test(await page.textContent("#account-id")), await page.textContent("#account-id"));
  // another person, in a browser of their own: an account without a passkey
  const theirs = await browser.newContext({ locale: "en-US" });
  const other = await theirs.newPage();
  await other.goto(process.env.CONSOLE || "http://localhost:8788/");
  await other.getByRole("tab", { name: "Register" }).click();
  await other.fill("#email", "zhang.min@example.org");
  await other.getByRole("button", { name: "Send code" }).click();
  await other.waitForSelector("#code");
  await other.fill("#code", (await codeFor("zhang.min@example.org", seen)) || "");
  await other.getByRole("button", { name: "Confirm" }).click();
  // a password instead of a passkey: too short a one is refused before anything is sent
  const words = "Guizhi decoction for wind strike with sweating";
  await other.fill("#new-password-1", "too short");
  await other.fill("#new-password-2", "too short");
  await other.getByRole("button", { name: "Not now: sign in by email" }).click();
  await other.waitForSelector(".msg.error");
  check("too short a password is refused on the page", /at least 15 characters/.test(await other.textContent(".msg.error")), await other.textContent(".msg.error"));
  await other.fill("#new-password-1", words);
  await other.fill("#new-password-2", words);
  await other.getByRole("button", { name: "Not now: sign in by email" }).click();
  await other.waitForSelector(".stat");
  check("another person registers, without a passkey, with a password", (await other.textContent("#who")) === "zhang.min@example.org");
  // zhang.min is an administrator (the test's PLATFORM_ADMIN_EMAILS, run.sh): a super VIP, with the Admin tab
  await other.waitForSelector("#tier");
  const vip = await other.$$eval("#allowance .stat b", (b) => b.map((x) => x.textContent));
  check("an administrator is a super VIP: a thousand a day", vip[0] === "0 / 1000" && vip[4] === "Super VIP", vip);
  await other.getByRole("tab", { name: "Admin" }).click();
  await other.waitForSelector("#admin-listed");
  check("the Admin tab: the accounts, and the listed addresses with their accounts", (await other.textContent("#admin-accounts")) === "2"
    && /Administratorzhang\.min@example\.orgusr_[0-9a-z]+Super VIP/.test(await other.textContent("#admin-listed")), await other.textContent("#admin-listed"));
  await other.fill("#admin-q", "LI.WEI@example.org");
  await other.getByRole("button", { name: "Find", exact: true }).click();
  await other.waitForSelector("#admin-suspend");
  check("an account found by its address: standard, none of its five used", (await other.textContent("#admin-tier")) === "Standard"
    && /0 \/ 5/.test(await other.textContent("#admin-person")), (await other.textContent("#admin-person")).slice(0, 300));
  // changes, within the ten minutes the registration's code proved the mailbox: stopped, then let run again
  await other.click("#admin-suspend");
  await other.waitForSelector("#admin-restore");
  check("an administrator stops a person's calls", /This person's calls are stopped/.test(await other.textContent("#admin-person")));
  await other.click("#admin-restore");
  await other.waitForSelector("#admin-suspend");
  check("and lets them run again", !/This person's calls are stopped/.test(await other.textContent("#admin-person")));
  // the person's organisation: ten credits granted (run.sh finds the trial's forty and these ten)
  await other.click(".admin-view-org");
  await other.waitForSelector("#admin-credits");
  await other.fill("#admin-credits", "10");
  await other.fill("#admin-note", "pilot");
  await other.getByRole("button", { name: "Grant credits" }).click();
  await other.waitForSelector("#admin-org-out .msg.ok");
  check("an administrator grants credits: forty and ten", (await other.textContent("#admin-available")) === "50", await other.textContent("#admin-available"));
  // the tiers' allowances (ADR 0044): the deploy's, then the administrator's, which the person follows at once here
  // (run.sh: TIERS_REFRESH_SECONDS 0); then the person's own numbers in place of their tier's
  const value = (sel) => other.$eval(sel, (i) => i.value);
  check("each tier's allowance: the deploy's numbers, in force", (await value("#admin-standard-limit")) === "5" && (await value("#admin-standard-concurrency")) === "1"
    && (await value("#admin-super_vip-limit")) === "1000" && /The deploy's numbers are in force/.test(await other.textContent("#admin-tiers-state")));
  await other.fill("#admin-standard-limit", "7");
  await other.fill("#admin-standard-concurrency", "2");
  await other.click("#admin-tiers-save");
  await other.waitForSelector("#admin-tiers-out .msg.ok");
  check("an administrator sets the standard tier's: seven a day, two at once", /Set by usr_[0-9a-z]+/.test(await other.textContent("#admin-tiers-state"))
    && (await value("#admin-standard-limit")) === "7", await other.textContent("#admin-tiers-state"));
  // the account found again: the card drawn before is marked, and the one waited for is the new one
  const findLi = async () => {
    await other.$eval("#admin-person", (e) => { for (const c of e.children) c.setAttribute("data-stale", "1"); });
    await other.fill("#admin-q", "li.wei@example.org");
    await other.getByRole("button", { name: "Find", exact: true }).click();
    await other.waitForSelector("#admin-person > :not([data-stale]) #admin-own-save");
  };
  await findLi();
  check("a standard person follows the tier at once: none of seven, two at once", (await other.textContent("#admin-used")) === "0 / 7"
    && (await other.textContent("#admin-concurrency")) === "2", [await other.textContent("#admin-used"), await other.textContent("#admin-concurrency")]);
  await other.fill("#admin-own-limit", "12");
  await other.click("#admin-own-save");
  await other.waitForSelector("#admin-own-clear");
  check("an account's own number a day: twelve, and the tier's two at once", (await other.textContent("#admin-used")) === "0 / 12"
    && (await other.textContent("#admin-concurrency")) === "2" && (await value("#admin-own-concurrency")) === "", await other.textContent("#admin-used"));
  const liId = /usr_[0-9a-z]{26}/.exec(await other.textContent("#admin-person"))[0];
  // refused by the console itself, before anything is recorded or asked: its own refusal names no object's message
  const refusedNumbers = await other.evaluate(async (user) => Promise.all([{ limit: 2.5 }, { concurrency: 0 }, { limit: 1000001 }, {}].map(async (b) => {
    const r = await fetch("/console/admin/person/allowance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user, ...b }) });
    const j = await r.json();
    return `${r.status} ${j.error} ${"message" in j ? "by the object" : "by the console"}`;
  })), liId);
  check("numbers out of bounds, or none named, are refused by the console", refusedNumbers.every((x) => x === "400 allowance by the console"), refusedNumbers);
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.waitForSelector("#allowance-note");
  check("the person sees the numbers an administrator gave their account", (await page.textContent("#allowance-used")) === "0 / 12"
    && /An administrator set this account's own allowance: 12 a day, 2 at once/.test(await page.textContent("#allowance-note")), await page.textContent("#allowance-note"));
  await other.click("#admin-own-clear");
  await other.waitForFunction(() => document.querySelector("#admin-used")?.textContent === "0 / 7");
  check("their own numbers taken back: the tier's seven", !(await other.$("#admin-own-clear")), await other.textContent("#admin-used"));
  await other.click("#admin-tiers-deployed");
  await other.waitForFunction(() => /The deploy's numbers are in force/.test(document.querySelector("#admin-tiers-state")?.textContent || ""));
  await findLi();
  check("the deploy's numbers again: none of five", (await other.textContent("#admin-used")) === "0 / 5", await other.textContent("#admin-used"));
  // signed out, signed in with the address and the password: a wrong one counted, the right one taken
  await other.click("#signout");
  await other.waitForSelector("#pw");
  await other.fill("#pw-email", "Zhang.Min@example.org");
  await other.fill("#pw", "not the password at all, no");
  await other.getByRole("button", { name: "Sign in", exact: true }).click();
  await other.waitForSelector(".msg.error");
  check("a wrong password says how many attempts are left", /Wrong email or password; 9 attempts left/.test(await other.textContent(".msg.error")), await other.textContent(".msg.error"));
  await other.fill("#pw", words);
  await other.getByRole("button", { name: "Sign in", exact: true }).click();
  await other.waitForSelector(".stat");
  check("signed in with the email and the password", (await other.textContent("#who")) === "zhang.min@example.org");
  await other.getByRole("tab", { name: "Admin" }).click();
  await other.waitForSelector("#admin-find");
  const steps = (await other.textContent("#admin-actions")) || "";
  check("the administrators' record keeps each step, with who took it", /granted credits/.test(steps) && /stopped a person's calls/.test(steps)
    && /let a person's calls run again/.test(steps) && /zhang\.min@example\.org/.test(steps), steps.slice(0, 300));
  check("and the allowances' steps: the tiers' numbers, and an account's own", /changed the tiers' allowances/.test(steps) && /Standard 7\/2 · Super VIP 1000\/4/.test(steps)
    && /set an account's own allowance/.test(steps) && /usr_[0-9a-z]+ · 12\/—/.test(steps) && /Back to the deploy's numbers/.test(steps), steps.slice(0, 600));
  await other.fill("#admin-q", "li.wei@example.org");
  await other.getByRole("button", { name: "Find", exact: true }).click();
  await other.waitForSelector("#admin-suspend");
  await other.click("#admin-suspend");
  await other.waitForSelector("#admin-person-out .msg.error");
  check("signed in by a password, an administrator's change waits for an email code", /sign in again with an email code/.test(await other.textContent("#admin-person-out")),
    await other.textContent("#admin-person-out"));
  // the security page: the password set; changed, with the current one; the others' sessions ended, the owner told
  await other.getByRole("tab", { name: "Security" }).click();
  await other.waitForSelector("#current-password");
  check("the security page says the password is set", /Set; changed/.test(await other.textContent("main")));
  const newer = "Mahuang decoction for cold damage without sweating";
  await other.fill("#current-password", "not it either, not it either");
  await other.fill("#account-password-1", newer);
  await other.fill("#account-password-2", newer);
  await other.getByRole("button", { name: "Change password" }).click();
  await other.waitForSelector("#password-out .msg.error");
  check("a change with a wrong current password is refused", /current password is wrong/.test(await other.textContent("#password-out")), await other.textContent("#password-out"));
  await other.fill("#current-password", words);
  await other.fill("#account-password-1", newer);
  await other.fill("#account-password-2", newer);
  await other.getByRole("button", { name: "Change password" }).click();
  await other.waitForSelector("#password-out .msg.ok");
  check("the password changed", /Password saved/.test(await other.textContent("#password-out")), await other.textContent("#password-out"));
  check("its owner is told by mail", /password/i.test((await mailFor("zhang.min@example.org", seen, (t) => /password/i.test(t) && /chang/i.test(t))) || ""));
  check("the security events say so", /Password changed/.test(await other.textContent("main")) && /Password set/.test(await other.textContent("main")));
  await theirs.close();
  // signed in by the mailbox (the sign-in tab's code form, under its password form): a passkey guards the account, so
  // a recovery code completes it
  await page.click("#signout");
  await page.waitForSelector("text=Sign in with a passkey");
  check("signed out, the sign-in tab asks for the address and the password first", await page.isVisible("#pw") && !(await page.isVisible("#email")));
  await page.getByRole("button", { name: /Sign in with an email code/ }).click();
  await page.fill("#email", "li.wei@example.org");
  await page.getByRole("button", { name: "Send code" }).click();
  await page.waitForSelector("#code");
  await page.fill("#code", (await codeFor("li.wei@example.org", seen)) || "");
  await page.getByRole("button", { name: "Confirm" }).click();
  await page.waitForSelector("#recovery");
  await page.fill("#recovery", codes[0].toLowerCase().replaceAll("-", " "));
  await page.getByRole("button", { name: "Confirm" }).click();
  await page.waitForSelector(".stat");
  check("signed in by an email code and a recovery code (typed as a person may type it)", (await page.textContent("#who")) === "li.wei@example.org");
  check("its owner is told a recovery code was used", /signed in to with a recovery code/.test((await mailFor("li.wei@example.org", seen, (t) => /recovery code/.test(t))) || ""));
  await page.getByRole("tab", { name: "Security" }).click();
  await page.waitForSelector("#new-email");
  check("nine recovery codes left", /Recovery codes left: 9/.test(await page.textContent("main")));
  // a move to the other person's address — with the page's clock past the session's touch, so that it asks for the
  // passkey first and then sends the change once (its Turnstile token is good once: no second try after a touch)
  const posts = [];
  const record = (r) => { if (r.method() === "POST") posts.push(new URL(r.url()).pathname); };
  page.on("request", record);
  await page.evaluate(() => { const real = Date.now; window.__realNow = real; Date.now = () => real() + 6 * 60_000; });
  await page.fill("#new-email", "zhang.min@example.org");
  await page.getByRole("button", { name: "Change email" }).click();
  await page.waitForSelector("#code");
  page.off("request", record);
  await page.evaluate(() => { Date.now = window.__realNow; });
  check("the passkey is asked first, then the change is sent once", JSON.stringify(posts) === JSON.stringify(["/auth/stepup/options", "/auth/stepup/verify", "/account/email/start"]), posts);
  check("an address that has an account is answered as any other: a code is asked for", (await page.textContent("main")).includes("A code was sent to zhang.min@example.org"));
  const told = await mailFor("zhang.min@example.org", seen, (t) => /already has an account/.test(t));
  check("its owner alone is told, by a mail with no code in it", !!told && !CODE.test(told), told);
  // a move to an address nobody has: its code, typed here, moves the account; the old address is told, the new one masked
  await page.getByRole("button", { name: "Back" }).click();
  await page.waitForSelector("#new-email"); // the page comes back to the tab it was on
  await page.fill("#new-email", "wei.li@example.net");
  await page.getByRole("button", { name: "Change email" }).click();
  await page.waitForSelector("#code");
  await page.fill("#code", (await codeFor("wei.li@example.net", seen)) || "");
  await page.getByRole("button", { name: "Confirm" }).click();
  await page.waitForSelector("#new-email");
  check("the account moved to the new address", (await page.textContent("#who")) === "wei.li@example.net", await page.textContent("#who"));
  const moved = await mailFor("li.wei@example.org", seen, (t) => /address was just changed/.test(t));
  check("the old address is told where to, masked", !!moved && moved.includes("changed to w…@example.net") && !moved.includes("wei.li@example.net"), moved);
  // the same request from another origin is refused, whoever's cookie it carries
  const forged = await context.request.post(new URL("/auth/signout", page.url()).href, { headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, data: {} });
  check("a change from another origin: 403", forged.status() === 403, forged.status());
  check("no script error on the page", errors.length === 0, errors);
  await browser.close();
  console.log("failed:", failed);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
