"""The repository's side of 道乃久默认服务 (relay/collect.py) against a stand-in relay: records pulled after the committed
cursor into one file per day, never twice; the relay deletes only what the repository holds; a deployment checked."""

from __future__ import annotations

import importlib.util
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import pytest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("collect", ROOT / "relay" / "collect.py")
collect = importlib.util.module_from_spec(spec)
spec.loader.exec_module(collect)

TOKEN = "collector-token-0123456789"
SPONSOR = "sponsor-secret-0123456789abcdef-0123456789"


class FakeRelay(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self) -> None:
        super().__init__(("127.0.0.1", 0), _Handler)
        self.rows: list[dict] = []   # {id, received, record}
        self.next_id = 1
        self.chat_status = 200
        self.chat_error = {}
        self.archived: list[dict] | None = None  # the archive's bucket, when the relay has one: its items
        self.models = ["Tao-R1"]
        self.second_status = 200
        self.second_error: dict = {}
        self.second_turns: list[str] = []
        self.sponsors = [{"id": 1, "model": "gpt-6-luna", "hint": "sk-…WXYZ"}]
        self.places: dict | None = None  # what GET /v1/egress says of the model service's host from each place (none: an older relay)
        self.accounts = False  # sign-in required: a call without a person's pass is refused (docs/adr/0040-…)
        self.heaviest: int | None = None  # the most records it can hand out in a page (none: any number): more is a 500
        self.asked: list[int] = []  # the page sizes its export was asked for

    def add(self, received: str, question: str) -> None:
        self.rows.append({"id": self.next_id, "received": received, "record": {"v": 1, "question": question}})
        self.next_id += 1

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server_address[1]}"


class _Handler(BaseHTTPRequestHandler):
    server: FakeRelay

    def log_message(self, *a) -> None:
        pass

    def _json(self, status: int, data) -> None:
        raw = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _authorized(self) -> bool:
        return self.headers.get("Authorization") == f"Bearer {TOKEN}"

    def do_GET(self) -> None:
        url = urlsplit(self.path)
        if url.path == "/v1/health":
            return self._json(200, {"ok": True, "model": "Tao-R1", "models": self.server.models, "logs": True, "limits": {"per_day": 600},
                                    **({"accounts": True} if self.server.accounts else {})})
        if url.path == "/v1/egress":
            if self.server.places is None:
                return self._json(404, {"error": {"message": "没有这个接口"}})
            if not self._authorized():  # without the collector's token: only how it looks from where the caller is
                return self._json(200, {"worker": "IAD", "direct": {"colo": "IAD", "loc": "US"}})
            return self._json(200, {"worker": "IAD", "direct": {"colo": "IAD", "loc": "US"}, "places": {}, "model": self.server.places})
        if url.path == "/v1/sponsors":
            if self.headers.get("Authorization") != f"Bearer {SPONSOR}":
                return self._json(401, {"error": {"message": "需要 SPONSOR_SECRET"}})
            if "reveal" in parse_qs(url.query):
                return self._json(200, {"sponsor": {**self.server.sponsors[0], "key": "sk-revealed"}})
            return self._json(200, {"sponsors": self.server.sponsors})
        if url.path in ("/v1/logs/export", "/v1/logs/archive"):
            if not self._authorized():
                return self._json(401, {"error": {"message": "需要收集令牌"}})
        q = parse_qs(url.query)
        if url.path == "/v1/logs/archive":
            if self.server.archived is None:
                return self._json(404, {"error": {"message": "没有归档"}})
            day = [i for i in self.server.archived if i["received"].startswith(q["day"][0])]
            start = int(q.get("cursor", ["0"])[0])
            page = day[start:start + 2]  # two a page, to page
            more = start + 2 < len(day)
            return self._json(200, {"day": q["day"][0], "items": page, "cursor": str(start + 2) if more else None, "more": more})
        after, limit = int(q.get("after", ["0"])[0]), int(q.get("limit", ["500"])[0])
        self.server.asked.append(limit)
        if self.server.heaviest is not None and limit > self.server.heaviest:
            return self._json(500, {"error": {"message": "默认服务出错了，请稍后再试", "type": "relay_error"}})
        rows = [r for r in self.server.rows if r["id"] > after]
        items = rows[:limit]
        page = {"items": items, "last": items[-1]["id"] if items else after, "more": len(rows) > limit}
        return self._json(200, {**page, "archive": "r2"} if self.server.archived is not None else page)

    def do_POST(self) -> None:
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        if self.path == "/v1/logs/ack":
            if not self._authorized():
                return self._json(401, {"error": {"message": "需要收集令牌"}})
            if self.server.archived is not None:
                return self._json(409, {"error": {"message": "记录由归档取走", "type": "archived"}})
            self.server.rows = [r for r in self.server.rows if r["id"] > body["through"]]
            return self._json(200, {"remaining": len(self.server.rows)})
        if self.path == "/v1/sponsors/delete":
            if self.headers.get("Authorization") != f"Bearer {SPONSOR}":
                return self._json(401, {"error": {"message": "需要 SPONSOR_SECRET"}})
            self.server.sponsors = [x for x in self.server.sponsors if x["id"] != body["id"]]
            return self._json(200, {"removed": 1})
        if self.path == "/v1/chat/completions" and body.get("model") != "Tao-R1":
            self.server.second_turns.append(self.headers.get("X-Tao-Turn") or "")
            if self.server.second_status != 200:
                return self._json(self.server.second_status, {"error": self.server.second_error})
            return self._json(200, {"choices": [{"message": {"content": "ok"}}]})
        if self.path == "/v1/chat/completions":
            assert self.headers.get("Origin") == "https://chat.impf.ai"
            if self.server.chat_status != 200:
                return self._json(self.server.chat_status, {"error": self.server.chat_error})
            return self._json(200, {"choices": [{"message": {"content": "可以"}}]})
        return self._json(404, {})


