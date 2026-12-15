//! 科研综述的额度 — Taot Scientific Review's own daily allowance (docs/adr/0043-taot-scientific-review.md): one review
//! admitted a UTC day for a standard person, a number the API Worker sets for a super VIP (`TAOT_REVIEW_VIP_DAILY_LIMIT`),
//! none for a suspended one.  It is kept in the person's own allowance object (`UserQuota`, `user-quota:<user_id>`)
//! beside their executions and counted apart from them: the executions' five a day stay five, and a review's many model
//! calls and searches are its own budget's.  Whichever browser, device, API key, project, organisation or model asks,
//! it is this one object and this one count — nothing in a request names another.
//!
//! A review is **admitted** once — the generation the person asked for — and all that follows is that review's: its
//! stages and their sections, its searches, its bounded revisions, a resumption, a repeat of the same request (its
//! `Idempotency-Key` with the same configuration).  Admitted, it counts whatever then happens to it — finished, failed,
//! cancelled, or never heard of again — unless the site, before anything of it was spent, says it could not be begun
//! (`release`).  Its day is the day it was admitted, and does not change at midnight.
//!
//! What it spends is counted here as it is spent (`spend`): what the site's literature gateway fetches for it, before it
//! is fetched — and only while its window is open (`window_ms` from its admission) —, its revision rounds, and the
//! tokens of its model calls, which its page reports, as long as it has not ended.  What it fetches and its revisions
//! are bounded (`Budget`): a spend that would pass a bound is refused whole, and nothing of it is counted.  Its
//! generation is not (ADR 0054): its tokens are counted, never refused — the model service's own limits bound them, and
//! the review's stages theirs.  A spend named by its call (`call_id`) is counted once: the same call asked again — a
//! page resuming after its answer was lost — is told so, and spends nothing more.
//!
//! Every method reads, decides and writes with no `await` in between, as the executions' do (`quota`): the admission is
//! one INSERT, a spend one UPDATE.

use serde_json::{Value as Json, json};

use crate::accounts::{Error, Outcome, Refusal, refused};
use crate::args;
use crate::quota::{QuotaCore, Tier};
use crate::sql::{Row, Sql, SqlError, SqlExt};
use crate::time::{DAY, day, to_midnight};

/// What bounds one review: what its searches may fetch, its revision rounds, what its page keeps to.  Its model's tokens
/// are not bounded (ADR 0054): they are counted (`Spend`), never refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Budget {
    /// the literature gateway's calls (a search, a record's lookup, a full text)
    pub tool_calls: i64,
    /// candidate records the searches may bring back, all searches together
    pub candidates: i64,
    /// full texts fetched
    pub fulltexts: i64,
    /// automatic revision rounds
    pub revisions: i64,
    /// articles read for detailed extraction, and the manuscript's length: the page keeps to them (no server resource)
    pub extracted: i64,
    pub words: i64,
}

#[derive(Debug, Clone)]
pub struct ReviewConfig {
    /// `TAOT_REVIEW_ENABLED` = "true": reviews are admitted at all.  Off when unset or anything else (cloud/api/wrangler.toml sets it)
    pub enabled: bool,
    /// why reviews are off although asked on: a setting that would take a guarantee away
    pub misconfigured: Option<&'static str>,
    pub daily_limit: i64,
    pub vip_daily_limit: i64,
    /// reviews of a person's running at once
    pub concurrency: i64,
    /// how long after its admission a review may fetch literature
    pub window_ms: i64,
    pub budget: Budget,
    /// how long an `Idempotency-Key` names its review (the executions' setting)
    pub replay_ms: i64,
    /// how long a review's record is kept: at least two days (its day's count), and a day past `replay_ms`
    pub keep_ms: i64,
}

impl ReviewConfig {
    pub fn from_vars(get: impl Fn(&str) -> Option<String>) -> Self {
        let num = |k: &str, default: i64, least: i64, most: i64| {
            get(k).and_then(|v| v.trim().parse::<i64>().ok()).filter(|v| (least..=most).contains(v)).unwrap_or(default)
        };
        let word = |k: &str| get(k).map(|v| v.trim().to_ascii_lowercase());
        // the two settings the proposal names that only one value keeps safe: sign-in always required, the day a UTC
        // day.  Any other value turns reviews off rather than weakening them.
        let misconfigured =
            match (word("TAOT_REVIEW_REQUIRE_AUTH").as_deref(), word("TAOT_REVIEW_RESET_TIMEZONE").as_deref()) {
                (Some(v), _) if v != "true" => Some("TAOT_REVIEW_REQUIRE_AUTH"),
                (_, Some(v)) if v != "utc" => Some("TAOT_REVIEW_RESET_TIMEZONE"),
                _ => None,
            };
        let replay_ms = num("IDEMPOTENCY_HOURS", 24, 1, 720) * 3_600_000;
        ReviewConfig {
            enabled: word("TAOT_REVIEW_ENABLED").as_deref() == Some("true") && misconfigured.is_none(),
            misconfigured,
            daily_limit: num("TAOT_REVIEW_DAILY_LIMIT", 1, 0, 100),
            vip_daily_limit: num("TAOT_REVIEW_VIP_DAILY_LIMIT", 3, 0, 1_000),
            concurrency: num("TAOT_REVIEW_MAX_CONCURRENT", 1, 1, 10),
            window_ms: num("TAOT_REVIEW_WINDOW_MINUTES", 30, 5, 240) * 60_000,
            budget: Budget {
                tool_calls: num("TAOT_REVIEW_MAX_TOOL_CALLS", 100, 1, 1_000),
                candidates: num("TAOT_REVIEW_MAX_CANDIDATES", 300, 10, 5_000),
                fulltexts: num("TAOT_REVIEW_MAX_FULLTEXTS", 30, 0, 500),
                revisions: num("TAOT_REVIEW_MAX_REVISIONS", 2, 0, 10),
                extracted: num("TAOT_REVIEW_MAX_EXTRACTED", 60, 1, 1_000),
                words: num("TAOT_REVIEW_MAX_WORDS", 6_000, 500, 50_000),
            },
            replay_ms,
            keep_ms: (num("REQUEST_RECORD_DAYS", 7, 2, 90) * DAY).max(replay_ms + DAY),
        }
    }
}

