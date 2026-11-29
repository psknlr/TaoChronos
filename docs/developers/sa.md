# TaoChronos API · विकासकमार्गदर्शिका

`https://api.impf.ai` इत्यत्र स्थितं TaoChronos API भवतः तन्त्रांशेभ्यः त्रीणि वस्तूनि ददाति: **Tao-R1**, चीनीयवैद्यशास्त्रस्य प्राचीनग्रन्थानां कृते चिन्तनशीलं प्रतिरूपम्, OpenAI-सङ्गते Chat Completions-प्रारूपे; प्राचीनग्रन्थानां पूर्णग्रन्थसङ्ग्रहे **प्रमाणान्वेषणम्**; **उद्धरणसत्यापनं** च, यत् उद्धरणं यत्र अस्ति इति कथ्यते तत्र एव अस्ति न वा इति परीक्षते। प्रत्येकं प्रमाणोत्तरं येषु अनुच्छेदेषु आश्रितं तैः सह एव आगच्छति।

अस्यां मार्गदर्शिकायां कुञ्चिकायाः प्राप्तिः, आह्वानानि, दैनिकः नियतांशः सीमाः च, दोषाः, उत्तमाः पद्धतयः च वर्णिताः। अधः निर्दिष्टाः सर्वे पथाः `https://api.impf.ai/v1` इति मूल-URL इत्यस्य अन्तर्गताः।

## पञ्चनिमेषेषु आरम्भः

