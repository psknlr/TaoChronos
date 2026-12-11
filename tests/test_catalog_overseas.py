"""Works written outside China carry a country·era label (日本·江户, 朝鲜·李朝 …), never a Chinese dynasty; Republican
works the 笈成 left undated are no longer catalogued as Qing.

The labels are set in the override files (corpus/catalog/*-overrides.yaml), which win over every other source when a
catalog is regenerated (``taochronos corpus catalog <source>``).  The generated catalogs, corpus/catalog/canon.yaml and
corpus/web/books.json are written from the 笈成 archive, the collections' sources and the full corpus store, none of
which a checkout holds: until they are regenerated a record may still carry the label it had before — that one only,
and only where an override corrects it.  Once a record carries the new label, its date must be the one listed here.
The 笈成 builder itself is run on the affected books' [book] blocks to show what the regenerated catalog says."""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path

import pytest

from taochronos.protocol.yamlio import load_yaml

HOME = Path(__file__).resolve().parents[1]
CATALOG = HOME / "corpus" / "catalog"
SOURCES = ("jicheng", "wikisource", "tcm-ancient-books", "tcmoc", "hf-tcm-canon", "cmeta", "mcgill", "aeam")

# witness → (title, label before, label now, composition now); None: undated, the era awaits review (待核)
OVERSEAS = {
    "jc_d005": ("医心方", "北宋", "日本·平安", [984, 984]),  # 丹波康赖
    "jc_a014": ("素问识", "清", "日本·江户", [1806, 1806]),  # 丹波元简
    "jc_a103": ("灵枢识", "清", "日本·江户", [1781, 1826]),  # 丹波元简 (dated by the author's other works)
    "jc_b027": ("伤寒论辑义", "清", "日本·江户", [1801, 1801]),  # 丹波元简
    "jc_b105": ("金匮玉函要略述义", "清", "日本·江户", [1842, 1842]),  # 丹波元坚
    "jc_b106": ("金匮玉函要略辑义", "清", "日本·江户", [1806, 1806]),  # 丹波元简
    "jc_c042": ("药征", "清", "日本·江户", [1771, 1771]),  # 吉益为则 (东洞)
    "jc_f004": ("杂病广要", "清", "日本·江户", [1853, 1853]),  # 丹波元坚
    "jc_n023": ("先哲医话", "清", "日本·明治", [1878, 1878]),  # 浅田宗伯
    "jc_o076": ("中国医籍考", "清", "日本·江户", [1789, 1827]),  # 丹波元胤
    "jc_o106": ("皇汉医学", "民国", "日本·昭和", [1927, 1927]),  # 汤本求真
    "jc_a305": ("难经古义", "清", "日本", None),  # 滕万卿
    "jc_c043": ("药征续编", "清", "日本", None),
    "ws_f0edcf313b": ("东医宝鉴", "朝鲜", "朝鲜·李朝", [1611, 1611]),  # 许浚
    "ws_e965e3774c": ("医方类聚", "朝鲜", "朝鲜·李朝", [1443, 1445]),  # 金礼蒙 等
    "ws_2a51839cb9": ("妇人寿草", "日本", "日本·江户", [1726, 1726]),  # 香月牛山
    "ws_ba8c96ccf4": ("中国医药论文集", "民国", "日本·昭和", [1936, 1936]),  # 富士川游
}
# Republican works the 笈成 gives no date (catalogued as Qing, 1644–1911), dated by their prefaces
REPUBLICAN = {"jc_h004": ("儿科要略", [1934, 1934]), "jc_h014": ("幼科指南", [1925, 1925])}
ERAS = {"日本·平安": (794, 1185), "日本·江户": (1603, 1868), "日本·明治": (1868, 1912), "日本·昭和": (1926, 1989),
        "朝鲜·李朝": (1392, 1910)}
