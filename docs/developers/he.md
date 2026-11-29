# TaoChronos API · מדריך למפתחים

ה־API של TaoChronos, בכתובת `https://api.impf.ai`, מעניק לתוכנות שלך שלושה דברים: **Tao-R1**, מודל היסק לכתבים הקלאסיים של הרפואה הסינית, בפורמט Chat Completions התואם ל־OpenAI; **חיפוש ראיות** בקורפוס המלא של הכתבים הקלאסיים; ו**אימות ציטוטים**, שבודק שציטוט אכן נמצא במקום שבו נטען שהוא נמצא. כל תשובת ראיות מגיעה עם הקטעים שעליהם היא נשענת.

המדריך הזה עוסק בקבלת מפתח, בביצוע קריאות, במכסה היומית ובמגבלות, בשגיאות ובשיטות עבודה מומלצות. כל הנתיבים שלהלן נמצאים תחת כתובת הבסיס `https://api.impf.ai/v1`.

## מתחילים בחמש דקות

1. נרשמים ב־[console.impf.ai](https://console.impf.ai) עם כתובת הדוא״ל: נשלח אליה קוד. אחר כך אפשר להוסיף מפתח גישה או סיסמה.
2. פותחים את **מפתחות API** ויוצרים מפתח: נותנים לו שם, בוחרים **בדיקה** או **ייצור**, ומשאירים את ההרשאות הנדרשות. מפתח ייצור דורש אישור עם מפתח הגישה. המפתח מוצג **פעם אחת בלבד**: יש להעתיק אותו מיד.
3. שומרים את המפתח בשרת, למשל במשתנה סביבה.
4. מבצעים את הקריאה הראשונה.
5. בודקים כמה נותר מהמכסה של היום.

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

> ה־API אינו שולח כותרות CORS, ולכן דף אינטרנט לא יכול לקרוא לו. יש לקרוא לו מהשרת, ולעולם לא לשים מפתח בדף אינטרנט, בחבילת אפליקציה או במאגר קוד.

## מפתחות ואימות

כל קריאה נושאת מפתח בכותרת `Authorization`: `Authorization: Bearer tao_live_…`.

- מפתח נראה כך: `tao_live_…` או `tao_test_…`. שניהם צורכים מהמכסה היומית שלך; הסביבה היא תווית לשימושך בלבד, ורק מפתח ייצור צורך קרדיטים, במקום שבו הקריאות משולמות בקרדיטים.
- מפתח שייך לפרויקט בארגון שלך, וגם לך, **הבעלים** שלו: הקריאות שלו נספרות במכסה שלך. מפתח נוסף אינו מגדיל אותה.
- שבעת התווים האחרונים של מפתח הם סכום ביקורת: מפתח שהוקלד בטעות או נקטע נדחה מיד (`401 invalid_key`).
- ביטול מפתח נעשה במסוף (מפתח ייצור דורש אישור עם מפתח הגישה). מפתח שבוטל נדחה מיד (`401 revoked_key`).

ההרשאות של מפתח נבחרות בעת יצירתו:

| הרשאה | מאפשרת |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage` ו־`GET /v1/requests/{id}` |

קריאה שחורגת מההרשאות של המפתח שלה נדחית (`403 scope`).

## התחלה מהירה

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python, עם OpenAI SDK

כל לקוח Chat Completions מקבל את ה־API ככתובת הבסיס שלו.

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

### Python, בהזרמה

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

### JavaScript או TypeScript (ב־Node 18 ומעלה, ב־Deno וב־Workers)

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

### Python, עם הספרייה הסטנדרטית בלבד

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

## השלמות שיחה

`POST /v1/chat/completions` (הרשאה `chat:completions`): השיחה עם המודל, בפורמט Chat Completions. ה־API מקבל תת־קבוצה מתועדת של הפורמט וקורא אותה בקפדנות: שדה שאינו נתמך נדחה (`400 unsupported_field`), ואף פעם לא מתעלמים ממנו בשקט.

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

| שדה | ערכים | הערות |
|---|---|---|
| `model` | `Tao-R1` | `GET /v1/models` מציג את המודלים שהמפתח שלך רשאי לקרוא להם |
| `messages` | 1 עד 64 | תפקידים `system`, `user`, `assistant`, `tool`; טקסט, או חלקי טקסט (`{"type": "text", "text": …}`); ללא תמונות |
| `max_tokens` או `max_completion_tokens` | 1 עד 8,192 | 4,096 כשאף אחד מהם לא צוין; ההיסק של Tao-R1 נספר במסגרת הזו |
| `temperature` | 0 עד 1 | 0 הוא האקראיות הנמוכה ביותר |
| `top_p` | מעל 0, עד 1 | |
| `stop` | 1 עד 4 טקסטים | |
| `stream`, `stream_options.include_usage` | | אירועים שנשלחים מהשרת (SSE); נתוני השימוש באירוע האחרון, כשמבקשים אותם |
| `tools` (1 עד 32 פונקציות), `tool_choice` | | התוכנה שלך מריצה את הכלים ושולחת בחזרה את התוצאות שלהם |
| `n` | 1 | תשובה אחת לכל בקשה |

התשובה היא אובייקט `chat.completion` (או, בהזרמה, אירועי `chat.completion.chunk`) עם `"model": "Tao-R1"`, ועם `"id"` שערכו מזהה הבקשה שלך, זהה לכותרת `X-Request-Id`. היא כוללת רק את שדות הפרוטוקול — תפקיד, תוכן, קריאות לכלים, היסק, סיבת סיום ושימוש — כך שאפשר להחזיר את ההודעה שבה בדיוק כפי שהגיעה.

**היסק.** Tao-R1 מבצע היסק לפני שהוא עונה. ההיסק שלו מגיע ב־`reasoning_details` שבהודעת העוזר (בפורמטים ששמם `Tao-…`). בלולאת כלים, יש להחזיר את הודעת העוזר עם ה־`reasoning_details` שלה בסבב הבא.

**הזרמה.** הזרמה היא סדרה של אירועי `data:` שמסתיימת ב־`data: [DONE]`. הזרמה שנכשלת אחרי שהתחילה מסתיימת באירוע `{"error": {…}}`.

### קריאות לכלים

המודל עשוי לבקש מהתוכנה שלך להריץ כלי; התוכנה מריצה אותו ושולחת בחזרה את התוצאה. כל מחזור הוא בקשה אחת, וכל מחזור נספר פעם אחת: שאלה, חיפוש והתשובה הסופית הם שלוש בקשות.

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

## מודלים

`GET /v1/models` (הרשאה `models:read`) מציג את המודלים שהמפתח שלך רשאי לקרוא להם. הוא אינו נספר במכסה.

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

## חיפוש ראיות

`POST /v1/evidence/search` (הרשאה `evidence:search`) מחפש בקורפוס המלא של הכתבים הקלאסיים ועונה עם הקטעים שמצא.

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| שדה | ערכים | הערות |
|---|---|---|
| `query` | טקסט, 1 עד 500 תווים | שאלה, מונחים או ביטוי |
| `k` | 1 עד 50, ברירת מחדל 10 | כמה קטעים |
| `after`, `before` | שנים, −5000 עד 5000 | רק קטעים שמתוארכים בטווח |
| `books` | 1 עד 20 כותרים | רק החיבורים האלה |

## אימות ציטוטים

`POST /v1/citations/verify` (הרשאה `citations:verify`) מחפש ציטוט מילה במילה, ואחר כך גם לאחר נרמול של צורות תווים חלופיות, ומציין היכן הוא נמצא.

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

`quote` הוא באורך 1 עד 2,000 תווים; `passage_id` הוא אופציונלי ומציין היכן נטען שהציטוט נמצא.

חיפוש ואימות עונים באותה צורה:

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

`data.result` היא התוצאה של כלי הקורפוס עצמו, והמבנה שלה תלוי בכלי. `data.text` היא אותה תוצאה בצורה דחוסה עבור מודל שפה, למקרה שרוצים להעביר אותה למודל כזה.

## המכסה היומית

לכל אדם רשום יש מכסה יומית אחת, שמשותפת לשיחה, לחיפוש ראיות ולאימות ציטוטים, לא משנה דרך איזה מהמפתחות, הפרויקטים, הארגונים או המודלים שלו מגיעות הקריאות:

| רמה | ביום | בו־זמנית |
|---|---|---|
| סטנדרטית (כולם) | 5 | 1 |
| סופר VIP (לפי קביעת מנהלי השירות) | 1,000 | 4 |

המכסה מתחדשת ב־**00:00 UTC** (08:00 בשעון סינגפור). `GET /v1/limits` מציין את הרמה שלך.

אלה ערכי ברירת המחדל. מנהלי השירות יכולים לשנות את שני הערכים של רמה, או לתת לחשבון ערכים משלו במקום אלה של הרמה שלו: `GET /v1` מציין את הערכים שבתוקף לכל רמה, ו־`GET /v1/limits` את שלך (`own`, כשלחשבון שלך יש ערכים משלו).

- **נספר במכסה:** בקשה שהתקבלה ונשלחה לשירות, בין שהיא נענית, נכשלת או חורגת מהזמן, ובין שעוזבים לפני שהיא מסתיימת; וכל בקשה שאולי רצה (חיבור שנכשל באמצעה, כלי שנכשל בזמן ריצתו).
- **לא נספר במכסה:** בקשה שנדחתה לפני שרצה (בגלל גוף הבקשה, ההרשאה או מגבלה); חזרה שנענתה מתשובה קודמת (`Idempotency-Key`); בקשה שהשירות מודיע שדחה בלי להריץ אותה — ואז כתוב בתשובה `nothing was counted`.

כל תשובה לבקשה שנספרה מציינת כמה נותר:

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` הוא מועד ה־00:00 UTC הבא, בשניות Unix. כשהמכסה נוצלה, התשובה היא `429 daily_quota_exceeded`, עם כותרת `Retry-After` שנמשכת עד חצות UTC.

## מגבלות

| מגבלה | ערך | דחייה |
|---|---|---|
| קריאות לכל מפתח | 60 בדקה | `429 rate` |
| בקשות בביצוע לכל מפתח | 2 | `429 concurrency` |
| בקשות בביצוע לכל ארגון | 4 | `429 concurrency` |
| בקשות בביצוע לכל אדם | 1 (סופר VIP: 4) | `429 user_concurrency` |
| קריאות לכל אדם ביום | 5 (סופר VIP: 1,000) | `429 daily_quota_exceeded` |
| גוף הבקשה | 64 KiB | `413 too_large` |

שני הערכים לכל אדם בטבלה שלמעלה הם ערכי ברירת המחדל: `GET /v1/limits` מציין את שלך.

כל `429` כולל `Retry-After`, בשניות.

## חזרה בטוחה על בקשה

עם בקשת POST שולחים כותרת `Idempotency-Key` באורך 1 עד 255 תווים גלויים. אותו ערך עם אותה בקשה, בתוך יום, באותו פרויקט ובאותה סביבה, נענה בתשובה הראשונה (`Idempotent-Replayed: true`) ונספר פעם אחת, לא משנה איזה ממפתחות ה־API שלך שולח אותו.

| מקרה | תשובה |
|---|---|
| בקשה אחרת עם אותו ערך | `422 idempotency_conflict` |
| הבקשה הראשונה עדיין רצה | `409 request_in_progress`, עם `Retry-After: 1` |
| הבקשה הראשונה הסתיימה בלי תוצאה ידועה | `409 request_outcome_unknown`: היא לא מורצת שוב |
| הבקשה הראשונה הייתה הזרמה | `409 stream_replay_unavailable`: הזרמה לא נשמרת ולא מורצת שוב |
| הבקשה הראשונה נדחתה לפני שרצה | החזרה מורצת |

לכל בקשה חדשה משתמשים בערך חדש, ובאותו ערך כשמנסים שוב את אותה בקשה.

## שגיאות

שגיאה היא JSON עם מזהה הבקשה ואובייקט `error`:

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| סטטוס | `type` | חלק מערכי `code` | לנסות שוב? |
|---|---|---|---|
| 400 | `invalid_request` | `json`, `field`, `unsupported_field`, `unsupported_content`, `type`, `length`, `range`, `value`, `idempotency_key` | לא: יש לתקן את הבקשה |
| 401 | `authentication` | `missing_key`, `invalid_key`, `revoked_key`, `expired_key` | לא: יש לתקן את המפתח |
| 402 | `insufficient_credits` | `credits`, `project_limit` | אחרי הוספת קרדיטים |
| 403 | `permission` | `scope`, `user_binding_required`, `member_suspended`, `user_suspended`, `model_access` | לא |
| 404 | `not_found` | `model_not_found`, `request`, `path` | לא |
| 409 | `conflict` | `request_in_progress`, `request_outcome_unknown`, `stream_replay_unavailable` | רק `request_in_progress`, אחרי `Retry-After` |
| 413 | `invalid_request` | `too_large` | לא |
| 422 | `invalid_request` | `tool_refused`, `idempotency_conflict` | לא |
| 429 | `rate_limit` | `daily_quota_exceeded`, `user_concurrency`, `rate`, `concurrency`, `address`, `model_busy` | כן, אחרי `Retry-After` |
| 502, 503, 504 | `unavailable` | `model_error`, `model_unavailable`, `model_timeout`, `model_stalled`, `tool_failed`, `corpus`, `corpus_timeout` | כן, עם המתנה הולכת וגדלה (backoff) |

אם כשל נספר במכסה, הדבר מצוין בהודעה שלו (`nothing was counted` או `counted`) וב־`X-Tao-Quota-Remaining`. כל תשובה כוללת `X-Request-Id`: כדאי לתעד אותו ביומן, ולציין אותו כשפונים אלינו.

## שימוש, מגבלות ורשומות

- `GET /v1/limits`: המפתח שלך, הקצב שלו, מה נמצא בביצוע, איך הקריאות משולמות, והמכסה שלך (`user_quota`: `tier`, `limit`, `concurrency`, `own`, `used`, `in_flight`, `remaining`, `reset_at`).
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD` (הרשאה `usage:read`): הקריאות של הפרויקט של המפתח שלך, הקריאות שנספרו, הכשלים, הדחיות וה־tokens, לפי יום, מוצר וסביבה. ברירת המחדל לשני התאריכים היא היום, לפי UTC.
- `GET /v1/requests/{id}` (הרשאה `usage:read`): הרשומה של בקשה אחת — המוצר, המודל, התוצאה (`succeeded`, `failed`, `cancelled`, `unknown`, `released`), אם נספרה, וה־tokens שלה — למשך שבעה ימים, למפתחות של הבעלים שלה בארגון שלה.
- `GET /v1`, בלי מפתח: תיאור השירות — המוצרים, המודלים, רמות המכסה והכתובת של המדריך הזה.

## שיטות עבודה מומלצות

- שומרים מפתחות בשרת. משתמשים במפתח אחד לכל שירות או סביבה, כדי שאפשר יהיה לבטל אחד בלי לעצור את האחרים.
- כשמנסים שוב בקשת POST, שולחים את אותו `Idempotency-Key`: כך ניסיון חוזר לעולם לא ירוץ פעמיים ולא ייספר פעמיים.
- מנסים שוב רק את מה שעשוי להצליח בהמשך — `429` ו־`5xx` — אחרי ה־`Retry-After` שבתשובה, או בהמתנה מעריכית עם מעט אקראיות (jitter). לא מנסים שוב `400`, `401`, `403` או `422`.
- עוקבים אחרי `X-Tao-Quota-Remaining`, ושומרים על לולאות כלים קצרות: כל מחזור הוא בקשה.
- מזרימים תשובות ארוכות, כדי שהמשתמשים שלך יראו אותן תוך כדי שהן מגיעות.
- מתייחסים לתוצאה `unknown` כאל בקשה שנספרה: היא אכן נספרה.
- מצטטים את הקטעים שהתשובה נשענת עליהם: `data.citations` ו־`passage_id` מציינים היכן נמצא כל אחד מהם.

## נתונים ופרטיות

- לכל בקשה נשמרים, למשך שבעה ימים: המוצר, המודל, התוצאה, אם נספרה, וה־tokens שלה. שום הנחיה (prompt) ושום תשובה אינן נשמרות, מלבד התשובה לבקשה אידמפוטנטית, ליום אחד, כדי לענות על החזרה עליה.
- הודעות השיחה נשלחות, דרך שער פרטי, לספק המודל כדי לקבל תשובה. שום דבר אחר שלך לא נשלח איתן: לא מפתח, לא Cookie ולא כותרת.
- התשובות הן חומר מחקרי על הכתבים הקלאסיים, לא ייעוץ רפואי.

## עזרה

כשפונים אלינו, יש לציין את ה־`X-Request-Id` של הקריאה, ואת מזהה החשבון ומזהה הארגון שלך — שניהם מוצגים במסוף. המסוף מציג גם את המכסה שלך, את הבקשות האחרונות שלך ואת השימוש שלך לפי יום.
