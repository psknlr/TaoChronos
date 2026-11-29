#!/usr/bin/env python3
"""The developer guide on the website (https://chat.impf.ai/developers), in the site's sixteen languages.

Each language's text is docs/developers/<code>.md, in a small part of Markdown: `#`, `##` and `###` headings,
paragraphs, `- ` and `1. ` lists, `> ` notes, tables, fenced code, and inline `code`, **bold** and [links](…).  This
writes web/developers.html — one <main> a language, chosen as the about page's are (js/about-lang.js), each with its
contents — and checks that every language has the English text's sections and, byte for byte, its code.

    python3 tools/developers/build.py            # writes web/developers.html
    python3 tools/developers/build.py --check    # exits 1 if web/developers.html is not what the sources make
"""
from __future__ import annotations

import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCES = ROOT / "docs" / "developers"
PAGE = ROOT / "web" / "developers.html"
STYLE = ROOT / "web" / "css" / "developers.css"

# the site's languages, in its menu's order, with their own names (web/js/i18n.js)
LANGUAGES = [
    ("zh", "简体中文", "zh-CN"), ("zh-Hant", "繁體中文", "zh-Hant"), ("en", "English", "en"), ("fr", "Français", "fr"),
    ("es", "Español", "es"), ("ru", "Русский", "ru"), ("ar", "العربية", "ar"), ("ms", "Bahasa Melayu", "ms"),
    ("ja", "日本語", "ja"), ("ko", "한국어", "ko"), ("vi", "Tiếng Việt", "vi"), ("th", "ไทย", "th"),
    ("hi", "हिन्दी", "hi"), ("sa", "संस्कृतम्", "sa"), ("he", "עברית", "he"), ("de", "Deutsch", "de"),
]
RTL = {"ar", "he"}


# a line's end and the next line's start that are both of a script written without spaces: joined without one
WIDE = re.compile(r"[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef\u0e00-\u0e7f]")


def join(lines: list[str]) -> str:
    out = ""
    for x in (line.strip() for line in lines):
        if out and not (WIDE.match(out[-1]) and WIDE.match(x[:1] or " ")):
            out += " "
        out += x
    return out


class Doc:
    """A language's guide, read: its title, its sections (level, text) and its body's HTML; its code blocks."""

    def __init__(self, code: str, text: str):
        self.code = code
        self.title = ""
        self.sections: list[tuple[int, str]] = []
        self.codes: list[str] = []
        self.tables = 0
        self.body = self._render(text.replace("\r\n", "\n"))

    # ---------------------------------------------------------------- inline
    def _inline(self, s: str) -> str:
        # code spans first (their text is never read as anything else), then the rest escaped, links and bold
        parts = re.split(r"(`[^`]+`)", s)
        out = []
        for p in parts:
            if len(p) > 1 and p.startswith("`") and p.endswith("`"):
                out.append(f"<code>{html.escape(p[1:-1], quote=False)}</code>")
                continue
            t = html.escape(p, quote=False)
            t = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", t)
            t = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", self._link, t)
            out.append(t)
        return "".join(out)

    @staticmethod
    def _link(m: re.Match) -> str:
        text, href = m.group(1), html.unescape(m.group(2))
        if not re.match(r"^(https://|#|/|[a-z0-9-]+(\?|$))", href):
            raise ValueError(f"a link the page does not make: {href}")
        return f'<a href="{html.escape(href, quote=True)}">{text}</a>'

    # ---------------------------------------------------------------- blocks
    def _render(self, text: str) -> str:
        lines = text.split("\n")
        out: list[str] = []
        i = 0
        para: list[str] = []

        def flush():
            if para:
                out.append(f"<p>{self._inline(join(para))}</p>")
                para.clear()

        while i < len(lines):
            line = lines[i]
            if line.startswith("```"):
                flush()
                lang = line[3:].strip()
                j = i + 1
                while j < len(lines) and not lines[j].startswith("```"):
                    j += 1
                if j >= len(lines):
                    raise ValueError(f"{self.code}: a code block that does not end (line {i + 1})")
                body = "\n".join(lines[i + 1:j])
                self.codes.append(f"{lang}\n{body}")
                cls = f' class="language-{html.escape(lang)}"' if lang else ""
                out.append(f'<pre dir="ltr"><code{cls}>{html.escape(body, quote=False)}</code></pre>')
                i = j + 1
                continue
            m = re.match(r"^(#{1,3}) (.+)$", line)
            if m:
                flush()
                level, words = len(m.group(1)), m.group(2).strip()
                if level == 1:
                    if self.title:
                        raise ValueError(f"{self.code}: two titles")
                    self.title = words
                else:
                    self.sections.append((level, words))
                    n = len(self.sections)
                    tag = f"h{level}"
                    out.append(f'<{tag} id="{self.code}-{n}">{self._inline(words)}</{tag}>')
                i += 1
                continue
            if line.startswith("|"):
                flush()
                rows = []
                while i < len(lines) and lines[i].startswith("|"):
                    rows.append(lines[i])
                    i += 1
                out.append(self._table(rows))
                continue
            if re.match(r"^(- |\d+\. )", line):
                flush()
                ordered = bool(re.match(r"^\d+\. ", line))
                items = []
                while i < len(lines) and re.match(r"^(- |\d+\. )", lines[i]):
                    items.append(re.sub(r"^(- |\d+\. )", "", lines[i]))
                    i += 1
                tag = "ol" if ordered else "ul"
                out.append(f"<{tag}>" + "".join(f"<li>{self._inline(x)}</li>" for x in items) + f"</{tag}>")
                continue
            if line.startswith("> "):
                flush()
                note = []
                while i < len(lines) and lines[i].startswith("> "):
                    note.append(lines[i][2:])
                    i += 1
                out.append(f'<p class="note">{self._inline(" ".join(note))}</p>')
                continue
            if not line.strip():
                flush()
                i += 1
                continue
            para.append(line)
            i += 1
        flush()
        if not self.title:
            raise ValueError(f"{self.code}: no title (# …)")
        return "\n".join(out)

    def _table(self, rows: list[str]) -> str:
        cells = [[c.strip() for c in r.strip().strip("|").split("|")] for r in rows]
        if len(cells) < 2 or not all(re.fullmatch(r":?-{3,}:?", c) for c in cells[1]):
            raise ValueError(f"{self.code}: a table without its header line: {rows[0][:60]}")
        width = len(cells[0])
        if any(len(r) != width for r in cells):
            raise ValueError(f"{self.code}: a table whose rows are not all {width} cells: {rows[0][:60]}")
        self.tables += 1
        head = "".join(f"<th>{self._inline(c)}</th>" for c in cells[0])
        body = "".join("<tr>" + "".join(f"<td>{self._inline(c)}</td>" for c in r) + "</tr>" for r in cells[2:])
        return f'<div class="table"><table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>'