1. [console.impf.ai](https://console.impf.ai) इत्यत्र स्वकीयेन ई-पत्रसङ्केतेन पञ्जीकरणं करोतु: तस्मिन् सत्यापनाङ्कः प्रेष्यते। पश्चात् प्रवेशकुञ्चिकां कूटशब्दं वा योजयितुं शक्नोति।
2. **API-कुञ्चिकाः** उद्घाट्य एकां कुञ्चिकां रचयतु: तस्यै नाम ददातु, **परीक्षार्थः** **वास्तविकः** वा इति चिनोतु, यान् अधिकारान् अपेक्षते तान् च रक्षतु। वास्तविककुञ्चिकायै प्रवेशकुञ्चिकया सत्यापनम् आवश्यकम्। कुञ्चिका **एकवारम् एव** दर्श्यते: तदा एव तस्याः प्रतिलिपिं करोतु।
3. कुञ्चिकां स्वकीये सेवकयन्त्रे रक्षतु, यथा कस्मिंश्चित् परिवेशचरे।
4. प्रथमम् आह्वानं करोतु।
5. अद्यतनात् नियतांशात् कियत् अवशिष्टम् इति पश्यतु।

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

> API कमपि CORS-header न प्रेषयति, अतः जालपृष्ठं तत् आह्वातुं न शक्नोति। स्वकीयात् सेवकयन्त्रात् तत् आह्वयतु, कुञ्चिकां च कदापि जालपृष्ठे, अनुप्रयोगस्य bundle इत्यस्मिन्, कूटलेखकोशे वा मा स्थापयतु।

## कुञ्चिकाः प्रमाणीकरणं च

प्रत्येकम् आह्वानं `Authorization` header इत्यस्मिन् कुञ्चिकां वहति: `Authorization: Bearer tao_live_…`।

- कुञ्चिका `tao_live_…` अथवा `tao_test_…` इव दृश्यते। उभे भवतः दैनिकं नियतांशं व्ययतः; परिवेशः भवतः स्वोपयोगाय अभिधानमात्रम्, यत्र च आह्वानानां मूल्यं निधिना दीयते तत्र केवलं वास्तविककुञ्चिका निधिं व्ययति।
- कुञ्चिका भवतः संस्थायाः कस्याश्चित् परियोजनायाः, भवतः च — तस्याः **स्वामिनः** — भवति: तस्याः आह्वानानि भवतः नियतांशं व्ययन्ति। अन्यया कुञ्चिकया सः न वर्धते।
- कुञ्चिकायाः अन्तिमानि सप्त अक्षराणि checksum भवन्ति: अशुद्धं टङ्किता खण्डिता वा कुञ्चिका सद्यः निराक्रियते (`401 invalid_key`)।
- नियन्त्रणपटले कुञ्चिकां प्रत्याहरतु (वास्तविककुञ्चिकायै प्रवेशकुञ्चिकया सत्यापनम् आवश्यकम्)। प्रत्याहृता कुञ्चिका सद्यः निराक्रियते (`401 revoked_key`)।

कुञ्चिकायाः अधिकाराः तस्याः रचनाकाले एव चीयन्ते:

| अधिकारः | अनुमन्यते |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage`, `GET /v1/requests/{id}` च |

कुञ्चिकायाः अधिकारेभ्यः बहिः कृतम् आह्वानं निराक्रियते (`403 scope`)।

## शीघ्रारम्भः

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python, OpenAI SDK इत्यनेन

यः कोऽपि Chat Completions-client इदम् API स्वस्य मूल-URL इति स्वीकर्तुं शक्नोति।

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

### Python, प्रवाहरूपेण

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

### JavaScript अथवा TypeScript (Node 18+, Deno, Workers)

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

### Python, केवलेन standard library इत्यनेन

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

## संवादपूर्तयः (Chat completions)

`POST /v1/chat/completions` (अधिकारः `chat:completions`): प्रतिरूपेण सह संवादः, Chat Completions-प्रारूपे। API अस्य प्रारूपस्य प्रलेखितम् उपसमुच्चयं स्वीकरोति, तं च कठोरतया पठति: यत् क्षेत्रं न स्वीकरोति तत् निराक्रियते (`400 unsupported_field`), न कदापि तूष्णीम् उपेक्ष्यते।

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

| क्षेत्रम् | मूल्यानि | टिप्पण्यः |
|---|---|---|
| `model` | `Tao-R1` | `GET /v1/models` भवतः कुञ्चिका यानि प्रतिरूपाणि आह्वातुं शक्नोति तेषां सूचीं ददाति |
| `messages` | 1 तः 64 पर्यन्तम् | भूमिकाः `system`, `user`, `assistant`, `tool`; पाठः, पाठांशाः वा (`{"type": "text", "text": …}`); चित्राणि न |
| `max_tokens` अथवा `max_completion_tokens` | 1 तः 8,192 पर्यन्तम् | उभयोः अभावे 4,096; Tao-R1 इत्यस्य चिन्तनम् अपि अत्र एव गण्यते |
| `temperature` | 0 तः 1 पर्यन्तम् | 0 इत्यस्मिन् न्यूनतमा यादृच्छिकता |
| `top_p` | 0 तः अधिकम्, 1 पर्यन्तम् | |
| `stop` | 1 तः 4 पाठाः | |
| `stream`, `stream_options.include_usage` | | server-sent events; याचिते सति अन्तिमघटनायाम् उपयोगः |
| `tools` (1 तः 32 functions), `tool_choice` | | भवतः तन्त्रांशः उपकरणानि चालयति, तेषां फलानि च प्रत्यर्पयति |
| `n` | 1 | प्रत्यनुरोधम् एकम् उत्तरम् |

उत्तरं `chat.completion` इति वस्तु भवति (प्रवाहरूपेण तु `chat.completion.chunk` इति घटनाः), यस्मिन् `"model": "Tao-R1"` अस्ति, `"id"` च भवतः अनुरोधस्य परिचयाङ्कः, यः `X-Request-Id` header इत्यनेन समानः। तस्मिन् केवलं नियमावल्याः क्षेत्राणि सन्ति — भूमिका, विषयः, उपकरणाह्वानानि, चिन्तनम्, समाप्तिकारणम्, उपयोगः च — अतः तस्य सन्देशः यथागतं तथैव प्रत्यर्पयितुं शक्यते।

**चिन्तनम्।** Tao-R1 उत्तरात् पूर्वं चिन्तयति। तस्य चिन्तनं assistant-सन्देशस्य `reasoning_details` इत्यस्मिन् आगच्छति (`Tao-…` इति नामकानि प्रारूपाणि)। उपकरणचक्रे अग्रिमे पर्याये assistant-सन्देशं तस्य `reasoning_details` सहितं प्रत्यर्पयतु।

**प्रवाहाः।** प्रवाहः `data:` इति घटनानां शृङ्खला, या `data: [DONE]` इत्यनेन समाप्यते। आरम्भानन्तरं विफलः प्रवाहः `{"error": {…}}` इति घटनया समाप्यते।

### उपकरणाह्वानानि

प्रतिरूपं भवतः तन्त्रांशं किञ्चित् उपकरणं चालयितुं प्रार्थयेत्; भवतः तन्त्रांशः तत् चालयित्वा फलं प्रत्यर्पयति। प्रत्येका आवृत्तिः एकः अनुरोधः, प्रत्येका च एकवारं गण्यते: एकः प्रश्नः, एकम् अन्वेषणम्, अन्तिमम् उत्तरं च इति त्रयः अनुरोधाः।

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

## प्रतिरूपाणि

`GET /v1/models` (अधिकारः `models:read`) भवतः कुञ्चिका यानि प्रतिरूपाणि आह्वातुं शक्नोति तेषां सूचीं ददाति। तत् भवतः नियतांशे किमपि न गणयति।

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

## प्रमाणान्वेषणम्

`POST /v1/evidence/search` (अधिकारः `evidence:search`) प्राचीनग्रन्थानां पूर्णग्रन्थसङ्ग्रहे अन्वेषणं करोति, लब्धैः अनुच्छेदैः च उत्तरं ददाति।

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| क्षेत्रम् | मूल्यानि | टिप्पण्यः |
|---|---|---|
| `query` | पाठः, 1 तः 500 अक्षराणि | प्रश्नः, पदानि, वाक्यांशः वा |
| `k` | 1 तः 50, पूर्वनिर्धारितम् 10 | कति अनुच्छेदाः |
| `after`, `before` | वर्षाणि, −5000 तः 5000 | केवलम् अस्मिन् कालान्तरे दिनाङ्किताः अनुच्छेदाः |
| `books` | 1 तः 20 शीर्षकाणि | केवलम् एते ग्रन्थाः |

## उद्धरणसत्यापनम्

`POST /v1/citations/verify` (अधिकारः `citations:verify`) उद्धरणं प्रथमम् अक्षरशः, ततः वैकल्पिकाक्षराणाम् एकरूपीकरणानन्तरम् अन्विच्छति, तत् कुत्र अस्ति इति च वदति।

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

`quote` 1 तः 2,000 अक्षराणि; `passage_id` वैकल्पिकम्, उद्धरणं यत्र अस्ति इति कथ्यते तत् स्थानं च निर्दिशति।

अन्वेषणं सत्यापनं च समानरूपेण उत्तरं ददतः:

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

`data.result` ग्रन्थसङ्ग्रहोपकरणस्य स्वकीयं फलम्, तस्य रचना च उपकरणम् अनुसरति। `data.text` तदेव फलं भाषाप्रतिरूपाय संक्षिप्तम्, यदि भवान् तत् कस्मैचित् प्रतिरूपाय दातुम् इच्छति।

## दैनिकः नियतांशः

प्रत्येकस्य पञ्जीकृतस्य जनस्य एकः एव दैनिकः नियतांशः, यः संवादस्य प्रमाणान्वेषणस्य उद्धरणसत्यापनस्य च साधारणः, आह्वानानि तस्य याभिः काभिः अपि कुञ्चिकाभिः परियोजनाभिः संस्थाभिः प्रतिरूपैः वा आगच्छन्तु:

| स्तरः | प्रतिदिनम् | युगपत् |
|---|---|---|
| मानकः (सर्वे) | 5 | 1 |
| Super VIP (सेवायाः प्रशासकैः निर्दिष्टाः) | 1,000 | 4 |

नियतांशः **00:00 UTC** (सिङ्गापुरे 08:00) इति समये पुनर्नवीक्रियते। `GET /v1/limits` भवतः स्तरं सूचयति।

एतानि पूर्वनिर्धारितानि मूल्यानि। सेवायाः प्रशासकाः कस्यचित् स्तरस्य द्वे मूल्ये परिवर्तयितुं, कस्यैचित् सदस्यतायै तस्याः स्तरस्य मूल्यानां स्थाने स्वकीयानि मूल्यानि दातुं वा शक्नुवन्ति: `GET /v1` प्रत्येकस्य स्तरस्य सम्प्रति प्रचलितानि मूल्यानि सूचयति, `GET /v1/limits` च भवतः मूल्यानि (`own`, यदा भवतः सदस्यतायाः स्वकीयानि मूल्यानि सन्ति)।

- **गण्यते:** स्वीकृत्य सेवायै प्रेषितः अनुरोधः, सः उत्तरं ददातु, विफलः भवतु, कालातीतः भवतु, तस्य समाप्तेः पूर्वं भवान् निर्गच्छतु वा; यः कोऽपि अनुरोधः चलितः स्यात् सः अपि (तस्य मध्ये विच्छिन्नः सम्पर्कः, चालनकाले विफलम् उपकरणम्)।
- **न गण्यते:** चालनात् पूर्वं निराकृतः अनुरोधः (तस्य देहः, तस्य अधिकारः, काचित् सीमा); पूर्वतनेन उत्तरेण उत्तरितः पुनरनुरोधः (`Idempotency-Key`); यं सेवा अचालयित्वा एव निराकृतवती इति वदति सः अनुरोधः — तदा उत्तरे `nothing was counted` इति लिखितं भवति।

गणितस्य प्रत्येकस्य अनुरोधस्य उत्तरम् अवशिष्टं नियतांशं सूचयति:

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` अग्रिमः 00:00 UTC, Unix seconds इति मानेन। समाप्ते नियतांशे `429 daily_quota_exceeded` इति उत्तरं लभ्यते, `Retry-After` header सह, यत् UTC-मध्यरात्रिपर्यन्तं कालं सूचयति।

## सीमाः

| सीमा | मूल्यम् | निराकरणम् |
|---|---|---|
| प्रतिकुञ्चिकम् आह्वानानि | प्रतिनिमेषं 60 | `429 rate` |
| प्रतिकुञ्चिकं प्रवर्तमानानि | 2 | `429 concurrency` |
| प्रतिसंस्थं प्रवर्तमानानि | 4 | `429 concurrency` |
| प्रतिजनं प्रवर्तमानानि | 1 (Super VIP: 4) | `429 user_concurrency` |
| प्रतिजनं प्रतिदिनम् आह्वानानि | 5 (Super VIP: 1,000) | `429 daily_quota_exceeded` |
| अनुरोधस्य देहः | 64 KiB | `413 too_large` |

उपरि प्रतिजनं निर्दिष्टे द्वे मूल्ये पूर्वनिर्धारिते: `GET /v1/limits` भवतः मूल्ये सूचयति।

प्रत्येकं `429` उत्तरं `Retry-After` वहति (seconds)।

## अनुरोधस्य सुरक्षितं पुनःप्रेषणम्

POST-अनुरोधेन सह 1 तः 255 दृश्याक्षराणां `Idempotency-Key` header प्रेषयतु। समाना idempotency-कुञ्चिका समानेन अनुरोधेन सह, एकस्य दिनस्य अन्तः, तस्याम् एव परियोजनायां परिवेशे च, प्रथमेन उत्तरेण उत्तर्यते (`Idempotent-Replayed: true`), एकवारम् एव च गण्यते, भवतः या काचित् API-कुञ्चिका तां प्रेषयतु।

| स्थितिः | उत्तरम् |
|---|---|
| समानया idempotency-कुञ्चिकया अन्यः अनुरोधः | `422 idempotency_conflict` |
| प्रथमः अनुरोधः अद्यापि प्रवर्तते | `409 request_in_progress`, `Retry-After: 1` सह |
| प्रथमः अनुरोधः अज्ञातपरिणामेन समाप्तः | `409 request_outcome_unknown`: सः पुनः न चाल्यते |
| प्रथमः अनुरोधः प्रवाहः आसीत् | `409 stream_replay_unavailable`: प्रवाहः न रक्ष्यते, न पुनः चाल्यते |
| प्रथमः अनुरोधः चालनात् पूर्वं निराकृतः | पुनरनुरोधः चलति |

प्रत्येकस्मै नूतनाय अनुरोधाय नूतनां idempotency-कुञ्चिकाम् उपयुङ्क्ताम्, तम् एव अनुरोधं पुनः प्रेषयन् ताम् एव कुञ्चिकाम्।

## दोषाः

दोषः JSON-रूपेण आगच्छति, अनुरोधस्य परिचयाङ्केन `error` इति वस्तुना च सह:

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| स्थितिः | `type` | केचन `code` | पुनः प्रयत्नः? |
|---|---|---|---|
| 400 | `invalid_request` | `json`, `field`, `unsupported_field`, `unsupported_content`, `type`, `length`, `range`, `value`, `idempotency_key` | न: अनुरोधं शोधयतु |
| 401 | `authentication` | `missing_key`, `invalid_key`, `revoked_key`, `expired_key` | न: कुञ्चिकां शोधयतु |
| 402 | `insufficient_credits` | `credits`, `project_limit` | निधिं योजयित्वा |
| 403 | `permission` | `scope`, `user_binding_required`, `member_suspended`, `user_suspended`, `model_access` | न |
| 404 | `not_found` | `model_not_found`, `request`, `path` | न |
| 409 | `conflict` | `request_in_progress`, `request_outcome_unknown`, `stream_replay_unavailable` | केवलं `request_in_progress`, `Retry-After` अनन्तरम् |
| 413 | `invalid_request` | `too_large` | न |
| 422 | `invalid_request` | `tool_refused`, `idempotency_conflict` | न |
| 429 | `rate_limit` | `daily_quota_exceeded`, `user_concurrency`, `rate`, `concurrency`, `address`, `model_busy` | आम्, `Retry-After` अनन्तरम् |
| 502, 503, 504 | `unavailable` | `model_error`, `model_unavailable`, `model_timeout`, `model_stalled`, `tool_failed`, `corpus`, `corpus_timeout` | आम्, backoff सह |

विफलता गणिता न वा इति तस्याः सन्देशे (`nothing was counted`, अथवा `counted`) `X-Tao-Quota-Remaining` इत्यस्मिन् च दृश्यते। प्रत्येकम् उत्तरं `X-Request-Id` वहति: तत् अभिलिखतु, अस्मभ्यं लिखन् च तत् निर्दिशतु।

## उपयोगः, सीमाः, अभिलेखाः च

- `GET /v1/limits`: भवतः कुञ्चिका, तस्याः आह्वानवेगः, किं प्रवर्तते, आह्वानानां मूल्यं कथं दीयते, भवतः नियतांशः च (`user_quota`: `tier`, `limit`, `concurrency`, `own`, `used`, `in_flight`, `remaining`, `reset_at`)।
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD` (अधिकारः `usage:read`): भवतः कुञ्चिकायाः परियोजनायाः आह्वानानि, गणितानि आह्वानानि, विफलताः, निराकरणानि, tokens च, दिनम् उत्पादं परिवेशं च अनुसृत्य। उभे दिने पूर्वनिर्धारितरूपेण अद्य, UTC-अनुसारम्।
- `GET /v1/requests/{id}` (अधिकारः `usage:read`): एकस्य अनुरोधस्य अभिलेखः — तस्य उत्पादः, प्रतिरूपम्, परिणामः (`succeeded`, `failed`, `cancelled`, `unknown`, `released`), सः गणितः न वा, तस्य tokens च — सप्त दिनानि यावत्, तस्याः संस्थायां तस्य स्वामिनः कुञ्चिकाभ्यः।
- `GET /v1`, कुञ्चिकां विना: सेवायाः विवरणम् — तस्याः उत्पादाः, प्रतिरूपाणि, नियतांशस्य स्तराः, अस्याः मार्गदर्शिकायाः सङ्केतः च।

## उत्तमाः पद्धतयः

- कुञ्चिकाः स्वकीये सेवकयन्त्रे रक्षतु। प्रत्येकस्यै सेवायै परिवेशाय वा एकां कुञ्चिकाम् उपयुङ्क्ताम्, येन अन्याः अस्थगयित्वा एकां प्रत्याहर्तुं शक्नुयात्।
- POST पुनः प्रेषयन् तम् एव `Idempotency-Key` प्रेषयतु: तदा पुनःप्रेषणं न द्विः चलति, न द्विः गण्यते।
- यत् पश्चात् सफलं भवेत् तत् एव पुनः प्रेषयतु — `429` `5xx` च — तेन दत्तस्य `Retry-After` इत्यस्य अनन्तरम्, अथवा exponential backoff किञ्चित् jitter च उपयुज्य। `400`, `401`, `403`, `422` वा पुनः मा प्रेषयतु।
- `X-Tao-Quota-Remaining` निरीक्षताम्, उपकरणचक्राणि च ह्रस्वानि रक्षतु: प्रत्येका आवृत्तिः एकः अनुरोधः।
- दीर्घाणि उत्तराणि प्रवाहरूपेण प्राप्नोतु, येन भवतः उपयोक्तारः तानि आगच्छन्ति एव पश्येयुः।
- `unknown` इति परिणामं गणितं मन्यताम्: तत् गणितम् एव।
- उत्तरं येषु अनुच्छेदेषु आश्रितं तान् उद्धरतु: `data.citations` `passage_id` च प्रत्येकः कुत्र अस्ति इति वदतः।

## दत्तांशः गोपनीयता च

- प्रत्येकस्य अनुरोधस्य सप्त दिनानि यावत् रक्ष्यते: तस्य उत्पादः, प्रतिरूपम्, परिणामः, सः गणितः न वा, तस्य tokens च। न कोऽपि prompt न किमपि उत्तरं रक्ष्यते, idempotent-अनुरोधस्य उत्तरं विना, यत् तस्य पुनरनुरोधस्य उत्तराय एकं दिनं रक्ष्यते।
- संवादसन्देशाः उत्तरार्थं निजेन gateway इत्यनेन प्रतिरूपस्य प्रदात्रे प्रेष्यन्ते। तैः सह भवतः अन्यत् किमपि न गच्छति: न कुञ्चिका, न Cookie, न header।
- उत्तराणि प्राचीनग्रन्थविषयकम् अनुसन्धानसाहित्यम्, न तु वैद्यकीयपरामर्शः।

## साहाय्यम्

अस्मभ्यं लिखन् आह्वानस्य `X-Request-Id`, स्वकीयं सदस्यतापरिचयाङ्कं संस्थापरिचयाङ्कं च ददातु — उभौ नियन्त्रणपटले दर्शितौ। नियन्त्रणपटलं भवतः नियतांशं, नवीनतमान् अनुरोधान्, दिनानुसारं उपयोगं च अपि दर्शयति।
