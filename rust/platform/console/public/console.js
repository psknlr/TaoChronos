// 道乃久 · 控制台 — the console's page.  It holds no token: the session is an HttpOnly cookie the console Worker sets
// (rust/platform/console), and every change is a same-origin JSON request.  Passkeys through navigator.credentials,
// with their options and results converted here (not every browser the console's readers use has toJSON()).  Text is
// put into the page as text, never as HTML.
"use strict";

const T = {
  zh: {
    brand: "道乃久 · 控制台", signout: "退出", foot: "道乃久 · 医哲未来人工智能研究院（IMPF-AI）", chat: "研究助手",
    signin: "登录", register: "注册", passkey_signin: "用通行密钥登录", or_email: "或用邮箱验证码", email: "邮箱",
    send_code: "发送验证码", code_sent: "验证码已发送到 {email}（10 分钟内有效）。没收到？看看垃圾邮件，或稍后重新发送。",
    code: "验证码（8 位数字）", verify: "确认", resend: "重新发送", resend_in: "{s} 秒后可重新发送", back: "返回",
    closed: "目前不开放注册。", make_passkey: "创建通行密钥", skip_passkey: "暂不创建，用邮箱登录",
    passkey_why: "通行密钥存在你的设备或密码管理器里，用指纹、面容或设备密码确认，无法被钓鱼网站骗走。之后创建 API 正式密钥、删除密钥等操作需要它。",
    recovery_title: "恢复码", recovery_why: "每个恢复码只能用一次。丢失通行密钥时，用邮箱验证码加一个恢复码登录。请现在保存，之后不会再显示。",
    saved: "我已保存", second_title: "这个账户受通行密钥保护", second_why: "只凭邮箱不能登录。请输入一个恢复码，或返回用通行密钥登录。",
    recovery_code: "恢复码", overview: "概览", keys: "API 密钥", usage: "用量", security: "安全",
    allowance: "每日调用额度", allowance_used: "已用", allowance_flight: "进行中", allowance_left: "可用", allowance_reset: "重置",
    allowance_why: "对话、证据检索和引文核验共用这份额度：每天 {n} 次，按 UTC 零点（新加坡时间 08:00）重置。多建密钥、项目或组织都不会增加额度。",
    allowance_off: "这个账户的调用已暂停。", account_id: "账户编号：{id}", owner: "归属", you: "你", unbound: "未绑定（请新建一个密钥）",
    key_quota_note: "用这个密钥的调用记在你的每日额度上；再建一个密钥不会增加额度。", recent: "最近的请求", product_model: "产品 · 模型",
    outcome: "结果", counted: "计入额度", tokens: "Token（入 / 出）", yes: "是", no: "否", unknown: "未知",
    st_succeeded: "成功", st_failed: "失败", st_cancelled: "已取消", st_unknown: "结果未知", st_admitted: "进行中", st_released: "未执行",
    no_requests: "还没有请求。",
    org: "组织", org_id: "组织编号：{id}（申请额度或联系我们时请提供）", credits: "可用额度", held: "进行中占用", today: "今天", calls: "调用", spent: "消耗",
    new_key: "新建密钥", key_name: "名称", environment: "环境", live: "正式（消耗额度）", test: "测试（每天少量免费调用）",
    scopes: "权限", create: "创建", key_once: "这是密钥唯一一次显示。请保存在服务器的密钥管理中，不要放进网页或代码仓库。",
    copy: "复制", copied: "已复制", revoke: "撤销", revoked: "已撤销", never: "从未", name: "名称", shown: "密钥",
    created: "创建", last_used: "最近使用", status: "状态", active: "有效", no_keys: "还没有密钥。",
    day: "日期", product: "产品", env: "环境", failed: "失败", refused: "被拒", no_usage: "这段时间没有调用。",
    passkeys: "通行密钥", add_passkey: "添加通行密钥", remove: "删除", synced: "已同步", device_bound: "仅本设备",
    recovery_left: "剩余恢复码：{n} 个", renew: "重新生成恢复码", sessions: "已登录的设备", this_device: "本设备",
    end: "退出", end_others: "退出其他所有设备", change_email: "更改邮箱", new_email: "新邮箱", events: "最近的安全记录",
    no_passkey_yet: "账户还没有通行密钥：只凭邮箱就能登录。添加一个，账户会更安全，也才能创建正式密钥。",
    stepup_needed: "这一步需要用通行密钥确认。", confirm_passkey: "用通行密钥确认", unsupported: "这个浏览器不支持通行密钥。",
    done: "完成", email_changed: "邮箱已更改。", saved_ok: "已保存。",
    ev_registered: "注册", ev_signed_in: "登录", ev_passkey_added: "添加通行密钥", ev_passkey_removed: "删除通行密钥",
    ev_recovery_used: "用恢复码登录", ev_recovery_renewed: "重新生成恢复码", ev_email_changed: "更改邮箱",
    ev_session_ended: "退出一个设备", ev_sessions_ended: "退出其他设备",
    e_email: "这不是有效的邮箱地址（域名请用 ASCII，如 xn--…）。", e_code: "验证码不对，还可以试 {left} 次。",
    e_attempts: "错误次数太多，请重新开始。", e_expired: "验证码已过期，请重新发送。", e_flow: "这个验证已失效，请重新开始。",
    e_cooldown: "请稍后再重新发送。", e_sends: "这次验证发送的邮件已达上限，请重新开始。", e_address: "这个邮箱收到的邮件太多，请稍后再试。",
    e_network: "这个网络的请求太多，请稍后再试。", e_service: "今天的验证邮件已达上限，请明天再试。", e_closed: "目前不开放注册。",
    e_grant: "这一步已失效，请重新开始。", e_taken: "这个邮箱已被另一个账户使用。", e_recovery: "恢复码不对，或已用过。",
    e_session: "请先登录。", e_stepup: "需要用通行密钥确认。", e_no_passkey: "需要先给账户添加通行密钥。", e_fresh: "这一步须证明邮箱仍是你的：请退出后用邮箱验证码重新登录（密码登录不算），十分钟内即可添加第一个通行密钥或更改邮箱。",
    e_same: "这就是现在的邮箱。", e_turnstile: "人机验证没有通过，请重试。", e_origin: "请求来源不对。", e_unavailable: "服务暂时不可用，请稍后再试。",
    e_credits: "额度不足。", e_passkey: "通行密钥验证失败（{r}）。", e_cancelled: "已取消。", e_other: "出错了（{r}）。",
    e_account: "这个账户更改邮箱的次数太多，请稍后再试。", e_scope: "请至少选择一项权限。", e_role: "你在这个组织里没有这个权限。",
    e_limit: "月度上限须是整数。", e_expires: "有效期须是 1 到 3650 天。",
    password: "密码", or_password: "或用邮箱和密码", by_code: "用邮箱验证码登录（忘记密码时也用它）",
    set_password: "设置密码", password_optional: "密码（可选）", password_again: "再输入一次密码",
    password_why: "至少 15 个字符，可以是一句好记的话（汉字也可以）；不要用在别处用过的密码。设置后，在控制台和研究助手（chat.impf.ai）都可以用邮箱和密码登录。",
    password_count: "{n} / 至少 15 个字符", password_state: "已设置，{when} 修改", password_none: "还没有密码：现在用邮箱验证码或通行密钥登录。",
    password_guarded: "这个账户有通行密钥：用密码登录后还需一个恢复码；修改密码需用通行密钥确认。",
    current_password: "当前密码", new_password: "新密码", change_password: "修改密码", remove_password: "删除密码",
    password_saved: "密码已保存。其他设备上的登录已退出，并已发邮件告知你。", password_removed_ok: "密码已删除：以后用邮箱验证码或通行密钥登录。",
    ev_password_set: "设置密码", ev_password_changed: "修改密码", ev_password_removed: "删除密码",
    e_password: "邮箱或密码不对，还可以试 {left} 次。", e_password_short: "密码至少 15 个字符：一句好记的话就很好。", e_password_long: "密码最多 128 个字符。",
    e_password_repeated: "密码不能只是同一个字符重复。", e_password_characters: "密码里不能有控制字符。", e_password_address: "密码不能是邮箱地址。",
    e_password_breached: "这个密码出现在公开泄露的密码里，请换一个。", e_current: "当前密码不对。", e_mismatch: "两次输入的密码不一样。",
    e_password_attempts: "密码错误的次数太多：一小时内不能用密码登录，请改用邮箱验证码。",
    e_password_fresh: "请输入当前密码；还没有密码的，请先退出并用邮箱验证码重新登录，十分钟内即可设置。",
    // the console's administrators and tiers (roles.rs, ADR 0042); the developer guide
    admin: "管理", tier: "等级", tier_standard: "标准", tier_super_vip: "超级 VIP",
    allowance_vip: "超级 VIP：每天 {n} 次，可同时进行 {c} 个；对话、证据检索和引文核验共用，按 UTC 零点（新加坡时间 08:00）重置。", dev_guide: "开发者指南",
    dev_guide_note: "怎样调用 API：密钥、请求、额度与错误，见开发者指南。", admin_title: "管理 · 账户与角色",
    admin_intro: "只有控制台的管理员看得到这一页。仓库的机密 PLATFORM_ADMIN_EMAILS 列出管理员，PLATFORM_SUPER_VIP_EMAILS 列出超级 VIP；管理员也是超级 VIP。改动需要通行密钥的触碰（没有通行密钥的，须在十分钟内用邮箱验证码登录过），并记入你的安全事件。",
    admin_accounts: "账户总数", admin_new: "近 7 天注册", admin_role: "角色", admin_account: "账户", role_admin: "管理员", role_super_vip: "超级 VIP",
    no_account: "尚未注册", admin_find: "查找账户", admin_find_hint: "邮箱地址或账户编号（usr_…）", admin_find_btn: "查找", admin_none: "没有这个账户。", admin_registered: "注册于",
    admin_last_seen: "最近活动", admin_sessions: "有效会话", admin_passkeys: "通行密钥 {n} 个", admin_with_password: "已设密码", admin_without_password: "未设密码",
    admin_listed_as: "名单给的等级：{tier}", admin_is_admin: "管理员", admin_suspend: "停止此人的调用", admin_restore: "恢复此人的调用", admin_suspended: "此人的调用已停止。",
    admin_orgs: "所属组织", admin_view: "查看", admin_org_title: "组织 · {name}", admin_grant: "发放额度", admin_grant_amount: "数量", admin_grant_note: "备注（可选）",
    admin_granted: "已发放 {n}。", admin_models: "模型试点", admin_models_state_on: "这个组织在试点名单中。", admin_models_state_off: "这个组织不在试点名单中。",
    admin_models_on: "加入试点", admin_models_off: "移出试点", admin_models_note: "只在 API 的 MODEL_API 为 pilot 时起作用；为 on 时，所有带 chat:completions 权限的密钥都能用模型。",
    admin_members: "成员", admin_actions: "管理操作记录", admin_done: "已完成。", act_suspend: "停止了某人的调用", act_restore: "恢复了某人的调用", act_credits: "发放了额度", act_models: "更改了模型试点",
    act_revoke_key: "撤销了一个密钥", ev_tier: "调用额度的等级改为：{tier}", ev_admin: "管理操作：{action}", e_admin: "只有控制台的管理员可以这样做。", e_user: "这不是一个账户编号。",
    e_amount: "数量应是 1 到 10,000,000 之间的整数。",
    // the tiers' allowances and a person's own, set by an administrator (roles.rs, ADR 0044)
    admin_tiers_title: "各等级的调用额度", admin_tiers_intro: "每个等级每天可调用多少次、可同时进行多少个，适用于该等级的所有账户。在这里保存的数值取代部署时的数值，一分钟内对所有账户生效；设了自己额度的账户仍按它自己的。",
    admin_a_day: "每天", admin_at_once: "同时", admin_deployed: "部署时：每天 {n} 次，同时 {c} 个", admin_tiers_set: "由 {who} 于 {when} 设定。", admin_by_owner: "所有者令牌",
    admin_tiers_deployed_now: "现在用的是部署时的数值。", admin_save: "保存", admin_use_deployed: "恢复部署时的数值",
    admin_bounds: "每天：0 到 1,000,000 之间的整数（0 即不能调用）；同时：1 到 100。每个密钥最多同时 {k} 个、每个组织最多同时 {o} 个，这两条仍然有效。", admin_own_title: "此账户自己的额度",
    admin_own_note: "留空的一项按等级的数值（每天 {n} 次，同时 {c} 个）。这里设的数值只属于此账户，取代其等级的数值，不论它是什么等级。", admin_own_clear: "恢复为等级的额度", act_allowance_tiers: "更改了各等级的额度",
    act_allowance_person: "设定了某账户自己的额度", e_allowance: "每天的次数应是 0 到 1,000,000 之间的整数，同时进行的数量应是 1 到 100 之间的整数。",
    allowance_own: "管理员为这个账户设定了自己的额度：每天 {n} 次，可同时进行 {c} 个；对话、证据检索和引文核验共用，按 UTC 零点（新加坡时间 08:00）重置。", allowance_at_once: "你的调用最多可同时进行 {c} 个。",
  },
  en: {
    brand: "TaoChronos · Console", signout: "Sign out", foot: "TaoChronos · IMPF-AI", chat: "Research assistant",
    signin: "Sign in", register: "Register", passkey_signin: "Sign in with a passkey", or_email: "or with an email code", email: "Email",
    send_code: "Send code", code_sent: "A code was sent to {email} (valid for 10 minutes). Nothing? Check your spam folder, or resend in a moment.",
    code: "Code (8 digits)", verify: "Confirm", resend: "Resend", resend_in: "Resend in {s} s", back: "Back",
    closed: "Registration is closed for now.", make_passkey: "Create a passkey", skip_passkey: "Not now: sign in by email",
    passkey_why: "A passkey stays on your device or in your password manager, is confirmed with your fingerprint, face or device PIN, and cannot be phished. Creating live API keys and removing keys need one.",
    recovery_title: "Recovery codes", recovery_why: "Each code works once. If you lose your passkey, sign in with an email code and one of these. Save them now: they are not shown again.",
    saved: "I have saved them", second_title: "A passkey guards this account", second_why: "Your mailbox alone does not open it. Enter a recovery code, or go back and sign in with your passkey.",
    recovery_code: "Recovery code", overview: "Overview", keys: "API keys", usage: "Usage", security: "Security",
    allowance: "Daily API allowance", allowance_used: "Used", allowance_flight: "In flight", allowance_left: "Available", allowance_reset: "Resets",
    allowance_why: "Chat, evidence search and citation verification share this allowance: {n} a day, renewed at 00:00 UTC (08:00 in Singapore). More keys, projects or organisations do not add to it.",
    allowance_off: "Executions are suspended for this account.", account_id: "Account id: {id}", owner: "Owner", you: "you", unbound: "unbound (create a new key)",
    key_quota_note: "Calls with this key count against your daily allowance; another key does not add to it.", recent: "Recent requests", product_model: "Product · model",
    outcome: "Outcome", counted: "Counted", tokens: "Tokens (in / out)", yes: "yes", no: "no", unknown: "unknown",
    st_succeeded: "succeeded", st_failed: "failed", st_cancelled: "cancelled", st_unknown: "outcome unknown", st_admitted: "running", st_released: "not run",
    no_requests: "No requests yet.",
    org: "Organisation", org_id: "Organisation id: {id} (quote it when you ask for credits or write to us)", credits: "Available credits", held: "Held in flight", today: "Today", calls: "Calls", spent: "Spent",
    new_key: "New key", key_name: "Name", environment: "Environment", live: "Live (spends credits)", test: "Test (a few free calls a day)",
    scopes: "Scopes", create: "Create", key_once: "This is the only time the key is shown. Keep it in your server's secret store — never in a web page or a repository.",
    copy: "Copy", copied: "Copied", revoke: "Revoke", revoked: "Revoked", never: "never", name: "Name", shown: "Key",
    created: "Created", last_used: "Last used", status: "Status", active: "Active", no_keys: "No keys yet.",
    day: "Day", product: "Product", env: "Env", failed: "Failed", refused: "Refused", no_usage: "No calls in this period.",
    passkeys: "Passkeys", add_passkey: "Add a passkey", remove: "Remove", synced: "synced", device_bound: "this device only",
    recovery_left: "Recovery codes left: {n}", renew: "New recovery codes", sessions: "Signed-in devices", this_device: "this device",
    end: "Sign out", end_others: "Sign out all other devices", change_email: "Change email", new_email: "New email", events: "Recent security events",
    no_passkey_yet: "This account has no passkey: its mailbox alone opens it. Add one to make it safer — and to create live keys.",
    stepup_needed: "This step needs your passkey.", confirm_passkey: "Confirm with a passkey", unsupported: "This browser does not support passkeys.",
    done: "Done", email_changed: "Email changed.", saved_ok: "Saved.",
    ev_registered: "Registered", ev_signed_in: "Signed in", ev_passkey_added: "Passkey added", ev_passkey_removed: "Passkey removed",
    ev_recovery_used: "Recovery code used", ev_recovery_renewed: "Recovery codes renewed", ev_email_changed: "Email changed",
    ev_session_ended: "A device signed out", ev_sessions_ended: "Other devices signed out",
    e_email: "Not a valid email address (write the domain in ASCII, e.g. xn--…).", e_code: "Wrong code; {left} attempts left.",
    e_attempts: "Too many wrong codes: please start again.", e_expired: "The code has expired: resend it.", e_flow: "This verification is over: please start again.",
    e_cooldown: "Please wait a moment before resending.", e_sends: "This verification sent all the mail it may: please start again.", e_address: "Too much mail to this address: try later.",
    e_network: "Too many requests from this network: try later.", e_service: "Today's verification mail is spent: try tomorrow.", e_closed: "Registration is closed for now.",
    e_grant: "This step has expired: please start again.", e_taken: "Another account uses this address.", e_recovery: "Wrong or used recovery code.",
    e_session: "Please sign in.", e_stepup: "Confirm with your passkey.", e_no_passkey: "Add a passkey to the account first.", e_fresh: "This step needs proof that the mailbox is still yours: sign out and sign in again with an email code (a password does not count); within ten minutes you can then add your first passkey or change the address.",
    e_same: "That is the current address.", e_turnstile: "The human check failed: please retry.", e_origin: "Wrong origin.", e_unavailable: "The service is unavailable: try later.",
    e_credits: "Not enough credits.", e_passkey: "The passkey was not accepted ({r}).", e_cancelled: "Cancelled.", e_other: "Something went wrong ({r}).",
    e_account: "Too many address changes for this account: try later.", e_scope: "Choose at least one scope.", e_role: "Your role in this organisation does not allow this.",
    e_limit: "A monthly limit is a whole number.", e_expires: "Expiry is 1 to 3650 days.",
    password: "Password", or_password: "or with your email and password", by_code: "Sign in with an email code (also if you forgot your password)",
    set_password: "Set a password", password_optional: "Password (optional)", password_again: "Type the password again",
    password_why: "At least 15 characters; a sentence you can remember works well, in any script. Do not reuse one from elsewhere. With it you can sign in with your email and password, here and on the research assistant (chat.impf.ai).",
    password_count: "{n} / at least 15 characters", password_state: "Set; changed {when}", password_none: "No password yet: you sign in with an email code or a passkey.",
    password_guarded: "This account has a passkey: a password sign-in also asks for a recovery code, and changing the password needs your passkey.",
    current_password: "Current password", new_password: "New password", change_password: "Change password", remove_password: "Remove password",
    password_saved: "Password saved. Your other devices were signed out, and an email told you so.", password_removed_ok: "Password removed: sign in with an email code or a passkey from now on.",
    ev_password_set: "Password set", ev_password_changed: "Password changed", ev_password_removed: "Password removed",
    e_password: "Wrong email or password; {left} attempts left.", e_password_short: "A password needs at least 15 characters: a sentence you can remember works well.",
    e_password_long: "A password can have at most 128 characters.", e_password_repeated: "A password cannot be one character repeated.",
    e_password_characters: "A password cannot contain control characters.", e_password_address: "A password cannot be your email address.",
    e_password_breached: "This password appears in publicly leaked passwords: please choose another.", e_current: "The current password is wrong.",
    e_mismatch: "The two passwords do not match.",
    e_password_attempts: "Too many wrong passwords: password sign-in is paused for an hour. Sign in with an email code instead.",
    e_password_fresh: "Enter your current password. If you have none yet, sign out and sign in again with an email code: you can then set one within ten minutes.",
    // the console's administrators and tiers (roles.rs, ADR 0042); the developer guide
    admin: "Admin", tier: "Tier", tier_standard: "Standard", tier_super_vip: "Super VIP",
    allowance_vip: "Super VIP: {n} a day, {c} at once — chat, evidence search and citation verification together, renewed at 00:00 UTC (08:00 in Singapore).",
    dev_guide: "Developer guide", dev_guide_note: "How to call the API — keys, requests, the allowance and errors: the developer guide.",
    admin_title: "Administration · accounts and roles",
    admin_intro: "Only the console's administrators see this page. The repository's secret PLATFORM_ADMIN_EMAILS names the administrators, PLATFORM_SUPER_VIP_EMAILS the super VIPs; an administrator is a super VIP too. A change needs a passkey's touch (without a passkey, a sign-in with an email code in the last ten minutes), and is kept among your security events.",
    admin_accounts: "Accounts", admin_new: "New in 7 days", admin_role: "Role", admin_account: "Account", role_admin: "Administrator",
    role_super_vip: "Super VIP", no_account: "no account yet", admin_find: "Find an account", admin_find_hint: "Email address or account ID (usr_…)",
    admin_find_btn: "Find", admin_none: "No such account.", admin_registered: "Registered", admin_last_seen: "Last seen",
    admin_sessions: "Active sessions", admin_passkeys: "{n} passkeys", admin_with_password: "password set", admin_without_password: "no password",
    admin_listed_as: "Tier the lists give: {tier}", admin_is_admin: "Administrator", admin_suspend: "Stop this person's calls",
    admin_restore: "Let this person's calls run again", admin_suspended: "This person's calls are stopped.", admin_orgs: "Organisations",
    admin_view: "View", admin_org_title: "Organisation · {name}", admin_grant: "Grant credits", admin_grant_amount: "Amount",
    admin_grant_note: "Note (optional)", admin_granted: "{n} granted.", admin_models: "Model pilot",
    admin_models_state_on: "This organisation is in the pilot.", admin_models_state_off: "This organisation is not in the pilot.",
    admin_models_on: "Add to the pilot", admin_models_off: "Take out of the pilot",
    admin_models_note: "This matters only while the API's MODEL_API is pilot; with on, every key with chat:completions may use the models.",
    admin_members: "Members", admin_actions: "Administrators' steps", admin_done: "Done.", act_suspend: "stopped a person's calls", act_restore: "let a person's calls run again",
    act_credits: "granted credits", act_models: "changed the model pilot", act_revoke_key: "revoked a key",
    ev_tier: "Your allowance's tier is now: {tier}", ev_admin: "Administrator's step: {action}",
    e_admin: "Only the console's administrators may do this.", e_user: "That is not an account ID.",
    e_amount: "The amount is a whole number from 1 to 10,000,000.",
    // the tiers' allowances and a person's own, set by an administrator (roles.rs, ADR 0044)
    admin_tiers_title: "Each tier's allowance",
    admin_tiers_intro: "Calls a day and calls at once, for every account in the tier. What you save here replaces the deploy's numbers and reaches every account within a minute; an account given its own numbers keeps them.",
    admin_a_day: "A day", admin_at_once: "At once", admin_deployed: "Deployed: {n} a day, {c} at once", admin_tiers_set: "Set by {who}, {when}.",
    admin_by_owner: "the owner's token", admin_tiers_deployed_now: "The deploy's numbers are in force.", admin_save: "Save",
    admin_use_deployed: "Back to the deploy's numbers",
    admin_bounds: "A day: a whole number from 0 to 1,000,000 (0: no calls); at once: from 1 to 100. Each key still runs at most {k} at once, and each organisation {o}.",
    admin_own_title: "This account's own allowance",
    admin_own_note: "Leave a box empty for the tier's number ({n} a day, {c} at once). Numbers set here are this account's alone, in place of its tier's, whatever its tier.",
    admin_own_clear: "Back to the tier's", act_allowance_tiers: "changed the tiers' allowances",
    act_allowance_person: "set an account's own allowance",
    e_allowance: "Calls a day: a whole number from 0 to 1,000,000; calls at once: from 1 to 100.",
    allowance_own: "An administrator set this account's own allowance: {n} a day, {c} at once — chat, evidence search and citation verification together, renewed at 00:00 UTC (08:00 in Singapore).",
    allowance_at_once: "At most {c} of your calls run at once.",
  },
};

