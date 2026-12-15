// Personal WeChat cards do not notify the site. A visitor can report a request, but only the designated account
// who matched its note in WeChat can count an accepted friend. No names, WeChat IDs, IPs or messages here.
import { digest, json, readText } from "../../../security/sentinel.js";
import { usageDay } from "../../../security/usage.js";
import { accountsOn, liveProfile, partnershipOwner } from "./account.js";

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const CODE = /^TC-[2-9A-HJ-NP-Z]{6}$/;
const newCode = () => "TC-" + Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => ALPHABET[n % 32]).join("");

/** One synchronous operation in the site's partnership object. A code survives retries, including a self-report
 * received twice. Its first view, first report and current verification each have their own Shanghai day. */
export class PartnershipBook {
  constructor(sql) {
    this.sql = sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS partnership (
      subject TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, viewed TEXT NOT NULL, reported TEXT, verified TEXT)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS partnership_audit (
      at INTEGER NOT NULL, actor TEXT NOT NULL, code TEXT NOT NULL, action TEXT NOT NULL)`);
  }

  apply({ action, subject, code, now }) {
    const day = usageDay(now, 8);
    const sql = this.sql;
    if (action === "view" || action === "report") {
      const lookup = () => sql.exec("SELECT code,reported FROM partnership WHERE subject=?", subject).toArray()[0];
      let row = lookup();
      if (action === "view") {
        for (let attempt = 0; !row && attempt < 4; attempt++) {
          sql.exec("INSERT OR IGNORE INTO partnership(subject,code,viewed) VALUES (?,?,?)", subject, newCode(), day);
          row = lookup();
        }
        if (!row) throw new Error("code unavailable");
      } else {
        if (!row || row.code !== code) return { error: "unknown_code" };
        if (!row.reported) sql.exec("UPDATE partnership SET reported=? WHERE subject=?", day, subject);
      }
      return { code: row.code, reported: action === "report" || Boolean(row.reported) };
    }

    if (action === "verify" || action === "undo") {
      const row = sql.exec("SELECT verified FROM partnership WHERE code=?", code).toArray()[0];
      if (!row) return { error: "unknown_code" };
      if (Boolean(row.verified) !== (action === "verify")) {
        sql.exec("INSERT INTO partnership_audit(at,actor,code,action) VALUES (?,?,?,?)", now, subject, code, action);
        sql.exec("UPDATE partnership SET verified=? WHERE code=?", action === "verify" ? day : null, code);
      }
    } else if (action !== "stats") throw new Error("unknown action");

    const total = sql.exec("SELECT COUNT(*) views, COUNT(reported) reports, COUNT(verified) verified FROM partnership").one();
    const today = sql.exec(`SELECT COUNT(*) FILTER (WHERE viewed=?) views, COUNT(*) FILTER (WHERE reported=?) reports,
      COUNT(*) FILTER (WHERE verified=?) verified FROM partnership`, day, day, day).one();
    return { total, today };
  }
}

/** One same-origin POST endpoint. No codes in URLs, no privilege or verified count supplied by a client. */
export async function partnership(request, env, url, deps) {
  if (request.method !== "POST") return json({ error: "method" }, 405, { Allow: "POST" });
  if (request.headers.get("Origin") !== url.origin) return json({ error: "origin" }, 403);
  if (!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type") || "")) return json({ error: "type" }, 415);
  if (!deps.partnership) return json({ error: "unavailable" }, 503);
  const text = await readText(request, 512);
  if (text === null) return json({ error: "too_large" }, 413);
  let data;
  try { data = JSON.parse(text); } catch { return json({ error: "json" }, 400); }
  const action = data?.action;
  if (!["view", "report", "stats", "verify", "undo"].includes(action)) return json({ error: "action" }, 400);
  const code = typeof data.code === "string" ? data.code.trim().toUpperCase() : "";
  if (action !== "view" && action !== "stats" && !CODE.test(code)) return json({ error: "code" }, 400);
  try {
    const me = accountsOn(env) ? await liveProfile(request, env) : null;
    if (action === "stats" || action === "verify" || action === "undo") {
      if (!me) return json({ error: "session" }, 401);
      if (!(await partnershipOwner(me, env))) return json({ error: "forbidden" }, 403);
      // Same step-up rule as the platform console for administrator changes.
      if (action !== "stats" && me.strong !== true && !(me.passkeys === 0 && me.fresh === true)) {
        return json({ error: "stepup" }, 403);
      }
    }
    // A tab signed into a different account must not report for it. Guests use a random per-tab receipt.
    if ((me?.user ?? null) !== (data.user ?? null)) return json({ error: "user" }, 409);
    if (!me && !(typeof data.guest === "string" && /^[a-f0-9]{32}$/.test(data.guest))) return json({ error: "guest" }, 400);
    const subject = await digest("partnership:" + (me ? me.user : "guest:" + data.guest), 40);
    const result = await deps.partnership({ action, subject, code, now: deps.now ? deps.now() : Date.now() });
    return json(result, result.error ? 404 : 200);
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}
