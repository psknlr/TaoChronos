# 道乃久开发者接口 · 开发者指南

道乃久开发者接口（`https://api.impf.ai`）为你的程序提供三项能力：**Tao-R1**——面向中医古籍的推理模型，采用与 OpenAI
兼容的 Chat Completions 格式；对古籍全量语料的**证据检索**；以及**引文核验**——核对一段引文是否确在所称之处。每一条证据回答都附有它所依据的原文段落。

本指南介绍如何获取密钥、发起调用、每日调用额度与各项限制、错误处理以及最佳实践。下文所有路径都位于基础地址
`https://api.impf.ai/v1` 之下。

## 五分钟上手

1. 在 [console.impf.ai](https://console.impf.ai) 用邮箱注册：验证码会发到你的邮箱。之后可以添加通行密钥或设置密码。
2. 打开 **API 密钥**，新建一个密钥：起个名字，选择 **测试** 或 **正式**，保留你需要的权限。创建正式密钥需要用通行密钥确认。密钥**只显示一次**：请当场复制。
3. 把密钥保存在你的服务器上，例如放在环境变量里。
4. 发起第一次调用。
5. 查看今天还剩多少额度。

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

> 接口不返回 CORS 头，网页无法直接调用它。请从你的服务器调用；不要把密钥放进网页、应用安装包或代码仓库。

## 密钥与鉴权

每次调用都在 `Authorization` 头里带上密钥：`Authorization: Bearer tao_live_…`。

- 密钥形如 `tao_live_…` 或 `tao_test_…`。两者都消耗你的每日额度；“环境”只是供你自己区分的标签，在按积分计费的部署中只有正式密钥消耗积分。
- 密钥属于你所在组织的某个项目，也属于你——它的**归属人**：用它发起的调用记在你的额度上。多建一个密钥不会增加额度。
- 密钥的最后七个字符是校验码：输错或被截断的密钥会立即被拒绝（`401 invalid_key`）。
- 在控制台撤销密钥（正式密钥需要用通行密钥确认）。已撤销的密钥立即失效（`401 revoked_key`）。

密钥的权限在创建时选定：

| 权限 | 允许调用 |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage` 和 `GET /v1/requests/{id}` |

超出密钥权限的调用会被拒绝（`403 scope`）。

## 快速开始

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python：使用 OpenAI SDK

任何 Chat Completions 客户端都可以把本接口作为基础地址。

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

### Python：流式输出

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

### JavaScript 或 TypeScript（Node 18+、Deno、Workers）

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

### Python：只用标准库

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

## 对话补全

`POST /v1/chat/completions`（权限 `chat:completions`）：模型对话，采用 Chat Completions 格式。接口接受该格式中有文档说明的一个子集，并严格读取：不接受的字段会被拒绝（`400 unsupported_field`），绝不会被悄悄忽略。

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

| 字段 | 取值 | 说明 |
|---|---|---|
| `model` | `Tao-R1` | `GET /v1/models` 列出你的密钥可以调用的模型 |
| `messages` | 1 到 64 条 | 角色为 `system`、`user`、`assistant`、`tool`；内容为文本，或文本片段（`{"type": "text", "text": …}`）；不支持图片 |
| `max_tokens` 或 `max_completion_tokens` | 1 到 8,192 | 两者都不给时为 4,096；Tao-R1 的推理也计入其中 |
| `temperature` | 0 到 1 | 0 表示随机性最小 |
| `top_p` | 大于 0，至多 1 | |
| `stop` | 1 到 4 段文本 | |
| `stream`、`stream_options.include_usage` | | 服务器推送事件（SSE）；要求时在最后一个事件里附上用量 |
| `tools`（1 到 32 个函数）、`tool_choice` | | 由你的程序执行工具，并把结果发回 |
| `n` | 1 | 每次请求一个回答 |

回答是一个 `chat.completion` 对象（流式时为一系列 `chat.completion.chunk` 事件），其中 `"model": "Tao-R1"`，`"id"` 为本次请求的编号，与响应头 `X-Request-Id` 相同。回答只含协议规定的字段——角色、内容、工具调用、推理、结束原因和用量——因此其中的消息可以原样发回。

**推理。** Tao-R1 先推理再作答。推理内容在助手消息的 `reasoning_details` 中（格式名为 `Tao-…`）。在工具调用循环里，请把助手消息连同它的 `reasoning_details` 在下一轮原样发回。

**流式。** 流由一系列 `data:` 事件组成，以 `data: [DONE]` 结束。开始后才出错的流，以一个 `{"error": {…}}` 事件结束。

### 工具调用

模型可以请你的程序执行某个工具；你的程序执行后把结果发回。每一轮都是一次请求，各计一次：一个问题、一次检索加最后的回答，共计三次请求。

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

## 模型列表

`GET /v1/models`（权限 `models:read`）列出你的密钥可以调用的模型。它不计入额度。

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

## 证据检索

`POST /v1/evidence/search`（权限 `evidence:search`）在古籍全量语料中检索，并返回找到的原文段落。

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| 字段 | 取值 | 说明 |
|---|---|---|
| `query` | 文本，1 到 500 字符 | 一个问题、若干检索词或一句短语 |
| `k` | 1 到 50，默认 10 | 返回多少段 |
| `after`、`before` | 年份，−5000 到 5000 | 只返回年代在此范围内的段落 |
| `books` | 1 到 20 个书名 | 只在这些书中检索 |

## 引文核验

`POST /v1/citations/verify`（权限 `citations:verify`）先逐字查找一段引文，再在异体字归一后查找，并说明它在哪里。

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

`quote` 为 1 到 2,000 字符；`passage_id` 可选，指明这段引文据称出自何处。

检索与核验的回答格式相同：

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

`data.result` 是语料工具自身的结果，结构随工具而定。`data.text` 是同一结果为大语言模型压缩后的文本，如果你要交给模型阅读，可以直接使用。

## 每日调用额度

每位注册用户有一份每日额度，由对话、证据检索和引文核验共用，不论调用来自其名下哪个密钥、项目、组织或模型：

| 等级 | 每天 | 同时进行 |
|---|---|---|
| 标准（所有人） | 5 | 1 |
| 超级 VIP（由服务的管理员指定） | 1,000 | 4 |

额度在 **UTC 零点**（新加坡时间 08:00）重置。`GET /v1/limits` 会告诉你所在的等级。

这些是默认值。服务的管理员可以更改某个等级的这两个数值，也可以给某个账户设定它自己的数值，取代其等级的数值：`GET /v1` 告诉你各等级现行的数值，`GET /v1/limits` 告诉你自己的（账户有自己的数值时，见 `own`）。

- **计入额度：** 已被接纳并发往服务的请求——无论它得到回答、失败、超时，还是你在结束前离开；以及任何可能已经执行的请求（执行中连接断开、工具在运行时失败）。
- **不计入额度：** 执行前就被拒绝的请求（请求体、权限或限制不符）；用之前的回答答复的重复请求（`Idempotency-Key`）；服务表明未执行即拒绝的请求——此时回答会写明 `nothing was counted`。

每一次计入额度的回答都会附上剩余额度：

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` 是下一个 UTC 零点的 Unix 秒数。额度用完时返回 `429 daily_quota_exceeded`，`Retry-After` 头给出到 UTC 零点的秒数。

## 各项限制

| 限制 | 数值 | 拒绝时的代码 |
|---|---|---|
| 每个密钥的调用次数 | 每分钟 60 次 | `429 rate` |
| 每个密钥同时进行 | 2 个 | `429 concurrency` |
| 每个组织同时进行 | 4 个 | `429 concurrency` |
| 每人同时进行 | 1 个（超级 VIP：4 个） | `429 user_concurrency` |
| 每人每天调用次数 | 5 次（超级 VIP：1,000 次） | `429 daily_quota_exceeded` |
| 请求体大小 | 64 KiB | `413 too_large` |

上表中每人的两项是默认值：你自己的，见 `GET /v1/limits`。

每个 `429` 都带有 `Retry-After`，单位为秒。

## 安全地重发请求

在 POST 请求中加上 `Idempotency-Key` 头，值为 1 到 255 个可见字符。同一个键、同一个请求，在一天之内、同一项目与环境中，会得到第一次的回答（`Idempotent-Replayed: true`），并且只计一次，无论由你的哪个密钥发出。

| 情形 | 回答 |
|---|---|
| 同一个键用于另一个请求 | `422 idempotency_conflict` |
| 第一次请求仍在进行 | `409 request_in_progress`，并带 `Retry-After: 1` |
| 第一次请求结束时结果未知 | `409 request_outcome_unknown`：不会再执行一次 |
| 第一次请求是流式的 | `409 stream_replay_unavailable`：流既不保留，也不会再执行一次 |
| 第一次请求在执行前就被拒绝 | 重发的请求会执行 |

每个新请求用一个新的键；重试同一个请求时用同一个键。

## 错误

错误以 JSON 返回，包含请求编号和一个 `error` 对象：

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| 状态码 | `type` | 部分 `code` | 可否重试 |
|---|---|---|---|
| 400 | `invalid_request` | `json`、`field`、`unsupported_field`、`unsupported_content`、`type`、`length`、`range`、`value`、`idempotency_key` | 否：请修正请求 |
| 401 | `authentication` | `missing_key`、`invalid_key`、`revoked_key`、`expired_key` | 否：请修正密钥 |
| 402 | `insufficient_credits` | `credits`、`project_limit` | 补充积分后 |
| 403 | `permission` | `scope`、`user_binding_required`、`member_suspended`、`user_suspended`、`model_access` | 否 |
| 404 | `not_found` | `model_not_found`、`request`、`path` | 否 |
| 409 | `conflict` | `request_in_progress`、`request_outcome_unknown`、`stream_replay_unavailable` | 仅 `request_in_progress`，等 `Retry-After` 之后 |
| 413 | `invalid_request` | `too_large` | 否 |
| 422 | `invalid_request` | `tool_refused`、`idempotency_conflict` | 否 |
| 429 | `rate_limit` | `daily_quota_exceeded`、`user_concurrency`、`rate`、`concurrency`、`address`、`model_busy` | 可以，等 `Retry-After` 之后 |
| 502、503、504 | `unavailable` | `model_error`、`model_unavailable`、`model_timeout`、`model_stalled`、`tool_failed`、`corpus`、`corpus_timeout` | 可以，并逐次延长等待 |

失败是否计入额度，写在错误消息里（`nothing was counted` 或 `counted`），也体现在 `X-Tao-Quota-Remaining` 中。每个回答都带有 `X-Request-Id`：请记录下来，联系我们时请提供它。

## 用量、限制与请求记录

- `GET /v1/limits`：你的密钥、它的速率、正在进行的调用、计费方式，以及你的额度（`user_quota`：`tier`、`limit`、`concurrency`、`own`、`used`、`in_flight`、`remaining`、`reset_at`）。
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD`（权限 `usage:read`）：你的密钥所在项目按日、产品和环境统计的调用次数、计入额度的次数、失败、拒绝和 Token。两个日期默认都是今天（UTC）。
- `GET /v1/requests/{id}`（权限 `usage:read`）：一次请求的记录——产品、模型、结果（`succeeded`、`failed`、`cancelled`、`unknown`、`released`）、是否计入额度及 Token 用量——保留七天，只对请求归属人在该组织中的密钥可见。
- `GET /v1`，无需密钥：服务说明——产品、模型、额度等级以及本指南的地址。

## 最佳实践

- 密钥只放在服务器上。每个服务或环境用一个密钥，这样撤销其中一个不会影响其他服务。
- 重试 POST 请求时，带上同一个 `Idempotency-Key`：这样重试既不会执行两次，也不会计两次。
- 只重试之后可能成功的错误——`429` 和 `5xx`——按回答给出的 `Retry-After` 等待，或采用带随机抖动的指数退避。不要重试 `400`、`401`、`403` 或 `422`。
- 留意 `X-Tao-Quota-Remaining`，并让工具调用循环尽量短：每一轮都是一次请求。
- 长回答请用流式输出，让你的用户边生成边看到。
- 把结果为 `unknown` 的请求视为已计入额度：它确实已计入。
- 引用回答所依据的原文段落：`data.citations` 和 `passage_id` 指明每一段的出处。

## 数据与隐私

- 每次请求保留七天的内容：产品、模型、结果、是否计入额度和 Token 用量。不保留任何提示或回答；唯一的例外是带幂等键的请求的回答，保留一天，用于答复其重复请求。
- 对话消息经私有网关发送给模型服务商以生成回答。与之同去的没有你的任何其他信息：没有密钥、没有 Cookie、没有请求头。
- 回答是关于古籍的研究材料，不构成医疗建议。

## 帮助

联系我们时，请提供该次调用的 `X-Request-Id`，以及你的账户编号和组织编号——两者都显示在控制台中。控制台还会显示你的额度、最近的请求和按日用量。