def read_all(partial: bool = False) -> list[Doc]:
    docs = []
    for code, _, _ in LANGUAGES:
        path = SOURCES / f"{code}.md"
        if not path.exists():
            if partial:
                continue
            raise SystemExit(f"no {path.relative_to(ROOT)}")
        docs.append(Doc(code, path.read_text(encoding="utf-8")))
    en = next((d for d in docs if d.code == "en"), None)
    if en is None:
        raise SystemExit("no English text: docs/developers/en.md")
    problems = []
    for d in docs:
        if [lvl for lvl, _ in d.sections] != [lvl for lvl, _ in en.sections]:
            problems.append(f"{d.code}: its sections are not the English text's ({len(d.sections)} for {len(en.sections)})")
        if d.codes != en.codes:
            diff = next((k for k, (a, b) in enumerate(zip(d.codes, en.codes)) if a != b), min(len(d.codes), len(en.codes)))
            problems.append(f"{d.code}: its code is not the English text's, byte for byte (block {diff + 1} of {len(en.codes)})")
        if d.tables != en.tables:
            problems.append(f"{d.code}: {d.tables} tables for the English text's {en.tables}")
    if problems:
        raise SystemExit("\n".join(problems))
    return docs


def style() -> str:
    shown = ", ".join([f'html:not([data-lang]) main[data-lang="zh"]']
                      + [f'html[data-lang="{c}"] main[data-lang="{c}"]' for c, _, _ in LANGUAGES])
    return f"""/* the developer guide (developers.html, written by tools/developers/build.py from docs/developers/) */
:root {{ --ink: #221f1a; --ink-2: #4a443b; --ink-3: #6b645a; --line: #e4ddd0; --surface: #fbf8f2; --surface-2: #f2ede2;
  --accent: #9b2c1f; --code: #f4efe4; color-scheme: light dark; }}
@media (prefers-color-scheme: dark) {{
  :root {{ --ink: #ece6da; --ink-2: #cfc8bb; --ink-3: #a59d90; --line: #38342e; --surface: #151412; --surface-2: #1e1c19;
    --accent: #e0796a; --code: #1e1c19; }}
}}
* {{ box-sizing: border-box; }}
body {{ margin: 0; background: var(--surface); color: var(--ink);
  font: 15px/1.75 -apple-system, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", "Segoe UI", sans-serif; }}
:lang(ja) body, html[lang="ja"] body {{ font-family: -apple-system, "Hiragino Sans", "Noto Sans CJK JP", "Yu Gothic", sans-serif; }}
html[lang="ko"] body {{ font-family: -apple-system, "Apple SD Gothic Neo", "Noto Sans CJK KR", "Malgun Gothic", sans-serif; }}
html[lang="zh-Hant"] body {{ font-family: -apple-system, "PingFang TC", "Noto Sans CJK TC", "Microsoft JhengHei", sans-serif; }}
a {{ color: var(--accent); }}
.top {{ max-width: 980px; margin: 0 auto; padding: 14px 16px 0; display: flex; align-items: center; gap: 10px; }}
.top .brand {{ display: inline-flex; align-items: center; gap: 8px; color: var(--ink); text-decoration: none; font-weight: 600; }}
.langs {{ max-width: 980px; margin: 0 auto; padding: 10px 16px 0; display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 13px; }}
.langs a {{ color: var(--ink-3); text-decoration: none; }}
.langs a:hover {{ color: var(--accent); text-decoration: underline; }}
.langs a[aria-current] {{ color: var(--ink); font-weight: 600; }}
main {{ display: none; max-width: 980px; margin: 0 auto; padding: 12px 16px 72px; }}
{shown} {{ display: block; }}
h1 {{ font-size: 26px; line-height: 1.3; margin: 18px 0 8px; font-family: "Songti SC", "Noto Serif CJK SC", serif; }}
h2 {{ font-size: 20px; margin: 40px 0 10px; padding-top: 12px; border-top: 1px solid var(--line); }}
h3 {{ font-size: 16px; margin: 26px 0 8px; }}
p, li {{ color: var(--ink-2); }}
ul, ol {{ padding-inline-start: 1.4em; }}
li {{ margin: 5px 0; }}
code {{ font: 13px/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: var(--code); padding: 1px 5px;
  border-radius: 5px; unicode-bidi: isolate; direction: ltr; }}
pre {{ background: var(--code); border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; overflow-x: auto;
  direction: ltr; text-align: left; }}
pre code {{ background: none; padding: 0; white-space: pre; }}
.table {{ overflow-x: auto; margin: 12px 0; }}
table {{ border-collapse: collapse; width: 100%; font-size: 14px; }}
th, td {{ text-align: start; vertical-align: top; padding: 7px 10px; border-bottom: 1px solid var(--line); }}
th {{ background: var(--surface-2); font-weight: 600; }}
.note {{ border-inline-start: 3px solid var(--accent); background: var(--surface-2); padding: 10px 14px; border-radius: 6px; }}
nav.toc {{ background: var(--surface-2); border-radius: 10px; padding: 10px 16px; margin: 18px 0 8px; }}
nav.toc ol {{ margin: 0; columns: 2; column-gap: 28px; }}
nav.toc li {{ break-inside: avoid; margin: 3px 0; }}
nav.toc a {{ text-decoration: none; }}
@media (max-width: 640px) {{ nav.toc ol {{ columns: 1; }} h1 {{ font-size: 22px; }} }}
"""