@pytest.fixture()
def relay(monkeypatch):
    server = FakeRelay()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setenv("LOG_EXPORT_TOKEN", TOKEN)
    yield server
    server.shutdown()


def _lines(path: Path) -> list[dict]:
    return [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x.strip()]


def test_records_are_pulled_once_by_day_and_deleted_only_once_held(relay, tmp_path):
    out = tmp_path / "data" / "chat-logs"
    relay.add("2026-09-27T23:59:58Z", "桂枝汤主治什么？")
    relay.add("2026-09-28T00:00:02Z", "消渴是什么？")
    relay.add("2026-09-28T08:15:00Z", "它的剂量出自哪里？")
    got = collect.pull(relay.url, out, limit=2)  # two pages
    assert got == {"new": 3, "last": 3}
    assert [r["question"] for r in _lines(out / "2026" / "09" / "27.jsonl")] == ["桂枝汤主治什么？"]
    day = _lines(out / "2026" / "09" / "28.jsonl")
    assert [r["n"] for r in day] == [2, 3] and day[0]["received"] == "2026-09-28T00:00:02Z"
    assert json.loads((out / "cursor.json").read_text())["last"] == 3
    assert collect.pull(relay.url, out) == {"new": 0, "last": 3}  # nothing twice
    relay.add("2026-09-28T09:00:00Z", "再问一次。")
    assert collect.pull(relay.url, out) == {"new": 1, "last": 4}
    assert [r["n"] for r in _lines(out / "2026" / "09" / "28.jsonl")] == [2, 3, 4]
    assert json.loads((out / "cursor.json").read_text())["total"] == 4
    assert collect.ack(relay.url, 3) == {"acked": 3, "remaining": 1}  # only what the repository holds
    assert [r["id"] for r in relay.rows] == [4]


def test_the_collector_needs_its_token(relay, tmp_path, monkeypatch):
    relay.add("2026-09-28T00:00:00Z", "问")
    monkeypatch.setenv("LOG_EXPORT_TOKEN", "a-wrong-token-0123456789")
    with pytest.raises(SystemExit, match="401"):
        collect.pull(relay.url, tmp_path / "logs")
    assert not (tmp_path / "logs").exists()
    monkeypatch.setenv("LOG_EXPORT_TOKEN", f" {TOKEN}\n")  # pasted with a space and a line break
    assert collect.pull(relay.url, tmp_path / "logs")["new"] == 1
    monkeypatch.setenv("LOG_EXPORT_TOKEN", "short")
    with pytest.raises(SystemExit, match="LOG_EXPORT_TOKEN"):
        collect.ack(relay.url, 1)


