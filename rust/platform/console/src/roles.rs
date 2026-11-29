//! The console's administrators and super VIPs (docs/adr/0042-administrators-and-super-vips.md).
//!
//! Two of the Worker's secrets name them by address — `PLATFORM_ADMIN_EMAILS` and `PLATFORM_SUPER_VIP_EMAILS`, the
//! repository's secrets of the same names, put by cloud/console/deploy.sh; addresses separated by commas, semicolons or
//! white space, read as the identity object reads an address (case and the like aside).
//!
//! * **A super VIP** has the larger daily allowance on the developer API (`SUPER_VIP_DAILY_LIMIT` and
//!   `SUPER_VIP_CONCURRENCY`, the API Worker's).  The tier is kept in the person's own allowance object (`UserQuota`,
//!   which every execution asks), given by this Worker: to the person who opens the console or the website (`/auth/me`),
//!   and to everyone the lists name once an instance of this Worker starts — so that a person who only calls the API is
//!   given it too, and one the lists no longer name is given the standard tier back.  The identity object keeps which
//!   tiers the console gave (a tier the owner's token gave by a person's id is the owner's, and left alone).
//! * **An administrator** is a super VIP, and may also, here: see the accounts and find one (by its address or id); see
//!   a person's allowance and latest requests, stop their executions or let them go on; set each tier's allowance (a
//!   day's executions and at once) in place of the deploy's, or a person's own in place of their tier's (ADR 0043); see
//!   an organisation; grant it credits, let it at the models or not, revoke one of its keys.  What changes something
//!   needs a passkey's touch within the last minutes (an administrator without a passkey: a sign-in by an email code
//!   within ten), and is kept before it is taken in the administrators' own record — which nothing prunes, and which
//!   every administrator sees — as well as among the administrator's account's events; a step that cannot be kept is
//!   not taken.  Their reading is limited per address as the console's changes are.  Nobody's secret is shown: no key,
//!   password or code.

use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};

use serde_json::{Value as Json, json};
use tao_edge::{call, json as answer, now, secret, var};
use tao_platform::accounts::is_user_id;
use tao_platform::email::normalize;
use tao_platform::quota::{Own, TIERS_OBJECT, Tiers};
use worker::wasm_bindgen::JsValue;
use worker::{Context, Env, Method, Request, Response, Result};

/// The two lists, as addresses' keys: sorted, each once.
pub struct Roles {
    pub admins: Vec<String>,
    pub vips: Vec<String>,
}

fn list(env: &Env, name: &str) -> Vec<String> {
    let text = secret(env, name).or_else(|| var(env, name)).unwrap_or_default();
    let mut keys: Vec<String> = text
        .split(|c: char| c == ',' || c == ';' || c.is_whitespace())
        .filter(|a| !a.is_empty())
        .filter_map(|a| normalize(a).map(|e| e.key))
        .collect();
    keys.sort();
    keys.dedup();
    keys.truncate(200);
    keys
}

impl Roles {
    pub fn read(env: &Env) -> Roles {
        Roles { admins: list(env, "PLATFORM_ADMIN_EMAILS"), vips: list(env, "PLATFORM_SUPER_VIP_EMAILS") }
    }

    fn key(address: &str) -> Option<String> {
        normalize(address).map(|e| e.key)
    }

    pub fn is_admin(&self, address: &str) -> bool {
        Self::key(address).is_some_and(|k| self.admins.contains(&k))
    }

    /// The tier the lists give an address: an administrator's and a super VIP's are the same.
    pub fn tier_of(&self, address: &str) -> &'static str {
        match Self::key(address) {
            Some(k) if self.admins.contains(&k) || self.vips.contains(&k) => "super_vip",
            _ => "standard",
        }
    }
}

/// An identity object's answer (`ok`), or None — refused or not answered.
async fn identity(env: &Env, op: &str, b: Json) -> Option<Json> {
    let stub = crate::identity(env).ok()?;
    match call(&stub, op, &b).await {
        Ok((200, v)) => v.get("ok").cloned(),
        _ => None,
    }
}

fn org_stub(env: &Env, org: &str) -> Result<worker::Stub> {
    env.durable_object("ACCOUNT")?.id_from_name(org)?.get_stub()
}

fn quota(env: &Env, user: &str) -> Result<worker::Stub> {
    env.durable_object("USER_QUOTA")?.id_from_name(&format!("user-quota:{user}"))?.get_stub()
}

/// The tiers' allowances' one object (the API Worker's: tao_platform::quota::TIERS_OBJECT).
fn tiers_object(env: &Env) -> Result<worker::Stub> {
    env.durable_object("USER_QUOTA")?.id_from_name(TIERS_OBJECT)?.get_stub()
}