const SCHEMA: &[&str] = &[
    // one row a review admitted: its idempotency, its day, its window, what it spent, how it ended
    "CREATE TABLE IF NOT EXISTS reviews (review_id TEXT PRIMARY KEY, idem TEXT, request_hash TEXT NOT NULL,
      channel TEXT NOT NULL, day TEXT NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL, window_until INTEGER NOT NULL,
      finished INTEGER, stage TEXT, code TEXT, input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0,
      tool_calls INTEGER NOT NULL DEFAULT 0, candidates INTEGER NOT NULL DEFAULT 0, fulltexts INTEGER NOT NULL DEFAULT 0,
      revisions INTEGER NOT NULL DEFAULT 0, summary TEXT NOT NULL DEFAULT '{}', hidden INTEGER NOT NULL DEFAULT 0)",
    // an Idempotency-Key names one review of the person's (the object is theirs)
    "CREATE UNIQUE INDEX IF NOT EXISTS reviews_idem ON reviews (idem) WHERE idem IS NOT NULL",
    "CREATE INDEX IF NOT EXISTS reviews_day ON reviews (day, state)",
    "CREATE INDEX IF NOT EXISTS reviews_created ON reviews (created)",
    // the gateway's calls a review made, by the page's id for each: a call asked again — the page resumed after its
    // answer was lost — spends nothing again
    "CREATE TABLE IF NOT EXISTS review_calls (review_id TEXT NOT NULL, call_id TEXT NOT NULL, created INTEGER NOT NULL,
      PRIMARY KEY (review_id, call_id))",
];

const ADMITTED: &str = "admitted";
const RELEASED: &str = "released";
/// a review's summary as the person's list shows it, at most
const MOST_SUMMARY: usize = 2048;
/// the channels a review may be asked through: the site's page; the developer API, once it runs reviews itself
const CHANNELS: &[&str] = &["web", "api"];

/// A review to admit.  Its id is the site's (`rv_…`), unique.
#[derive(Debug, Clone)]
pub struct ReviewAdmit<'a> {
    pub review_id: &'a str,
    /// the client's `Idempotency-Key`, as sent (checked by the site: 1–255 visible ASCII characters)
    pub idem: Option<&'a str>,
    /// what was asked, as a digest: the configuration as the site read it
    pub request_hash: &'a str,
    pub channel: &'a str,
    /// what the person's list shows of it: its title, type, language, length (JSON)
    pub summary: &'a str,
}

/// What a review spent, or asks to spend: none of it below zero.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Spend {
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub tool_calls: i64,
    pub candidates: i64,
    pub fulltexts: i64,
    pub revisions: i64,
}

impl Spend {
    fn parts(&self) -> [(&'static str, i64); 6] {
        [
            ("input_tokens", self.input_tokens),
            ("output_tokens", self.output_tokens),
            ("tool_calls", self.tool_calls),
            ("candidates", self.candidates),
            ("fulltexts", self.fulltexts),
            ("revisions", self.revisions),
        ]
    }

    /// Whether it fetches anything (the gateway's: a call, candidates, a full text) — only within the window.
    fn fetches(&self) -> bool {
        self.tool_calls > 0 || self.candidates > 0 || self.fulltexts > 0
    }
}

impl Budget {
    /// The bound of a part of a spend; none for the model's tokens, which are only counted.
    fn of(&self, part: &str) -> Option<i64> {
        match part {
            "tool_calls" => Some(self.tool_calls),
            "candidates" => Some(self.candidates),
            "fulltexts" => Some(self.fulltexts),
            "revisions" => Some(self.revisions),
            _ => None,
        }
    }

    pub fn to_json(&self) -> Json {
        json!({
            "tool_calls": self.tool_calls, "candidates": self.candidates, "fulltexts": self.fulltexts,
            "revisions": self.revisions, "extracted": self.extracted, "words": self.words,
        })
    }
}

pub struct ReviewCore<'a> {
    sql: &'a dyn Sql,
    pub cfg: &'a ReviewConfig,
    /// the executions' core, for what the two share: the person's tier and whether they are suspended
    quota: &'a QuotaCore<'a>,
}

fn midnight_after(now: i64) -> i64 {
    now - now.rem_euclid(DAY) + DAY
}

fn with_retry(e: Error, seconds: i64) -> Error {
    match e {
        Error::Refused(r) => Error::Refused(Refusal { retry: Some(seconds.max(1)), ..r }),
        other => other,
    }
}

/// The review's state as told: one admitted is `running` while its window is open and `unfinished` after it — counted,
/// still the page's to finish.
fn shown_state(r: &Row, now: i64) -> String {
    let state = r.text("state");
    if state == ADMITTED {
        return if r.int("window_until") > now { "running".into() } else { "unfinished".into() };
    }
    state
}

impl<'a> ReviewCore<'a> {
    pub fn new(sql: &'a dyn Sql, cfg: &'a ReviewConfig, quota: &'a QuotaCore<'a>) -> Self {
        ReviewCore { sql, cfg, quota }
    }

