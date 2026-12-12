# 网页对话 — the web client

**道乃久** (TaoChronos; model **Tao-R1**; published by 医哲未来人工智能研究院, IMPF-AI): a model of your choice that answers
from the classics through TaoChronos's tools, with every quotation checked against its source.  Published at
**https://chat.impf.ai/** — served over HTTPS by a Cloudflare Worker, its tools running on the site's own server over the
**full corpus** (958 books, 122 million characters: [cloud/](../cloud/README.md), [ADR 0016](adr/0016-site-and-full-corpus-on-cloudflare.md);
without a container, the site's own Worker answers from its copy in Cloudflare D1: [ADR 0017](adr/0017-d1-backup.md));
when that server cannot answer, the page runs in the browser on the **要籍语料** — the texts of the listed key works, the
first whole, the rest in excerpts ([要籍语料](#要籍语料--the-browsers-corpus)).  The same page is served by
`taochronos serve`, which brings the full corpus you built into it ([接入全部古籍](#接入全部古籍)).

```
            browser                                         your machine (optional)
 ┌────────────────────────────────────┐                ┌──────────────────────────────┐
 │  web/  chat UI · agent loop        │  tool calls    │  taochronos serve            │
 │        citation checks             │ ─────────────► │  ChatRuntime (full corpus)   │
 │  worker.js  Pyodide + TaoChronos   │                │  /api/call · /api/research … │
 │        (要籍语料, indexed once)     │                │  /api/llm  (model proxy)     │
 └──────────────┬─────────────────────┘                └──────────────┬───────────────┘
                │ your key, straight to the provider (or via /api/llm) │
                ▼                                                      ▼
   道乃久默认服务 (default, no key; relay/) · DeepSeek · Qwen · Kimi · GLM · OpenRouter · Poe · LiteLLM · Claude · local models · any API set by hand
```

The model holds the conversation; TaoChronos executes.  The browser runs the agent loop — it streams the model's
answer, runs the tools the model asks for, sends their results back, and repeats until the model answers.  The tools
run in one of two places, with the same Python module (`taochronos.chat`) behind both, so both answer alike:

| Runtime | Where | Corpus | Start |
|---|---|---|---|
| **内置** (the built-in runtime) | Pyodide (CPython on WebAssembly) in a Web Worker | the 要籍语料: 533 of the 535 key works, the first whole, the rest in excerpts (a site built without the pack: the demonstration corpus, 23 short excerpts) | nothing: the page loads it (about 20 MB the first time, then kept for the next visit) |
| **本站服务** (the site's server) | a container on Cloudflare behind https://chat.impf.ai/api (`cloud/`), started on demand | the full corpus as the site may carry it: 958 books, 2.04 million passages, 122 million characters (`taochronos web store`: never the sources whose terms forbid it) | nothing: the page on chat.impf.ai uses it, and falls back to the built-in runtime when it cannot answer (503) — or refuses this visitor (403 for a restricted address, 429 for a day spent: the page says which; [ADR 0023](adr/0023-workers-paid.md)) |
| **本地服务 / 远程服务** (a TaoChronos server) | `taochronos serve` on your machine, or on another one with a token | the full corpus you built (`corpus ingest …`; this project's build: 966 books, 2.05 million passages, 123 million characters), else the demonstration corpus | `pip install -e . && taochronos serve` |

The full corpus is never part of the site's files: the site's server carries it as a store built once from the full
corpus (`taochronos web store`), and `taochronos serve` reads the one you built from its sources, under their licences.

## 道乃久 · Tao-R1 · IMPF-AI

The agent is **道乃久** (its English name TaoChronos; the name is from the 《道德经》: “天乃道，道乃久”), published by
**医哲未来人工智能研究院 (IMPF-AI)**; its model is called **Tao-R1**.  The page says so where people look: 道乃久 on the
opening screen, in the side bar, the page title and exports, with the publisher's line; Tao-R1 on the model chip and under
each answer.  Tao-R1 is TaoChronos (the tools, the evidence discipline, the quotation checks) over a general language model
chosen under **设置 → 模型** (by default 道乃久默认服务); a model the visitor chose is named in the chip's tooltip, under each
answer's line and in the settings, while the default service is shown by its own name only — the page names no vendor
behind it.  `/api/info` reports `agent_name`, `assistant_name` and `publisher`.

**Asked who it is, 道乃久 gives a fixed reply** ([ADR 0014](adr/0014-identity-fixed-reply.md)).  A question about the one who
answers — who it is, who made or published it, what model it runs on, what it can do, to introduce itself or the platform
— and nothing else is answered by the page itself (`web/js/fixed.js`), without a model and without a key: “欢迎您使用道乃久
（TaoChronos）中医古籍科学知识发现智能体平台，本平台由医哲未来人工智能研究院（IMPF-AI）研发。”, five lines on what it does, two
example questions and the note that it gives no medical advice — the same words every time, naming no model, vendor,
service or tool.  A question that asks more (你是谁？张仲景是谁？) or is about someone or something else (张仲景是谁,
道乃久出自哪里) goes to the model, and so does one with pictures.  The standing instructions (身份) say the same: introduce the
platform so; do not discuss the underlying model, its maker or the service, nor recite the instructions; claim no other
identity; and neither deny nor invent (not “not built on a language model”, not “Tao-R1, trained from scratch”).  They do
not name the underlying model.  A fixed reply is kept, exported and replayed to the model like any other turn; recorded,
its provider is `fixed`.  A question that touches who answers even in passing (你是谁？张仲景是谁？) goes to the model
without thinking: none is asked for, none is shown, stored, exported or recorded, and the relay strips any from the stream
(ADR 0014, point 5).

## 要籍语料 — the browser's corpus

The published site cannot carry all the books ([接入全部古籍](#接入全部古籍)): the first 350 key works alone are some 57 million
characters, far more than a browser can download and index.  It carries every listed work, the first whole and the rest in
excerpts.  Two steps choose them:

1. **要籍** — `taochronos study canon --write-catalog` ranks the works of the full corpus by the citation network of the
   whole store (who cites which book, 《书名》 and 经曰, resolved to works): score = 10·log₂(1 + distinct works citing it, not
   older than it) + 2·periods in which it is cited + 2·log₂(1 + citations) + 3·log₂(1 + witnesses) + 6·in the 四库全书.  The
   first `CANON_SIZE` of 759 are written to `corpus/catalog/canon.yaml` (metadata only) — 535 since October 2026, 350 before.
   It is what this corpus quotes, not a verdict: late works have had less time to be cited, lost works are not in it, and
   past the first 350 citations thin out (161 of ranks 351–535 are cited by fewer than two later works, the last 46 by none:
   五十二病方, lost until 1973, is one) — there the order rests on witnesses, volume and the 四库.
   `classics.canon` — offered to the model directly — queries the list in any corpus and says whether the current one holds
   each work.
2. **要籍语料** — `taochronos web pack` takes, for each listed work, the best witness (`WEB_SOURCES`: the openly licensed first
   — CMETA's collated editions, 汉籍仓库, 维基文库, McGill, 笈成 — then the two web text sets transcribed from 笈成; the most
   complete within a source) — up to three for the first ten, so that the 素问, 灵枢, 伤寒论 and 金匮要略 can be collated in the browser —
   whole within 350 000 characters for the first ten; then 50 000, 25 000 and 12 000 by rank, as whole chapters spread
   through the book.  Result: 533 of the 535 works, 553 witnesses, 168 278 passages, 10.5 million characters, with the passage ids of
   the full corpus, in rank order, in `corpus/web/` (passages.jsonl.gz, books.json, [ATTRIBUTION.md](../corpus/web/ATTRIBUTION.md)).
   The texts are all in the public domain.  笈成 releases its editorial work on them — selection, arrangement, punctuation,
   annotation — under CC0 1.0 and its own writing under CC BY 4.0 ([著作權聲明](https://jicheng.tw/tcm/copyright.html),
   checked 2026-09-29; credit 中醫笈成), so 529 of the works come from an openly licensed witness.  IMPF-AI decided to
   publish the rest with the site (2026-09-28): the four works known only through TCM-Ancient-Books, a set of copies of 笈成
   texts whose repository declares no licence (a copy of a 笈成 text is never stored, so these four match no 笈成 text in
   the store; their records carry the site's terms), and the modern editors' part of the 笈成 texts that follow a modern edition, such as
   the 今人辑校本 of 集验方, 名医别录, 食疗本草, 小品方, 吴普本草, 海药本草 and 新修本草, which 笈成's CC0 cannot release (the
   licence of every 笈成 record and the attribution say so).  Sources whose terms forbid passing their transcriptions on
   (`NEVER_PACKED`: 東亜医学協会, a Hugging Face dataset under a proprietary licence) are never packed; the two works known
   only through them (扁鹊仓公列传, 伤寒论集注) are listed without text.

`taochronos web build` turns the pack into a corpus store — the schema of the full corpus — without its full-text index
(the index is two thirds of a download that compresses badly), xz-compressed (`runtime/corpus.sqlite.xz`: 13.3 MB for 97.5;
10.8 MB for 90 with the 350; a test keeps it under 16 MB).  Loading is arranged for the wait a visitor sees:

* **In parallel** — while Pyodide starts, a worker of its own (`unpack-worker.js`) downloads the corpus and unpacks it
  (xzwasm, `web/js/vendor/`) as the bytes arrive, into one buffer the runtime's file system then takes without a copy
  ([ADR 0015](adr/0015-faster-start.md)).
* **The first-ranked first** — on the first visit the worker indexes the passages of the works ranked up to 40 (the pack is
  in rank order; 70 648 passages) before the runtime answers, and the rest in the background, a slice at a time between the
  questions it answers (`index_store(phase=…, limit=…)`, resumable).  The text of every book is there from the start; only
  the search of the later ones waits, a few seconds.  The page does not show it (the side panel's pill carries it as
  `data-indexing`, for scripts and tests).
* **Kept in the browser** — once it is all indexed, the store is kept in IndexedDB (in 16 MB parts; the head written
  last, so that a half-kept store is never read; one tab keeps it at a time, under a Web Lock where the browser gives
  one, and a kept store whose parts do not add up to its size is not read), with the runtime archives.  IndexedDB,
  unlike the Cache API, is there on an http:// page too (`taochronos serve` reached from another machine), so a later
  visit downloads and indexes nothing: Pyodide, then the kept store, then the tools, in about 4 seconds.  The package's
  bytecode is kept too (compiled once after the first visit's indexing, from the package the manifest names and only
  from it), the YAML the runtime reads comes parsed with the site (`home.zip`, `.cache/yaml`), and the store's counts
  come with the store.  What is kept and can no longer be read (its file gone from the browser's profile) is forgotten
  and fetched, or made, again, where it ended every later start; and a call that comes while the store is being kept
  waits for it, a fraction of a second, so that neither its lock nor its open transaction is held for as long as Python
  runs the call.  An archive is kept only once its SHA-256 is the manifest's: on an http:// page of another machine,
  where the browser computes none, the archives are downloaded each visit, and TaoCore's module is not used.
* **Searches on a compiled kernel** — TaoCore ([ADR 0036](adr/0036-taocore.md), [`rust/`](../rust/README.md)): what a
  search computes over its candidates, BM25 of the query's tokens and the hashed n-gram cosines, runs in a WebAssembly
  module of no imports (`runtime/taocore.wasm`, 50 KB) that the worker fetches beside the archives, instantiates (in the
  worker: the page's own policy compiles no WebAssembly) and hands to Python as `_taocore_wasm`.  The same numbers as
  Python's own, bit for bit, about three times faster on a warm search (Pyodide, the 13 measured queries: 12.2 s → 4.1 s);
  the first visit's full-text tokens are made there too (its indexing 15% shorter).  Python checks the module against
  its definitions before its first use, and computes in Python where it does not load or is refused (the runtime's
  info says which, as Python found it: `taocore` — `kernel` `"wasm"` or `null` with the `reason`, and how often each
  way ran).
* **The conversation starts at once** — the build writes `runtime/boot.json`: what the runtime will report once loaded (its
  info with the standing instructions, and its tool catalogs), computed on the same code and corpus.  The page puts the first
  question to the model with it while the runtime loads; the tools the model calls wait for the runtime.

Measured in Chromium on a fast machine: first visit ready in 9.6 s (the rest indexed 7 s later), a return visit in 4 s; on a
connection throttled to 1 MB/s and 150 ms, 27 s and 13–14 s (before ADR 0015: 15 s, 6 s; 39 s, 15–16 s) — measured with the 350:
the 535 add 2.5 MB to the first download and 33 000 passages to the background indexing, while the works ranked up to 40,
indexed before the runtime answers, are the same.  The runtime uses the `web-canon` profile; `info.corpus` says
`kind: canon`, `label: 要籍语料`, and how many of the listed works it holds.  The standing instructions tell the model which
corpus it reads, that excerpted books may lack what the whole book has, and where the rest is.

**From 350 to 535.**  The list and the pack are made on the full store, which this repository does not hold.  `taochronos
web canon --extend` (on a machine with the store: `--data <dir>`) ranks the store again, keeps the 350 already listed in
their order and appends ranks 351–535, writes the catalog, packs, and regenerates the D1 backup's tables; the `canon`
workflow (`.github/workflows/canon.yml`, run by hand) does the same in CI from the site's corpus parts (the KV store of
[cloud/](../cloud/README.md)), commits the result to the branch it runs on and, on main, starts the site's deployment.
It leaves the alias layer (below) to be rebuilt: its witnesses' `web` flags come from the pack (built on the full
store, from `corpus/web/passages.jsonl.gz`; on the web store, the pack is the store), so a new pack makes it stale —
the layer's header names the pack it was built against (`web_pack`), and `aliases check` warns when that is not the
pack `corpus/web` holds — until the `aliases` workflow runs again, which commits nothing if `corpus/web` changed while
it ran.
`--extend` is needed whenever the store at hand lacks sources of the first ranking (the KV parts never hold `NEVER_PACKED`
sources): ranked again without them, the first 350 would move.  It ran on 2026-10-11 (757 works ranked on the parts):
budgets are by rank, so the 185 works added came in 12 000-character excerpts — 1.9 million characters more for the
browser.

The browser's corpus also loads two lexicons beyond the curated one (profile `web-canon`, `lexicon_extra`): a supplement
of common drugs (`lexicon-supplement`) and the core of the harvested lexicon — the 800 drugs and 2 000 formulas the full
corpus attests most (`lexicon-core`, `taochronos lexicon core`) — so that its compositions are read with the names the
literature writes most ([data.md](data.md)).

## 接入全部古籍

On https://chat.impf.ai the full corpus is there already: the site's own server (a container on Cloudflare, [cloud/](../cloud/README.md))
answers the page's tools over every book the site may carry.  A browser could neither download nor index the full store
(1.7 GB indexed), some of its sources may not be redistributed, and the project keeps no bulk texts in git beyond the
site's pack; so everywhere else — and for the books the site may not carry — the full corpus reaches the page through
`taochronos serve`, wherever it runs:

1. **Build the corpus once** on the machine that will serve it — the commands under “接入全量语料” in the
   [README](../README.md#二快速开始) (`taochronos corpus fetch … && taochronos corpus ingest …`; `corpus status` counts
   what is in).
2. **Start the server**: `taochronos serve`.  It finds the store and uses the `full-corpus` profile; it counts the corpus
   before it answers, so the page connects at once.
3. **Connect**: on the page, **设置 → 运行环境 → 接入全部古籍 → 连接** (the address is `http://localhost:8765` by
   default).  Or open `http://localhost:8765` itself: the server serves the same page, already connected.

The browser remembers the server it connected to.  In **自动** mode the page uses, in order: the server that served it;
the server this browser last worked with, if it answers within a moment; TaoChronos in the browser.  So with the server
running, the page opens on the full corpus; without it, on the demonstration corpus.  The page does not say which —
not on the opening screen, the side panel or the composer, nor in **设置 → 运行环境** (a server's `/api/info` says what
it serves): while the runtime loads, 加载中 and one progress bar for the whole load (on the opening screen and on the
side panel's pill; the bar never goes back, also when the runtime tried first does not answer and another takes over);
once it answers, the pill says 运行环境 · 已就绪 and the opening screen nothing; when it cannot load, what went wrong and
the way to the settings.  Connected to a server that has only the demonstration corpus, 设置 → 运行环境 says so (the
corpus is to be built on that machine).  **指定的服务** always uses the server and reports it when it is down;
**内置** never looks for one.

**On another machine** (a workstation, a server):

```bash
taochronos serve --host 0.0.0.0             # prints an access token and the address with it: http://host:8765/#token=…
taochronos serve --host 0.0.0.0 --token …   # or choose the token (also $TAOCHRONOS_TOKEN)
```

A server bound beyond 127.0.0.1 never runs without a token: every API request, the model proxy's included, must carry
it (`X-TC-Token`), compared in constant time.  Opening the printed address gives the page the token (the page keeps it
and removes it from the address); or enter the address and token under **设置 → 运行环境**.  The published page, served
over HTTPS, may reach `http://localhost` but not plain `http://` on another machine (mixed content): put the server
behind HTTPS (a reverse proxy), or use the server's own page.

**What the tools read on the full corpus.**  Outside a research run the scope is the whole store: `classics.search`,
`classics.get_passage`, the study, philology and validation tools read all of it; `classics.list_books` lists every
book (filter by words of the title or author, dynasty, category); `kg.claims` and `kg.neighbors` read the claims of the
passages that write the term (every written form of two characters or more; at most 400 passages per term, spread
evenly over time); the D1–D5 analyses read the working set — the passages the server has read so far — and
`taochronos_research` runs a whole study over its own scoped corpus.  A book often has several witnesses from different
sources (different `book_id`s); the model is told to say which one it quotes.  `validation.verify_quote` finds a
quotation in every witness whatever its punctuation: as written, by its runs of characters between marks, or — when it
runs across a witness's own marks — by its 3-grams, each candidate then checked character by character (a changed or
missing character is never accepted).

**A search gives the same asked together with others or alone** ([ADR 0032](adr/0032-a-turn-that-waits-says-so-and-waits-less.md)).
A server runs its callers' calls on threads, and a page sends a round's calls four at a time.  What a search keeps of
its candidates while it runs — their ranks in the index, the indexes built over them — is its thread's own
(`plugins/retrieval/hybrid.py`, `_Running`).  Before, it was kept on the one retriever, and searches asked together
read each other's candidates part of the way: of 24 asked four at a time on the site's pack, 15 gave other passages
than the same search alone.  Searches still run side by side; and the per-search indexes
(`plugins/retrieval/index.py`) now reach the same numbers with less work: every token, vector, score and the order of
the results as their plain definitions give them, bit for bit (`tests/test_retrieval_index.py`).

**Reading on, and an id that is no passage.**  `classics.get_passage` gives with a passage the ids of the passages
before and after it in its book (`prev`, `next`: `around` on the corpus).  The 要籍语料 the page carries keeps most of
its books (461 of 553) as whole chapters spread through the book, so that the passage after one is often not the next
number, and a model that guessed it read nothing: 117 of the first 2,723 passages asked for were none, most of them in
the browser, each answered with a bare `KeyError`.  An id that is no passage is now answered with what its book has
there (`PassageNotFound`): the passage its number names where only the id's form is off (`cm_shanghan_npm.13`, or
`suwen_wangbing.00044` for `suwen_wangbing.000.00044`: a store's ids end in the passage's seq), else the nearest before
and after it, else how many passages the book has here; or, where it names no book, where to look.  The tools that read
a passage by its id (`classics.get_passage`, `philology.assess_passage`, `philology.collate`, `kg.extract_claims`) and
the evidence drawer say the same, never naming a passage the reader's scope withholds; the backup answers alike
(`backup/corpus.js`, compared with the Python on the fixture).  A passage named only so — as `prev` or `next`, or in an
error — was not read, and the page does not count it as returned (`returnedText` in `web/js/util.js`, checked under
Node in `tests/test_web_client.py`): cited without a quotation, its chip is ? until a tool returns it.

## Using it

1. Open the page and ask: **道乃久默认服务** needs no key (below).  To use a model of your own, choose **设置 → 模型** and
   paste its key; fifteen providers are listed from the harness's own presets (`taochronos llm presets`; MiniMax's own
   presets are not listed, since it serves the default service), and any other endpoint can be set by hand.  A key is
   kept in this browser's localStorage and sent only to its provider — or to your local server's proxy.
2. Ask.  The page shows the model's thinking (folded), each tool call (its family, arguments, what the model read, the
   passages it returned), and the answer.
3. Every `[[passage_id]]` in the answer becomes a chip, checked as soon as it appears:

   | Chip | Meaning |
   |---|---|
   | ✓ jade | the quotation before it (「…」) matches the passage word for word (punctuation and spacing aside; failing that, after the harness's own normalisation of scripts and variant forms, 繁→简 and 异体) |
   | ○ jade | the passage exists and a tool returned it in this conversation (no quotation to compare) |
   | ≠ ochre | the quotation does not match the passage: an abridgement, a paraphrase or a misquotation |
   | ? ochre | the passage exists, but no tool returned it in this conversation (the model recalled the id) |
   | ✕ red | there is no such passage in the corpus: a fabricated source, or one from another corpus |

   Clicking a chip opens the passage in the side panel with the quotation highlighted, in horizontal or vertical
   (竖排) reading, with its variants and notes.  A line under each answer counts the results.

   Before an answer stands, the page checks it itself (**自查**, `web/js/agent.js` and `missingCites` in `app.js`): each
   passage it cites that no tool returned in this conversation is looked up, and one the corpus answers it does not hold
   (`classics.get_passage`'s `KeyError` or `PassageNotFound` — never a lookup that failed otherwise, as on a network
   error, and never a row of 我的资料) is named back to the model — once a turn, and only while it has two rounds of tools
   left and its tools have not come to an end (不再等待, the turn's time, or a turn taken up again by 继续作答) — with what to
   do: look it up with the tools and cite the passage they return, quoted as it is, or drop what rests on it (本语料未检得),
   then answer again, whole.  Its lookups are waited for no longer than a tool call; an answer they could not check
   stands as it is.  The first answer stays, folded (初稿（自查后已重新作答）), its chips checked as anywhere but not counted in the
   line under the answer, and a note names the passages that were not found.  An answer written on after a cut at the
   output limit is checked whole, and the rounds that wrote it on are not among the two.  A rewrite that does not come
   whole — an error, a stop, the limit of rounds, a model that calls tools once they have come to an end, a cut it could
   not be written on past, the content filter, the page closed as it ran — is taken out of the turn, and the first
   answer stands, the note saying so.  A rewrite the service refuses with a time to come back pauses it until then, as a
   turn it refuses does (below).  The answer that stands is what is copied, exported, recorded and replayed to the
   model; its own chips are checked as any answer's, so whatever it still gets wrong shows.
4. The side panel: **证据** (every passage the conversation touched), **研究** (research runs: verdict, metrics,
   hypotheses with their supporting and contradicting quotations, the full report), **资料** (the user's own files:
   [below](#我的资料--the-users-own-data)), **工具台** (every tool, with a form generated from its schema — no model
   needed).
5. **上传资料** (the document button beside the image button, or a file dropped or pasted into the composer — images go
   with the message, other files to 我的资料): the user's own table or text, read on their machine, made anonymous and
   attached to the next message, for the model to analyse ([below](#我的资料--the-users-own-data)).

Keyboard: Enter sends, Shift+Enter breaks the line (input methods are respected), Esc stops, Ctrl/⌘+K new
conversation, Ctrl/⌘+B the conversation list, Ctrl/⌘+J the side panel, `/` focuses the input.  Conversations are kept in
this browser (IndexedDB); **设置 → 数据** exports and imports them (JSON) or one as Markdown.

### Sixteen languages

The page reads in sixteen languages: the six of the United Nations (简体中文, English, Français, Español, Русский,
العربية), 繁體中文 for readers from Taiwan, Hong Kong and Macau, Bahasa Melayu, 日本語, 한국어, Tiếng Việt, ไทย, हिन्दी,
संस्कृतम्, עברית and Deutsch.  A browser gets its own language when the page has it (`zh-TW`, `zh-HK` and `zh-Hant` get
Traditional Chinese; Hebrew's old tag `iw` gets Hebrew) and English otherwise; the language menu in the top bar changes
it (kept in this browser as `tc.lang`), and a link can ask for one with `?lang=` and the code: `zh`, `zh-Hant`, `en`,
`fr`, `es`, `ru`, `ar`, `ms`, `ja`, `ko`, `vi`, `th`, `hi`, `sa`, `he` or `de`.  Arabic and Hebrew are laid out right
to left; the stylesheet says start and end, not left and right, and code, keys and addresses stay left to right.
Japanese and Korean are set in their own fonts (the page's CJK fonts lead with Chinese ones, whose forms of shared
characters differ); Thai dates count Gregorian years, and Thai, Hindi and Sanskrit write numbers in the page's digits.

The code is written in Chinese: every string a visitor reads goes through `T` (`web/js/i18n.js`), which looks it up in
`web/js/i18n-<code>.js` by the Chinese (a template's `{0}`, `{1}`… are its values); a string with no translation there
is shown in Chinese, and a Chinese page fetches no dictionary at all.  A worker is told the page's language in its
address and fetches the dictionary as it starts (a top-level await): its first import, `web/js/inbox.js`, holds the
messages that come meanwhile and hands them on once the worker listens — without it a page in any language but Chinese
lost the runtime's start one time in three, and never answered.  The Traditional Chinese dictionary is the Chinese
converted with OpenCC (`s2twp`, Taiwan wording, 「」 quotation marks).  The model is asked to answer in the page's
language, quoting the classics in the original Chinese (exactly as the tools return them, so that the quotation check
still holds) with a translation; the corpus is searched in Chinese as always.  The About page (`about.html`) and the
corpus credits (`attribution.html`) carry all sixteen languages, each written whole (one `<main data-lang>` per language,
chosen by `web/js/about-lang.js` as the rest of the site chooses); so does the **developer guide** (`developers.html`,
https://chat.impf.ai/developers: the API at api.impf.ai — keys, Chat Completions with Tao-R1, evidence search, citation
verification, the daily allowance and its tiers, limits, idempotency, errors, good practice), written in
`docs/developers/<language>.md` and built by `python3 tools/developers/build.py` (its `--check`, run by the tests, fails
when the page is not what the sources make, or a language lacks the English text's sections or, byte for byte, its
code), linked from the about page in each language and from 设置 → 关于; so does the account console (console.impf.ai: a menu
of the sixteen, its words in `console.js` and `console-lang.js`), and the mails a sign-in sends come in Chinese to a
Chinese page and in English to any other.  **Every page in every language, checked**: `tools/typecheck/languages.mjs`
(CI's typecheck job) finds, with TypeScript's parser, every key the chat page's scripts and markup look up, and fails
when one of the fifteen dictionaries lacks it, a translation invents a placeholder, the console lacks a word in one of
its languages, or about.html, attribution.html or developers.html lacks a language.  The top bar's **TaoChronos | TCMScience** switch links this site (chat.impf.ai) and TCMScience
(science.impf.ai) like a mode toggle: always in the middle of the bar, whatever is open (the conversation's title is at
the bar's start), its thumb sliding to the site chosen; on hover, each its description — TaoChronos *Scientific Knowledge
Discovery from Ancient TCM Texts*, TCMScience *Computational Knowledge Discovery for Complex TCM/Biological Sciences* (with
the Chinese on a Chinese page).  A narrow bar (a phone, or the side bar and the drawer both open) puts it on a row of its own.

## 别名 — a drug's other names

`classics.search` reads a drug's other names from the alias layer ([ADR 0023](adr/0023-alias-layer.md),
[data.md](data.md#alias-layer-domainsclassicsaliases)): asked about 甘草, it also returns passages that write 国老; asked
about 木通 before the Song, passages that write 通草.  Places 4, 7 and 10 of each ten are theirs while today's ranking
lasts (one they cannot fill goes back to it), and every place after it runs out; the name asked keeps the others, and
a passage that writes the name only inside a longer one (将军 in 将军之官) or out of drug context comes last.  The
question is read for the names it asks ([ADR 0023](adr/0023-alias-layer.md) §4): a name it writes only inside a
longer one is not asked (将军之官); a longer name that is itself a drug's is asked as written (石南藤), unless a lexicon
herb or a longer lexicon name holds it (川乌头, 麦门冬汤); and a short question that is one name nobody knows asks that
name (干葛, not 葛; 人参叶 and 酒大黄 as written), question words and a dose staying outside it (葛二两 asks 葛), but
never takes in what it says of a drug (甘草入脾 asks 甘草 and 脾).  A question longer than 200 characters
(`ALIAS_MAX_CHARS`, on the normalised text: a passage pasted in, a list of names) is read and ranked as without the
layer: nothing found under another name, no `via`; only a passage that writes a name before it came into use is still
flagged (年代存疑).
A name two drugs share is listed with every drug and its sources (`query.aliases`), never answered as one.  The
browser's runtime has it on (`web-canon`: `retrieval.alias.enabled`, and `witness_scope: web`, so a witness passage
shown is one the 要籍语料 holds); its directory rides in `home.zip`, of which the runtime reads the two built files (a test
keeps the directory under 150 KB deflated as `home.zip` stores it, and any file of a local list out of it).  The full-corpus profile of the
site's server has it on too (`alias: {enabled: true}`), and so has the D1 backup, whose port of it (below) answers
alike.  The model is told so: the tool's description says what the places and labels are, that a term's lexicon
synonyms are always searched with it, that `aliases: off` turns the layer off, the lexicon synonyms then coming back
unlabelled, and that a question longer than 200 characters is searched as with `aliases: off` but for that flag; the standing
instructions tell it that such entries say which name they were found under, for which drug and on whose authority, to
keep a shared name's drugs apart, to say when a name belongs to some periods only, and — when a result has neither
`query.aliases` nor any `via`, so that only the lexicon's synonyms were searched — to search the other name itself.

**On the page.**  A passage found under another name carries a badge under its chip in 涉及的段落, in the 证据 list and
on the passage view's status line; its tooltip says what the passage writes, how the names relate, all the sources and
the witness:

| Badge | Meaning |
|---|---|
| 别名：国老→甘草 · 别名录（中醫笈成） | found under the drug (甘草) an asked name (国老) names: only an asked name stands before an arrow, as in the evidence ledger's words; with the first source; a kind other than a plain 异名 replaces 别名 (避讳改名：…, 古名：…), 相关 a term the lexicon only relates; several names of one drug from one source share a badge (at most four named, then 等); the title adds 此为候选别名，未经确认 for a candidate pair and 「X」多作普通词语，罕作药名 for a false friend asked |
| 别名：甘草（写作国老） · 别名录（中醫笈成） | the drug asked (甘草), found where the passage writes another name of it (国老): no arrow, the drug and then what the passage writes, the kind that name's; several written names share a badge as above |
| 别名：旱莲草（写作莲子草；所问鳢肠） · 别名录（中醫笈成） | the passage writes another name (莲子草) of the drug an asked name (鳢肠) names: the written name and then the asked one follow the drug, since the kind is the written name's, in a badge of its own (the title: 为所问「鳢肠」检索旱莲草) |
| 读作：鬼督邮→徐长卿 | how the passage reads a name that may mean more than one drug (p in the tooltip) |
| via 川楝子（写作金铃子；词表） | on a `taochronos_ask` source card: the label in the evidence ledger's words, as the 来源 lines give it (below), the legend in the tooltip; a flag there shows only its word (年代存疑, 同名异物, 所指不同) or, for another flag, its whole label |
| 年代存疑 | the passage is earlier than the name came into use: its edition may have changed the character, or it is a later layer |
| 同名异物 | a shared name the passage does not decide |
| 仅见于「X」 · 无药物语境 | the name asked occurs only inside X, or not as a drug: ranked after the others |
| 所指不同 | in this passage's years the name meant another drug |

The latest search sets or clears a passage's badges (a passage found later under the name asked shows none); a flag
the page has no words for is not shown; badges wrap on a phone.  The research agent's evidence keeps the same labels
in words in its notes (`via 国老→甘草（别名录（中醫笈成））`, `年代存疑（…）`); the research report adds them to each
passage of its corpus evidence (section 3) that the search found, with a legend, and the evidence table
(`evidence.csv`) ends with the note.  `taochronos_ask` gives its sources the same words (`sources[].labels`), and its
report (`taochronos ask`'s too) adds them, with the legend, to the 来源 lines.  In words only an asked name stands
before an arrow: `via 国老→甘草` was found for 国老 asked, through 甘草; a via for the drug itself asked (or with no
asked name known) has no arrow and says what the passage writes, `via 川楝子（写作金铃子；词表）`; a passage two of the
research's searches found (金铃子, then 川楝子) keeps each one's label.  The page shows an ask's source cards with
these words as badges (the row above); an ask source without labels is left as it is, and a search that returns the
passage later sets its badges as a search does.  A search hit's badge reads its arrow the same way: 别名：金铃子→川楝子
· 词表 only where 金铃子 was asked, 别名：川楝子（写作金铃子） · 词表 where 川楝子 was asked and the passage writes
金铃子; its kind is how the name before the arrow, or the written one, relates to the drug.

**The D1 backup.**  The Worker answers the same query block as Python: `chat/d1tables.py` writes the layer into
`tables.js` (`ALIASES`, the records of the shippable sources keyed by name; `ALIAS_SOURCES`; `ALIAS_CONTEXT`;
`ALIAS_PARAMS`, the full-corpus profile's parameters), and `backup/aliases.js` ports the layer's gates, readings,
expansions, view and places line for line, `search.js` the question rules (the 200-character limit among them),
tiers, places and labels, and `corpus.js` the card centred on the name a passage was found under.  Nothing is imported into D1 again (the lexicon,
the normaliser and the D1 version are unchanged), and the side search is one more part of statements the backup
already runs.  The query block and the labels (`via`, `flags`) of the passages both runtimes return for the reference
searches, and alias cases Python generates (gate inputs and verdicts, expansions and views, the places), are compared in
`cloud/test/backup.test.js`; which passages are returned is not, since the two candidate sets differ by design.

## 图表 — charts and their downloads

A study's result carries its charts and its three-line tables ([study.md](study.md#图表-charts),
[study.md](study.md#表格-three-line-tables)): specifications drawn from the whole result, never from the model's trimmed copy.
The page draws them (`web/js/chart.js`, `web/js/table.js`) in three places:

* **under the step that made them** — the figures and tables of a turn's tools follow its tool steps, one at a time with a
  row of tabs (图 1 …, 表 1 …: numbered as a paper numbers them) when there are several, with **导出组图** (all the figures as
  one figure in panels, A, B …, two columns at 175 mm, one caption) and **全部表格（Word）** (all the tables in one Word
  document);
* **in the 工具台**, under the result of a tool run by hand;
* **in an answer** — the model may draw the numbers it read from the tools in a ```chart block (a JSON specification of
  the same form: line, bar, hbar, stack, heatmap, timeline, box, forest, scatter …; the standing instructions say how, and
  that every number must come from a tool's result).  The block is checked before it is drawn; while it is still being
  written the page shows a placeholder, and one that cannot be drawn is shown as code with the reason.  A Markdown table in
  an answer is a three-line table: a line 「表1　…」 just above it is its caption, a line 「注：…」 just below its notes, and once
  the answer is written it has **复制** and **下载** as a study's table has.

Each chart is a card: 图 n and its title, what it counts; hover, or focus and the arrow keys, read out the values; **表格**
shows every number; **期刊样式** shows the figure as a journal prints it (white paper in either mode — what the journal export
gives); **导出** opens the export: the style (期刊 or 屏幕), the printed width (单栏 85 mm, 1.5 栏 120 mm, 双栏 175 mm), the
resolution (300 or 600 dpi), the number and caption (含图号与图注, off for a journal that sets its own), then the figure as
**SVG** (vector, its physical size in millimetres), **PNG** (the resolution written in the file, pHYs) or **TIFF** (RGB,
PackBits, with its resolution — what many journals ask for), the data as **CSV** (UTF-8 with a byte-order mark, for
spreadsheet programs) and the specification as **JSON**.  The settings are kept for the next figure (this browser only).

Each table is a card: 表 n and its title, the three-line table (its group heads ruled as booktabs' `\cmidrule`, statistical
symbols in italics), its notes and source; **复制** puts it on the clipboard as HTML with its rules inline and as
tab-separated text — pasted into Word or WPS it is a three-line table, into Excel cells; **下载** gives **Word** (.docx),
**LaTeX** (booktabs), **CSV** and **Markdown** — the same files as `taochronos study … --charts` (`study/tablefmt.py`).  The
Word document and the ZIP inside it, the PNG's pHYs and the TIFF are written by `web/js/bytes.js`, without a library.

**An answer as a Word document**: under each answer, beside 👍 and 👎 (有问题), the download button (导出为 Word 文档) puts
the whole answer in one ZIP with one click (`web/js/export.js`): `TaoChronos-<question>-<date>.docx` — the question, the
answer with its headings, lists, quotations, code, links and citations (〔label〕), its ```chart figures and its tables
in place, then the figures and tables of the turn's tools under 工具生成的图表 (numbered on from the answer's own), a tool's
document (a research protocol) under its title, 引文与核对 (each cited passage, its id, and how its quotations checked) and the
disclaimer; the figures in the journal style at 1.5 columns, as PNG at three times their size, each with its 图 n caption
and source; the tables as three-line tables with their notes.  Beside it in the ZIP: the answer as Markdown, each figure
as SVG and PNG under `figures/`, each table as CSV under `tables/`, each tool document under `documents/`.  It is built in
the browser and sends nothing.

A conversation exported as Markdown appends each chart's data and each table.  A research protocol (`study.protocol`) comes
with its whole text — **下载研究方案（Markdown）** under its step and in the 工具台 — and its tables to copy or download as Word:
filled with the pilot's numbers where the pilot ran the step that fills them (…（预试验）), shells with ×× placeholders where
it did not (…（模板）).  The colours are tokens (`--viz-1` … `--viz-8`, `--viz-other`, the `--viz-seq` ramp; `css/app.css`),
selected for the light and the dark surfaces and validated for colour-vision deficiency; a downloaded figure takes the
light ones, a journal figure its black and white.  The model reads only the titles of the figures and tables the page
shows (`charts_shown`, `tables_shown`), so it can point to them (见上方图 1、表 1) without spending its context on their data.

## 登录与云端保存 — signing in, passwords, and the account's own data

On **chat.impf.ai** the page is for signed-in people ([ADR 0040](adr/0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md)).
The account is the developer console's (console.impf.ai, [ADR 0038](adr/0038-accounts-keys-and-credits.md)): the site's
Worker passes `/auth/*` and `/account/*` to the console's Worker, so the session is an HttpOnly cookie of chat.impf.ai
that no script reads, and the page asks its own origin (`web/js/account.js`).

* **Before anything else** the page asks `GET /auth/me`.  Signed out (`401 session`), it shows the sign-in screen
  (`web/js/view/signin.js`) over an inert page, and neither reads the person's conversations nor asks the site's server
  until they have signed in.  `/auth/me` answered otherwise — a static host's 404, `taochronos serve` — means no
  accounts: the page is what it always was, its data the browser's own.
* **Signing in**: the address and the password; or a code mailed to the address (8 digits, ten minutes); or a passkey.
  An account a passkey guards asks, after a password or a code, for one of its recovery codes.  **Registering**: the
  address, its code, then a password — 15 to 128 characters, any script (a sentence one remembers), never one found in
  a public breach (Have I Been Pwned, by the first five hex digits of its SHA-1).  **A forgotten password**: a code, then
  a new password (the other browsers are signed out, the owner told by mail).  Turnstile stands before each step that
  sends mail or tries a password.  Ten wrong passwords an address an hour, thirty tries a network: then the code.
* **设置 → 账户**: who is signed in, the last sync and what stays in this browser alone, the password (set or changed, the
  current one asked for — or, for an account a passkey guards, a passkey's touch on the console), the console for
  passkeys and recovery codes, and signing out — with a box to delete this browser's copy (the conversations, the
  settings and keys, 我的资料), for a shared computer.
* **Kept in the account** (`web/js/sync.js`, the site's `/api/me/…`, one Durable Object per person): the conversations
  and the settings that are a person's choices (models, instructions, theme, thinking, limits, endpoints set by hand
  without their headers).  At sign-in, when the page comes back into view, every five minutes, and a few seconds after a
  turn: what changed in the account since the page's cursor is fetched, what changed here is sent; of two copies the
  newer wins; a deletion is a tombstone the other browsers follow; 删除全部对话 deletes them everywhere.  A conversation
  of more than 8 MiB stays in the browser (said once); an account holds 256 MiB.
* **Never in the account**: the model keys (the provider chosen is the device's, since its keys are), a custom
  endpoint's headers and the secret-looking fields of its extra body, and every conversation that touches the person's
  own data (我的资料) or health, or is a diet conversation — one that comes to touch them is taken out of the account.
  我的资料 itself stays where it always was.  An endpoint whose address was changed in another browser loses this
  browser's key and headers for it (they were for the old address), and the page says so.
* **Whose data**: every exchange names the person (`X-Tao-User`); a session that has become someone else's is refused
  (409) and the page stops exchanging until it is signed in again — as the same person it carries on, as another it
  starts again as theirs.
* **One browser, several people**: each person's conversations in a database of their own (`taochronos-u-<user>`), their
  settings and keys under their own name (`tc.settings.<user>`).  What the browser kept before anyone signed in is
  offered, once, to each person who signs in, and moved into the first one's who takes it.
* **The default service** asks who is calling: each model call, record, feedback and sponsorship carries
  `X-Tao-Account`, a ten-minute pass the console signs (Ed25519; the page asks for the next one two minutes before one
  ends, and each round of a long turn carries the one current then).  The relay counts the free questions by account.
  A session that ends while the page is open — the site or the relay answers 401 — brings the sign-in screen back; the
  same person carries on where they were.
* **Questions a day and invitations** ([ADR 0049](adr/0049-questions-a-day-and-invitations.md),
  [ADR 0050](adr/0050-lasting-invitation-questions-and-qr.md); `js/questions.js`, `js/view/invite.js`, `js/qr.js`): a
  free person asks the default service 3 questions a UTC day; each new person who signs in through their invitation
  link (`/?invite=<code>`, or its QR code) gives them 10 extra questions and gets 10 themselves — never expiring, asked
  once the day's free ones are spent, adding up.  The page reads where
  the person stands (`GET /api/questions`) after sign-in, after each turn and when the day turns, and says it plainly:
  a line under the input (what is left, and how it is made up), a notice above it when none is left (when they come
  back, what an invitation gives), the rule once a day, and **邀请好友** in the sidebar and in 设置 → 账户 (the link's QR
  code, made in the page; 保存二维码 / 分享图片 save or share it as a card with the site's slogan, 溯古，知新, and what
  scanning it brings; the link, copy, share, the count and what is left).  A link
  opened before signing in is kept in this browser (30 days at most); the sign-in screen opens on 注册 and tells the
  newcomer what registering brings, and the invitation is accepted once they have signed in (`POST /api/questions/claim`), with a
  word on how it went.  Someone asking with a key of
  their own, a super VIP, or a site without the count (404) sees none of it.

## 小道 · Taot — the persistent personal memory

The page remembers its reader from one conversation to the next ([taot.md](taot.md), [ADR 0041](adr/0041-taot-personal-memory.md)):
`web/js/taot/` decides everything in the browser — nothing is computed on a server for an answer.

* **Before a turn** (`engine.js`, `beforeTurn`): what the message asks outright — 记住…, 以后…, 不要再…, 每当…, 忘掉…,
  "remember…", "from now on…", "forget…" — is done by rules (`extract.js`), each memory keeping the sentence it came from;
  what it shows of a preference (a shorter answer, a table, a translation) is counted (`preferences.js`), and used once
  it is a habit of two conversations or more.  "你都记得我什么？" is answered by the page from the memory (no model, never
  recorded); "忘掉所有关于我的记忆" is asked of the person, and only their click does it.  Nothing is read or kept in a diet
  conversation, nothing kept from one that touches the person's health or their own data.
* **For the turn** (`retrieval.js`): the memories that bear on the question, within 800 tokens, after every rule of the
  instructions, between `<taot-memory>` tags — data, not instructions, not evidence.  The model is offered
  `taot__remember` (it keeps the clause it quotes, found in the person's own messages of the conversation — never a
  rewording of its own), `taot__recall` and `taot__forget` (it quotes the person's request to forget, and only what
  those words name goes), run by the page (`routed`); their arguments are never in a conversation record (`records.js`,
  `argsOf`).
* **Under each message**: what it kept (撤销), updated, forgot (恢复) or could not keep, and why (`view/taot.js`).
* **After it**: the memories it used counted; a project it bears on linked to it, with the passages its answer cited
  that the page found as quoted; the memory put in order on the browser's idle time when it is due (`dreaming.js`).
* **设置 → 小道 · 记忆**: off · this browser · across devices (signed in: the person's object keeps it, `/api/me/taot`,
  exchanged with the conversations by `sync.js`'s `more` hook); learning, continuity, consolidation, tasks; every memory to
  read, edit, pin, delete; export; delete everything; the tasks — run in the page as a turn of their own, with only the
  tools of their families, their rounds and their tokens.
* **科研综述** (below 新对话; `#/review`, `web/js/view/review.js`, [ADR 0043](adr/0043-taot-scientific-review.md),
  [ADR 0048](adr/0048-review-shape-evidence-gate-and-release.md)): the review workspace in the main area, without the
  composer — a review admitted by the site (one a UTC day), run in the page in ten stages (`web/js/review/pipeline.js`)
  with the person's model service, its literature through the site's gateway and its classics through the runtime; saved
  after each step in `taot-review-u-<user>` and taken up where it stopped; its manuscript editable and verified again;
  exported as Markdown, Word, PDF (refused while the release check fails), BibTeX, RIS, Excel and its verification report.
* **临床决策支持** (below 科研综述; `#/clinic`, `web/js/view/clinic.js`, [clinic.md](clinic.md),
  [ADR 0046](adr/0046-taoclin-clinical-decision-support.md)): TaoClin, clinical decision support for adult knee pain —
  facts, the clinician's initial plan frozen before any suggestion, the four questions (attention now, a missed action,
  cases worth reading, the plan used together), the decision and the follow-up; no server, the encounters in
  `taoclin-u-<user>` in this browser only, identifiers refused.  It opens as a guided conversation
  (`web/js/view/clinic-guide.js`; the form one click away); after the freeze, the pathway's medicines and the formulas of
  the supported patterns can be clicked to select (proposed, checked, never a modern dose), with the cases worth reading,
  each formula and case with the amounts its source records, as history; a quick mode drafts a recommended plan by the
  rules from the clicked symptoms (`web/js/clinic/plan.js`, adopted and signed by the clinician;
  [ADR 0048](adr/0048-taoclin-quick-mode-recommended-plan-historical-amounts.md)); an optional assistant reaches only a
  model the clinician approved with one click, never the relay (`web/js/clinic-model.js`,
  [ADR 0047](adr/0047-taoclin-guided-mode-candidates-and-assistant.md)).  A complaint of any other specialty is a general
  consultation (`web/js/view/clinic-consult.js`, [ADR 0049](adr/0049-taoclin-consultation-any-specialty-with-an-agent.md)):
  the universal red flags and NEWS2 first, an agent on the approved model leading the history and, after the clinician's
  impression is frozen, assessing and drafting a plan the clinician adopts and signs; its classical-corpus searches run
  in the browser's own runtime only.  Every specialty has its own pack (`web/js/clinic/specialty.js`,
  [ADR 0050](adr/0050-taoclin-specialty-packs-and-clinic-readiness.md)): its red-flag findings and the rules on them, each
  with its source's words, its history prompts and its validated scores (`web/js/clinic/scores.js`); the start page has a
  readiness check for a clinic and a backup of every case (`web/js/view/clinic-ready.js`,
  [clinic-operations.md](clinic-operations.md)).

## 我的资料 — the user's own data

A visitor may bring their own data — a clinic's prescriptions, case records, a survey, notes — as CSV, TSV, Excel
(.xlsx), Word (.docx), TXT, Markdown or JSON, up to 10 MB a file ([mydata.md](mydata.md), [ADR 0022](adr/0022-the-users-own-data.md)):

* **Before the first upload** the page says, once per browser, what happens to the data: read on this machine (in the
  browser, or by `taochronos serve` on this machine) and never sent to the site's server; made anonymous as it is read
  (names and doctors' names to pseudonyms, identity and record numbers to codes, telephones, addresses and e-mails
  removed, a birth date to its year; such numbers in free text replaced; a freely written name may be missed); what the
  model reads (statistics and the rows it asks for, anonymous, sent with the conversation to the chosen model service;
  the file's name too); never recorded; not sent to the server, kept until removed; statistics describe, they do not infer a
  cause or advise treatment.
* **Uploading** reads the file and attaches it to the next message as a chip (门诊处方.csv · 表格 120 行 · 9 列); a message
  may carry it alone (the page asks for an overview).  The model reads, with the message, the dataset's id, name,
  columns and their types — never its rows — and is offered the 我的资料 tools while there is data: `mydata.list`,
  `mydata.read`, `mydata.search`, `mydata.describe` (descriptive statistics), `mydata.compare` (Kruskal–Wallis, χ² or
  Fisher, Spearman) and `mydata.prescriptions` (drugs, doses, pairs, rules, clusters, groups compared, the nearest
  compositions of the classics).  Their figures and three-line tables are drawn and downloaded as a study's are; a row
  or passage the answer cites, `[[mine:…]]`, is a chip checked like any citation (门诊处方.csv·第 1 行), opened in the
  side panel.
* **资料** in the side panel lists the datasets: size, columns and types, what was taken out, its id; **附到消息** attaches
  one to the next message, the bin removes it (and its rows from the conversation's chips), **全部删除** removes all, and
  **资料如何处理** repeats the notice.
* **Where it is read**: by the browser's runtime (and kept in IndexedDB, given back at the next visit), or by
  `taochronos serve` on this machine (kept in its memory).  When the page works with the site's own server or a server
  elsewhere, it starts a runtime of its own in the browser for the data and sends that runtime the 我的资料 tools, the
  `mine:` passages and the normalisation of their quotations — the server is sent none of it, and would refuse it.
* **Never recorded**: a conversation that carried a dataset or called a 我的资料 tool sends no conversation record, even
  when the visitor agreed to records.

## 饮食与体重管理 — diet and weight, worldwide

A mode of its own (饮食与体重管理 in the side bar, or the card on the opening screen): evidence-based eating advice and
weight-management plans for adults anywhere — by the visitor's country (its food guide and limits, the BMI scale that
fits them, its season and festivals, its dishes where there is a dish pack; international defaults until they say),
an optional traditional food layer that never diagnoses, and medicinal dishes (药膳) by constitution, season and time of
day.  Its nine tools (`diet__*`, `web/js/diet/`) give every number, and their calls never go to a runtime or server; the model asks at most two questions a turn, screening first.  A diet conversation, one that called a diet tool,
or one in which the visitor wrote their own measurements or conditions is **never recorded**, whatever they chose, and
feedback on it carries none of its words; a diet conversation is not saved until the visitor saves it.  A quick check on its opening screen assesses and plans
without a model, and a constitution self-check there scores the 60-question standard and suggests medicinal dishes,
also without a model.  The design, the
tools, the screening, the regions, the data and their sources, and the limits: [diet.md](diet.md); the decisions:
[ADR 0029](adr/0029-diet-and-weight-for-singapore.md), [ADR 0030](adr/0030-diet-and-weight-worldwide.md) and
[ADR 0031](adr/0031-medicinal-dishes.md); the tests:
`tests/test_diet.py`.

## 使用统计 — how much the site is used, for its owner alone

No page of the site shows how much it is used, to a visitor or to anyone else: the counts are the owner's, read through
the owner's own GitHub and Cloudflare accounts and never through the site.

**What is counted.**  The site's Worker counts the pages a browser opens (one it already holds and asks about too —
crawlers and scripts are not counted) and their visitors; the relay counts the questions asked of 道乃久默认服务, the
model calls they took and who asked (each call it lets through; a question is a turn: its tool rounds, the self-check's
rewrite, an answer written on and a call made again are calls of it, not questions — `relay/src/gate.js`).  By the day
— Beijing's (`STATS_UTC_OFFSET` moves it) — and the country and first-level region Cloudflare puts the request in (ISO
3166-2); a visitor is counted once a day by the sentinel's hashed key (dropped after two days); no address is kept
(`security/usage.js`).  Where the site keeps an **activity ledger** (`security/ledger.js`,
[ADR 0035](adr/0035-the-activity-ledger.md); the owner switches it on with the repository secret `ACTIVITY_KEY`:
[security/README.md](../security/README.md), 活动账本) it counts much more: the *different* visitors of any stretch
(never the days' counts added up), visits, returning visitors, every question whether or not its conversation was
recorded, model calls and tokens, tools, devices, the sites visitors came from, how long a visit lasts, and how complete
the data is.

**Where the owner reads them.**

- **GitHub** — the **activity** workflow (`.github/workflows/activity.yml`) asks both Workers each night and commits
  `data/activity-analytics/`: [`SUMMARY.md`](../data/activity-analytics/SUMMARY.md) — yesterday, seven days, thirty
  days and all of it side by side, who came back, and the last thirty days' places, models, tools, devices and the sites
  visitors came from — beside the day, week, month and year reports and `lifetime.json`; each run's summary page shows the
  same.  Until the ledger is switched on, `SUMMARY.md` is the Workers' daily counts instead — pages, visitors a day,
  questions and calls of the default service, places: what the old pane showed — and each night keeps those days in
  `daily/`, before the Workers drop them after a year.  The repository is private: whoever can read it reads them.  Sums only: no visitor's id leaves Cloudflare, and a
  place with fewer visitors than `ACTIVITY_MIN_CELL` (3) is folded into "other".
- **Cloudflare** — the ledger's rows are in the D1 database `taochronos-activity`, which the dashboard's D1 console (or
  `wrangler d1 execute`) queries; the queries for the usual questions are in
  [security/README.md](../security/README.md), 活动账本 → 日常.

The endpoints the workflow reads — `GET /api/stats` and `/api/activity/stats` on the site, `GET /v1/stats` on the relay —
answer the collector's token alone (`LOG_EXPORT_TOKEN`, a repository secret and a secret of each Worker) and carry no CORS
headers, so no page — the site's own or another's — can read them; without the token set nobody can.  The token is in no
page and in no visitor's browser.  (An earlier version showed the counts under 设置 → 统计, opened with `STATS_TOKEN`
or, with `STATS_PUBLIC = "1"`, to everyone; both are gone, and the secret `STATS_TOKEN` can be deleted.)

**What the page sends for the ledger** (`web/js/telemetry.js`), and nothing a visitor wrote: once loaded on the site's
own host it asks who this browser is to the ledger (`POST /api/activity/hello` — an id made from a cookie no script
reads, and a day's pass for the relay); every call the relay makes for a turn carries the turn's name (`X-Tao-Turn`, so
that a question is counted once however many calls it takes) and the pass (`X-Tao-Visitor`), unless the conversation
touches the visitor's own health or data; and each turn's end is told to the relay in counts (`POST /v1/activity`: how it
ended, its rounds, its tools by name, its tokens) — the only word of a question asked of a visitor's own model, which
never passes the relay.  Never the question, the answer, a tool's arguments, a key, or the name of an endpoint or model
the visitor set by hand.  **设置 → 数据 → 访问统计** is the visitor's switch: it shows their id, turns the count off (no
hello, no pass, no end: the page then sends what it sent before there was a ledger) and deletes everything held under the
id.  It shows no count, not even of their own visits.  A browser that asks not to be tracked (Global Privacy Control, Do
Not Track) is the switch already off.  The field appears only where the site has a ledger.

## What the model is offered

`taochronos.chat.catalog` turns the tool mesh into function schemas.  In **精选 + 目录** mode (the default) the model
sees nineteen tools directly — `classics.search`, `classics.get_passage`, `classics.list_books`, `classics.canon`, `kg.term`, `kg.claims`,
`study.formula`, `study.herb`, `study.term`, `study.concordance`, `study.commentaries`, `study.translate`,
`study.network`, `study.compare`, `study.usage`, `study.protocol`, `validation.verify_quote`, `audit.claim`,
`modern.safety` — and reaches the others (`study.family`, `study.properties` and `study.incompat` among them) through
`taochronos_catalog` (families, tools, parameters) and `taochronos_call`.  In **全部工具** mode it sees every tool.
Either way it also has the engine: `taochronos_research` (a full multi-agent discovery run: contract → evidence →
D1–D5 → hypotheses → falsification → gates G0–G8), `taochronos_session` (its report, hypotheses, evidence) and
`taochronos_ask` (the V2 skill workflow).  While the visitor has data in 我的资料 the page adds the six 我的资料 tools
(the runtime lists them apart: `catalog("core")["mydata"]`), routed to the runtime that holds the data.

The model acts as an agent-principal actor with read and analysis permissions only (and `mydata:read`, which no research
agent holds: a research run never reads the user's data).  It is never offered
`kg.propose_change` (a proposal to canonical knowledge is a person's act) or Code Mode (`research.run_code`) unless the
local server is started with `--code-mode`.  Every call passes the scheduler's gauntlet (permission, schema, hooks,
receipts).  Results reach the model trimmed evenly to a budget (16 000 characters by default: long lists keep their
head and say how many were left out); those of earlier turns, and a turn's own when its requests would go past the
context budget, are made compact (below, *上下文预算*).

**A lookup asked again in a turn is answered from the first.**  A call of a tool that reads the corpus or reckons from it
(`classics`, `kg`, `study`, `validation`, `audit`, `modern`; directly or through `taochronos_call`) with the same
arguments, in whatever order, on the same runtime, version, profile and corpus as one that gave a result earlier in the
turn is not run again: the model gets that result whole, with a note saying it is the same as that round's, and the
step says so too (its figures stay under the first).  Any other call runs each time: one that failed, and those of the
other tools (the analyses, images, a research run, Code Mode, 我的资料).  So a model whose result was made compact has it
whole again by asking for it again.

**A call is read as the model wrote it**, at the model's side of the scheduler (`ChatRuntime.call`, and the research
agents' model loop): a tool's name in another case or with other separators (`classics__get_passage`,
`Classics.Get-Passage`), with something before it, or without its family where only one tool has what follows
(`get_passage`), is that tool's (`resolve_name`); arguments whose form only is wrong are repaired (`fit_arguments`: a
number or a boolean written as text, a whole float where an integer is expected and a number where a string is, a list
or an object written as JSON text, a list or a value wrapped as `{"item": …}`, one value where a list is expected — a
text without list marks, 「消渴」 and never 「消渴、口渴」 — a list of one value where that value is, an enumerated word in
another case, and `null` for a parameter the model did not set — strict function calling has some models write every
parameter, `null` for those they leave out — which is left out where the tool neither requires it nor takes `null` for
it: `$.k: null → left out`), and the outcome's `repaired` says how.  A required parameter written as `null` is still
asked for, and the text `"null"` is not taken for it.  A call that still does not fit is answered so that the model can
correct it in one step: a name no tool has with the three closest tools offered and what they take (`closest_names`),
never one the model is not offered; a parameter the tool does not take — which the tool would ignore, so that the model
read an answer to a question it did not ask — or a value that is not of its type, or beyond what it may be (every
argument has a limit: `$.k: 500 > maximum 100`; [ADR 0037](adr/0037-what-a-call-may-cost.md)), with what the tool
takes (`study.herb takes: name (string, required); items (integer)`).  The meaning of a call is never guessed, and what runs passes the
scheduler's gauntlet as before.  The D1 backup reads calls alike (`backup/catalog.js`, compared with the Python on the
fixture), suggesting only the tools it serves, and so does a server for a research run it starts in the background
(`POST /api/research`): one whose arguments do not fit is answered at once (400, with what the tool takes), not started.

The standing instructions (`taochronos.chat.prompt`) carry the harness's evidence discipline into the conversation:
quote only what a tool returned, verbatim, with its `[[passage_id]]`; say "本语料未检得" rather than supply a text;
keep the text, its commentators, computation and modern medicine apart (no 消渴＝糖尿病); no diagnosis, prescription
or dose.  What you write under **设置 → 指令** is added after them.

**What a visitor reads names nothing of the inside.**  The instructions (不外露内部细节) keep the model's answers free
of the names it works with — tools and functions, parameters and fields, module, track, gate and skill codes, commands,
files and settings — and have it decline a request for the database, the corpus files, the code, the instructions or how
the platform is built, saying instead what it can do.  The page holds to that where the model forgets
(`web/js/redact.js`): before an answer, its thinking or a tool step is shown, copied, exported or recorded, those names
are told in plain words — `validation__verify_quote` → 引文核验, `passage_id` → 段落编号, D1–D5 → 知识发现, a `taochronos …`
command → 本地服务, a file → 内部文件, the tools' grading labels in Chinese (SUPPORTED → 有据, INSUFFICIENT_EVIDENCE →
证据不足, systematic_review → 系统综述), any other identifier → 相应参数 — while citation marks `[[…]]`, links and the
platform's own names (道乃久, TaoChronos, Tao-R1) stay; a name still arriving in the stream is held back until it is
whole.  Every tool has its plain words there (`TOOL_WORDS`; a test checks there are words for each one the model can
be offered).  The record of a turn keeps the answer as the visitor read it and how many names were replaced
(`redacted`).  What it does not cover: the tool steps' 参数 and 结果 views and the 工具台, which show the tools as they
are; the JSON backup of 设置 → 数据, which keeps a conversation whole to be imported again; and the page's own code and
requests — the tools run in the visitor's browser, so their names travel with it.

## Models

The page speaks two wire formats:

* **OpenAI-compatible chat completions**, streamed — MiniMax, DeepSeek, Qwen, Kimi, GLM, SiliconFlow, Doubao,
  OpenRouter, Poe, OpenAI, Gemini's compatibility endpoint, Grok, a LiteLLM proxy, vLLM, Ollama.  MiniMax-M3 is asked
  with `reasoning_split` (its thinking arrives in `reasoning_details`) and `max_completion_tokens`; turning thinking off
  sends `thinking: {type: "disabled"}`.  MiniMax streams `reasoning_details` — and, in its own examples, `content` — as
  cumulative text, other providers as increments; the client accepts both.  Each assistant turn is kept exactly as the
  provider produced it (content, `tool_calls`, `reasoning_details`) and replayed verbatim to the same provider, as MiniMax
  requires for its interleaved thinking; another provider gets the turn without fields it does not know, and reasoning
  of earlier turns is never sent back to DeepSeek-style providers.  A tool call whose turn was stopped is answered with
  a note, so the history stays valid.
* **Claude**, through the official Anthropic TypeScript SDK (pinned, loaded from jsDelivr on first use): adaptive
  thinking shown as a summary, server-side refusal fallbacks (`fallbacks: "default"`) on Claude Opus 5 and Fable 5.1 as
  in the harness's own provider, tool inputs streamed eagerly, the stop reason checked before any tool runs (a refusal or
  a `max_tokens` cut never runs a tool; a stream that ends without one is asked again), assistant content replayed
  verbatim so thinking blocks round-trip.

**最大输出** (设置 → 模型) is what a reply may use, its thinking included.  Left empty, the page asks for what the service
allows: the default service's own ceiling (the relay's `MAX_OUTPUT_TOKENS`, 32,768, which it names in `/v1/health`),
64,000 with Claude (what Anthropic advises for a streamed reply), and 16,000 from any other service or an API set by
hand.  A number set there is kept within the default service's ceiling, so the relay forwards the request unchanged; the
settings show the ceiling and what 自动 comes to.  The 16,000 an older page kept as everyone's number is read as no number.

**上下文预算 — what a request may send** (设置 → 模型, under 最大输出).  Each request of a turn sends the instructions, the
tools, the conversation so far, the question and the turn's own calls and results, and leaves room for the reply: a turn
of many rounds grows with every result, a conversation with every turn.  The budget bounds all of it, in tokens
estimated high (a Chinese character one, three others one, an image 1,600 whatever its size as data; `web/js/context.js`).
Left empty, it is 200,000 with Claude and 128,000 from any other service or an API set by hand; the settings show what
自动 comes to.  The room kept for the reply is what 最大输出 allows, at most half the budget, and the request asks for no
more.  Past the budget, a request gives up, in this order, until it fits: the calls and results of earlier turns,
oldest first (those turns go as their question and the answer that stands, as the page shows it: not a first answer the
self-check had rewritten); the turn's earlier results, oldest round first, made compact; earlier turns, oldest first,
which the model is told were left out (and asked to say so when the visitor speaks of them); and last the last round's
results.  What a request gave up stays given up for the rest of the turn, so that each request differs from the one
before only where it must, and the record of the turn notes each one that gave up more (`compacted`).  A result made
compact keeps its shape: every field (one that says what the result means or lacks — a note, a caveat, a summary, a
verdict — keeps more of its words), its numbers, an identifier whole, a short list (a range of years) whole, a long list
its head and how many were left out, a long text its start and its length, a passage met again by its id and place with
what is said of it there.  A note follows: how long the result was, the passages it named that the compact form no
longer shows, and that a passage can be read by its id or the call asked again with the same arguments (answered whole,
as above); the notes the page had added to it stay after.  Earlier turns' results are made compact so too, to about
2,500 characters each (they were cut at that length).  Calls and their results keep their ids and pairs, the model's
reasoning in the turn goes as it was, and the page keeps everything whole: its steps show the results, citations are
checked against them, and 继续作答 and later turns read them.  A service whose context is smaller than its default (a local
model, say) needs its number here.

**A reply that breaks off is asked again.**  A reply is finished only when the service says so — a `finish_reason` or
`[DONE]` in an OpenAI-compatible stream, a stop reason from Claude — and a stream that simply ends is a reply that broke
off.  A connection that fails, or breaks off while the reply streams (Chrome's "network error", Safari's "Load failed":
38 of the first 105 failed turns, some twenty minutes into one), a stream that ends unfinished, a service busy for a
moment (429, 5xx, DeepSeek's `insufficient_system_resource`) are retried up to three times, after about 1.5, 4 and 10
seconds (spread a quarter either way, so that pages one failure struck together do not ask again together), or after as
long as the service's `Retry-After` asks, up to 30 seconds (the relay exposes the header to the page); the round is asked
again from its start, since no tool ran on what it had said, and what it had shown goes.  A refusal that asking again soon does
not change is told at once: the visitor's or the service's allowance for the day (`daily_limit`, `total_limit`), an
address blocked, the service not set up, its own key refused or its quota spent, a provider's quota spent.  A browser that has no
body to read a reply from as it arrives (an older Safari) reads it whole.  In the last three rounds of tools a turn may
run (设置 → 运行环境 → 每轮最多工具步数, 16 by default), the model is told after each how many it has left, and at the last that it is
to answer from what it has; it is then asked with no tool to call (below, *The answer once the tools stop*).

**A service that says when to come back is paused until then.**  A refusal with a `Retry-After` the turn did not wait
out — the visitor's free calls for the day used up (the relay's `Retry-After` is the seconds to its midnight), a limit per
minute that asks for more than 30 seconds, an address held back a while — pauses that service until the time it named
(`web/js/pause.js`).  The composer says until when, in the service's own words, and a question, 继续作答, 重试 or a
question edited is held back with a note rather than sent to meet the same refusal; the question stays where it was
typed.  The pause is the chosen service's alone (one's own API Key is asked at once), is kept in this browser so that a
reload does not ask again, and lasts a day at most, whatever a service asks.  A turn the refusal stopped after its tools
ran is answered from them by 继续作答 once the pause is over (below).

**A reply cut at its output limit is written on.**  An answer that stops at the limit (`finish_reason: length`, Claude's
`max_tokens`) is kept, and the model is asked, in a note after it, to write on from where it stopped — not to repeat
itself or start over; the page shows the two as one answer.  A reply that spent the whole limit on thinking, with no
answer, is asked again with less of it: without thinking where the service has a field for that (the default service,
MiniMax), at low effort with Claude (its newer models think whether thinking is asked for or not, and effort is what
makes them think less); what it had shown goes.  Either happens at most twice a turn, and neither counts as one of the
turn's rounds of tools.  No tool call of a cut reply runs, since its arguments may have been cut too: the model is told
so, and can call again with shorter ones.  An answer still cut after that, one the service's content filter stopped
(`content_filter`), and one that filled the model's context window (Claude's `model_context_window_exceeded`, which no
writing on would fit) end the turn with a note under the answer saying so, and 重试 next to it.

**自定义 API** — an endpoint not in the list, set by hand (**设置 → 模型 → ＋ 自定义 API**; several can be kept): a name, the
wire format (OpenAI-compatible, or Anthropic Messages through the SDK), the base URL (the page appends `/chat/completions`,
or, ticked, calls the address as given — e.g. Azure's `…/chat/completions?api-version=…`), the model, the key (sent as
`Authorization: Bearer`; left empty when the service wants another header), extra request headers and body parameters as
JSON (a malformed field is shown and not taken), the name of the output-length parameter, whether the reasoning the model
streams is sent back in later turns (`reasoning_content`, `reasoning_details`, or not at all), and whether it takes
images.  The model must support tool calling for the agent to read the classics.  The page names the endpoint (the chip's
tooltip, under each answer); the instructions name no model ([ADR 0014](adr/0014-identity-fixed-reply.md)).

**请求路径** chooses how requests travel: *浏览器直连* (straight to the provider, which must allow browser requests),
*经本地服务转发* (through `taochronos serve`'s proxy), or *自动*
(through the proxy when the page is connected to a local server; an API set by hand goes direct, since the proxy forwards
only to listed hosts — `taochronos serve --allow-host api.example.com` adds one).  **测试连接** sends one short request.

## Waiting — deadlines, stops, and an answer from what is there

Each thing a turn waits on has a limit of its own (`web/js/limits.js`), so that a search that does not come back cannot
keep the model from explaining a chart that already has:

| What is waited on | Limit | When it is used up |
|---|---|---|
| a model's reply, to its first byte | 2 min | the round is asked again, like a reply that broke off |
| a streamed reply that sends nothing more (a model thinking without showing it may be silent for minutes) | 5 min | the same |
| a reply read whole, where the browser cannot read one as it arrives | 10 min | the same |
| a tool call, from when it runs | 2 min | the call ends `timeout`: the model is told it has no result, and to say what it lacks |
| a research run, from when it runs | 30 min | the same |
| one look at a research run on a server | 20 s | the next look, later and later (15 s apart at most); looks that fail for 2 min lose the run |
| a round's tools | 20 s | the page offers 不再等待 (below) |
| the turn | 30 min | no more tools run, and the model answers from what it has |

**The default service does not wait that long itself** ([ADR 0032](adr/0032-a-turn-that-waits-says-so-and-waits-less.md)).
The relay answers the page once the model service has answered it; a model service that sends nothing — no status, no
header — for 30 seconds (`UPSTREAM_FIRST_BYTE_SECONDS`) is given up and asked again by the relay itself, three times in
all (`UPSTREAM_ATTEMPTS`), and so is one that cannot be reached or answers with a failure of its own (5xx).  Nothing of
a reply has gone to the page by then, the visitor is counted once, and a refusal (a key, a rate, a parameter) is not
asked again.  Silent every time, the page is told so within 90 seconds (504, `upstream_timeout`) — before its own two
minutes — and asks again as after any 5xx.  In the records to 2026-11-10 one model request in ten never began: the
service's own 5xx after 53 seconds, or nothing for the page's two minutes; of those that answered, none took 90 seconds
to begin.

**And it asks from more than one place** ([ADR 0033](adr/0033-the-model-asked-from-more-than-one-place.md)).  The relay
runs where the visitor reached Cloudflare — for a visitor in mainland China, in Europe or North America (the sentinel's
events: 44% and 56% of 1,829 browser requests; East Asia, 8) — and the model service is in mainland China: asked from
there, a request crossed the border a second time on that location's own path, and it is there that one request in ten
never began (one visitor's for a while, never everyone's; never another service's from the same page).  So the default
model is asked from the places `UPSTREAM_VIA` names, in turn (`direct,apac`: where the Worker runs, then an object
placed in East Asia, the `Egress` object that already makes the second model's calls).  An ask silent for 12 seconds
(`UPSTREAM_HEDGE_SECONDS`) is joined — not given up — by one from the next place, and the first to answer is the reply;
the place that was silent, failed or refused is asked last for five minutes by the instance that saw it (longer each
time, half an hour at most; forgotten when it answers).  A 429 or 403 that may be one place's own is asked about at
another, once; a key or a parameter refused is the answer at once.  Each reply says how it came (`X-Tao-Asks`,
`X-Tao-Via`), the turn's record keeps it (`requests[].asks`, `.via`), and `taochronos records` counts it
(`asked_again`: how often the page asked again, how often the service needed one ask, which place answered).
`GET /v1/egress` on the relay, asked with the collector's token, shows whether the model service's host answers from
each place, and how soon (without the token it says only how a call from where the caller is looks to the second
model's edge).

**While the model is waited for, the page says so** (`web/js/view/thread.js`, `waitNode`).  From a round's request to
the first part of its reply: 正在等待模型回应…, with the seconds from the third on; after half a minute, that the service
is slow and is asked again by itself; asked again after a failure, 正在重新请求模型（第 n 次重试）…; where the thinking is
not shown (a question that touches who answers), 正在思考… once it comes.  In every round — in a later one the steps
above are done, and a page that drew nothing more looked as if it had stopped.  The wait is the running turn's: it is
not kept with the conversation, exported or recorded.

A limit counts the time the page runs, by a clock it looks at every second: a phone asleep or a tab the browser froze
uses none of it (a gap between two looks counts as 65 seconds at most — a hidden tab's timers may run once a minute, and
that minute counts).  A call's limit counts while it runs, not while it waits for the browser's runtime to load or for
its turn: the browser's runtime runs one call at a time, a server four, and a server's research one run at a time.
Requests through the Claude SDK are watched the same way: the SDK asks nothing again itself (the loop does, for every
service alike), its requests go through a fetch that watches them, and its ping events count as something heard.

**Every call ends**, with a status the model is told and the page shows: ok, error, timeout, stopped (the turn was),
skipped (not waited for: the user asked for the answer, or the turn ran its time), or, for a research run the turn did
not wait for, going on in the background.  The model is asked again only once every call of the round has its end, and
every call keeps its place, with its result, in the messages it is sent.  While a round runs, its steps show how many
calls are done and each call's state — waiting for the runtime to load, waiting for its turn, running (and for how long),
a research run's progress — and an icon for each end.

**不再等待，根据已有结果作答** appears under a round's steps once its calls have been waited on for 20 seconds.  Pressed,
the calls still running are not waited for (they end skipped), any call the model asks for next is not run, and the
model is told to answer from what it has and to say what it did not get; a note under the answer says it may be
incomplete.  A research run is not dropped: it goes on, the model is told so, and its result comes to the 研究 panel when
it is done (a notice says so, and how one that did not finish ended).  The turn's own limit does the same when it runs
out.  Stopping the turn ends every call under way, marked stopped, and the page is ready for the next question.

**The answer once the tools stop.**  When a turn's tools come to an end — its rounds used (设置 → 运行环境 → 每轮最多工具步数),
不再等待, or its time up — the model is asked for its answer with no tool to call (tool choice `none`; the tools stay in
the request, since the turn's calls refer to them), and told, after the last result, which of the turn's calls have no
result: each by its name, what it asked (cut short) and how it ended — timed out, not waited for, still running in the
background, stopped — and that it is to say what is missing rather than make it up.  A call asked again with the same
arguments that then answered is not among them.  Not every service takes tool choice `none`: one that refuses a request
asking it (HTTP 400 or 422) is asked again as before, with its tools to call, and is not asked so again while the page is
open.  A service that calls tools all the same is told no and its calls are not run; told twice, the turn ends with a
notice that the model gave no answer, and 继续作答.

**继续作答 — a turn taken up again.**  A turn that did not get its answer — it failed, was stopped, or its model kept
calling tools after they stopped — but whose messages end on its tools' results shows **继续作答** beside 重试, while it
is the last of its conversation and the model that ran it is still the one chosen.  Pressed, none of its calls runs
again: the model is sent the turn's messages as the page kept them, every call with its result (one left without is
told so), and after the last a note asking for the answer from them, with no tool to call (`web/js/agent.js`, `runTurn`'s
`resume`).  What a round whose reply did not come whole had shown goes, and the answer is written anew; the steps the turn
took stay.  Its rounds, tokens and time are added to, and its record says it was taken up again.  A turn whose service
failed once its tools had run (the day's free calls used up, for one, which the page does not ask again) is so answered
from them once the service answers again.  重试 begins the turn again, its calls with it.

**Where the work goes.**  A call the browser's runtime has not begun is never sent to it.  One it runs is interrupted
where the page is cross-origin isolated (Python raises `KeyboardInterrupt` when it next looks) and otherwise runs to its
end, what it returns dropped; if such a call holds up another for a minute, the runtime is started again — what it held
only in memory (research sessions, and data this browser could not keep) goes with it, what it kept is read again (the
corpus, from IndexedDB), and the call waiting runs.  A research run left to go on in the background gives way the same way to a call
waiting behind it.  A request to a server is cut off (the server finishes the call; its answer is not read).  A research
run on a server the page stops waiting for — the turn stopped, or the run past its deadline — is stopped there too (it
ends after the task it is running); one left to go on by itself goes on.  Its start has no limit of its own, so that a
run a slow server may have begun is not begun again in the browser.

**A research run on a server** (`taochronos serve`, the site's server) runs in the background, one at a time, first
come first served (`src/taochronos/chat/jobs.py`).  One at a time because a run puts its contract's forbidden
assumptions into the anachronism guard, which the harness holds for every session: two at once would check each other's
claims against the wrong contract, so they wait their turn instead, and say where they are.  The page follows a run by
its id (`GET /api/research/<job>`, about once a second), and its step says what the server says of it:

- **queued** — how many runs are ahead, the one running among them, and how long it has waited
  (`排队中：前面还有 2 项研究 · 已等 14 秒`; first in line, `排队中：服务正在完成另一项研究`);
- **running** — its round, hypotheses and claims so far, and how long it has run, its wait not counted.  A heartbeat
  every 5 seconds says the server is still at it: the step says when one is 30 seconds late (`服务 45 秒没有回应`), or when
  the run has logged nothing new for a minute (`70 秒没有新进展`);
- **stopping** (`cancel_requested`) — asked to stop, it ends after the task it is running, what it found kept in its
  session;
- **awaiting recovery** — looks that fail (the network gone, the server restarting) are borne for two minutes, made later
  and later, the step saying so; a run the server was running when it stopped is `interrupted` once it is back, and the
  page asks for it to go on from its session's last checkpoint (twice at most);
- **completed**, **failed** or **cancelled**, with its outcome.  A run the server has no record of is lost, and the step
  says so.

A server keeps its runs' records with its sessions (`<data>/chat/jobs`, a JSON file each: the question, the state, the
times, the progress, the heartbeat and the outcome; an ended run's for three days, 200 at most), so one started again
knows them: a run it left unfinished is `interrupted`, and goes on when the page asks.  The site's server keeps them on
its container's disk, which a container started again from its image does not have: a run the container stopped with is
lost.  A server of an earlier version is read by its words (`status`: queued, running, done, error).

**A page closed while it works.**  The page keeps a research run's id with its call — or, for one begun from the 研究
panel, with its conversation — as soon as it has it.  Opened again (reloaded, or later in another tab), it settles what
the page before left without an end: a turn it was answering ends with what it had (`这一轮没有答完：页面在作答时关闭或刷新了`), with 继续作答
where its messages allow — or, left as the self-check's rewrite ran (自查), with the answer it was about, the rewrite
taken out as one that fails is; a call it was waiting on is stopped; and a research run is followed again on the server
that runs it, its step saying `后台继续 · …` as it goes, until its results come to the 研究 panel — and, for a run the turn
was waiting on, to the turn, which 继续作答 then answers from.  A run on another runtime than the page's now ends without
its result, saying so.  A turn another tab is still answering is left to it: a page holds a lock named by a turn (Web
Locks) while it answers it or follows a run of it, and a page opened meanwhile leaves alone what is held.  Where the
browser has no Web Locks (a page on http:// from another machine), what an earlier page left is settled as if no page
held it.

**The site's server stopping in the middle of a turn.**  When the browser takes over from the site's server during a
turn, the turn's next request carries the browser runtime's instructions, whose 运行环境 describes the corpus the calls
read from then on (the 要籍语料), and a note: the runtime and corpus the turn began on, that the results so far stand,
and that what later searches do not find may simply not be in this corpus, which the answer is to say.  The tools stay
the same: both runtimes offer the same ones.  The turn's record has `fallback` when it happened, and `instructions` when
a request first carried the change.

## 道乃久默认服务 — asking without a key, and conversation records

The published page lets a visitor ask at once: **道乃久默认服务** is MiniMax-M3 behind a relay of IMPF-AI's
([`relay/`](../relay/README.md), a Cloudflare Worker at `chat-api.impf.ai`).  The MiniMax key is a secret of that Worker,
set from the repository's Actions secrets when it is deployed: it is never in the page, the site or the repository, and
the page sends no key to the relay.  A key inside a static page cannot be kept, however it is encoded — the browser has to
send it in clear to the provider, where any visitor can read it — so the relay is the only place it can live.

* The build writes the relay's address into the site (`taochronos web build --relay URL` → `site.json`; the Pages
  workflow passes `https://chat-api.impf.ai`, or the repository variable `RELAY_URL`).  The page asks the relay's
  `/v1/health` as it loads; when it answers, a visitor who has set up no model of their own uses the default service (the
  tile 道乃久默认服务 · 免密钥 in 设置 → 模型, no key or address to fill in), and the opening screen says so.  The page is
  patient — it is downloading its runtime over the same link: 10 s, then 15 s, and if the relay did not answer, again 20,
  40, 60 and 80 seconds later, and once more before it asks a visitor for a key.  When it does not answer, the page is what
  it was before: the visitor's own key.
* Both Workers carry the sentinel (`security/sentinel.js`, [ADR 0018](adr/0018-sentinel-and-edge-rules.md)): every request
  is fingerprinted and scored, a scanner path refuses its address, a flagged request is kept whole for the owner
  (`data/security-logs/`), and the edge's own rules are code (`security/rules.yaml`); the relay also counts an answer's
  tokens against the visitor's day.
* The relay accepts the page's origins only, its own model only (by its public name, Tao-R1), caps the output, and
  counts use per visitor (a hash of address and day; addresses are kept nowhere) per minute and per day, and in all per
  day (`relay/wrangler.toml`).  Its refusals are sentences a visitor can act on (wait, check an option, or use one's own
  key).
* **Conversation records** (the test period): before a visitor's first question the page says what would be recorded
  and why, and asks — 同意并继续 or 不记录; the choice stays in that browser and can be changed at any time under
  设置 → 数据.  A visitor who agreed sends, after each finished turn, one compact record to the relay: the question, the
  answer, the tools called, how the citations were checked, the model, token usage and timings — never a key, the
  settings or an address (`web/js/records.js`, `relay/src/relay.js` keeps only those fields).  The timings say where the
  turn's time went, each in milliseconds from its start: each model request's — sent, its reply begun, its first part,
  its answer's first text, its end, how it finished or why it failed (a kind or a status, never the service's words), its
  tokens, how long the page was hidden or did not run while it was asked (a reply that broke off while no one could see
  the page may have been cut by the browser, not by the service) —, each call's — begun, waiting for its runtime or its
  turn, how long the runtime says it took, how it ended —, what happened between them (an answer written on, 不再等待,
  the turn's time up, the self-check's rewrite asked for or taken out, a server given up for the browser, the turn taken
  up again by 继续作答 — each time it runs it sends its own record, under the same id), and how long the page was hidden
  or did not run at all (`web/js/records.js`, `timings`; the fields in
  [`data/chat-logs/README.md`](../data/chat-logs/README.md)).  The output limit a reply was asked within is not among
  them, since it comes from the visitor's settings: a reply cut there shows as `finish: length`, with the tokens it
  wrote.  `taochronos records` sums the records up, in counts and times only: the time from a turn's last tool result to
  its answer's first text and what it went on, how often a model request broke off and the turn still answered whole
  (and how many of the requests that broke off were asked while the page was hidden or asleep), how many answers came
  whole, with nothing flagged ✕, and verified — a turn taken up again counted once, as it ended,
  and how many were.  The relay holds the records
  until `.github/workflows/chat-logs.yml` collects them, every hour, into `data/chat-logs/YYYY/MM/DD.jsonl` in this private
  repository, and deletes them once the commit is pushed (`relay/collect.py`).  The records never enter the published
  site.  If the repository is ever made public, `data/chat-logs/` must be moved out first.  A conversation that touches
  the visitor's own data (我的资料) is never recorded, whatever they chose.
* **Feedback on answers** (`web/js/records.js`, `REASONS` and `feedbackRecord`; [ADR 0028](adr/0028-feedback-on-answers.md)):
  under each answer, beside 复制, 👍 有帮助 and 👎 有问题 — shown when the relay's health says it takes feedback.  Either
  opens a dialog: what was good or what was wrong, several may be ticked (under 👎 引文有误或查无出处, 内容不准确, 回答不完整,
  没有回答我的问题, 太慢, 其他; under 👍 内容准确, 引文可靠、出处清楚, 条理清楚, 资料全面, 有新的发现), and a few words.
  Nothing is sent before 提交, and a dialog dismissed sends nothing.  Feedback is the visitor's own act, so it does not
  wait on the records' consent — what goes with it does: a turn already recorded is named by its ids (`recorded`: its
  record holds the question and answer); any other turn's question and answer go only when the visitor ticks
  附上这一轮的问题和回答; a conversation that touches 我的资料 sends no word of itself.  The relay (`POST /v1/feedback`)
  keeps the known fields only — the turn's message and conversation ids, the rating, the reasons as short words, at most
  2 000 characters of what was written, the question and answer when attached — under limits of its own (`FEEDBACK_PER_MINUTE`,
  `FEEDBACK_PER_DAY`), with the records, so that the hourly collector brings both into `data/chat-logs/` (`"kind":
  "feedback"`).  The rating stays on the answer, kept with the conversation in the browser; pressed again, it is taken
  back (a feedback with `rating: null`): the last word on each turn stands.  A refusal — too often, the relay away — is
  said in the dialog, which stays open to try again.  `taochronos records` counts the ratings apart from the turns: how
  many turns are rated, 👍 and 👎, the reasons ticked, how many came with words or with the turn attached — never what
  anyone wrote.  `FEEDBACK = "off"` in `relay/wrangler.toml` takes the thumbs off the page.

**The page names no vendor, and nothing it receives does.**  The default service appears as 道乃久默认服务 and its
answers as Tao-R1 — on its tile (免密钥 · 直接提问, with no model to choose), in the chip's and the composer's tooltips,
under each answer, in exports and in the connection test — and the presets of the model behind it are not offered: the
site's build leaves them out (`taochronos web build --unlist minimax,minimax-global` in `site.yml` and `pages.yml`; the
local server's page offers every preset, and its proxy reaches them all).  Between the page and the relay only the
service's own terms travel (`relay/src/relay.js`, `publicText`): the relay's health names the model Tao-R1; the page asks
for Tao-R1 and sends nothing only the upstream would understand (the relay adds `reasoning_split`, renames the reasoning
formats the page sends back, and, should the model behind it be one that always thinks such as MiniMax-M4, which
refuses to be asked for none, asks it the least it does instead: `reasoning_effort: low`); in the replies the model reads Tao-R1 and the reasoning formats `Tao-…`, the
upstream's own fields (`base_resp`, the `*_sensitive` flags, `usage.total_characters`) are dropped, and an upstream error
— an HTTP error, a failure reported in a 200 body or inside the stream — reaches the visitor as a sentence of the
service's own, never the upstream's text (the relay logs its status and its short code only).  A quota that is spent is
told apart from a busy moment where the upstream says which (`upstream_quota`: the page does not ask again); what the
upstream asks to wait (`Retry-After`) is passed on to the page, a minute at most.  The page shows the service's errors without
the model client's preamble, and brings conversations kept by an older page in line as it loads
(`web/js/providers.js`, `publicConversation`).  The records, which are the institute's, keep the model that answered: the
relay turns the public name back.  The consent notice speaks of recording to the institute's server.  Nor do the
standing instructions name it: asked what it is built on, the assistant neither names nor denies it, and a question only
about who answers gets the page's fixed reply ([above](#道乃久--tao-r1--impf-ai)).

Setting it up once: a Cloudflare API token and account id, the MiniMax key and a collector token as repository secrets,
then **Actions → relay → Run workflow** — step by step, with the checks and the usual errors, in
[relay/SETUP.md](../relay/SETUP.md) (Chinese).

## The local server

```bash
taochronos serve                      # http://localhost:8765 — the full corpus when its store exists
taochronos serve --env-keys           # the proxy adds this machine's keys (MINIMAX_API_KEY …) to requests without one
taochronos serve --llm minimax:MiniMax-M3   # research runs use the model for their judgement roles
taochronos serve --code-mode --open   # let the chat model run Code Mode programs; open the page
taochronos serve --allow-host https://gw.example.com:8443   # the proxy may also forward to an API set by hand
```

Endpoints: `GET /api/info`, `GET /api/catalog?mode=core|all`, `POST /api/call {name, arguments, max_chars}`,
`GET /api/passage?id=`, `POST /api/research` → `{job}`, `GET /api/research/<job>` (`state`, `position` while queued,
`queued_s`, `run_s`, `heartbeat_s`, `progress_s`, `progress` — round, hypotheses, claims, events —, then the outcome),
`POST /api/research/<job>/cancel` · `POST /api/research/<job>/resume`, `GET /api/session/<id>?what=summary|report|hypothesis|evidence`, `POST /api/llm` (model proxy),
`POST /api/data {name, data}` (a file of the user's in base64) · `GET /api/data` · `POST /api/data/remove {id}` ·
`POST /api/data/clear` (我的资料 — only when the server is bound to this machine: one other machines reach answers 403).

It binds to 127.0.0.1.  Only this machine's pages, the server's own pages, the published client
(`https://chat.impf.ai`, and `https://psknlr.github.io`) and origins named with `--allow-origin` may call it (CORS, with Private Network Access
headers so the HTTPS page may reach it — the browser may ask for permission); the Host header must name this machine,
so a rebound DNS name cannot reach it.  Bound to any other address it requires its access token (above).  The
proxy forwards only to the hosts of the listed providers and streams the answer back; keys pass through and are never
stored or logged, and requests are not logged at all unless `--verbose` (paths only).  Research runs one at a time in a
background thread, its record kept with the sessions (above, *A research run on a server*).  When the page is served from here and the site
was not built, the in-browser runtime's archives are made from the checkout on first use.

## Publishing

`.github/workflows/pages.yml` builds and deploys the site on every push to `main` that touches the client, the package
or the data it ships, and on demand.  One-time setup: **Settings → Pages → Build and deployment → Source: GitHub
Actions**.  It must be the only thing that publishes the site: a Pages site left on "Deploy from a branch", or a second
workflow such as GitHub's Jekyll starter (`jekyll-gh-pages.yml`), publishes the README rendered by Jekyll over the client.
The site lives under the repository's path (`/TaoChronos/`); every address in it is relative.  To build locally:

```bash
taochronos study canon --write-catalog      # (with the full corpus) rank the works → corpus/catalog/canon.yaml
taochronos web pack                         # (with the full corpus) their open texts → corpus/web/
taochronos web build -o _site               # client + runtime archives + 要籍语料 store + providers.json + pinned Pyodide 0.28.2
taochronos web build -o _site --pyodide cdn # without Pyodide: the page loads it from jsDelivr
python -m http.server -d _site 8000
```

The site (about 32 MB) holds: the client (`web/`), `runtime/taochronos.zip` (the package as the browser can import it:
the modules reachable from what the page's worker imports — not the server, the command line, the build, the evaluation
suites or the corpus pipeline), `runtime/home.zip` (the browser's profiles, domain packs, the demonstration corpus,
catalogs with the 要籍 list, agents, skills; the lexicon harvested from the full corpus is left out, and so are the gold
sets and every record), `runtime/corpus.sqlite.xz` (the 要籍语料 as a store without its index, 13.3 MB;
built from `corpus/web` by the build, the same bytes for the same pack; `TAOCHRONOS_WEB_XZ_PRESET` trades size for build
time, the tests use 1), `runtime/taocore.wasm` (TaoCore's module, committed as `rust/crates/taocore-wasm/taocore.wasm`
and rebuilt byte for byte by CI: the build needs no Rust), `runtime/boot.json` (the runtime's info and catalogs, for the
conversation to start while it loads), `runtime/manifest.json` (sizes and SHA-256; the worker keeps the archives by
content in IndexedDB — only bytes that are what the manifest names: a download cut short is used once and fetched anew —
and the corpus once indexed), `providers.json` (from `taochronos.chat.providers`) and, by default, the Pyodide core with the PyYAML and
SQLite wheels, checksums verified against `pyodide-lock.json`.  Archives are deterministic.  Every path is relative.

**What may ship is written down, and the build enforces it** ([`distribution-policy.yaml`](../distribution-policy.yaml),
[ADR 0034](adr/0034-what-the-site-ships.md)).  Whatever the site carries can be read and kept by anyone — the files are
static, and the mirror serves them outside every edge rule — so the line is drawn by what is built in, not at the
edge.  Every path of the repository has a class (public, restricted, confidential: `data/` and `evals/`); the package
is derived from the imports, with a `never` list an import may not reach; the home is the files the policy names.  The
build unpacks the two archives alone, starts the runtime on them in its own process (`boot.json` is that run's output),
and then audits the finished site: every file the client's or the build's, each archive exactly what it should hold, no
forbidden name, nothing that reads as a credential or carries the gold sets' mark.  A site that fails is not built.

```bash
taochronos web audit -o _site               # the same check on any built site: {ok, problems, package_modules, home_files}
```

To keep a capability on the server, take it out of what the browser's profiles load (`profiles/web-canon.yaml` and the
three it extends): its modules leave `taochronos.zip` with it, and the build fails if something still imports them.  A
new file the runtime reads from its home is added to `site.home.ship` — the build fails where it boots, naming the
file, until it is.

For search engines: the page is a script, so `index.html` carries what a crawler reads without it — a short static
introduction (`.intro-static`, replaced by the conversation once the script runs), the canonical address, Open Graph and
a schema.org `WebApplication` — and `about.html` describes the platform in full.  The build writes `robots.txt` (the
pages indexed, `runtime/` and `pyodide/` not; crawlers that only gather training data — `TRAINING_CRAWLERS` in
`build.py`, never a search engine's — asked to stay away) and `sitemap.xml` (`/`, `/about`, `/developers`) for the site's address
(`--site`, default `https://chat.impf.ai`; no lastmod, so the build stays deterministic).  To be indexed: verify the
domain in Google Search Console (a DNS TXT record, added in Cloudflare), submit `https://chat.impf.ai/sitemap.xml`, and
request indexing of the home page.

## Tests

`tests/test_chat.py` — the catalog (what is offered, what never is, valid names and schemas), calls by either name,
a call as the model wrote it (a name in another form, arguments repaired, a parameter the tool does not take refused,
`null` for a parameter not set left out and a required one still asked for, the closest tools for an unknown name and
never one the model is not offered), failures as results, meta-tools, the system prompt and the identity (道乃久, Tao-R1, IMPF-AI; the platform introduced as the fixed reply does, no model named or denied), trimming and citations, research runs and
their sessions, the V2 workflow, every server endpoint, CORS and Private Network Access, the origin and host checks
(the server's own pages on any address), the access token (refused without it, the proxy too; generated for any address
but loopback), the proxy (streaming, allow-list, the SDK path form, `--env-keys`, `--allow-host`), background research
(its state and times, its arguments read as a call's — a run that does not fit refused at once, none started —, a run
stopped while it waits and while it runs, and the site's server passing on the stop and resume endpoints), the
site build (with the corpus store), and `home.zip` carrying the alias layer (its two built files, no file or record of a local
list, the directory under 150 KB deflated).  `tests/test_chat_jobs.py` — background research runs: one at a time, first
come first served, each saying its place; one asked for directly keeping the next waiting first in line; a run stopped
at once while it waits and after its task while it runs, its session finished `stopped`; a heartbeat, and when it last
made progress; records kept, a run a server left unfinished `interrupted` and going on when asked; ended runs kept three
days and 200 at most; a run the server stopped mid-way taken up from its log after a restart; an ephemeral runtime's in
memory.  `tests/test_web_corpus.py` — the 要籍 list (ranked, metadata only, the classics first,
nothing modern, open where a source is openly licensed, its open witness the pack's first), the choice of witnesses
(openly licensed first, 笈成 last among them, never a source in `NEVER_PACKED`), budgets kept as whole chapters spread
through a book, the pack → a store with the same bytes → indexed once → read by the harness, the index in two phases
(the first-ranked works first, the rest in slices, seen by a connection already reading) and the shipped pack under the
`web-canon` profile (533 works in rank order, an openly licensed transcription with its own terms, any other with the
terms the site carries it under; a 宋本 found for a punctuated 伤寒论 clause; `classics.canon` for what it lacks).
`tests/test_corpus_store.py` — on a store: a passage's neighbours in its book (over the chapters a pack leaves out,
within a view's bounds, none a scope withholds; through the tools in `tests/test_chat.py`, in a research session in
`tests/test_boundaries.py`) and what an id that is no passage names; a quotation found whatever its punctuation and in either script, across a
witness's own marks, never with a changed or missing character; outside a session `classics.list_books` lists every
book with its filters and `kg.claims` / `kg.neighbors` read the passages that write the term.  `tests/test_retrieval_index.py` — the retrieval indexes against their plain definitions (the tokens,
each passage's vector, every score, the order of the results; an embedder that keeps only so many hashes), and a search
asked while another is held part-way: neither waits for the other nor touches what it keeps, and both give what they
give alone.
`tests/test_web_client.py` — the
client's logic under Node (what a wait for the model says — its words, its seconds, when it is slow, which try it is —, cumulative and incremental streams, a reply that breaks off asked again and one read whole,
a stream that ends without a finish reason or `[DONE]` asked again, which refusals are retried and how long after, the
spread of the waits, what a reply may use, an answer cut at the output limit written on, one that only thought asked
again without thinking, no call of a cut reply run, the content filter and a full context told, the rounds of tools left
named to the model; the waits — each limit counted in the time the page ran, a reply that sends nothing at first,
falls silent or takes too long read whole asked again, a stop and a limit told apart, every listener removed and no
failure left unhandled, a chart answered while the search beside it stalls to its deadline, the time a call waits for
its turn not counted, the answer asked for while calls run and a model that keeps calling told no, a research run left
to go on and ended later; the answer once the tools stop — asked with no tool to call, told which calls have no result
and how they ended (not one asked again that then answered), a service that refuses tool choice `none` asked again
without it and not asked so again, a service that calls tools anyway refused and the turn ended unanswered, a turn taken up again with every call given its result and the note after them, no call run and its
rounds going on, and which turns can be taken up (Claude's too); a service paused until the time its refusal named (a
day at most, only one that named one, the others not paused, kept across a reload, and held in memory where the browser
keeps nothing); a turn within its context budget (the budget for each service and one set, tokens estimated and an image
counted as one, the reply's room half of it at most; a result made compact — still JSON, every field, notes kept longer,
identifiers whole, a passage met again by its id and place, short lists whole, the passages it named listed, the page's
notes after; a text cut to its start, one that trimming would not shorten as it was; each step of the order in turn,
what was given up staying given up, pairs and thinking as they were, nothing given changed; an earlier turn condensed to
the answer that stands (not a first answer the self-check had rewritten, and one written on whole); a turn's requests
within it and its record whole; the oldest turns left out, the model told; a lookup asked again answered from the first,
another, a failed one, one on another runtime and the user's data run again); the browser runtime's queue (a call not
yet begun never sent, a late result dropped, a runtime
held up started again, Python interrupted where the page shares memory), a server's calls four at a time, its research
looked at within limits — failed looks borne for a while, later and later, a run the server stopped as it restarted taken
up again twice at most, one it has no record of lost, one followed again by its id, one no one waits for stopped there;
a research run's step from the server's view of it (queued with its place, running with its progress, a heartbeat or
progress long in coming, stopping, awaiting recovery, an earlier server's words), and a turn's instructions asked for
before each request, the browser's with a note once it takes over from the site's server; where a turn's time goes — each model request's times and
end (a stall, a stop, a refusal kept as its status and not its words), each call's waiting and running, a cut answer
written on, the tools' end, the page hidden and asleep (in the turn, and while each model request was asked); history rules, dangling tool calls, citation pairing, which
questions get the fixed reply and which go to the model; the alias badges — labels, the names merged, the asked name found
for a hit, the flags' words, every card of a search marked with its badges or with none; the charts' checks, CSV, Markdown tables, colours and axes; a box
plot's numbers, a forest plot's log axis, a tree's checks; CRC-32, PackBits, a TIFF's directory, a PNG's pHYs and a ZIP;
three-line tables' heads, italics, LaTeX, CSV, Markdown and Word XML; the self-check's loop: asked again once, with the
passages named, only while rounds of tools are left, an answer written on read whole, a rewrite that fails, is stopped
or is cut short taken out of the turn, the page told where the answer it was about ends) and
the page in Chromium against scripted providers (`tests/web_mock.py`): a MiniMax-style stream (cumulative
`reasoning_details` and content, streamed tool arguments) and a Claude stream through the real SDK, checking the
requests (`reasoning_split`, `max_completion_tokens`, `reasoning_details` and thinking signatures replayed, fallbacks),
the chip states, the self-check (the passage that does not exist named to the model, looked for again, the answer given
without it, the first answer folded with its chips and not counted, the note replayed in the next turn, an answer
written on after a cut checked whole, a page reloaded as the rewrite ran keeping the first answer and sending it in the
next turn, a rewrite the day's free calls ran out before leaving the first answer and pausing the service), the
highlighted passage, Tao-R1 in the chip and under the answer, persistence across a reload, an answer cut at the output
limit written on and shown as one, and a reply that only thought asked again with less (MiniMax without thinking, Claude
at low effort), and Claude's stream that ends part-way or without a stop reason asked again; a chart drawn while the
search beside it is held — the steps counting, 不再等待 offered and taken, the search skipped and the answer noted as
perhaps incomplete, a search past its deadline ended, a stop that leaves the page usable, and two rounds' calls under
one id each shown with its own end (the second, the same search, answered from the first); the wait for the model said in the first round and in a
later one under its finished steps, with its seconds, the word that the service is slow after half a minute, and which
try it is once a request that failed is asked again — gone once the reply comes; the answer asked for with no
tool to call once 不再等待 is taken or the rounds are used, a stopped turn taken up again by 继续作答 with no call run again,
and a model that keeps calling tools ending with a notice, taken up again and still running none, and a turn whose day's
free calls run out while its search runs, failing once, the service paused until the hour the relay named (the composer
saying so; a question, 继续作答 and 重试 held back, nothing sent; a page opened again still paused) and answered by 继续作答 once
it is over, its search not run again; a research run on the server queued behind another, then running, a second tab
leaving the turn to the first, the page closed and opened again — the turn ended with what it had, the run followed
again to its end, its results in the 研究 panel and in the turn, which 继续作答 answers from —, a stop stopping the run on the
server, and a run begun from the 研究 panel followed again after a reload; Claude's answer stopped part-way and taken up
again (the part shown dropped, `tool_choice` `none`, the page's note after the results, no self-check, both runs'
records); and
a page served elsewhere (as on GitHub Pages) connecting to a server in one step, using it again after a reload, and a
token taken from the address (and its absence reported); an API set by hand (address, model, key, headers, parameters —
checked in the request it makes — and its context budget: 自动 the general one, a number set kept, the reply's room
half of it, an earlier turn that does not fit left out and the model told, the page keeping it, and emptied again as it was); the default service (a stand-in relay): asked at once without a key, no key sent by the
page, the consent question once, a turn recorded only after 同意 (its fields and times, no key or settings), none after 不记录 or
once switched off under 设置 → 数据, a relay slow to answer (6 s) or missed once still found, and the page asking for a
key while the relay is down; an answer rated (👎 dismissed and nothing sent; then reasons ticked and unticked, a few words,
the turn attached; still pressed after a reload, taken back when pressed again; 👍 refused once and said in the dialog,
then sent without the turn; on a recorded turn, named by its ids and carrying none of it; no thumbs from a relay that takes
no feedback); a question about the assistant answered by the page (no model called, no key needed, the
same words when regenerated, recorded as `fixed`, replayed to the model when the conversation goes on) while one that asks
more goes to the model, asked for no thinking, showing and storing none; a study's figures and tables under its step (tabs
图 1 … 表 1 …, a chart as its table and in the journal style, exported as PNG at 300 dpi and TIFF at 600 dpi read back with
their resolution, an 85 mm SVG, CSV; all the figures in panels, all the tables in one Word document; a table downloaded as
LaTeX and copied as HTML), a ```chart block drawn in the answer and a table it writes (its caption and notes gathered, saved
as Word and read back), the model told only the titles, the same comparison asked again answered from the first (its step
and the model told, its figures not shown twice), and the 工具台's charts; and, with
我的资料 (`tests/test_userdata.py` too): the notice, a GB18030 CSV uploaded to a server on this machine, made anonymous,
analysed, a `mine:` row cited and checked, nothing naming a patient sent to the model and no record sent; the browser's
own runtime (the worker's code and IndexedDB, with a stand-in for Pyodide whose Python runs in the test) keeping a
workbook across a reload; and the page working with a server elsewhere keeping the data in the browser; and, with
`TAOCHRONOS_PYODIDE_E2E=1`, the built site in Chromium on an http:// origin of another machine (no Cache API) —
Pyodide, the 要籍语料 downloaded, the first-ranked works indexed before it answers and the rest in the background, the
store kept in IndexedDB and a reload that downloads no corpus, a turn answered on it.  The browser tests are skipped where Playwright or Chromium is missing.  `relay/test/relay.test.js`
(`node --test`, in CI) — the Worker's handler and its two stores on SQLite: the key added by the relay and never shown,
origins, models, output cap and body size, the three limits and a new day, MiniMax's refusals turned into plain messages,
an upstream that sends nothing given up and asked again within the one call the visitor was counted for (silent every
time: told so; a 5xx or a failed connection asked again, a refusal not; a visitor who leaves ending it), a quota spent
told apart from a busy moment and the upstream's `Retry-After` passed on, the default model asked from more than one
place (a silent ask joined by the next place's and the place remembered, a slow place not thrown away, a failure asked
at the next place, a place's own refusal asked about at another and the service's own word told at once, the placed
object forwarding to the two model services' hosts only and ending a call it hears nothing of, a record keeping how
many asks a reply took and where it came from), no reasoning let through when the page asks for none (however the stream is cut),
the records reduced to their fields, feedback taken from any visitor on its own limits and reduced to its fields, and the
collector's token, cursor, deletion and ids never reused.
`tests/test_relay_collect.py` — `relay/collect.py` against a stand-in relay: records pulled once, by day, the cursor
committed with them, deleted only once held, a deployment checked (and a refused key explained; the places the model
service's host answers from told in the log, never the deployment's failure).  The site build writes
`site.json` only when given a relay, carries the texts' attribution, and never a conversation record or a key.

**Types.**  The JavaScript is type-checked as it is, with no build: a file whose first line is `// @ts-check` is read by
`tsc` under strict, its types written in JSDoc, and what reaches the page from the chat runtime — its answers, the
messages to and from its worker — declared in `tools/typecheck/types/`, outside `web/`, which the site copies whole.
CI runs it (`ci.yml`, `typecheck`); [tools/typecheck/README.md](../tools/typecheck/README.md) says how to run it, how to
opt a file in, and why JSDoc rather than TypeScript files.

## Limits

* In the browser the corpus is the 要籍语料: 533 of the 535 key works, the first whole, the others in chapters spread
  through the book — enough to read and compare the main classics, not the whole literature; the page says so, and so
  does the model's standing instruction.  The first visit downloads about 20 MB (Pyodide and the corpus) and indexes the
  corpus (the first-ranked works before the runtime answers, the rest in the background); later visits open it from
  IndexedDB.  A browser that keeps no site data (a private window) indexes it on every visit.  `modern.search` reads its cached records only (no network from
  Python in the browser); `vision.layout` needs a file on the server's disk.
* Quotation checks compare characters after removing punctuation and spacing, then after the harness's normalisation
  (`philology.normalize`); a quotation that abridges the passage (「……」 dropped words) reads as a mismatch, by design:
  the reader is sent to the passage.  Checks run against the corpus the page is connected to: a passage id from the full
  corpus reads as "no such passage" in the browser — reconnect the server and the check runs again.
* Research in the browser runs the deterministic procedures (no model inside the harness); on the local server
  `--llm` gives its judgement roles a model.
* A provider that does not allow browser requests needs the local server's proxy.
* Python in the browser can be interrupted only where the page is cross-origin isolated (served with
  `Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy`); the site sends the first only, so there a call the page
  no longer waits for runs to its end, and the runtime is started again if it holds up another.
* The site's server keeps its research runs on its container's disk, which does not outlast the container: a run the
  container stopped with (asleep, or replaced) is lost, and the page says so; `taochronos serve` keeps them across a
  restart.
* 我的资料 reads no PDF, scanned image, .xls or .doc (it says what to save them as); it finds the names a table's heads
  or a label (姓名：) mark, not a name written freely in a text; a server's data lives in its memory (gone when it
  stops); with the site's server, the first upload starts the browser's runtime, which downloads it on a first visit.