COUNTRIES = ("日本", "朝鲜", "越南")
TITLES = {v[0] for v in OVERSEAS.values()}
# their authors as the catalogs spell them, misattributions included (丹波元珍, 元简)
AUTHORS = ("丹波", "元简", "吉益", "浅田宗伯", "汤本求真", "香月牛山", "滕万卿", "富士川游", "许浚", "金礼蒙", "柳诚源", "闵普和")


@cache
def _catalog(source: str) -> tuple:
    return tuple(load_yaml(CATALOG / f"{source}.yaml")["books"])


@cache
def _overrides(source: str) -> dict:
    path = CATALOG / f"{source}-overrides.yaml"
    return (load_yaml(path) or {}) if path.exists() else {}


def _entries():
    """(source, generated entry, its override) for every book of every catalog."""
    for source in SOURCES:
        overrides = _overrides(source)
        for b in _catalog(source):
            yield source, b, dict(overrides.get(b["code"]) or {})


@cache
def _by_id() -> dict:
    return {b["id"]: (source, b, ov) for source, b, ov in _entries()}


def _now(b: dict, ov: dict, key: str):
    """What the regenerated catalog says: the override wins (as the builders read it)."""
    return ov[key] if ov.get(key) is not None else b.get(key)


def _overseas(title: str, authors) -> bool:
    names = "、".join(authors or [])
    return title in TITLES or any(a in names for a in AUTHORS)


def _span(comp: list[int]) -> str:  # canon.yaml writes a composition as text
    return str(comp[0]) if comp[0] == comp[1] else f"{comp[0]}–{comp[1]}"


# ------------------------------------------------------------------ the overrides and the generated catalogs
@pytest.mark.parametrize("bid", sorted(OVERSEAS))
def test_each_overseas_work_is_labelled_by_country_and_era(bid):
    title, before, label, comp = OVERSEAS[bid]
    _, b, ov = _by_id()[bid]
    assert b["title"] == title
    assert ov.get("dynasty") == label and ov.get("notes_text"), (bid, ov)  # the override sets it, with its evidence
    assert b["dynasty"] in (label, before), (bid, b["dynasty"])  # the catalog says it, or has not been regenerated yet
    if comp is not None:
        assert _now(b, ov, "composition") == comp, bid  # the catalog's exact years are kept
        if b["dynasty"] == label:
            assert b["composition"] == comp, bid
    else:  # undated: the country alone, and the override says the rest awaits review
        assert label in COUNTRIES and "待核" in ov["notes_text"]


def test_eras_hold_the_compositions():
    for bid, (_, _, label, comp) in OVERSEAS.items():
        assert label.startswith(COUNTRIES), bid
        if comp is not None:
            lo, hi = ERAS[label]
            assert lo <= comp[0] <= comp[1] <= hi, (bid, label, comp)


def test_no_overseas_work_carries_a_chinese_label():
    """Every catalogued book written outside China — found by title and author, copies included — is labelled by its
    country once the catalogs are regenerated."""
    found = {}
    for source, b, ov in _entries():
        if _overseas(b["title"], _now(b, ov, "authors")):
            found[b["id"]] = (source, b["title"], _now(b, ov, "dynasty"))
    assert set(OVERSEAS) <= set(found)
    assert len(found) > len(OVERSEAS)  # the copies in the other collections too
    chinese = {bid: x for bid, x in found.items() if not str(x[2]).startswith(COUNTRIES)}
    assert not chinese, chinese
    # 《中寒论辩证广注》 is 汪琥's (笈成 B036): the copies that named 丹波元胤 no longer do
    for source in ("tcm-ancient-books", "tcmoc"):
        assert _overrides(source)["495-中寒论辩证广注"]["authors"] == ["汪琥"]


def test_the_corrections_name_catalogued_books():
    """An override whose key names no catalogued book would correct nothing."""
    for source in SOURCES:
        codes = {b["code"] for b in _catalog(source)}
        for code, ov in _overrides(source).items():
            if isinstance(ov, dict) and str(ov.get("dynasty", "")).startswith(COUNTRIES):
                assert code in codes, (source, code)
    codes = {b["code"] for b in _catalog("jicheng")}
    assert {bid[3:].upper() for bid in REPUBLICAN} <= codes


