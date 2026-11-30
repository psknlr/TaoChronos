"""A scripted OpenAI-compatible provider for the web client's end-to-end tests, streaming the way MiniMax does.

MiniMax (with ``reasoning_split``) streams its thinking in ``delta.reasoning_details`` and, in its own examples, both that
and ``delta.content`` as cumulative text; tool-call arguments arrive in pieces.  The first reply of a turn asks for
``classics__search``; once the turn holds a tool result, the reply is an answer with four citations — one quoted
verbatim, one misquoted, one to a passage that does not exist and one quoted in the traditional script — and, as a model
forgetting its instructions would, the names of the tools and fields it worked with, which the page tells in plain words
(web/js/redact.js).  The page's self-check (自查, web/js/agent.js) names the passage that does not exist; asked so, the
model searches again and answers without it.  A message carrying the user's data (我的资料: the page's note on it) is
answered by analysing its prescriptions (``mydata__prescriptions``) and citing its first row.  A question asking for 长篇
is answered at the output limit (``finish_reason: length``) part-way, and the rest when the page asks it to write on;
one asking it to 想得很久 spends the limit on its thinking, and answers when asked again without.  One asking for 图表与原文
compares two formulas and searches the classics in the same round, and answers with what the round gave it (the test may
hold the search); one asking it to 再查一遍 searches twice (with 图表, compares twice), in two rounds, each call under the
same id (as a service that numbers its calls afresh in each reply does); one asking it to 不停地查 searches in every reply,
however it is asked (as a service that drops ``tool_choice`` would); one asking it to 做一次研究 asks for a research run
(``taochronos_research``), and answers once it has its result.  Offered the diet tools (a conversation of the diet mode,
web/js/diet/), it assesses the visitor (``diet__assess``), plans their day (``diet__plan``) and answers, naming the tool
it used as a model forgetting its instructions would.  Every request is recorded for the test to inspect.
"""

from __future__ import annotations

import codecs
import json
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ANSWER = ("## 结论\n\n《伤寒论》以桂枝汤治太阳中风。\n\n"
          "- 原文：「太阳病，头痛，发热，汗出，恶风，桂枝汤主之」[[shanghanlun.c013]]\n"
          "- 节引：「太阳中风，阳浮而阴弱，桂枝汤主之」[[shanghanlun.c012]]\n"
          "- 一个不存在的出处[[fake.999]]\n"
          "- 繁体引文：「太陽病，頭痛，發熱」[[shanghanlun.c013]]\n\n"
          "| 书 | 朝代 |\n|---|---|\n| 伤寒论 | 东汉 |\n\n"
          "以上经 classics__search 检得，可用 `validation__verify_quote` 复核，出处附 passage_id。\n\n"
          "这是计算与文献检索的结果，不构成医疗建议。")
# the answer again, once the page's self-check named the passage it cited that the corpus has not: that line dropped
MENDED = ANSWER.replace("- 一个不存在的出处[[fake.999]]\n", "")
assert MENDED != ANSWER
SELF_CHECK = "［自查："  # how the page's self-check note to the model begins (web/js/agent.js, reviewNote)
THINKING = ["用户问桂枝汤", "用户问桂枝汤的主治，先检索原文。"]
# a question asking for 图表: the model compares two formulas (a study whose result carries charts and tables), then
# draws a chart of its own in a ```chart block and writes a table with its caption and notes
CHART_ANSWER = ("两方的对照见上方图表。合两方的共有药味作图如下：\n\n```chart\n"
                '{"type":"hbar","title":"桂枝汤与麻黄汤共有之药","x":{"key":"药"},"series":[{"key":"方数","label":"方数"}],'
                '"rows":[{"药":"桂","方数":2},{"药":"甘草","方数":2}],"source":"演示语料"}'
                "\n```\n\n以上数字出自方剂比较的结果。\n\n表1　两方共有之药的剂量\n\n"
                "| 药 | 桂枝汤 | 麻黄汤 |\n|:---|:---:|:---:|\n| 桂 | 三两 | 二两 |\n| 甘草 | 二两 | 一两 |\n\n"
                "注：剂量照原书所写；n = 2。")


# a question asking for 图表与原文: a comparison and a search in one round; the answer says what it could not use
BOTH = "图表与原文"
PARTIAL_ANSWER = "两方的对照见上方图表。原文的检索没有等到结果，这里没有引用原文；需要时可以再问一次。"
# a question asking to search again: the same search in two rounds, both calls under one id
AGAIN = "再查一遍"
# a question asking to search on and on: a search in every reply, even one asked with no tool to call
KEEP_CALLING = "不停地查"
# a question asking for a research run (taochronos_research): a server runs it in the background
RESEARCH = "做一次研究"
# a diet conversation (the diet tools offered): assessed, planned, answered
DIET_PROFILE = {"goal": "lose_weight", "age": 30, "sex": "male", "height_cm": 170, "weight_kg": 78, "activity": "sedentary",
                "conditions": ["none"]}
