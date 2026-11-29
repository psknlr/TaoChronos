# API TaoChronos · Guide du développeur

L'API TaoChronos, à l'adresse `https://api.impf.ai`, offre trois choses à vos programmes : **Tao-R1**, un modèle de raisonnement pour les classiques de la médecine chinoise, au format Chat Completions compatible avec OpenAI ; la **recherche de preuves** dans le corpus complet des textes classiques ; et la **vérification des citations**, qui contrôle qu'une citation se trouve bien là où on l'affirme. Chaque réponse fondée sur des preuves est accompagnée des passages sur lesquels elle repose.

Ce guide explique comment obtenir une clé et effectuer des appels, puis présente le quota quotidien et les limites, les erreurs et les bonnes pratiques. Tous les chemins ci-dessous sont relatifs à l'URL de base `https://api.impf.ai/v1`.

## Démarrer en cinq minutes

1. Inscrivez-vous sur [console.impf.ai](https://console.impf.ai) avec votre adresse e-mail : un code vous y est envoyé. Vous pourrez ensuite ajouter une clé d'accès ou un mot de passe.
2. Ouvrez l'onglet **Clés API** et créez une clé : donnez-lui un nom, choisissez **Test** ou **Production**, et gardez les autorisations dont vous avez besoin. Une clé de production demande une confirmation avec votre clé d'accès. La clé n'est affichée **qu'une seule fois** : copiez-la aussitôt.
3. Conservez la clé sur votre serveur, par exemple dans une variable d'environnement.
4. Effectuez votre premier appel.
5. Consultez ce qu'il reste de votre quota du jour.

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

> L'API n'envoie aucun en-tête CORS : une page web ne peut donc pas l'appeler. Appelez-la depuis votre serveur, et ne mettez jamais une clé dans une page web, dans le bundle d'une application ou dans un dépôt de code.

## Clés et authentification

Chaque appel transmet une clé dans l'en-tête `Authorization` : `Authorization: Bearer tao_live_…`.

- Une clé a la forme `tao_live_…` ou `tao_test_…`. Les deux consomment votre quota quotidien ; l'environnement n'est qu'une étiquette pour votre propre usage, et seule une clé de production consomme des crédits là où les appels sont payés en crédits.
- Une clé appartient à un projet de votre organisation et à vous, son **propriétaire** : ses appels sont décomptés de votre quota. Une clé supplémentaire ne l'augmente pas.
- Les sept derniers caractères d'une clé forment une somme de contrôle : une clé mal saisie ou tronquée est refusée immédiatement (`401 invalid_key`).
- Révoquez une clé dans la console (une clé de production exige une confirmation avec votre clé d'accès). Une clé révoquée est refusée immédiatement (`401 revoked_key`).

Les autorisations d'une clé sont choisies à sa création :

| Autorisation | Permet |
|---|---|
| `chat:completions` | `POST /v1/chat/completions` |
| `models:read` | `GET /v1/models` |
| `evidence:search` | `POST /v1/evidence/search` |
| `citations:verify` | `POST /v1/citations/verify` |
| `usage:read` | `GET /v1/usage` et `GET /v1/requests/{id}` |

Un appel hors des autorisations de sa clé est refusé (`403 scope`).

## Démarrage rapide

### curl

```bash
curl -sS https://api.impf.ai/v1/evidence/search \
  -H "Authorization: Bearer $TAO_API_KEY" -H "Content-Type: application/json" \
  -d '{"query": "桂枝汤 汗出 恶风", "k": 5}'
```

### Python, avec le SDK OpenAI

Tout client Chat Completions accepte l'API comme URL de base.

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

### JavaScript ou TypeScript (Node 18+, Deno, Workers)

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

### Python, avec la seule bibliothèque standard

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

## Conversation (Chat Completions)

`POST /v1/chat/completions` (autorisation `chat:completions`) : la conversation avec le modèle, au format Chat Completions. L'API accepte un sous-ensemble documenté de ce format et le lit strictement : un champ qu'elle n'accepte pas est refusé (`400 unsupported_field`), jamais ignoré en silence.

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

| Champ | Valeurs | Remarques |
|---|---|---|
| `model` | `Tao-R1` | `GET /v1/models` liste les modèles que votre clé peut appeler |
| `messages` | 1 à 64 | rôles `system`, `user`, `assistant`, `tool` ; du texte, ou des parties de texte (`{"type": "text", "text": …}`) ; pas d'images |
| `max_tokens` ou `max_completion_tokens` | 1 à 8192 | 4096 si aucun des deux n'est indiqué ; le raisonnement de Tao-R1 est compris dans ce total |
| `temperature` | 0 à 1 | 0 donne le moins d'aléatoire |
| `top_p` | supérieur à 0, jusqu'à 1 | |
| `stop` | 1 à 4 textes | |
| `stream`, `stream_options.include_usage` | | événements envoyés par le serveur (SSE) ; l'utilisation figure dans le dernier événement si vous la demandez |
| `tools` (1 à 32 fonctions), `tool_choice` | | votre programme exécute les outils et renvoie leurs résultats |
| `n` | 1 | une réponse par requête |

La réponse est un objet `chat.completion` (ou, en streaming, des événements `chat.completion.chunk`) avec `"model": "Tao-R1"` et `"id"` égal à l'identifiant de votre requête, le même que dans l'en-tête `X-Request-Id`. Elle ne contient que les champs du protocole — rôle, contenu, appels d'outils, raisonnement, motif de fin et utilisation —, si bien que son message peut être renvoyé tel quel.

**Raisonnement.** Tao-R1 raisonne avant de répondre. Son raisonnement figure dans `reasoning_details`, sur le message de l'assistant (formats nommés `Tao-…`). Dans une boucle d'outils, renvoyez le message de l'assistant avec ses `reasoning_details` au tour suivant.

**Flux.** Un flux est une suite d'événements `data:` qui se termine par `data: [DONE]`. Un flux qui échoue après avoir commencé se termine par un événement `{"error": {…}}`.

### Appels d'outils

Le modèle peut demander à votre programme d'exécuter un outil ; votre programme l'exécute et renvoie le résultat. Chaque tour est une requête, et chacun est compté une fois : une question, une recherche et la réponse finale font trois requêtes.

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

## Modèles

`GET /v1/models` (autorisation `models:read`) liste les modèles que votre clé peut appeler. Cet appel n'est pas décompté de votre quota.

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

## Recherche de preuves

`POST /v1/evidence/search` (autorisation `evidence:search`) cherche dans le corpus complet des textes classiques et répond avec les passages trouvés.

```json
{ "query": "桂枝汤 汗出 恶风", "k": 10, "after": 200, "before": 1600, "books": ["伤寒论"] }
```

| Champ | Valeurs | Remarques |
|---|---|---|
| `query` | texte, 1 à 500 caractères | une question, des termes ou une expression |
| `k` | 1 à 50, 10 par défaut | nombre de passages |
| `after`, `before` | années, −5000 à 5000 | seulement les passages datés dans cet intervalle |
| `books` | 1 à 20 titres | seulement ces ouvrages |

## Vérification des citations

`POST /v1/citations/verify` (autorisation `citations:verify`) recherche une citation telle quelle, puis après normalisation des variantes de caractères, et indique où elle se trouve.

```json
{ "quote": "太阳之为病，脉浮，头项强痛而恶寒。", "passage_id": "shanghanlun:1" }
```

`quote` fait de 1 à 2000 caractères ; `passage_id` est facultatif et indique où la citation est censée se trouver.

La recherche et la vérification répondent sous la même forme :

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

`data.result` est le résultat propre de l'outil du corpus, et sa structure dépend de l'outil. `data.text` est le même résultat condensé pour un modèle de langage, si vous voulez le lui transmettre.

## Le quota quotidien

Chaque personne inscrite dispose d'un seul quota quotidien, partagé entre les conversations, la recherche de preuves et la vérification des citations, quels que soient la clé, le projet, l'organisation ou le modèle par lesquels passent ses appels :

| Niveau | Par jour | Simultanés |
|---|---|---|
| Standard (tout le monde) | 5 | 1 |
| Super VIP (désignés par les administrateurs du service) | 1000 | 4 |

Le quota est réinitialisé à **0 h UTC** (8 h à Singapour). `GET /v1/limits` indique votre niveau.

Ce sont les valeurs par défaut. Les administrateurs du service peuvent modifier les deux valeurs d'un niveau, ou attribuer à un compte des valeurs propres à la place de celles de son niveau : `GET /v1` indique les valeurs en vigueur de chaque niveau, et `GET /v1/limits` les vôtres (`own`, lorsque votre compte a des valeurs propres).

- **Décompté :** une requête admise et transmise au service, qu'elle obtienne une réponse, échoue ou dépasse le délai, ou que vous partiez avant sa fin ; et toute requête qui a pu s'exécuter (une connexion coupée pendant son exécution, un outil en échec pendant qu'elle tournait).
- **Non décompté :** une requête refusée avant de s'exécuter (à cause de son corps, de son autorisation ou d'une limite) ; une répétition servie avec la réponse précédente (`Idempotency-Key`) ; une requête que le service déclare avoir refusée sans l'exécuter — la réponse indique alors `nothing was counted`.

Chaque réponse à une requête décomptée indique ce qu'il reste :

```text
X-Tao-Quota-Limit: 5
X-Tao-Quota-Remaining: 3
X-Tao-Quota-Reset: 1795910400
```

`X-Tao-Quota-Reset` donne le prochain 0 h UTC en secondes Unix. Un quota épuisé renvoie `429 daily_quota_exceeded`, avec un en-tête `Retry-After` qui court jusqu'à minuit UTC.

## Limites

| Limite | Valeur | Refus |
|---|---|---|
| appels par clé | 60 par minute | `429 rate` |
| en cours par clé | 2 | `429 concurrency` |
| en cours par organisation | 4 | `429 concurrency` |
| en cours par personne | 1 (super VIP : 4) | `429 user_concurrency` |
| appels par personne et par jour | 5 (super VIP : 1000) | `429 daily_quota_exceeded` |
| corps d'une requête | 64 Kio | `413 too_large` |

Les deux limites par personne du tableau sont des valeurs par défaut : `GET /v1/limits` indique les vôtres.

Chaque `429` comporte `Retry-After`, en secondes.

## Répéter une requête sans risque

Envoyez un en-tête `Idempotency-Key`, de 1 à 255 caractères visibles, avec une requête POST. La même clé d'idempotence avec la même requête, dans un délai d'un jour, dans le même projet et le même environnement, reçoit la première réponse (`Idempotent-Replayed: true`) et n'est décomptée qu'une fois, quelle que soit celle de vos clés API qui l'envoie.

| Cas | Réponse |
|---|---|
| une autre requête avec la même clé d'idempotence | `422 idempotency_conflict` |
| la première est encore en cours | `409 request_in_progress`, avec `Retry-After: 1` |
| la première s'est terminée sans résultat connu | `409 request_outcome_unknown` : elle n'est pas réexécutée |
| la première était un flux | `409 stream_replay_unavailable` : un flux n'est ni conservé ni réexécuté |
| la première a été refusée avant de s'exécuter | la répétition s'exécute |

Utilisez une nouvelle clé d'idempotence pour chaque nouvelle requête, et la même lorsque vous réessayez la même requête.

## Erreurs

Une erreur est un JSON contenant l'identifiant de la requête et un objet `error` :

```json
{ "id": "req_…", "error": { "type": "rate_limit", "code": "daily_quota_exceeded", "message": "your daily allowance of 5 requests is spent; it renews at 00:00 UTC" } }
```

| Statut | `type` | Quelques `code` | Réessayer ? |
|---|---|---|---|
| 400 | `invalid_request` | `json`, `field`, `unsupported_field`, `unsupported_content`, `type`, `length`, `range`, `value`, `idempotency_key` | non : corrigez la requête |
| 401 | `authentication` | `missing_key`, `invalid_key`, `revoked_key`, `expired_key` | non : corrigez la clé |
| 402 | `insufficient_credits` | `credits`, `project_limit` | après avoir ajouté des crédits |
| 403 | `permission` | `scope`, `user_binding_required`, `member_suspended`, `user_suspended`, `model_access` | non |
| 404 | `not_found` | `model_not_found`, `request`, `path` | non |
| 409 | `conflict` | `request_in_progress`, `request_outcome_unknown`, `stream_replay_unavailable` | `request_in_progress` seulement, après `Retry-After` |
| 413 | `invalid_request` | `too_large` | non |
| 422 | `invalid_request` | `tool_refused`, `idempotency_conflict` | non |
| 429 | `rate_limit` | `daily_quota_exceeded`, `user_concurrency`, `rate`, `concurrency`, `address`, `model_busy` | oui, après `Retry-After` |
| 502, 503, 504 | `unavailable` | `model_error`, `model_unavailable`, `model_timeout`, `model_stalled`, `tool_failed`, `corpus`, `corpus_timeout` | oui, avec un backoff |

Le message d'un échec indique s'il a été décompté (`nothing was counted` ou `counted`), tout comme `X-Tao-Quota-Remaining`. Chaque réponse comporte `X-Request-Id` : journalisez-le, et indiquez-le lorsque vous nous écrivez.

## Utilisation, limites et historique

- `GET /v1/limits` : votre clé, son débit, ce qui est en cours, le mode de paiement des appels, et votre quota (`user_quota` : `tier`, `limit`, `concurrency`, `own`, `used`, `in_flight`, `remaining`, `reset_at`).
- `GET /v1/usage?from=YYYY-MM-DD&to=YYYY-MM-DD` (autorisation `usage:read`) : les appels du projet de votre clé, les appels décomptés, les échecs, les refus et les tokens, par jour, produit et environnement. Les deux dates valent aujourd'hui par défaut, en UTC.
- `GET /v1/requests/{id}` (autorisation `usage:read`) : l'enregistrement d'une requête — son produit, son modèle, son résultat (`succeeded`, `failed`, `cancelled`, `unknown`, `released`), si elle a été décomptée et ses tokens —, conservé sept jours et accessible aux clés de son propriétaire dans son organisation.
- `GET /v1`, sans clé : la description du service — ses produits, ses modèles, les niveaux du quota et l'adresse de ce guide.

## Bonnes pratiques

- Gardez les clés sur votre serveur. Utilisez une clé par service ou par environnement, afin de pouvoir en révoquer une sans arrêter les autres.
- Quand vous réessayez un POST, envoyez la même `Idempotency-Key` : une nouvelle tentative n'est alors jamais exécutée ni décomptée deux fois.
- Ne réessayez que ce qui peut réussir plus tard — `429` et `5xx` —, après le `Retry-After` indiqué, ou avec un backoff exponentiel et un peu de gigue (jitter). Ne réessayez pas un `400`, `401`, `403` ou `422`.
- Surveillez `X-Tao-Quota-Remaining`, et gardez des boucles d'outils courtes : chaque tour est une requête.
- Diffusez les longues réponses en streaming, pour que vos utilisateurs les voient s'afficher au fur et à mesure.
- Considérez un résultat `unknown` comme décompté : il l'a été.
- Citez les passages sur lesquels repose une réponse : `data.citations` et `passage_id` indiquent où se trouve chacun d'eux.

## Données et confidentialité

- Conservés pour chaque requête, pendant sept jours : son produit, son modèle, son résultat, si elle a été décomptée, et ses tokens. Aucun prompt ni aucune réponse n'est conservé, sauf la réponse d'une requête idempotente, pendant un jour, pour répondre à sa répétition.
- Les messages de conversation sont envoyés, via une passerelle privée, au fournisseur du modèle pour qu'il y réponde. Rien d'autre de votre part ne les accompagne : ni clé, ni cookie, ni en-tête.
- Les réponses sont des matériaux de recherche sur des textes classiques, pas des conseils médicaux.

## Aide

Lorsque vous nous écrivez, indiquez le `X-Request-Id` de l'appel, ainsi que l'identifiant de votre compte et celui de votre organisation — tous deux sont affichés dans la console. La console affiche aussi votre quota, vos dernières requêtes et votre utilisation par jour.
