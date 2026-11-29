# TaoChronos API · คู่มือนักพัฒนา

TaoChronos API ที่ `https://api.impf.ai` มอบความสามารถสามอย่างให้โปรแกรมของคุณ ได้แก่ **Tao-R1** โมเดลให้เหตุผลสำหรับคัมภีร์การแพทย์แผนจีนในรูปแบบ Chat Completions ที่เข้ากันได้กับ OpenAI **การค้นหาหลักฐาน** ในคลังข้อความคัมภีร์ฉบับเต็ม และ **การตรวจสอบข้อความอ้างอิง** ซึ่งตรวจว่าข้อความที่ยกมาอยู่ในตำแหน่งที่อ้างไว้จริงหรือไม่ คำตอบเชิงหลักฐานทุกคำตอบมาพร้อมย่อหน้าที่ใช้เป็นหลักอ้างอิง

คู่มือนี้อธิบายการขอคีย์ การเรียกใช้ โควตารายวันและขีดจำกัด ข้อผิดพลาด และแนวปฏิบัติที่ดี ทุกพาธด้านล่างอยู่ภายใต้ base URL `https://api.impf.ai/v1`

## เริ่มต้นใช้งานใน 5 นาที

1. ลงทะเบียนที่ [console.impf.ai](https://console.impf.ai) ด้วยอีเมลของคุณ: ระบบจะส่งรหัสยืนยันไปยังอีเมลนั้น คุณเพิ่มพาสคีย์หรือตั้งรหัสผ่านได้ภายหลัง
2. เปิด **คีย์ API** แล้วสร้างคีย์: ตั้งชื่อ เลือก **ทดสอบ** หรือ **ใช้งานจริง** และคงขอบเขตสิทธิ์ที่คุณต้องใช้ไว้ คีย์ใช้งานจริงต้องยืนยันด้วยการแตะพาสคีย์ คีย์จะแสดง **เพียงครั้งเดียว**: โปรดคัดลอกทันที
3. เก็บคีย์ไว้บนเซิร์ฟเวอร์ของคุณ เช่น ในตัวแปรสภาพแวดล้อม
4. เรียกใช้ API ครั้งแรก
5. ดูว่าโควตาของวันนี้เหลือเท่าใด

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

> API นี้ไม่ส่ง header CORS หน้าเว็บจึงเรียกใช้โดยตรงไม่ได้ โปรดเรียกจากเซิร์ฟเวอร์ของคุณ และอย่าใส่คีย์ไว้ในหน้าเว็บ ในแพ็กเกจของแอป หรือในที่เก็บโค้ดเด็ดขาด

## คีย์และการยืนยันตัวตน

การเรียกใช้ทุกครั้งต้องแนบคีย์ใน header `Authorization`: `Authorization: Bearer tao_live_…`

- คีย์มีรูปแบบ `tao_live_…` หรือ `tao_test_…` ทั้งสองแบบใช้โควตารายวันของคุณ สภาพแวดล้อมเป็นเพียงป้ายกำกับสำหรับการใช้งานของคุณเอง และเฉพาะคีย์ใช้งานจริงเท่านั้นที่หักเครดิตในกรณีที่การเรียกใช้คิดค่าใช้จ่ายเป็นเครดิต
- คีย์เป็นของโครงการหนึ่งในองค์กรของคุณ และเป็นของคุณในฐานะ **เจ้าของ** การเรียกใช้ด้วยคีย์นั้นจึงหักจากโควตาของคุณ การมีคีย์อื่นเพิ่มไม่ได้ทำให้โควตาเพิ่มขึ้น
- อักขระเจ็ดตัวสุดท้ายของคีย์คือ checksum: คีย์ที่พิมพ์ผิดหรือถูกตัดจะถูกปฏิเสธทันที (`401 invalid_key`)
- เพิกถอนคีย์ได้ในคอนโซล (คีย์ใช้งานจริงต้องยืนยันด้วยการแตะพาสคีย์) คีย์ที่เพิกถอนแล้วจะถูกปฏิเสธทันที (`401 revoked_key`)

ขอบเขตสิทธิ์ของคีย์กำหนดตอนสร้างคีย์:

| ขอบเขตสิทธิ์ | อนุญาต |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage` และ `GET /v1/requests/{id}` |

การเรียกใช้นอกขอบเขตสิทธิ์ของคีย์จะถูกปฏิเสธ (`403 scope`)

## เริ่มต้นอย่างรวดเร็ว

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python ด้วย OpenAI SDK

ไคลเอนต์ Chat Completions ใดก็ได้ใช้ API นี้เป็น base URL ได้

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

### Python แบบสตรีม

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

### JavaScript หรือ TypeScript (Node 18+, Deno, Workers)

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

### Python ด้วยไลบรารีมาตรฐานอย่างเดียว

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

## การสนทนา (Chat Completions)

`POST /v1/chat/completions` (ขอบเขตสิทธิ์ `chat:completions`): การสนทนากับโมเดลในรูปแบบ Chat Completions ทั้งนี้ API รับเฉพาะส่วนย่อยของรูปแบบที่ระบุไว้ในเอกสาร และอ่านอย่างเคร่งครัด: ฟิลด์ที่ไม่รองรับจะถูกปฏิเสธ (`400 unsupported_field`) ไม่ถูกเพิกเฉยไปเงียบ ๆ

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

| ฟิลด์ | ค่า | หมายเหตุ |
|---|---|---|
| `model` | `Tao-R1` | `GET /v1/models` แสดงรายการโมเดลที่คีย์ของคุณเรียกใช้ได้ |
| `messages` | 1 ถึง 64 | บทบาท `system`, `user`, `assistant`, `tool` เนื้อหาเป็นข้อความ หรือส่วนข้อความ (`{"type": "text", "text": …}`) ไม่รองรับรูปภาพ |
| `max_tokens` หรือ `max_completion_tokens` | 1 ถึง 8,192 | 4,096 เมื่อไม่ได้ระบุทั้งสองค่า การให้เหตุผลของ Tao-R1 นับรวมในขีดจำกัดนี้ |
| `temperature` | 0 ถึง 1 | 0 คือความสุ่มน้อยที่สุด |
| `top_p` | มากกว่า 0 ถึง 1 | |
| `stop` | ข้อความ 1 ถึง 4 รายการ | |
| `stream`, `stream_options.include_usage` | | server-sent events และส่งการใช้งานในอีเวนต์สุดท้ายเมื่อขอ |
| `tools` (1 ถึง 32 ฟังก์ชัน), `tool_choice` | | โปรแกรมของคุณรันเครื่องมือเองแล้วส่งผลลัพธ์กลับมา |
| `n` | 1 | หนึ่งคำตอบต่อคำขอ |

คำตอบเป็นออบเจ็กต์ `chat.completion` (หรือเป็นอีเวนต์ `chat.completion.chunk` เมื่อสตรีม) ที่มี `"model": "Tao-R1"` และมี `"id"` เป็นรหัสคำขอของคุณ ซึ่งตรงกับ header `X-Request-Id` คำตอบมีเฉพาะฟิลด์ของโปรโตคอล ได้แก่ บทบาท เนื้อหา การเรียกเครื่องมือ การให้เหตุผล สาเหตุที่สิ้นสุด และการใช้งาน จึงส่งข้อความนั้นกลับไปได้ตรงตามที่ได้รับมา

**การให้เหตุผล** Tao-R1 ให้เหตุผลก่อนตอบ การให้เหตุผลอยู่ใน `reasoning_details` ของข้อความผู้ช่วย (รูปแบบที่ชื่อขึ้นต้นด้วย `Tao-…`) ในลูปการเรียกเครื่องมือ ให้ส่งข้อความผู้ช่วยกลับไปพร้อม `reasoning_details` ในรอบถัดไป

**สตรีม** สตรีมคือชุดอีเวนต์ `data:` ที่ปิดท้ายด้วย `data: [DONE]` สตรีมที่ล้มเหลวหลังจากเริ่มแล้วจะจบด้วยอีเวนต์ `{"error": {…}}`

### การเรียกเครื่องมือ

โมเดลอาจขอให้โปรแกรมของคุณรันเครื่องมือ โปรแกรมของคุณรันเครื่องมือนั้นแล้วส่งผลลัพธ์กลับไป แต่ละรอบคือหนึ่งคำขอและนับหนึ่งครั้ง: คำถามหนึ่งข้อ การค้นหาหนึ่งครั้ง และคำตอบสุดท้าย รวมเป็นสามคำขอ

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

## โมเดล

`GET /v1/models` (ขอบเขตสิทธิ์ `models:read`) แสดงรายการโมเดลที่คีย์ของคุณเรียกใช้ได้ และไม่นับในโควตาของคุณ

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

## การค้นหาหลักฐาน

`POST /v1/evidence/search` (ขอบเขตสิทธิ์ `evidence:search`) ค้นหาในคลังข้อความคัมภีร์ฉบับเต็ม และตอบกลับด้วยย่อหน้าที่พบ

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| ฟิลด์ | ค่า | หมายเหตุ |
|---|---|---|
| `query` | ข้อความ 1 ถึง 500 อักขระ | คำถาม คำศัพท์ หรือวลี |
| `k` | 1 ถึง 50 (ค่าเริ่มต้น 10) | จำนวนย่อหน้า |
| `after`, `before` | ปี −5000 ถึง 5000 | เฉพาะย่อหน้าที่ระบุปีอยู่ในช่วงนี้ |
| `books` | ชื่อหนังสือ 1 ถึง 20 ชื่อ | เฉพาะงานเหล่านี้ |

## การตรวจสอบข้อความอ้างอิง

`POST /v1/citations/verify` (ขอบเขตสิทธิ์ `citations:verify`) ค้นหาข้อความที่ยกมาแบบตรงทุกตัวอักษร จากนั้นค้นอีกครั้งหลังปรับอักษรแปรรูปให้เป็นแบบมาตรฐาน แล้วบอกว่าข้อความนั้นอยู่ที่ใด

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

`quote` ยาว 1 ถึง 2,000 อักขระ ส่วน `passage_id` ไม่บังคับ และใช้ระบุตำแหน่งที่อ้างว่าข้อความนั้นอยู่

การค้นหาและการตรวจสอบตอบกลับในรูปแบบเดียวกัน:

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

`data.result` คือผลลัพธ์ของเครื่องมือคลังข้อความเอง และโครงสร้างจะเป็นไปตามเครื่องมือนั้น `data.text` คือผลลัพธ์เดียวกันที่ย่อให้กระชับสำหรับโมเดลภาษา เผื่อคุณต้องการส่งต่อให้โมเดล

## โควตารายวัน

ผู้ลงทะเบียนแต่ละคนมีโควตารายวันหนึ่งชุด ใช้ร่วมกันระหว่างการสนทนา การค้นหาหลักฐาน และการตรวจสอบข้อความอ้างอิง ไม่ว่าการเรียกใช้จะมาจากคีย์ โครงการ องค์กร หรือโมเดลใดของผู้นั้น:

| ระดับ | ต่อวัน | พร้อมกัน |
|---|---|---|
| มาตรฐาน (ทุกคน) | 5 | 1 |
| Super VIP (กำหนดโดยผู้ดูแลระบบของบริการ) | 1,000 | 4 |

โควตารีเซ็ตเวลา **00:00 UTC** (08:00 ตามเวลาสิงคโปร์) `GET /v1/limits` บอกระดับของคุณ

ค่าเหล่านี้เป็นค่าเริ่มต้น ผู้ดูแลระบบของบริการอาจเปลี่ยนค่าทั้งสองของระดับใดระดับหนึ่ง หรือกำหนดค่าเฉพาะให้บัญชีใดบัญชีหนึ่งใช้แทนค่าของระดับ: `GET /v1` บอกค่าที่มีผลอยู่ของแต่ละระดับ และ `GET /v1/limits` บอกค่าของคุณ (`own` เมื่อบัญชีของคุณมีค่าเฉพาะของตัวเอง)

- **นับในโควตา:** คำขอที่ได้รับเข้าและส่งไปยังบริการแล้ว ไม่ว่าจะได้คำตอบ ล้มเหลว หมดเวลา หรือคุณออกไปก่อนจบ รวมถึงคำขอใดก็ตามที่อาจได้ทำงานไปแล้ว (การเชื่อมต่อที่ขาดระหว่างทำงาน เครื่องมือที่ล้มเหลวระหว่างรัน)
- **ไม่นับ:** คำขอที่ถูกปฏิเสธก่อนทำงาน (เพราะเนื้อหา ขอบเขตสิทธิ์ หรือขีดจำกัด) คำขอซ้ำที่ตอบจากคำตอบเดิม (`Idempotency-Key`) และคำขอที่บริการแจ้งว่าปฏิเสธโดยไม่ได้ทำงาน ซึ่งคำตอบจะระบุว่า `nothing was counted`

คำตอบของคำขอที่นับในโควตาทุกคำตอบจะบอกโควตาที่เหลือ:

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` คือเวลา 00:00 UTC ครั้งถัดไปเป็นวินาทีแบบ Unix เมื่อโควตาหมดจะได้ `429 daily_quota_exceeded` พร้อม header `Retry-After` ที่นับไปจนถึงเที่ยงคืนตามเวลา UTC

## ขีดจำกัด

| ขีดจำกัด | ค่า | การปฏิเสธ |
|---|---|---|
| การเรียกใช้ต่อคีย์ | 60 ครั้งต่อนาที | `429 rate` |
| กำลังดำเนินการต่อคีย์ | 2 | `429 concurrency` |
| กำลังดำเนินการต่อองค์กร | 4 | `429 concurrency` |
| กำลังดำเนินการต่อคน | 1 (Super VIP: 4) | `429 user_concurrency` |
| การเรียกใช้ต่อคนต่อวัน | 5 (Super VIP: 1,000) | `429 daily_quota_exceeded` |
| ขนาดเนื้อหาของคำขอ | 64 KiB | `413 too_large` |

ค่าต่อคนสองรายการในตารางข้างต้นเป็นค่าเริ่มต้น: `GET /v1/limits` บอกค่าของคุณ

`429` ทุกครั้งมี `Retry-After` เป็นวินาที

## การส่งคำขอซ้ำอย่างปลอดภัย

ส่ง header `Idempotency-Key` ยาว 1 ถึง 255 อักขระที่มองเห็นได้ไปพร้อม POST คีย์ idempotency เดียวกันกับคำขอเดียวกัน ภายในหนึ่งวัน ในโครงการและสภาพแวดล้อมเดียวกัน จะได้คำตอบแรก (`Idempotent-Replayed: true`) และนับเพียงครั้งเดียว ไม่ว่าคีย์ API ใดของคุณจะเป็นผู้ส่ง

| กรณี | คำตอบ |
|---|---|
| คำขออื่นที่ใช้คีย์เดียวกัน | `422 idempotency_conflict` |
| คำขอแรกยังทำงานอยู่ | `409 request_in_progress` พร้อม `Retry-After: 1` |
| คำขอแรกจบลงโดยไม่ทราบผล | `409 request_outcome_unknown`: จะไม่ทำงานซ้ำ |
| คำขอแรกเป็นสตรีม | `409 stream_replay_unavailable`: สตรีมไม่ถูกเก็บไว้และไม่ทำงานซ้ำ |
| คำขอแรกถูกปฏิเสธก่อนทำงาน | คำขอซ้ำจะทำงาน |

ใช้คีย์ใหม่สำหรับคำขอใหม่แต่ละรายการ และใช้คีย์เดิมเมื่อลองส่งคำขอเดิมซ้ำ

## ข้อผิดพลาด

ข้อผิดพลาดเป็น JSON ที่มีรหัสคำขอและออบเจ็กต์ `error`:

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| สถานะ | `type` | `code` บางส่วน | ลองใหม่? |
|---|---|---|---|
| 400 | `invalid_request` | `json`, `field`, `unsupported_field`, `unsupported_content`, `type`, `length`, `range`, `value`, `idempotency_key` | ไม่: แก้ไขคำขอ |
| 401 | `authentication` | `missing_key`, `invalid_key`, `revoked_key`, `expired_key` | ไม่: แก้ไขคีย์ |
| 402 | `insufficient_credits` | `credits`, `project_limit` | หลังเติมเครดิต |
| 403 | `permission` | `scope`, `user_binding_required`, `member_suspended`, `user_suspended`, `model_access` | ไม่ |
| 404 | `not_found` | `model_not_found`, `request`, `path` | ไม่ |
| 409 | `conflict` | `request_in_progress`, `request_outcome_unknown`, `stream_replay_unavailable` | เฉพาะ `request_in_progress` หลัง `Retry-After` |
| 413 | `invalid_request` | `too_large` | ไม่ |
| 422 | `invalid_request` | `tool_refused`, `idempotency_conflict` | ไม่ |
| 429 | `rate_limit` | `daily_quota_exceeded`, `user_concurrency`, `rate`, `concurrency`, `address`, `model_busy` | ได้ หลัง `Retry-After` |
| 502, 503, 504 | `unavailable` | `model_error`, `model_unavailable`, `model_timeout`, `model_stalled`, `tool_failed`, `corpus`, `corpus_timeout` | ได้ โดยใช้ backoff |

ความล้มเหลวนั้นนับในโควตาหรือไม่ ดูได้จากข้อความ (`nothing was counted` หรือ `counted`) และจาก `X-Tao-Quota-Remaining` ทุกคำตอบมี `X-Request-Id`: โปรดบันทึกไว้ใน log และระบุค่านี้เมื่อติดต่อเรา

## การใช้งาน ขีดจำกัด และบันทึก

- `GET /v1/limits`: คีย์ของคุณ อัตราของคีย์ สิ่งที่กำลังดำเนินการ วิธีชำระค่าการเรียกใช้ และโควตาของคุณ (`user_quota`: `tier`, `limit`, `concurrency`, `own`, `used`, `in_flight`, `remaining`, `reset_at`)
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD` (ขอบเขตสิทธิ์ `usage:read`): การเรียกใช้ การเรียกใช้ที่นับในโควตา ความล้มเหลว การปฏิเสธ และ token ของโครงการที่คีย์ของคุณสังกัด แยกตามวัน ผลิตภัณฑ์ และสภาพแวดล้อม ทั้งสองวันมีค่าเริ่มต้นเป็นวันนี้ตามเวลา UTC
- `GET /v1/requests/{id}` (ขอบเขตสิทธิ์ `usage:read`): บันทึกของคำขอหนึ่งรายการ ได้แก่ ผลิตภัณฑ์ โมเดล ผลลัพธ์ (`succeeded`, `failed`, `cancelled`, `unknown`, `released`) นับในโควตาหรือไม่ และ token ดูได้เจ็ดวันด้วยคีย์ของเจ้าของคำขอในองค์กรนั้น
- `GET /v1` โดยไม่ต้องใช้คีย์: คำอธิบายบริการ ได้แก่ ผลิตภัณฑ์ โมเดล ระดับของโควตา และที่อยู่ของคู่มือนี้

## แนวปฏิบัติที่ดี

- เก็บคีย์ไว้บนเซิร์ฟเวอร์ ใช้คีย์หนึ่งคีย์ต่อบริการหรือสภาพแวดล้อม เพื่อให้เพิกถอนคีย์หนึ่งได้โดยไม่กระทบคีย์อื่น
- เมื่อลองส่ง POST ซ้ำ ให้ส่ง `Idempotency-Key` เดิม: การลองซ้ำจะไม่ทำงานสองครั้งและไม่นับสองครั้ง
- ลองใหม่เฉพาะสิ่งที่อาจสำเร็จในภายหลัง ได้แก่ `429` และ `5xx` หลังเวลา `Retry-After` ที่ได้รับ หรือใช้ exponential backoff พร้อม jitter เล็กน้อย อย่าลองใหม่เมื่อได้ `400`, `401`, `403` หรือ `422`
- ติดตาม `X-Tao-Quota-Remaining` และทำให้ลูปการเรียกเครื่องมือสั้น: แต่ละรอบคือหนึ่งคำขอ
- สตรีมคำตอบที่ยาว เพื่อให้ผู้ใช้เห็นคำตอบทันทีที่ทยอยมา
- ให้ถือว่าผลลัพธ์ `unknown` นับในโควตาแล้ว เพราะนับจริง
- อ้างอิงย่อหน้าที่คำตอบใช้เป็นหลัก: `data.citations` และ `passage_id` บอกว่าแต่ละย่อหน้าอยู่ที่ใด

## ข้อมูลและความเป็นส่วนตัว

- สิ่งที่เก็บไว้สำหรับแต่ละคำขอเป็นเวลาเจ็ดวัน: ผลิตภัณฑ์ โมเดล ผลลัพธ์ นับในโควตาหรือไม่ และ token ไม่มีการเก็บ prompt หรือคำตอบ ยกเว้นคำตอบของคำขอแบบ idempotent ซึ่งเก็บไว้หนึ่งวันเพื่อตอบคำขอซ้ำ
- ข้อความในการสนทนาจะถูกส่งผ่านเกตเวย์ส่วนตัวไปยังผู้ให้บริการโมเดลเพื่อให้ได้คำตอบ ไม่มีสิ่งอื่นของคุณส่งไปด้วย ไม่มีคีย์ ไม่มีคุกกี้ และไม่มี header
- คำตอบเป็นข้อมูลเพื่อการวิจัยเกี่ยวกับคัมภีร์ ไม่ใช่คำแนะนำทางการแพทย์

## ความช่วยเหลือ

เมื่อติดต่อเรา โปรดระบุ `X-Request-Id` ของการเรียกใช้นั้น พร้อมรหัสบัญชีและรหัสองค์กรของคุณ ซึ่งทั้งสองแสดงอยู่ในคอนโซล คอนโซลยังแสดงโควตา คำขอล่าสุด และการใช้งานรายวันของคุณด้วย