def page(docs: list[Doc]) -> str:
    by = {d.code: d for d in docs}
    langs = " ".join(f'<a href="?lang={c}" data-lang="{c}" lang="{tag}">{html.escape(name)}</a>'
                     for c, name, tag in LANGUAGES if c in by)
    mains = []
    for code, _, tag in LANGUAGES:
        d = by.get(code)
        if d is None:
            continue
        toc = "".join(f'<li><a href="#{code}-{n}">{d._inline(words)}</a></li>'
                      for n, (lvl, words) in enumerate(d.sections, 1) if lvl == 2)
        rtl = ' dir="rtl"' if code in RTL else ""
        # the contents after the opening paragraphs, before the first section
        nav = f'<nav class="toc" aria-label="{html.escape(d.title, quote=True)}"><ol>{toc}</ol></nav>\n'
        cut = d.body.find("<h2 ")
        body = d.body[:cut] + nav + d.body[cut:] if cut >= 0 else nav + d.body
        mains.append(f'<main data-lang="{code}" lang="{tag}"{rtl} data-title="{html.escape(d.title, quote=True)}">\n'
                     f"<h1>{d._inline(d.title)}</h1>\n{body}\n</main>")
    zh = by.get("zh") or by["en"]
    return f"""<!doctype html>
<html lang="zh-CN" data-titles>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(zh.title)}</title>
<!-- written by tools/developers/build.py from docs/developers/<language>.md: edit those, then run it -->
<meta name="description" content="道乃久（TaoChronos）开发者接口指南 · The TaoChronos API's developer guide: keys, Chat Completions with Tao-R1, evidence search, citation verification, the daily allowance, limits and errors.">
<link rel="canonical" href="https://chat.impf.ai/developers">
<link rel="icon" href="assets/logo.svg" type="image/svg+xml">
<link rel="stylesheet" href="css/developers.css">
<script src="js/about-lang.js"></script>
</head>
<body>
<header class="top"><a class="brand" href="./"><img src="assets/logo.svg" alt="" width="24" height="24"><span>道乃久 · TaoChronos</span></a></header>
<nav class="langs" aria-label="语言 · Language">{langs}</nav>
{chr(10).join(mains)}
</body>
</html>
"""


def main(argv: list[str]) -> int:
    check = "--check" in argv
    docs = read_all(partial="--partial" in argv)
    want = {PAGE: page(docs), STYLE: style()}
    if check:
        stale = [p for p, text in want.items() if not p.exists() or p.read_text(encoding="utf-8") != text]
        for p in stale:
            print(f"{p.relative_to(ROOT)} is not what docs/developers/ makes: run python3 tools/developers/build.py")
        return 1 if stale else 0
    for p, text in want.items():
        p.write_text(text, encoding="utf-8")
    print(f"web/developers.html: {len(docs)} languages, {len(docs[0].sections)} sections, {len(docs[0].codes)} code blocks")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