/// A tier given to a person's allowance object, and kept by the identity object as the console's: a super VIP's kept as
/// being given before it is given (so that no tier the allowance holds is ever unknown to the console's record), then
/// as given; the standard tier's record taken away only once the allowance has it.  False: try again later — what is
/// recorded as being given is planned again.
pub async fn give(env: &Env, user: &str, tier: &str) -> bool {
    let Ok(q) = quota(env, user) else { return false };
    if tier == "super_vip"
        && identity(env, "roles_applied", json!({ "applied": [{ "user": user, "tier": tier, "begin": true }] }))
            .await
            .is_none()
    {
        return false;
    }
    let given = matches!(call(&q, "set_tier", &json!({ "tier": tier, "by": "console" })).await,
        Ok((200, v)) if v.get("refused").is_none());
    given && identity(env, "roles_applied", json!({ "applied": [{ "user": user, "tier": tier }] })).await.is_some()
}

/// The lists' sync, done in this instance; under way; and when it may be tried again after a failure.
static SYNCED: AtomicBool = AtomicBool::new(false);
static RUNNING: AtomicBool = AtomicBool::new(false);
static NEXT_TRY: AtomicI64 = AtomicI64::new(0);
/// The accounts a sync gives a tier to at most, at once: the rest are the next request's
const BATCH: usize = 25;

/// Once an instance, after the answer (the runtime's waitUntil): the lists' tier given to each account they name, and
/// the standard tier back to each the console made a super VIP that they no longer name — at most BATCH at a time; a
/// failure waits a minute before the next try.  No request waits for it.
pub fn sync_soon(ctx: &Context, env: &Env) {
    if SYNCED.load(Ordering::SeqCst) || now() < NEXT_TRY.load(Ordering::SeqCst) || RUNNING.swap(true, Ordering::SeqCst)
    {
        return;
    }
    let env = env.clone();
    let task = async move {
        let roles = Roles::read(&env);
        let done = match identity(&env, "roles_plan", json!({ "admins": roles.admins, "vips": roles.vips })).await {
            None => Some(false),
            Some(plan) => {
                let plan = plan["plan"].as_array().cloned().unwrap_or_default();
                let mut all = true;
                for p in plan.iter().take(BATCH) {
                    let (user, tier) = (p["user"].as_str().unwrap_or(""), p["tier"].as_str().unwrap_or(""));
                    if !give(&env, user, tier).await {
                        worker::console_error!("roles: {user} not yet {tier}");
                        all = false;
                    }
                }
                // more than a batch: the next request takes the rest, at once
                if !all {
                    Some(false)
                } else if plan.len() > BATCH {
                    None
                } else {
                    Some(true)
                }
            }
        };
        match done {
            Some(true) => SYNCED.store(true, Ordering::SeqCst),
            Some(false) => NEXT_TRY.store(now() + 60_000, Ordering::SeqCst),
            None => {}
        }
        RUNNING.store(false, Ordering::SeqCst);
        Ok::<_, JsValue>(JsValue::UNDEFINED)
    };
    // the runtime's own waitUntil, given a promise of the task (workers-rs's wait_until cannot outlive the handler:
    // api/src/chat.rs says why)
    let promise = worker::js_sys::futures::future_to_promise(task);
    if AsRef::<worker::worker_sys::Context>::as_ref(ctx).wait_until(&promise).is_err() {
        RUNNING.store(false, Ordering::SeqCst);
    }
}

/// The person `/auth/me` names given the tier the lists give their address, if the console has not; and told whether
/// they are an administrator, and their tier.
pub async fn me(env: &Env, roles: &Roles, mut me: Json) -> Json {
    let address = me["address"].as_str().unwrap_or("").to_string();
    let user = me["user"].as_str().unwrap_or("").to_string();
    let want = roles.tier_of(&address);
    if me["tier"].as_str() != Some(want) && !user.is_empty() && give(env, &user, want).await {
        me["tier"] = json!(want);
    }
    me["admin"] = json!(roles.is_admin(&address));
    me
}

/// The same for the console's own page (`/account`, the identity object's overview of the person).
pub async fn account(env: &Env, roles: &Roles, mut me: Json) -> Json {
    let address = me["user"]["address"].as_str().unwrap_or("").to_string();
    let user = me["user"]["id"].as_str().unwrap_or("").to_string();
    let want = roles.tier_of(&address);
    if me["tier"].as_str() != Some(want) && !user.is_empty() && give(env, &user, want).await {
        me["tier"] = json!(want);
    }
    me["admin"] = json!(roles.is_admin(&address));
    me
}

