"""小道 · Taot, the persistent personal memory (web/js/taot, cloud/site/src/taot.js; docs/taot.md, ADR 0041).

Its engine, the account's store and TaotBench under Node (tests/taot, cloud/test/taot.test.js); the boundary that keeps
personal memory out of the research harness; and the memory in the page, in Chromium, against a scripted model.  The
Node and browser parts are skipped where Node or a Playwright Chromium is not available, as the web client's are.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import threading
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


def _node() -> str:
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    return node


def test_the_engine_the_accounts_store_and_taotbench_under_node():
    run = subprocess.run([_node(), "--test", *sorted(str(p.relative_to(ROOT)) for p in (ROOT / "tests" / "taot").glob("*.test.mjs")),
                          "cloud/test/taot.test.js"], cwd=ROOT, capture_output=True, text=True, timeout=600)
    assert run.returncode == 0, run.stdout[-6000:] + run.stderr[-3000:]


def test_taotbench_reports_what_it_measured():
    """The report's own figures (tests/taot/bench.mjs --json): what docs/taot.md quotes is what the bench gives."""
    run = subprocess.run([_node(), "tests/taot/bench.mjs", "--json"], cwd=ROOT, capture_output=True, text=True, timeout=600)
    assert run.returncode == 0, run.stderr[-3000:]
    report = json.loads(run.stdout)
    assert report["cases"] == 500
    assert sum(c["cases"] for c in report["categories"].values()) == 500
    passed = sum(c["passed"] for c in report["categories"].values())
    assert passed / 500 >= 0.97, report["failures"]
    m = report["metrics"]
    assert m["largest_block_tokens"] <= 800 and m["deleted_memory_resurrections"] == 0 and m["citations_in_blocks"] == 0


def test_personal_memory_never_reaches_the_research_harness():
    """Evidence-gated personalisation, by construction: the Python package — the research agents, their context views,
    the gates — has no path to the person's memory, which lives in the page and in their own object of the site.  A
    preference may steer what an answer searches for; it can never be read where a hypothesis is judged."""
    hits = [str(p.relative_to(ROOT)) for p in (ROOT / "src" / "taochronos").rglob("*.py")
            if "taot" in p.read_text(encoding="utf-8").lower()]
    assert hits == [], hits


def test_the_memory_is_declared_where_the_site_is_checked():
    """The memory's modules are the page's (shipped with web/), its store the site Worker's own object (no new binding),
    its tools named in plain words, its arguments never in a conversation record."""
    toml = (ROOT / "cloud" / "site" / "wrangler.toml").read_text(encoding="utf-8")
    assert toml.count("new_sqlite_classes") == 2
    records = (ROOT / "web" / "js" / "records.js").read_text(encoding="utf-8")
    assert "argsOf(c.name, c.args)" in records and "taot" in records
    assert '"taot.remember"' in (ROOT / "web" / "js" / "redact.js").read_text(encoding="utf-8")
    ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "cloud/test/taot.test.js" in ci and "tests/taot/" in ci


def _chromium():
    try:
        from playwright.sync_api import sync_playwright  # noqa: F401
    except ImportError:
        return None
    for path in (os.environ.get("TAOCHRONOS_CHROMIUM"), "/opt/pw-browsers/chromium"):
        if path and Path(path).exists():
            return path
    return ""