// the console in the site's sixteen languages (web/js/i18n.js has the same list): Chinese and English here, the rest in
// console-lang.js, loaded before this file.  The visitor's choice (?lang=, or the menu, kept in this browser), else the
// browser's first language the console has, else English.
const LANGUAGES = [
  { code: "zh", name: "简体中文", locale: "zh-CN", turnstile: "zh-cn" },
  { code: "zh-Hant", name: "繁體中文", locale: "zh-TW", turnstile: "zh-tw" },
  { code: "en", name: "English", locale: "en-GB", turnstile: "en" },
  { code: "fr", name: "Français", locale: "fr-FR", turnstile: "fr" },
  { code: "es", name: "Español", locale: "es-ES", turnstile: "es" },
  { code: "ru", name: "Русский", locale: "ru-RU", turnstile: "ru" },
  { code: "ar", name: "العربية", locale: "ar-u-nu-latn", rtl: true },
  { code: "ms", name: "Bahasa Melayu", locale: "ms-SG" },
  { code: "ja", name: "日本語", locale: "ja-JP", turnstile: "ja" },
  { code: "ko", name: "한국어", locale: "ko-KR", turnstile: "ko" },
  { code: "vi", name: "Tiếng Việt", locale: "vi-VN" },
  { code: "th", name: "ไทย", locale: "th-TH-u-ca-gregory-nu-latn" },
  { code: "hi", name: "हिन्दी", locale: "hi-IN-u-nu-latn" },
  { code: "sa", name: "संस्कृतम्", locale: "sa-IN-u-nu-latn" },
  { code: "he", name: "עברית", locale: "he-IL", rtl: true },
  { code: "de", name: "Deutsch", locale: "de-DE", turnstile: "de" },
];
Object.assign(T, globalThis.TC_CONSOLE_LANGS || {});
const CODES = LANGUAGES.map((l) => l.code).filter((c) => T[c]);