fn refused(status: u16, reason: &str) -> Result<Response> {
    answer(status, &json!({ "error": reason }), &[])
}

/// An answer of the API Worker's objects passed on: their refusal as the console says one.
fn relay(res: Result<(u16, Json)>) -> Result<Response> {
    match res {
        Ok((200, v)) => match v.get("refused") {
            Some(r) => answer(
                r["status"].as_u64().unwrap_or(400) as u16,
                &json!({ "error": r["code"], "message": r["message"] }),
                &[],
            ),
            None => answer(200, &v, &[]),
        },
        _ => refused(503, "unavailable"),
    }
}

fn is_org(v: &str) -> bool {
    tao_platform::keys::is_org_id(v)
}

/// /console/admin/…: for the console's administrators alone.
pub async fn admin(req: &Request, env: &Env, path: &str, body: &Json, token: &str, roles: &Roles) -> Result<Response> {
    let post = req.method() == Method::Post;
    // reading, per address as the console's changes are (route() limits every POST before it comes here)
    if !post
        && let Ok(limiter) = env.rate_limiter("AUTH_LIMIT")
        && !limiter.limit(crate::address(req)).await.map(|o| o.success).unwrap_or(true)
    {
        return answer(429, &json!({ "error": "network", "retry": 60 }), &[("Retry-After", "60".into())]);
    }
    let Some(me) = identity(env, "whoami", json!({ "token": token })).await else { return refused(401, "session") };
    let address = me["address"].as_str().unwrap_or("");
    if !roles.is_admin(address) {
        return refused(403, "admin");
    }
    let admin_id = me["user"].as_str().unwrap_or("").to_string();
    let url = req.url()?;
    let q = |k: &str| url.query_pairs().find(|(n, _)| n == k).map(|(_, v)| v.into_owned()).unwrap_or_default();
    let s = |k: &str| body.get(k).and_then(Json::as_str).unwrap_or("").trim().to_string();
    if post {
        // a change: a passkey's touch within the last minutes; without a passkey, a sign-in by an email code within ten
        let passkeys = me["passkeys"].as_u64().unwrap_or(0);
        if me["strong"] != json!(true) && !(passkeys == 0 && me["fresh"] == json!(true)) {
            return refused(403, if passkeys > 0 { "stepup" } else { "fresh" });
        }
    }
    // a step kept before it is taken: none is taken that the administrators' record does not hold; one that then
    // fails is kept as failed too (the object it is asked of is reached first: a step that cannot be asked is not kept)
    let log = |action: &'static str, detail: Json| {
        let admin_id = admin_id.clone();
        async move {
            identity(env, "admin_log", json!({ "admin": admin_id, "action": action, "detail": detail })).await.is_some()
        }
    };
    let failed = |action: &'static str, detail: Json| {
        let admin_id = admin_id.clone();
        async move {
            let mut d = detail;
            d["failed"] = json!(true);
            let _ = identity(env, "admin_log", json!({ "admin": admin_id, "action": action, "detail": d })).await;
        }
    };
    let ok = |res: &Result<(u16, Json)>| matches!(res, Ok((200, v)) if v.get("refused").is_none());
    match (post, path) {
        (false, "/console/admin/overview") => {
            let Some(mut o) =
                identity(env, "admin_overview", json!({ "admins": roles.admins, "vips": roles.vips })).await
            else {
                return refused(503, "unavailable");
            };
            // the tiers' allowances in force, the deploy's, and who set them
            if let Ok(stub) = tiers_object(env)
                && let Ok((200, v)) = call(&stub, "tiers", &json!({})).await
            {
                o["allowances"] = v;
            }
            answer(200, &o, &[])
        }
        (false, "/console/admin/person") => {
            let Some(p) = identity(env, "admin_person", json!({ "q": q("q") })).await else {
                return refused(503, "unavailable");
            };
            let mut p = p;
            if let Some(user) = p["user"]["id"].as_str().map(str::to_string) {
                let address = p["user"]["address"].as_str().unwrap_or("").to_string();
                p["roles"] = json!({ "admin": roles.is_admin(&address), "listed_tier": roles.tier_of(&address) });
                if let Ok(qs) = quota(env, &user)
                    && let Ok((200, v)) = call(&qs, "recent", &json!({ "n": 20 })).await
                {
                    p["allowance"] = v;
                }
            }
            answer(200, &p, &[])
        }
        (false, "/console/admin/org") => {
            let org = q("org");
            if !is_org(&org) {
                return refused(400, "org");
            }
            relay(call(&org_stub(env, &org)?, "summary", &json!({})).await)
        }
        (true, "/console/admin/person/suspend" | "/console/admin/person/restore") => {
            let user = s("user");
            if !is_user_id(&user) {
                return refused(400, "user");
            }
            let (op, action) = if path.ends_with("/suspend") { ("suspend", "suspend") } else { ("restore", "restore") };
            let stub = quota(env, &user)?;
            if !log(action, json!({ "user": user })).await {
                return refused(503, "audit");
            }
            let res = call(&stub, op, &json!({ "by": format!("admin:{admin_id}") })).await;
            if !ok(&res) {
                failed(action, json!({ "user": user })).await;
            }
            relay(res)
        }
        // each tier's allowance in place of the deploy's, both tiers at once; or the deploy's again
        (true, "/console/admin/allowances") => {
            let tiers = if body.get("deployed") == Some(&Json::Bool(true)) {
                None
            } else {
                match Tiers::read(body) {
                    Some(t) => Some(t),
                    None => return refused(400, "allowance"),
                }
            };
            let detail = tiers.map_or_else(|| json!({ "deployed": true }), |t| t.to_json());
            let stub = tiers_object(env)?;
            if !log("allowance_tiers", detail.clone()).await {
                return refused(503, "audit");
            }
            let res = call(
                &stub,
                "set_tiers",
                &json!({ "tiers": tiers.map(|t| t.to_json()), "by": format!("admin:{admin_id}") }),
            )
            .await;
            if !ok(&res) {
                failed("allowance_tiers", detail).await;
            }
            relay(res)
        }
        // a person's own allowance: each number in place of their tier's, or null for the tier's
        (true, "/console/admin/person/allowance") => {
            let user = s("user");
            if !is_user_id(&user) {
                return refused(400, "user");
            }
            let Some(own) = Own::read(body) else { return refused(400, "allowance") };
            let detail = json!({ "user": user, "limit": own.limit, "concurrency": own.concurrency });
            let stub = quota(env, &user)?;
            if !log("allowance_person", detail.clone()).await {
                return refused(503, "audit");
            }
            let res = call(
                &stub,
                "set_allowance",
                &json!({ "limit": own.limit, "concurrency": own.concurrency, "by": format!("admin:{admin_id}") }),
            )
            .await;
            if !ok(&res) {
                failed("allowance_person", detail).await;
            }
            relay(res)
        }
        (true, "/console/admin/org/credits") => {
            let org = s("org");
            let credits = body.get("credits").and_then(Json::as_i64).unwrap_or(0);
            // the page's own name for this grant, made once for it: the same grant sent twice adds once
            let reference = s("reference");
            if !is_org(&org) {
                return refused(400, "org");
            }
            if !(1..=10_000_000).contains(&credits) {
                return refused(400, "amount");
            }
            if !(8..=64).contains(&reference.len())
                || !reference.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            {
                return refused(400, "reference");
            }
            let note: String = s("note").chars().take(200).collect();
            let detail = json!({ "org": org, "credits": credits, "reference": reference });
            let stub = org_stub(env, &org)?;
            if !log("credits", detail.clone()).await {
                return refused(503, "audit");
            }
            let res = call(
                &stub,
                "credit",
                &json!({ "kind": "grant", "credits": credits, "reference": format!("admin:{admin_id}:{reference}"),
                    "note": if note.is_empty() { "admin grant".to_string() } else { note } }),
            )
            .await;
            if !ok(&res) {
                failed("credits", detail).await;
            }
            relay(res)
        }
        (true, "/console/admin/org/models") => {
            let org = s("org");
            if !is_org(&org) {
                return refused(400, "org");
            }
            let on = body.get("access") == Some(&Json::Bool(true));
            let stub = org_stub(env, &org)?;
            if !log("models", json!({ "org": org, "access": on })).await {
                return refused(503, "audit");
            }
            let res = call(&stub, "set_model_access", &json!({ "on": on })).await;
            if !ok(&res) {
                failed("models", json!({ "org": org, "access": on })).await;
            }
            relay(res)
        }
        (true, "/console/admin/org/keys/revoke") => {
            let (org, key) = (s("org"), s("key"));
            if !is_org(&org) || key.is_empty() || key.len() > 64 {
                return refused(400, "key");
            }
            let stub = org_stub(env, &org)?;
            if !log("revoke_key", json!({ "org": org, "key": key })).await {
                return refused(503, "audit");
            }
            let res = call(&stub, "revoke_key", &json!({ "key": key, "touched": true })).await;
            if !ok(&res) {
                failed("revoke_key", json!({ "org": org, "key": key })).await;
            }
            relay(res)
        }
        _ => refused(404, "not_found"),
    }
}