DIET_ANSWER = ("## 今天的方案\n\n按你的情况，每天约摄入上方步骤中核算的热量范围；三餐见上方方案，点餐时少饭、多菜、汤汁少喝。\n\n"
               "以上由 diet__plan 核算，不构成诊断或治疗。")
# a diet turn asking for medicinal dishes: the dishes of a breakfast for qi deficiency in China, and an answer quoting the
# first dish's classic as the tool returned it, with its passage id (the page checks it word for word)
MEDICINAL = "药膳"
MEDICINAL_ARGS = {"profile": {"conditions": ["none"], "medicines": ["none"]}, "constitution": {"primary": ["qixu"], "source": "questionnaire"},
                  "region": "CN", "time": "breakfast"}
# the page's note on a turn taken up again (继续作答, web/js/agent.js resumeNote), after the last of its tool results
RESUMED = "［提示：上一次作答没有完成，工具不再调用。请根据上面已有的工具结果直接作答；没有得到的结果，请在回答中说明缺了什么，不要编造］"
# a message carrying the user's data: its prescriptions analysed by diagnosis, its first row quoted
DATA_ANSWER = ("## 用药规律\n\n高频药物、药对与各组用药见上方图表。\n\n"
               "- 第一张处方：「处方：柴胡12g 黄芩9g」[[mine:{id}.r1]]\n\n统计只描述这份资料，不构成诊疗建议。")
DATA_ID = re.compile(r"资料（已脱敏）：(d[0-9a-z]+)「")
# the page's note asking the model to write on an answer cut at the output limit (web/js/agent.js), and where the long
# answer is cut: in the middle of a line
WRITE_ON = "［提示：上面的回答在输出上限处被截断了"
LONG_CUT = ANSWER.index("节引") + 1
USAGE = {"prompt_tokens": 1200, "completion_tokens": 180}


class MockProvider(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, port: int = 0) -> None:
        super().__init__(("127.0.0.1", port), _Handler)
        self.requests: list[dict] = []

    @property
    def base_url(self) -> str:
        return f"http://127.0.0.1:{self.server_address[1]}/v1"

    def start(self) -> "MockProvider":
        threading.Thread(target=self.serve_forever, daemon=True).start()
        return self


# 小道 · 科研综述: a stage's prompt (web/js/review/prompts.js), answered as a model that keeps the rules would — from the
# records the stage gives, its findings in their sources' own words, its sentences citing them (tests/test_review.py)
REVIEW = "You are one stage of Taot Scientific Review"


def _between(text: str, a: str, b: str) -> str | None:
    i = text.find(a)
    if i < 0:
        return None
    j = text.find(b, i + len(a))
    return text[i + len(a): j if j >= 0 else None]


def _json_between(text: str, a: str, b: str):
    part = _between(text, a, b)
    try:
        return json.loads(part.strip()) if part is not None else None
    except ValueError:
        return None


def _sentences(text: str) -> list[str]:
    import re as _re
    guarded = _re.sub(r"(\d)\.(\d)", "\\1\x00\\2", text or "")
    return [x.replace("\x00", ".").strip() for x in _re.findall(r"[^.!?。！？]+[.!?。！？]", guarded)]


