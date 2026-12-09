#!/usr/bin/env bash
# Deploys the site's Worker (taochronos-site, https://chat.impf.ai) with the bindings the account has, then checks the
# site.  Run by .github/workflows/site.yml from the repository's root, once the site is built into _site.
#
# Environment: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID; STORE_NAMESPACE (the Workers KV namespace the full corpus
# store is uploaded into); SITE_URL; STORE_TOKEN_SHA256 (optional: the sha256 of a store upload token, in place of
# wrangler.toml's); CORPUS_DEPLOYED=1 when the corpus's container has just been deployed (otherwise the KV namespace says
# whether it is); ARCHIVE_BUCKET (optional: the private R2 bucket the sentinel's events are drained into instead of the
# repository — security/bind-archive.sh); ACTIVITY_KEY (optional, 32+ characters: the activity ledger's key — with it the
# Worker is bound to the ledger's registry, a D1 database, and gives visitors their ids: security/bind-ledger.sh).  The
# wrangler it runs is the one package-lock.json names, installed here.
set -euo pipefail
cd "$(dirname "$0")"
# wrangler and every package under it exactly as package-lock.json has them (versions and integrity hashes), with no
# install script run; `npx --no` below runs that copy and never fetches another
npm ci --ignore-scripts --no-audit --no-fund
api="https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID"
auth="Authorization: Bearer $CLOUDFLARE_API_TOKEN"
# the checks below name themselves: the edge rules spare the name the browser integrity check, and the sentinel labels
# it in its events (never an exemption: the checks score low and are served; security/README.md)
UA="taochronos-deploy/1"
host="${SITE_URL#https://}"
work=$(mktemp -d)

# ---------------------------------------------------------------- the bindings the account has
cp wrangler.toml wrangler.deploy.toml
# the headers of the files Cloudflare serves without this Worker (wrangler.toml: run_worker_first)
cp _headers ../../_site/_headers
if [ -n "${STORE_TOKEN_SHA256:-}" ]; then
  if ! [[ "$STORE_TOKEN_SHA256" =~ ^[0-9a-f]{64}$ ]]; then
    echo "::error::the repository variable STORE_TOKEN_SHA256 must be a sha256 in lowercase hex (64 characters)"; exit 1
  fi
  sed -i "s/^STORE_TOKEN_SHA256 = .*/STORE_TOKEN_SHA256 = \"$STORE_TOKEN_SHA256\"/" wrangler.deploy.toml
  echo "store uploads: with the token the repository variable STORE_TOKEN_SHA256 names"
fi
find='import json,sys,os; r=json.load(sys.stdin)["result"]; print(next((n["id"] for n in r if n["title"]==os.environ["STORE_NAMESPACE"]), ""))'
ns=$(curl -A "$UA" -fsS -H "$auth" "$api/storage/kv/namespaces?per_page=100" | python3 -c "$find" || true)
if [ -z "$ns" ]; then
  ns=$(curl -A "$UA" -fsS -X POST -H "$auth" -H "Content-Type: application/json" -d "{\"title\": \"$STORE_NAMESPACE\"}" \
         "$api/storage/kv/namespaces" | python3 -c 'import json,sys; print(json.load(sys.stdin)["result"]["id"])' || true)
fi
if [ -n "$ns" ]; then
  printf '\n[[kv_namespaces]]\nbinding = "STORE"\nid = "%s"\n' "$ns" >> wrangler.deploy.toml
  echo "the store's KV namespace: $STORE_NAMESPACE"
else
  echo "::warning::no KV namespace (the token may not use Workers KV): the site takes no store uploads (cloud/SETUP.md)"
fi
# the corpus Worker, once its container is deployed (the workflow says so in the KV namespace; the Worker alone, uploaded
# before a container that failed, would answer nothing)
deployed="${CORPUS_DEPLOYED:-}"
if [ -z "$deployed" ] && [ -n "$ns" ]; then
  deployed=$(curl -A "$UA" -fsS -H "$auth" "$api/storage/kv/namespaces/$ns/values/deployed%2Fcorpus" 2>/dev/null || true)
fi
if [ -n "$deployed" ] && curl -A "$UA" -fsS -o /dev/null -H "$auth" "$api/workers/scripts/taochronos-corpus/settings" 2>/dev/null; then
  printf '\n[[services]]\nbinding = "CORPUS"\nservice = "taochronos-corpus"\n' >> wrangler.deploy.toml
  echo "the corpus Worker: taochronos-corpus"
