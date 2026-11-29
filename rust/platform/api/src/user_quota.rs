//! `UserQuota` — one Durable Object a registered person, named `user-quota:<user_id>`: their daily allowance of
//! executions and the record of each (tao_platform::quota).  It has no route: the API Worker reaches it once a key's
//! `Account` has said whose the key is, and the console Worker (through a binding to this class, `script_name`) for the
//! person whose session asks.  JSON over `POST https://do/<op>`, as `Account`.
//!
//! The name never holds a day, a model, a project or a key: each of those would be a second allowance.  The class is
//! never renamed for the same reason — a new namespace would be a fresh allowance for everyone.
//!
//! The same object keeps the person's scientific reviews (小道 · 科研综述: tao_platform::review, ADR 0043) — their own
//! allowance, one a UTC day for a standard person, in their own table: `review_*` operations, which the site Worker asks
//! through its binding to this class for the person whose session it verified.
//!
//! One more object of the class holds no person: `user-quota:@tiers` (no person's id begins with `@`) keeps the tiers'
//! allowances an administrator set (docs/adr/0044-administrators-set-the-allowances.md).  A person's object asks it
//! before a step that goes by them, at most once every `TIERS_REFRESH_SECONDS` (60) and one asking at a time, waiting
//! at most TIERS_WAIT_MS for the answer; and keeps what it read.  When that object does not answer in time, the step goes
//! by what was read last — in memory, else in storage — else by the deploy's variables, and asks again TIERS_RETRY_MS
//! later (tao_platform::quota::tiers_after).  The reviews' operations do not go by them: a review's allowance is its own.

use std::cell::{Cell, RefCell};
use std::time::Duration;

use futures_util::future::{Either, select};
use serde_json::{Value as Json, json};
use tao_edge::{DoSql, call, json as answer, now, var};
use tao_platform::accounts::{AccountConfig, Error, Outcome, refused};
use tao_platform::quota::{
    Admission, Admit, Completion, Own, QuotaConfig, QuotaCore, Tier, Tiers, TiersReading, tiers_after, tiers_fresh,
};
use tao_platform::review::{ReviewAdmit, ReviewConfig, ReviewCore, Spend};
use worker::{Delay, DurableObject, Env, Request, Response, Result, State, durable_object};

/// The object that keeps the tiers' allowances an administrator set: this class's, by a name no person's has.
pub use tao_platform::quota::TIERS_OBJECT;

/// How long the tiers' object is waited for, at most: past it, a step goes by what was read before.
pub const TIERS_WAIT_MS: u64 = 3_000;
/// After the tiers' object did not answer, how long what was read before is gone by before it is asked again.
pub const TIERS_RETRY_MS: i64 = 30_000;