def review_answer(user: str) -> str:
    import re as _re
    if user.startswith("Stage 1 —"):
        return json.dumps({"objective": "To review how artificial intelligence supports drug discovery in traditional Chinese medicine.",
                           "scope": "AI methods for TCM drug discovery", "population": None, "methodology": "narrative synthesis",
                           "contribution": "a map of the evidence", "concepts": [
                               {"term": "artificial intelligence", "synonyms": ["machine learning"], "chinese": "人工智能"},
                               {"term": "traditional Chinese medicine", "synonyms": ["herbal medicine"], "chinese": "中医"}],
                           "classical_terms": [], "years": {"from": 2000, "to": 2026}})
    if user.startswith("Stage 2 —"):
        return json.dumps({"databases": ["pubmed", "europepmc"], "queries": [
            {"source": "pubmed", "query": "(artificial intelligence OR machine learning) AND (traditional Chinese medicine OR herbal medicine)", "limit": 20},
            {"source": "europepmc", "query": "machine learning traditional Chinese medicine", "limit": 20}],
            "classical_queries": [], "inclusion": ["AI or computational methods for traditional Chinese medicine drug discovery"],
            "exclusion": ["not about traditional Chinese medicine", "retracted publications"], "years": {"from": 2000, "to": 2026},
            "study_types": ["any"], "languages": ["en"]})
    if user.startswith("Stage 4 —"):
        records = _json_between(user, "<evidence>", "</evidence>") or []
        return json.dumps({"decisions": [{"id": r["id"], "include": "Chinese medicine" in (r.get("title") or "") or "herbal" in (r.get("title") or ""),
                                          "reason": "AI work on TCM" if "Chinese medicine" in (r.get("title") or "") else "not about TCM"} for r in records]})
    if user.startswith("Stage 5 —"):
        out = []
        for rid, text in _re.findall(r'<record id="(ev_\d{6})">([\s\S]*?)</record>', user):
            found = [x for x in _sentences(text) if _re.search(r"\d", x)][:2] or _sentences(text)[:1]
            n = _re.search(r"(\d[\d,]*) patients", text)
            out.append({"id": rid, "study_design": "randomized_controlled_trial" if "trial" in text.lower() else "in_silico",
                        "population": None, "sample_size": int(n.group(1).replace(",", "")) if n else None,
                        "findings": [{"text": x, "quote": x} for x in found], "limitations": []})
        return json.dumps({"records": out})
    if user.startswith("Stage 6 —"):
        records = _json_between(user, "<evidence>", "</evidence>") or []
        return json.dumps({"themes": [{"name": "Machine learning for herb-target prediction", "evidence": [r["id"] for r in records], "summary": "models"}],
                           "conflicts": []})
    if user.startswith("Stage 7 —"):
        sections = _json_between(user, "(keep every key): ", "\nThemes:") or []
        return json.dumps({"title": "Artificial Intelligence in Traditional Chinese Medicine Drug Discovery: A Narrative Review",
                           "keywords": ["artificial intelligence", "traditional Chinese medicine", "drug discovery"],
                           "sections": [{"key": x["key"], "heading": x.get("heading") or x["role"].replace("_", " ").title()} for x in sections]})
    if user.startswith('Stage 8 — write the "Literature Search Methods"'):
        facts = _json_between(user, "PRISMA-compliant process): ", "\nWrite paragraphs only") or {}
        return (f"This AI-assisted narrative search covered {', '.join(facts.get('databases') or [])}. The searches returned {facts.get('records_found')} records; "
                f"after deduplication {facts.get('after_deduplication')} remained and {facts.get('included')} were included.")
    if user.startswith("Stage 8 — write the section"):
        records = _json_between(user, "<evidence>", "</evidence>") or []
        out = []
        for r in records:
            f = (r.get("findings") or [None])[0]
            if f:
                out.append(f"{f['quote'].rstrip('.')} [{r['id']}].")
        return " ".join(out) or "Further work should examine these questions in prospective designs."
    if user.startswith("Write the abstract"):
        return ("Background: artificial intelligence is being applied to drug discovery in traditional Chinese medicine. Objectives: this review maps "
                "the methods and the evidence behind them. Principal findings: machine learning models propose targets and compounds, and a few "
                "predictions were confirmed experimentally, while clinical evidence remains limited. Conclusions: the field is promising but early, "
                "and prospective validation is needed before clinical use. Computational predictions require experimental confirmation.")
    if user.startswith("Stage 9 — for each numbered sentence"):
        listed = _json_between(user, "Sentences: ", "\nReturn JSON") or []
        return json.dumps({"verdicts": [{"i": x["i"], "verdict": "supported", "reason": ""} for x in listed]})
    if user.startswith("Stage 9 — revise the section"):
        return _between(user, "The section:\n", "\nReturn the whole revised section") or ""
    return "{}"


