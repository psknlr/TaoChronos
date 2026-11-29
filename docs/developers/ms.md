# API TaoChronos · Panduan pembangun

API TaoChronos di `https://api.impf.ai` memberikan tiga perkara kepada program anda: **Tao-R1**, model penaakulan untuk kitab klasik perubatan Cina, dalam format Chat Completions yang serasi dengan OpenAI; **carian bukti** merentas korpus penuh teks klasik; dan **semakan kutipan**, yang menyemak bahawa sesuatu kutipan benar-benar berada di tempat yang dikatakan. Setiap jawapan bukti disertakan dengan petikan yang menjadi sandarannya.

Panduan ini merangkumi cara mendapatkan kunci, membuat panggilan, kuota harian dan had, ralat, serta amalan baik. Setiap laluan di bawah terletak di bawah URL asas `https://api.impf.ai/v1`.

## Mulakan dalam lima minit

1. Daftar di [console.impf.ai](https://console.impf.ai) dengan alamat e-mel anda: satu kod akan dihantar ke alamat itu. Anda boleh menambah kunci laluan atau kata laluan kemudian.
2. Buka **Kunci API** dan cipta kunci: beri nama, pilih **Ujian** atau **Langsung**, dan kekalkan skop yang anda perlukan. Kunci langsung memerlukan sentuhan kunci laluan anda. Kunci itu ditunjukkan **sekali sahaja**: salin ketika itu juga.
3. Simpan kunci pada pelayan anda, contohnya dalam pemboleh ubah persekitaran.
4. Buat panggilan pertama anda.
5. Lihat baki kuota anda untuk hari ini.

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

> API ini tidak menghantar header CORS, jadi halaman web tidak boleh memanggilnya. Panggil API dari pelayan anda, dan jangan sekali-kali meletakkan kunci dalam halaman web, pakej aplikasi atau repositori.

## Kunci dan pengesahan

Setiap panggilan membawa kunci dalam header `Authorization`: `Authorization: Bearer tao_live_…`.

- Kunci berbentuk `tao_live_…` atau `tao_test_…`. Kedua-duanya menggunakan kuota harian anda; persekitaran hanyalah label untuk kegunaan anda sendiri, dan hanya kunci langsung yang menggunakan kredit apabila panggilan dibayar dengan kredit.
- Kunci dimiliki oleh satu projek dalam organisasi anda dan oleh anda, iaitu **pemilik** kunci itu: panggilannya menggunakan kuota anda. Kunci tambahan tidak menambah kuota itu.
- Tujuh aksara terakhir kunci ialah checksum: kunci yang tersalah taip atau terpotong ditolak serta-merta (`401 invalid_key`).
- Tarik balik kunci dalam konsol (kunci langsung memerlukan sentuhan kunci laluan anda). Kunci yang telah ditarik balik ditolak serta-merta (`401 revoked_key`).

Skop kunci dipilih semasa kunci itu dicipta:

| Skop | Membenarkan |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage` dan `GET /v1/requests/{id}` |

Panggilan di luar skop kuncinya ditolak (`403 scope`).

## Mula pantas

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python, dengan SDK OpenAI

Mana-mana klien Chat Completions boleh menggunakan API ini sebagai URL asasnya.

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

### Python, dengan penstriman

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

### JavaScript atau TypeScript (Node 18+, Deno, Workers)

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

### Python, dengan pustaka standard sahaja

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

## Sembang (Chat Completions)

`POST /v1/chat/completions` (skop `chat:completions`): sembang dengan model, dalam format Chat Completions. API ini menerima subset format yang didokumenkan dan membacanya dengan ketat: medan yang tidak diterimanya akan ditolak (`400 unsupported_field`), tidak sekali-kali diabaikan secara senyap.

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

| Medan | Nilai | Catatan |
|---|---|---|
| `model` | `Tao-R1` | `GET /v1/models` menyenaraikan model yang boleh dipanggil oleh kunci anda |
| `messages` | 1 hingga 64 | peranan `system`, `user`, `assistant`, `tool`; teks, atau bahagian teks (`{"type": "text", "text": …}`); tiada imej |
| `max_tokens` atau `max_completion_tokens` | 1 hingga 8,192 | 4,096 jika kedua-duanya tidak diberikan; penaakulan Tao-R1 turut dikira dalam had ini |
| `temperature` | 0 hingga 1 | 0 ialah kerawakan paling rendah |
| `top_p` | melebihi 0, hingga 1 | |
| `stop` | 1 hingga 4 teks | |
| `stream`, `stream_options.include_usage` | | server-sent events; penggunaan disertakan dalam peristiwa terakhir apabila diminta |
| `tools` (1 hingga 32 fungsi), `tool_choice` | | program anda menjalankan alat itu dan menghantar semula hasilnya |
| `n` | 1 | satu jawapan bagi setiap permintaan |

Jawapannya ialah objek `chat.completion` (atau, semasa penstriman, peristiwa `chat.completion.chunk`) dengan `"model": "Tao-R1"` dan `"id"` ditetapkan kepada ID permintaan anda, sama seperti header `X-Request-Id`. Ia hanya membawa medan protokol — peranan, kandungan, panggilan alat, penaakulan, sebab tamat dan penggunaan — supaya mesejnya boleh dihantar semula tepat seperti yang diterima.

**Penaakulan.** Tao-R1 membuat penaakulan sebelum menjawab. Penaakulannya terdapat dalam `reasoning_details` pada mesej pembantu (format yang bernama `Tao-…`). Dalam gelung alat, hantar semula mesej pembantu bersama `reasoning_details` mesej itu pada giliran seterusnya.

**Strim.** Strim ialah siri peristiwa `data:` yang berakhir dengan `data: [DONE]`. Strim yang gagal selepas bermula akan berakhir dengan peristiwa `{"error": {…}}`.

### Panggilan alat

Model mungkin meminta program anda menjalankan alat; program anda menjalankannya dan menghantar semula hasilnya. Setiap pusingan ialah satu permintaan, dan setiap satu dikira sekali: satu soalan, satu carian dan jawapan akhir ialah tiga permintaan.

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

## Model

`GET /v1/models` (skop `models:read`) menyenaraikan model yang boleh dipanggil oleh kunci anda. Panggilan ini tidak dikira dalam kuota anda.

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

## Carian bukti

`POST /v1/evidence/search` (skop `evidence:search`) mencari dalam korpus penuh teks klasik dan menjawab dengan petikan yang ditemuinya.

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| Medan | Nilai | Catatan |
|---|---|---|
| `query` | teks, 1 hingga 500 aksara | soalan, istilah atau frasa |
| `k` | 1 hingga 50, lalai 10 | bilangan petikan |
| `after`, `before` | tahun, −5000 hingga 5000 | hanya petikan yang bertarikh dalam julat ini |
| `books` | 1 hingga 20 judul | hanya karya-karya ini |

## Semakan kutipan

`POST /v1/citations/verify` (skop `citations:verify`) mencari kutipan secara kata demi kata, kemudian sekali lagi selepas aksara varian diseragamkan, dan menyatakan di mana kutipan itu berada.

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

`quote` ialah 1 hingga 2,000 aksara; `passage_id` adalah pilihan dan menamakan tempat kutipan itu dikatakan berada.

Carian dan semakan menjawab dalam bentuk yang sama:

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

`data.result` ialah hasil alat korpus itu sendiri, dan bentuknya mengikut alat tersebut. `data.text` ialah hasil yang sama, dipadatkan untuk model bahasa, sekiranya anda ingin menyerahkannya kepada model.

## Kuota harian

Setiap orang yang berdaftar mempunyai satu kuota harian, yang dikongsi oleh sembang, carian bukti dan semakan kutipan, tidak kira melalui kunci, projek, organisasi atau model mana panggilan itu dibuat:

| Peringkat | Sehari | Serentak |
|---|---|---|
| Standard (semua orang) | 5 | 1 |
| Super VIP (dinamakan oleh pentadbir perkhidmatan) | 1,000 | 4 |

Kuota diperbaharui pada **00:00 UTC** (08:00 waktu Singapura). `GET /v1/limits` memberitahu peringkat anda.

Ini ialah nilai lalai. Pentadbir perkhidmatan boleh mengubah dua nilai sesuatu peringkat, atau memberi sesuatu akaun nilai tersendiri sebagai ganti nilai peringkatnya: `GET /v1` memberitahu nilai setiap peringkat yang sedang berkuat kuasa, dan `GET /v1/limits` memberitahu nilai anda (`own`, apabila akaun anda mempunyai nilai tersendiri).

- **Dikira:** permintaan yang diterima dan dihantar kepada perkhidmatan, sama ada ia menjawab, gagal, kehabisan masa atau anda pergi sebelum ia tamat; dan sebarang permintaan yang mungkin telah berjalan (sambungan yang terputus semasa ia berjalan, alat yang gagal semasa dijalankan).
- **Tidak dikira:** permintaan yang ditolak sebelum berjalan (kerana kandungannya, skopnya atau sesuatu had); ulangan yang dijawab dengan jawapan terdahulu (`Idempotency-Key`); permintaan yang dinyatakan oleh perkhidmatan sebagai ditolak tanpa dijalankan — jawapannya kemudian menyatakan `nothing was counted`.

Setiap jawapan kepada permintaan yang dikira membawa baki kuota:

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` ialah 00:00 UTC yang berikutnya dalam saat Unix. Kuota yang telah habis memberikan `429 daily_quota_exceeded`, dengan header `Retry-After` yang berlangsung hingga tengah malam UTC.

## Had

| Had | Nilai | Penolakan |
|---|---|---|
| panggilan setiap kunci | 60 seminit | `429 rate` |
| sedang berjalan setiap kunci | 2 | `429 concurrency` |
| sedang berjalan setiap organisasi | 4 | `429 concurrency` |
| sedang berjalan setiap orang | 1 (super VIP: 4) | `429 user_concurrency` |
| panggilan setiap orang sehari | 5 (super VIP: 1,000) | `429 daily_quota_exceeded` |
| kandungan permintaan | 64 KiB | `413 too_large` |

Dua nilai setiap orang dalam jadual di atas ialah nilai lalai: `GET /v1/limits` memberitahu nilai anda.

Setiap `429` membawa `Retry-After`, dalam saat.

## Mengulang permintaan dengan selamat

Hantar header `Idempotency-Key` sepanjang 1 hingga 255 aksara boleh lihat bersama POST. Kunci idempotensi yang sama dengan permintaan yang sama, dalam tempoh sehari, dalam projek dan persekitaran yang sama, dijawab dengan jawapan pertama (`Idempotent-Replayed: true`) dan dikira sekali, tidak kira kunci API anda yang mana yang menghantarnya.

| Kes | Jawapan |
|---|---|
| permintaan lain dengan kunci yang sama | `422 idempotency_conflict` |
| permintaan pertama masih berjalan | `409 request_in_progress`, dengan `Retry-After: 1` |
| permintaan pertama tamat tanpa hasil yang diketahui | `409 request_outcome_unknown`: ia tidak dijalankan semula |
| permintaan pertama ialah strim | `409 stream_replay_unavailable`: strim tidak disimpan dan tidak dijalankan semula |
| permintaan pertama ditolak sebelum berjalan | ulangan itu dijalankan |

Gunakan kunci baharu bagi setiap permintaan baharu, dan kunci yang sama apabila anda mencuba semula permintaan yang sama.

## Ralat

Ralat ialah JSON yang mengandungi ID permintaan dan objek `error`:

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| Status | `type` | Beberapa `code` | Cuba semula? |
|---|---|---|---|
| 400 | `invalid_request` | `json`, `field`, `unsupported_field`, `unsupported_content`, `type`, `length`, `range`, `value`, `idempotency_key` | tidak: betulkan permintaan |
| 401 | `authentication` | `missing_key`, `invalid_key`, `revoked_key`, `expired_key` | tidak: betulkan kunci |
| 402 | `insufficient_credits` | `credits`, `project_limit` | selepas menambah kredit |
| 403 | `permission` | `scope`, `user_binding_required`, `member_suspended`, `user_suspended`, `model_access` | tidak |
| 404 | `not_found` | `model_not_found`, `request`, `path` | tidak |
| 409 | `conflict` | `request_in_progress`, `request_outcome_unknown`, `stream_replay_unavailable` | `request_in_progress` sahaja, selepas `Retry-After` |
| 413 | `invalid_request` | `too_large` | tidak |
| 422 | `invalid_request` | `tool_refused`, `idempotency_conflict` | tidak |
| 429 | `rate_limit` | `daily_quota_exceeded`, `user_concurrency`, `rate`, `concurrency`, `address`, `model_busy` | ya, selepas `Retry-After` |
| 502, 503, 504 | `unavailable` | `model_error`, `model_unavailable`, `model_timeout`, `model_stalled`, `tool_failed`, `corpus`, `corpus_timeout` | ya, dengan backoff |

Sama ada sesuatu kegagalan dikira dinyatakan dalam mesejnya (`nothing was counted`, atau `counted`) dan dalam `X-Tao-Quota-Remaining`. Setiap jawapan membawa `X-Request-Id`: rekodkan nilai itu dalam log anda, dan nyatakannya apabila anda menulis kepada kami.

## Penggunaan, had dan rekod

- `GET /v1/limits`: kunci anda, kadarnya, apa yang sedang berjalan, cara panggilan dibayar, dan kuota anda (`user_quota`: `tier`, `limit`, `concurrency`, `own`, `used`, `in_flight`, `remaining`, `reset_at`).
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD` (skop `usage:read`): panggilan, panggilan yang dikira, kegagalan, penolakan dan token bagi projek kunci anda, mengikut hari, produk dan persekitaran. Kedua-dua tarikh secara lalai ialah hari ini, dalam UTC.
- `GET /v1/requests/{id}` (skop `usage:read`): rekod satu permintaan — produk, model, hasil (`succeeded`, `failed`, `cancelled`, `unknown`, `released`), sama ada ia dikira dan tokennya — selama tujuh hari, untuk kunci pemiliknya dalam organisasinya.
- `GET /v1`, tanpa kunci: penerangan perkhidmatan — produknya, model, peringkat kuota dan alamat panduan ini.

## Amalan baik

- Simpan kunci pada pelayan anda. Gunakan satu kunci bagi setiap perkhidmatan atau persekitaran, supaya anda boleh menarik balik satu kunci tanpa menghentikan yang lain.
- Apabila anda mencuba semula POST, hantar `Idempotency-Key` yang sama: percubaan semula itu tidak akan sekali-kali berjalan dua kali atau dikira dua kali.
- Cuba semula hanya permintaan yang mungkin berjaya kemudian — `429` dan `5xx` — selepas `Retry-After` yang diberikannya, atau dengan backoff eksponen dan sedikit jitter. Jangan cuba semula `400`, `401`, `403` atau `422`.
- Pantau `X-Tao-Quota-Remaining`, dan pastikan gelung alat pendek: setiap pusingan ialah satu permintaan.
- Strim jawapan yang panjang, supaya pengguna anda melihatnya sebaik sahaja ia tiba.
- Anggap hasil `unknown` sebagai dikira: ia memang dikira.
- Petik petikan yang menjadi sandaran jawapan: `data.citations` dan `passage_id` menyatakan di mana setiap satunya berada.

## Data dan privasi

- Disimpan bagi setiap permintaan, selama tujuh hari: produknya, model, hasil, sama ada ia dikira, dan tokennya. Tiada prompt dan tiada jawapan disimpan, kecuali jawapan permintaan idempoten, selama sehari, untuk menjawab ulangannya.
- Mesej sembang dihantar, melalui get laluan peribadi, kepada penyedia model untuk dijawab. Tiada apa-apa lagi milik anda yang dihantar bersamanya: tiada kunci, tiada kuki, tiada header.
- Jawapan ialah bahan penyelidikan tentang teks klasik, bukan nasihat perubatan.

## Bantuan

Apabila anda menulis kepada kami, berikan `X-Request-Id` panggilan itu, serta ID akaun dan ID organisasi anda — kedua-duanya dipaparkan dalam konsol. Konsol juga memaparkan kuota anda, permintaan terkini anda dan penggunaan anda mengikut hari.
