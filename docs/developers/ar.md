# TaoChronos API · دليل المطوّرين

تمنح واجهة TaoChronos البرمجية على `https://api.impf.ai` برامجك ثلاثة أمور: **Tao-R1**، وهو نموذج استدلال لنصوص الطب الصيني الكلاسيكية بصيغة Chat Completions المتوافقة مع OpenAI؛ و**البحث عن الأدلة** في المدوّنة الكاملة للنصوص الكلاسيكية؛ و**التحقق من الاقتباسات**، الذي يتأكد من أن الاقتباس موجود حيث يُقال إنه موجود. وتأتي كل إجابة بالأدلة مصحوبةً بالمقاطع التي تستند إليها.

يتناول هذا الدليل الحصول على مفتاح، وإجراء الاستدعاءات، والحصة اليومية والحدود، والأخطاء، والممارسات الجيدة. وتقع كل المسارات أدناه تحت العنوان الأساسي `https://api.impf.ai/v1`.

## البدء في خمس دقائق

1. سجّل في [console.impf.ai](https://console.impf.ai) بعنوان بريدك الإلكتروني: سيُرسَل إليه رمز. ويمكنك بعد ذلك إضافة مفتاح مرور أو كلمة مرور.
2. افتح **مفاتيح API** وأنشئ مفتاحًا: سمِّه، واختر **الاختبار** أو **الإنتاج**، وأبقِ الصلاحيات التي تحتاج إليها. يتطلب مفتاح الإنتاج تأكيدًا بمفتاح المرور. ولا يُعرض المفتاح إلا **مرة واحدة**: انسخه حينها.
3. احفظ المفتاح على خادمك، في متغير بيئة مثلًا.
4. أجرِ استدعاءك الأول.
5. اطّلع على ما تبقّى من حصة اليوم.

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

> لا ترسل الواجهة ترويسات CORS، لذا لا تستطيع صفحة ويب استدعاءها. استدعِها من خادمك، ولا تضع مفتاحًا أبدًا في صفحة ويب أو في حزمة تطبيق أو في مستودع.

## المفاتيح والمصادقة

يحمل كل استدعاء مفتاحًا في الترويسة `Authorization`: `Authorization: Bearer tao_live_…`.

- يبدو المفتاح هكذا: `tao_live_…` أو `tao_test_…`. وكلاهما يستهلك حصتك اليومية؛ فالبيئة تسمية لاستخدامك الخاص، ولا يستهلك الرصيدَ إلا مفتاحُ الإنتاج، حيث تُدفع الاستدعاءات بالرصيد.
- ينتمي المفتاح إلى مشروع في مؤسستك، وإليك أنت، **مالكه**: فاستدعاءاته تُحتسب من حصتك. ولا يزيدها مفتاح آخر.
- الأحرف السبعة الأخيرة من المفتاح مجموع اختباري: يُرفض فورًا المفتاح الذي كُتب خطأً أو اقتُطع (`401 invalid_key`).
- أبطِل المفتاح من وحدة التحكم (يتطلب مفتاح الإنتاج تأكيدًا بمفتاح المرور). ويُرفض المفتاح المُبطَل فورًا (`401 revoked_key`).

تُختار صلاحيات المفتاح عند إنشائه:

| الصلاحية | تسمح بـ |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage` و`GET /v1/requests/{id}` |

يُرفض الاستدعاء الذي يتجاوز صلاحيات مفتاحه (`403 scope`).

## البدء السريع

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python، باستخدام OpenAI SDK

يقبل أي عميل لـ Chat Completions هذه الواجهةَ عنوانًا أساسيًا له.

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

### Python، بالبث المتدفق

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

### JavaScript أو TypeScript (على Node 18 أو أحدث، وDeno، وWorkers)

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

### Python، بالمكتبة القياسية وحدها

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

## إكمالات المحادثة

`POST /v1/chat/completions` (الصلاحية `chat:completions`): محادثة النموذج بصيغة Chat Completions. تقبل الواجهة مجموعة جزئية موثّقة من هذه الصيغة وتقرؤها بصرامة: يُرفض كل حقل لا تقبله (`400 unsupported_field`)، ولا يُتجاهل بصمت أبدًا.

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

| الحقل | القيم | ملاحظات |
|---|---|---|
| `model` | `Tao-R1` | يسرد `GET /v1/models` النماذج التي يحق لمفتاحك استدعاؤها |
| `messages` | من 1 إلى 64 | الأدوار `system` و`user` و`assistant` و`tool`؛ نص، أو أجزاء نصية (`{"type": "text", "text": …}`)؛ دون صور |
| `max_tokens` أو `max_completion_tokens` | من 1 إلى 8,192 | القيمة 4,096 إن لم يُحدَّد أيٌّ منهما؛ ويُحتسب استدلال Tao-R1 ضمنها |
| `temperature` | من 0 إلى 1 | القيمة 0 هي الأقل عشوائية |
| `top_p` | أكبر من 0 وحتى 1 | |
| `stop` | من 1 إلى 4 نصوص | |
| `stream`، `stream_options.include_usage` | | أحداث يرسلها الخادم (SSE)؛ ويأتي الاستخدام في الحدث الأخير عند طلبه |
| `tools` (من 1 إلى 32 دالة)، `tool_choice` | | يشغّل برنامجك الأدوات ويعيد إرسال نتائجها |
| `n` | 1 | إجابة واحدة لكل طلب |

الإجابة كائن `chat.completion` (أو أحداث `chat.completion.chunk` عند البث المتدفق) فيه `"model": "Tao-R1"`، وقيمة `"id"` فيه هي معرّف طلبك، وهي نفسها قيمة الترويسة `X-Request-Id`. ولا يحمل إلا حقول البروتوكول — الدور والمحتوى واستدعاءات الأدوات والاستدلال وسبب الانتهاء والاستخدام — لذا يمكن إعادة رسالته كما وصلت تمامًا.

**الاستدلال.** يستدل Tao-R1 قبل أن يجيب. ويأتي استدلاله في `reasoning_details` ضمن رسالة المساعد (بصيغ تحمل أسماء `Tao-…`). وفي حلقة الأدوات، أعِد رسالة المساعد مع `reasoning_details` الخاصة بها في الدور التالي.

**البث المتدفق.** البث سلسلة من أحداث `data:` تنتهي بـ `data: [DONE]`. والبث الذي يفشل بعد أن يبدأ ينتهي بحدث `{"error": {…}}`.

### استدعاءات الأدوات

قد يطلب النموذج من برنامجك تشغيل أداة؛ فيشغّلها برنامجك ويعيد إرسال النتيجة. كل جولة طلب واحد، وتُحتسب كل جولة مرة واحدة: فالسؤال والبحث والإجابة النهائية ثلاثة طلبات.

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

## النماذج

يسرد `GET /v1/models` (الصلاحية `models:read`) النماذج التي يحق لمفتاحك استدعاؤها. ولا يُحتسب منه شيء من حصتك.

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

## البحث عن الأدلة

يبحث `POST /v1/evidence/search` (الصلاحية `evidence:search`) في المدوّنة الكاملة للنصوص الكلاسيكية، ويجيب بالمقاطع التي عثر عليها.

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| الحقل | القيم | ملاحظات |
|---|---|---|
| `query` | نص، من 1 إلى 500 حرف | سؤال أو مصطلحات أو عبارة |
| `k` | من 1 إلى 50، والافتراضي 10 | عدد المقاطع |
| `after`، `before` | سنوات، من −5000 إلى 5000 | المقاطع المؤرَّخة ضمن هذه الفترة فقط |
| `books` | من 1 إلى 20 عنوانًا | هذه المؤلفات فقط |

## التحقق من الاقتباسات

يبحث `POST /v1/citations/verify` (الصلاحية `citations:verify`) عن الاقتباس حرفيًا، ثم بعد توحيد الحروف البديلة، ويبيّن موضعه.

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

طول `quote` من 1 إلى 2,000 حرف؛ و`passage_id` اختياري، ويحدّد الموضع الذي يُقال إن الاقتباس موجود فيه.

يجيب البحث والتحقق بالشكل نفسه:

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

`data.result` هي النتيجة الخاصة بأداة المدوّنة، ويتبع شكلها الأداة. و`data.text` هي النتيجة نفسها مضغوطةً لنموذج لغوي، إن أردت أن تمرّرها إلى نموذج.

## الحصة اليومية

لكل شخص مسجَّل حصة يومية واحدة، تتشاركها المحادثة والبحث عن الأدلة والتحقق من الاقتباسات، أيًّا كان المفتاح أو المشروع أو المؤسسة أو النموذج الذي تأتي عبره الاستدعاءات:

| المستوى | في اليوم | في آنٍ واحد |
|---|---|---|
| قياسي (الجميع) | 5 | 1 |
| VIP الفائق (يحدّدهم مسؤولو الخدمة) | 1,000 | 4 |

تتجدد الحصة عند **00:00 UTC** (08:00 بتوقيت سنغافورة). ويخبرك `GET /v1/limits` بمستواك.

هذه هي القيم الافتراضية. ويمكن لمسؤولي الخدمة تغيير القيمتين الخاصتين بأي مستوى، أو تعيين قيم خاصة لحساب ما بدلًا من قيم مستواه: يخبرك `GET /v1` بالقيم السارية لكل مستوى، ويخبرك `GET /v1/limits` بقيمك (`own`، إذا كانت لحسابك قيم خاصة به).

- **يُحتسب:** الطلب المقبول والمُرسَل إلى الخدمة، سواء أجابت أم فشل أم نفد وقته أم غادرت قبل انتهائه؛ وكل طلب قد يكون نُفِّذ (اتصال انقطع أثناءه، أو أداة فشلت أثناء تشغيلها).
- **لا يُحتسب:** الطلب المرفوض قبل تنفيذه (بسبب جسمه أو صلاحيته أو أحد الحدود)؛ والتكرار الذي يُجاب عنه من إجابة سابقة (`Idempotency-Key`)؛ والطلب الذي تقول الخدمة إنها رفضته دون تنفيذه — وعندئذ تقول الإجابة `nothing was counted`.

تحمل كل إجابة عن طلب محتسب ما تبقّى من الحصة:

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` هو موعد 00:00 UTC التالي بثواني Unix. وعند نفاد الحصة تأتي الإجابة `429 daily_quota_exceeded`، مع ترويسة `Retry-After` تمتد حتى منتصف الليل بتوقيت UTC.

## الحدود

| الحد | القيمة | الرفض |
|---|---|---|
| الاستدعاءات لكل مفتاح | 60 في الدقيقة | `429 rate` |
| الطلبات الجارية لكل مفتاح | 2 | `429 concurrency` |
| الطلبات الجارية لكل مؤسسة | 4 | `429 concurrency` |
| الطلبات الجارية لكل شخص | 1 (VIP الفائق: 4) | `429 user_concurrency` |
| الاستدعاءات لكل شخص في اليوم | 5 (VIP الفائق: 1,000) | `429 daily_quota_exceeded` |
| جسم الطلب | 64 KiB | `413 too_large` |

القيمتان الخاصتان بكل شخص في الجدول أعلاه هما القيمتان الافتراضيتان: يخبرك `GET /v1/limits` بقيمتيك.

تحمل كل استجابة `429` الترويسة `Retry-After`، بالثواني.

## تكرار الطلب بأمان

أرسل مع طلب POST ترويسة `Idempotency-Key` من 1 إلى 255 حرفًا مرئيًا. فالقيمة نفسها مع الطلب نفسه، خلال يوم واحد، في المشروع والبيئة نفسيهما، يُجاب عنها بالإجابة الأولى (`Idempotent-Replayed: true`) وتُحتسب مرة واحدة، أيًّا كان مفتاح API الذي يرسلها.

| الحالة | الإجابة |
|---|---|
| طلب آخر بالقيمة نفسها | `422 idempotency_conflict` |
| الطلب الأول لا يزال قيد التنفيذ | `409 request_in_progress`، مع `Retry-After: 1` |
| انتهى الطلب الأول دون نتيجة معروفة | `409 request_outcome_unknown`: لا يُنفَّذ مرة أخرى |
| كان الطلب الأول بثًا متدفقًا | `409 stream_replay_unavailable`: البث لا يُحفظ ولا يُنفَّذ مرة أخرى |
| رُفض الطلب الأول قبل تنفيذه | يُنفَّذ التكرار |

استخدم قيمة جديدة لكل طلب جديد، والقيمة نفسها عند إعادة محاولة الطلب نفسه.

## الأخطاء

الخطأ كائن JSON يحمل معرّف الطلب وكائن `error`:

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| رمز الحالة | `type` | بعض قيم `code` | إعادة المحاولة؟ |
|---|---|---|---|
| 400 | `invalid_request` | `json`، `field`، `unsupported_field`، `unsupported_content`، `type`، `length`، `range`، `value`، `idempotency_key` | لا: صحّح الطلب |
| 401 | `authentication` | `missing_key`، `invalid_key`، `revoked_key`، `expired_key` | لا: صحّح المفتاح |
| 402 | `insufficient_credits` | `credits`، `project_limit` | بعد إضافة رصيد |
| 403 | `permission` | `scope`، `user_binding_required`، `member_suspended`، `user_suspended`، `model_access` | لا |
| 404 | `not_found` | `model_not_found`، `request`، `path` | لا |
| 409 | `conflict` | `request_in_progress`، `request_outcome_unknown`، `stream_replay_unavailable` | `request_in_progress` فقط، بعد `Retry-After` |
| 413 | `invalid_request` | `too_large` | لا |
| 422 | `invalid_request` | `tool_refused`، `idempotency_conflict` | لا |
| 429 | `rate_limit` | `daily_quota_exceeded`، `user_concurrency`، `rate`، `concurrency`، `address`، `model_busy` | نعم، بعد `Retry-After` |
| 502، 503، 504 | `unavailable` | `model_error`، `model_unavailable`، `model_timeout`، `model_stalled`، `tool_failed`، `corpus`، `corpus_timeout` | نعم، مع تراجع تدريجي (backoff) |

تجد في رسالة الفشل ما إذا كان قد احتُسب (`nothing was counted` أو `counted`)، وكذلك في `X-Tao-Quota-Remaining`. وتحمل كل إجابة `X-Request-Id`: سجّله، واذكره عند مراسلتنا.

## الاستخدام والحدود والسجلات

- `GET /v1/limits`: مفتاحك، ومعدّله، وما هو قيد التنفيذ، وطريقة دفع الاستدعاءات، وحصتك (`user_quota`: `tier`، `limit`، `concurrency`، `own`، `used`، `in_flight`، `remaining`، `reset_at`).
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD` (الصلاحية `usage:read`): استدعاءات مشروع مفتاحك، والاستدعاءات المحتسبة، والإخفاقات، والطلبات المرفوضة، وtokens، مقسّمةً حسب اليوم والمنتج والبيئة. والتاريخان كلاهما افتراضيًا اليوم، بتوقيت UTC.
- `GET /v1/requests/{id}` (الصلاحية `usage:read`): سجل طلب واحد — منتجه، ونموذجه، ونتيجته (`succeeded`، `failed`، `cancelled`، `unknown`، `released`)، وما إذا كان قد احتُسب، وtokens الخاصة به — لمدة سبعة أيام، ولمفاتيح مالكه في مؤسسته.
- `GET /v1`، دون مفتاح: وصف الخدمة — منتجاتها، ونماذجها، ومستويات الحصة، وعنوان هذا الدليل.

## الممارسات الجيدة

- احفظ المفاتيح على خادمك. واستخدم مفتاحًا واحدًا لكل خدمة أو بيئة، كي تتمكن من إبطال أحدها دون إيقاف البقية.
- عند إعادة محاولة طلب POST، أرسل `Idempotency-Key` نفسه: فلن تُنفَّذ إعادة المحاولة مرتين، ولن تُحتسب مرتين.
- لا تُعِد المحاولة إلا لما قد ينجح لاحقًا — `429` و`5xx` — بعد `Retry-After` الذي تعطيه الإجابة، أو بتراجع أُسّي مع قدر من العشوائية (jitter). ولا تُعِد محاولة `400` أو `401` أو `403` أو `422`.
- راقب `X-Tao-Quota-Remaining`، واجعل حلقات الأدوات قصيرة: فكل جولة طلب.
- استخدم البث المتدفق للإجابات الطويلة، كي يراها مستخدموك أثناء وصولها.
- اعتبر النتيجة `unknown` محتسبة: فقد احتُسبت فعلًا.
- اقتبس المقاطع التي تستند إليها الإجابة: يحدّد `data.citations` و`passage_id` موضع كل منها.

## البيانات والخصوصية

- يُحفظ عن كل طلب، لمدة سبعة أيام: منتجه، ونموذجه، ونتيجته، وما إذا كان قد احتُسب، وtokens الخاصة به. ولا تُحفظ أي مطالبة (prompt) ولا أي إجابة، باستثناء إجابة الطلب الذي يحمل مفتاح عدم التكرار، ليوم واحد، للإجابة عن تكراره.
- تُرسَل رسائل المحادثة، عبر بوابة خاصة، إلى مزوّد النموذج ليُجيب عنها. ولا يُرسَل معها شيء آخر يخصّك: لا مفتاح، ولا ملف Cookie، ولا ترويسة.
- الإجابات مادة بحثية عن النصوص الكلاسيكية، وليست نصيحة طبية.

## المساعدة

عند مراسلتنا، اذكر `X-Request-Id` الخاص بالاستدعاء، ومعرّف حسابك ومعرّف مؤسستك — وكلاهما معروض في وحدة التحكم. وتعرض وحدة التحكم أيضًا حصتك، وأحدث طلباتك، واستخدامك حسب اليوم.
