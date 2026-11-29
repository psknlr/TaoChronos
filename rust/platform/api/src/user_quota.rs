//! `UserQuota` — one Durable Object a registered person, named `user-quota:<user_id>`: their daily allowance of
//! executions and the record of each (tao_platform::quota).  It has no route: the API Worker reaches it once a key's
//! `Account` has said whose the key is, and the console Worker (through a binding to this class, `script_name`) for the
//! person whose session asks.  JSON over `POST https://do/<op>`, as `Account`.
//!
//! The name never holds a day, a model, a project or a key: each of those would be a second allowance.  The class is
//! never renamed for the same reason — a new namespace would be a fresh allowance for everyone.
//!
//! One more object of the class holds no person: `user-quota:@tiers` (no person's id begins with `@`) keeps the tiers'
//! allowances an administrator set (docs/adr/0043-administrators-set-the-allowances.md).  A person's object reads them
//! from it before a step that goes by them, at most once every `TIERS_REFRESH_SECONDS` (60), and keeps what it read:
//! when that object cannot be asked, it goes by what it read last — in its memory, else in its storage — and else by
//! the deploy's variables.

use std::cell::RefCell;

use serde_json::{Value as Json, json};
use tao_edge::{DoSql, call, json as answer, now, var};
use tao_platform::accounts::{AccountConfig, Error, Outcome, refused};
use tao_platform::quota::{Admission, Admit, Completion, Own, QuotaConfig, QuotaCore, Tier, Tiers};
use worker::{DurableObject, Env, Request, Response, Result, State, durable_object};

/// The object that keeps the tiers' allowances an administrator set: this class's, by a name no person's has.
pub use tao_platform::quota::TIERS_OBJECT;

/// After a failed reading of the tiers' object, how long a person's object goes by what it has before asking again.
const TIERS_RETRY_MS: i64 = 10_000;

#[durable_object]
pub struct UserQuota {
    sql: DoSql,
    cfg: QuotaConfig,
    env: Env,
    /// the tiers' allowances last read (or gone by after a failed reading), and from when this reading counts
    tiers: RefCell<Option<(Tiers, i64)>>,
}

fn s<'a>(v: &'a Json, k: &str) -> &'a str {
    v.get(k).and_then(Json::as_str).unwrap_or("")
}

fn opt_s<'a>(v: &'a Json, k: &str) -> Option<&'a str> {
    v.get(k).and_then(Json::as_str).filter(|x| !x.is_empty())
}

/// How long a reading of the tiers' allowances is gone by before they are read again (0: at every step — the tests').
pub fn tiers_refresh_ms(env: &Env) -> i64 {
    var(env, "TIERS_REFRESH_SECONDS")
        .and_then(|v| v.trim().parse::<i64>().ok())
        .filter(|v| (0..=3_600).contains(v))
        .unwrap_or(60)
        * 1000
}

/// The tiers' allowances' one object.
pub fn tiers_stub(env: &Env) -> Result<worker::Stub> {
    env.durable_object("USER_QUOTA")?.id_from_name(TIERS_OBJECT)?.get_stub()
}

/// The tiers' allowances as their object has them now, or None when it could not be asked.
pub async fn read_tiers(env: &Env) -> Option<Tiers> {
    match call(&tiers_stub(env).ok()?, "tiers", &json!({})).await {
        Ok((200, v)) => Tiers::read(&v["tiers"]),
        _ => None,
    }
}

/// The operations that are a person's and go by the tiers' allowances (the tiers' object's own, and a request's end or
/// record, do not).
fn personal(op: &str) -> bool {
    matches!(op, "admit" | "limits" | "recent" | "suspend" | "restore" | "set_tier" | "set_allowance")
}

impl DurableObject for UserQuota {
    fn new(state: State, env: Env) -> Self {
        let cfg = QuotaConfig::from_vars(|k| tao_edge::var(&env, k));
        UserQuota { sql: DoSql(state.storage().sql()), cfg, env, tiers: RefCell::new(None) }
    }

    async fn fetch(&self, mut req: Request) -> Result<Response> {
        let op = req.path().trim_start_matches('/').to_string();
        let body: Json = serde_json::from_slice(&req.bytes().await?).unwrap_or(Json::Null);
        // the tiers' allowances, read before the step when the last reading is old: the one thing awaited
        let personal = personal(&op);
        let fresh = self.tiers.borrow().is_some_and(|(_, at)| now() - at < tiers_refresh_ms(&self.env));
        let read = if personal && !fresh { Some(read_tiers(&self.env).await) } else { None };
        // from here on, nothing is awaited: one step
        let t = now();
        let mut core = QuotaCore::new(&self.sql, &self.cfg);
        if personal {
            let tiers = self.tiers_in_force(&core, read, t);
            core = core.with_tiers(tiers);
        }
        match run(&core, &op, &body, t) {
            Ok(mut v) => {
                // the tiers' allowances with the other bounds of calls at once, which no tier's numbers lift
                if op == "tiers" || op == "set_tiers" {
                    let a = AccountConfig::from_vars(|k| var(&self.env, k));
                    v["at_once_also"] = json!({ "key": a.key_concurrency, "organisation": a.org_concurrency });
                }
                answer(200, &v, &[])
            }
            Err(Error::Refused(r)) => {
                // a refusal carries the day's allowance as it stands, for the caller's headers
                let quota = if personal { core.ensure().ok().and_then(|_| core.limits(t).ok()) } else { None };
                answer(
                    200,
                    &json!({ "refused": { "status": r.status, "type": r.kind, "code": r.code, "message": r.message, "retry": r.retry },
                        "quota": quota.unwrap_or(Json::Null) }),
                    &[],
                )
            }
            Err(Error::Storage(e)) => {
                worker::console_error!("user quota storage {op}: {e}");
                answer(500, &json!({ "error": "storage" }), &[])
            }
        }
    }
}