else
  echo "::warning::the full corpus's container is not deployed: the site's API answers 503 and the page runs the 要籍语料 in the browser"
fi
# the accounts (docs/adr/0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md): the console Worker, when the
# account has it — its sign-in passed on, the corpus and a person's data for a signed-in person (ACCOUNTS); without it
# nobody signs in and the site is what it was
accounts=0
if curl -A "$UA" -fsS -o /dev/null -H "$auth" "$api/workers/scripts/taochronos-console/settings" 2>/dev/null; then
  printf '\n[[services]]\nbinding = "CONSOLE"\nservice = "taochronos-console"\n' >> wrangler.deploy.toml
  grep -q '^ACCOUNTS = "off"' wrangler.deploy.toml || accounts=1
  echo "the accounts: taochronos-console (sign-in required)"
else
  echo "::warning::the console Worker is not deployed: nobody signs in, and the site is open as before (docs/platform.md)"
fi
# 小道 · 科研综述 (docs/adr/0043-taot-scientific-review.md): a signed-in person's allowance object — the API Worker's class,
# where their reviews are admitted, one a UTC day — when that Worker is there; without it no review is admitted (the
# site's routes answer 503), and whether reviews are on at all is the API Worker's TAOT_REVIEW_ENABLED
if [ "$accounts" = "1" ] && curl -A "$UA" -fsS -o /dev/null -H "$auth" "$api/workers/scripts/taochronos-api/settings" 2>/dev/null; then
  printf '\n[[durable_objects.bindings]]\nname = "USER_QUOTA"\nclass_name = "UserQuota"\nscript_name = "taochronos-api"\n' >> wrangler.deploy.toml
  echo "the reviews' allowance: taochronos-api's UserQuota"
else
  echo "::warning::the API Worker is not deployed, or nobody signs in: no scientific review is admitted (docs/taot.md)"
fi
# a signed-in person's questions a day of the default service and their invitations
# (docs/adr/0049-questions-a-day-and-invitations.md): the relay's object, when the relay is there and has the class — the
# relay counts the questions, the site says who the person is, their tier, and when their account was made
# (the relay's own workflow deploys the class: when both run for one push, this waits for it, ten minutes at most)
has_book='import json,sys; r=json.load(sys.stdin).get("result") or []; print(any(n.get("script")=="taochronos-relay" and n.get("class")=="QuestionBook" for n in r))'
book=False
if [ "$accounts" = "1" ] && curl -A "$UA" -fsS -o /dev/null -H "$auth" "$api/workers/scripts/taochronos-relay/settings" 2>/dev/null; then
  for _ in $(seq 1 20); do
    book=$(curl -A "$UA" -fsS -H "$auth" "$api/workers/durable_objects/namespaces?per_page=1000" 2>/dev/null | python3 -c "$has_book" 2>/dev/null || echo False)
    [ "$book" = "True" ] && break
    echo "waiting for the relay's QuestionBook class (the relay's workflow deploys it)…"
    sleep 30
  done
fi
if [ "$book" = "True" ]; then
  printf '\n[[durable_objects.bindings]]\nname = "QUESTIONS"\nclass_name = "QuestionBook"\nscript_name = "taochronos-relay"\n' >> wrangler.deploy.toml
  echo "the questions a day and invitations: taochronos-relay's QuestionBook"
else
  echo "::warning::the relay (with its QuestionBook) is not deployed, or nobody signs in: the page shows no questions a day or invitations (relay/README.md)"
fi
# the D1 backup of the full corpus (docs/adr/0017-d1-backup.md): its databases (taochronos-d1-<k>, bound as D1_<k>) and,
# once the d1 workflow has imported them all (it records the version in the KV namespace), D1_BACKUP: that version.
# The Worker answers from them only when there is no container, and only while they hold that version.
d1=""
if listed=$(curl -A "$UA" -fsS -H "$auth" "$api/d1/database?per_page=100" 2>/dev/null); then
  # (taochronos-d1-<number> alone: a database named in that style for something else — the ledger's, say — is not one)
  d1=$(python3 -c 'import json,re,sys; [print(d["name"], d["uuid"]) for d in json.load(sys.stdin)["result"] if re.fullmatch(r"taochronos-d1-[0-9]+", d["name"])]' \
         <<< "$listed" || true)
else
  echo "the D1 backup: the token may not use D1 (Account · D1 · Edit: cloud/SETUP.md, D1 备份), so none is bound"
fi
backup=""
while read -r name uuid; do
  [ -n "$name" ] || continue
  printf '\n[[d1_databases]]\nbinding = "D1_%s"\ndatabase_name = "%s"\ndatabase_id = "%s"\n' "${name##*-}" "$name" "$uuid" >> wrangler.deploy.toml
