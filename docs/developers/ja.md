# TaoChronos API · 開発者ガイド

TaoChronos API（`https://api.impf.ai`）は、あなたのプログラムに 3 つの機能を提供します：中医学の古典籍に特化した推論モデル
**Tao-R1**（OpenAI 互換の Chat Completions 形式）、古典籍のフルコーパスを対象とする**エビデンス検索**、そして引用文が出典とされる箇所に本当にあるかを確かめる**引用文の検証**です。エビデンスに関するレスポンスには、必ずその根拠となる段落が添えられます。

このガイドでは、キーの取得、呼び出しの方法、1 日の利用枠と各種の制限、エラー、ベストプラクティスを説明します。以下のパスはすべて、ベース URL
`https://api.impf.ai/v1` の下にあります。

## 5 分で始める

1. [console.impf.ai](https://console.impf.ai) でメールアドレスを使って登録します：そのアドレスに確認コードが届きます。パスキーやパスワードは後から追加できます。
2. **API キー** を開いてキーを作成します：名前を付け、**テスト** か **本番** を選び、必要なスコープを残します。本番用キーの作成には、パスキーによる確認が必要です。キーが表示されるのは**一度だけ**なので、その場でコピーしてください。
3. キーはサーバー上に保管します（環境変数に入れるなど）。
4. 最初の呼び出しを行います。
5. 今日の利用枠があとどれだけ残っているかを確認します。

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

> この API は CORS ヘッダーを返さないため、ウェブページからは呼び出せません。サーバーから呼び出してください。キーをウェブページ、アプリのバンドル、リポジトリに含めることは絶対に避けてください。

## キーと認証

すべての呼び出しで、`Authorization` ヘッダーにキーを指定します：`Authorization: Bearer tao_live_…`。

- キーの形式は `tao_live_…` または `tao_test_…` です。どちらも 1 日の利用枠を消費します。環境はご自身で区別するためのラベルにすぎず、呼び出しがクレジットで課金される環境では、クレジットを消費するのは本番用キーだけです。
- キーは組織内のいずれかのプロジェクトに属し、同時にその**所有者**であるあなたに属します：そのキーによる呼び出しは、あなたの利用枠に計上されます。キーを増やしても利用枠は増えません。
- キーの末尾 7 文字はチェックサムです：入力を誤ったキーや途中で切れたキーは、即座に拒否されます（`401 invalid_key`）。
- キーはコンソールで無効化できます（本番用キーの無効化にはパスキーによる確認が必要です）。無効化されたキーは即座に拒否されます（`401 revoked_key`）。

キーのスコープは作成時に選択します：

| スコープ | 許可される呼び出し |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage` と `GET /v1/requests/{id}` |

キーのスコープ外の呼び出しは拒否されます（`403 scope`）。

## クイックスタート

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python（OpenAI SDK を使う）

Chat Completions のクライアントであれば、どれでもこの API をベース URL として使えます。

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

### Python（ストリーミング）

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

### JavaScript または TypeScript（Node 18+、Deno、Workers）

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

### Python（標準ライブラリのみ）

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

## チャット補完

`POST /v1/chat/completions`（スコープ `chat:completions`）：Chat Completions 形式によるモデルとのチャットです。API はこの形式のうちドキュメントに記載されたサブセットを受け付け、厳密に解釈します：受け付けないフィールドは拒否され（`400 unsupported_field`）、黙って無視されることはありません。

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

| フィールド | 値 | 備考 |
|---|---|---|
| `model` | `Tao-R1` | `GET /v1/models` で、キーが呼び出せるモデルの一覧を取得できます |
| `messages` | 1～64 件 | ロールは `system`、`user`、`assistant`、`tool`。テキスト、またはテキストパーツ（`{"type": "text", "text": …}`）。画像は使えません |
| `max_tokens` または `max_completion_tokens` | 1～8,192 | どちらも指定しない場合は 4,096。Tao-R1 の推論もここに含まれます |
| `temperature` | 0～1 | 0 がもっともランダム性が低い |
| `top_p` | 0 より大きく 1 以下 | |
| `stop` | 1～4 個の文字列 | |
| `stream`、`stream_options.include_usage` | | Server-Sent Events。指定すると、最後のイベントに使用量が含まれます |
| `tools`（1～32 個の関数）、`tool_choice` | | ツールはあなたのプログラムが実行し、その結果を送り返します |
| `n` | 1 | 1 リクエストにつき 1 つの回答 |

レスポンスは `chat.completion` オブジェクト（ストリーミング時は `chat.completion.chunk` イベントの列）で、`"model": "Tao-R1"` を含み、`"id"` にはリクエストの ID が入ります。この ID は `X-Request-Id` ヘッダーと同じです。含まれるのはプロトコルで定められたフィールド（ロール、内容、ツール呼び出し、推論、終了理由、使用量）だけなので、メッセージは受け取ったとおりにそのまま送り返せます。

**推論。** Tao-R1 は回答の前に推論します。推論はアシスタントのメッセージの `reasoning_details` に入ります（形式名は `Tao-…`）。ツールのループでは、次のターンでアシスタントのメッセージを `reasoning_details` ごと送り返してください。

**ストリーム。** ストリームは一連の `data:` イベントからなり、`data: [DONE]` で終わります。開始後に失敗したストリームは、`{"error": {…}}` イベントで終わります。

### ツール呼び出し

モデルはプログラムにツールの実行を求めることがあります。プログラムはそのツールを実行し、結果を送り返します。1 往復が 1 リクエストで、それぞれ 1 回と数えます：質問、検索、最終的な回答で 3 リクエストです。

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

## モデル

`GET /v1/models`（スコープ `models:read`）は、キーが呼び出せるモデルを一覧表示します。利用枠には計上されません。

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

## エビデンス検索

`POST /v1/evidence/search`（スコープ `evidence:search`）は古典籍のフルコーパスを検索し、見つかった段落を返します。

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| フィールド | 値 | 備考 |
|---|---|---|
| `query` | テキスト、1～500 文字 | 質問、語句、またはフレーズ |
| `k` | 1～50、デフォルトは 10 | 返す段落の数 |
| `after`、`before` | 年、−5000～5000 | この範囲の年代の段落のみ |
| `books` | 1～20 件の書名 | これらの書籍のみ |

## 引用文の検証

`POST /v1/citations/verify`（スコープ `citations:verify`）は、引用文をまず一字一句そのまま探し、次に異体字を正規化してから探して、それがどこにあるかを示します。

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

`quote` は 1～2,000 文字です。`passage_id` は省略可能で、引用文の出典とされる箇所を指定します。

検索と検証のレスポンスは同じ形式です：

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

`data.result` はコーパスツール自身の結果で、その構造はツールによって異なります。`data.text` は同じ結果を言語モデル向けに圧縮したもので、モデルに渡す場合はこちらを使えます。

## 1 日の利用枠

登録ユーザーには 1 人につき 1 つの 1 日の利用枠があり、チャット、エビデンス検索、引用文の検証で共有されます。呼び出しがどのキー、プロジェクト、組織、モデルを経由していても同じです：

| ティア | 1 日あたり | 同時実行 |
|---|---|---|
| 標準（全員） | 5 | 1 |
| スーパー VIP（サービスの管理者が指定） | 1,000 | 4 |

利用枠は **UTC 00:00**（シンガポール時間 08:00）にリセットされます。`GET /v1/limits` で自分のティアを確認できます。

これらはデフォルト値です。サービスの管理者は、ティアの 2 つの値を変更したり、ティアの値に代わる個別の値をアカウントに設定したりできます：各ティアに現在適用されている値は `GET /v1` で、自分の値は `GET /v1/limits` で確認できます（アカウントに個別の値があるときは `own` に示されます）。

- **計上されるもの：** 受け付けられてサービスに送られたリクエスト（回答が返った場合も、失敗した場合も、タイムアウトした場合も、終了前に離脱した場合も含みます）。また、実行された可能性のあるリクエスト（実行中に接続が切れた場合や、実行中にツールが失敗した場合）。
- **計上されないもの：** 実行前に拒否されたリクエスト（ボディ、スコープ、制限による拒否）、以前のレスポンスで応答された重複リクエスト（`Idempotency-Key`）、サービスが実行せずに拒否したと示したリクエスト（このときレスポンスには `nothing was counted` と記載されます）。

利用枠に計上されたリクエストへのレスポンスには、必ず残りの利用枠が含まれます：

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` は次の UTC 00:00 を表す Unix 秒です。利用枠を使い切ると `429 daily_quota_exceeded` が返り、`Retry-After` ヘッダーには UTC の午前 0 時までの秒数が入ります。

## 制限

| 制限 | 値 | 拒否時のコード |
|---|---|---|
| キーごとの呼び出し数 | 1 分あたり 60 回 | `429 rate` |
| キーごとの同時実行数 | 2 | `429 concurrency` |
| 組織ごとの同時実行数 | 4 | `429 concurrency` |
| 1 人あたりの同時実行数 | 1（スーパー VIP：4） | `429 user_concurrency` |
| 1 人 1 日あたりの呼び出し数 | 5（スーパー VIP：1,000） | `429 daily_quota_exceeded` |
| リクエストボディのサイズ | 64 KiB | `413 too_large` |

上の表のうち、1 人あたりの 2 つの値はデフォルト値です：自分の値は `GET /v1/limits` で確認できます。

すべての `429` には、秒単位の `Retry-After` が含まれます。

## リクエストを安全に再送する

POST リクエストには、1～255 文字の可視文字からなる `Idempotency-Key` ヘッダーを付けて送信できます。同じ冪等キーで同じリクエストを、1 日以内に同じプロジェクトと環境で送ると、最初のレスポンスが返され（`Idempotent-Replayed: true`）、計上も 1 回だけです。どのキーから送っても同じです。

| ケース | レスポンス |
|---|---|
| 同じ冪等キーで別のリクエストを送った | `422 idempotency_conflict` |
| 最初のリクエストがまだ実行中 | `409 request_in_progress`（`Retry-After: 1` 付き） |
| 最初のリクエストが結果不明のまま終了した | `409 request_outcome_unknown`：再実行はされません |
| 最初のリクエストがストリームだった | `409 stream_replay_unavailable`：ストリームは保存も再実行もされません |
| 最初のリクエストが実行前に拒否された | 再送したリクエストが実行されます |

新しいリクエストには毎回新しい冪等キーを使い、同じリクエストを再試行するときは同じ冪等キーを使ってください。

## エラー

エラーは、リクエスト ID と `error` オブジェクトを含む JSON で返されます：

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| ステータス | `type` | 主な `code` | 再試行 |
|---|---|---|---|
| 400 | `invalid_request` | `json`、`field`、`unsupported_field`、`unsupported_content`、`type`、`length`、`range`、`value`、`idempotency_key` | 不可：リクエストを修正してください |
| 401 | `authentication` | `missing_key`、`invalid_key`、`revoked_key`、`expired_key` | 不可：キーを修正してください |
| 402 | `insufficient_credits` | `credits`、`project_limit` | クレジットを追加した後に可 |
| 403 | `permission` | `scope`、`user_binding_required`、`member_suspended`、`user_suspended`、`model_access` | 不可 |
| 404 | `not_found` | `model_not_found`、`request`、`path` | 不可 |
| 409 | `conflict` | `request_in_progress`、`request_outcome_unknown`、`stream_replay_unavailable` | `request_in_progress` のみ、`Retry-After` の後に可 |
| 413 | `invalid_request` | `too_large` | 不可 |
| 422 | `invalid_request` | `tool_refused`、`idempotency_conflict` | 不可 |
| 429 | `rate_limit` | `daily_quota_exceeded`、`user_concurrency`、`rate`、`concurrency`、`address`、`model_busy` | 可：`Retry-After` の後 |
| 502、503、504 | `unavailable` | `model_error`、`model_unavailable`、`model_timeout`、`model_stalled`、`tool_failed`、`corpus`、`corpus_timeout` | 可：バックオフを入れて |

失敗が利用枠に計上されたかどうかは、メッセージ（`nothing was counted` または `counted`）と `X-Tao-Quota-Remaining` でわかります。すべてのレスポンスには `X-Request-Id` が含まれます：ログに記録し、お問い合わせの際にお知らせください。

## 使用量、制限、記録

- `GET /v1/limits`：キー、そのレート、実行中の呼び出し、課金方法、そして利用枠（`user_quota`：`tier`、`limit`、`concurrency`、`own`、`used`、`in_flight`、`remaining`、`reset_at`）。
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD`（スコープ `usage:read`）：キーが属するプロジェクトの呼び出し数、利用枠に計上された回数、失敗、拒否、トークンを、日付、プロダクト、環境ごとに集計したもの。日付はどちらも省略すると今日（UTC）になります。
- `GET /v1/requests/{id}`（スコープ `usage:read`）：1 件のリクエストの記録（プロダクト、モデル、結果（`succeeded`、`failed`、`cancelled`、`unknown`、`released`）、利用枠に計上されたかどうか、トークン）。7 日間保存され、そのリクエストの所有者が同じ組織で持つキーから参照できます。
- `GET /v1`（キー不要）：サービスの説明（プロダクト、モデル、利用枠のティア、このガイドのアドレス）。

## ベストプラクティス

- キーはサーバー上に保管します。サービスや環境ごとに別のキーを使えば、1 つを無効化してもほかは止まりません。
- POST を再試行するときは、同じ `Idempotency-Key` を送ります：こうすれば、再試行が 2 回実行されることも、2 回計上されることもありません。
- 再試行するのは、後で成功する可能性があるもの（`429` と `5xx`）だけにします。レスポンスが示す `Retry-After` の後に、またはジッターを加えた指数バックオフで再試行してください。`400`、`401`、`403`、`422` は再試行しないでください。
- `X-Tao-Quota-Remaining` に注意し、ツールのループは短く保ちます：1 往復が 1 リクエストです。
- 長い回答はストリーミングで受け取り、ユーザーが生成されたそばから読めるようにします。
- 結果が `unknown` のリクエストは、計上されたものとして扱います：実際に計上されています。
- 回答の根拠となる段落を引用します：`data.citations` と `passage_id` が、それぞれの出典を示します。

## データとプライバシー

- リクエストごとに 7 日間保存されるのは、プロダクト、モデル、結果、利用枠に計上されたかどうか、トークンです。プロンプトや回答は保存しません。ただし冪等なリクエストのレスポンスだけは、重複リクエストに応答するために 1 日間保存します。
- チャットのメッセージは、回答を得るために、プライベートゲートウェイを経由してモデルのプロバイダーに送られます。それ以外にあなたの情報が一緒に送られることはありません：キーも、Cookie も、ヘッダーも送られません。
- 回答は古典籍に関する研究資料であり、医療上の助言ではありません。

## ヘルプ

お問い合わせの際は、その呼び出しの `X-Request-Id` と、アカウント ID および組織 ID をお知らせください。どちらもコンソールに表示されています。コンソールでは、利用枠、最近のリクエスト、日ごとの使用量も確認できます。
