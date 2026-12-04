"""TaoClin · 临床决策支持 — clinical decision support for adult knee pain (web/js/clinic, web/js/view/clinic.js;
docs/clinic.md, ADR 0046).

The engine under Node (tests/clinic/engine.test.mjs): the design's worked examples, the synthetic walkthrough, the
urgent rules over everything, facts never imputed, contraindications no preference moves, the reminder that abstains,
the medicines checked together, the cases, the record and its export, every source quoted as the corpus has it, and the
tables' strings in the dictionaries.  The workspace in Chromium (tests/clinic/browser.test.mjs), where Playwright is
installed.  And here: that nothing of a case can leave the page — the clinic's modules reach no network, import nothing
that syncs, remembers or relays, and nothing else in the page, the site's Workers, the relay or the harness names them.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
CLINIC = ROOT / "web" / "js" / "clinic"
VIEW = ROOT / "web" / "js" / "view" / "clinic.js"
APP = ROOT / "web" / "js" / "app.js"


def _node() -> str:
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    return node


def test_the_clinic_engine_under_node():
    run = subprocess.run([_node(), "--test", "tests/clinic/engine.test.mjs"], cwd=ROOT, capture_output=True, text=True, timeout=600)
    assert run.returncode == 0, (run.stdout + run.stderr)[-4000:]


def test_the_clinic_workspace_in_chromium():
    node = _node()
    env = dict(os.environ)
    npm = shutil.which("npm")
    if npm:  # Playwright installed globally (as in the cloud sessions) is found through NODE_PATH
        root = subprocess.run([npm, "root", "-g"], capture_output=True, text=True, timeout=60).stdout.strip()
        if root:
            env["NODE_PATH"] = os.pathsep.join(p for p in (env.get("NODE_PATH"), root) if p)
    run = subprocess.run([node, "--test", "tests/clinic/browser.test.mjs"], cwd=ROOT, capture_output=True, text=True, timeout=900, env=env)
    assert run.returncode == 0, (run.stdout + run.stderr)[-4000:]
    if re.search(r"^# pass 0$", run.stdout, re.M):
        pytest.skip("Playwright is not installed")


# what would take something out of the page: a request of any kind, a socket, a worker, a message to another window
NO_EXIT = re.compile(r"\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|importScripts|serviceWorker|postMessage|RTCPeerConnection|Worker)\b|\bimport\s*\(")
ALLOWED = {"../i18n.js", "../util.js", "../diet/medicinal-data.js"}


def _code(path: Path) -> str:
    # comments say what the modules do not do; strings and code are what they do
    return re.sub(r"/\*.*?\*/|(?<![:\"'])//[^\n]*", "", path.read_text(encoding="utf-8"), flags=re.S)


def test_nothing_of_a_case_leaves_the_page():
    modules = sorted(CLINIC.glob("*.js"))
    assert {p.name for p in modules} >= {"knowledge.js", "record.js", "privacy.js", "medication.js", "rank.js", "cases.js", "engine.js", "store.js", "exports.js"}
    for path in [*modules, VIEW]:
        code = _code(path)
        hit = NO_EXIT.search(code)
        assert not hit, f"{path.relative_to(ROOT)}: {hit.group(0)}"
        for spec in re.findall(r'\bfrom\s+"([^"]+)"', code):
            ok = spec in ALLOWED or (path.parent == CLINIC and spec.startswith("./")) or (path == VIEW and spec.startswith("../clinic/"))
            assert ok, f"{path.relative_to(ROOT)} imports {spec}"
    # the clinic is reached from the page's shell and its own view only: no sync, memory, relay or other module names it
    # (the dictionaries hold its words, "TaoClin" among them, and import nothing)
    for path in (ROOT / "web" / "js").rglob("*.js"):
        if path.parent == CLINIC or path in (VIEW, APP) or re.fullmatch(r"i18n-[A-Za-z-]+\.js", path.name):
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        assert "clinic/" not in text and "taoclin" not in text.lower(), path.relative_to(ROOT)
    app = APP.read_text(encoding="utf-8")
    assert 'from "./clinic/store.js"' in app and "dropClinic(user)" in app  # signing out with this browser's copy deleted deletes it
    # nor do the site's Workers, the relay or the research harness
    for base in (ROOT / "cloud", ROOT / "relay", ROOT / "security", ROOT / "src" / "taochronos"):
        for path in base.rglob("*"):
            if path.suffix in {".js", ".mjs", ".ts", ".py"} and "node_modules" not in path.parts and path.is_file():
                assert "taoclin" not in path.read_text(encoding="utf-8", errors="replace").lower(), path.relative_to(ROOT)


def test_the_clinic_sits_below_the_scientific_review():
    html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    review, clinic, diet = html.index('id="new-review"'), html.index('id="new-clinic"'), html.index('id="new-diet"')
    assert review < clinic < diet