/** A browser's language tag as one of the console's (zh-TW → zh-Hant, en-SG → en), or null. */
function fromTag(tag) {
  const x = String(tag || "").toLowerCase();
  if (/^zh\b/.test(x)) return /hant|-tw|-hk|-mo/.test(x) ? "zh-Hant" : "zh";
  const base = x.split("-")[0] === "iw" ? "he" : x.split("-")[0];
  return CODES.includes(base) ? base : null;
}

let lang = (() => {
  try { const asked = new URLSearchParams(location.search).get("lang"); if (CODES.includes(asked)) return asked; } catch { /* no URL */ }
  try { const saved = localStorage.getItem("tc.console.lang"); if (CODES.includes(saved)) return saved; } catch { /* storage off */ }
  for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language]) if (fromTag(tag)) return fromTag(tag);
  return "en";
})();
const language = () => LANGUAGES.find((l) => l.code === lang) || LANGUAGES[2];
/** A string in the page's language: else in English (else Chinese), its {names} filled. */
const t = (k, vars = {}) => String(T[lang]?.[k] ?? T.en[k] ?? T.zh[k] ?? k).replace(/\{(\w+)\}/g, (_, v) => String(vars[v] ?? ""));

// ------------------------------------------------------------------ the DOM, as text
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
const app = document.getElementById("app");
const show = (...nodes) => app.replaceChildren(...nodes);
const msg = (kind, text) => h("p", { class: `msg ${kind}`, role: kind === "error" ? "alert" : "status" }, text);