    pub fn ensure(&self) -> Result<(), SqlError> {
        self.quota.ensure()?; // the meta table: the tier, the suspension
        for s in SCHEMA {
            self.sql.run(s, &[])?;
        }
        Ok(())
    }

    /// A tier's reviews a day.
    pub fn allowance(&self, tier: Tier) -> i64 {
        match tier {
            Tier::Standard => self.cfg.daily_limit,
            Tier::SuperVip => self.cfg.vip_daily_limit,
        }
    }

    fn counts(&self, now: i64) -> Result<(i64, i64), SqlError> {
        let used =
            self.sql.scalar("SELECT COUNT(*) FROM reviews WHERE day = ? AND state <> 'released'", args![day(now)])?;
        let running = self
            .sql
            .scalar("SELECT COUNT(*) FROM reviews WHERE state = 'admitted' AND window_until > ?", args![now])?;
        Ok((used, running))
    }

    /// What the person is told of their reviews today: whether reviews are on, the allowance, the budget a review has.
    pub fn limits(&self, now: i64) -> Result<Json, SqlError> {
        self.ensure()?;
        let tier = self.quota.tier()?;
        let limit = self.allowance(tier);
        let (used, running) = self.counts(now)?;
        let reset = midnight_after(now);
        Ok(json!({
            "enabled": self.cfg.enabled, "tier": tier.as_str(), "limit": limit, "used": used,
            "remaining": (limit - used).max(0), "in_flight": running, "concurrency": self.cfg.concurrency,
            "timezone": "UTC", "reset_at": format!("{}T00:00:00Z", day(reset)), "reset": reset / 1000,
            "window_minutes": self.cfg.window_ms / 60_000, "budget": self.cfg.budget.to_json(),
            "suspended": self.quota.suspended()?,
        }))
    }

    fn record(r: &Row, now: i64) -> Json {
        let summary: Json = serde_json::from_str(&r.text("summary")).unwrap_or_else(|_| json!({}));
        json!({
            "id": r.text("review_id"), "object": "taot.review", "channel": r.text("channel"), "day": r.text("day"),
            "state": shown_state(r, now), "quota_consumed": r.text("state") != RELEASED, "created": r.int("created"),
            "window_until": r.int("window_until"), "finished": r.opt_int("finished"), "stage": r.opt_text("stage"),
            "code": r.opt_text("code"), "summary": summary,
            "spent": {
                "input_tokens": r.int("input_tokens"), "output_tokens": r.int("output_tokens"), "tool_calls": r.int("tool_calls"),
                "candidates": r.int("candidates"), "fulltexts": r.int("fulltexts"), "revisions": r.int("revisions"),
            },
        })
    }

    fn row(&self, review_id: &str) -> Result<Option<Row>, SqlError> {
        self.sql.row("SELECT * FROM reviews WHERE review_id = ?", args![review_id])
    }

    /// A review's admission, in one step (see the module's comment): {review, replayed, quota}.
    pub fn admit(&self, a: &ReviewAdmit, now: i64) -> Outcome<Json> {
        self.ensure()?;
        self.prune(now)?;
        if !self.cfg.enabled {
            let why = match self.cfg.misconfigured {
                Some(var) => format!("scientific review generation is off: {var} has a value that would weaken it"),
                None => "scientific review generation is not available yet".to_string(),
            };
            return Err(refused(503, "unavailable", "taot_review_disabled", why));
        }
        if self.quota.suspended()? {
            return Err(refused(403, "permission", "user_suspended", "executions are suspended for this account"));
        }
        let valid_id = a.review_id.len() >= 11
            && a.review_id.len() <= 43
            && a.review_id.starts_with("rv_")
            && a.review_id[3..].bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
        if !valid_id
            || !CHANNELS.contains(&a.channel)
            || a.request_hash.is_empty()
            || a.request_hash.len() > 128
            || a.summary.len() > MOST_SUMMARY
            || serde_json::from_str::<Json>(a.summary).map(|v| !v.is_object()).unwrap_or(true)
        {
            return Err(refused(400, "invalid_request", "taot_review_request", "the review's admission is malformed"));
        }
        if let Some(idem) = a.idem
            && let Some(seen) = self.sql.row("SELECT * FROM reviews WHERE idem = ?", args![idem])?
        {
            if seen.text("request_hash") != a.request_hash {
                return Err(refused(
                    422,
                    "invalid_request",
                    "idempotency_conflict",
                    "this Idempotency-Key was used for another review",
                ));
            }
            // the same request again — a retry, a second click, the page after a failed answer: the same review, and
            // nothing counted again
            return Ok(json!({ "review": Self::record(&seen, now), "replayed": true, "quota": self.limits(now)? }));
        }
        let tier = self.quota.tier()?;
        let limit = self.allowance(tier);
        let (used, running) = self.counts(now)?;
        if running >= self.cfg.concurrency {
            let until = self.sql.scalar(
                "SELECT COALESCE(MIN(window_until), 0) FROM reviews WHERE state = 'admitted' AND window_until > ?",
                args![now],
            )?;
            return Err(with_retry(
                refused(
                    429,
                    "rate_limit",
                    "taot_review_concurrency",
                    format!(
                        "at most {} of your reviews run at once: wait for the one running to end",
                        self.cfg.concurrency
                    ),
                ),
                (until - now + 999) / 1000,
            ));
        }
        if used >= limit {
            return Err(with_retry(
                refused(
                    429,
                    "rate_limit",
                    "taot_review_daily_limit_exceeded",
                    "Your daily scientific review generation allowance has been used.",
                ),
                to_midnight(now),
            ));
        }
        self.sql.run(
            "INSERT INTO reviews (review_id, idem, request_hash, channel, day, state, created, window_until, summary)
             VALUES (?, ?, ?, ?, ?, 'admitted', ?, ?, ?)",
            args![a.review_id, a.idem, a.request_hash, a.channel, day(now), now, now + self.cfg.window_ms, a.summary],
        )?;
        let row = self.row(a.review_id)?.ok_or_else(|| SqlError("the review admitted is not found".into()))?;
        Ok(json!({ "review": Self::record(&row, now), "replayed": false, "quota": self.limits(now)? }))
    }

