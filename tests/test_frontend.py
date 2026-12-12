"""The browser frontend: served by the same FastAPI app, plain HTML/CSS/JS."""

import re
import shutil
import subprocess
from html.parser import HTMLParser
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


class _Page(HTMLParser):
    """Collects element ids and the stylesheet/script URLs a page loads."""

    def __init__(self) -> None:
        super().__init__()
        self.ids: set[str] = set()
        self.assets: list[str] = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            self.ids.add(a["id"])
        if tag == "link" and a.get("rel") == "stylesheet":
            self.assets.append(a["href"])
        if tag == "script" and a.get("src"):
            self.assets.append(a["src"])


def _page(client) -> _Page:
    r = client.get("/")
    assert r.status_code == 200
    page = _Page()
    page.feed(r.text)
    return page


def _scripts(client) -> dict[str, str]:
    """Every script the page loads, following relative ES module imports."""
    todo = [u for u in _page(client).assets if u.endswith(".js")]
    seen: dict[str, str] = {}
    while todo:
        url = todo.pop()
        if url in seen:
            continue
        r = client.get(url)
        assert r.status_code == 200, url
        seen[url] = r.text
        base = url.rsplit("/", 1)[0]
        todo += [f"{base}/{m}" for m in re.findall(r'from\s+"\./([\w.-]+\.js)"', r.text)]
    return seen


def test_home_page_is_served_as_html(client):
    r = client.get("/")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/html")
    assert "<title>ledgerlite</title>" in r.text


def test_page_loads_one_stylesheet_and_a_module_script(client):
    r = client.get("/")
    assets = _page(client).assets
    assert any(a.endswith(".css") for a in assets)
    assert re.search(r'<script type="module" src="/static/[\w.-]+\.js">', r.text)


def test_stylesheet_is_served_as_css(client):
    for url in (a for a in _page(client).assets if a.endswith(".css")):
        r = client.get(url)
        assert r.status_code == 200, url
        assert r.headers["content-type"].startswith("text/css")


def test_scripts_and_their_imports_are_served_as_javascript(client):
    # browsers refuse to run an ES module served with any other type
    scripts = _scripts(client)
    assert len(scripts) >= 2  # app.js plus the ledger.js it imports
    for url in scripts:
        assert client.get(url).headers["content-type"].startswith("text/javascript"), url


def test_every_element_the_script_looks_up_exists_on_the_page(client):
    ids = _page(client).ids
    wanted = {m for src in _scripts(client).values() for m in re.findall(r'byId\("([\w-]+)"\)', src)}
    assert wanted, "the script should look elements up with byId(...)"
    assert wanted <= ids, f"missing from index.html: {sorted(wanted - ids)}"


def test_missing_static_file_is_404(client):
    assert client.get("/static/nope.js").status_code == 404


def test_frontend_routes_stay_out_of_the_api_schema(client):
    paths = client.get("/openapi.json").json()["paths"]
    assert "/" not in paths
    assert not any(p.startswith("/static") for p in paths)


def test_api_still_answers_alongside_the_frontend(client, add):
    add(amount=12.5, category="Food", date="2026-12-03")
    assert client.get("/").status_code == 200
    assert client.get("/summary", params={"month": "2026-12"}).json()["total"] == 12.5


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_javascript_unit_tests_pass():
    r = subprocess.run(
        ["node", "--test", "--test-reporter=tap", "tests/js/*.test.js"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=120,
        check=False,
    )
    assert r.returncode == 0, r.stdout + r.stderr
    ran = re.search(r"^# pass (\d+)$", r.stdout, re.MULTILINE)
    assert ran and int(ran.group(1)) > 0, "no JavaScript tests ran:\n" + r.stdout + r.stderr
