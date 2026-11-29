# TaoChronos API · डेवलपर गाइड

`https://api.impf.ai` पर उपलब्ध TaoChronos API आपके प्रोग्रामों को तीन चीज़ें देता है: **Tao-R1**, चीनी चिकित्सा के शास्त्रीय ग्रंथों के लिए एक रीज़निंग मॉडल, OpenAI-संगत Chat Completions फ़ॉर्मेट में; शास्त्रीय ग्रंथों के पूर्ण पाठ-संग्रह पर **साक्ष्य-खोज**; और **उद्धरण-सत्यापन**, जो जाँचता है कि कोई उद्धरण सचमुच वहीं है जहाँ उसके होने का दावा किया गया है। साक्ष्य से जुड़ा हर उत्तर उन अंशों के साथ आता है जिन पर वह आधारित है।

यह गाइड बताती है कि कुंजी कैसे पाएँ, कॉल कैसे करें, दैनिक कोटा और सीमाएँ क्या हैं, त्रुटियों का क्या अर्थ है, और अच्छे तरीके कौन-से हैं। नीचे दिए सभी पाथ बेस URL `https://api.impf.ai/v1` के अंतर्गत हैं।

## पाँच मिनट में शुरुआत

1. [console.impf.ai](https://console.impf.ai) पर अपने ईमेल पते से रजिस्टर करें: उस पर एक कोड भेजा जाता है। बाद में आप पासकी या पासवर्ड जोड़ सकते हैं।
2. **API कुंजियाँ** खोलें और एक कुंजी बनाएँ: उसे नाम दें, **टेस्ट** या **लाइव** चुनें, और जिन स्कोप की आपको ज़रूरत है उन्हें रहने दें। लाइव कुंजी बनाने के लिए आपकी पासकी से पुष्टि चाहिए। कुंजी केवल **एक बार** दिखाई जाती है: उसी समय उसे कॉपी कर लें।
3. कुंजी को अपने सर्वर पर रखें, उदाहरण के लिए किसी एनवायरनमेंट वेरिएबल में।
4. अपनी पहली कॉल करें।
5. देखें कि आज के कोटा में से कितना बचा है।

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

> API कोई CORS हेडर नहीं भेजता, इसलिए कोई वेब पेज उसे कॉल नहीं कर सकता। उसे अपने सर्वर से कॉल करें, और कुंजी को कभी भी किसी वेब पेज, ऐप के बंडल या रिपॉज़िटरी में न रखें।

## कुंजियाँ और प्रमाणीकरण

हर कॉल `Authorization` हेडर में एक कुंजी भेजती है: `Authorization: Bearer tao_live_…`।

- कुंजी `tao_live_…` या `tao_test_…` जैसी दिखती है। दोनों आपका दैनिक कोटा खर्च करती हैं; एनवायरनमेंट केवल आपकी अपनी सुविधा के लिए एक लेबल है, और जहाँ कॉल का भुगतान क्रेडिट में होता है, वहाँ केवल लाइव कुंजी क्रेडिट खर्च करती है।
- कुंजी आपके संगठन के किसी प्रोजेक्ट की होती है और आपकी भी, यानी उसके **मालिक** की: उसकी कॉल आपका कोटा खर्च करती हैं। एक और कुंजी बनाने से कोटा नहीं बढ़ता।
- कुंजी के अंतिम सात अक्षर एक चेकसम हैं: गलत टाइप की गई या अधूरी कुंजी तुरंत अस्वीकार कर दी जाती है (`401 invalid_key`)।
- कुंजी को कंसोल में निरस्त करें (लाइव कुंजी के लिए आपकी पासकी से पुष्टि चाहिए)। निरस्त की गई कुंजी तुरंत अस्वीकार कर दी जाती है (`401 revoked_key`)।

कुंजी के स्कोप उसे बनाते समय चुने जाते हैं:

| स्कोप | अनुमति |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage` और `GET /v1/requests/{id}` |

कुंजी के स्कोप से बाहर की कॉल अस्वीकार कर दी जाती है (`403 scope`)।

## त्वरित शुरुआत

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python, OpenAI SDK के साथ

कोई भी Chat Completions क्लाइंट इस API को अपने बेस URL के रूप में ले सकता है।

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

### Python, स्ट्रीमिंग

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

### JavaScript या TypeScript (Node 18+, Deno, Workers)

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

### Python, केवल स्टैंडर्ड लाइब्रेरी से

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

## चैट कम्प्लीशन

`POST /v1/chat/completions` (स्कोप `chat:completions`): मॉडल से बातचीत, Chat Completions फ़ॉर्मेट में। API इस फ़ॉर्मेट का एक दस्तावेज़ित उपसमूह स्वीकार करता है और उसे सख़्ती से पढ़ता है: जो फ़ील्ड वह स्वीकार नहीं करता, वह अस्वीकार कर दिया जाता है (`400 unsupported_field`), उसे चुपचाप अनदेखा कभी नहीं किया जाता।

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

| फ़ील्ड | मान | टिप्पणी |
|---|---|---|
| `model` | `Tao-R1` | `GET /v1/models` उन मॉडलों की सूची देता है जिन्हें आपकी कुंजी कॉल कर सकती है |
| `messages` | 1 से 64 | भूमिकाएँ `system`, `user`, `assistant`, `tool`; टेक्स्ट, या टेक्स्ट के हिस्से (`{"type": "text", "text": …}`); छवियाँ नहीं |
| `max_tokens` या `max_completion_tokens` | 1 से 8,192 | दोनों में से कोई न दिया हो तो 4,096; Tao-R1 की रीज़निंग भी इसी में गिनी जाती है |
| `temperature` | 0 से 1 | 0 पर सबसे कम यादृच्छिकता |
| `top_p` | 0 से अधिक, 1 तक | |
| `stop` | 1 से 4 टेक्स्ट | |
| `stream`, `stream_options.include_usage` | | सर्वर-सेंट इवेंट; माँगने पर अंतिम इवेंट में उपयोग (usage) |
| `tools` (1 से 32 फ़ंक्शन), `tool_choice` | | आपका प्रोग्राम टूल चलाता है और उनके परिणाम वापस भेजता है |
| `n` | 1 | हर अनुरोध पर एक उत्तर |

उत्तर एक `chat.completion` ऑब्जेक्ट होता है (या, स्ट्रीमिंग में, `chat.completion.chunk` इवेंट), जिसमें `"model": "Tao-R1"` होता है और `"id"` आपके अनुरोध की आईडी होती है, जो `X-Request-Id` हेडर के समान है। इसमें केवल प्रोटोकॉल के फ़ील्ड होते हैं — भूमिका, सामग्री, टूल कॉल, रीज़निंग, समाप्ति का कारण और उपयोग — इसलिए इसका संदेश ठीक वैसा ही वापस भेजा जा सकता है जैसा आया था।

**रीज़निंग।** Tao-R1 उत्तर देने से पहले तर्क करता है। उसकी रीज़निंग assistant के संदेश में `reasoning_details` में आती है (`Tao-…` नाम वाले फ़ॉर्मेट)। टूल लूप में, अगले टर्न में assistant का संदेश उसके `reasoning_details` के साथ वापस भेजें।

**स्ट्रीम।** स्ट्रीम `data:` इवेंट की एक शृंखला है, जो `data: [DONE]` पर समाप्त होती है। जो स्ट्रीम शुरू होने के बाद विफल होती है, वह `{"error": {…}}` इवेंट के साथ समाप्त होती है।

### टूल कॉल

मॉडल आपके प्रोग्राम से कोई टूल चलाने को कह सकता है; आपका प्रोग्राम उसे चलाता है और परिणाम वापस भेजता है। हर राउंड एक अनुरोध है, और हर अनुरोध एक बार गिना जाता है: एक प्रश्न, एक खोज और अंतिम उत्तर, यानी कुल तीन अनुरोध।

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

## मॉडल

`GET /v1/models` (स्कोप `models:read`) उन मॉडलों की सूची देता है जिन्हें आपकी कुंजी कॉल कर सकती है। यह आपके कोटा में कुछ नहीं गिनता।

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

## साक्ष्य-खोज

`POST /v1/evidence/search` (स्कोप `evidence:search`) शास्त्रीय ग्रंथों के पूर्ण पाठ-संग्रह में खोज करता है और मिले हुए अंशों के साथ उत्तर देता है।

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| फ़ील्ड | मान | टिप्पणी |
|---|---|---|
| `query` | टेक्स्ट, 1 से 500 अक्षर | कोई प्रश्न, शब्द या वाक्यांश |
| `k` | 1 से 50, डिफ़ॉल्ट 10 | कितने अंश |
| `after`, `before` | वर्ष, −5000 से 5000 | केवल इस अवधि में दिनांकित अंश |
| `books` | 1 से 20 शीर्षक | केवल ये ग्रंथ |

## उद्धरण-सत्यापन

`POST /v1/citations/verify` (स्कोप `citations:verify`) किसी उद्धरण को पहले अक्षरशः खोजता है, फिर वैकल्पिक अक्षर-रूपों को एकरूप करने के बाद, और बताता है कि वह कहाँ है।

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

`quote` 1 से 2,000 अक्षरों का होता है; `passage_id` वैकल्पिक है और वह स्थान बताता है जहाँ उद्धरण के होने का दावा किया गया है।

खोज और सत्यापन एक ही तरह से उत्तर देते हैं:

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

`data.result` पाठ-संग्रह टूल का अपना परिणाम है, और उसकी संरचना टूल पर निर्भर करती है। `data.text` वही परिणाम है, भाषा मॉडल के लिए संक्षिप्त किया हुआ, यदि आप उसे किसी मॉडल को देना चाहें।

## दैनिक कोटा

हर रजिस्टर्ड व्यक्ति का एक ही दैनिक कोटा होता है, जिसे बातचीत, साक्ष्य-खोज और उद्धरण-सत्यापन साझा करते हैं, चाहे कॉल उसकी किसी भी कुंजी, प्रोजेक्ट, संगठन या मॉडल के ज़रिए आएँ:

| स्तर | प्रतिदिन | एक साथ |
|---|---|---|
| मानक (सभी) | 5 | 1 |
| सुपर VIP (सेवा के प्रशासकों द्वारा नामित) | 1,000 | 4 |

कोटा **00:00 UTC** (सिंगापुर में 08:00) पर रीसेट होता है। `GET /v1/limits` आपका स्तर बताता है।

ये डिफ़ॉल्ट मान हैं। सेवा के प्रशासक किसी स्तर के दोनों मान बदल सकते हैं, या किसी खाते को उसके स्तर के मानों की जगह उसके अपने मान दे सकते हैं: `GET /v1` हर स्तर के लागू मान बताता है, और `GET /v1/limits` आपके मान (`own`, जब आपके खाते के अपने मान हों)।

- **गिना जाता है:** स्वीकार करके सेवा को भेजा गया अनुरोध, चाहे वह उत्तर दे, विफल हो, उसका समय समाप्त हो जाए या आप उसके पूरा होने से पहले चले जाएँ; और ऐसा कोई भी अनुरोध जो शायद चल चुका हो (उसके दौरान टूटा कनेक्शन, चलते समय विफल हुआ टूल)।
- **नहीं गिना जाता:** चलने से पहले अस्वीकार किया गया अनुरोध (उसकी बॉडी, उसका स्कोप, कोई सीमा); पहले के उत्तर से दिया गया दोहराव (`Idempotency-Key`); ऐसा अनुरोध जिसके बारे में सेवा बताती है कि उसने उसे बिना चलाए अस्वीकार किया — तब उत्तर में `nothing was counted` लिखा होता है।

गिने गए हर अनुरोध के उत्तर में बचा हुआ कोटा बताया जाता है:

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` अगला 00:00 UTC है, Unix सेकंड में। कोटा खत्म होने पर `429 daily_quota_exceeded` मिलता है, साथ में `Retry-After` हेडर, जो UTC मध्यरात्रि तक का समय बताता है।

## सीमाएँ

| सीमा | मान | अस्वीकृति |
|---|---|---|
| प्रति कुंजी कॉल | 60 प्रति मिनट | `429 rate` |
| प्रति कुंजी एक साथ जारी | 2 | `429 concurrency` |
| प्रति संगठन एक साथ जारी | 4 | `429 concurrency` |
| प्रति व्यक्ति एक साथ जारी | 1 (सुपर VIP: 4) | `429 user_concurrency` |
| प्रति व्यक्ति प्रतिदिन कॉल | 5 (सुपर VIP: 1,000) | `429 daily_quota_exceeded` |
| अनुरोध की बॉडी | 64 KiB | `413 too_large` |

ऊपर प्रति व्यक्ति वाले दोनों मान डिफ़ॉल्ट हैं: `GET /v1/limits` आपके मान बताता है।

हर `429` के साथ `Retry-After` आता है, सेकंड में।

## अनुरोध को सुरक्षित रूप से दोहराना

POST के साथ 1 से 255 दृश्य अक्षरों का `Idempotency-Key` हेडर भेजें। एक दिन के भीतर, उसी प्रोजेक्ट और एनवायरनमेंट में, उसी अनुरोध के साथ भेजी गई वही idempotency कुंजी पहला उत्तर ही पाती है (`Idempotent-Replayed: true`) और एक ही बार गिनी जाती है, चाहे उसे आपकी कोई भी API कुंजी भेजे।

| स्थिति | उत्तर |
|---|---|
| उसी idempotency कुंजी के साथ कोई दूसरा अनुरोध | `422 idempotency_conflict` |
| पहला अनुरोध अभी चल रहा है | `409 request_in_progress`, `Retry-After: 1` के साथ |
| पहला अनुरोध अज्ञात परिणाम के साथ समाप्त हुआ | `409 request_outcome_unknown`: उसे फिर से नहीं चलाया जाता |
| पहला अनुरोध एक स्ट्रीम था | `409 stream_replay_unavailable`: स्ट्रीम न रखी जाती है, न फिर से चलाई जाती है |
| पहला अनुरोध चलने से पहले अस्वीकार हुआ था | दोहराया गया अनुरोध चलता है |

हर नए अनुरोध के लिए नई idempotency कुंजी इस्तेमाल करें, और उसी अनुरोध को दोबारा भेजते समय वही कुंजी।

## त्रुटियाँ

त्रुटि एक JSON होती है, जिसमें अनुरोध की आईडी और एक `error` ऑब्जेक्ट होता है:

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| स्टेटस | `type` | कुछ `code` | दोबारा भेजें? |
|---|---|---|---|
| 400 | `invalid_request` | `json`, `field`, `unsupported_field`, `unsupported_content`, `type`, `length`, `range`, `value`, `idempotency_key` | नहीं: अनुरोध ठीक करें |
| 401 | `authentication` | `missing_key`, `invalid_key`, `revoked_key`, `expired_key` | नहीं: कुंजी ठीक करें |
| 402 | `insufficient_credits` | `credits`, `project_limit` | क्रेडिट जोड़ने के बाद |
| 403 | `permission` | `scope`, `user_binding_required`, `member_suspended`, `user_suspended`, `model_access` | नहीं |
| 404 | `not_found` | `model_not_found`, `request`, `path` | नहीं |
| 409 | `conflict` | `request_in_progress`, `request_outcome_unknown`, `stream_replay_unavailable` | केवल `request_in_progress`, `Retry-After` के बाद |
| 413 | `invalid_request` | `too_large` | नहीं |
| 422 | `invalid_request` | `tool_refused`, `idempotency_conflict` | नहीं |
| 429 | `rate_limit` | `daily_quota_exceeded`, `user_concurrency`, `rate`, `concurrency`, `address`, `model_busy` | हाँ, `Retry-After` के बाद |
| 502, 503, 504 | `unavailable` | `model_error`, `model_unavailable`, `model_timeout`, `model_stalled`, `tool_failed`, `corpus`, `corpus_timeout` | हाँ, बैकऑफ़ के साथ |

कोई विफलता गिनी गई या नहीं, यह उसके संदेश में (`nothing was counted`, या `counted`) और `X-Tao-Quota-Remaining` में दिखता है। हर उत्तर के साथ `X-Request-Id` आता है: इसे लॉग करें, और हमें लिखते समय इसका उल्लेख करें।

## उपयोग, सीमाएँ और रिकॉर्ड

- `GET /v1/limits`: आपकी कुंजी, उसकी दर, क्या जारी है, कॉल का भुगतान कैसे होता है, और आपका कोटा (`user_quota`: `tier`, `limit`, `concurrency`, `own`, `used`, `in_flight`, `remaining`, `reset_at`)।
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD` (स्कोप `usage:read`): आपकी कुंजी के प्रोजेक्ट की कॉल, गिनी गई कॉल, विफलताएँ, अस्वीकृतियाँ और tokens, दिन, उत्पाद और एनवायरनमेंट के अनुसार। दोनों तिथियाँ डिफ़ॉल्ट रूप से आज की होती हैं, UTC में।
- `GET /v1/requests/{id}` (स्कोप `usage:read`): किसी एक अनुरोध का रिकॉर्ड — उसका उत्पाद, मॉडल, परिणाम (`succeeded`, `failed`, `cancelled`, `unknown`, `released`), वह गिना गया या नहीं, और उसके tokens — सात दिनों तक, उसके संगठन में उसके मालिक की कुंजियों के लिए।
- `GET /v1`, बिना कुंजी के: सेवा का विवरण — उसके उत्पाद, मॉडल, कोटा के स्तर और इस गाइड का पता।

## अच्छे तरीके

- कुंजियाँ अपने सर्वर पर रखें। हर सेवा या एनवायरनमेंट के लिए एक कुंजी इस्तेमाल करें, ताकि आप बाकियों को रोके बिना किसी एक को निरस्त कर सकें।
- POST को दोबारा भेजते समय वही `Idempotency-Key` भेजें: तब दोबारा भेजा गया अनुरोध न दो बार चलता है, न दो बार गिना जाता है।
- केवल वही दोबारा भेजें जो बाद में सफल हो सकता है — `429` और `5xx` — उसके दिए `Retry-After` के बाद, या एक्सपोनेंशियल बैकऑफ़ और थोड़े जिटर के साथ। `400`, `401`, `403` या `422` को दोबारा न भेजें।
- `X-Tao-Quota-Remaining` पर नज़र रखें, और टूल लूप छोटे रखें: हर राउंड एक अनुरोध है।
- लंबे उत्तरों को स्ट्रीम करें, ताकि आपके उपयोगकर्ता उन्हें आते-आते देख सकें।
- `unknown` परिणाम को गिना हुआ मानें: वह गिना गया था।
- उत्तर जिन अंशों पर आधारित है, उन्हें उद्धृत करें: `data.citations` और `passage_id` बताते हैं कि हर अंश कहाँ है।

## डेटा और गोपनीयता

- हर अनुरोध के लिए सात दिनों तक रखा जाता है: उसका उत्पाद, मॉडल, परिणाम, वह गिना गया या नहीं, और उसके tokens। कोई प्रॉम्प्ट या उत्तर नहीं रखा जाता, सिवाय idempotent अनुरोध के उत्तर के, जो उसके दोहराव का उत्तर देने के लिए एक दिन तक रखा जाता है।
- बातचीत के संदेश उत्तर पाने के लिए एक निजी गेटवे के ज़रिए मॉडल प्रदाता को भेजे जाते हैं। उनके साथ आपका और कुछ नहीं जाता: न कोई कुंजी, न कुकी, न हेडर।
- उत्तर शास्त्रीय ग्रंथों के बारे में शोध सामग्री हैं, चिकित्सीय सलाह नहीं।

## सहायता

हमें लिखते समय कॉल का `X-Request-Id`, और अपनी खाता आईडी और संगठन आईडी दें — दोनों कंसोल में दिखाई देती हैं। कंसोल आपका कोटा, आपके हाल के अनुरोध और दिन के अनुसार आपका उपयोग भी दिखाता है।