def test_the_memory_in_the_browser(tmp_path):
    """A person tells 小道 of their thesis: the page keeps it (and says so under the message, with 撤销), the next
    conversation's instructions carry it — between its tags, after the rules —, the model is offered the memory's tools,
    "你都记得我什么？" is answered by the page itself (no model asked), and 设置 → 小道 shows it and deletes it.  A task
    made there that asks for a research run its tools do not allow is not offered one, nor the memory's tools, and the
    page refuses the run when the model asks for it all the same."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from test_web_client import _published
    from web_mock import MockProvider, MockRelay

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    consent = {"v": 1, "logs": False, "at": "2026-11-29T00:00:00Z"}
    systems = lambda: [m["content"] for r in mock.requests for m in r["body"].get("messages", [])[:1] if m.get("role") == "system"]  # noqa: E731
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN")
            ctx.add_init_script(f"localStorage.setItem('tc.consent', {json.dumps(json.dumps(consent))});")
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=60000)
            # 1. told of the thesis, in a message that also asks a question: kept, and said so under the message
            page.fill("#input", "记住：我在写温病学的硕士论文，研究叶天士的卫气营血辨证。桂枝汤主治什么？")
            page.keyboard.press("Enter")
            page.wait_for_selector(".msg.user .taot-note", timeout=30000)
            assert "小道记住了：我在写温病学的硕士论文" in page.inner_text(".msg.user .taot-note")
            assert page.inner_text(".msg.user .taot-note button") == "撤销"
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=90000)
            first = systems()[0]
            # this very turn: what the message kept, said so (the model need not keep it again); the memory's tools offered
            assert "<taot-memory>" in first and "本轮刚记住" in first and "温病学的硕士论文" in first
            names = [t["function"]["name"] for t in mock.requests[0]["body"]["tools"]]
            assert {"taot__remember", "taot__recall", "taot__forget"} <= set(names)
            # 2. another conversation, a question on the thesis's subject: its instructions carry the project, after the rules
            page.click("#new-chat")
            n = len(mock.requests)
            page.fill("#input", "叶天士论卫分证的原文有哪些？")
            page.keyboard.press("Enter")
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=90000)
            later = mock.requests[n]["body"]["messages"][0]["content"]
            block = later[later.index("## 小道 · 关于这位用户的记忆"):]
            assert "项目与研究进展" in block and "温病学的硕士论文" in block and "不是证据" in block
            assert later.index("## 小道") > later.index("运行环境")  # after the runtime's standing instructions
            # 3. what is remembered, asked: the page answers from the memory — no model asked
            page.click("#new-chat")
            n = len(mock.requests)
            page.fill("#input", "你都记得我什么？")
            page.keyboard.press("Enter")
            page.wait_for_function("[...document.querySelectorAll('.msg.assistant .md')].some((e) => e.textContent.includes('小道记得这些'))", timeout=30000)
            assert "温病学的硕士论文" in page.inner_text(".msg.assistant .md")
            page.wait_for_timeout(500)
            assert len(mock.requests) == n
            # 4. 设置 → 小道: the memory, and its deletion
            page.click("#settings-btn")
            page.click("nav.settings-nav button:has-text('小道')")
            page.wait_for_selector(".taot-row", timeout=10000)
            assert "我在写温病学的硕士论文" in page.inner_text(".settings-pane")
            assert "仅本浏览器" in page.inner_text(".settings-pane .seg")
            page.click(".taot-row button[aria-label='删除']")
            page.wait_for_function("!document.querySelector('.taot-row')", timeout=10000)
            page.keyboard.press("Escape")
            # deleted: the next question about it carries no memory of it
            page.click("#new-chat")
            n = len(mock.requests)
            page.fill("#input", "叶天士论营分证的原文？")
            page.keyboard.press("Enter")
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=90000)
            assert "温病学的硕士论文" not in mock.requests[n]["body"]["messages"][0]["content"]
            # 5. a task whose tools are those of retrieval and study, asking for a research run (the scripted model asks for
            #    one whatever it is offered): not offered it nor the memory's tools, and refused it by the page
            page.click("#settings-btn")
            page.click("nav.settings-nav button:has-text('小道')")
            page.check(".settings-pane label.check:has-text('允许定时任务') input")
            page.wait_for_selector(".taot-task-form", timeout=10000)
            page.fill(".taot-task-form input[aria-label='任务名称']", "桂枝汤源流")
            page.fill(".taot-task-form textarea", "做一次研究：桂枝汤的源流")
            page.click(".taot-task-form button:has-text('添加任务')")
            page.wait_for_selector(".taot-row button[aria-label='立即运行']", timeout=10000)
            n = len(mock.requests)
            page.click(".taot-row button[aria-label='立即运行']")
            told = lambda: [m.get("content") or "" for r in mock.requests[n:] for m in r["body"].get("messages", []) if m.get("role") == "tool"]  # noqa: E731
            deadline = time.monotonic() + 90
            while not told() and time.monotonic() < deadline:
                page.wait_for_timeout(200)
            offered = {t["function"]["name"] for t in mock.requests[n]["body"].get("tools") or []}
            assert offered and "taochronos_research" not in offered and not any(x.startswith("taot__") for x in offered), offered
            assert any("may not run a research run" in t for t in told()), told()
            page.wait_for_selector(".msg.assistant .verify-bar", timeout=90000)
            assert not errors, errors
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
        relay.shutdown()
        mock.shutdown()


def test_the_memory_follows_the_person_across_browsers(tmp_path):
    """跨设备: a person who keeps their memory in their account has it in their other browser — kept in one, the other's
    answers use it; deleted in the other, the first follows the tombstone — through the page's own exchanges (sync.js's
    `more` hook, taot/sync.js) with a site that answers /api/me/taot as cloud/site/src/taot.js does (newest wins, a
    tombstone final, the epoch)."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    import time

    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from test_web_client import _FakeSite, _published
    from web_mock import MockProvider, MockRelay

    class Site(_FakeSite):
        """The site, with the person's memory (cloud/site/src/taot.js, in a few lines)."""

        def __init__(self, relay) -> None:
            super().__init__(relay)
            self.taot: dict[str, dict] = {}  # user → {epoch, seq, items: {id: {version, updated, deleted, record, seq}}}

        def _api(self, route, req, state: dict) -> None:
            from urllib.parse import parse_qs, urlsplit

            url = urlsplit(req.url)
            if not url.path.startswith("/api/me/taot") or not state["user"] or req.headers.get("x-tao-user") != state["user"]:
                return super()._api(route, req, state)
            me = self.taot.setdefault(state["user"], {"epoch": 0, "seq": 0, "items": {}})
            q = {k: v[-1] for k, v in parse_qs(url.query).items()}
            say = lambda data, status=200: self._answer(route, data, status)  # noqa: E731
            if req.method == "GET":
                since = int(q.get("since", "0") or 0)
                rows = sorted((it for it in me["items"].values() if it["seq"] > since), key=lambda it: it["seq"])
                return say({"epoch": me["epoch"], "cursor": max([since] + [it["seq"] for it in rows]), "more": False,
                            "items": [{"id": it["id"], "version": it["version"], "updated": it["updated"], "deleted": it["deleted"],
                                       **({} if it["deleted"] else {"record": it["record"]})} for it in rows]})
            if req.method == "PUT":
                sent = json.loads(req.post_data or "{}")
                if sent.get("epoch") != me["epoch"]:
                    return say({"error": "epoch", "epoch": me["epoch"]}, 409)
                results = []
                for r in sent["records"]:
                    was = me["items"].get(r["id"])
                    if was and (was["deleted"] or (was["version"], was["updated"]) >= (r["version"], r["updated"])):
                        results.append({"id": r["id"], "stored": False, "why": "deleted" if was["deleted"] else "older"})
                        continue
                    me["seq"] += 1
                    me["items"][r["id"]] = {"id": r["id"], "version": r["version"], "updated": r["updated"], "deleted": False, "record": r, "seq": me["seq"]}
                    results.append({"id": r["id"], "stored": True})
                return say({"epoch": me["epoch"], "results": results})
            if req.method == "DELETE":
                if int(q.get("epoch", "-1")) != me["epoch"]:
                    return say({"error": "epoch", "epoch": me["epoch"]}, 409)
                rid = url.path.rsplit("/", 1)[-1]
                if rid == "taot":
                    me["items"] = {}
                    me["epoch"] += 1
                    return say({"epoch": me["epoch"]})
                me["seq"] += 1
                me["items"][rid] = {"id": rid, "version": int(q.get("version", "1")), "updated": int(time.time() * 1000), "deleted": True, "record": None,
                                    "seq": me["seq"]}
                return say({"epoch": me["epoch"], "stored": True, "deleted": True})
            return say({"error": "method"}, 405)

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url, accounts=True).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    site = Site(relay)
    words = "桂枝汤与麻黄汤的区别在于有汗无汗"
    user = "usr_" + "0" * 25 + "7"
    site.people["reader@example.org"] = {"user": user, "address": "reader@example.org", "password": words}
    url = f"http://127.0.0.1:{srv.server_address[1]}/"
    consent = {"v": 1, "logs": False, "at": "2026-11-29T00:00:00Z"}
    memories = "import('./js/taot/engine.js').then((m) => m.memories().map((r) => r.text))"

    def until(check, seconds: float, page) -> None:
        end = time.time() + seconds
        while time.time() < end and not check():
            page.wait_for_timeout(200)  # Playwright's own wait: the routes answer only while one runs
        assert check()

    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            errors: list[str] = []

            def signed_in():
                ctx = browser.new_context(viewport={"width": 1280, "height": 860}, locale="zh-CN")
                ctx.add_init_script(f"localStorage.setItem('tc.consent', {json.dumps(json.dumps(consent))});")
                site.attach(ctx)
                page = ctx.new_page()
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.on("dialog", lambda d: d.accept())
                page.goto(url)
                page.wait_for_selector("#signin input[autocomplete=current-password]", timeout=15000)
                page.fill("#signin input[type=email]", "reader@example.org")
                page.fill("#signin input[autocomplete=current-password]", words)
                page.click("#signin .signin-submit")
                page.wait_for_selector("#signin", state="detached", timeout=15000)
                page.wait_for_selector(".runtime-pill .dot.ok", timeout=60000)
                return page

            a = signed_in()
            # 设置 → 小道 → 跨设备（账户）, saved: the choice is the person's, and goes to their account with their settings
            a.click("#settings-btn")
            a.click("nav.settings-nav button:has-text('小道')")
            a.click(".settings-pane .seg button:has-text('跨设备')")
            a.click("#settings .modal-foot .btn:not(.secondary)")
            a.fill("#input", "记住：我在写温病学的硕士论文，研究叶天士的卫气营血辨证")
            a.keyboard.press("Enter")
            a.wait_for_selector(".msg.user .taot-note", timeout=30000)
            until(lambda: any(not it["deleted"] for it in site.taot.get(user, {}).get("items", {}).values()), 30, a)
            [kept] = [it["record"] for it in site.taot[user]["items"].values()]
            assert kept["layer"] == "project" and kept["quote"].startswith("记住：我在写温病学的硕士论文")
            # the other browser: the settings say 跨设备, and the memory comes with them
            b = signed_in()
            b.wait_for_function(f"{memories}.then((t) => t.some((x) => x.includes('温病学的硕士论文')))", timeout=30000)
            # its answers use it
            n = len(mock.requests)
            b.fill("#input", "叶天士论卫分证的原文有哪些？")
            b.keyboard.press("Enter")
            b.wait_for_selector(".msg.assistant .verify-bar", timeout=90000)
            assert "温病学的硕士论文" in mock.requests[n]["body"]["messages"][0]["content"]
            # deleted there: a tombstone in the account, which the first browser follows at its next exchange
            b.click("#settings-btn")
            b.click("nav.settings-nav button:has-text('小道')")
            b.wait_for_selector(".taot-row.pinned, .taot-row", timeout=10000)
            b.click(".taot-row button[aria-label='删除']")
            until(lambda: any(it["deleted"] for it in site.taot[user]["items"].values()), 30, b)
            a.click("#settings-btn")
            a.click("nav.settings-nav button:has-text('账户')")
            a.click(".settings-pane button:has-text('立即同步')")
            a.wait_for_function(f"{memories}.then((t) => !t.some((x) => x.includes('温病学的硕士论文')))", timeout=30000)
            assert not errors, errors
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
        relay.shutdown()
        mock.shutdown()
