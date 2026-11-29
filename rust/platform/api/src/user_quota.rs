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

use serde_json::{Value as Json, json};
use tao_edge::{DoSql, json as answer, now};
use tao_platform::accounts::{Error, Outcome};
use tao_platform::quota::{Admission, Admit, Completion, QuotaConfig, QuotaCore, Tier};
use tao_platform::review::{ReviewAdmit, ReviewConfig, ReviewCore, Spend};
use worker::{DurableObject, Env, Request, Response, Result, State, durable_object};

#[durable_object]
pub struct UserQuota {
    sql: DoSql,
    cfg: QuotaConfig,
    reviews: ReviewConfig,
}

fn s<'a>(v: &'a Json, k: &str) -> &'a str {
    v.get(k).and_then(Json::as_str).unwrap_or("")
}

fn opt_s<'a>(v: &'a Json, k: &str) -> Option<&'a str> {
    v.get(k).and_then(Json::as_str).filter(|x| !x.is_empty())
}

impl DurableObject for UserQuota {
    fn new(state: State, env: Env) -> Self {
        let cfg = QuotaConfig::from_vars(|k| tao_edge::var(&env, k));
        let reviews = ReviewConfig::from_vars(|k| tao_edge::var(&env, k));
        UserQuota { sql: DoSql(state.storage().sql()), cfg, reviews }
    }

    async fn fetch(&self, mut req: Request) -> Result<Response> {
        let op = req.path().trim_start_matches('/').to_string();
        let body: Json = serde_json::from_slice(&req.bytes().await?).unwrap_or(Json::Null);
        // from here on, nothing is awaited: one step
        let t = now();
        let core = QuotaCore::new(&self.sql, &self.cfg);
        let reviews = ReviewCore::new(&self.sql, &self.reviews, &core);
        let outcome =
            if op.starts_with("review_") { run_review(&reviews, &op, &body, t) } else { run(&core, &op, &body, t) };
        match outcome {
            Ok(v) => answer(200, &v, &[]),
            Err(Error::Refused(r)) => {
                // a refusal carries the day's allowance as it stands — the reviews' for a review's — for the caller's
                // headers
                let quota = if op.starts_with("review_") {
                    reviews.limits(t).ok().unwrap_or(Json::Null)
                } else {
                    core.ensure().ok().and_then(|_| core.limits(t).ok()).unwrap_or(Json::Null)
                };
                answer(
                    200,
                    &json!({ "refused": { "status": r.status, "type": r.kind, "code": r.code, "message": r.message, "retry": r.retry },
                        "quota": quota }),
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
                return Err(tao_platform::accounts::refused(
                    400,
                    "invalid_request",
                    "tier",
                    "tier: standard or super_vip",
                ));
            };
            core.set_tier(tier, opt_s(b, "by").unwrap_or("owner"), t)?;
            Ok(core.limits(t)?)
        }
        _ => Err(tao_platform::accounts::refused(404, "not_found", "op", "no such operation")),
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
