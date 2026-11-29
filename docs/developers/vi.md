# TaoChronos API · Hướng dẫn cho nhà phát triển

TaoChronos API tại `https://api.impf.ai` mang đến cho chương trình của bạn ba khả năng: **Tao-R1**, một mô hình suy luận
dành cho kinh điển Đông y, theo định dạng Chat Completions tương thích với OpenAI; **tìm kiếm bằng chứng** trên toàn bộ kho
ngữ liệu kinh điển; và **kiểm tra trích dẫn**, xác minh xem một trích dẫn có thật sự nằm ở nơi được cho là nó nằm hay không.
Mọi câu trả lời về bằng chứng đều kèm theo các đoạn mà nó dựa vào.

Hướng dẫn này trình bày cách lấy khóa, cách gọi API, hạn mức hằng ngày và các giới hạn, lỗi, và các thực hành tốt. Mọi
đường dẫn dưới đây đều nằm dưới URL gốc `https://api.impf.ai/v1`.

## Bắt đầu trong năm phút

1. Đăng ký tại [console.impf.ai](https://console.impf.ai) bằng địa chỉ email của bạn: một mã sẽ được gửi đến địa chỉ đó. Sau đó, bạn có thể thêm khóa truy cập hoặc mật khẩu.
2. Mở **Khóa API** và tạo một khóa: đặt tên cho khóa, chọn **Thử nghiệm** hoặc **Chính thức**, và giữ lại các phạm vi quyền bạn cần. Tạo khóa chính thức cần xác nhận bằng khóa truy cập. Khóa chỉ hiển thị **một lần**: hãy sao chép ngay lúc đó.
3. Lưu khóa trên máy chủ của bạn, chẳng hạn trong một biến môi trường.
4. Thực hiện lệnh gọi đầu tiên.
5. Xem hạn mức hôm nay của bạn còn lại bao nhiêu.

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

> API không gửi header CORS, nên trang web không thể gọi nó. Hãy gọi API từ máy chủ của bạn, và không bao giờ đặt khóa vào trang web, gói ứng dụng hay kho mã nguồn.

## Khóa và xác thực

Mỗi lệnh gọi mang theo một khóa trong header `Authorization`: `Authorization: Bearer tao_live_…`.

- Khóa có dạng `tao_live_…` hoặc `tao_test_…`. Cả hai đều tiêu hạn mức hằng ngày của bạn; môi trường chỉ là nhãn để bạn tự phân biệt, và chỉ khóa chính thức mới tiêu tín dụng ở những nơi lệnh gọi được trả bằng tín dụng.
- Khóa thuộc về một dự án trong tổ chức của bạn và thuộc về bạn, **chủ sở hữu** của khóa: các lệnh gọi bằng khóa được tính vào hạn mức của bạn. Tạo thêm khóa không làm tăng hạn mức.
- Bảy ký tự cuối của khóa là mã kiểm tra (checksum): khóa gõ sai hoặc bị cắt cụt sẽ bị từ chối ngay (`401 invalid_key`).
- Thu hồi khóa trong bảng điều khiển (khóa chính thức cần xác nhận bằng khóa truy cập). Khóa đã thu hồi bị từ chối ngay (`401 revoked_key`).

Phạm vi quyền của khóa được chọn khi tạo khóa:

| Phạm vi quyền | Cho phép |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage` và `GET /v1/requests/{id}` |

Lệnh gọi nằm ngoài phạm vi quyền của khóa sẽ bị từ chối (`403 scope`).

## Bắt đầu nhanh

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python, với OpenAI SDK

Mọi client Chat Completions đều có thể dùng API này làm URL gốc.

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

### JavaScript hoặc TypeScript (Node 18+, Deno, Workers)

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

### Python, chỉ với thư viện chuẩn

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

## Chat Completions

`POST /v1/chat/completions` (phạm vi quyền `chat:completions`): trò chuyện với mô hình, theo định dạng Chat Completions. API
nhận một tập con có tài liệu mô tả của định dạng này và đọc nó một cách nghiêm ngặt: trường nào API không nhận sẽ bị từ chối
(`400 unsupported_field`), không bao giờ bị lặng lẽ bỏ qua.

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

| Trường | Giá trị | Ghi chú |
|---|---|---|
| `model` | `Tao-R1` | `GET /v1/models` liệt kê các mô hình mà khóa của bạn được phép gọi |
| `messages` | 1 đến 64 | vai trò `system`, `user`, `assistant`, `tool`; văn bản, hoặc các phần văn bản (`{"type": "text", "text": …}`); không hỗ trợ hình ảnh |
| `max_tokens` hoặc `max_completion_tokens` | 1 đến 8.192 | 4.096 nếu không có trường nào; phần suy luận của Tao-R1 cũng được tính vào đây |
| `temperature` | 0 đến 1 | 0 là ít ngẫu nhiên nhất |
| `top_p` | lớn hơn 0, tối đa 1 | |
| `stop` | 1 đến 4 chuỗi văn bản | |
| `stream`, `stream_options.include_usage` | | server-sent events; khi được yêu cầu, mức sử dụng nằm trong sự kiện cuối cùng |
| `tools` (1 đến 32 hàm), `tool_choice` | | chương trình của bạn chạy công cụ và gửi lại kết quả |
| `n` | 1 | mỗi yêu cầu một câu trả lời |

Câu trả lời là một đối tượng `chat.completion` (hoặc, khi streaming, các sự kiện `chat.completion.chunk`) với
`"model": "Tao-R1"` và `"id"` là mã yêu cầu của bạn, giống với header `X-Request-Id`. Câu trả lời chỉ chứa các trường của
giao thức (vai trò, nội dung, lệnh gọi công cụ, suy luận, lý do kết thúc và mức sử dụng), nên thông điệp của nó có thể được
gửi lại đúng như khi nhận.

**Suy luận.** Tao-R1 suy luận trước khi trả lời. Phần suy luận nằm trong `reasoning_details` của thông điệp trợ lý (các định
dạng có tên `Tao-…`). Trong vòng lặp công cụ, hãy gửi lại thông điệp của trợ lý cùng với `reasoning_details` của nó ở lượt
tiếp theo.

**Stream.** Một stream là chuỗi các sự kiện `data:` kết thúc bằng `data: [DONE]`. Stream nào thất bại sau khi đã bắt đầu sẽ
kết thúc bằng một sự kiện `{"error": {…}}`.

### Lệnh gọi công cụ

Mô hình có thể yêu cầu chương trình của bạn chạy một công cụ; chương trình chạy công cụ đó và gửi lại kết quả. Mỗi vòng là
một yêu cầu, và mỗi vòng được tính một lần: một câu hỏi, một lần tìm kiếm và câu trả lời cuối cùng là ba yêu cầu.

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

## Mô hình

`GET /v1/models` (phạm vi quyền `models:read`) liệt kê các mô hình mà khóa của bạn được phép gọi. Lệnh gọi này không tính
vào hạn mức.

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

## Tìm kiếm bằng chứng

`POST /v1/evidence/search` (phạm vi quyền `evidence:search`) tìm kiếm trong toàn bộ kho ngữ liệu kinh điển và trả về các
đoạn tìm thấy.

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| Trường | Giá trị | Ghi chú |
|---|---|---|
| `query` | văn bản, 1 đến 500 ký tự | một câu hỏi, các thuật ngữ hoặc một cụm từ |
| `k` | 1 đến 50, mặc định 10 | số đoạn trả về |
| `after`, `before` | năm, −5000 đến 5000 | chỉ các đoạn có niên đại trong khoảng này |
| `books` | 1 đến 20 tên sách | chỉ trong các tác phẩm này |

## Kiểm tra trích dẫn

`POST /v1/citations/verify` (phạm vi quyền `citations:verify`) tìm một trích dẫn theo đúng từng chữ, rồi tìm lại sau khi
quy đổi chữ dị thể, và cho biết trích dẫn nằm ở đâu.

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

`quote` dài 1 đến 2.000 ký tự; `passage_id` là tùy chọn và chỉ ra nơi trích dẫn được cho là nằm ở đó.

Tìm kiếm và kiểm tra trả lời theo cùng một dạng:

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

`data.result` là kết quả riêng của công cụ kho ngữ liệu, và cấu trúc của nó tùy theo công cụ. `data.text` là chính kết quả
đó được rút gọn cho mô hình ngôn ngữ, phòng khi bạn muốn đưa nó cho một mô hình.

## Hạn mức hằng ngày

Mỗi người đã đăng ký có một hạn mức hằng ngày, dùng chung cho trò chuyện, tìm kiếm bằng chứng và kiểm tra trích dẫn, bất kể
lệnh gọi đi qua khóa, dự án, tổ chức hay mô hình nào của họ:

| Hạng | Mỗi ngày | Đồng thời |
|---|---|---|
| Tiêu chuẩn (mọi người) | 5 | 1 |
| Siêu VIP (do quản trị viên của dịch vụ chỉ định) | 1.000 | 4 |

Hạn mức được đặt lại lúc **00:00 UTC** (08:00 giờ Singapore). `GET /v1/limits` cho biết hạng của bạn.

Đây là các giá trị mặc định. Quản trị viên của dịch vụ có thể thay đổi hai giá trị của một hạng, hoặc đặt cho một tài khoản các giá trị riêng thay cho giá trị của hạng: `GET /v1` cho biết giá trị đang áp dụng của từng hạng, còn `GET /v1/limits` cho biết giá trị của bạn (`own`, khi tài khoản của bạn có giá trị riêng).

- **Được tính:** yêu cầu đã được chấp nhận và gửi đến dịch vụ, dù nó trả lời, thất bại, hết thời gian, hay bạn rời đi trước khi nó kết thúc; và mọi yêu cầu có thể đã chạy (kết nối bị lỗi khi yêu cầu đang chạy, công cụ thất bại trong lúc chạy).
- **Không được tính:** yêu cầu bị từ chối trước khi chạy (do phần thân, phạm vi quyền hay một giới hạn); yêu cầu lặp lại được trả lời bằng câu trả lời trước đó (`Idempotency-Key`); yêu cầu mà dịch vụ cho biết đã từ chối mà không chạy — khi đó câu trả lời ghi `nothing was counted`.

Mọi câu trả lời cho một yêu cầu được tính đều kèm theo phần hạn mức còn lại:

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` là thời điểm 00:00 UTC tiếp theo, tính bằng giây Unix. Khi hết hạn mức, API trả về
`429 daily_quota_exceeded`, kèm header `Retry-After` kéo dài đến nửa đêm UTC.

## Giới hạn

| Giới hạn | Giá trị | Mã từ chối |
|---|---|---|
| lượt gọi mỗi khóa | 60 lượt mỗi phút | `429 rate` |
| đang chạy đồng thời mỗi khóa | 2 | `429 concurrency` |
| đang chạy đồng thời mỗi tổ chức | 4 | `429 concurrency` |
| đang chạy đồng thời mỗi người | 1 (Siêu VIP: 4) | `429 user_concurrency` |
| lượt gọi mỗi người mỗi ngày | 5 (Siêu VIP: 1.000) | `429 daily_quota_exceeded` |
| phần thân của một yêu cầu | 64 KiB | `413 too_large` |

Hai giá trị cho mỗi người trong bảng trên là giá trị mặc định: `GET /v1/limits` cho biết giá trị của bạn.

Mọi `429` đều kèm `Retry-After`, tính bằng giây.

## Lặp lại yêu cầu một cách an toàn

Gửi header `Idempotency-Key`, gồm 1 đến 255 ký tự hiển thị được, cùng với yêu cầu POST. Cùng một khóa idempotency với cùng
một yêu cầu, trong vòng một ngày, trong cùng dự án và môi trường, sẽ được trả lời bằng câu trả lời đầu tiên
(`Idempotent-Replayed: true`) và chỉ được tính một lần, bất kể khóa API nào của bạn gửi nó.

| Trường hợp | Câu trả lời |
|---|---|
| một yêu cầu khác dùng cùng khóa | `422 idempotency_conflict` |
| yêu cầu đầu tiên vẫn đang chạy | `409 request_in_progress`, kèm `Retry-After: 1` |
| yêu cầu đầu tiên kết thúc mà không rõ kết quả | `409 request_outcome_unknown`: không chạy lại |
| yêu cầu đầu tiên là một stream | `409 stream_replay_unavailable`: stream không được lưu, cũng không được chạy lại |
| yêu cầu đầu tiên bị từ chối trước khi chạy | yêu cầu lặp lại sẽ được chạy |

Dùng một khóa mới cho mỗi yêu cầu mới, và dùng lại cùng khóa khi bạn thử lại cùng một yêu cầu.

## Lỗi

Lỗi là JSON gồm mã yêu cầu và một đối tượng `error`:

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| Trạng thái | `type` | Một số `code` | Thử lại? |
|---|---|---|---|
| 400 | `invalid_request` | `json`, `field`, `unsupported_field`, `unsupported_content`, `type`, `length`, `range`, `value`, `idempotency_key` | không: hãy sửa yêu cầu |
| 401 | `authentication` | `missing_key`, `invalid_key`, `revoked_key`, `expired_key` | không: hãy sửa khóa |
| 402 | `insufficient_credits` | `credits`, `project_limit` | sau khi nạp thêm tín dụng |
| 403 | `permission` | `scope`, `user_binding_required`, `member_suspended`, `user_suspended`, `model_access` | không |
| 404 | `not_found` | `model_not_found`, `request`, `path` | không |
| 409 | `conflict` | `request_in_progress`, `request_outcome_unknown`, `stream_replay_unavailable` | chỉ `request_in_progress`, sau `Retry-After` |
| 413 | `invalid_request` | `too_large` | không |
| 422 | `invalid_request` | `tool_refused`, `idempotency_conflict` | không |
| 429 | `rate_limit` | `daily_quota_exceeded`, `user_concurrency`, `rate`, `concurrency`, `address`, `model_busy` | có, sau `Retry-After` |
| 502, 503, 504 | `unavailable` | `model_error`, `model_unavailable`, `model_timeout`, `model_stalled`, `tool_failed`, `corpus`, `corpus_timeout` | có, với thời gian chờ tăng dần (backoff) |

Lỗi có được tính hay không được ghi trong thông điệp lỗi (`nothing was counted` hoặc `counted`) và trong
`X-Tao-Quota-Remaining`. Mọi câu trả lời đều kèm `X-Request-Id`: hãy ghi log giá trị này, và cung cấp nó khi bạn liên hệ
với chúng tôi.

## Mức sử dụng, giới hạn và bản ghi

- `GET /v1/limits`: khóa của bạn, tốc độ gọi của khóa, các lệnh gọi đang chạy, cách trả phí cho lệnh gọi, và hạn mức của bạn (`user_quota`: `tier`, `limit`, `concurrency`, `own`, `used`, `in_flight`, `remaining`, `reset_at`).
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD` (phạm vi quyền `usage:read`): số lượt gọi, lượt gọi được tính, lỗi, lượt bị từ chối và token của dự án chứa khóa, theo ngày, sản phẩm và môi trường. Cả hai ngày đều mặc định là hôm nay, theo UTC.
- `GET /v1/requests/{id}` (phạm vi quyền `usage:read`): bản ghi của một yêu cầu, gồm sản phẩm, mô hình, kết quả (`succeeded`, `failed`, `cancelled`, `unknown`, `released`), có được tính hay không và số token; được lưu trong bảy ngày, dành cho các khóa của chủ sở hữu yêu cầu trong tổ chức đó.
- `GET /v1`, không cần khóa: mô tả dịch vụ, gồm các sản phẩm, mô hình, các hạng hạn mức và địa chỉ của hướng dẫn này.

## Thực hành tốt

- Giữ khóa trên máy chủ. Dùng một khóa cho mỗi dịch vụ hoặc môi trường, để bạn có thể thu hồi một khóa mà không làm dừng các khóa khác.
- Khi thử lại một yêu cầu POST, hãy gửi cùng một `Idempotency-Key`: khi đó lần thử lại không bao giờ chạy hai lần hay bị tính hai lần.
- Chỉ thử lại những gì có thể thành công về sau (`429` và `5xx`), sau khoảng `Retry-After` mà câu trả lời đưa ra, hoặc với exponential backoff kèm một chút jitter. Không thử lại `400`, `401`, `403` hay `422`.
- Theo dõi `X-Tao-Quota-Remaining`, và giữ vòng lặp công cụ thật ngắn: mỗi vòng là một yêu cầu.
- Dùng streaming cho các câu trả lời dài, để người dùng của bạn thấy nội dung ngay khi nó được tạo ra.
- Hãy coi một kết quả `unknown` là đã được tính: nó đã được tính thật.
- Trích dẫn các đoạn mà câu trả lời dựa vào: `data.citations` và `passage_id` cho biết mỗi đoạn nằm ở đâu.

## Dữ liệu và quyền riêng tư

- Được lưu cho mỗi yêu cầu, trong bảy ngày: sản phẩm, mô hình, kết quả, có được tính hay không, và số token. Không lưu prompt hay câu trả lời nào, ngoại trừ câu trả lời của một yêu cầu idempotent, trong một ngày, để trả lời lần lặp lại của nó.
- Tin nhắn trò chuyện được gửi qua một cổng riêng đến nhà cung cấp mô hình để được trả lời. Không có gì khác của bạn đi kèm: không khóa, không cookie, không header.
- Câu trả lời là tài liệu nghiên cứu về kinh điển, không phải lời khuyên y khoa.

## Trợ giúp

Khi liên hệ với chúng tôi, hãy cung cấp `X-Request-Id` của lệnh gọi, cùng mã tài khoản và mã tổ chức của bạn: cả hai đều
hiển thị trong bảng điều khiển. Bảng điều khiển cũng hiển thị hạn mức, các yêu cầu gần đây và mức sử dụng theo ngày của bạn.
