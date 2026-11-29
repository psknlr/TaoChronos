# TaoChronos API · 개발자 가이드

`https://api.impf.ai`의 TaoChronos API는 프로그램에 세 가지를 제공합니다. OpenAI 호환 Chat Completions 형식으로 쓰는
중의학 고전 추론 모델 **Tao-R1**, 고전 전체 말뭉치를 대상으로 하는 **근거 검색**, 그리고 인용문이 출처로 제시된 곳에
실제로 있는지 확인하는 **인용문 검증**입니다. 모든 근거 응답에는 그 응답이 근거로 삼은 단락이 함께 제공됩니다.

이 가이드에서는 키 발급, 호출 방법, 일일 할당량과 한도, 오류, 권장 사항을 다룹니다. 아래의 모든 경로는 기본 URL
`https://api.impf.ai/v1` 아래에 있습니다.

## 5분 만에 시작하기

1. [console.impf.ai](https://console.impf.ai)에서 이메일 주소로 회원가입하십시오. 해당 주소로 인증 코드가 전송됩니다. 패스키나 비밀번호는 나중에 추가할 수 있습니다.
2. **API 키**를 열고 키를 만드십시오. 이름을 정하고 **테스트** 또는 **라이브**를 선택한 다음 필요한 권한 범위만 남기십시오. 라이브 키를 만들려면 패스키로 확인해야 합니다. 키는 **한 번만** 표시되므로 그때 복사해 두십시오.
3. 키는 서버에 보관하십시오(예: 환경 변수).
4. 첫 번째 호출을 보내십시오.
5. 오늘 할당량이 얼마나 남았는지 확인하십시오.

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

> API는 CORS 헤더를 보내지 않으므로 웹 페이지에서는 호출할 수 없습니다. 서버에서 호출하고, 키를 웹 페이지, 앱 번들, 코드 저장소에 절대 넣지 마십시오.

## 키와 인증

모든 호출은 `Authorization` 헤더에 키를 담아 보냅니다: `Authorization: Bearer tao_live_…`.

- 키는 `tao_live_…` 또는 `tao_test_…` 형태입니다. 두 키 모두 일일 할당량에서 차감됩니다. 환경은 직접 구분하기 위한 표시일 뿐이며, 호출 비용을 크레딧으로 지불하는 곳에서는 라이브 키만 크레딧을 소모합니다.
- 키는 조직의 한 프로젝트에 속하며, 그 키의 **소유자**인 본인에게도 속합니다. 키로 하는 호출은 본인의 할당량에서 차감되며, 키를 하나 더 만들어도 할당량은 늘어나지 않습니다.
- 키의 마지막 일곱 글자는 체크섬입니다. 잘못 입력했거나 잘린 키는 즉시 거부됩니다(`401 invalid_key`).
- 키는 콘솔에서 폐기합니다(라이브 키는 패스키로 확인해야 합니다). 폐기된 키는 즉시 거부됩니다(`401 revoked_key`).

키의 권한 범위는 키를 만들 때 정합니다.

| 권한 범위 | 허용되는 호출 |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage` 및 `GET /v1/requests/{id}` |

키의 권한 범위를 벗어난 호출은 거부됩니다(`403 scope`).

## 빠른 시작

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python, OpenAI SDK 사용

Chat Completions 클라이언트라면 어떤 것이든 이 API를 기본 URL로 지정해 사용할 수 있습니다.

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

### Python, 스트리밍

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

### JavaScript 또는 TypeScript (Node 18+, Deno, Workers)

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

### Python, 표준 라이브러리만 사용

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

## 채팅 완성

`POST /v1/chat/completions`(권한 범위 `chat:completions`): Chat Completions 형식으로 모델과 채팅합니다. API는 이 형식
가운데 문서화된 일부만 받으며 엄격하게 해석합니다. 지원하지 않는 필드는 조용히 무시되지 않고
거부됩니다(`400 unsupported_field`).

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

| 필드 | 값 | 참고 |
|---|---|---|
| `model` | `Tao-R1` | 키로 호출할 수 있는 모델은 `GET /v1/models`에서 확인할 수 있습니다 |
| `messages` | 1~64개 | 역할 `system`, `user`, `assistant`, `tool`; 텍스트 또는 텍스트 파트(`{"type": "text", "text": …}`); 이미지는 지원하지 않습니다 |
| `max_tokens` 또는 `max_completion_tokens` | 1~8,192 | 둘 다 지정하지 않으면 4,096; Tao-R1의 추론도 여기에 포함됩니다 |
| `temperature` | 0~1 | 0일 때 무작위성이 가장 낮습니다 |
| `top_p` | 0 초과 1 이하 | |
| `stop` | 텍스트 1~4개 | |
| `stream`, `stream_options.include_usage` | | 서버 전송 이벤트(SSE); 요청하면 마지막 이벤트에 사용량이 포함됩니다 |
| `tools`(함수 1~32개), `tool_choice` | | 도구는 프로그램에서 실행하고 그 결과를 다시 보냅니다 |
| `n` | 1 | 요청당 답변 하나 |

응답은 `chat.completion` 객체(스트리밍할 때는 `chat.completion.chunk` 이벤트)이며, `"model": "Tao-R1"`이 들어 있고
`"id"` 필드는 요청 ID로서 `X-Request-Id` 헤더와 같습니다. 응답에는 프로토콜의 필드(역할, 내용, 도구 호출, 추론, 종료
이유, 사용량)만 담기므로, 받은 메시지를 그대로 다시 보낼 수 있습니다.

**추론.** Tao-R1은 답하기 전에 추론합니다. 추론 내용은 어시스턴트 메시지의 `reasoning_details`에 담깁니다(형식 이름은
`Tao-…`). 도구 호출 루프에서는 다음 턴에 어시스턴트 메시지를 `reasoning_details`와 함께 다시 보내십시오.

**스트림.** 스트림은 일련의 `data:` 이벤트로 이루어지며 `data: [DONE]`으로 끝납니다. 시작된 뒤에 실패한 스트림은
`{"error": {…}}` 이벤트로 끝납니다.

### 도구 호출

모델은 프로그램에 도구 실행을 요청할 수 있습니다. 프로그램이 도구를 실행하고 결과를 다시 보냅니다. 각 라운드는 하나의
요청이며 각각 한 번씩 차감됩니다. 질문, 검색, 최종 답변이면 요청 세 번입니다.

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

## 모델

`GET /v1/models`(권한 범위 `models:read`)는 키로 호출할 수 있는 모델을 나열합니다. 할당량에서는 차감되지 않습니다.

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

## 근거 검색

`POST /v1/evidence/search`(권한 범위 `evidence:search`)는 고전 전체 말뭉치를 검색하고 찾은 단락으로 응답합니다.

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| 필드 | 값 | 참고 |
|---|---|---|
| `query` | 텍스트, 1~500자 | 질문, 용어 또는 구절 |
| `k` | 1~50, 기본값 10 | 반환할 단락 수 |
| `after`, `before` | 연도, −5000~5000 | 연대가 이 범위에 드는 단락만 |
| `books` | 서명 1~20개 | 이 문헌에서만 |

## 인용문 검증

`POST /v1/citations/verify`(권한 범위 `citations:verify`)는 인용문을 먼저 글자 그대로 찾고, 이어서 이체자를 정규화한
뒤 다시 찾아 그 위치를 알려 줍니다.

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

`quote` 필드는 1~2,000자이며, `passage_id` 필드는 선택 사항으로 인용문이 있다고 하는 위치를 지정합니다.

검색과 검증의 응답 형식은 같습니다.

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

`data.result` 필드는 말뭉치 도구 자체의 결과이며, 구조는 도구에 따라 다릅니다. `data.text` 필드는 같은 결과를 언어
모델용으로 압축한 것으로, 모델에 넘길 때 사용할 수 있습니다.

## 일일 할당량

가입한 사람마다 일일 할당량이 하나씩 있으며, 채팅, 근거 검색, 인용문 검증이 이를 함께 사용합니다. 어느 키, 프로젝트,
조직, 모델을 통해 호출하든 마찬가지입니다.

| 등급 | 하루 | 동시 |
|---|---|---|
| 표준(모든 사용자) | 5 | 1 |
| 슈퍼 VIP(서비스 관리자가 지정) | 1,000 | 4 |

할당량은 **UTC 00:00**(싱가포르 시간 08:00)에 초기화됩니다. 자신의 등급은 `GET /v1/limits`에서 확인할 수 있습니다.

이 값들은 기본값입니다. 서비스 관리자는 등급의 두 값을 변경하거나, 계정에 등급의 값을 대신할 개별 값을 지정할 수 있습니다. 각 등급에 현재 적용되는 값은 `GET /v1`에서, 자신의 값은 `GET /v1/limits`에서 확인할 수 있습니다(계정에 개별 값이 있으면 `own`에 나타납니다).

- **차감됨:** 승인되어 서비스로 전송된 요청은 응답했든, 실패했든, 시간이 초과되었든, 끝나기 전에 연결을 끊었든 차감됩니다. 실행되었을 수 있는 요청(실행 중 연결이 끊긴 경우, 실행 중에 도구가 실패한 경우)도 차감됩니다.
- **차감되지 않음:** 실행 전에 거부된 요청(본문, 권한 범위, 한도 때문에), 이전 응답으로 답한 반복 요청(`Idempotency-Key`), 서비스가 실행하지 않고 거부했다고 밝힌 요청. 이 경우 응답에 `nothing was counted`라고 표시됩니다.

차감된 요청의 응답에는 모두 남은 할당량이 담깁니다.

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` 헤더는 다음 UTC 00:00을 Unix 초로 나타냅니다. 할당량을 다 쓰면 `429 daily_quota_exceeded`가
반환되며, 함께 오는 `Retry-After` 헤더는 UTC 자정까지의 시간을 나타냅니다.

## 한도

| 한도 | 값 | 거부 시 |
|---|---|---|
| 키당 호출 | 분당 60회 | `429 rate` |
| 키당 동시 진행 | 2 | `429 concurrency` |
| 조직당 동시 진행 | 4 | `429 concurrency` |
| 사람당 동시 진행 | 1(슈퍼 VIP: 4) | `429 user_concurrency` |
| 사람당 하루 호출 | 5(슈퍼 VIP: 1,000) | `429 daily_quota_exceeded` |
| 요청 본문 크기 | 64 KiB | `413 too_large` |

위 표에서 사람당 두 값은 기본값입니다. 자신의 값은 `GET /v1/limits`에서 확인할 수 있습니다.

모든 `429` 응답에는 초 단위의 `Retry-After`가 담깁니다.

## 요청을 안전하게 반복하기

POST 요청에 1~255자의 표시 가능한 문자로 된 `Idempotency-Key` 헤더를 함께 보내십시오. 같은 멱등 키로 같은 요청을 하루
안에, 같은 프로젝트와 환경에서 보내면 첫 번째 응답으로 답하며(`Idempotent-Replayed: true`) 한 번만 차감됩니다. 어느 API
키로 보내든 마찬가지입니다.

| 경우 | 응답 |
|---|---|
| 같은 키로 보낸 다른 요청 | `422 idempotency_conflict` |
| 첫 요청이 아직 실행 중 | `409 request_in_progress`, `Retry-After: 1` 포함 |
| 첫 요청이 결과를 알 수 없이 끝남 | `409 request_outcome_unknown`: 다시 실행하지 않습니다 |
| 첫 요청이 스트림이었음 | `409 stream_replay_unavailable`: 스트림은 보관하지도 다시 실행하지도 않습니다 |
| 첫 요청이 실행 전에 거부됨 | 반복한 요청이 실행됩니다 |

새 요청마다 새 키를 쓰고, 같은 요청을 재시도할 때는 같은 키를 쓰십시오.

## 오류

오류는 요청 ID와 `error` 객체를 담은 JSON입니다.

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| 상태 | `type` | 일부 `code` | 재시도 |
|---|---|---|---|
| 400 | `invalid_request` | `json`, `field`, `unsupported_field`, `unsupported_content`, `type`, `length`, `range`, `value`, `idempotency_key` | 아니요: 요청을 고치십시오 |
| 401 | `authentication` | `missing_key`, `invalid_key`, `revoked_key`, `expired_key` | 아니요: 키를 고치십시오 |
| 402 | `insufficient_credits` | `credits`, `project_limit` | 크레딧을 추가한 뒤 |
| 403 | `permission` | `scope`, `user_binding_required`, `member_suspended`, `user_suspended`, `model_access` | 아니요 |
| 404 | `not_found` | `model_not_found`, `request`, `path` | 아니요 |
| 409 | `conflict` | `request_in_progress`, `request_outcome_unknown`, `stream_replay_unavailable` | `request_in_progress`만, `Retry-After` 이후 |
| 413 | `invalid_request` | `too_large` | 아니요 |
| 422 | `invalid_request` | `tool_refused`, `idempotency_conflict` | 아니요 |
| 429 | `rate_limit` | `daily_quota_exceeded`, `user_concurrency`, `rate`, `concurrency`, `address`, `model_busy` | 예, `Retry-After` 이후 |
| 502, 503, 504 | `unavailable` | `model_error`, `model_unavailable`, `model_timeout`, `model_stalled`, `tool_failed`, `corpus`, `corpus_timeout` | 예, 백오프를 두고 |

실패한 요청이 차감되었는지는 메시지(`nothing was counted` 또는 `counted`)와 `X-Tao-Quota-Remaining` 헤더에 나타납니다.
모든 응답에는 `X-Request-Id`가 담깁니다. 이 값을 로그에 남기고, 문의할 때 알려 주십시오.

## 사용량, 한도, 기록

- `GET /v1/limits`: 키, 키의 호출 속도 한도, 진행 중인 호출, 호출 비용 지불 방식, 그리고 할당량(`user_quota`: `tier`, `limit`, `concurrency`, `own`, `used`, `in_flight`, `remaining`, `reset_at`).
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD`(권한 범위 `usage:read`): 키가 속한 프로젝트의 호출, 차감된 호출, 실패, 거부, 토큰을 날짜, 제품, 환경별로 보여 줍니다. 두 날짜 모두 기본값은 오늘(UTC)입니다.
- `GET /v1/requests/{id}`(권한 범위 `usage:read`): 요청 하나의 기록(제품, 모델, 결과(`succeeded`, `failed`, `cancelled`, `unknown`, `released`), 차감 여부, 토큰)입니다. 7일 동안 보관되며, 해당 조직에서 요청 소유자의 키로만 조회할 수 있습니다.
- `GET /v1`(키 불필요): 서비스 설명(제품, 모델, 할당량 등급, 이 가이드의 주소).

## 권장 사항

- 키는 서버에 보관하십시오. 서비스나 환경마다 키를 따로 쓰면 다른 키를 멈추지 않고 하나만 폐기할 수 있습니다.
- POST를 재시도할 때는 같은 `Idempotency-Key`를 보내십시오. 그러면 재시도가 두 번 실행되거나 두 번 차감되지 않습니다.
- 나중에 성공할 수 있는 오류, 즉 `429`와 `5xx`만 재시도하십시오. 응답이 알려 주는 `Retry-After`만큼 기다리거나, 약간의 지터를 더한 지수 백오프를 사용하십시오. `400`, `401`, `403`, `422`는 재시도하지 마십시오.
- `X-Tao-Quota-Remaining`을 지켜보고 도구 루프는 짧게 유지하십시오. 라운드마다 요청 하나입니다.
- 긴 답변은 스트리밍하여 사용자가 생성되는 대로 볼 수 있게 하십시오.
- 결과가 `unknown`인 요청은 차감된 것으로 간주하십시오. 실제로 차감되었습니다.
- 답변이 근거로 삼은 단락을 인용하십시오. `data.citations`와 `passage_id`가 각 단락의 위치를 알려 줍니다.

## 데이터와 개인정보

- 요청마다 7일 동안 보관하는 정보: 제품, 모델, 결과, 차감 여부, 토큰. 프롬프트와 답변은 보관하지 않습니다. 단, 멱등 요청의 답변은 반복 요청에 답하기 위해 하루 동안 보관합니다.
- 채팅 메시지는 답변을 받기 위해 비공개 게이트웨이를 거쳐 모델 제공업체로 전송됩니다. 그 밖의 정보는 함께 전송되지 않습니다. 키도, 쿠키도, 헤더도 보내지 않습니다.
- 답변은 고전에 관한 연구 자료이며 의료 조언이 아닙니다.

## 도움말

문의할 때는 해당 호출의 `X-Request-Id`와 계정 ID, 조직 ID를 알려 주십시오. 둘 다 콘솔에 표시됩니다. 콘솔에서는 할당량,
최근 요청, 날짜별 사용량도 확인할 수 있습니다.