@pytest.mark.parametrize("bid", sorted(REPUBLICAN))
def test_republican_works_are_marked_modern(bid):
    title, comp = REPUBLICAN[bid]
    _, b, ov = _by_id()[bid]
    assert b["title"] == title
    assert (ov.get("modern"), ov.get("composition"), ov.get("dynasty")) == (True, comp, "民国") and ov.get("notes_text"), ov
    assert 1912 <= comp[0] <= comp[1] < 1949  # Republican: kept, before the contemporary works the corpus excludes
    stale = (b["dynasty"], b["composition"], b["modern"], b["dating"]) == ("清", [1644, 1911], False, "undated")
    regenerated = (b["dynasty"], b["composition"], b["modern"], b["category"]) == ("民国", comp, True, "近代")
    assert stale or regenerated, b


# ------------------------------------------------------------------ the published records
def test_the_pack_and_the_ranked_list_carry_or_await_the_corrected_labels():
    labels = {bid: (v[1], v[2], v[3]) for bid, v in OVERSEAS.items()}
    labels |= {bid: ("清", "民国", comp) for bid, (_, comp) in REPUBLICAN.items()}
    books = json.loads((HOME / "corpus" / "web" / "books.json").read_text(encoding="utf-8"))
    packed = set()
    for rec in books:
        d = rec["data"]
        if _overseas(d["title"], d["authors"]):
            assert rec["id"] in OVERSEAS, rec["id"]  # every overseas witness in the pack is one listed here
        if rec["id"] not in labels:
            continue
        packed.add(rec["id"])
        before, now, comp = labels[rec["id"]]
        assert _by_id()[rec["id"]][2].get("dynasty") == now  # the override that corrects it is in place
        assert d["dynasty"] in (before, now), (rec["id"], d["dynasty"])
        if d["dynasty"] == now and comp is not None:  # regenerated
            assert d["composition"] == comp and d["modern"] == (rec["id"] in REPUBLICAN or now == "日本·昭和"), rec["id"]
    assert {"jc_d005", "jc_b105", "jc_b027", "jc_f004", "jc_o076", "ws_f0edcf313b", "ws_e965e3774c"} <= packed
    works = load_yaml(CATALOG / "canon.yaml")["works"]
    ranked = {w["open_witness"]: w for w in works if w.get("open_witness") in labels}
    assert {"jc_d005", "ws_f0edcf313b", "jc_o076"} <= set(ranked)
    for bid, w in ranked.items():
        before, now, comp = labels[bid]
        assert w["dynasty"] in (before, now), (bid, w["dynasty"])
        if w["dynasty"] == now and comp is not None:
            assert w["composition"] == _span(comp), bid


# ------------------------------------------------------------------ what `taochronos corpus catalog jicheng` writes
# code → (笈成 category, 書名, 作者, 年份, 朝代): the [book] block of each affected book as far as the old catalog shows it
# (its 年份 where it was dated by it, its old label as the 朝代 — which the override must overrule)
JICHENG_BOOKS = {
    "A014": ("內經、難經", "素問識", "丹波元珍", "", "清"), "A103": ("內經、難經", "靈樞識", "丹波元珍", "", "清"),
    "A305": ("內經、難經", "難經古義", "", "", "清"), "B027": ("傷寒", "傷寒論輯義", "丹波元珍", "", "清"),
    "B105": ("金匱", "金匱玉函要略述義", "丹波元堅", "", "清"), "B106": ("金匱", "金匱玉函要略輯義", "元簡", "1806", "清"),
    "C042": ("本草", "藥徵", "", "", "清"), "C043": ("本草", "藥徵續編", "", "", "清"),
    "D005": ("方劑", "醫心方", "丹波康賴", "", "北宋"), "F004": ("雜病", "雜病廣要", "丹波元堅", "1853", "清"),
    "H004": ("兒科", "兒科要略", "", "", "清"), "H014": ("兒科", "幼科指南", "", "", "清"),
    "N023": ("醫案", "先哲醫話", "", "", "清"), "O076": ("綜合", "中國醫籍考", "丹波元胤", "", "清"),
    "O106": ("綜合", "皇漢醫學", "湯本求真", "1927", "民國"),
}