#[durable_object]
pub struct UserQuota {
    sql: DoSql,
    cfg: QuotaConfig,
    reviews: ReviewConfig,
    env: Env,
    /// the tiers' allowances as last read (or gone by after the tiers' object did not answer)
    tiers: RefCell<Option<TiersReading>>,
    /// when an asking of the tiers' object began that has not ended (0: none): another step goes by what it has
    asking: Cell<i64>,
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

/// The tiers' allowances as their object has them now, or None when it did not answer, or not within TIERS_WAIT_MS.
pub async fn read_tiers(env: &Env) -> Option<Tiers> {
    let stub = tiers_stub(env).ok()?;
    let nothing = json!({});
    let asked = call(&stub, "tiers", &nothing);
    match select(Box::pin(asked), Box::pin(Delay::from(Duration::from_millis(TIERS_WAIT_MS)))).await {
        Either::Left((Ok((200, v)), _)) => Tiers::read(&v["tiers"]),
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
        let reviews = ReviewConfig::from_vars(|k| tao_edge::var(&env, k));
        UserQuota {
            sql: DoSql(state.storage().sql()),
            cfg,
            reviews,
            env,
            tiers: RefCell::new(None),
            asking: Cell::new(0),
        }
    }

    async fn fetch(&self, mut req: Request) -> Result<Response> {
        let op = req.path().trim_start_matches('/').to_string();
        let body: Json = serde_json::from_slice(&req.bytes().await?).unwrap_or(Json::Null);
        // the tiers' allowances, asked for before the step when the reading kept is old — the one thing awaited — and
        // by one step at a time: while an asking is under way, another goes by what was read before
        let personal = personal(&op);
        let refresh = tiers_refresh_ms(&self.env);
        let asked = now();
        let kept = *self.tiers.borrow();
        let under_way = asked - self.asking.get() < TIERS_WAIT_MS as i64 + 1_000;
        let read = if personal && !tiers_fresh(kept, asked, refresh) && !(kept.is_some() && under_way) {
            self.asking.set(asked);
            let r = read_tiers(&self.env).await;
            self.asking.set(0);
            Some(r)
        } else {
            None
        };
        // from here on, nothing is awaited: one step
        let t = now();
        let mut core = QuotaCore::new(&self.sql, &self.cfg);
        if personal {
            let tiers = self.tiers_in_force(&core, kept, read, asked, refresh);
            core = core.with_tiers(tiers);
        }
        let reviews = ReviewCore::new(&self.sql, &self.reviews, &core);
        let outcome =
            if op.starts_with("review_") { run_review(&reviews, &op, &body, t) } else { run(&core, &op, &body, t) };
        match outcome {
            Ok(mut v) => {
                // the tiers' allowances with the other bounds of calls at once, which no tier's numbers lift
                if op == "tiers" || op == "set_tiers" {
                    let a = AccountConfig::from_vars(|k| var(&self.env, k));
                    v["at_once_also"] = json!({ "key": a.key_concurrency, "organisation": a.org_concurrency });
                }
                answer(200, &v, &[])
            }
            Err(Error::Refused(r)) => {
                // a refusal carries the day's allowance as it stands — the reviews' for a review's — for the caller's
                // headers
                let quota = if op.starts_with("review_") {
                    reviews.limits(t).ok()
                } else if personal {
                    core.ensure().ok().and_then(|_| core.limits(t).ok())
                } else {
                    None
                };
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
    /// The tiers' allowances this step goes by (tao_platform::quota::tiers_after): without an asking, what was read
    /// before; after one, what it read — kept in memory, and in storage when it is not what is stored — or, when the
    /// object did not answer, what was read before, else what is stored, else the deploy's.
    fn tiers_in_force(
        &self,
        core: &QuotaCore,
        kept: Option<TiersReading>,
        read: Option<Option<Tiers>>,
        asked: i64,
        refresh: i64,
    ) -> Tiers {
        let Some(read) = read else {
            // fresh enough, or another step is asking: the latest reading, which that step may have just kept
            return self.tiers.borrow().or(kept).map_or(core.tiers, |r| r.tiers);
        };
        let seen = if read.is_none() && kept.is_none() {
            core.ensure().ok().and_then(|_| core.tiers_seen().ok().flatten())
        } else {
            None
        };
        let reading = tiers_after(kept, read, seen, core.tiers, asked, refresh, TIERS_RETRY_MS);
        match read {
            Some(tiers) => {
                if let Err(e) = core.ensure().and_then(|_| core.saw_tiers(&tiers)) {
                    worker::console_error!("user quota: the tiers read were not kept: {e}");
                }
            }
            None => {
                worker::console_error!("user quota: the tiers' object did not answer in time; going by what it has")
            }
        }
        *self.tiers.borrow_mut() = Some(reading);
        reading.tiers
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
        // the person's own allowance, an administrator's (ADR 0044): each number in place of the tier's, or null for it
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

fn int(v: &Json, k: &str) -> i64 {
    v.get(k).and_then(Json::as_i64).unwrap_or(0)
}

/// The reviews' operations (tao_platform::review): the site Worker's, for the person whose session it verified.
fn run_review(r: &ReviewCore, op: &str, b: &Json, t: i64) -> Outcome<Json> {
    let id = s(b, "review_id");
    match op {
        "review_limits" => Ok(r.limits(t)?),
        "review_admit" => r.admit(
            &ReviewAdmit {
                review_id: id,
                idem: opt_s(b, "idem"),
                request_hash: s(b, "request_hash"),
                channel: s(b, "channel"),
                summary: opt_s(b, "summary").unwrap_or("{}"),
            },
            t,
        ),
        "review_spend" => {
            let spend = Spend {
                input_tokens: int(b, "input_tokens"),
                output_tokens: int(b, "output_tokens"),
                tool_calls: int(b, "tool_calls"),
                candidates: int(b, "candidates"),
                fulltexts: int(b, "fulltexts"),
                revisions: int(b, "revisions"),
            };
            r.spend(id, opt_s(b, "call_id"), &spend, t)
        }
        "review_finish" => {
            Ok(json!({ "finished": r.finish(id, s(b, "outcome"), opt_s(b, "stage"), opt_s(b, "code"), t)? }))
        }
        "review_cancel" => Ok(json!({ "cancelled": r.cancel(id, t)? })),
        "review_release" => Ok(json!({ "released": r.release(id, t)? })),
        "review_status" => Ok(json!({ "review": r.status(id, t)? })),
        "review_list" => {
            Ok(json!({ "quota": r.limits(t)?, "reviews": r.list(b.get("n").and_then(Json::as_i64).unwrap_or(20), t)? }))
        }
        "review_hide" => Ok(json!({ "hidden": r.hide(id)? })),
        _ => Err(tao_platform::accounts::refused(404, "not_found", "op", "no such operation")),
    }
}
