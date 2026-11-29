# TaoChronos API · Entwicklerhandbuch

Die TaoChronos API unter `https://api.impf.ai` bietet Ihren Programmen drei Dinge: **Tao-R1**, ein Reasoning-Modell für die Klassiker der chinesischen Medizin, im OpenAI-kompatiblen Chat-Completions-Format; die **Belegsuche** im Gesamtkorpus der klassischen Texte; und die **Zitatprüfung**, die prüft, ob ein Zitat dort steht, wo es angeblich steht. Jede belegte Antwort bringt die Textstellen mit, auf die sie sich stützt.

Dieses Handbuch erklärt, wie Sie einen Schlüssel erhalten und Aufrufe senden, und beschreibt das Tageskontingent und die Limits, Fehler sowie bewährte Vorgehensweisen. Alle folgenden Pfade liegen unter der Basis-URL `https://api.impf.ai/v1`.

## In fünf Minuten loslegen

1. Registrieren Sie sich unter [console.impf.ai](https://console.impf.ai) mit Ihrer E-Mail-Adresse: Sie erhalten dorthin einen Code. Einen Passkey oder ein Passwort können Sie danach hinzufügen.
2. Öffnen Sie **API Keys** und erstellen Sie einen Schlüssel: Geben Sie ihm einen Namen, wählen Sie **Test** oder **Live** und behalten Sie die Berechtigungen, die Sie brauchen. Für einen Live-Schlüssel bestätigen Sie mit Ihrem Passkey. Der Schlüssel wird nur **einmal** angezeigt: Kopieren Sie ihn sofort.
3. Bewahren Sie den Schlüssel auf Ihrem Server auf, zum Beispiel in einer Umgebungsvariablen.
4. Senden Sie Ihren ersten Aufruf.
5. Sehen Sie nach, wie viel vom heutigen Kontingent übrig ist.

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

> Die API sendet keine CORS-Header, daher kann eine Webseite sie nicht aufrufen. Rufen Sie sie von Ihrem Server aus auf, und legen Sie einen Schlüssel niemals in einer Webseite, einem App-Bundle oder einem Repository ab.

## Schlüssel und Authentifizierung

Jeder Aufruf trägt einen Schlüssel im Header `Authorization`: `Authorization: Bearer tao_live_…`.

- Ein Schlüssel hat die Form `tao_live_…` oder `tao_test_…`. Beide verbrauchen Ihr Tageskontingent; die Umgebung ist nur eine Kennzeichnung für Ihren eigenen Gebrauch, und nur ein Live-Schlüssel verbraucht Guthaben, wo Aufrufe mit Guthaben bezahlt werden.
- Ein Schlüssel gehört zu einem Projekt Ihrer Organisation und zu Ihnen, seinem **Inhaber**: Seine Aufrufe verbrauchen Ihr Kontingent. Ein weiterer Schlüssel erhöht es nicht.
- Die letzten sieben Zeichen eines Schlüssels sind eine Prüfsumme: Ein falsch eingegebener oder abgeschnittener Schlüssel wird sofort abgelehnt (`401 invalid_key`).
- Einen Schlüssel widerrufen Sie in der Konsole (bei einem Live-Schlüssel mit Bestätigung durch Ihren Passkey). Ein widerrufener Schlüssel wird sofort abgelehnt (`401 revoked_key`).

Die Berechtigungen eines Schlüssels werden beim Erstellen festgelegt:

| Berechtigung | Erlaubt |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage` und `GET /v1/requests/{id}` |

Ein Aufruf außerhalb der Berechtigungen seines Schlüssels wird abgelehnt (`403 scope`).

## Schnellstart

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python mit dem OpenAI SDK

Jeder Chat-Completions-Client akzeptiert die API als Basis-URL.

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

### Python mit Streaming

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

### JavaScript oder TypeScript (Node 18+, Deno, Workers)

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

### Python, nur mit der Standardbibliothek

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

`POST /v1/chat/completions` (Berechtigung `chat:completions`): der Chat mit dem Modell, im Chat-Completions-Format. Die API akzeptiert eine dokumentierte Teilmenge des Formats und liest sie streng: Ein Feld, das sie nicht akzeptiert, wird abgelehnt (`400 unsupported_field`) und nie stillschweigend ignoriert.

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

| Feld | Werte | Hinweise |
|---|---|---|
| `model` | `Tao-R1` | `GET /v1/models` listet die Modelle, die Ihr Schlüssel aufrufen darf |
| `messages` | 1 bis 64 | Rollen `system`, `user`, `assistant`, `tool`; Text oder Textteile (`{"type": "text", "text": …}`); keine Bilder |
| `max_tokens` oder `max_completion_tokens` | 1 bis 8.192 | 4.096, wenn keines von beiden angegeben ist; das Reasoning von Tao-R1 zählt mit |
| `temperature` | 0 bis 1 | 0 bedeutet die geringste Zufälligkeit |
| `top_p` | über 0, bis 1 | |
| `stop` | 1 bis 4 Texte | |
| `stream`, `stream_options.include_usage` | | Server-Sent Events; auf Wunsch die Nutzung im letzten Event |
| `tools` (1 bis 32 Funktionen), `tool_choice` | | Ihr Programm führt die Tools aus und sendet ihre Ergebnisse zurück |
| `n` | 1 | eine Antwort pro Anfrage |

Die Antwort ist ein `chat.completion`-Objekt (beim Streaming eine Folge von `chat.completion.chunk`-Events) mit `"model": "Tao-R1"` und `"id"` gleich der ID Ihrer Anfrage, derselben wie im Header `X-Request-Id`. Sie enthält nur die Felder des Protokolls – Rolle, Inhalt, Tool-Aufrufe, Reasoning, Abschlussgrund und Nutzung –, sodass sich ihre Nachricht genau so zurückgeben lässt, wie sie kam.

**Reasoning.** Tao-R1 denkt nach, bevor es antwortet. Sein Reasoning steht in `reasoning_details` der Assistant-Nachricht (Formate mit Namen `Tao-…`). Geben Sie in einer Tool-Schleife die Assistant-Nachricht samt ihren `reasoning_details` in der nächsten Runde zurück.

**Streams.** Ein Stream ist eine Folge von `data:`-Events, die mit `data: [DONE]` endet. Ein Stream, der nach seinem Beginn fehlschlägt, endet mit einem Event `{"error": {…}}`.

### Tool-Aufrufe

Das Modell kann Ihr Programm bitten, ein Tool auszuführen; Ihr Programm führt es aus und sendet das Ergebnis zurück. Jede Runde ist eine Anfrage und wird einmal angerechnet: Eine Frage, eine Suche und die abschließende Antwort ergeben drei Anfragen.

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

## Modelle

`GET /v1/models` (Berechtigung `models:read`) listet die Modelle, die Ihr Schlüssel aufrufen darf. Der Aufruf wird nicht auf Ihr Kontingent angerechnet.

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

## Belegsuche

`POST /v1/evidence/search` (Berechtigung `evidence:search`) durchsucht das Gesamtkorpus der klassischen Texte und antwortet mit den gefundenen Textstellen.

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| Feld | Werte | Hinweise |
|---|---|---|
| `query` | Text, 1 bis 500 Zeichen | eine Frage, Suchbegriffe oder eine Wendung |
| `k` | 1 bis 50, Standard 10 | wie viele Textstellen |
| `after`, `before` | Jahre, −5000 bis 5000 | nur Textstellen, die in diesen Zeitraum datiert sind |
| `books` | 1 bis 20 Titel | nur diese Werke |

## Zitatprüfung

`POST /v1/citations/verify` (Berechtigung `citations:verify`) sucht ein Zitat zuerst wörtlich, dann nach Vereinheitlichung von Zeichenvarianten, und gibt an, wo es steht.

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

`quote` umfasst 1 bis 2.000 Zeichen; `passage_id` ist optional und nennt die Stelle, an der das Zitat stehen soll.

Suche und Prüfung antworten in derselben Form:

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

`data.result` ist das eigene Ergebnis des Korpus-Tools; seine Struktur richtet sich nach dem Tool. `data.text` ist dasselbe Ergebnis, verdichtet für ein Sprachmodell, falls Sie es an eines weitergeben.

## Das Tageskontingent

Jede registrierte Person hat ein Tageskontingent, das sich Chat, Belegsuche und Zitatprüfung teilen – gleich über welchen ihrer Schlüssel, welches Projekt, welche Organisation oder welches Modell die Aufrufe kommen:

| Stufe | Pro Tag | Gleichzeitig |
|---|---|---|
| Standard (alle) | 5 | 1 |
| Super-VIP (von den Administratoren des Dienstes benannt) | 1.000 | 4 |

Das Kontingent wird um **00:00 UTC** (08:00 Uhr in Singapur) erneuert. `GET /v1/limits` nennt Ihre Stufe.

Das sind die Standardwerte. Die Administratoren des Dienstes können die beiden Werte einer Stufe ändern oder einem Konto eigene Werte anstelle derer seiner Stufe zuweisen: `GET /v1` nennt die geltenden Werte jeder Stufe, `GET /v1/limits` die für Sie geltenden (`own`, wenn Ihr Konto eigene Werte hat).

- **Angerechnet:** eine Anfrage, die angenommen und an den Dienst gesendet wurde, ob sie beantwortet wird, fehlschlägt, in eine Zeitüberschreitung läuft oder Sie vor ihrem Ende gehen; und jede Anfrage, die gelaufen sein könnte (eine Verbindung, die währenddessen abbrach, ein Tool, das während der Ausführung fehlschlug).
- **Nicht angerechnet:** eine Anfrage, die vor ihrer Ausführung abgelehnt wird (wegen ihres Bodys, ihrer Berechtigung oder eines Limits); eine Wiederholung, die mit der früheren Antwort beantwortet wird (`Idempotency-Key`); eine Anfrage, die der Dienst nach eigener Angabe abgelehnt hat, ohne sie auszuführen – die Antwort sagt dann `nothing was counted`.

Jede Antwort auf eine angerechnete Anfrage nennt, was übrig ist:

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` ist der nächste Zeitpunkt 00:00 UTC in Unix-Sekunden. Ein aufgebrauchtes Kontingent ergibt `429 daily_quota_exceeded`, mit einem Header `Retry-After`, der bis Mitternacht UTC reicht.

## Limits

| Limit | Wert | Ablehnung |
|---|---|---|
| Aufrufe pro Schlüssel | 60 pro Minute | `429 rate` |
| gleichzeitig laufend pro Schlüssel | 2 | `429 concurrency` |
| gleichzeitig laufend pro Organisation | 4 | `429 concurrency` |
| gleichzeitig laufend pro Person | 1 (Super-VIP: 4) | `429 user_concurrency` |
| Aufrufe pro Person und Tag | 5 (Super-VIP: 1.000) | `429 daily_quota_exceeded` |
| Body einer Anfrage | 64 KiB | `413 too_large` |

Die beiden obigen Limits pro Person sind Standardwerte: `GET /v1/limits` nennt die für Sie geltenden.

Jede Antwort mit `429` enthält `Retry-After` in Sekunden.

## Anfragen sicher wiederholen

Senden Sie mit einem POST einen Header `Idempotency-Key` aus 1 bis 255 sichtbaren Zeichen. Derselbe Idempotenzschlüssel mit derselben Anfrage, innerhalb eines Tages, im selben Projekt und in derselben Umgebung, wird mit der ersten Antwort beantwortet (`Idempotent-Replayed: true`) und nur einmal angerechnet, gleich welcher Ihrer Schlüssel ihn sendet.

| Fall | Antwort |
|---|---|
| eine andere Anfrage mit demselben Idempotenzschlüssel | `422 idempotency_conflict` |
| die erste läuft noch | `409 request_in_progress`, mit `Retry-After: 1` |
| die erste endete ohne bekanntes Ergebnis | `409 request_outcome_unknown`: keine erneute Ausführung |
| die erste war ein Stream | `409 stream_replay_unavailable`: Ein Stream wird weder gespeichert noch erneut ausgeführt |
| die erste wurde vor ihrer Ausführung abgelehnt | die Wiederholung wird ausgeführt |

Verwenden Sie für jede neue Anfrage einen neuen Idempotenzschlüssel und denselben, wenn Sie dieselbe Anfrage wiederholen.

## Fehler

Ein Fehler ist JSON mit der ID der Anfrage und einem `error`-Objekt:

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| Status | `type` | Einige `code`-Werte | Wiederholen? |
|---|---|---|---|
| 400 | `invalid_request` | `json`, `field`, `unsupported_field`, `unsupported_content`, `type`, `length`, `range`, `value`, `idempotency_key` | nein: Anfrage korrigieren |
| 401 | `authentication` | `missing_key`, `invalid_key`, `revoked_key`, `expired_key` | nein: Schlüssel korrigieren |
| 402 | `insufficient_credits` | `credits`, `project_limit` | nach dem Aufladen von Guthaben |
| 403 | `permission` | `scope`, `user_binding_required`, `member_suspended`, `user_suspended`, `model_access` | nein |
| 404 | `not_found` | `model_not_found`, `request`, `path` | nein |
| 409 | `conflict` | `request_in_progress`, `request_outcome_unknown`, `stream_replay_unavailable` | nur `request_in_progress`, nach `Retry-After` |
| 413 | `invalid_request` | `too_large` | nein |
| 422 | `invalid_request` | `tool_refused`, `idempotency_conflict` | nein |
| 429 | `rate_limit` | `daily_quota_exceeded`, `user_concurrency`, `rate`, `concurrency`, `address`, `model_busy` | ja, nach `Retry-After` |
| 502, 503, 504 | `unavailable` | `model_error`, `model_unavailable`, `model_timeout`, `model_stalled`, `tool_failed`, `corpus`, `corpus_timeout` | ja, mit Backoff |

Ob ein Fehlschlag angerechnet wurde, steht in seiner Meldung (`nothing was counted` oder `counted`) und in `X-Tao-Quota-Remaining`. Jede Antwort enthält `X-Request-Id`: Protokollieren Sie sie und geben Sie sie an, wenn Sie uns schreiben.

## Nutzung, Limits und Protokolle

- `GET /v1/limits`: Ihr Schlüssel, seine Rate, was gerade läuft, wie Aufrufe bezahlt werden, und Ihr Kontingent (`user_quota`: `tier`, `limit`, `concurrency`, `own`, `used`, `in_flight`, `remaining`, `reset_at`).
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD` (Berechtigung `usage:read`): Aufrufe, angerechnete Aufrufe, Fehlschläge, Ablehnungen und Tokens des Projekts Ihres Schlüssels, nach Tag, Produkt und Umgebung. Beide Tage sind standardmäßig heute, in UTC.
- `GET /v1/requests/{id}` (Berechtigung `usage:read`): der Datensatz einer Anfrage – Produkt, Modell, Ergebnis (`succeeded`, `failed`, `cancelled`, `unknown`, `released`), ob sie angerechnet wurde, und ihre Tokens –, sieben Tage lang, abrufbar mit den Schlüsseln ihres Inhabers in ihrer Organisation.
- `GET /v1`, ohne Schlüssel: die Beschreibung des Dienstes – seine Produkte, Modelle, die Stufen des Kontingents und die Adresse dieses Handbuchs.

## Bewährte Vorgehensweisen

- Bewahren Sie Schlüssel auf Ihrem Server auf. Verwenden Sie einen Schlüssel pro Dienst oder Umgebung, damit Sie einen widerrufen können, ohne die anderen anzuhalten.
- Wenn Sie einen POST wiederholen, senden Sie denselben `Idempotency-Key`: Eine Wiederholung wird dann nie zweimal ausgeführt und nie zweimal angerechnet.
- Wiederholen Sie nur, was später gelingen kann – `429` und `5xx` –, nach dem angegebenen `Retry-After` oder mit exponentiellem Backoff und etwas Jitter. Wiederholen Sie keine `400`, `401`, `403` oder `422`.
- Behalten Sie `X-Tao-Quota-Remaining` im Blick und halten Sie Tool-Schleifen kurz: Jede Runde ist eine Anfrage.
- Streamen Sie lange Antworten, damit Ihre Nutzer sie sehen, während sie entstehen.
- Behandeln Sie ein Ergebnis `unknown` als angerechnet: Das ist es.
- Zitieren Sie die Textstellen, auf die sich eine Antwort stützt: `data.citations` und `passage_id` geben an, wo jede steht.

## Daten und Datenschutz

- Zu jeder Anfrage werden sieben Tage lang gespeichert: Produkt, Modell, Ergebnis, ob sie angerechnet wurde, und ihre Tokens. Weder Prompts noch Antworten werden gespeichert – außer der Antwort auf eine idempotente Anfrage, einen Tag lang, um deren Wiederholung zu beantworten.
- Chat-Nachrichten werden über ein privates Gateway an den Anbieter des Modells gesendet, damit er sie beantwortet. Nichts anderes von Ihnen geht mit: kein Schlüssel, kein Cookie, kein Header.
- Die Antworten sind Forschungsmaterial zu klassischen Texten, keine medizinische Beratung.

## Hilfe

Wenn Sie uns schreiben, nennen Sie die `X-Request-Id` des Aufrufs sowie Ihre Konto-ID und Organisations-ID – beide werden in der Konsole angezeigt. Die Konsole zeigt außerdem Ihr Kontingent, Ihre letzten Anfragen und Ihre Nutzung nach Tagen.
