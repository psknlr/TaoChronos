"""小道 · 科研综述 — Taot Scientific Review (web/js/review, web/js/view/review.js, cloud/site/src/review.js and literature.js,
rust/platform/core/src/review.rs; docs/taot.md, ADR 0043).

The engine, the site's routes and TaotReviewBench under Node (tests/review, cloud/test/review.test.js); the review's
allowance in the person's allowance object under cargo (where it is installed); and the workspace in the page, in
Chromium — its own place below 新对话, a review from its form to its manuscript against a scripted model and a site
whose literature gateway answers from fixtures, its export, the day's allowance spent and refused, and the review kept
across a reload.  The Node, cargo and browser parts are skipped where those are not available, as the web client's are.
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


def test_the_review_engine_the_sites_routes_and_taotreviewbench_under_node():
    run = subprocess.run([_node(), "--test", "tests/review/engine.test.mjs", "tests/review/manuscript.test.mjs", "tests/review/release.test.mjs",
                          "tests/review/classics.test.mjs", "tests/review/bench.test.mjs", "cloud/test/review.test.js"], cwd=ROOT, capture_output=True, text=True, timeout=600)
    assert run.returncode == 0, (run.stdout + run.stderr)[-4000:]


def test_the_review_allowance_is_the_persons_own_object_and_its_own_count():
    cargo = shutil.which("cargo")
    if not cargo:
        pytest.skip("cargo is not installed")
    run = subprocess.run([cargo, "test", "--locked", "-p", "tao-platform", "review"], cwd=ROOT / "rust" / "platform", capture_output=True, text=True, timeout=1500)
    assert run.returncode == 0, (run.stdout + run.stderr)[-4000:]
    assert "test result: ok" in run.stdout


def test_a_task_can_reach_nothing_of_a_review_and_the_research_harness_nothing_of_the_memory():
    tasks = (ROOT / "web" / "js" / "taot" / "tasks.js").read_text(encoding="utf-8")
    assert "taot_review|review__" in tasks
    # the review is the page's and the site's: nothing under src/taochronos names it, nor the memory
    for path in (ROOT / "src" / "taochronos").rglob("*.py"):
        text = path.read_text(encoding="utf-8", errors="replace").lower()
        assert "taot" not in text, path


def _chromium():
    try:
        from playwright.sync_api import sync_playwright  # noqa: F401
    except ImportError:
        return None
    for path in (os.environ.get("TAOCHRONOS_CHROMIUM"), "/opt/pw-browsers/chromium"):
        if path and Path(path).exists():
            return path
    return ""


def _record(pmid: int, title: str, year: int, abstract: str, *, doi: str, source: str = "pubmed", pmcid: str | None = None) -> dict:
    return {"ref": f"pmid:{pmid}", "source_type": "journal_article", "identifiers": {"pmid": str(pmid), "doi": doi, "pmcid": pmcid, "openalex": None},
            "title": title, "authors": [{"family": "Zhang", "given": "L"}, {"family": "Wang", "given": "XY"}], "publication_year": year,
            "journal": "Journal of Ethnopharmacology", "volume": "268", "issue": None, "pages": "113571", "abstract": abstract, "language": "eng",
            "publication_types": ["Journal Article"], "study_design": None, "full_text_available": bool(pmcid), "metadata_verified": source == "pubmed",
            "retraction_status": "none_reported", "source_locations": [{"source": source, "url": f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/"}],
            "provenance": {"source": source, "retrieved_at": "2026-11-29T22:00:00.000Z"}}


LITERATURE = {
    "pubmed": [
        _record(31000001, "Deep learning predicts herb-target interactions in traditional Chinese medicine", 2021,
                "We trained a deep learning model on 12,345 herb-compound-target pairs. The model reached an AUC of 0.91 on held-out targets.",
                doi="10.1016/j.jep.2021.000001"),
        _record(31000003, "A randomized trial of an AI-selected traditional Chinese medicine formula for functional dyspepsia", 2022,
                "In 240 patients, symptom scores improved by 32% versus 18% with placebo.", doi="10.1016/j.phymed.2022.000003"),
        _record(31000008, "Machine learning for engine fault detection", 2021, "A model detected engine faults with 95% accuracy in 1,000 vehicles.",
                doi="10.1016/j.ymssp.2021.000008"),
    ],
    "europepmc": [
        _record(31000001, "Deep learning predicts herb-target interactions in traditional Chinese medicine", 2021,
                "We trained a deep learning model on 12,345 herb-compound-target pairs. The model reached an AUC of 0.91 on held-out targets.",
                doi="10.1016/j.jep.2021.000001", source="europepmc", pmcid="PMC8000001"),
    ],
}


def test_the_review_workspace_in_the_browser(tmp_path):
    """科研综述, below 新对话: its own place in the page (no composer under it); the day's allowance as the site says it; a
    review from its form to its manuscript — the site admits it, its literature comes through the site's gateway, the
    model writes it, the gates check it —; its evidence; its Markdown; the day's allowance spent, and a second refused
    with the site's 429; the review still there after a reload."""
    exe = _chromium()
    if exe is None:
        pytest.skip("playwright is not installed")
    from playwright.sync_api import Error, sync_playwright

    from taochronos.chat import ChatRuntime
    from taochronos.chat.server import ChatServer
    from test_web_client import _FakeSite, _published
    from web_mock import REVIEW, MockProvider, MockRelay

    day = time.strftime("%Y-%m-%d", time.gmtime())
    reset = (int(time.time()) // 86400 + 1) * 86400

    class Site(_FakeSite):
        """The site, with the reviews' routes as cloud/site/src/review.js answers them (one a UTC day)."""

        def __init__(self, relay) -> None:
            super().__init__(relay)
            self.reviews: dict[str, dict] = {}  # user → {reviews: {id: review}, calls: set}
            self.admissions: list[dict] = []

        def _api(self, route, req, state: dict) -> None:
            from urllib.parse import urlsplit

            path = urlsplit(req.url).path
            if not path.startswith("/api/me/reviews") or not state["user"] or req.headers.get("x-tao-user") != state["user"]:
                return super()._api(route, req, state)
            me = self.reviews.setdefault(state["user"], {"reviews": {}, "calls": set()})
            used = sum(1 for r in me["reviews"].values() if r["day"] == day)
            quota = {"enabled": True, "tier": "standard", "limit": 1, "used": used, "remaining": max(0, 1 - used), "in_flight": 0, "concurrency": 1,
                     "timezone": "UTC", "reset_at": time.strftime("%Y-%m-%dT00:00:00Z", time.gmtime(reset)), "reset": reset, "window_minutes": 30,
                     "budget": {"tool_calls": 100, "candidates": 300, "fulltexts": 30, "revisions": 2, "extracted": 60, "words": 6000},
                     "suspended": False}
            heads = {"X-Taot-Review-Limit": "1", "X-Taot-Review-Remaining": str(quota["remaining"]), "X-Taot-Review-Reset": str(reset)}

            def say(data, status=200, headers=None):
                route.fulfill(status=status, headers=headers or {}, content_type="application/json", body=json.dumps(data, ensure_ascii=False))

            parts = path.split("/")[4:]  # after /api/me/reviews
            body = json.loads(req.post_data or "{}") if req.method in ("POST", "PUT") else {}
            if not parts:
                if req.method == "GET":
                    return say({"quota": quota, "reviews": [{"id": r["id"], "state": r["state"], "day": r["day"], "summary": r["summary"]} for r in me["reviews"].values()]},
                               headers=heads)
                idem = req.headers.get("idempotency-key") or ""
                seen = next((r for r in me["reviews"].values() if r["idem"] == idem), None)
                if seen:
                    return say({"review": seen, "quota": quota, "replayed": True}, 200, heads)
                if used >= 1:
                    return say({"error": {"code": "taot_review_daily_limit_exceeded", "message": "Your daily scientific review generation allowance has been used.",
                                          "limit": 1, "used": used, "remaining": 0, "timezone": "UTC", "reset_at": quota["reset_at"]}}, 429,
                               {**heads, "Retry-After": str(reset - int(time.time()))})
                rid = "rv_" + "k" * 6 + str(len(self.admissions)).rjust(18, "0")
                config = body.get("config") or {}
                review = {"id": rid, "idem": idem, "state": "running", "day": day, "summary": {"title": config.get("topic", "")[:120], "type": config.get("type")},
                          "spent": {"input_tokens": 0, "output_tokens": 0, "tool_calls": 0, "candidates": 0, "fulltexts": 0, "revisions": 0}}
                me["reviews"][rid] = review
                self.admissions.append(config)
                quota.update(used=used + 1, remaining=0)
                return say({"review": review, "quota": quota, "replayed": False}, 201, {**heads, "X-Taot-Review-Remaining": "0"})
            review = me["reviews"].get(parts[0])
            if not review:
                return say({"error": {"code": "taot_review_not_found", "message": "no such review"}}, 404)
            action = parts[1] if len(parts) > 1 else ""
            if action == "literature":
                repeat = body.get("call_id") in me["calls"]
                me["calls"].add(body.get("call_id"))
                spent = review["spent"]
                if not repeat:
                    spent["tool_calls"] += 1
                    spent["candidates"] += int(body.get("limit") or 0) if body.get("action") == "search" else 0
                if body.get("action") == "search":
                    return say({"records": LITERATURE.get(body.get("source"), []), "repeat": repeat, "spent": spent, "call_id": body.get("call_id")})
                if body.get("action") == "lookup":
                    return say({"records": [r for r in LITERATURE["pubmed"] if r["identifiers"]["pmid"] in body.get("ids", [])], "repeat": repeat, "spent": spent})
                return say({"fulltext": {"pmcid": body.get("pmcid"), "sections": [{"title": "Results", "text": "External validation kept the AUC at 0.88."}]},
                            "repeat": repeat, "spent": spent})
            if action == "spend":
                for k in ("input_tokens", "output_tokens", "revisions"):
                    review["spent"][k] += int(body.get(k) or 0)
                return say({"review": review, "repeat": False})
            if action == "finish":
                review["state"] = body.get("outcome")
                return say({"finished": True})
            if action == "cancel":
                review["state"] = "cancelled"
                return say({"cancelled": True, "counted": True})
            if req.method == "DELETE":
                return say({"deleted": True, "counted": True})
            return say({"review": review})

    mock = MockProvider().start()
    relay = MockRelay(mock.base_url, accounts=True).start()
    web = tmp_path / "web"
    _published(web, relay.url)
    rt = ChatRuntime.create("full-discovery", kind="server", ephemeral=True, data_dir=tmp_path / "data")
    srv = ChatServer(("127.0.0.1", 0), rt, web_root=web, home=ROOT)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    site = Site(relay)
    words = "桂枝汤与麻黄汤的区别在于有汗无汗"
    user = "usr_" + "0" * 25 + "9"
    site.people["scholar@example.org"] = {"user": user, "address": "scholar@example.org", "password": words}
    url = f"http://127.0.0.1:{srv.server_address[1]}/"
    consent = {"v": 1, "logs": False, "at": "2026-11-29T00:00:00Z"}
    topic = "Artificial intelligence-driven drug discovery in traditional Chinese medicine"
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(**({"executable_path": exe} if exe else {}))
            except Error as exc:
                pytest.skip(f"no Chromium for Playwright: {exc}")
            ctx = browser.new_context(viewport={"width": 1280, "height": 900}, locale="zh-CN", accept_downloads=True)
            ctx.add_init_script(f"localStorage.setItem('tc.consent', {json.dumps(json.dumps(consent))});")
            site.attach(ctx)
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("dialog", lambda d: d.accept())
            page.goto(url)
            page.wait_for_selector("#signin input[autocomplete=current-password]", timeout=15000)
            page.fill("#signin input[type=email]", "scholar@example.org")
            page.fill("#signin input[autocomplete=current-password]", words)
            page.click("#signin .signin-submit")
            page.wait_for_selector("#signin", state="detached", timeout=15000)
            page.wait_for_selector(".runtime-pill .dot.ok", timeout=60000)
            # its own place, right below 新对话
            assert page.evaluate("document.querySelector('#new-review').previousElementSibling.id") == "new-chat"
            assert page.inner_text("#new-review") == "科研综述"
            page.click("#new-review")
            page.wait_for_selector(".review-ws .review-form", timeout=10000)
            assert page.url.endswith("#/review")
            assert not page.is_visible(".composer-wrap"), "no composer under the workspace"
            page.wait_for_function("document.querySelector('.review-allow')?.textContent.includes('今日可用 1/1')", timeout=10000)
            assert page.is_disabled(".review-form input[type=checkbox][disabled]:checked"), "verification cannot be turned off"
            # a review, from its form
            page.fill(".review-form textarea", topic)
            # the manuscript's language is the page's by default: English, as the scripted model writes it
            assert page.eval_on_selector(".review-form select[aria-label='输出语言']", "e => e.value") == "zh"
            page.select_option(".review-form select[aria-label='输出语言']", "en")
            page.select_option(".review-form select[aria-label='文献范围']", "modern")
            page.select_option(".review-form select[aria-label='篇幅']", "3000")
            page.click(".review-form .btn.primary")
            page.wait_for_selector(".review-view .review-stages", timeout=15000)
            page.wait_for_function("document.querySelector('.review-actions .badge')?.textContent === '已完成'", timeout=180000)
            assert len(site.admissions) == 1 and site.admissions[0]["topic"] == topic and site.admissions[0]["verification"] is True
            [review] = site.reviews[user]["reviews"].values()
            assert review["state"] == "succeeded"
            assert review["spent"]["tool_calls"] >= 2 and review["spent"]["input_tokens"] > 0, review["spent"]
            asked = [r for r in mock.requests if REVIEW in str(r["body"]["messages"][0].get("content"))]
            assert len(asked) >= 8, "each stage asked the model"
            # its manuscript: its references are what it cites, and only what the searches returned
            ms = page.inner_text(".review-tab")
            assert "Artificial Intelligence in Traditional Chinese Medicine Drug Discovery" in ms
            # an English manuscript in a Chinese page: the manuscript's own headings, the page's around them
            assert "References" in ms and "Deep learning predicts herb-target interactions" in ms
            assert "engine fault" not in ms, "what the screening excluded is cited nowhere"
            # its evidence: every record found, with what became of it
            page.click(".review-tabs .tab:has-text('证据')")
            rows = page.inner_text(".review-table")
            assert "纳入" in rows and "排除" in rows
            page.click(".review-tabs .tab:has-text('核验')")
            assert "R7" in page.inner_text(".review-gates")
            # its Markdown
            with page.expect_download() as got:
                page.select_option(".review-export", index=1)
            text = Path(got.value.path()).read_text(encoding="utf-8")
            assert text.startswith("# Artificial Intelligence") and "## References" in text and "AI-assistance disclosure" in text
            # the day's allowance spent: the form says so, and the site refuses a second admission
            page.wait_for_function("document.querySelector('.review-allow')?.textContent.includes('今日可用 0/1')", timeout=10000)
            page.click(".review-list .btn.new")
            page.wait_for_selector(".review-form", timeout=10000)
            assert page.is_disabled(".review-form .btn.primary")
            refused = page.evaluate("""fetch('/api/me/reviews', {method: 'POST', headers: {'Content-Type': 'application/json',
                'Idempotency-Key': 'another-click', 'X-Tao-User': '%s'}, body: JSON.stringify({config: {}})})
                .then(async (r) => ({status: r.status, retry: r.headers.get('Retry-After'), body: await r.json()}))""" % user)
            assert refused["status"] == 429 and refused["body"]["error"]["code"] == "taot_review_daily_limit_exceeded" and refused["retry"]
            # kept in this browser: there after a reload
            page.goto(f"{url}#/review/{review['id']}")
            page.wait_for_selector(".review-view .review-title", timeout=60000)
            assert "已完成" in page.inner_text(".review-actions .badge")
            # a review its old token budget stopped (ADR 0054): said so, and continued (继续) to its end in this page
            page.evaluate("""async (id) => {
                const store = await import('/js/review/store.js');
                const s = await store.loadReview(id);
                Object.assign(s, {status: 'failed', stage: 9, step: 0,
                    error: {stage: 'assembly', code: 'budget', message: "the review's token budget is spent (at assembly)"}});
                await store.saveReview(s);
            }""", review["id"])
            page.reload()
            page.wait_for_selector(".review-view .notice.warn", timeout=60000)
            assert "综述的生成现已不设预算" in page.inner_text(".review-view .notice.warn")
            page.click(".review-actions .btn.secondary:has-text('继续')")
            page.wait_for_function("document.querySelector('.review-actions .badge')?.textContent === '已完成'", timeout=120000)
            assert not page.is_visible(".review-view .notice.warn")
            # in a page written right to left, the manuscript keeps its own language and direction, the page's words theirs
            page.goto(f"{url}?lang=ar#/review/{review['id']}")
            page.wait_for_selector(".review-view article.ms", timeout=60000)
            page.wait_for_function("document.documentElement.dir === 'rtl'", timeout=10000)
            assert page.get_attribute("article.ms", "dir") == "ltr" and page.get_attribute("article.ms", "lang") == "en"
            assert page.inner_text("#new-review") == "المراجعة العلمية"
            # and in French, whose words are longest, the sidebar's column holds its entries (no row wider than it)
            page.goto(f"{url}?lang=fr#/review/{review['id']}")
            page.wait_for_function("document.documentElement.lang === 'fr'", timeout=10000)
            page.wait_for_selector(".review-view article.ms", timeout=60000)
            assert page.evaluate("(() => { const s = document.querySelector('.side-actions'); return s.scrollWidth <= s.clientWidth; })()")
            assert not errors, errors
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
        relay.shutdown()
        mock.shutdown()
