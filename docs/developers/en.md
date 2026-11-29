# TaoChronos API · Developer guide

The TaoChronos API at `https://api.impf.ai` gives your programs three things: **Tao-R1**, a reasoning model for the
classics of Chinese medicine, in the OpenAI-compatible Chat Completions format; **evidence search** over the full corpus
of classical texts; and **citation verification**, which checks that a quotation is where it is said to be. Every
evidence answer comes with the passages it rests on.

This guide covers getting a key, making calls, the daily allowance and the limits, errors, and good practice. Every
path below is under the base URL `https://api.impf.ai/v1`.

## Get started in five minutes

1. Register at [console.impf.ai](https://console.impf.ai) with your email address: a code is sent to it. You can add a passkey or a password afterwards.
2. Open **API keys** and create a key: give it a name, choose **test** or **live**, and keep the scopes you need. A live key asks for your passkey's touch. The key is shown **once**: copy it then.
3. Keep the key on your server, for example in an environment variable.
4. Make your first call.
5. See what is left of today's allowance.

```bash
export TAO_API_KEY="tao_live_…"
```

```bash
curl -sS https://api.impf.ai/v1/chat/completions \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"model": "Tao-R1", "messages": [{"role": "user", "content": "桂枝汤主治何证？"}]}'
```

```bash
curl -sS https://api.impf.ai/v1/limits -H "Authorization: Bearer $TAO_API_KEY"
```

> The API sends no CORS headers, so a web page cannot call it. Call it from your server, and never put a key in a web page, an app's bundle or a repository.

## Keys and authentication

Every call carries a key in the `Authorization` header: `Authorization: Bearer tao_live_…`.

- A key looks like `tao_live_…` or `tao_test_…`. Both spend your daily allowance; the environment is a label for your own use, and only a live key spends credits where calls are paid in credits.
- A key belongs to a project of your organisation and to you, its **owner**: its calls spend your allowance. Another key does not add to it.
- A key's last seven characters are a checksum: a mistyped or truncated key is refused at once (`401 invalid_key`).
- Revoke a key in the console (a live key needs your passkey's touch). A revoked key is refused at once (`401 revoked_key`).

A key's scopes are chosen when it is made:

| Scope | Allows |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage` and `GET /v1/requests/{id}` |

A call outside its key's scopes is refused (`403 scope`).

## Quickstart

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python, with the OpenAI SDK

Any Chat Completions client takes the API as its base URL.

```python
import os
from openai import OpenAI

client = OpenAI(base_url="https://api.impf.ai/v1", api_key=os.environ["TAO_API_KEY"])
answer = client.chat.completions.create(
    model="Tao-R1",
    messages=[{"role": "user", "content": "桂枝汤主治何证？"}],
    max_tokens=2048,
)
print(answer.choices[0].message.content)
```

### Python, streaming

```python
stream = client.chat.completions.create(
    model="Tao-R1",
    messages=[{"role": "user", "content": "麻黄汤与桂枝汤何别？"}],
    stream=True,
)
for chunk in stream:
    if chunk.choices and chunk.choices[0].delta.content:
        print(chunk.choices[0].delta.content, end="", flush=True)
```

### JavaScript or TypeScript (Node 18+, Deno, Workers)

```ts
const res = await fetch("https://api.impf.ai/v1/chat/completions", {
  method: "POST",
  headers: { Authorization: `Bearer ${process.env.TAO_API_KEY}`, "Content-Type": "application/json" },
  body: JSON.stringify({ model: "Tao-R1", messages: [{ role: "user", content: "桂枝汤主治何证？" }] }),
});
if (!res.ok) throw new Error(`${res.status} ${(await res.json()).error.code}`);
const answer = await res.json();
console.log(answer.choices[0].message.content);
console.log(res.headers.get("X-Tao-Quota-Remaining"), "calls left today");
```

### Python, the standard library alone

```python
import json, os, urllib.request

def tao(path, body):
    req = urllib.request.Request(
        f"https://api.impf.ai{path}", data=json.dumps(body).encode(), method="POST",
        headers={"Authorization": f"Bearer {os.environ['TAO_API_KEY']}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.load(r)

hits = tao("/v1/evidence/search", {"query": "桂枝汤 汗出 恶风", "k": 5})
for c in hits["data"]["citations"]:
    print(c["passage_id"])
```

## Chat completions

`POST /v1/chat/completions` (scope `chat:completions`): the model's chat, in the Chat Completions format. The API
takes a documented subset of the format and reads it strictly: a field it does not take is refused
(`400 unsupported_field`), never silently ignored.

```json
{
  "model": "Tao-R1",
  "messages": [
    { "role": "system", "content": "Answer with the passages you rely on." },
    { "role": "user", "content": "桂枝汤主治何证？" }
  ],
  "max_tokens": 2048,
  "temperature": 0.3,
  "stream": false
}
```

| Field | Values | Notes |
|---|---|---|
| `model` | `Tao-R1` | `GET /v1/models` lists the models your key may call |
| `messages` | 1 to 64 | roles `system`, `user`, `assistant`, `tool`; text, or text parts (`{"type": "text", "text": …}`); no images |
| `max_tokens` or `max_completion_tokens` | 1 to 8,192 | 4,096 when neither is given; Tao-R1's reasoning counts against it |
| `temperature` | 0 to 1 | 0 is the least randomness |
| `top_p` | above 0, up to 1 | |
| `stop` | 1 to 4 texts | |
| `stream`, `stream_options.include_usage` | | server-sent events; the usage in the last event when asked |
| `tools` (1 to 32 functions), `tool_choice` | | your program runs the tools and sends back their results |
| `n` | 1 | one answer a request |

The answer is a `chat.completion` object (or, when streaming, `chat.completion.chunk` events) with `"model": "Tao-R1"`
and `"id"` set to your request's id, the same as the `X-Request-Id` header. It carries the protocol's fields only —
role, content, tool calls, reasoning, finish reason and usage — so its message can be given back exactly as it came.

**Reasoning.** Tao-R1 reasons before it answers. Its reasoning comes in `reasoning_details` on the assistant's message
(formats named `Tao-…`). In a tool loop, give the assistant's message back with its `reasoning_details` in the next
turn.

**Streams.** A stream is a series of `data:` events ending with `data: [DONE]`. A stream that fails after it began ends
with an event `{"error": {…}}`.

### Tool calls

The model may ask your program to run a tool; your program runs it and sends back the result. Each round is one
request, and each counts once: a question, a search and the final answer is three requests.

```python
import json, os
import httpx
from openai import OpenAI

client = OpenAI(base_url="https://api.impf.ai/v1", api_key=os.environ["TAO_API_KEY"])
tools = [{"type": "function", "function": {
    "name": "search_classics",
    "description": "Search the classical texts of Chinese medicine",
    "parameters": {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]}}}]

def search_classics(query):
    res = client.post("/evidence/search", body={"query": query, "k": 5}, cast_to=httpx.Response)
    return res.json()["data"]["text"]

messages = [{"role": "user", "content": "桂枝汤出自何书？主治何证？请引原文。"}]
for _ in range(4):
    reply = client.chat.completions.create(model="Tao-R1", messages=messages, tools=tools)
    message = reply.choices[0].message
    messages.append(message.model_dump(exclude_none=True))  # as it came, its reasoning included
    if not message.tool_calls:
        print(message.content)
        break
    for call in message.tool_calls:
        result = search_classics(**json.loads(call.function.arguments))
        messages.append({"role": "tool", "tool_call_id": call.id, "content": result})
```

## Models

`GET /v1/models` (scope `models:read`) lists the models your key may call. It counts nothing against your allowance.

```json
{
  "object": "list",
  "data": [{
    "id": "Tao-R1", "object": "model",
    "capabilities": { "streaming": true, "tools": true, "reasoning": true },
    "limits": { "max_output_tokens": 8192, "default_output_tokens": 4096, "max_messages": 64 }
  }]
}
```

## Evidence search

`POST /v1/evidence/search` (scope `evidence:search`) searches the full corpus of classical texts and answers with the
passages it found.

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| Field | Values | Notes |
|---|---|---|
| `query` | text, 1 to 500 characters | a question, terms or a phrase |
| `k` | 1 to 50, default 10 | how many passages |
| `after`, `before` | years, −5000 to 5000 | only passages dated within |
| `books` | 1 to 20 titles | only these works |

## Citation verification

`POST /v1/citations/verify` (scope `citations:verify`) looks for a quotation verbatim, then after normalising variant
characters, and says where it is.

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

`quote` is 1 to 2,000 characters; `passage_id` is optional and names where the quotation is said to be.

Search and verification answer alike:

```json
{
  "id": "req_…",
  "object": "evidence.search",
  "created": 1795824000,
  "data": {
    "result": { "…": "the tool's own result" },
    "citations": [{ "passage_id": "…" }],
    "summary": "…",
    "text": "the result, compacted for a language model"
  },
  "usage": { "credits": 0, "environment": "live", "price_version": "p…" }
}
```

`data.result` is the corpus tool's own result, and its shape follows the tool. `data.text` is the same result
compacted for a language model, should you hand it to one.

## The daily allowance

Each registered person has one daily allowance, shared by chat, evidence search and citation verification, whichever
of their keys, projects, organisations or models the calls come through:

| Tier | A day | At once |
|---|---|---|
| Standard (everyone) | 5 | 1 |
| Super VIP (named by the service's administrators) | 1,000 | 4 |

The allowance renews at **00:00 UTC** (08:00 in Singapore). `GET /v1/limits` tells your tier.

These are the defaults. The service's administrators may change a tier's two numbers, or give an account numbers of its own in place of its tier's: `GET /v1` tells each tier's numbers in force, and `GET /v1/limits` tells yours (`own`, when your account has numbers of its own).

- **Counted:** a request admitted and sent to the service, whether it answers, fails, runs out of time or you leave before its end; and any request that may have run (a connection that failed under it, a tool that failed while it ran).
- **Not counted:** a request refused before it runs (its body, its scope, a limit); a repeat answered from before (`Idempotency-Key`); a request the service says it refused without running it — the answer then says `nothing was counted`.

Every answer to a counted request carries what is left:

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` is the next 00:00 UTC in Unix seconds. A spent allowance is `429 daily_quota_exceeded`, with a
`Retry-After` header that runs until midnight UTC.

## Limits

| Limit | Value | Refusal |
|---|---|---|
| calls per key | 60 a minute | `429 rate` |
| in flight per key | 2 | `429 concurrency` |
| in flight per organisation | 4 | `429 concurrency` |
| in flight per person | 1 (super VIP: 4) | `429 user_concurrency` |
| calls per person a day | 5 (super VIP: 1,000) | `429 daily_quota_exceeded` |
| a request's body | 64 KiB | `413 too_large` |

The two numbers per person above are the defaults: `GET /v1/limits` tells yours.

Every `429` carries `Retry-After`, in seconds.

## Repeating a request safely

Send an `Idempotency-Key` header, of 1 to 255 visible characters, with a POST. The same key with the same request, within a day,
in the same project and environment, is answered with the first answer (`Idempotent-Replayed: true`) and counted once,
whichever of your keys sends it.

| Case | Answer |
|---|---|
| another request under the same key | `422 idempotency_conflict` |
| the first is still running | `409 request_in_progress`, with `Retry-After: 1` |
| the first ended without a known outcome | `409 request_outcome_unknown`: it is not run again |
| the first was a stream | `409 stream_replay_unavailable`: a stream is neither kept nor run again |
| the first was refused before it ran | the repeat runs |

Use a new key for each new request, and the same key when you retry the same request.

## Errors

An error is JSON with the request's id and an `error` object:

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| Status | `type` | Some `code`s | Retry? |
|---|---|---|---|
| 400 | `invalid_request` | `json`, `field`, `unsupported_field`, `unsupported_content`, `type`, `length`, `range`, `value`, `idempotency_key` | no: fix the request |
| 401 | `authentication` | `missing_key`, `invalid_key`, `revoked_key`, `expired_key` | no: fix the key |
| 402 | `insufficient_credits` | `credits`, `project_limit` | after adding credits |
| 403 | `permission` | `scope`, `user_binding_required`, `member_suspended`, `user_suspended`, `model_access` | no |
| 404 | `not_found` | `model_not_found`, `request`, `path` | no |
| 409 | `conflict` | `request_in_progress`, `request_outcome_unknown`, `stream_replay_unavailable` | `request_in_progress` only, after `Retry-After` |
| 413 | `invalid_request` | `too_large` | no |
| 422 | `invalid_request` | `tool_refused`, `idempotency_conflict` | no |
| 429 | `rate_limit` | `daily_quota_exceeded`, `user_concurrency`, `rate`, `concurrency`, `address`, `model_busy` | yes, after `Retry-After` |
| 502, 503, 504 | `unavailable` | `model_error`, `model_unavailable`, `model_timeout`, `model_stalled`, `tool_failed`, `corpus`, `corpus_timeout` | yes, with a backoff |

Whether a failure was counted is in its message (`nothing was counted`, or `counted`) and in `X-Tao-Quota-Remaining`.
Every answer carries `X-Request-Id`: log it, and quote it when you write to us.

## Usage, limits and records

- `GET /v1/limits`: your key, its rate, what is in flight, how calls are paid, and your allowance (`user_quota`: `tier`, `limit`, `concurrency`, `own`, `used`, `in_flight`, `remaining`, `reset_at`).
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD` (scope `usage:read`): your key's project's calls, counted calls, failures, refusals and tokens by day, product and environment. Both days default to today, in UTC.
- `GET /v1/requests/{id}` (scope `usage:read`): one request's record — its product, model, outcome (`succeeded`, `failed`, `cancelled`, `unknown`, `released`), whether it was counted and its tokens — for seven days, to its owner's keys of its organisation.
- `GET /v1`, with no key: the service's description — its products, models, the allowance's tiers and this guide's address.

## Good practice

- Keep keys on your server. Use one key per service or environment, so that you can revoke one without stopping the others.
- When you retry a POST, send the same `Idempotency-Key`: a retry then never runs twice nor counts twice.
- Retry only what may succeed later — `429` and `5xx` — after the `Retry-After` it gives, or with an exponential backoff and some jitter. Do not retry a `400`, `401`, `403` or `422`.
- Watch `X-Tao-Quota-Remaining`, and keep tool loops short: each round is a request.
- Stream long answers, so that your users see them as they come.
- Treat an `unknown` outcome as counted: it was.
- Quote the passages an answer rests on: `data.citations` and `passage_id` say where each one is.

## Data and privacy

- Kept for each request, for seven days: its product, model, outcome, whether it was counted, and its tokens. No prompt and no answer is kept, except an idempotent request's answer, for a day, to answer its repeat.
- Chat messages are sent, through a private gateway, to the model's provider to be answered. Nothing else of yours goes with them: no key, no cookie, no header.
- The answers are research material about classical texts, not medical advice.

## Help

When you write to us, give the `X-Request-Id` of the call, and your account ID and organisation ID — both are shown in
the console. The console also shows your allowance, your latest requests and your usage by day.