function errorText(r) {
  const reason = r?.error || "other";
  if (reason.startsWith("passkey")) return t("e_passkey", { r: reason });
  if (`e_${reason}` in T.en) return t(`e_${reason}`, { left: r.left ?? "" });
  return t("e_other", { r: reason });
}

// ------------------------------------------------------------------ the server
async function api(method, path, body) {
  try {
    const res = await fetch(path, { method, credentials: "same-origin", headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, ...data };
  } catch {
    return { status: 0, ok: false, error: "unavailable" };
  }
}

// ------------------------------------------------------------------ passkeys
const b64u = {
  enc(buf) {
    const bytes = new Uint8Array(buf);
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  dec(text) {
    const s = String(text).replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(s + "===".slice((s.length + 3) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer;
  },
};
const passkeysWork = () => typeof window.PublicKeyCredential === "function" && !!navigator.credentials;
const ids = (list) => (list || []).map((c) => ({ ...c, id: b64u.dec(c.id) }));

function credentialJSON(cred) {
  const r = cred.response;
  const out = { id: cred.id, rawId: b64u.enc(cred.rawId), type: cred.type, authenticatorAttachment: cred.authenticatorAttachment || null,
    response: { clientDataJSON: b64u.enc(r.clientDataJSON) }, clientExtensionResults: cred.getClientExtensionResults?.() || {} };
  if (r.attestationObject) {
    out.response.attestationObject = b64u.enc(r.attestationObject);
    out.response.transports = typeof r.getTransports === "function" ? r.getTransports() : [];
  } else {
    out.response.authenticatorData = b64u.enc(r.authenticatorData);
    out.response.signature = b64u.enc(r.signature);
    out.response.userHandle = r.userHandle ? b64u.enc(r.userHandle) : null;
  }
  return out;
}

async function createPasskey(pk) {
  const publicKey = { ...pk, challenge: b64u.dec(pk.challenge), user: { ...pk.user, id: b64u.dec(pk.user.id) }, excludeCredentials: ids(pk.excludeCredentials) };
  return credentialJSON(await navigator.credentials.create({ publicKey }));
}

async function getPasskey(pk) {
  const publicKey = { ...pk, challenge: b64u.dec(pk.challenge), allowCredentials: ids(pk.allowCredentials) };
  return credentialJSON(await navigator.credentials.get({ publicKey }));
}

/** A passkey's touch on this session (a step-up): the session is strong for five minutes after it. */
async function touch() {
  const o = await api("POST", "/auth/stepup/options", {});
  if (!o.ok) return o;
  let credential;
  try { credential = await getPasskey(o.publicKey); } catch { return { ok: false, error: "cancelled" }; }
  return api("POST", "/auth/stepup/verify", { credential });
}

/** A step that may need a passkey's touch: asked once more after one.  (Not for a step that carries a Turnstile token,
 * which is good once: such a step asks for the touch first.) */
async function withTouch(step) {
  let r = await step();
  if (r.status === 403 && r.error === "stepup") {
    const v = await touch();
    if (!v.ok) return v;
    r = await step();
  }
  return r;
}

// ------------------------------------------------------------------ Turnstile, when the console has it
let config = { registration: "off", turnstile: null };
let turnstileReady = null;
function loadTurnstile() {
  if (!config.turnstile) return Promise.resolve(null);
  turnstileReady ||= new Promise((resolve) => {
    const s = h("script", { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", async: true });
    s.addEventListener("load", () => resolve(window.turnstile || null));
    s.addEventListener("error", () => resolve(null));
    document.head.append(s);
  });
  return turnstileReady;
}
async function widget(box, action) {
  const ts = await loadTurnstile();
  if (!ts) return () => "";
  const id = ts.render(box, { sitekey: config.turnstile, action, language: language().turnstile || "auto" });
  return () => ts.getResponse(id) || "";
}

// ------------------------------------------------------------------ passwords
/** A password as it is sent: Unicode's compatibility form (NFKC), so that what one keyboard types another types too. */
const normal = (p) => String(p || "").normalize("NFKC");

/** A new password's two fields, its count and its rules: `value()` is "" when none was typed, null when the two are not
 * a password (said in `out`). */
function newPassword(idPrefix, out, optional) {
  const first = h("input", { type: "password", id: `${idPrefix}-1`, autocomplete: "new-password", maxlength: 128 });
  const again = h("input", { type: "password", id: `${idPrefix}-2`, autocomplete: "new-password", maxlength: 128 });
  const count = h("span", { class: "small muted" });
  const tick = () => { count.textContent = t("password_count", { n: [...normal(first.value)].length }); };
  first.addEventListener("input", tick);
  tick();
  const value = () => {
    const a = normal(first.value), b = normal(again.value);
    if (optional && !a && !b) return "";
    if (a !== b) { out.replaceChildren(msg("error", t("e_mismatch"))); return null; }
    if ([...a].length < 15) { out.replaceChildren(msg("error", t("e_password_short"))); return null; }
    return a;
  };
  const rows = [h("label", { for: `${idPrefix}-1` }, optional ? t("password_optional") : t("new_password")), first, count,
    h("label", { for: `${idPrefix}-2` }, t("password_again")), again, h("p", { class: "muted small" }, t("password_why"))];
  return { rows, value, clear: () => { first.value = again.value = ""; tick(); } };
}

// ------------------------------------------------------------------ signed out
function signedOut(tab = "signin", note = null) {
  setWho(null);
  const tabs = h("div", { class: "tabs", role: "tablist" },
    h("button", { type: "button", role: "tab", "aria-selected": tab === "signin", onclick: () => signedOut("signin") }, t("signin")),
    h("button", { type: "button", role: "tab", "aria-selected": tab === "register", onclick: () => signedOut("register") }, t("register")));
  const body = h("div", { class: "stack" });
  if (tab === "signin" && passkeysWork()) {
    const out = h("div");
    body.append(h("button", { type: "button", class: "primary wide", onclick: async () => {
      const o = await api("POST", "/auth/passkey/options", {});
      if (!o.ok) return out.replaceChildren(msg("error", errorText(o)));
      let credential;
      try { credential = await getPasskey(o.publicKey); } catch { return out.replaceChildren(msg("error", t("e_cancelled"))); }
      const v = await api("POST", "/auth/passkey/verify", { credential });
      if (!v.ok) return out.replaceChildren(msg("error", errorText(v)));
      boot();
    } }, t("passkey_signin")), out, h("div", { class: "or" }, t("or_password")));
  }
  if (tab === "register" && config.registration !== "open") body.append(msg("warn", t("closed")));
  else if (tab === "register") body.append(emailForm("register"));
  else {
    // the address and the password; or a code to the address (a forgotten password too)
    const codeBox = h("div");
    body.append(passwordForm(), codeBox, h("button", { type: "button", class: "link", onclick: (e) => {
      e.currentTarget.remove();
      codeBox.replaceChildren(h("div", { class: "or" }, t("or_email")), emailForm("signin"));
    } }, t("by_code")));
  }
  show(h("section", { class: "card narrow" }, tabs, note, body));
}

function passwordForm() {
  const email = h("input", { type: "email", id: "pw-email", autocomplete: "username", required: true, inputmode: "email" });
  const password = h("input", { type: "password", id: "pw", autocomplete: "current-password", required: true, maxlength: 512 });
  const box = h("div");
  const out = h("div");
  let token = () => "";
  widget(box, "password").then((get) => { token = get; });
  const form = h("form", { class: "stack", onsubmit: async (e) => {
    e.preventDefault();
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    const r = await api("POST", "/auth/password/signin", { email: email.value, password: normal(password.value), turnstile: token() });
    button.disabled = false;
    // a token is good once: the widget gives the next try a new one
    if (config.turnstile && window.turnstile) try { window.turnstile.reset(box); } catch { /* not rendered */ }
    if (!r.ok) return out.replaceChildren(msg("error", r.error === "attempts" ? t("e_password_attempts") : errorText(r)));
    if (r.next === "second") return second(r.grant);
    boot();
  } }, h("label", { for: "pw-email" }, t("email")), email,
  h("label", { for: "pw" }, t("password")), password, box, h("button", { type: "submit", class: "primary wide" }, t("signin")), out);
  return form;
}

function emailForm(purpose) {
  const input = h("input", { type: "email", id: "email", autocomplete: "email webauthn", required: true, inputmode: "email" });
  const box = h("div");
  const out = h("div");
  let token = () => "";
  widget(box, purpose).then((get) => { token = get; });
  const form = h("form", { class: "stack", onsubmit: async (e) => {
    e.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    const r = await api("POST", `/auth/${purpose}/start`, { email: input.value, locale: lang, turnstile: token() });
    button.disabled = false;
    if (!r.ok) return out.replaceChildren(msg("error", errorText(r)));
    codeForm(purpose, r.flow, input.value.trim(), r.resend);
  } }, h("label", { for: "email" }, t("email")), input, box, h("button", { type: "submit", class: "primary wide" }, t("send_code")), out);
  return form;
}

function codeForm(purpose, flow, email, resendAt, onDone = null) {
  const input = h("input", { type: "text", id: "code", class: "code", inputmode: "numeric", autocomplete: "one-time-code", maxlength: 9, required: true });
  const out = h("div");
  const resend = h("button", { type: "button", class: "link" }, t("resend"));
  let until = resendAt;
  const tick = () => {
    const s = Math.ceil((until - Date.now()) / 1000);
    resend.disabled = s > 0;
    resend.textContent = s > 0 ? t("resend_in", { s }) : t("resend");
  };
  const timer = setInterval(() => { if (!document.body.contains(resend)) clearInterval(timer); else tick(); }, 1000);
  tick();
  resend.addEventListener("click", async () => {
    const r = await api("POST", "/auth/flow/resend", { flow });
    if (!r.ok) return out.replaceChildren(msg("error", errorText(r)));
    until = r.resend;
    tick();
    out.replaceChildren(msg("ok", t("code_sent", { email })));
  });
  const form = h("form", { class: "stack", onsubmit: async (e) => {
    e.preventDefault();
    const r = await api("POST", "/auth/flow/verify", { flow, code: input.value });
    if (!r.ok) return out.replaceChildren(msg("error", errorText(r)));
    clearInterval(timer);
    if (onDone) return onDone(r);
    if (r.next === "enroll") return enroll(r.grant, email);
    if (r.next === "second") return second(r.grant);
    boot();
  } }, msg("ok", t("code_sent", { email })), h("label", { for: "code" }, t("code")), input,
  h("div", { class: "row" }, h("button", { type: "submit", class: "primary" }, t("verify")), resend,
    h("button", { type: "button", class: "link", onclick: () => (onDone ? boot() : signedOut(purpose)) }, t("back"))), out);
  show(h("section", { class: "card narrow" }, form));
  input.focus();
}

function enroll(grant, email) {
  const out = h("div");
  // a password too, if one is typed: checked here, then by the console (its rules, the leaked ones) as the account is made
  const pw = newPassword("new-password", out, true);
  const make = async () => {
    const password = pw.value();
    if (password === null) return;
    const o = await api("POST", "/auth/register/options", { grant });
    if (!o.ok) return out.replaceChildren(msg("error", errorText(o)));
    let credential;
    try { credential = await createPasskey(o.publicKey); } catch { return out.replaceChildren(msg("error", t("e_cancelled"))); }
    const r = await api("POST", "/auth/register/complete", { grant, credential, name: deviceName(), email, password });
    if (!r.ok) return out.replaceChildren(msg("error", errorText(r)));
    recoveryCodes(r.recovery, boot);
  };
  const skip = async () => {
    const password = pw.value();
    if (password === null) return;
    const r = await api("POST", "/auth/register/complete", { grant, credential: null, email, password });
    if (!r.ok) return out.replaceChildren(msg("error", errorText(r)));
    boot();
  };
  show(h("section", { class: "card narrow stack" }, h("h2", {}, t("make_passkey")), h("p", { class: "muted" }, t("passkey_why")),
    ...pw.rows,
    passkeysWork() ? h("button", { type: "button", class: "primary wide", onclick: make }, t("make_passkey")) : msg("warn", t("unsupported")),
    h("button", { type: "button", class: "wide", onclick: skip }, t("skip_passkey")), out));
}

function second(grant) {
  const input = h("input", { type: "text", id: "recovery", autocomplete: "off", spellcheck: "false", required: true });
  const out = h("div");
  show(h("section", { class: "card narrow" }, h("form", { class: "stack", onsubmit: async (e) => {
    e.preventDefault();
    const r = await api("POST", "/auth/second", { grant, recovery: input.value });
    if (!r.ok) return out.replaceChildren(msg("error", errorText(r)));
    boot();
  } }, h("h2", {}, t("second_title")), h("p", { class: "muted" }, t("second_why")), h("label", { for: "recovery" }, t("recovery_code")), input,
  h("div", { class: "row" }, h("button", { type: "submit", class: "primary" }, t("verify")), h("button", { type: "button", class: "link", onclick: () => signedOut() }, t("back"))), out)));
}

function recoveryCodes(codes, then) {
  if (!codes || !codes.length) return then();
  show(h("section", { class: "card narrow stack" }, h("h2", {}, t("recovery_title")), h("p", { class: "muted" }, t("recovery_why")),
    h("div", { class: "codes" }, codes.map((c) => h("span", {}, c))),
    h("div", { class: "row" }, h("button", { type: "button", onclick: () => copy(codes.join("\n")) }, t("copy")),
      h("button", { type: "button", class: "primary", onclick: then }, t("saved")))));
}

function deviceName() {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${os} · ${new Date().toISOString().slice(0, 10)}` : new Date().toISOString().slice(0, 10);
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); } catch { /* the text stays selectable */ }
}

const when = (ms) => (ms ? new Date(ms).toLocaleString(language().locale, { dateStyle: "medium", timeStyle: "short" }) : t("never"));

// ------------------------------------------------------------------ signed in
function setWho(me) {
  const who = document.getElementById("who");
  const out = document.getElementById("signout");
  who.hidden = out.hidden = !me;
  who.textContent = me ? me.user.address : "";
}

let state = { me: null, org: null, tab: "overview" };
let renders = 0;

async function dashboard(me, tab = state.tab) {
  // a render a later one overtook (a second tab clicked before the first answered) shows nothing
  const render = ++renders;
  state = { ...state, me, tab };
  setWho(me);
  const orgId = me.orgs[0]?.id;
  const org = orgId ? await api("GET", `/console/org?org=${encodeURIComponent(orgId)}`) : null;
  if (render !== renders) return;
  state.org = org?.ok ? org : null;
  const names = ["overview", "keys", "usage", "security", ...(me.admin ? ["admin"] : [])];
  if (!names.includes(tab)) tab = state.tab = "overview";
  const tabs = h("div", { class: "tabs", role: "tablist" }, names.map((k) =>
    h("button", { type: "button", role: "tab", "aria-selected": tab === k, onclick: () => dashboard(state.me, k) }, t(k))));
  const panel = h("div");
  show(tabs, panel);
  const views = { overview, keys, usage, security, admin };
  await views[tab](panel, me, orgId);
}

async function allowanceCard(orgId) {
  const r = orgId ? await api("GET", `/console/allowance?org=${encodeURIComponent(orgId)}`) : null;
  const q = r?.ok ? r.quota : null;
  if (!q) return { card: h("section", { class: "card" }, h("h2", {}, t("allowance")), msg("warn", t("e_unavailable"))), requests: [] };
  const reset = new Date(q.reset * 1000).toLocaleTimeString(language().locale, { hour: "2-digit", minute: "2-digit" });
  return {
    card: h("section", { class: "card", id: "allowance" }, h("h2", {}, t("allowance")), q.suspended ? msg("error", t("allowance_off")) : null,
      h("div", { class: "stats" },
        h("div", { class: "stat" }, t("allowance_used"), h("b", { id: "allowance-used" }, `${q.used} / ${q.limit}`)),
        h("div", { class: "stat" }, t("allowance_flight"), h("b", {}, String(q.in_flight))),
        h("div", { class: "stat" }, t("allowance_left"), h("b", {}, String(q.remaining))),
        h("div", { class: "stat" }, t("allowance_reset"), h("b", {}, reset)),
        h("div", { class: "stat" }, t("tier"), h("b", { id: "tier" }, tierName(q.tier)))),
      // the numbers an administrator set for this account, else the tier's (ADR 0044)
      h("p", { class: "muted small", id: "allowance-note" }, q.own ? t("allowance_own", { n: q.limit, c: q.concurrency })
        : q.tier === "super_vip" ? t("allowance_vip", { n: q.limit, c: q.concurrency })
        : [t("allowance_why", { n: q.limit }), q.concurrency > 1 ? t("allowance_at_once", { c: q.concurrency }) : null].filter(Boolean).join(" "))),
    requests: r.requests || [],
  };
}

async function overview(panel, me, orgId) {
  const { card } = await allowanceCard(orgId);
  const o = state.org;
  const today = (o?.today || []).reduce((a, d) => ({ calls: a.calls + d.calls, credits: a.credits + d.credits }), { calls: 0, credits: 0 });
  panel.append(
    me.passkeys.length ? null : msg("warn", t("no_passkey_yet")), card,
    h("section", { class: "card" }, h("h2", {}, `${t("org")} · ${o?.org?.name ?? "—"}`),
      o?.org?.id ? h("p", { class: "muted small", id: "org-id" }, t("org_id", { id: o.org.id })) : null, o ? h("div", { class: "stats" },
      h("div", { class: "stat" }, t("credits"), h("b", {}, String(o.credits.available))),
      h("div", { class: "stat" }, t("held"), h("b", {}, String(o.credits.held))),
      h("div", { class: "stat" }, `${t("today")} · ${t("calls")}`, h("b", {}, String(today.calls))),
      h("div", { class: "stat" }, `${t("today")} · ${t("spent")}`, h("b", {}, String(today.credits)))) : msg("warn", t("e_unavailable"))));
}

function keys(panel, me, orgId) {
  const o = state.org;
  const out = h("div");
  const name = h("input", { type: "text", id: "key-name", maxlength: 64, required: true, value: "server" });
  const env = h("select", { id: "key-env" }, h("option", { value: "test" }, t("test")), h("option", { value: "live" }, t("live")));
  const scopes = ["chat:completions", "models:read", "evidence:search", "citations:verify", "usage:read"].map((s) => h("label", { class: "row small" },
    h("input", { type: "checkbox", value: s, checked: true }), s));
  const form = h("form", { class: "stack", onsubmit: async (e) => {
    e.preventDefault();
    const chosen = scopes.map((l) => l.querySelector("input")).filter((i) => i.checked).map((i) => i.value);
    const r = await withTouch(() => api("POST", "/console/keys", { org: orgId, environment: env.value, name: name.value, scopes: chosen }));
    if (!r.ok) return out.replaceChildren(msg("error", errorText(r)));
    out.replaceChildren(msg("warn", t("key_once")), h("p", { class: "secret" }, r.key), h("button", { type: "button", onclick: () => copy(r.key) }, t("copy")));
    const fresh = await api("GET", `/console/org?org=${encodeURIComponent(orgId)}`);
    if (fresh.ok) { state.org = fresh; list.replaceChildren(keyTable(orgId)); }
  } }, h("h2", {}, t("new_key")), h("label", { for: "key-name" }, t("key_name")), name, h("label", { for: "key-env" }, t("environment")), env,
  h("div", {}, h("label", {}, t("scopes")), scopes), h("p", { class: "muted small" }, t("key_quota_note")), h("button", { type: "submit", class: "primary" }, t("create")), out);
  const list = h("div", {}, keyTable(orgId));
  panel.append(h("section", { class: "card" }, form), h("section", { class: "card" }, h("h2", {}, t("keys")), o ? list : msg("warn", t("e_unavailable")),
    h("p", { class: "muted small" }, h("a", { href: guideUrl(), id: "guide-link" }, t("dev_guide_note")))));
}

function keyTable(orgId) {
  const all = state.org?.keys || [];
  if (!all.length) return h("p", { class: "muted" }, t("no_keys"));
  const mine = state.me?.user?.id;
  const ownerOf = (k) => (k.owner_binding !== "bound" ? h("span", { class: "tag off" }, t("unbound")) : k.owner === mine ? t("you") : h("code", {}, k.owner));
  return h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, [t("name"), t("shown"), t("env"), t("owner"), t("last_used"), t("status"), ""].map((x) => h("th", {}, x)))),
    h("tbody", {}, all.map((k) => h("tr", {},
      h("td", {}, k.name), h("td", {}, h("code", {}, k.shown)), h("td", {}, h("span", { class: `tag ${k.environment}` }, k.environment)),
      h("td", { class: "small" }, ownerOf(k)),
      h("td", { class: "small" }, when(k.last_used)), h("td", {}, k.revoked ? h("span", { class: "tag off" }, t("revoked")) : t("active")),
      h("td", {}, k.revoked ? null : h("button", { type: "button", class: "danger", onclick: async () => {
        const r = await withTouch(() => api("POST", "/console/keys/revoke", { org: orgId, id: k.id }));
        if (r.ok) dashboard(state.me, "keys");
        else alert(errorText(r));
      } }, t("revoke"))))))));
}

async function usage(panel, me, orgId) {
  const r = await api("GET", `/console/usage?org=${encodeURIComponent(orgId)}`);
  const rows = r.ok ? r.data : [];
  // the person's own latest requests: what ran, how it ended, whether it was counted
  const { requests } = await allowanceCard(orgId);
  const tokens = (u) => (u ? `${u.input_tokens ?? "?"} / ${u.output_tokens ?? "?"}` : t("unknown"));
  panel.append(h("section", { class: "card", id: "recent" }, h("h2", {}, t("recent")), !requests.length ? h("p", { class: "muted" }, t("no_requests")) :
    h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, [t("day"), t("product_model"), t("outcome"), t("counted"), t("tokens")].map((x) => h("th", {}, x)))),
      h("tbody", {}, requests.map((q) => h("tr", {}, h("td", { class: "small" }, when(q.created)),
        h("td", {}, q.model ? `${q.product} · ${q.model}` : q.product), h("td", {}, t(`st_${q.state}`)),
        h("td", {}, q.quota_consumed ? t("yes") : t("no")), h("td", { class: "small" }, tokens(q.usage)))))))));
  panel.append(h("section", { class: "card" }, h("h2", {}, t("usage")), !r.ok ? msg("error", errorText(r)) : !rows.length ? h("p", { class: "muted" }, t("no_usage")) :
    h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, [t("day"), t("product"), t("env"), t("calls"), t("counted"), t("spent"), t("failed"), t("refused")]
      .map((x, i) => h("th", { class: i > 2 ? "num" : "" }, x)))),
    h("tbody", {}, rows.slice().reverse().map((d) => h("tr", {}, h("td", {}, d.day), h("td", {}, d.product), h("td", {}, d.environment),
      ...[d.calls, d.quota_consumed ?? 0, d.credits, d.failed, d.refused].map((n) => h("td", { class: "num" }, String(n))))))))));
}

async function security(panel, me) {
  const out = h("div");
  const addPasskey = async () => {
    const o = await withTouch(() => api("POST", "/account/passkeys/options", {}));
    if (!o.ok) return out.replaceChildren(msg("error", errorText(o)));
    let credential;
    try { credential = await createPasskey(o.publicKey); } catch { return out.replaceChildren(msg("error", t("e_cancelled"))); }
    const r = await api("POST", "/account/passkeys", { credential, name: deviceName() });
    if (!r.ok) return out.replaceChildren(msg("error", errorText(r)));
    const fresh = await api("GET", "/account");
    recoveryCodes(r.recovery, () => dashboard(fresh, "security"));
  };
  const passkeyRows = me.passkeys.map((p) => h("tr", {}, h("td", {}, p.name), h("td", { class: "small" }, p.synced ? t("synced") : t("device_bound")),
    h("td", { class: "small hide-narrow" }, when(p.last_used)),
    h("td", {}, h("button", { type: "button", class: "danger", onclick: async () => {
      const r = await withTouch(() => api("POST", "/account/passkeys/remove", { id: p.id }));
      if (!r.ok) return out.replaceChildren(msg("error", errorText(r)));
      dashboard(await api("GET", "/account"), "security");
    } }, t("remove")))));
  const sessionRows = me.sessions.map((s) => h("tr", {}, h("td", {}, s.device || "—", s.current ? h("span", { class: "tag" }, ` ${t("this_device")}`) : null),
    h("td", { class: "small" }, s.place), h("td", { class: "small hide-narrow" }, when(s.seen)),
    h("td", {}, s.current ? null : h("button", { type: "button", onclick: async () => {
      await api("POST", "/account/sessions/end", { id: s.id });
      dashboard(await api("GET", "/account"), "security");
    } }, t("end")))));
  const email = h("input", { type: "email", id: "new-email", required: true });
  const box = h("div");
  let token = () => "";
  widget(box, "email_change").then((get) => { token = get; });
  const emailForm = h("form", { class: "stack", onsubmit: async (e) => {
    e.preventDefault();
    // the touch first, where a passkey guards the account: the request then goes once, with its one Turnstile token
    if (me.passkeys.length && !(me.session.strong_until > Date.now() + 10000)) {
      const v = await touch();
      if (!v.ok) return out.replaceChildren(msg("error", errorText(v)));
    }
    const r = await api("POST", "/account/email/start", { email: email.value, locale: lang, turnstile: token() });
    if (!r.ok) return out.replaceChildren(msg("error", errorText(r)));
    codeForm("email_change", r.flow, email.value.trim(), r.resend, async () => dashboard(await api("GET", "/account"), "security"));
  } }, h("label", { for: "new-email" }, t("new_email")), email, box, h("button", { type: "submit" }, t("change_email")));
  // the password: set, changed or removed — the current one asked for when there is one (a fresh session need not)
  const pwOut = h("div");
  const hasPassword = Boolean(me.password?.set);
  const current = h("input", { type: "password", id: "current-password", autocomplete: "current-password", maxlength: 512 });
  const pw = newPassword("account-password", pwOut, false);
  const passwordStep = (path, body) => withTouch(() => api("POST", path, body));
  const said = (r) => (r.error === "fresh" ? t("e_password_fresh") : r.error === "attempts" ? t("e_password_attempts") : errorText(r));
  const pwForm = h("form", { class: "stack", onsubmit: async (e) => {
    e.preventDefault();
    const password = pw.value();
    if (password === null) return;
    const r = await passwordStep("/account/password", { password, current: normal(current.value) });
    if (!r.ok) return pwOut.replaceChildren(msg("error", said(r)));
    pw.clear();
    current.value = "";
    const fresh = await api("GET", "/account");
    await dashboard(fresh, "security");
    document.getElementById("password-out")?.replaceChildren(msg("ok", t("password_saved")));
  } }, hasPassword ? [h("label", { for: "current-password" }, t("current_password")), current] : null, ...pw.rows,
  h("div", { class: "row" }, h("button", { type: "submit", class: "primary" }, hasPassword ? t("change_password") : t("set_password")),
    hasPassword ? h("button", { type: "button", class: "danger", onclick: async () => {
      const r = await passwordStep("/account/password/remove", { current: normal(current.value) });
      if (!r.ok) return pwOut.replaceChildren(msg("error", said(r)));
      await dashboard(await api("GET", "/account"), "security");
      document.getElementById("password-out")?.replaceChildren(msg("ok", t("password_removed_ok")));
    } }, t("remove_password")) : null), h("div", { id: "password-out" }, pwOut));
  const events = await api("GET", "/account/events");
  panel.append(
    h("section", { class: "card" }, h("h2", {}, t("passkeys")), h("p", { class: "muted small", id: "account-id" }, t("account_id", { id: me.user.id })),
      me.passkeys.length ? h("table", {}, h("tbody", {}, passkeyRows)) : msg("warn", t("no_passkey_yet")),
      h("div", { class: "row" }, passkeysWork() ? h("button", { type: "button", class: "primary", onclick: addPasskey }, t("add_passkey")) : msg("warn", t("unsupported")),
        me.passkeys.length ? h("button", { type: "button", onclick: async () => {
          const r = await withTouch(() => api("POST", "/account/recovery/renew", {}));
          if (!r.ok) return out.replaceChildren(msg("error", errorText(r)));
          recoveryCodes(r.recovery, () => dashboard(state.me, "security"));
        } }, t("renew")) : null),
      me.passkeys.length ? h("p", { class: "muted small" }, t("recovery_left", { n: me.recovery_left })) : null, out),
    h("section", { class: "card" }, h("h2", {}, t("sessions")), h("div", { class: "scroll" }, h("table", {}, h("tbody", {}, sessionRows))),
      me.sessions.length > 1 ? h("button", { type: "button", onclick: async () => {
        await api("POST", "/account/sessions/end-others", {});
        dashboard(await api("GET", "/account"), "security");
      } }, t("end_others")) : null),
    h("section", { class: "card" }, h("h2", {}, t("password")),
      h("p", { class: "muted small" }, hasPassword ? t("password_state", { when: when(me.password.changed) }) : t("password_none")),
      me.passkeys.length ? h("p", { class: "muted small" }, t("password_guarded")) : null, pwForm),
    h("section", { class: "card" }, h("h2", {}, t("change_email")), h("p", { class: "muted small" }, me.user.address), emailForm),
    h("section", { class: "card" }, h("h2", {}, t("events")), h("table", {}, h("tbody", {}, (events.ok ? events.events || [] : [])
      .map((e) => h("tr", {}, h("td", { class: "small" }, when(e.ts)),
        h("td", {}, t(`ev_${e.kind}`, { tier: tierName(e.detail?.tier), action: e.detail?.action ? t(`act_${e.detail.action}`) : "" }))))))));
}

// ------------------------------------------------------------------ the console's administrators (roles.rs, ADR 0042)
const tierName = (tier) => t(tier === "super_vip" ? "tier_super_vip" : "tier_standard");
const guideUrl = () => `https://chat.impf.ai/developers?lang=${encodeURIComponent(lang)}`;

async function admin(panel) {
  const o = await api("GET", "/console/admin/overview");
  const found = h("div", { id: "admin-person" });
  const orgBox = h("div", { id: "admin-org" });
  const input = h("input", { type: "text", id: "admin-q", placeholder: t("admin_find_hint"), "aria-label": t("admin_find_hint"), autocomplete: "off", spellcheck: "false" });
  const find = async (q) => {
    if (!q) return;
    input.value = q;
    const p = await api("GET", `/console/admin/person?q=${encodeURIComponent(q)}`);
    found.replaceChildren(p.ok ? person(p) : msg("error", errorText(p)));
  };
  /** A change: a passkey's touch first when the session needs one; what it did, then what is now. */
  const act = async (out, path, body, then) => {
    const r = await withTouch(() => api("POST", path, body));
    if (!r.ok) return out.replaceChildren(msg("error", errorText(r)));
    await then();
  };

  function person(p) {
    if (!p.found) return msg("warn", t("admin_none"));
    const u = p.user;
    const q = p.allowance?.quota;
    const out = h("div", { id: "admin-person-out" });
    const requests = p.allowance?.requests || [];
    return h("div", { class: "stack" },
      h("h3", {}, u.address), h("p", { class: "muted small" }, t("account_id", { id: u.id })),
      h("div", { class: "stats" },
        h("div", { class: "stat" }, t("admin_registered"), h("b", {}, when(u.created))),
        h("div", { class: "stat" }, t("admin_last_seen"), h("b", {}, when(p.last_seen))),
        h("div", { class: "stat" }, t("admin_sessions"), h("b", {}, String(p.sessions))),
        h("div", { class: "stat" }, t("tier"), h("b", { id: "admin-tier" }, tierName(q?.tier || p.tier)))),
      h("p", { class: "small" }, [t("admin_passkeys", { n: p.passkeys }), p.password ? t("admin_with_password") : t("admin_without_password"),
        p.roles?.admin ? t("admin_is_admin") : null, t("admin_listed_as", { tier: tierName(p.roles?.listed_tier) })].filter(Boolean).join(" · ")),
      q ? h("div", { class: "stats" },
        h("div", { class: "stat" }, t("allowance_used"), h("b", { id: "admin-used" }, `${q.used} / ${q.limit}`)),
        h("div", { class: "stat" }, t("admin_at_once"), h("b", { id: "admin-concurrency" }, String(q.concurrency))),
        h("div", { class: "stat" }, t("allowance_flight"), h("b", {}, String(q.in_flight))),
        h("div", { class: "stat" }, t("allowance_left"), h("b", {}, String(q.remaining)))) : null,
      q ? ownForm(u, q, out) : null,
      q?.suspended ? msg("error", t("admin_suspended")) : null,
      h("div", { class: "row" }, q?.suspended
        ? h("button", { type: "button", class: "primary", id: "admin-restore", onclick: () => act(out, "/console/admin/person/restore", { user: u.id }, () => find(u.id)) }, t("admin_restore"))
        : h("button", { type: "button", class: "danger", id: "admin-suspend", onclick: () => act(out, "/console/admin/person/suspend", { user: u.id }, () => find(u.id)) }, t("admin_suspend"))),
      out,
      p.orgs?.length ? h("div", {}, h("h3", {}, t("admin_orgs")), h("div", { class: "scroll" }, h("table", {}, h("tbody", {}, p.orgs.map((g) => h("tr", {},
        h("td", {}, g.name), h("td", {}, h("code", {}, g.id)), h("td", {}, g.role),
        h("td", {}, h("button", { type: "button", class: "admin-view-org", onclick: () => showOrg(g.id) }, t("admin_view"))))))))) : null,
      h("h3", {}, t("recent")), !requests.length ? h("p", { class: "muted" }, t("no_requests")) :
        h("div", { class: "scroll" }, h("table", {}, h("tbody", {}, requests.map((r) => h("tr", {}, h("td", { class: "small" }, when(r.created)),
          h("td", {}, r.model ? `${r.product} · ${r.model}` : r.product), h("td", {}, t(`st_${r.state}`)), h("td", {}, r.quota_consumed ? t("yes") : t("no"))))))));
  }

  /** A person's own allowance (ADR 0044): each box empty for their tier's number. */
  function ownForm(u, q, out) {
    const tier = o.allowances?.tiers?.[q.tier];
    const box = (k, least, most) => h("input", { type: "number", id: `admin-own-${k}`, min: String(least), max: String(most), step: "1",
      value: q.own?.[k] ?? "", placeholder: tier ? String(tier[k]) : "", "aria-label": t(k === "limit" ? "admin_a_day" : "admin_at_once") });
    const limit = box("limit", 0, 1000000);
    const atOnce = box("concurrency", 1, 100);
    const read = (el) => (el.value.trim() === "" ? null : Number(el.value));
    const send = (body) => act(out, "/console/admin/person/allowance", { user: u.id, ...body }, () => find(u.id));
    return h("div", { class: "stack", id: "admin-own" }, h("h3", {}, t("admin_own_title")),
      h("p", { class: "muted small" }, t("admin_own_note", { n: tier?.limit ?? "—", c: tier?.concurrency ?? "—" })),
      h("form", { class: "row", onsubmit: (e) => { e.preventDefault(); send({ limit: read(limit), concurrency: read(atOnce) }); } },
        h("label", { for: "admin-own-limit" }, t("admin_a_day")), limit, h("label", { for: "admin-own-concurrency" }, t("admin_at_once")), atOnce,
        h("button", { type: "submit", class: "primary", id: "admin-own-save" }, t("admin_save")),
        q.own ? h("button", { type: "button", id: "admin-own-clear", onclick: () => send({ limit: null, concurrency: null }) }, t("admin_own_clear")) : null));
  }

  /** Each tier's allowance in place of the deploy's (ADR 0044), as the tiers' object has it now. */
  const tiersBox = h("div", { id: "admin-tiers-box" });
  function drawTiers(a, done = null) {
    if (!a?.tiers) return tiersBox.replaceChildren();
    o.allowances = a;
    const out = h("div", { id: "admin-tiers-out" }, done ? msg("ok", done) : null);
    const names = ["standard", "super_vip"];
    const boxes = Object.fromEntries(names.map((tier) => [tier, ["limit", "concurrency"].map((k) => h("input", { type: "number", id: `admin-${tier}-${k}`,
      min: k === "limit" ? "0" : "1", max: k === "limit" ? "1000000" : "100", step: "1", required: true, value: String(a.tiers[tier][k]),
      "aria-label": `${tierName(tier)} · ${t(k === "limit" ? "admin_a_day" : "admin_at_once")}` }))]));
    const save = async (body) => {
      const r = await withTouch(() => api("POST", "/console/admin/allowances", body));
      if (!r.ok) return out.replaceChildren(msg("error", errorText(r)));
      drawTiers({ ...r, at_once_also: r.at_once_also ?? a.at_once_also }, t("admin_done"));
    };
    const who = !a.set ? "" : a.set.by === "owner" ? t("admin_by_owner") : String(a.set.by || "").replace(/^admin:/, "");
    tiersBox.replaceChildren(h("section", { class: "card", id: "admin-tiers" },
      h("h2", {}, t("admin_tiers_title")), h("p", { class: "muted small" }, t("admin_tiers_intro")),
      h("form", { class: "stack", onsubmit: (e) => {
        e.preventDefault();
        save(Object.fromEntries(names.map((tier) => [tier, { limit: Number(boxes[tier][0].value), concurrency: Number(boxes[tier][1].value) }])));
      } },
      h("div", { class: "scroll" }, h("table", {},
        h("thead", {}, h("tr", {}, [t("tier"), t("admin_a_day"), t("admin_at_once"), ""].map((x) => h("th", {}, x)))),
        h("tbody", {}, names.map((tier) => h("tr", {}, h("td", {}, tierName(tier)), h("td", {}, boxes[tier][0]), h("td", {}, boxes[tier][1]),
          h("td", { class: "small muted" }, t("admin_deployed", { n: a.deployed[tier].limit, c: a.deployed[tier].concurrency }))))))),
      h("p", { class: "muted small" }, t("admin_bounds", { k: a.at_once_also?.key ?? "—", o: a.at_once_also?.organisation ?? "—" })),
      h("p", { class: "small", id: "admin-tiers-state" }, a.set ? t("admin_tiers_set", { who, when: when(a.set.at) }) : t("admin_tiers_deployed_now")),
      h("div", { class: "row" }, h("button", { type: "submit", class: "primary", id: "admin-tiers-save" }, t("admin_save")),
        a.set ? h("button", { type: "button", id: "admin-tiers-deployed", onclick: () => save({ deployed: true }) }, t("admin_use_deployed")) : null),
      out)));
  }

  /** What an administrator's step was about, as its record keeps it. */
  const stepDetail = (d) => {
    if (!d) return "";
    if (d.standard && d.super_vip) return ["standard", "super_vip"].map((tier) => `${tierName(tier)} ${d[tier].limit}/${d[tier].concurrency}`).join(" · ");
    if (d.deployed) return t("admin_use_deployed");
    const own = "limit" in d || "concurrency" in d ? `${d.limit ?? "—"}/${d.concurrency ?? "—"}` : null;
    return [d.user, d.org, d.key, d.credits, own].filter((x) => x !== undefined && x !== null).join(" · ");
  };

  async function showOrg(orgId, done = null) {
    const g = await api("GET", `/console/admin/org?org=${encodeURIComponent(orgId)}`);
    if (!g.ok) return orgBox.replaceChildren(h("section", { class: "card" }, msg("error", errorText(g))));
    const out = h("div", { id: "admin-org-out" }, done ? msg("ok", done) : null);
    const amount = h("input", { type: "number", id: "admin-credits", min: "1", max: "10000000", step: "1", required: true, placeholder: t("admin_grant_amount"), "aria-label": t("admin_grant_amount") });
    const note = h("input", { type: "text", id: "admin-note", maxlength: "200", placeholder: t("admin_grant_note"), "aria-label": t("admin_grant_note") });
    const access = !!g.org.model_access;
    orgBox.replaceChildren(h("section", { class: "card", id: "admin-org-card" },
      h("h2", {}, t("admin_org_title", { name: g.org.name })), h("p", { class: "muted small" }, t("org_id", { id: g.org.id })),
      h("div", { class: "stats" },
        h("div", { class: "stat" }, t("credits"), h("b", { id: "admin-available" }, String(g.credits.available))),
        h("div", { class: "stat" }, t("held"), h("b", {}, String(g.credits.held))),
        h("div", { class: "stat" }, t("status"), h("b", {}, g.org.status))),
      h("h3", {}, t("admin_grant")),
      h("form", { class: "row", onsubmit: async (e) => {
        e.preventDefault();
        const button = e.target.querySelector("button[type=submit]");
        const n = Number(amount.value);
        // one name for this grant, kept across a passkey's touch and a second click: it adds once
        const reference = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
        button.disabled = true;
        try {
          const r = await withTouch(() => api("POST", "/console/admin/org/credits", { org: orgId, credits: n, note: note.value.trim(), reference }));
          if (!r.ok) return out.replaceChildren(msg("error", errorText(r)));
          await showOrg(orgId, r.added ? t("admin_granted", { n }) : t("admin_done"));
        } finally {
          button.disabled = false;
        }
      } }, amount, note, h("button", { type: "submit", class: "primary" }, t("admin_grant"))),
      h("h3", {}, t("admin_models")), h("p", { class: "small" }, t(access ? "admin_models_state_on" : "admin_models_state_off")),
      h("p", { class: "muted small" }, t("admin_models_note")),
      h("button", { type: "button", id: "admin-models", onclick: () => act(out, "/console/admin/org/models", { org: orgId, access: !access }, () => showOrg(orgId, t("admin_done"))) },
        t(access ? "admin_models_off" : "admin_models_on")),
      h("h3", {}, t("admin_members")),
      h("div", { class: "scroll" }, h("table", {}, h("tbody", {}, (g.members || []).map((m) => h("tr", {},
        h("td", {}, h("button", { type: "button", class: "link", onclick: () => find(m.user) }, h("code", {}, m.user))), h("td", {}, m.role), h("td", {}, m.status)))))),
      h("h3", {}, t("keys")),
      !(g.keys || []).length ? h("p", { class: "muted" }, t("no_keys")) : h("div", { class: "scroll" }, h("table", {},
        h("thead", {}, h("tr", {}, [t("name"), t("shown"), t("env"), t("owner"), t("status"), ""].map((x) => h("th", {}, x)))),
        h("tbody", {}, g.keys.map((k) => h("tr", {}, h("td", {}, k.name), h("td", {}, h("code", {}, k.shown)),
          h("td", {}, h("span", { class: `tag ${k.environment}` }, k.environment)), h("td", { class: "small" }, k.owner ? h("code", {}, k.owner) : "—"),
          h("td", {}, k.revoked ? h("span", { class: "tag off" }, t("revoked")) : t("active")),
          h("td", {}, k.revoked ? null : h("button", { type: "button", class: "danger", onclick: () => act(out, "/console/admin/org/keys/revoke", { org: orgId, key: k.id },
            () => showOrg(orgId, t("admin_done"))) }, t("revoke")))))))),
      out));
    orgBox.scrollIntoView?.({ block: "start" });
  }

  panel.append(
    h("section", { class: "card" }, h("h2", {}, t("admin_title")), h("p", { class: "muted small" }, t("admin_intro")),
      !o.ok ? msg("error", errorText(o)) : h("div", { class: "stats" },
        h("div", { class: "stat" }, t("admin_accounts"), h("b", { id: "admin-accounts" }, String(o.accounts))),
        h("div", { class: "stat" }, t("admin_new"), h("b", {}, String(o.new_7d)))),
      o.ok && o.listed?.length ? h("div", { class: "scroll" }, h("table", { id: "admin-listed" },
        h("thead", {}, h("tr", {}, [t("admin_role"), t("email"), t("admin_account"), t("tier")].map((x) => h("th", {}, x)))),
        h("tbody", {}, o.listed.map((l) => h("tr", {},
          h("td", {}, t(l.role === "admin" ? "role_admin" : "role_super_vip")), h("td", {}, l.address),
          h("td", {}, l.user ? h("button", { type: "button", class: "link", onclick: () => find(l.user) }, h("code", {}, l.user)) : h("span", { class: "muted" }, t("no_account"))),
          h("td", {}, l.user ? tierName(l.tier) : "—")))))) : null,
      o.ok && o.actions?.length ? h("div", {}, h("h3", {}, t("admin_actions")), h("div", { class: "scroll" }, h("table", { id: "admin-actions" },
        h("tbody", {}, o.actions.map((a) => h("tr", {}, h("td", { class: "small" }, when(a.ts)), h("td", { class: "small" }, a.address || a.admin),
          h("td", {}, t(`act_${a.action}`) + (a.detail?.failed ? ` · ${t("failed")}` : "")),
          h("td", { class: "small" }, h("code", {}, stepDetail(a.detail)))))))))
        : null),
    tiersBox,
    h("section", { class: "card" }, h("h2", {}, t("admin_find")),
      h("form", { class: "row", id: "admin-find", onsubmit: (e) => { e.preventDefault(); find(input.value.trim()); } }, input,
        h("button", { type: "submit", class: "primary" }, t("admin_find_btn"))),
      found),
    orgBox);
  if (o.ok) drawTiers(o.allowances);
}

// ------------------------------------------------------------------ start
async function boot() {
  const root = document.documentElement;
  root.lang = lang === "zh" ? "zh-CN" : lang;
  root.dir = language().rtl ? "rtl" : "ltr";
  document.title = t("brand");
  for (const el of document.querySelectorAll("[data-t]")) el.textContent = t(el.dataset.t);
  const guide = document.getElementById("guide");
  if (guide) guide.href = guideUrl();
  const menu = document.getElementById("lang");
  if (!menu.options.length) {
    for (const l of LANGUAGES) if (T[l.code]) menu.append(h("option", { value: l.code, lang: l.code === "zh" ? "zh-CN" : l.code }, l.name));
  }
  menu.value = lang;
  const c = await api("GET", "/auth/config");
  if (c.ok) config = c;
  const me = await api("GET", "/account");
  if (me.status === 200) return dashboard(me);
  if (me.status === 401 || me.status === 403) return signedOut();
  show(h("section", { class: "card narrow" }, msg("error", errorText(me))));
}

document.getElementById("lang").addEventListener("change", (e) => {
  lang = e.target.value;
  try { localStorage.setItem("tc.console.lang", lang); } catch { /* storage off */ }
  boot();
});
document.getElementById("signout").addEventListener("click", async () => {
  await api("POST", "/auth/signout", {});
  state = { me: null, org: null, tab: "overview" };
  signedOut();
});
boot();