def test_a_deployment_is_checked_and_a_refused_key_explained(relay, monkeypatch):
    assert collect.check(relay.url, "https://chat.impf.ai", wait=5)["call"] == "ok"
    # the places the model service is asked from, as the relay sees them answer: in the log, and never the deployment's
    # failure (a place that does not answer is asked last by the relay itself; an older relay says nothing)
    assert "places" not in collect.check(relay.url, "https://chat.impf.ai", wait=5)
    relay.places = {"direct": {"status": 404, "ms": 812}, "apac": {"error": "silent", "ms": 8000}}
    checked = collect.check(relay.url, "https://chat.impf.ai", wait=5)
    assert checked["call"] == "ok" and checked["places"] == {"from": "IAD", "direct": {"status": 404, "ms": 812}, "apac": {"error": "silent", "ms": 8000}}
    # the relay tells them to the collector's token only: a check without it, or with a wrong one, passes and says nothing of them
    for token in (None, "a-wrong-token-0123456789"):
        monkeypatch.delenv("LOG_EXPORT_TOKEN") if token is None else monkeypatch.setenv("LOG_EXPORT_TOKEN", token)
        quiet = collect.check(relay.url, "https://chat.impf.ai", wait=5)
        assert quiet["call"] == "ok" and "places" not in quiet
    monkeypatch.setenv("LOG_EXPORT_TOKEN", TOKEN)
    relay.places = None
    relay.chat_status, relay.chat_error = 503, {"message": "默认服务暂时不可用", "type": "upstream_auth"}
    with pytest.raises(SystemExit, match="api.minimax.io"):
        collect.check(relay.url, "https://chat.impf.ai", wait=5)


def test_a_relay_that_requires_sign_in_is_checked_by_its_refusal(relay):
    """With sign-in required the check has no person's pass: it checks that a call without one is refused, and asks no
    model (docs/adr/0040-sign-in-for-the-site-passwords-and-the-accounts-own-data.md)."""
    relay.accounts = True
    relay.models = ["Tao-R1", "GPT-6 Luna"]
    relay.chat_status, relay.chat_error = 401, {"message": "请先登录道乃久（chat.impf.ai）再使用默认服务", "type": "sign_in"}
    checked = collect.check(relay.url, "https://chat.impf.ai", wait=5)
    assert checked["call"] == "sign-in required" and checked["accounts"] is True and "second" not in checked
    assert relay.second_turns == []  # the second model is not asked either
    # a relay that says it requires sign-in and answers anyway, or fails otherwise, fails the deployment
    for status, kind in ((200, ""), (503, "accounts_unavailable")):
        relay.chat_status, relay.chat_error = status, {"message": "x", "type": kind}
        with pytest.raises(SystemExit, match="requires sign-in"):
            collect.check(relay.url, "https://chat.impf.ai", wait=5)


def test_a_second_model_is_checked_as_the_page_asks_it(relay):
    assert "second" not in collect.check(relay.url, "https://chat.impf.ai", wait=5)  # none offered: none checked
    relay.models = ["Tao-R1", "GPT-6 Luna"]
    assert collect.check(relay.url, "https://chat.impf.ai", wait=5)["second"] == {"GPT-6 Luna": "ok"}
    assert relay.second_turns[-1].startswith("deploy-check-")  # a turn of its own: one question
    relay.second_status, relay.second_error = 429, {"message": "今天的 GPT-6 Luna 免费额度已用完", "type": "daily_limit"}
    assert collect.check(relay.url, "https://chat.impf.ai", wait=5)["second"] == {"GPT-6 Luna": "limited"}
    relay.second_status, relay.second_error = 503, {"message": "默认服务暂时不可用", "type": "upstream_auth"}
    with pytest.raises(SystemExit, match="OPENAI_API_KEY"):
        collect.check(relay.url, "https://chat.impf.ai", wait=5)
    # MiniMax refusing does not hide the second model: both are checked, both told
    relay.chat_status, relay.chat_error = 429, {"message": "默认服务的模型额度暂时用完", "type": "upstream_rate"}
    relay.second_status, relay.second_error = 200, {}
    turns = len(relay.second_turns)
    with pytest.raises(SystemExit, match="429") as err:
        collect.check(relay.url, "https://chat.impf.ai", wait=5)
    assert "GPT-6 Luna" not in str(err.value) and len(relay.second_turns) == turns + 1


