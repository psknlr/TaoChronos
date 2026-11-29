# TaoChronos API · Руководство для разработчиков

TaoChronos API по адресу `https://api.impf.ai` даёт вашим программам три возможности: **Tao-R1** — рассуждающую модель для классических текстов китайской медицины в OpenAI-совместимом формате Chat Completions; **поиск доказательств** по полному корпусу классических текстов; и **проверку цитат**, которая устанавливает, действительно ли цитата стоит там, где на неё ссылаются. Каждый ответ с доказательствами сопровождается фрагментами, на которые он опирается.

В этом руководстве описано, как получить ключ и выполнять вызовы, а также ежедневная квота и ограничения, ошибки и рекомендуемые приёмы. Все пути ниже указаны относительно базового URL `https://api.impf.ai/v1`.

## Начало работы за пять минут

1. Зарегистрируйтесь на [console.impf.ai](https://console.impf.ai) по адресу электронной почты: на него придёт код. Ключ доступа или пароль можно добавить позже.
2. Откройте **API-ключи** и создайте ключ: задайте название, выберите среду (**Тестовая** или **Рабочая**) и оставьте нужные разрешения. Для рабочего ключа потребуется подтверждение ключом доступа. Ключ показывается **один раз**: сразу скопируйте его.
3. Храните ключ на своём сервере, например в переменной окружения.
4. Выполните первый вызов.
5. Посмотрите, сколько осталось от сегодняшней квоты.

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

> API не отправляет заголовки CORS, поэтому веб-страница не может его вызывать. Вызывайте API со своего сервера и никогда не помещайте ключ в веб-страницу, сборку приложения или репозиторий.

## Ключи и аутентификация

Каждый вызов передаёт ключ в заголовке `Authorization`: `Authorization: Bearer tao_live_…`.

- Ключ выглядит как `tao_live_…` или `tao_test_…`. Оба расходуют вашу ежедневную квоту; среда — лишь метка для вашего собственного удобства, и только рабочий ключ расходует кредиты там, где вызовы оплачиваются кредитами.
- Ключ принадлежит проекту вашей организации и вам — его **владельцу**: его вызовы расходуют вашу квоту. Ещё один ключ её не увеличивает.
- Последние семь символов ключа — контрольная сумма: ключ с опечаткой или обрезанный ключ сразу отклоняется (`401 invalid_key`).
- Отозвать ключ можно в консоли (для рабочего ключа — с подтверждением ключом доступа). Отозванный ключ сразу отклоняется (`401 revoked_key`).

Разрешения ключа выбираются при его создании:

| Разрешение | Позволяет |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage` и `GET /v1/requests/{id}` |

Вызов за пределами разрешений ключа отклоняется (`403 scope`).

## Быстрый старт

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python с OpenAI SDK

Любой клиент Chat Completions принимает этот API как базовый URL.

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

### Python, потоковый режим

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

### JavaScript или TypeScript (Node 18+, Deno, Workers)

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

### Python, только стандартная библиотека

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

`POST /v1/chat/completions` (разрешение `chat:completions`): чат с моделью в формате Chat Completions. API принимает документированное подмножество формата и читает его строго: неподдерживаемое поле отклоняется (`400 unsupported_field`), а не игнорируется молча.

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

| Поле | Значения | Примечания |
|---|---|---|
| `model` | `Tao-R1` | `GET /v1/models` перечисляет модели, которые может вызывать ваш ключ |
| `messages` | от 1 до 64 | роли `system`, `user`, `assistant`, `tool`; текст или текстовые части (`{"type": "text", "text": …}`); без изображений |
| `max_tokens` или `max_completion_tokens` | от 1 до 8 192 | 4 096, если не задано ни то, ни другое; рассуждения Tao-R1 входят в этот лимит |
| `temperature` | от 0 до 1 | 0 — минимальная случайность |
| `top_p` | больше 0, не более 1 | |
| `stop` | от 1 до 4 строк | |
| `stream`, `stream_options.include_usage` | | server-sent events; по запросу — данные об использовании в последнем событии |
| `tools` (от 1 до 32 функций), `tool_choice` | | инструменты выполняет ваша программа и отправляет обратно их результаты |
| `n` | 1 | один ответ на запрос |

Ответ — объект `chat.completion` (в потоковом режиме — события `chat.completion.chunk`) с `"model": "Tao-R1"` и `"id"`, равным ID вашего запроса, — тем же, что в заголовке `X-Request-Id`. Он содержит только поля протокола — роль, содержимое, вызовы инструментов, рассуждения, причину завершения и использование, — поэтому его сообщение можно вернуть в точности таким, каким оно пришло.

**Рассуждения.** Tao-R1 рассуждает, прежде чем ответить. Его рассуждения передаются в `reasoning_details` сообщения ассистента (форматы с именами `Tao-…`). В цикле вызова инструментов возвращайте сообщение ассистента вместе с его `reasoning_details` на следующем шаге.

**Потоки.** Поток — это последовательность событий `data:`, которая заканчивается `data: [DONE]`. Поток, который сбоит уже после начала, завершается событием `{"error": {…}}`.

### Вызовы инструментов

Модель может попросить вашу программу выполнить инструмент; программа выполняет его и отправляет результат обратно. Каждый раунд — это один запрос, и каждый засчитывается один раз: вопрос, поиск и итоговый ответ — это три запроса.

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

## Модели

`GET /v1/models` (разрешение `models:read`) перечисляет модели, которые может вызывать ваш ключ. Этот вызов не расходует квоту.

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

## Поиск доказательств

`POST /v1/evidence/search` (разрешение `evidence:search`) ищет по полному корпусу классических текстов и отвечает найденными фрагментами.

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| Поле | Значения | Примечания |
|---|---|---|
| `query` | текст, от 1 до 500 символов | вопрос, термины или фраза |
| `k` | от 1 до 50, по умолчанию 10 | сколько фрагментов вернуть |
| `after`, `before` | годы, от −5000 до 5000 | только фрагменты, датированные этим промежутком |
| `books` | от 1 до 20 названий | только эти сочинения |

## Проверка цитат

`POST /v1/citations/verify` (разрешение `citations:verify`) ищет цитату дословно, затем — после приведения вариантных форм знаков, и сообщает, где она находится.

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

`quote` — от 1 до 2 000 символов; `passage_id` необязателен и указывает, где цитата должна находиться.

Поиск и проверка отвечают в одинаковом формате:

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

`data.result` — собственный результат инструмента корпуса; его структура зависит от инструмента. `data.text` — тот же результат в сжатом виде для языковой модели, если вы захотите передать его ей.

## Ежедневная квота

У каждого зарегистрированного человека одна ежедневная квота, общая для чата, поиска доказательств и проверки цитат, — через какие бы его ключи, проекты, организации или модели ни шли вызовы:

| Уровень | В день | Одновременно |
|---|---|---|
| Стандартный (все) | 5 | 1 |
| Супер-VIP (назначают администраторы сервиса) | 1 000 | 4 |

Квота обновляется в **00:00 UTC** (08:00 по сингапурскому времени). `GET /v1/limits` сообщает ваш уровень.

Это значения по умолчанию. Администраторы сервиса могут изменить оба значения уровня или задать аккаунту собственные значения вместо значений его уровня: `GET /v1` сообщает действующие значения каждого уровня, а `GET /v1/limits` — ваши (`own`, если у вашего аккаунта есть собственные значения).

- **Засчитывается:** запрос, принятый и отправленный сервису, — получил ли он ответ, завершился ли ошибкой, истекло ли время или вы ушли до его конца; а также любой запрос, который мог выполниться (во время него оборвалось соединение, инструмент сбоил во время работы).
- **Не засчитывается:** запрос, отклонённый до выполнения (из-за тела запроса, разрешения или ограничения); повтор, на который дан прежний ответ (`Idempotency-Key`); запрос, который, по сообщению сервиса, отклонён без выполнения, — тогда в ответе указано `nothing was counted`.

Каждый ответ на засчитанный запрос сообщает остаток:

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` — ближайшие 00:00 UTC в секундах Unix. Исчерпанная квота даёт `429 daily_quota_exceeded` с заголовком `Retry-After`, отсчитывающим время до полуночи UTC.

## Ограничения

| Ограничение | Значение | Отказ |
|---|---|---|
| вызовов на ключ | 60 в минуту | `429 rate` |
| одновременных на ключ | 2 | `429 concurrency` |
| одновременных на организацию | 4 | `429 concurrency` |
| одновременных на человека | 1 (супер-VIP: 4) | `429 user_concurrency` |
| вызовов на человека в день | 5 (супер-VIP: 1 000) | `429 daily_quota_exceeded` |
| тело запроса | 64 KiB | `413 too_large` |

Оба ограничения на человека выше — значения по умолчанию: `GET /v1/limits` сообщает ваши.

Каждый ответ `429` содержит `Retry-After` в секундах.

## Безопасное повторение запроса

Передавайте с POST заголовок `Idempotency-Key` длиной от 1 до 255 видимых символов. На тот же ключ идемпотентности с тем же запросом в течение суток, в том же проекте и той же среде возвращается первый ответ (`Idempotent-Replayed: true`), и запрос засчитывается один раз — какой бы из ваших ключей его ни отправил.

| Случай | Ответ |
|---|---|
| другой запрос с тем же ключом идемпотентности | `422 idempotency_conflict` |
| первый запрос ещё выполняется | `409 request_in_progress` с `Retry-After: 1` |
| первый запрос завершился с неизвестным результатом | `409 request_outcome_unknown`: повторно он не выполняется |
| первый запрос был потоковым | `409 stream_replay_unavailable`: поток не сохраняется и повторно не выполняется |
| первый запрос был отклонён до выполнения | повтор выполняется |

Для каждого нового запроса используйте новый ключ идемпотентности, а при повторе того же запроса — тот же.

## Ошибки

Ошибка — это JSON с ID запроса и объектом `error`:

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| Статус | `type` | Некоторые значения `code` | Повторять? |
|---|---|---|---|
| 400 | `invalid_request` | `json`, `field`, `unsupported_field`, `unsupported_content`, `type`, `length`, `range`, `value`, `idempotency_key` | нет: исправьте запрос |
| 401 | `authentication` | `missing_key`, `invalid_key`, `revoked_key`, `expired_key` | нет: исправьте ключ |
| 402 | `insufficient_credits` | `credits`, `project_limit` | после пополнения кредитов |
| 403 | `permission` | `scope`, `user_binding_required`, `member_suspended`, `user_suspended`, `model_access` | нет |
| 404 | `not_found` | `model_not_found`, `request`, `path` | нет |
| 409 | `conflict` | `request_in_progress`, `request_outcome_unknown`, `stream_replay_unavailable` | только `request_in_progress`, после `Retry-After` |
| 413 | `invalid_request` | `too_large` | нет |
| 422 | `invalid_request` | `tool_refused`, `idempotency_conflict` | нет |
| 429 | `rate_limit` | `daily_quota_exceeded`, `user_concurrency`, `rate`, `concurrency`, `address`, `model_busy` | да, после `Retry-After` |
| 502, 503, 504 | `unavailable` | `model_error`, `model_unavailable`, `model_timeout`, `model_stalled`, `tool_failed`, `corpus`, `corpus_timeout` | да, с нарастающей задержкой |

Засчитан ли сбой, указано в его сообщении (`nothing was counted` или `counted`) и в `X-Tao-Quota-Remaining`. Каждый ответ содержит `X-Request-Id`: записывайте его в лог и указывайте, когда пишете нам.

## Использование, ограничения и записи

- `GET /v1/limits`: ваш ключ, его лимит частоты, выполняющиеся сейчас вызовы, способ оплаты вызовов и ваша квота (`user_quota`: `tier`, `limit`, `concurrency`, `own`, `used`, `in_flight`, `remaining`, `reset_at`).
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD` (разрешение `usage:read`): вызовы проекта вашего ключа, засчитанные вызовы, сбои, отказы и токены по дням, продуктам и средам. По умолчанию обе даты — сегодня, по UTC.
- `GET /v1/requests/{id}` (разрешение `usage:read`): запись об одном запросе — продукт, модель, результат (`succeeded`, `failed`, `cancelled`, `unknown`, `released`), засчитан ли он и его токены; хранится семь дней и доступна ключам его владельца в его организации.
- `GET /v1`, без ключа: описание сервиса — продукты, модели, уровни квоты и адрес этого руководства.

## Рекомендации

- Храните ключи на своём сервере. Используйте отдельный ключ для каждого сервиса или среды, чтобы можно было отозвать один, не останавливая остальные.
- Повторяя POST, отправляйте тот же `Idempotency-Key`: тогда повтор никогда не выполнится дважды и не будет засчитан дважды.
- Повторяйте только то, что может удаться позже, — `429` и `5xx` — после указанного в ответе `Retry-After` или с экспоненциальной задержкой и небольшим случайным разбросом. Не повторяйте `400`, `401`, `403` или `422`.
- Следите за `X-Tao-Quota-Remaining` и делайте циклы вызова инструментов короткими: каждый раунд — это запрос.
- Передавайте длинные ответы потоком, чтобы ваши пользователи видели их по мере появления.
- Считайте результат `unknown` засчитанным: так оно и есть.
- Цитируйте фрагменты, на которые опирается ответ: `data.citations` и `passage_id` указывают, где находится каждый из них.

## Данные и конфиденциальность

- Для каждого запроса семь дней хранятся: продукт, модель, результат, засчитан ли он, и его токены. Ни промпты, ни ответы не хранятся — кроме ответа на идемпотентный запрос, который хранится сутки, чтобы ответить на его повтор.
- Сообщения чата отправляются через закрытый шлюз поставщику модели, чтобы получить ответ. Больше ничего вашего с ними не передаётся: ни ключа, ни cookie, ни заголовков.
- Ответы — это исследовательские материалы о классических текстах, а не медицинские советы.

## Помощь

Когда пишете нам, укажите `X-Request-Id` вызова, а также ID аккаунта и ID организации — оба показаны в консоли. В консоли также видны ваша квота, последние запросы и использование по дням.