done <<< "$d1"
if [ -n "$d1" ] && [ -n "$ns" ]; then
  backup=$(curl -A "$UA" -fsS -H "$auth" "$api/storage/kv/namespaces/$ns/values/deployed%2Fd1" 2>/dev/null || true)
fi
if [[ "$backup" =~ ^[0-9a-f]{12}-[0-9a-f]{8}-s[0-9]+$ ]]; then
  sed -i "/^\[vars\]/a D1_BACKUP = \"$backup\"" wrangler.deploy.toml
  echo "the D1 backup: $(wc -l <<< "$d1") databases, $backup"
elif [ -n "$d1" ]; then
  echo "the D1 backup: $(wc -l <<< "$d1") databases, not all imported yet (the d1 workflow imports a slice a day)"
fi

# the archive's private bucket, when the owner named one and it is private (docs/adr/0023-workers-paid.md)
UA="$UA" bash ../../security/bind-archive.sh wrangler.deploy.toml
# the activity ledger's registry, when the owner switched the ledger on (security/README.md, 活动账本)
UA="$UA" bash ../../security/bind-ledger.sh wrangler.deploy.toml

# ---------------------------------------------------------------- deploy
set +e
npx --no -- wrangler deploy --config wrangler.deploy.toml 2>&1 | tee "$work/deploy.log"
status=${PIPESTATUS[0]}
set -e
if [ "$status" != 0 ]; then
  if grep -q "externally managed DNS records" "$work/deploy.log"; then
    echo "::error::$host 还有一条自建的 DNS 记录（原先指向 GitHub Pages 的 CNAME），Cloudflare 不能在它上面建 Worker 的自定义域名。请到 Cloudflare → ${host#*.} → DNS → Records 删除名称为 ${host%%.*} 的 CNAME 记录，然后立即重新运行本工作流（Actions → site → Run workflow；见 cloud/SETUP.md 第 3 步）。网站 Worker 已上传，只差这个域名。"
  fi
  exit "$status"
fi
# the sentinel's secrets (security/README.md): the collector's token, so that its events can be taken to the repository
# (without it the security endpoints answer 401 and the events wait), and the salt that keeps a visitor's key the same
# across months (optional).  A space or line break pasted with a secret is not part of it.
if [ -n "${LOG_EXPORT_TOKEN:-}" ]; then
  printf '%s' "$LOG_EXPORT_TOKEN" | tr -d '[:space:]' | npx --no -- wrangler secret put LOG_EXPORT_TOKEN --config wrangler.deploy.toml
else
  echo "::warning::LOG_EXPORT_TOKEN is not set: the site's sentinel keeps its events until the chat-logs workflow can take them (security/README.md)"
fi
if [ -n "${SENTINEL_SALT:-}" ]; then
  printf '%s' "$SENTINEL_SALT" | tr -d '[:space:]' | npx --no -- wrangler secret put SENTINEL_SALT --config wrangler.deploy.toml
fi
# the activity ledger's key, once the Worker has its registry: the same key as the relay's, and one that must stay what
# it is — with another, every browser is a new visitor (security/visitor.js)
if grep -q 'binding = "ACTIVITY_DB"' wrangler.deploy.toml; then
  printf '%s' "${ACTIVITY_KEY:-}" | tr -d '[:space:]' | npx --no -- wrangler secret put ACTIVITY_KEY --config wrangler.deploy.toml
fi
# the literature gateway's keys (小道 · 科研综述, docs/adr/0045-review-figures-breadth-and-prose.md), each sent to its own
# service only: S2_API_KEY (Semantic Scholar refuses most calls without one), NCBI_API_KEY and NCBI_EMAIL (PubMed's
# E-utilities), CROSSREF_MAILTO (Crossref's polite pool) — set on the Worker when given, and left as they are when not
for name in S2_API_KEY NCBI_API_KEY NCBI_EMAIL CROSSREF_MAILTO; do
  if [ -n "${!name:-}" ]; then
    printf '%s' "${!name}" | tr -d '[:space:]' | npx --no -- wrangler secret put "$name" --config wrangler.deploy.toml >/dev/null
    echo "the literature: $name set"
  fi
done

# ---------------------------------------------------------------- check the site over HTTPS
# the first time, the DNS record and the certificate take a few minutes (until then the name may still lead elsewhere)
for i in $(seq 1 40); do
  if curl -A "$UA" -fsS --max-time 30 -D "$work/headers.txt" -o "$work/page.html" "$SITE_URL/" && grep -qi '^server: cloudflare' "$work/headers.txt"; then
    break
  fi
  echo "waiting for $SITE_URL on Cloudflare ($i)"; sleep 15