def test_the_owner_reads_the_sponsorships_with_the_sponsor_secret(relay, monkeypatch):
    monkeypatch.delenv("SPONSOR_SECRET", raising=False)
    with pytest.raises(SystemExit, match="SPONSOR_SECRET"):
        collect.sponsors(relay.url)
    monkeypatch.setenv("SPONSOR_SECRET", "a-wrong-secret-0123456789abcdef-0123")
    with pytest.raises(SystemExit, match="401"):
        collect.sponsors(relay.url)
    monkeypatch.setenv("SPONSOR_SECRET", f" {SPONSOR}\n")  # pasted with a space and a line break
    assert collect.sponsors(relay.url) == {"sponsors": [{"id": 1, "model": "gpt-6-luna", "hint": "sk-…WXYZ"}]}
    monkeypatch.delenv("GITHUB_ACTIONS", raising=False)
    assert collect.sponsors(relay.url, reveal=1)["sponsor"]["key"] == "sk-revealed"
    monkeypatch.setenv("GITHUB_ACTIONS", "true")  # a key is never printed into a workflow's log
    with pytest.raises(SystemExit, match="never in a workflow"):
        collect.sponsors(relay.url, reveal=1)
    assert collect.sponsors(relay.url, delete=1) == {"removed": 1}
    assert relay.sponsors == []


def test_a_relay_that_archives_its_records_gives_the_repository_none_and_reads_a_day_back(relay, tmp_path):
    out = tmp_path / "data" / "chat-logs"
    relay.add("2026-10-14T01:00:00Z", "桂枝汤主治什么？")
    relay.archived = [{"n": k, "received": f"2026-10-14T0{k}:00:00Z", "question": f"问{k}"} for k in range(1, 4)]
    assert collect.pull(relay.url, out) == {"new": 0, "last": 0}  # the archive collects: nothing into the repository
    assert not (out / "2026").exists()
    assert collect.ack(relay.url, 1) == {"acked": 0, "remaining": None}  # refused (409), told, not an error
    assert [r["id"] for r in relay.rows] == [1]  # still there, for the archive to drain
    got = collect.archive(relay.url, "2026-10-14", tmp_path / ".archive")
    assert got["records"] == 3
    assert [r["question"] for r in _lines(tmp_path / ".archive" / "2026" / "10" / "14.jsonl")] == ["问1", "问2", "问3"]
    relay.archived = None
    with pytest.raises(SystemExit, match="no archive"):
        collect.archive(relay.url, "2026-10-14", tmp_path / ".archive")


def test_a_record_holding_what_no_file_of_lines_takes_is_pulled_all_the_same(relay, tmp_path):
    """A question and an answer are a visitor's words, cut at a limit that counts UTF-16 units: one cut in the middle
    of a rare character left half of it (a lone surrogate), which JSON carries and UTF-8 cannot — the pull stopped on
    it before its cursor moved, and so at every run.  And a text may hold U+2028, U+2029 or U+0085, which
    ``str.splitlines`` takes for ends of lines: the record was several lines to its readers."""
    out = tmp_path / "data" / "chat-logs"
    lone, ends = "\ud83d", "\u0085\u2028\u2029"
    relay.add("2026-09-28T08:00:00Z", f"半个字{lone}")
    relay.add("2026-09-28T08:01:00Z", f"一行{ends}123{ends}又一行")
    relay.add("2026-09-28T08:02:00Z", "桂枝汤主治什么？")
    assert collect.pull(relay.url, out) == {"new": 3, "last": 3}
    text = (out / "2026" / "09" / "28.jsonl").read_text(encoding="utf-8")
    assert text.count("\n") == 3 and not any(c in text for c in ends)
    assert [r["question"] for r in _lines(out / "2026" / "09" / "28.jsonl")] == ["半个字\ufffd", f"一行{ends}123{ends}又一行", "桂枝汤主治什么？"]
    assert json.loads((out / "cursor.json").read_text())["last"] == 3
    assert collect.ack(relay.url, 3) == {"acked": 3, "remaining": 0}
    # and a day read back from the relay's archive
    relay.archived = [{"n": 1, "received": "2026-10-14T01:00:00Z", "question": f"问{lone}{ends}"}]
    assert collect.archive(relay.url, "2026-10-14", tmp_path / ".archive")["records"] == 1
    assert [r["question"] for r in _lines(tmp_path / ".archive" / "2026" / "10" / "14.jsonl")] == [f"问\ufffd{ends}"]