impl UserQuota {
    /// The tiers' allowances this step goes by: those just read (kept, in memory and in storage); else those read
    /// before; else those kept in storage; else the deploy's.  A failed reading is not tried again for a while.
    fn tiers_in_force(&self, core: &QuotaCore, read: Option<Option<Tiers>>, t: i64) -> Tiers {
        let mut kept = self.tiers.borrow_mut();
        match read {
            // fresh enough: what was read before
            None => kept.map_or(core.tiers, |(tiers, _)| tiers),
            Some(Some(tiers)) => {
                *kept = Some((tiers, t));
                if let Err(e) = core.ensure().and_then(|_| core.saw_tiers(&tiers)) {
                    worker::console_error!("user quota: the tiers read were not kept: {e}");
                }
                tiers
            }
            Some(None) => {
                worker::console_error!("user quota: the tiers' object did not answer; going by what was read before");
                let tiers = kept
                    .map(|(tiers, _)| tiers)
                    .or_else(|| core.ensure().ok().and_then(|_| core.tiers_seen().ok().flatten()))
                    .unwrap_or(core.tiers);
                *kept = Some((tiers, t - tiers_refresh_ms(&self.env) + TIERS_RETRY_MS));
                tiers
            }
        }
    }
}

fn run(core: &QuotaCore, op: &str, b: &Json, t: i64) -> Outcome<Json> {
    match op {
        "admit" => {
            let a = Admit {
                request_id: s(b, "request_id"),
                org: s(b, "org"),
                project: s(b, "project"),
                env: s(b, "env"),
                product: s(b, "product"),
                model: opt_s(b, "model"),
                idem: opt_s(b, "idem"),
                request_hash: s(b, "request_hash"),
                lease_ms: b.get("lease_ms").and_then(Json::as_i64).unwrap_or(240_000),
            };
            Ok(match core.admit(&a, t)? {
                Admission::Admitted(q) => json!({ "admitted": q.to_json() }),
                Admission::Replay { request_id, status, body, quota } => {
                    json!({ "replay": { "request_id": request_id, "status": status, "body": body }, "quota": quota.to_json() })
                }
            })
        }
        "release" => Ok(json!({ "released": core.release(s(b, "request_id"), t)? })),
        "complete" => {
            let response = match (b.get("response_status").and_then(Json::as_u64), opt_s(b, "response")) {
                (Some(st), Some(body)) => Some((st as u16, body)),
                _ => None,
            };
            let c = Completion {
                outcome: s(b, "outcome"),
                http_status: b.get("http_status").and_then(Json::as_u64).unwrap_or(0) as u16,
                code: opt_s(b, "code"),
                input_tokens: b.get("input_tokens").and_then(Json::as_i64),
                output_tokens: b.get("output_tokens").and_then(Json::as_i64),
                streamed: b.get("streamed") == Some(&Json::Bool(true)),
                response,
            };
            Ok(json!({ "completed": core.complete(s(b, "request_id"), &c, t)? }))
        }
        "status" => Ok(json!({ "request": core.status(s(b, "request_id"), s(b, "org"), t)? })),
        "limits" => Ok(core.limits(t)?),
        "recent" => Ok(
            json!({ "quota": core.limits(t)?, "requests": core.recent(b.get("n").and_then(Json::as_i64).unwrap_or(20), t)? }),
        ),
        "suspend" | "restore" => {
            core.ensure()?;
            core.set_suspended(op == "suspend", opt_s(b, "by").unwrap_or("owner"), t)?;
            Ok(core.limits(t)?)
        }
        // the person's tier: the console's, from its secrets' lists (ADR 0042), or the owner's token by a person's id
        "set_tier" => {
            let Some(tier) = Tier::parse(s(b, "tier")) else {
                return Err(refused(400, "invalid_request", "tier", "tier: standard or super_vip"));
            };
            core.set_tier(tier, opt_s(b, "by").unwrap_or("owner"), t)?;
            Ok(core.limits(t)?)
        }
        // the person's own allowance, an administrator's (ADR 0043): each number in place of the tier's, or null for it
        "set_allowance" => {
            let Some(own) = Own::read(b) else {
                return Err(refused(
                    400,
                    "invalid_request",
                    "allowance",
                    "limit: a whole number from 0 to 1000000, or null for the tier's; concurrency: from 1 to 100, or null",
                ));
            };
            core.set_own(own, opt_s(b, "by").unwrap_or("owner"), t)?;
            Ok(core.limits(t)?)
        }
        // the tiers' object's own (TIERS_OBJECT): the tiers' allowances in force, the deploy's, who set them
        "tiers" => Ok(core.tiers_view()?),
        "set_tiers" => {
            let tiers = match b.get("tiers") {
                Some(Json::Null) => None,
                Some(v) => match Tiers::read(v) {
                    Some(tiers) => Some(tiers),
                    None => {
                        return Err(refused(
                            400,
                            "invalid_request",
                            "allowance",
                            "tiers: standard and super_vip, each limit 0–1000000 and concurrency 1–100; null for the deploy's",
                        ));
                    }
                },
                None => return Err(refused(400, "invalid_request", "allowance", "tiers: the two tiers, or null")),
            };
            core.set_tiers(tiers, opt_s(b, "by").unwrap_or("owner"), t)?;
            Ok(core.tiers_view()?)
        }
        _ => Err(refused(404, "not_found", "op", "no such operation")),
    }
}
