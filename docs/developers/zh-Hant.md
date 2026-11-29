# 道乃久 API · 開發者指南

道乃久 API（`https://api.impf.ai`）為你的程式提供三項功能：**Tao-R1**——專為中醫古籍打造的推理模型，採用與 OpenAI
相容的 Chat Completions 格式；在古籍全量語料中進行**證據檢索**；以及**引文核驗**——確認一段引文是否確實出自它所稱的位置。每一筆證據回應都附有它所依據的原文段落。

本指南說明如何取得金鑰、發出呼叫、每日呼叫額度與各項限制、錯誤處理，以及最佳實務。下文所有路徑都位於基礎 URL
`https://api.impf.ai/v1` 之下。

## 五分鐘快速上手

1. 在 [console.impf.ai](https://console.impf.ai) 用電子郵件註冊：驗證碼會寄到你的信箱。之後可以新增通行密鑰或設定密碼。
2. 開啟 **API 金鑰**，建立一把金鑰：取個名稱，選擇 **測試** 或 **正式**，並保留你需要的權限。建立正式金鑰時需要用通行密鑰確認。金鑰**只會顯示一次**：請當場複製。
3. 把金鑰存放在你的伺服器上，例如放在環境變數裡。
4. 發出第一次呼叫。
5. 查看今天還剩多少額度。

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

> 這個 API 不會傳回 CORS 標頭，因此網頁無法直接呼叫它。請從你的伺服器呼叫；絕對不要把金鑰放進網頁、應用程式的打包檔或程式碼儲存庫。

## 金鑰與驗證

每次呼叫都要在 `Authorization` 標頭中帶上金鑰：`Authorization: Bearer tao_live_…`。

- 金鑰的格式是 `tao_live_…` 或 `tao_test_…`。兩者都會消耗你的每日額度；「環境」只是供你自己區分用的標籤，在以點數計費的部署中，只有正式金鑰會消耗點數。
- 金鑰屬於你所在組織的某個專案，也屬於你——它的**擁有者**：用它發出的呼叫都記在你的額度上。多建一把金鑰並不會增加額度。
- 金鑰的最後七個字元是檢查碼：輸入錯誤或被截斷的金鑰會立即被拒絕（`401 invalid_key`）。
- 可在控制檯撤銷金鑰（正式金鑰需要用通行密鑰確認）。已撤銷的金鑰會立即被拒絕（`401 revoked_key`）。

金鑰的權限在建立時選定：

| 權限 | 允許的呼叫 |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage` 和 `GET /v1/requests/{id}` |

超出金鑰權限的呼叫會被拒絕（`403 scope`）。

## 快速入門

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python：使用 OpenAI SDK

任何 Chat Completions 用戶端都能把本 API 設為基礎 URL。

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

### Python：串流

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

### Python：只用標準函式庫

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

## 對話補全

`POST /v1/chat/completions`（權限 `chat:completions`）：模型的對話功能，採用 Chat Completions 格式。API 接受該格式中有文件說明的一個子集，並嚴格解析：不接受的欄位會被拒絕（`400 unsupported_field`），絕不會被默默忽略。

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

| 欄位 | 可用值 | 說明 |
|---|---|---|
| `model` | `Tao-R1` | `GET /v1/models` 會列出你的金鑰可呼叫的模型 |
| `messages` | 1 到 64 則 | 角色為 `system`、`user`、`assistant`、`tool`；內容為文字，或文字片段（`{"type": "text", "text": …}`）；不支援圖片 |
| `max_tokens` 或 `max_completion_tokens` | 1 到 8,192 | 兩者都未提供時為 4,096；Tao-R1 的推理也計入其中 |
| `temperature` | 0 到 1 | 0 表示隨機性最低 |
| `top_p` | 大於 0，最大為 1 | |
| `stop` | 1 到 4 段文字 | |
| `stream`、`stream_options.include_usage` | | 伺服器推送事件（SSE）；有要求時，會在最後一個事件中附上用量 |
| `tools`（1 到 32 個函式）、`tool_choice` | | 由你的程式執行工具，並把結果傳回 |
| `n` | 1 | 每次請求一個回答 |

回應是一個 `chat.completion` 物件（串流時則是一系列 `chat.completion.chunk` 事件），其中 `"model": "Tao-R1"`，`"id"` 為這次請求的編號，與 `X-Request-Id` 標頭相同。回應只包含協定規定的欄位——角色、內容、工具呼叫、推理、結束原因和用量——因此其中的訊息可以原封不動地傳回。

**推理。** Tao-R1 會先推理再作答。推理內容放在助理訊息的 `reasoning_details` 中（格式名稱為 `Tao-…`）。在工具呼叫迴圈中，請在下一輪把助理訊息連同它的 `reasoning_details` 一起傳回。

**串流。** 串流由一系列 `data:` 事件組成，並以 `data: [DONE]` 結束。開始後才失敗的串流，會以一個 `{"error": {…}}` 事件結束。

### 工具呼叫

模型可以要求你的程式執行某個工具；你的程式執行後再把結果傳回。每一輪都是一次請求，各計一次：一個問題、一次檢索，再加上最後的回答，共計三次請求。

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

## 模型

`GET /v1/models`（權限 `models:read`）會列出你的金鑰可呼叫的模型。這個呼叫不計入額度。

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

## 證據檢索

`POST /v1/evidence/search`（權限 `evidence:search`）在古籍全量語料中檢索，並傳回找到的原文段落。

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| 欄位 | 可用值 | 說明 |
|---|---|---|
| `query` | 文字，1 到 500 個字元 | 一個問題、幾個檢索詞或一個片語 |
| `k` | 1 到 50，預設為 10 | 要傳回幾個段落 |
| `after`、`before` | 年份，−5000 到 5000 | 只傳回年代在此範圍內的段落 |
| `books` | 1 到 20 個書名 | 只在這些書中檢索 |

## 引文核驗

`POST /v1/citations/verify`（權限 `citations:verify`）先逐字查找一段引文，再於異體字正規化後查找，並指出它的位置。

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

`quote` 為 1 到 2,000 個字元；`passage_id` 可省略，用來指明這段引文據稱出自何處。

檢索與核驗的回應格式相同：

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

`data.result` 是語料工具本身的結果，結構依工具而定。`data.text` 是同一結果為語言模型精簡後的文字，若要交給模型閱讀，可以直接使用。

## 每日呼叫額度

每位註冊使用者有一份每日額度，由對話、證據檢索和引文核驗共用，不論呼叫來自其名下哪一把金鑰、哪個專案、組織或模型：

| 等級 | 每天 | 同時進行 |
|---|---|---|
| 標準（所有人） | 5 | 1 |
| 超級 VIP（由服務的管理員指定） | 1,000 | 4 |

額度在 **UTC 零點**（新加坡時間 08:00）重設。`GET /v1/limits` 會告訴你所屬的等級。

這些是預設值。服務的管理員可以變更某個等級的這兩個數值，也可以為某個帳戶設定它自己的數值，取代其等級的數值：`GET /v1` 會告訴你各等級現行的數值，`GET /v1/limits` 會告訴你自己的數值（帳戶有自己的數值時，見 `own`）。

- **計入額度：** 已被接受並送往服務的請求——無論它得到回應、失敗、逾時，或你在結束前就離開；以及任何可能已經執行的請求（執行中連線中斷、工具在執行時失敗）。
- **不計入額度：** 執行前就被拒絕的請求（因請求主體、權限或限制不符）；以先前的回應答覆的重複請求（`Idempotency-Key`）；服務表明未執行即拒絕的請求——此時回應會註明 `nothing was counted`。

每一個計入額度的回應都會附上剩餘額度：

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` 是下一個 UTC 零點的 Unix 秒數。額度用完時會傳回 `429 daily_quota_exceeded`，並附上 `Retry-After` 標頭，其值為到 UTC 零點為止的秒數。

## 各項限制

| 限制 | 數值 | 拒絕時的代碼 |
|---|---|---|
| 每把金鑰的呼叫次數 | 每分鐘 60 次 | `429 rate` |
| 每把金鑰同時進行的請求 | 2 個 | `429 concurrency` |
| 每個組織同時進行的請求 | 4 個 | `429 concurrency` |
| 每人同時進行的請求 | 1 個（超級 VIP：4 個） | `429 user_concurrency` |
| 每人每天的呼叫次數 | 5 次（超級 VIP：1,000 次） | `429 daily_quota_exceeded` |
| 請求主體大小 | 64 KiB | `413 too_large` |

上表中每人的兩項是預設值：你自己的數值，請見 `GET /v1/limits`。

每個 `429` 都帶有 `Retry-After`，單位為秒。

## 安全地重送請求

在 POST 請求中加上 `Idempotency-Key` 標頭，值為 1 到 255 個可見字元。在一天之內、同一專案與環境中，以同一個鍵送出同一個請求，會得到第一次的回應（`Idempotent-Replayed: true`），而且只計一次，不論由你的哪一把金鑰送出。

| 情況 | 回應 |
|---|---|
| 同一個鍵用於另一個請求 | `422 idempotency_conflict` |
| 第一次請求仍在進行中 | `409 request_in_progress`，並附上 `Retry-After: 1` |
| 第一次請求結束時結果未知 | `409 request_outcome_unknown`：不會再執行一次 |
| 第一次請求是串流 | `409 stream_replay_unavailable`：串流既不保留，也不會再執行一次 |
| 第一次請求在執行前就被拒絕 | 重送的請求會照常執行 |

每個新請求請使用新的鍵；重試同一個請求時，請使用同一個鍵。

## 錯誤

錯誤以 JSON 傳回，包含請求編號和一個 `error` 物件：

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| 狀態碼 | `type` | 部分 `code` | 可否重試 |
|---|---|---|---|
| 400 | `invalid_request` | `json`、`field`、`unsupported_field`、`unsupported_content`、`type`、`length`、`range`、`value`、`idempotency_key` | 否：請修正請求 |
| 401 | `authentication` | `missing_key`、`invalid_key`、`revoked_key`、`expired_key` | 否：請修正金鑰 |
| 402 | `insufficient_credits` | `credits`、`project_limit` | 補充點數後 |
| 403 | `permission` | `scope`、`user_binding_required`、`member_suspended`、`user_suspended`、`model_access` | 否 |
| 404 | `not_found` | `model_not_found`、`request`、`path` | 否 |
| 409 | `conflict` | `request_in_progress`、`request_outcome_unknown`、`stream_replay_unavailable` | 僅限 `request_in_progress`，等 `Retry-After` 之後 |
| 413 | `invalid_request` | `too_large` | 否 |
| 422 | `invalid_request` | `tool_refused`、`idempotency_conflict` | 否 |
| 429 | `rate_limit` | `daily_quota_exceeded`、`user_concurrency`、`rate`、`concurrency`、`address`、`model_busy` | 可以，等 `Retry-After` 之後 |
| 502、503、504 | `unavailable` | `model_error`、`model_unavailable`、`model_timeout`、`model_stalled`、`tool_failed`、`corpus`、`corpus_timeout` | 可以，並採用退避策略 |

失敗是否計入額度，會寫在錯誤訊息中（`nothing was counted` 或 `counted`），也會反映在 `X-Tao-Quota-Remaining` 中。每個回應都帶有 `X-Request-Id`：請記錄下來，聯絡我們時請提供它。

## 用量、限制與請求記錄

- `GET /v1/limits`：你的金鑰、它的速率、正在進行的呼叫、計費方式，以及你的額度（`user_quota`：`tier`、`limit`、`concurrency`、`own`、`used`、`in_flight`、`remaining`、`reset_at`）。
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD`（權限 `usage:read`）：你的金鑰所屬專案按日期、產品與環境統計的呼叫次數、計入額度的次數、失敗、拒絕與 Token。兩個日期預設都是今天（UTC）。
- `GET /v1/requests/{id}`（權限 `usage:read`）：單一請求的記錄——產品、模型、結果（`succeeded`、`failed`、`cancelled`、`unknown`、`released`）、是否計入額度及 Token 用量——保留七天，僅限請求擁有者在該組織中的金鑰查詢。
- `GET /v1`，不需金鑰：服務說明——產品、模型、額度等級，以及本指南的網址。

## 最佳實務

- 金鑰只放在伺服器上。每個服務或環境各用一把金鑰，這樣撤銷其中一把時，不會影響其他服務。
- 重試 POST 請求時，請帶上同一個 `Idempotency-Key`：如此一來，重試既不會執行兩次，也不會計兩次。
- 只重試之後可能成功的錯誤——`429` 和 `5xx`——依回應給出的 `Retry-After` 等待，或採用加上隨機抖動的指數退避。不要重試 `400`、`401`、`403` 或 `422`。
- 留意 `X-Tao-Quota-Remaining`，並讓工具呼叫迴圈盡量簡短：每一輪都是一次請求。
- 較長的回答請使用串流，讓你的使用者可以邊產生邊閱讀。
- 把結果為 `unknown` 的請求視為已計入額度：它確實已計入。
- 引用回答所依據的原文段落：`data.citations` 和 `passage_id` 會指出每一段的出處。

## 資料與隱私

- 每個請求保留七天的內容：產品、模型、結果、是否計入額度，以及 Token 用量。不保留任何提示或回答；唯一的例外是帶有冪等鍵的請求的回應，會保留一天，用來答覆它的重複請求。
- 對話訊息會經由私有閘道器傳送給模型供應商以產生回答。你的其他任何資料都不會隨之傳送：沒有金鑰、沒有 Cookie，也沒有標頭。
- 回答是關於古籍的研究資料，不構成醫療建議。

## 協助

聯絡我們時，請提供該次呼叫的 `X-Request-Id`，以及你的帳戶編號和組織編號——兩者都顯示在控制檯中。控制檯也會顯示你的額度、最近的請求，以及每日用量。
