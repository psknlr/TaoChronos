# API de TaoChronos · Guía para desarrolladores

La API de TaoChronos, en `https://api.impf.ai`, ofrece tres cosas a tus programas: **Tao-R1**, un modelo de razonamiento para los clásicos de la medicina china, en el formato Chat Completions compatible con OpenAI; la **búsqueda de evidencia** en el corpus completo de textos clásicos; y la **comprobación de citas**, que verifica que una cita está donde se dice que está. Cada respuesta basada en evidencia incluye los pasajes en los que se apoya.

Esta guía explica cómo obtener una clave y hacer llamadas, y describe la cuota diaria y los límites, los errores y las buenas prácticas. Todas las rutas que siguen cuelgan de la URL base `https://api.impf.ai/v1`.

## Empieza en cinco minutos

1. Regístrate en [console.impf.ai](https://console.impf.ai) con tu dirección de correo: recibirás un código en ella. Después puedes añadir una llave de acceso o una contraseña.
2. Abre la pestaña **Claves API** y crea una clave: ponle un nombre, elige **Prueba** o **Producción** y conserva los permisos que necesites. Una clave de producción pide confirmar con tu llave de acceso. La clave se muestra **una sola vez**: cópiala en ese momento.
3. Guarda la clave en tu servidor, por ejemplo en una variable de entorno.
4. Haz tu primera llamada.
5. Consulta cuánto te queda de la cuota de hoy.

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

> La API no envía cabeceras CORS, así que una página web no puede llamarla. Llámala desde tu servidor y nunca pongas una clave en una página web, en el paquete de una aplicación ni en un repositorio.

## Claves y autenticación

Cada llamada lleva una clave en la cabecera `Authorization`: `Authorization: Bearer tao_live_…`.

- Una clave tiene la forma `tao_live_…` o `tao_test_…`. Ambas consumen tu cuota diaria; el entorno es solo una etiqueta para tu propio uso, y solo una clave de producción consume créditos allí donde las llamadas se pagan con créditos.
- Una clave pertenece a un proyecto de tu organización y a ti, su **propietario**: sus llamadas se descuentan de tu cuota. Otra clave no la aumenta.
- Los siete últimos caracteres de una clave son una suma de comprobación: una clave mal escrita o truncada se rechaza de inmediato (`401 invalid_key`).
- Revoca una clave en la consola (una clave de producción pide confirmar con tu llave de acceso). Una clave revocada se rechaza de inmediato (`401 revoked_key`).

Los permisos de una clave se eligen al crearla:

| Permiso | Permite |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage` y `GET /v1/requests/{id}` |

Una llamada fuera de los permisos de su clave se rechaza (`403 scope`).

## Inicio rápido

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python, con el SDK de OpenAI

Cualquier cliente de Chat Completions admite la API como URL base.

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

### Python, en streaming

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

### JavaScript o TypeScript (Node 18+, Deno, Workers)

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

### Python, solo con la biblioteca estándar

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

## Conversación (Chat Completions)

`POST /v1/chat/completions` (permiso `chat:completions`): la conversación con el modelo, en el formato Chat Completions. La API acepta un subconjunto documentado del formato y lo lee de forma estricta: un campo que no admite se rechaza (`400 unsupported_field`), nunca se ignora en silencio.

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

| Campo | Valores | Notas |
|---|---|---|
| `model` | `Tao-R1` | `GET /v1/models` enumera los modelos que tu clave puede llamar |
| `messages` | de 1 a 64 | roles `system`, `user`, `assistant`, `tool`; texto, o partes de texto (`{"type": "text", "text": …}`); sin imágenes |
| `max_tokens` o `max_completion_tokens` | de 1 a 8192 | 4096 si no se indica ninguno; el razonamiento de Tao-R1 cuenta dentro de ese límite |
| `temperature` | de 0 a 1 | 0 es la menor aleatoriedad |
| `top_p` | mayor que 0, hasta 1 | |
| `stop` | de 1 a 4 textos | |
| `stream`, `stream_options.include_usage` | | eventos enviados por el servidor (SSE); el uso, en el último evento si se pide |
| `tools` (de 1 a 32 funciones), `tool_choice` | | tu programa ejecuta las herramientas y devuelve sus resultados |
| `n` | 1 | una respuesta por solicitud |

La respuesta es un objeto `chat.completion` (o, en streaming, eventos `chat.completion.chunk`) con `"model": "Tao-R1"` y `"id"` igual al identificador de tu solicitud, el mismo que en la cabecera `X-Request-Id`. Solo lleva los campos del protocolo —rol, contenido, llamadas a herramientas, razonamiento, motivo de finalización y uso—, de modo que su mensaje puede devolverse tal como llegó.

**Razonamiento.** Tao-R1 razona antes de responder. Su razonamiento llega en `reasoning_details`, en el mensaje del asistente (formatos llamados `Tao-…`). En un bucle de herramientas, devuelve el mensaje del asistente con su `reasoning_details` en el turno siguiente.

**Flujos.** Un flujo es una serie de eventos `data:` que termina con `data: [DONE]`. Un flujo que falla después de empezar termina con un evento `{"error": {…}}`.

### Llamadas a herramientas

El modelo puede pedir a tu programa que ejecute una herramienta; tu programa la ejecuta y devuelve el resultado. Cada ronda es una solicitud, y cada una cuenta una vez: una pregunta, una búsqueda y la respuesta final son tres solicitudes.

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

## Modelos

`GET /v1/models` (permiso `models:read`) enumera los modelos que tu clave puede llamar. No descuenta nada de tu cuota.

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

## Búsqueda de evidencia

`POST /v1/evidence/search` (permiso `evidence:search`) busca en el corpus completo de textos clásicos y responde con los pasajes encontrados.

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| Campo | Valores | Notas |
|---|---|---|
| `query` | texto, de 1 a 500 caracteres | una pregunta, términos o una frase |
| `k` | de 1 a 50, 10 por defecto | cuántos pasajes |
| `after`, `before` | años, de −5000 a 5000 | solo pasajes fechados dentro de ese intervalo |
| `books` | de 1 a 20 títulos | solo estas obras |

## Comprobación de citas

`POST /v1/citations/verify` (permiso `citations:verify`) busca una cita literal, primero tal cual y después tras normalizar las variantes de caracteres, e indica dónde está.

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

`quote` tiene de 1 a 2000 caracteres; `passage_id` es opcional e indica dónde se supone que está la cita.

La búsqueda y la comprobación responden de la misma forma:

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

`data.result` es el resultado propio de la herramienta del corpus, y su estructura depende de la herramienta. `data.text` es el mismo resultado compactado para un modelo de lenguaje, por si se lo pasas a uno.

## La cuota diaria

Cada persona registrada tiene una única cuota diaria, compartida por las conversaciones, la búsqueda de evidencia y la comprobación de citas, sea cual sea la clave, el proyecto, la organización o el modelo por el que lleguen sus llamadas:

| Nivel | Al día | A la vez |
|---|---|---|
| Estándar (todos) | 5 | 1 |
| Super VIP (designados por los administradores del servicio) | 1000 | 4 |

La cuota se reinicia a las **00:00 UTC** (las 08:00 en Singapur). `GET /v1/limits` indica tu nivel.

Estos son los valores por defecto. Los administradores del servicio pueden cambiar los dos valores de un nivel o dar a una cuenta valores propios en lugar de los de su nivel: `GET /v1` indica los valores vigentes de cada nivel, y `GET /v1/limits`, los tuyos (`own`, cuando tu cuenta tiene valores propios).

- **Contabilizado:** una solicitud admitida y enviada al servicio, tanto si responde como si falla, agota el tiempo o te vas antes de que termine; y cualquier solicitud que pueda haberse ejecutado (una conexión que se cortó durante su ejecución, una herramienta que falló mientras se ejecutaba).
- **No contabilizado:** una solicitud rechazada antes de ejecutarse (por su cuerpo, su permiso o un límite); una repetición respondida con la respuesta anterior (`Idempotency-Key`); una solicitud que el servicio dice haber rechazado sin ejecutarla: la respuesta dice entonces `nothing was counted`.

Cada respuesta a una solicitud contabilizada indica lo que queda:

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` es la próxima medianoche UTC, en segundos Unix. Una cuota agotada devuelve `429 daily_quota_exceeded`, con una cabecera `Retry-After` que llega hasta la medianoche UTC.

## Límites

| Límite | Valor | Rechazo |
|---|---|---|
| llamadas por clave | 60 por minuto | `429 rate` |
| en curso por clave | 2 | `429 concurrency` |
| en curso por organización | 4 | `429 concurrency` |
| en curso por persona | 1 (super VIP: 4) | `429 user_concurrency` |
| llamadas por persona y día | 5 (super VIP: 1000) | `429 daily_quota_exceeded` |
| cuerpo de una solicitud | 64 KiB | `413 too_large` |

Los dos límites por persona de la tabla son los valores por defecto: `GET /v1/limits` indica los tuyos.

Cada `429` incluye `Retry-After`, en segundos.

## Repetir una solicitud de forma segura

Envía una cabecera `Idempotency-Key`, de 1 a 255 caracteres visibles, con un POST. La misma clave de idempotencia con la misma solicitud, en un plazo de un día, en el mismo proyecto y entorno, recibe la primera respuesta (`Idempotent-Replayed: true`) y se contabiliza una sola vez, sea cual sea la clave API tuya que la envíe.

| Caso | Respuesta |
|---|---|
| otra solicitud con la misma clave de idempotencia | `422 idempotency_conflict` |
| la primera aún está en curso | `409 request_in_progress`, con `Retry-After: 1` |
| la primera terminó sin un resultado conocido | `409 request_outcome_unknown`: no se vuelve a ejecutar |
| la primera era un flujo | `409 stream_replay_unavailable`: un flujo no se guarda ni se vuelve a ejecutar |
| la primera se rechazó antes de ejecutarse | la repetición se ejecuta |

Usa una clave de idempotencia nueva para cada solicitud nueva, y la misma cuando reintentes la misma solicitud.

## Errores

Un error es un JSON con el identificador de la solicitud y un objeto `error`:

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| Estado | `type` | Algunos `code` | ¿Reintentar? |
|---|---|---|---|
| 400 | `invalid_request` | `json`, `field`, `unsupported_field`, `unsupported_content`, `type`, `length`, `range`, `value`, `idempotency_key` | no: corrige la solicitud |
| 401 | `authentication` | `missing_key`, `invalid_key`, `revoked_key`, `expired_key` | no: corrige la clave |
| 402 | `insufficient_credits` | `credits`, `project_limit` | después de añadir créditos |
| 403 | `permission` | `scope`, `user_binding_required`, `member_suspended`, `user_suspended`, `model_access` | no |
| 404 | `not_found` | `model_not_found`, `request`, `path` | no |
| 409 | `conflict` | `request_in_progress`, `request_outcome_unknown`, `stream_replay_unavailable` | solo `request_in_progress`, después de `Retry-After` |
| 413 | `invalid_request` | `too_large` | no |
| 422 | `invalid_request` | `tool_refused`, `idempotency_conflict` | no |
| 429 | `rate_limit` | `daily_quota_exceeded`, `user_concurrency`, `rate`, `concurrency`, `address`, `model_busy` | sí, después de `Retry-After` |
| 502, 503, 504 | `unavailable` | `model_error`, `model_unavailable`, `model_timeout`, `model_stalled`, `tool_failed`, `corpus`, `corpus_timeout` | sí, con backoff |

Si un fallo se contabilizó lo indican su mensaje (`nothing was counted` o `counted`) y `X-Tao-Quota-Remaining`. Cada respuesta incluye `X-Request-Id`: regístralo e indícalo cuando nos escribas.

## Uso, límites y registros

- `GET /v1/limits`: tu clave, su tasa, lo que está en curso, cómo se pagan las llamadas y tu cuota (`user_quota`: `tier`, `limit`, `concurrency`, `own`, `used`, `in_flight`, `remaining`, `reset_at`).
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD` (permiso `usage:read`): las llamadas del proyecto de tu clave, las llamadas contabilizadas, los errores, los rechazos y los tokens, por día, producto y entorno. Ambas fechas son hoy por defecto, en UTC.
- `GET /v1/requests/{id}` (permiso `usage:read`): el registro de una solicitud —su producto, modelo, resultado (`succeeded`, `failed`, `cancelled`, `unknown`, `released`), si se contabilizó y sus tokens—, durante siete días y para las claves de su propietario en su organización.
- `GET /v1`, sin clave: la descripción del servicio, con sus productos, sus modelos, los niveles de la cuota y la dirección de esta guía.

## Buenas prácticas

- Guarda las claves en tu servidor. Usa una clave por servicio o entorno, para poder revocar una sin detener las demás.
- Cuando reintentes un POST, envía la misma `Idempotency-Key`: así un reintento nunca se ejecuta ni se contabiliza dos veces.
- Reintenta solo lo que puede salir bien más tarde —`429` y `5xx`—, después del `Retry-After` indicado o con un backoff exponencial y algo de jitter. No reintentes un `400`, `401`, `403` ni `422`.
- Vigila `X-Tao-Quota-Remaining` y mantén cortos los bucles de herramientas: cada ronda es una solicitud.
- Usa streaming para las respuestas largas, para que tus usuarios las vean a medida que llegan.
- Trata un resultado `unknown` como contabilizado: lo fue.
- Cita los pasajes en los que se basa una respuesta: `data.citations` y `passage_id` indican dónde está cada uno.

## Datos y privacidad

- De cada solicitud se guarda, durante siete días: su producto, modelo, resultado, si se contabilizó y sus tokens. No se guarda ningún prompt ni ninguna respuesta, salvo la respuesta de una solicitud idempotente, durante un día, para responder a su repetición.
- Los mensajes del chat se envían, a través de una pasarela privada, al proveedor del modelo para que los responda. Nada más tuyo va con ellos: ni claves, ni cookies, ni cabeceras.
- Las respuestas son material de investigación sobre textos clásicos, no consejo médico.

## Ayuda

Cuando nos escribas, indica el `X-Request-Id` de la llamada, y el ID de tu cuenta y el de tu organización; ambos aparecen en la consola. La consola también muestra tu cuota, tus solicitudes más recientes y tu uso por día.