def test_a_page_the_relay_cannot_hand_out_is_asked_for_again_smaller(relay, tmp_path):
    """A page heavier than a Durable Object may return (a relay from before it bounded its pages by what they weigh:
    a day of one address's largest records) failed the export — at every run, the same page asked for again.  The
    collector asks for a smaller one, and goes on with that size."""
    out = tmp_path / "data" / "chat-logs"
    for k in range(9):
        relay.add(f"2026-09-28T08:0{k}:00Z", f"问{k}")
    relay.heaviest = 3
    assert collect.pull(relay.url, out, limit=40) == {"new": 9, "last": 9}
    assert relay.asked == [40, 10, 2, 2, 2, 2, 2]  # smaller until it is handed out, then on at that size
    assert [r["n"] for r in _lines(out / "2026" / "09" / "28.jsonl")] == list(range(1, 10))
    relay.add("2026-09-28T09:00:00Z", "再问")
    relay.heaviest = 0  # a relay that fails whatever it is asked: told, as before
    with pytest.raises(SystemExit, match="refused the export: HTTP 500"):
        collect.pull(relay.url, out, limit=40)
    assert json.loads((out / "cursor.json").read_text())["last"] == 9


def test_a_days_file_is_kept_under_what_github_takes(relay, tmp_path, monkeypatch):
    """GitHub refuses a push holding a file over 100 MiB, and a day's records all went into one file: four callers'
    allowance of the largest record made it 114 MiB, the push was refused, and every run after pulled the same records
    into the same file.  Past PART_BYTES a day goes on in further parts, which every reader takes with the first."""
    from taochronos.chat.records import read

    out = tmp_path / "data" / "chat-logs"
    monkeypatch.setattr(collect, "PART_BYTES", 400)
    for k in range(12):
        relay.add(f"2026-09-28T08:{k:02d}:00Z", f"问{k}" + "长" * 30)
    relay.add("2026-09-29T00:00:01Z", "次日")
    assert collect.pull(relay.url, out, limit=5) == {"new": 13, "last": 13}  # three pages: a part is gone on with, page after page
    day = sorted((out / "2026" / "09").glob("28*.jsonl"))
    assert [p.name for p in day][:3] == ["28.jsonl", "28.p02.jsonl", "28.p03.jsonl"] and len(day) >= 4
    assert all(p.stat().st_size <= 400 for p in day)
    assert [r["n"] for p in day for r in _lines(p)] == list(range(1, 13))  # every record once, in order, through the parts
    assert [r["n"] for r in _lines(out / "2026" / "09" / "29.jsonl")] == [13]
    relay.add("2026-09-28T23:59:59Z", "当日最后一条" + "长" * 30)
    collect.pull(relay.url, out)
    again = sorted((out / "2026" / "09").glob("28*.jsonl"))
    assert [r["n"] for p in again for r in _lines(p)] == [*range(1, 13), 14] and again[:len(day) - 1] == day[:-1]  # onto the last part, or a further one
    # one record larger than a part is a part of its own, never refused
    relay.add("2026-09-30T01:00:00Z", "大" * 2000)
    collect.pull(relay.url, out)
    assert [p.name for p in (out / "2026" / "09").glob("30*.jsonl")] == ["30.jsonl"]
    # the records' reader takes every part: each record once
    assert sorted(r["n"] for r in read([out])) == list(range(1, 16))


def test_the_door_walks_what_is_nested_deeper_than_the_interpreters_stack():
    """What a Worker kept may be nested deeper than Python's own stack goes (a report kept before its fields were
    checked): a walk that called itself for each level stopped the run there, on what the parser had read."""
    lone = "\ud800"
    deep = inner = []
    for k in range(50_000):
        box = {f"k{lone}": [f"x{lone}"]} if k % 2 else [f"y{lone}"]
        inner.append(box)
        inner = box[f"k{lone}"] if isinstance(box, dict) else box
    out = collect._text(deep)
    levels, node = 0, out
    while True:
        strings = [v for v in (node if isinstance(node, list) else list(node) + list(node.values())) if isinstance(v, str)]
        assert all(lone not in v for v in strings)
        below = [v for v in (node if isinstance(node, list) else node.values()) if isinstance(v, (list, dict))]
        if not below:
            break
        node, levels = below[0], levels + 1
    assert levels == 75_000
    plain = {"a": [1, "二", {"b": None, "c": True, "d": 1.5}], "e": "x"}
    assert collect._text(plain) == {"a": [1, "二", {"b": None, "c": True, "d": 1.5}], "e": "x"} and collect._text(f"a{lone}") == "a\ufffd" and collect._text(7) == 7