    /// What a review spends, before it is spent — counted whole, or refused whole (see the module's comment):
    /// {review, repeat}.  `call_id`: the page's name for the call, 1–64 letters, digits, `-` or `_`.
    pub fn spend(&self, review_id: &str, call_id: Option<&str>, s: &Spend, now: i64) -> Outcome<Json> {
        self.ensure()?;
        let Some(r) = self.row(review_id)? else {
            return Err(refused(404, "not_found", "taot_review_not_found", "no such review"));
        };
        if let Some(c) = call_id {
            if c.is_empty() || c.len() > 64 || !c.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
                return Err(refused(
                    400,
                    "invalid_request",
                    "taot_review_request",
                    "a call's id is 1-64 letters, digits, - or _",
                ));
            }
            if self
                .sql
                .scalar("SELECT COUNT(*) FROM review_calls WHERE review_id = ? AND call_id = ?", args![review_id, c])?
                > 0
            {
                return Ok(json!({ "review": Self::record(&r, now), "repeat": true }));
            }
        }
        if s.parts().iter().any(|(_, v)| *v < 0) {
            return Err(refused(400, "invalid_request", "taot_review_request", "a review spends nothing below zero"));
        }
        if r.text("state") != ADMITTED {
            return Err(refused(409, "conflict", "taot_review_ended", "this review has ended: it spends nothing more"));
        }
        if s.fetches() && r.int("window_until") <= now {
            return Err(refused(
                409,
                "conflict",
                "taot_review_window_closed",
                "this review's time to search the literature has passed",
            ));
        }
        for (part, v) in s.parts() {
            let Some(most) = self.cfg.budget.of(part) else { continue };
            if v > 0 && r.int(part) + v > most {
                return Err(refused(
                    429,
                    "rate_limit",
                    "taot_review_budget_exhausted",
                    format!("this review's budget of {part} ({most}) would be passed"),
                ));
            }
        }
        // the spend first, the call's name after: a failure between the two counts the call and leaves it unnamed —
        // asked again, it is counted again (too much, never too little)
        self.sql.run(
            "UPDATE reviews SET input_tokens = input_tokens + ?, output_tokens = output_tokens + ?, tool_calls = tool_calls + ?,
               candidates = candidates + ?, fulltexts = fulltexts + ?, revisions = revisions + ? WHERE review_id = ? AND state = 'admitted'",
            args![s.input_tokens, s.output_tokens, s.tool_calls, s.candidates, s.fulltexts, s.revisions, review_id],
        )?;
        if let Some(c) = call_id {
            self.sql.run(
                "INSERT OR IGNORE INTO review_calls (review_id, call_id, created) VALUES (?, ?, ?)",
                args![review_id, c, now],
            )?;
        }
        let r = self.row(review_id)?.ok_or_else(|| SqlError("the review spent is not found".into()))?;
        Ok(json!({ "review": Self::record(&r, now), "repeat": false }))
    }

    /// A review's end as its page tells it, once: `succeeded` or `failed` (the stage it reached, a code).  Counted all
    /// the same; a later word changes nothing.
    pub fn finish(
        &self,
        review_id: &str,
        outcome: &str,
        stage: Option<&str>,
        code: Option<&str>,
        now: i64,
    ) -> Result<bool, SqlError> {
        self.ensure()?;
        let outcome = if outcome == "succeeded" { "succeeded" } else { "failed" };
        self.end(review_id, outcome, stage, code, now)
    }

    /// The person stopped it: counted — what it spent was spent, and a cancelled review is no way to a second one.
    pub fn cancel(&self, review_id: &str, now: i64) -> Result<bool, SqlError> {
        self.ensure()?;
        self.end(review_id, "cancelled", None, None, now)
    }

    fn end(
        &self,
        review_id: &str,
        state: &str,
        stage: Option<&str>,
        code: Option<&str>,
        now: i64,
    ) -> Result<bool, SqlError> {
        let Some(r) = self.row(review_id)? else { return Ok(false) };
        if r.text("state") != ADMITTED {
            return Ok(false);
        }
        let clip = |s: Option<&str>| s.map(|s| s.chars().take(64).collect::<String>());
        self.sql.run(
            "UPDATE reviews SET state = ?, finished = ?, stage = COALESCE(?, stage), code = ? WHERE review_id = ? AND state = 'admitted'",
            args![state, now, clip(stage), clip(code), review_id],
        )?;
        Ok(true)
    }

    /// The site could not begin what it admitted — known before anything of it was spent, within its window: not
    /// counted, and its key free again.  Ok(false) otherwise: once something was spent, or the window passed, or it
    /// ended, a late word takes nothing back.
    pub fn release(&self, review_id: &str, now: i64) -> Result<bool, SqlError> {
        self.ensure()?;
        let Some(r) = self.row(review_id)? else { return Ok(false) };
        let spent = ["input_tokens", "output_tokens", "tool_calls", "candidates", "fulltexts", "revisions"]
            .iter()
            .any(|k| r.int(k) > 0);
        if r.text("state") != ADMITTED || r.int("window_until") <= now || spent {
            return Ok(false);
        }
        self.sql.run(
            "UPDATE reviews SET state = 'released', idem = NULL, finished = ? WHERE review_id = ? AND state = 'admitted'
               AND input_tokens = 0 AND output_tokens = 0 AND tool_calls = 0 AND candidates = 0 AND fulltexts = 0 AND revisions = 0",
            args![now, review_id],
        )?;
        Ok(true)
    }

    /// A review's record, if it is this person's (the object is).
    pub fn status(&self, review_id: &str, now: i64) -> Result<Option<Json>, SqlError> {
        self.ensure()?;
        Ok(self.row(review_id)?.map(|r| Self::record(&r, now)))
    }

    /// The person's latest reviews, newest first, the ones they removed from their list aside: at most `n`.
    pub fn list(&self, n: i64, now: i64) -> Result<Vec<Json>, SqlError> {
        self.ensure()?;
        Ok(self
            .sql
            .rows(
                "SELECT * FROM reviews WHERE hidden = 0 AND state <> 'released' ORDER BY created DESC, review_id DESC LIMIT ?",
                args![n.clamp(1, 50)],
            )?
            .iter()
            .map(|r| Self::record(r, now))
            .collect())
    }

    /// The person deleted a review: it leaves their list (its artifacts are their page's to delete) and still counts
    /// on its day — a deletion is no way to a second review.
    pub fn hide(&self, review_id: &str) -> Result<bool, SqlError> {
        self.ensure()?;
        let Some(_) = self.row(review_id)? else { return Ok(false) };
        self.sql.run("UPDATE reviews SET hidden = 1 WHERE review_id = ?", args![review_id])?;
        Ok(true)
    }

    /// What has outlived its use: keys past the time they name a review, records past theirs (an admitted review once
    /// its window has passed).  Bounded: a person has a review or a few a day.
    pub fn prune(&self, now: i64) -> Result<(), SqlError> {
        self.sql.run(
            "UPDATE reviews SET idem = NULL WHERE idem IS NOT NULL AND created <= ?",
            args![now - self.cfg.replay_ms],
        )?;
        self.sql.run(
            "DELETE FROM reviews WHERE review_id IN (SELECT review_id FROM reviews WHERE (state <> 'admitted' OR window_until <= ?)
               AND created < ? LIMIT 200)",
            args![now, now - self.cfg.keep_ms],
        )?;
        self.sql.run(
            "DELETE FROM review_calls WHERE rowid IN (SELECT rowid FROM review_calls WHERE review_id NOT IN (SELECT review_id FROM reviews) LIMIT 1000)",
            &[],
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::quota::{Admission, Admit, Completion, QuotaConfig};
    use crate::sql::sqlite::Memory;

    const T0: i64 = 1_795_824_000_000 - 2 * 3_600_000; // 2026-11-27 22:00 UTC
    const HOUR: i64 = 3_600_000;

    fn cfg_with(vars: &[(&str, &str)]) -> ReviewConfig {
        let mut all: Vec<(String, String)> = vec![("TAOT_REVIEW_ENABLED".into(), "true".into())];
        all.extend(vars.iter().map(|(k, v)| (k.to_string(), v.to_string())));
        ReviewConfig::from_vars(|k| all.iter().rev().find(|(n, _)| n == k).map(|(_, v)| v.clone()))
    }

    fn ask<'a>(id: &'a str, idem: Option<&'a str>, hash: &'a str) -> ReviewAdmit<'a> {
        ReviewAdmit {
            review_id: id,
            idem,
            request_hash: hash,
            channel: "web",
            summary: r#"{"title":"AI-driven drug discovery in TCM","type":"narrative"}"#,
        }
    }

    fn code(e: Error) -> &'static str {
        match e {
            Error::Refused(r) => r.code,
            Error::Storage(_) => "storage",
        }
    }

    fn refusal(e: Error) -> Refusal {
        match e {
            Error::Refused(r) => r,
            Error::Storage(s) => panic!("storage: {s}"),
        }
    }

    fn admitted(v: &Json) -> (&str, bool, i64, i64) {
        (
            v["review"]["id"].as_str().unwrap(),
            v["replayed"].as_bool().unwrap(),
            v["quota"]["used"].as_i64().unwrap(),
            v["quota"]["remaining"].as_i64().unwrap(),
        )
    }

    /// One object's two cores over one database, as the Durable Object has them.
    macro_rules! cores {
        ($db:ident, $qc:ident, $rc:ident, $q:ident, $r:ident) => {
            let $db = Memory::default();
            let $qc = QuotaConfig::from_vars(|_| None);
            let $q = QuotaCore::new(&$db, &$qc);
            let $r = ReviewCore::new(&$db, &$rc, &$q);
        };
    }

    #[test]
    fn one_review_a_utc_day_then_none_until_midnight_and_the_next_day_one_again() {
        let rc = cfg_with(&[]);
        cores!(db, qc, rc, q, r);
        let first = r.admit(&ask("rv_00000001", Some("k1"), "h1"), T0).unwrap();
        assert_eq!(admitted(&first), ("rv_00000001", false, 1, 0));
        assert_eq!(first["review"]["state"], "running");
        assert!(r.finish("rv_00000001", "succeeded", Some("assembly"), None, T0 + 20 * 60_000).unwrap());
        // a second review the same day, from anywhere: refused with the day's allowance and when it renews
        let e = refusal(r.admit(&ask("rv_00000002", Some("k2"), "h2"), T0 + HOUR).unwrap_err());
        assert_eq!((e.status, e.code), (429, "taot_review_daily_limit_exceeded"));
        assert_eq!(e.message, "Your daily scientific review generation allowance has been used.");
        assert_eq!(e.retry, Some(HOUR / 1000), "until 00:00 UTC");
        let l = r.limits(T0 + HOUR).unwrap();
        assert_eq!(
            (
                l["limit"].as_i64(),
                l["used"].as_i64(),
                l["remaining"].as_i64(),
                l["timezone"].as_str(),
                l["reset_at"].as_str()
            ),
            (Some(1), Some(1), Some(0), Some("UTC"), Some("2026-11-28T00:00:00Z"))
        );
        // the next UTC day: one again; the first keeps its day
        let next = T0 + 2 * HOUR + 1;
        assert_eq!(admitted(&r.admit(&ask("rv_00000003", Some("k3"), "h3"), next).unwrap()).2, 1);
        assert_eq!(r.status("rv_00000001", next).unwrap().unwrap()["day"], "2026-11-27");
    }

    #[test]
    fn a_review_admitted_before_midnight_keeps_its_day_and_runs_alone_across_it() {
        let rc = cfg_with(&[]);
        cores!(db, qc, rc, q, r);
        let late = T0 + 2 * HOUR - 60_000; // 23:59 UTC
        r.admit(&ask("rv_0000late", None, "h"), late).unwrap();
        // 00:05: a new day, but the review of 23:59 is still running — one at a time
        let after = late + 6 * 60_000;
        assert_eq!(code(r.admit(&ask("rv_000early", None, "h2"), after).unwrap_err()), "taot_review_concurrency");
        assert_eq!(r.status("rv_0000late", after).unwrap().unwrap()["day"], "2026-11-27");
        // once its window has passed, the new day's review is admitted
        let open = late + rc.window_ms + 1;
        assert!(r.admit(&ask("rv_000early", None, "h2"), open).is_ok());
    }

    #[test]
    fn a_retry_of_the_same_request_is_the_same_review_and_counts_nothing_more() {
        let rc = cfg_with(&[]);
        cores!(db, qc, rc, q, r);
        r.admit(&ask("rv_0000000a", Some("click-1"), "cfg"), T0).unwrap();
        // the answer was lost: the page asks again with the same key and configuration — the same review back
        let again = r.admit(&ask("rv_0000000b", Some("click-1"), "cfg"), T0 + 5_000).unwrap();
        assert_eq!(admitted(&again), ("rv_0000000a", true, 1, 0));
        assert!(r.status("rv_0000000b", T0 + 5_000).unwrap().is_none(), "no second record");
        // the same key with another configuration is another request: refused, not a second review
        assert_eq!(
            code(r.admit(&ask("rv_0000000c", Some("click-1"), "other"), T0 + 6_000).unwrap_err()),
            "idempotency_conflict"
        );
        // after the review ended, its key still names it (resuming it, downloading it: no charge)
        r.finish("rv_0000000a", "succeeded", None, None, T0 + 60_000).unwrap();
        assert_eq!(
            admitted(&r.admit(&ask("rv_0000000d", Some("click-1"), "cfg"), T0 + 70_000).unwrap()).0,
            "rv_0000000a"
        );
    }

    #[test]
    fn what_a_review_spends_is_counted_before_it_is_spent_and_a_bound_is_never_passed() {
        let rc = cfg_with(&[]);
        cores!(db, qc, rc, q, r);
        r.admit(&ask("rv_0000spend", None, "h"), T0).unwrap();
        let search = Spend { tool_calls: 1, candidates: 100, ..Spend::default() };
        for i in 0..3 {
            let v = r.spend("rv_0000spend", None, &search, T0 + i).unwrap();
            assert_eq!(v["review"]["spent"]["candidates"], 100 * (i + 1));
        }
        // a fourth search of 100 would pass 300 candidates: refused whole, nothing of it counted
        let e = refusal(r.spend("rv_0000spend", None, &search, T0 + 10).unwrap_err());
        assert_eq!((e.status, e.code), (429, "taot_review_budget_exhausted"));
        assert!(e.message.contains("candidates"));
        let v = r.status("rv_0000spend", T0 + 11).unwrap().unwrap();
        assert_eq!((v["spent"]["candidates"].as_i64(), v["spent"]["tool_calls"].as_i64()), (Some(300), Some(3)));
        // tokens, as its page reports its model's: counted, never refused — its generation has no budget (ADR 0054)
        r.spend(
            "rv_0000spend",
            None,
            &Spend { input_tokens: 150_000, output_tokens: 20_000, ..Spend::default() },
            T0 + 12,
        )
        .unwrap();
        let v = r
            .spend(
                "rv_0000spend",
                None,
                &Spend { input_tokens: 900_000, output_tokens: 90_000, ..Spend::default() },
                T0 + 13,
            )
            .unwrap();
        assert_eq!(
            (v["review"]["spent"]["input_tokens"].as_i64(), v["review"]["spent"]["output_tokens"].as_i64()),
            (Some(1_050_000), Some(110_000))
        );
        // its revision rounds are bounded still: two
        for i in 0..2 {
            r.spend("rv_0000spend", None, &Spend { revisions: 1, ..Spend::default() }, T0 + 13 + i).unwrap();
        }
        assert_eq!(
            code(r.spend("rv_0000spend", None, &Spend { revisions: 1, ..Spend::default() }, T0 + 13).unwrap_err()),
            "taot_review_budget_exhausted"
        );
        // nothing below zero: a spend never gives budget back
        assert_eq!(
            code(r.spend("rv_0000spend", None, &Spend { candidates: -50, ..Spend::default() }, T0 + 14).unwrap_err()),
            "taot_review_request"
        );
        // past its window: no more literature, but its page may still report its model's tokens and finish it
        let late = T0 + rc.window_ms + 1;
        assert_eq!(
            code(r.spend("rv_0000spend", None, &Spend { tool_calls: 1, ..Spend::default() }, late).unwrap_err()),
            "taot_review_window_closed"
        );
        assert!(r.spend("rv_0000spend", None, &Spend { input_tokens: 1_000, ..Spend::default() }, late).is_ok());
        assert_eq!(r.status("rv_0000spend", late).unwrap().unwrap()["state"], "unfinished");
        // ended: it spends nothing more
        r.finish("rv_0000spend", "succeeded", Some("assembly"), None, late + 1).unwrap();
        assert_eq!(
            code(r.spend("rv_0000spend", None, &Spend { input_tokens: 1, ..Spend::default() }, late + 2).unwrap_err()),
            "taot_review_ended"
        );
        assert_eq!(code(r.spend("rv_00nothere", None, &Spend::default(), late).unwrap_err()), "taot_review_not_found");
    }

    #[test]
    fn a_call_asked_again_spends_nothing_more() {
        let rc = cfg_with(&[]);
        cores!(db, qc, rc, q, r);
        r.admit(&ask("rv_000calls1", None, "h"), T0).unwrap();
        let search = Spend { tool_calls: 1, candidates: 50, ..Spend::default() };
        let first = r.spend("rv_000calls1", Some("search-1"), &search, T0 + 1).unwrap();
        assert_eq!(
            (first["repeat"].as_bool(), first["review"]["spent"]["candidates"].as_i64()),
            (Some(false), Some(50))
        );
        // the page lost the answer and resumed: the same call again is told it was spent
        let again = r.spend("rv_000calls1", Some("search-1"), &search, T0 + 2).unwrap();
        assert_eq!(
            (again["repeat"].as_bool(), again["review"]["spent"]["candidates"].as_i64()),
            (Some(true), Some(50))
        );
        // another call spends
        let other = r.spend("rv_000calls1", Some("search-2"), &search, T0 + 3).unwrap();
        assert_eq!(other["review"]["spent"]["tool_calls"], 2);
        // a call's id is the page's, but it is checked
        for bad in ["", "a b", "x".repeat(65).as_str(), "../etc"] {
            assert_eq!(
                code(r.spend("rv_000calls1", Some(bad), &search, T0 + 4).unwrap_err()),
                "taot_review_request",
                "{bad:?}"
            );
        }
        // the same call name in another review is that review's
        r.finish("rv_000calls1", "succeeded", None, None, T0 + 5).unwrap();
        r.admit(&ask("rv_000calls2", None, "h"), T0 + rc.window_ms + 6).unwrap_err(); // one a day: refused
    }

    #[test]
    fn a_cancelled_or_failed_review_stays_counted_and_only_an_unbegun_one_is_released() {
        let rc = cfg_with(&[("TAOT_REVIEW_DAILY_LIMIT", "2")]);
        cores!(db, qc, rc, q, r);
        r.admit(&ask("rv_00cancel1", Some("kc"), "h"), T0).unwrap();
        r.spend("rv_00cancel1", None, &Spend { tool_calls: 1, candidates: 20, ..Spend::default() }, T0 + 1).unwrap();
        assert!(r.cancel("rv_00cancel1", T0 + 2).unwrap());
        assert!(!r.cancel("rv_00cancel1", T0 + 3).unwrap(), "once");
        assert!(!r.release("rv_00cancel1", T0 + 4).unwrap(), "a cancelled review is not released");
        assert_eq!(r.limits(T0 + 5).unwrap()["used"], 1);
        // the site could not begin one it admitted, and nothing of it was spent: released, uncounted, its key free
        r.admit(&ask("rv_0release1", Some("kr"), "h2"), T0 + 6).unwrap();
        assert!(r.release("rv_0release1", T0 + 7).unwrap());
        assert!(!r.release("rv_0release1", T0 + 8).unwrap(), "once");
        assert_eq!(r.limits(T0 + 9).unwrap()["used"], 1);
        let again = r.admit(&ask("rv_0release2", Some("kr"), "h2"), T0 + 10).unwrap();
        assert_eq!(admitted(&again), ("rv_0release2", false, 2, 0));
        // once anything was spent, a release takes nothing back; nor after its window
        r.spend("rv_0release2", None, &Spend { input_tokens: 10, ..Spend::default() }, T0 + 11).unwrap();
        assert!(!r.release("rv_0release2", T0 + 12).unwrap());
        assert!(r.finish("rv_0release2", "failed", Some("discovery"), Some("gateway"), T0 + 13).unwrap());
        assert!(!r.finish("rv_0release2", "succeeded", None, None, T0 + 14).unwrap(), "a later word changes nothing");
        let v = r.status("rv_0release2", T0 + 15).unwrap().unwrap();
        assert_eq!(
            (v["state"].as_str(), v["stage"].as_str(), v["quota_consumed"].as_bool()),
            (Some("failed"), Some("discovery"), Some(true))
        );
        assert_eq!(
            code(r.admit(&ask("rv_0release3", None, "h3"), T0 + 16).unwrap_err()),
            "taot_review_daily_limit_exceeded"
        );
        // a released review is no one's: not listed
        assert!(r.list(10, T0 + 17).unwrap().iter().all(|v| v["id"] != "rv_0release1"));
    }

    #[test]
    fn the_executions_allowance_and_the_reviews_are_apart() {
        let rc = cfg_with(&[]);
        cores!(db, qc, rc, q, r);
        // the five executions of the day spent: a review is still admitted
        for i in 0..5 {
            let id = format!("req_{i}");
            let a = Admit {
                request_id: &id,
                org: "org_a",
                project: "prj_a",
                env: "live",
                product: "chat.completions",
                model: Some("Tao-R1"),
                idem: None,
                request_hash: "h",
                lease_ms: 240_000,
            };
            assert!(matches!(q.admit(&a, T0 + i).unwrap(), Admission::Admitted(_)));
            let done = Completion {
                outcome: "succeeded",
                http_status: 200,
                code: None,
                input_tokens: None,
                output_tokens: None,
                streamed: false,
                response: None,
            };
            q.complete(&id, &done, T0 + i).unwrap();
        }
        assert!(r.admit(&ask("rv_00apart01", None, "h"), T0 + 10).is_ok());
        // and the review running, with its long window, holds back no execution: the executions count their own
        let s = q.state(T0 + 11).unwrap();
        assert_eq!((s.used, s.in_flight, s.limit), (5, 0, 5));
        assert_eq!(r.limits(T0 + 11).unwrap()["used"], 1);
    }

    #[test]
    fn a_super_vip_has_more_reviews_a_suspended_person_none_and_off_means_none() {
        let rc = cfg_with(&[]);
        cores!(db, qc, rc, q, r);
        q.set_tier(Tier::SuperVip, "console", T0).unwrap();
        for i in 0..3 {
            let id = format!("rv_000vip0{i}");
            r.admit(&ask(&id, None, "h"), T0 + i * rc.window_ms).unwrap();
            r.finish(&id, "succeeded", None, None, T0 + i * rc.window_ms + 1).unwrap();
        }
        assert_eq!(
            code(r.admit(&ask("rv_000vip03", None, "h"), T0 + HOUR + 50 * 60_000).unwrap_err()),
            "taot_review_daily_limit_exceeded"
        );
        // made standard again: what the day counted stays counted
        q.set_tier(Tier::Standard, "console", T0 + HOUR).unwrap();
        let l = r.limits(T0 + HOUR).unwrap();
        assert_eq!(
            (l["tier"].as_str(), l["limit"].as_i64(), l["remaining"].as_i64()),
            (Some("standard"), Some(1), Some(0))
        );
        // a suspended person: none, whatever their tier
        let rc2 = cfg_with(&[]);
        cores!(db2, qc2, rc2, q2, r2);
        q2.ensure().unwrap(); // as the object's own "suspend" does first
        q2.set_suspended(true, "owner", T0).unwrap();
        assert_eq!(code(r2.admit(&ask("rv_suspend01", None, "h"), T0 + 1).unwrap_err()), "user_suspended");
        // off — the default — or set so that a guarantee would weaken: none at all
        let off = ReviewConfig::from_vars(|_| None);
        assert!(!off.enabled);
        cores!(db3, qc3, off, q3, r3);
        assert_eq!(code(r3.admit(&ask("rv_00000off", None, "h"), T0).unwrap_err()), "taot_review_disabled");
        for bad in [("TAOT_REVIEW_REQUIRE_AUTH", "false"), ("TAOT_REVIEW_RESET_TIMEZONE", "Asia/Singapore")] {
            let weak = cfg_with(&[bad]);
            assert!(!weak.enabled && weak.misconfigured == Some(bad.0), "{bad:?}");
        }
        let utc = cfg_with(&[("TAOT_REVIEW_RESET_TIMEZONE", "UTC"), ("TAOT_REVIEW_REQUIRE_AUTH", "true")]);
        assert!(utc.enabled);
        // the settings' bounds and defaults
        assert_eq!((rc.daily_limit, rc.vip_daily_limit, rc.concurrency, rc.window_ms), (1, 3, 1, 30 * 60_000));
        assert_eq!(
            (rc.budget.candidates, rc.budget.extracted, rc.budget.fulltexts, rc.budget.words),
            (300, 60, 30, 6_000)
        );
        assert_eq!((rc.budget.tool_calls, rc.budget.revisions), (100, 2));
        // what a review is told of its budget names no bound of its model's tokens: its generation has none
        let told = rc.budget.to_json();
        assert!(told.get("input_tokens").is_none() && told.get("output_tokens").is_none(), "{told}");
        assert_eq!(told["candidates"], 300);
        let silly = cfg_with(&[("TAOT_REVIEW_DAILY_LIMIT", "-3"), ("TAOT_REVIEW_MAX_CONCURRENT", "0")]);
        assert_eq!((silly.daily_limit, silly.concurrency), (1, 1), "out of bounds: the defaults");
    }

    #[test]
    fn a_malformed_admission_is_refused_and_a_deleted_review_still_counts() {
        let rc = cfg_with(&[]);
        cores!(db, qc, rc, q, r);
        for bad in [
            ReviewAdmit { review_id: "rv_SHOUT0001", ..ask("", None, "h") },
            ReviewAdmit { review_id: "req_0000001", ..ask("", None, "h") },
            ReviewAdmit { channel: "task", ..ask("rv_00000001", None, "h") },
            ReviewAdmit { request_hash: "", ..ask("rv_00000001", None, "") },
            ReviewAdmit { summary: "[1,2]", ..ask("rv_00000001", None, "h") },
        ] {
            assert_eq!(code(r.admit(&bad, T0).unwrap_err()), "taot_review_request", "{bad:?}");
        }
        assert_eq!(r.limits(T0).unwrap()["used"], 0, "nothing counted");
        r.admit(&ask("rv_00000001", None, "h"), T0).unwrap();
        assert!(r.hide("rv_00000001").unwrap());
        assert!(r.list(10, T0 + 1).unwrap().is_empty());
        assert_eq!(r.limits(T0 + 1).unwrap()["used"], 1, "deleted, and counted on its day");
        // a week on, the record goes; until then its day's count stood
        r.finish("rv_00000001", "succeeded", None, None, T0 + 2).unwrap();
        r.prune(T0 + rc.keep_ms + 1).unwrap();
        assert!(r.status("rv_00000001", T0 + rc.keep_ms + 1).unwrap().is_none());
    }
}