@pytest.fixture(scope="module")
def regenerated(tmp_path_factory) -> dict:
    from taochronos.plugins.classics.chronology import Chronology
    from taochronos.plugins.classics.domain import DomainPack
    from taochronos.plugins.classics.ingest import build_jicheng_catalog, load_catalog
    from taochronos.plugins.classics.ingest.policy import Exclusions

    root = tmp_path_factory.mktemp("jicheng")
    (root / "config").mkdir()
    listing: dict[str, list[str]] = {}
    for code, (category, title, author, year, dynasty) in JICHENG_BOOKS.items():
        path = root / "data" / code[0] / f"{code}.txt"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(f"[book]\n書名：{title}\n作者：{author}\n朝代：{dynasty}\n年份：{year}\n[/book]\n\n"
                        f"[h2]卷一[/h2]\n論曰：凡病之來，必有其由。\n", encoding="utf-8")
        listing.setdefault(category, []).append(f"  {code[0]}/{code}.txt\t{code}-{title}")
    (root / "config" / "filelist.txt").write_text(
        "".join(f"◎{category}\n" + "\n".join(lines) + "\n" for category, lines in listing.items()), encoding="utf-8")
    pack = DomainPack(HOME / "domains" / "classics")
    normalize = pack.variants.normalize_text
    chronology = Chronology(HOME / "domains" / "classics" / "eras.yaml", normalize)
    kanripo, exclusions = load_catalog(CATALOG / "kanripo-kr3e.yaml"), Exclusions(CATALOG / "exclusions.yaml")
    cat = build_jicheng_catalog(root, normalize, chronology, kanripo, _overrides("jicheng"), pack.periods.dynasty_of,
                                exclusions=exclusions)  # as `taochronos corpus catalog jicheng` calls it
    assert not cat["missing"]
    return {b["id"]: b for b in cat["books"]}


def test_the_regenerated_jicheng_catalog_says_the_corrected_labels(regenerated):
    for bid, (title, _, label, comp) in OVERSEAS.items():
        if not bid.startswith("jc_"):
            continue
        b = regenerated[bid]
        assert b["status"] == "ingest" and b["title"] == title and b["dynasty"] == label, (bid, b["dynasty"])
        if comp is not None:
            assert b["composition"] == comp, (bid, b["composition"], b["dating"])
    authors = {bid: regenerated[bid]["authors"] for bid in ("jc_a305", "jc_b106", "jc_c042", "jc_n023", "jc_a014")}
    assert authors == {"jc_a305": ["滕万卿"], "jc_b106": ["丹波元简"], "jc_c042": ["吉益为则"], "jc_n023": ["浅田宗伯"],
                       "jc_a014": ["丹波元简"]}
    assert regenerated["jc_a103"]["dating"] == "author:丹波元简"  # narrowed by 丹波元简's dated works, as before
    assert regenerated["jc_b106"]["dating"] == "western" and regenerated["jc_f004"]["dating"] == "western"
    assert {bid for bid in OVERSEAS if bid.startswith("jc_") and regenerated[bid]["modern"]} == {"jc_o106"}  # 1927


def test_the_regenerated_jicheng_catalog_marks_the_republican_works(regenerated):
    for bid, (title, comp) in REPUBLICAN.items():
        b = regenerated[bid]
        assert (b["title"], b["dynasty"], b["composition"], b["modern"], b["category"], b["status"]) == \
            (title, "民国", comp, True, "近代", "ingest"), b