done
if ! grep -qi '^server: cloudflare' "$work/headers.txt" 2>/dev/null; then
  echo "::error::$SITE_URL is not served by Cloudflare after 10 minutes: see the DNS record of $host (cloud/SETUP.md)"; exit 1
fi
grep -qi '^strict-transport-security' "$work/headers.txt"
grep -q "道乃久" "$work/page.html"
test "$(curl -A "$UA" -s --max-time 30 -o /dev/null -w '%{http_code}' "http://$host/")" = "301"
curl -A "$UA" -fsS --max-time 30 -o /dev/null "$SITE_URL/runtime/boot.json"
echo "$SITE_URL: HTTPS from Cloudflare, http redirected, the page and the browser runtime served"

# ---------------------------------------------------------------- sign-in (docs/adr/0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md)
# the console answers through the site (a console deployed meanwhile, by the platform workflow, is waited for), and the
# corpus answers nobody signed out; this check passes the gate with the owner's collector token (site.js, ownersCheck)
owner=()
if [ "$accounts" = 1 ]; then
  for i in $(seq 1 24); do
    code=$(curl -A "$UA" -s -o "$work/me.json" -w '%{http_code}' --max-time 30 "$SITE_URL/auth/me" || true)
    if [ "$code" = "401" ] && grep -q '"session"' "$work/me.json"; then break; fi
    echo "sign-in through the console answers $code ($i)"; sleep 15
  done
  if ! grep -q '"session"' "$work/me.json" 2>/dev/null; then
    echo "::error::$SITE_URL/auth/me does not reach the console's sign-in: deploy the console (the platform workflow) first, then this again (docs/platform.md, Part 12)"; exit 1
  fi
  code=$(curl -A "$UA" -s -o "$work/gate.json" -w '%{http_code}' --max-time 30 "$SITE_URL/api/info" || true)
  if [ "$code" != "401" ] || ! grep -q '"sign_in"' "$work/gate.json"; then
    echo "::error::$SITE_URL/api/info answers $code to a request with no session: the corpus is not behind sign-in"; exit 1
  fi
  echo "$SITE_URL: sign-in through the console, the corpus for signed-in people only"
  token="$(printf '%s' "${LOG_EXPORT_TOKEN:-}" | tr -d '[:space:]')"
  if [ "${#token}" -lt 16 ]; then
    echo "::warning::no LOG_EXPORT_TOKEN: the full corpus behind sign-in is not checked from here"
    exit 0
  fi
  owner=(-H "Authorization: Bearer $token")
fi

# ---------------------------------------------------------------- what its API says (this also wakes the full corpus)
# the container starts on the first call: the first after a new image takes minutes
for i in $(seq 1 8); do
  code=$(curl -A "$UA" -s -o "$work/info.json" -w '%{http_code}' --max-time 240 "${owner[@]}" "$SITE_URL/api/info" || true)
  if [ "$code" = "200" ]; then break; fi
  if [ "$code" = "503" ] && grep -q '"corpus": *"none"' "$work/info.json"; then break; fi
  echo "the full corpus answers $code ($i)"; sleep 30
done
if grep -q '"corpus": *"none"' "$work/info.json"; then
  echo "::warning::the site runs without the full corpus: the page uses the 要籍语料 in the browser"
  exit 0
fi
python3 - "$work/info.json" <<'EOF'
import json, sys
info = json.load(open(sys.argv[1]))
assert "name" in info, f"the full corpus does not answer: {info}"
c = info["corpus"]
assert c["kind"] == "full", c
print(f"the full corpus{' (the D1 backup)' if info.get('backup') else ''}: {c['books']} books, {c['passages']:,} passages, "
      f"{info['tools']['offered']} tools")
EOF
curl -A "$UA" -fsS --max-time 300 -X POST -H "Content-Type: application/json" -H "Origin: $SITE_URL" "${owner[@]}" \
  -d '{"name": "classics.search", "arguments": {"query": "桂枝汤", "k": 3}}' "$SITE_URL/api/call" -o "$work/call.json"
python3 - "$work/call.json" <<'EOF'
import json, sys
out = json.load(open(sys.argv[1]))
assert out["ok"] and out["citations"], out
print("a search on the full corpus:", out["summary"], [c["passage_id"] for c in out["citations"]][:3])
EOF