class _Handler(BaseHTTPRequestHandler):
    server: MockProvider
    protocol_version = "HTTP/1.1"

    def log_message(self, *args) -> None:  # quiet
        pass

    def _cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self) -> None:
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        self.server.requests.append({"path": self.path, "headers": dict(self.headers), "body": body})
        messages = body.get("messages", [])
        said = [m.get("content") if isinstance(m.get("content"), str) else json.dumps(m.get("content"), ensure_ascii=False)
                for m in messages]
        # the question: the last user message that is not the page's note
        last_user = max((i for i, m in enumerate(messages) if m.get("role") == "user" and not said[i].startswith(WRITE_ON)), default=-1)
        answered = any(m.get("role") == "tool" for m in messages[last_user + 1:])
        asked = said[last_user] if last_user >= 0 else ""
        mine = DATA_ID.search(asked)
        charting = mine.group(1) if mine else "图表" in asked
        mended = asked.startswith(SELF_CHECK)
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Transfer-Encoding", "chunked")
        self.end_headers()
        diet = any((t.get("function") or {}).get("name") == "diet__assess" for t in body.get("tools") or [])
        if said and messages[0].get("role") == "system" and REVIEW in said[0]:
            # a stage of 小道 · 科研综述 (web/js/review/prompts.js): answered from what the stage gives
            chunks = self._said(review_answer(asked))
        elif diet:
            done = sum(m.get("role") == "tool" for m in messages[last_user + 1:])
            chunks = self._medicinal(done, messages) if MEDICINAL in asked else self._diet(done)
        elif body.get("tools") and answered and "长篇" in asked:
            chunks = self._long(said[-1].startswith(WRITE_ON))
        elif body.get("tools") and answered and "想得很久" in asked:
            chunks = self._answer() if body.get("thinking") == {"type": "disabled"} else self._overthought()
        elif body.get("tools") and BOTH in asked:
            chunks = self._said(PARTIAL_ANSWER) if answered else self._two_calls()
        elif body.get("tools") and KEEP_CALLING in asked:
            chunks = self._tool_call()
        elif body.get("tools") and RESEARCH in asked:
            chunks = self._answer() if answered else self._research()
        elif body.get("tools") and AGAIN in asked:
            searched = sum(m.get("role") == "tool" for m in messages[last_user + 1:])
            chunks = self._answer(charting) if searched >= 2 else self._tool_call(charting)
        else:
            chunks = (self._answer(charting, mended) if answered else self._tool_call(charting)) if body.get("tools") else self._answer()
        for chunk in chunks:
            chunk = {"id": "mock-1", "object": "chat.completion.chunk", "model": body.get("model") or "", **chunk}
            self._write(f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n")
        self._write("data: [DONE]\n\n")
        self.wfile.write(b"0\r\n\r\n")

    def _write(self, text: str) -> None:
        data = text.encode("utf-8")
        self.wfile.write(f"{len(data):X}\r\n".encode() + data + b"\r\n")
        self.wfile.flush()

    @staticmethod
    def _reasoning(text: str) -> dict:
        return {"choices": [{"index": 0, "delta": {"reasoning_details": [
            {"type": "reasoning.text", "id": "rd-1", "format": "MiniMax-response-v1", "index": 0, "text": text}]}}]}

    def _tool_call(self, charting: bool | str = False):
        yield {"choices": [{"index": 0, "delta": {"role": "assistant", "content": ""}}]}
        for t in THINKING:  # cumulative
            yield self._reasoning(t)
        name, pieces = ("mydata__prescriptions", ('{"group": ', '"诊断"}')) if isinstance(charting, str) else \
            ("study__compare", ('{"formulas": ["桂枝汤",', ' "麻黄汤"]}')) if charting else \
            ("classics__search", ('{"query": "桂枝汤', ' 主之", "k": 3}'))
        yield {"choices": [{"index": 0, "delta": {"tool_calls": [
            {"index": 0, "id": "call_1", "type": "function", "function": {"name": name, "arguments": ""}}]}}]}
        for piece in pieces:  # incremental
            yield {"choices": [{"index": 0, "delta": {"tool_calls": [{"index": 0, "function": {"arguments": piece}}]}}]}
        yield {"choices": [{"index": 0, "delta": {}, "finish_reason": "tool_calls"}]}

    def _answer(self, charting: bool | str = False, mended: bool = False):
        yield self._reasoning("classics__search 检索到了原文，整理作答。")
        text = DATA_ANSWER.format(id=charting) if isinstance(charting, str) else CHART_ANSWER if charting else \
            MENDED if mended else ANSWER
        for cut in (8, 40, 90, 160, len(text)):  # cumulative, as in MiniMax's own streaming example
            yield {"choices": [{"index": 0, "delta": {"content": text[:cut]}}]}
        yield {"choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}], "usage": USAGE}

    def _research(self):
        """A research run of one round."""
        yield {"choices": [{"index": 0, "delta": {"role": "assistant", "content": ""}}]}
        yield self._reasoning("先做一次多智能体研究。")
        yield {"choices": [{"index": 0, "delta": {"tool_calls": [{"index": 0, "id": "call_r", "type": "function", "function": {
            "name": "taochronos_research", "arguments": '{"question": "桂枝汤的源流", "max_rounds": 1}'}}]}}]}
        yield {"choices": [{"index": 0, "delta": {}, "finish_reason": "tool_calls"}]}

    def _two_calls(self):
        """A comparison of two formulas and a search of the classics, in one round."""
        yield {"choices": [{"index": 0, "delta": {"role": "assistant", "content": ""}}]}
        yield self._reasoning("先作图，同时检索原文。")
        for i, (name, args) in enumerate((("study__compare", '{"formulas": ["桂枝汤", "麻黄汤"]}'),
                                          ("classics__search", '{"query": "桂枝汤 主之", "k": 3}'))):
            yield {"choices": [{"index": 0, "delta": {"tool_calls": [
                {"index": i, "id": f"call_{i + 1}", "type": "function", "function": {"name": name, "arguments": args}}]}}]}
        yield {"choices": [{"index": 0, "delta": {}, "finish_reason": "tool_calls"}]}

    def _diet(self, done: int):
        """A diet turn: the assessment, then the day's plan, then the answer."""
        if done >= 2:
            yield from self._said(DIET_ANSWER)
            return
        yield {"choices": [{"index": 0, "delta": {"role": "assistant", "content": ""}}]}
        name, args = ("diet__assess", {"profile": DIET_PROFILE}) if done == 0 else ("diet__plan", {"profile": DIET_PROFILE, "days": 1})
        yield {"choices": [{"index": 0, "delta": {"tool_calls": [{"index": 0, "id": f"call_d{done}", "type": "function", "function": {
            "name": name, "arguments": json.dumps(args)}}]}}]}
        yield {"choices": [{"index": 0, "delta": {}, "finish_reason": "tool_calls"}]}

    def _medicinal(self, done: int, messages: list):
        """A medicinal-dish turn: the tool, then an answer naming the first dish and quoting its classic."""
        if done == 0:
            yield {"choices": [{"index": 0, "delta": {"role": "assistant", "content": ""}}]}
            yield {"choices": [{"index": 0, "delta": {"tool_calls": [{"index": 0, "id": "call_m0", "type": "function", "function": {
                "name": "diet__medicinal", "arguments": json.dumps(MEDICINAL_ARGS)}}]}}]}
            yield {"choices": [{"index": 0, "delta": {}, "finish_reason": "tool_calls"}]}
            return
        result = json.loads([m for m in messages if m.get("role") == "tool"][-1]["content"])
        first = result["dishes"][0]
        q = first["classics"][0]
        yield from self._said(f"## 早餐药膳\n\n推荐{first['zh']}。《{q['work']}》：「{q['quote']}」[[{q['passage_id']}]]——这是古籍的说法，不是现代疗效证据。")

    @staticmethod
    def _said(text: str):
        yield {"choices": [{"index": 0, "delta": {"content": text}}]}
        yield {"choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}], "usage": USAGE}

    def _long(self, writing_on: bool):
        """The answer cut at the output limit part-way; asked to write on, the rest."""
        if not writing_on:
            yield self._reasoning("长篇作答，先写结论。")
        yield {"choices": [{"index": 0, "delta": {"content": ANSWER[LONG_CUT:] if writing_on else ANSWER[:LONG_CUT]}}]}
        yield {"choices": [{"index": 0, "delta": {}, "finish_reason": "stop" if writing_on else "length"}], "usage": USAGE}

    def _overthought(self):
        """All of the output limit spent on thinking: no answer."""
        yield self._reasoning("想了又想，还没想完……")
        yield {"choices": [{"index": 0, "delta": {}, "finish_reason": "length"}], "usage": USAGE}


class MockAnthropic(ThreadingHTTPServer):
    """The same two replies in the Anthropic Messages stream: thinking (with a signature), a tool_use, then text — the
    answer without the passage that does not exist once the page's self-check has named it.  As the OpenAI-compatible
    one does, it cuts a 长篇 answer at ``max_tokens`` and spends the limit on thinking for 想得很久 (answering when asked
    again at low effort); asked to 断流, its stream ends part-way the first time, and the second stops without saying why
    (``message_stop`` with no ``message_delta``); asked to 慢慢 answer, it begins and then sends nothing but pings, until
    the turn is taken up again (the page's note after its tool results)."""

    daemon_threads = True

    def __init__(self, port: int = 0) -> None:
        super().__init__(("127.0.0.1", port), _AnthropicHandler)
        self.requests: list[dict] = []
        self.broken = 0  # the 断流 answers sent so far

    @property
    def base_url(self) -> str:
        return f"http://127.0.0.1:{self.server_address[1]}/v1"

    def start(self) -> "MockAnthropic":
        threading.Thread(target=self.serve_forever, daemon=True).start()
        return self


class _AnthropicHandler(_Handler):
    server: MockAnthropic

    def do_POST(self) -> None:
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        self.server.requests.append({"path": self.path, "headers": dict(self.headers), "body": body})
        messages = body["messages"]
        last = messages[-1]
        answered = isinstance(last.get("content"), list) and any(b.get("type") == "tool_result" for b in last["content"])
        writing_on = isinstance(last.get("content"), str) and last["content"].startswith(WRITE_ON)
        # the question: the last user message in words, not the page's note — or the self-check's note, once it is asked
        asked = next((m["content"] for m in reversed(messages) if m["role"] == "user" and isinstance(m["content"], str)
                      and not m["content"].startswith(WRITE_ON)), "")
        mended = asked.startswith(SELF_CHECK)
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Transfer-Encoding", "chunked")
        self.end_headers()
        if (answered or writing_on) and "长篇" in asked:
            events = self._long(writing_on)
        elif answered and "想得很久" in asked:
            events = self._text() if (body.get("output_config") or {}).get("effort") == "low" else self._overthought()
        elif answered and "断流" in asked and self.server.broken < 2:
            self.server.broken += 1
            events = self._text(broken="early" if self.server.broken == 1 else "unsaid")
        elif answered and "慢慢" in asked and not str(last["content"][-1].get("content")).endswith(RESUMED):
            events = self._held()
        else:
            events = self._text(mended) if answered else self._tool()
        try:
            for event in events:
                self._write(f"event: {event['type']}\ndata: {json.dumps(event, ensure_ascii=False)}\n\n")
            self.wfile.write(b"0\r\n\r\n")
        except (BrokenPipeError, ConnectionResetError):
            pass  # the page let go of it (a stop)

    @staticmethod
    def _start(stop=None):
        return {"type": "message_start", "message": {"id": "msg_1", "type": "message", "role": "assistant", "model": "claude-opus-5",
                                                      "content": [], "stop_reason": stop, "stop_sequence": None,
                                                      "usage": {"input_tokens": 900, "output_tokens": 1}}}

    def _tool(self):
        yield self._start()
        yield {"type": "content_block_start", "index": 0, "content_block": {"type": "thinking", "thinking": "", "signature": ""}}
        yield {"type": "content_block_delta", "index": 0, "delta": {"type": "thinking_delta", "thinking": "先检索原文。"}}
        yield {"type": "content_block_delta", "index": 0, "delta": {"type": "signature_delta", "signature": "sig-abc"}}
        yield {"type": "content_block_stop", "index": 0}
        yield {"type": "content_block_start", "index": 1, "content_block": {"type": "tool_use", "id": "toolu_1", "name": "classics__search", "input": {}}}
        yield {"type": "content_block_delta", "index": 1, "delta": {"type": "input_json_delta", "partial_json": '{"query": "桂枝汤'}}
        yield {"type": "content_block_delta", "index": 1, "delta": {"type": "input_json_delta", "partial_json": ' 主之", "k": 3}'}}
        yield {"type": "content_block_stop", "index": 1}
        yield {"type": "message_delta", "delta": {"stop_reason": "tool_use", "stop_sequence": None}, "usage": {"output_tokens": 40}}
        yield {"type": "message_stop"}

    def _text(self, mended: bool = False, broken: str = ""):
        """The answer (without the passage that does not exist, `mended`, once the self-check has named it); ``broken``:
        "early", the stream ends part-way; "unsaid", it stops without a stop reason."""
        text = MENDED if mended else ANSWER
        yield self._start()
        yield {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}}
        for piece in (text[:30],) if broken else (text[:30], text[30:]):
            yield {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": piece}}
        if broken == "early":
            return
        yield {"type": "content_block_stop", "index": 0}
        if not broken:
            yield {"type": "message_delta", "delta": {"stop_reason": "end_turn", "stop_sequence": None}, "usage": {"output_tokens": 120}}
        yield {"type": "message_stop"}

    def _held(self):
        """The answer begun, then pings only (for half a minute at most), until the page lets go of it."""
        yield self._start()
        yield {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}}
        yield {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": ANSWER[:30]}}
        for _ in range(300):
            time.sleep(0.1)
            yield {"type": "ping"}

    def _long(self, writing_on: bool):
        """The answer cut at max_tokens part-way; asked to write on, the rest."""
        yield self._start()
        yield {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}}
        piece = ANSWER[LONG_CUT:] if writing_on else ANSWER[:LONG_CUT]
        yield {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": piece}}
        yield {"type": "content_block_stop", "index": 0}
        yield {"type": "message_delta", "delta": {"stop_reason": "end_turn" if writing_on else "max_tokens", "stop_sequence": None},
               "usage": {"output_tokens": 120}}
        yield {"type": "message_stop"}

    def _overthought(self):
        """All of max_tokens spent on thinking: no answer."""
        yield self._start()
        yield {"type": "content_block_start", "index": 0, "content_block": {"type": "thinking", "thinking": "", "signature": ""}}
        yield {"type": "content_block_delta", "index": 0, "delta": {"type": "thinking_delta", "thinking": "想了又想，还没想完……"}}
        yield {"type": "content_block_stop", "index": 0}
        yield {"type": "message_delta", "delta": {"stop_reason": "max_tokens", "stop_sequence": None}, "usage": {"output_tokens": 64000}}
        yield {"type": "message_stop"}


PUBLIC_MODEL = "Tao-R1"          # the default service's model, as the page knows it (relay/src/relay.js: PUBLIC_MODEL)
UPSTREAM_MODEL = "MiniMax-M3"    # the model behind it (relay.js: MODELS)
# the relay's refusal once a visitor's free calls for the day are spent (relay.js: its gate's "day"), and the seconds it
# asks the page to wait: to its midnight
SPENT = "今天的免费额度已用完（每人每天 600 次模型调用），明天再来，或在“设置 → 模型”里填入自己的 API Key"
SPENT_FOR = 3600
_MODEL_FIELD = re.compile(r'"model"\s*:\s*"(?:[^"\\]|\\.)*"')
_FORMAT_FIELD = re.compile(r'"format"\s*:\s*"MiniMax-')


def _upstream_request(raw: bytes) -> bytes:
    """The page's request in the upstream's own terms, as the relay sends it: its model, its parameters, its formats."""
    body = json.loads(raw or b"{}")
    if body.get("model") in (None, "", PUBLIC_MODEL):
        body["model"] = UPSTREAM_MODEL
    body.setdefault("reasoning_split", True)
    for m in body.get("messages") or []:
        for d in (m.get("reasoning_details") or []) if isinstance(m, dict) else []:
            if isinstance(d, dict) and str(d.get("format", "")).startswith("Tao-"):
                d["format"] = "MiniMax-" + d["format"][len("Tao-"):]
    return json.dumps(body, ensure_ascii=False).encode("utf-8")


def _public_event(text: str) -> str:
    """One event of the reply as a visitor sees it (relay.js: publicText): the public model name and formats."""
    return _FORMAT_FIELD.sub('"format":"Tao-', _MODEL_FIELD.sub(f'"model":"{PUBLIC_MODEL}"', text))


class MockRelay(ThreadingHTTPServer):
    """道乃久默认服务 as the page sees it (relay/src/relay.js): health, the model calls forwarded to ``upstream`` with the
    relay's own key (in the upstream's terms, the reply in the service's own), the conversation records and the feedback
    on answers.  Records what the browser sent — the page never sends a key.  With ``refuse_feedback`` (a status), the
    next feedback is refused so.  With ``spent``, the day's free calls are used up: each model
    call is refused as the relay refuses it (429, ``daily_limit``, and ``Retry-After``: the seconds to its midnight,
    here ``SPENT_FOR``).  With ``activity``, it is a relay with the site's activity ledger (security/ledger.js): its
    health says the page may name its turns, send its visitor's pass and tell a turn's end, and it takes those ends
    (``beacons``: what the page sent to /v1/activity).  With ``accounts``, it serves signed-in people only
    (ACCOUNTS=required): what spends it carries a pass the console gave (``passes``, X-Tao-Account), else is refused as
    the relay refuses it (401, ``sign_in``; ``refused``: the paths).  With ``guests`` besides, a guest's pass the console
    gave (``guest_passes``, X-Tao-Guest) lets one question through — the calls of its first turn — and the next is refused
    so (docs/adr/0045-a-guests-first-question.md)."""

    daemon_threads = True
    SECRET = "relay-held-secret"

    def __init__(self, upstream: str, port: int = 0, logs: bool = True, feedback: bool = True, second: str = "",
                 sponsor: bool = False, default: str = "", activity: bool = False, accounts: bool = False, guests: bool = False) -> None:
        super().__init__(("127.0.0.1", port), _RelayHandler)
        self.accounts = accounts       # signed-in people only: a pass on each call that spends the service
        self.guests = guests           # and a guest's one question, with a guest's pass
        self.guest_passes: set[str] = set()      # the guests' passes the console gave
        self.guest_turns: dict[str, str] = {}    # a guest's pass → the turn of its one question
        self.passes: set[str] = set()  # the passes the console gave
        self.refused: list[str] = []   # the calls refused for want of one
        self.activity = activity       # it has the activity ledger
        self.beacons: list[dict] = []  # the turns' ends the page told it
        self.default = default or PUBLIC_MODEL  # the model a visitor who has chosen none asks (health's `default`)
        self.second = second           # a second model it offers (GPT-6 Luna), counted in questions: its public name
        self.takes_sponsors = sponsor  # it takes visitors' own keys (赞助)
        self.sponsorships: list[dict] = []  # what the page sent to /v1/sponsor
        self.upstream = upstream.rstrip("/")
        self.logs = logs
        self.takes_feedback = feedback
        self.chat: list[dict] = []     # the browser's requests to the relay
        self.records: list[dict] = []  # the records the page sent
        self.feedback: list[dict] = []  # the feedback the page sent
        self.refuse_feedback = 0
        self.record_types: list[str] = []
        self.health_delay = 0.0        # seconds before /v1/health answers: a slow link
        self.spent = False             # the day's free calls used up

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server_address[1]}"

    def start(self) -> "MockRelay":
        threading.Thread(target=self.serve_forever, daemon=True).start()
        return self


class _RelayHandler(BaseHTTPRequestHandler):
    server: MockRelay
    protocol_version = "HTTP/1.1"

    def log_message(self, *args) -> None:
        pass

    def _cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin") or "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Accept, X-Tao-Turn" + (", X-Tao-Visitor" if self.server.activity else "")
                         + (", X-Tao-Account" if self.server.accounts else "") + (", X-Tao-Guest" if self.server.guests else ""))
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Expose-Headers", "Retry-After")  # as relay.js: the page reads it
        self.send_header("Vary", "Origin")

    def _json(self, status: int, data, headers: dict | None = None) -> None:
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._cors()
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        if self.path == "/v1/health":
            time.sleep(self.server.health_delay)
            second = self.server.second
            self._json(200, {"ok": True, "service": "taochronos-relay", "model": PUBLIC_MODEL, "models": [PUBLIC_MODEL, *([second] if second else [])],
                             "default": self.server.default,
                             "logs": self.server.logs, "feedback": self.server.takes_feedback, "sponsor": self.server.takes_sponsors,
                             "max_output_tokens": 32768,
                             "limits": {"per_minute": 30, "per_day": 600, **({"questions": {second: 3}} if second else {})},
                             **({"activity": {"turn": True, "beacon": True, "ids": "notice"}} if self.server.activity else {}),
                             **({"accounts": True} if self.server.accounts else {}),
                             **({"guests": {"per_network": 1, "per_day": 200}} if self.server.guests else {})})  # as relay.js says it
        else:
            self._json(404, {"error": {"message": "not found"}})

    def do_POST(self) -> None:
        raw = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if self.server.accounts and self.path in ("/v1/chat/completions", "/v1/logs", "/v1/feedback", "/v1/sponsor") \
                and self.headers.get("X-Tao-Account", "") not in self.server.passes:
            guest = self.headers.get("X-Tao-Guest", "")
            if self.server.guests and self.path == "/v1/chat/completions" and guest in self.server.guest_passes:
                turn = self.headers.get("X-Tao-Turn", "") or "unnamed"
                if self.server.guest_turns.setdefault(guest, turn) != turn:  # a second question: register
                    self.server.refused.append("guest " + self.path)
                    self._json(401, {"error": {"message": "访客的免费问题已经问过了：注册并登录道乃久后即可继续提问", "type": "sign_in"}})
                    return
            else:
                self.server.refused.append(self.path)
                self._json(401, {"error": {"message": "请先登录道乃久（chat.impf.ai）再使用默认服务", "type": "sign_in"}})
                return
        if self.path == "/v1/logs":
            self.server.records.append(json.loads(raw or b"{}"))
            self.server.record_types.append(self.headers.get("Content-Type", ""))
            self.send_response(204)
            self._cors()
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if self.path == "/v1/feedback":
            if self.server.refuse_feedback:
                status, self.server.refuse_feedback = self.server.refuse_feedback, 0
                self._json(status, {"error": {"message": "反馈太频繁，请稍后再试", "type": "rate_limited"}}, {"Retry-After": "10"})
                return
            self.server.feedback.append({"type": self.headers.get("Content-Type", ""), **json.loads(raw or b"{}")})
            self.send_response(204)
            self._cors()
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if self.path == "/v1/activity" and self.server.activity:
            self.server.beacons.append({"type": self.headers.get("Content-Type", ""), "body": json.loads(raw or b"{}")})
            self.send_response(204)
            self._cors()
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if self.path == "/v1/sponsor" and self.server.takes_sponsors:
            self.server.sponsorships.append({"type": self.headers.get("Content-Type", ""), **json.loads(raw or b"{}")})
            self.send_response(204)
            self._cors()
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if self.path != "/v1/chat/completions":
            self._json(404, {"error": {"message": "not found"}})
            return
        self.server.chat.append({"headers": dict(self.headers), "body": json.loads(raw or b"{}")})
        if self.server.spent:
            self._json(429, {"error": {"message": SPENT, "type": "daily_limit"}}, {"Retry-After": str(SPENT_FOR)})
            return
        import urllib.request

        req = urllib.request.Request(f"{self.server.upstream}/chat/completions", data=_upstream_request(raw), method="POST",
                                     headers={"Content-Type": "application/json", "Authorization": f"Bearer {MockRelay.SECRET}"})
        with urllib.request.urlopen(req, timeout=30) as up:  # noqa: S310 — the test's own mock
            self.send_response(up.status)
            self._cors()
            self.send_header("Content-Type", up.headers.get("Content-Type", "text/event-stream"))
            self.send_header("Transfer-Encoding", "chunked")
            self.end_headers()
            decoder, buffer = codecs.getincrementaldecoder("utf-8")(), ""

            def send(text: str) -> None:
                data = text.encode("utf-8")
                self.wfile.write(f"{len(data):X}\r\n".encode() + data + b"\r\n")
                self.wfile.flush()

            while True:
                data = up.read1(65536) if hasattr(up, "read1") else up.read(65536)
                buffer += decoder.decode(data, final=not data)
                while "\n\n" in buffer:  # an event is read whole
                    event, buffer = buffer.split("\n\n", 1)
                    send(_public_event(event) + "\n\n")
                if not data:
                    break
            if buffer:
                send(_public_event(buffer))
            self.wfile.write(b"0\r\n\r\n")
