"""PRIVACY.md lists every source file that can open a network connection."""
from __future__ import annotations

import ast
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

NETWORK_MODULES: frozenset[str] = frozenset({
    "urllib.request", "requests", "httpx", "aiohttp", "http.client", "socket", "ssl",
    "ftplib", "smtplib", "websocket", "webbrowser", "spotipy", "googleapiclient",
    "google_auth_oauthlib", "google.auth", "language_tool_python", "rembg", "pooch",
})

ALLOWED_NETWORK_FILES: dict[str, str] = {
    "app/features/data/ops.py": "Grammar check (LanguageTool, local Java process)",
    "app/features/data_brokers/vendor/browser.py": "Data Broker Remover (optional mail web-client/browser probe)",
    "app/features/data_brokers/vendor/commands.py": "Data Broker Remover (optional SMTP CLI helper)",
    "app/features/data_brokers/vendor/formcheck.py": "Data Broker Remover (optional web form availability check)",
    "app/features/data_brokers/vendor/inbound.py": "Data Broker Remover (optional IMAP reply polling)",
    "app/features/data_brokers/vendor/outbound.py": "Data Broker Remover (optional SMTP send)",
    "app/features/data_brokers/vendor/persona.py": "Data Broker Remover (optional HTTP noise persona check)",
    "app/features/data_brokers/vendor/registry.py": "Data Broker Remover (opt-in registry refresh)",
    "app/features/data_brokers/vendor/tracker.py": "Data Broker Remover (SMTP dispatch tracking)",
    "app/features/image/ops.py": "Background removal model download",
    "app/features/network_monitor/monitor.py": "Network Monitor",
    "app/features/network_monitor/resolver.py": "Network Monitor",
    "app/features/playlist/ops.py": "Playlist online sync",
    "app/features/playlist/youtube_ops.py": "Playlist online sync",
    "app/features/sherlock/engine.py": "Sherlock Username Search",
    "app/system/shell_integration.py": "Single-instance IPC on 127.0.0.1",
    "app/system/updater.py": "Update check",
    "app/web/api/base.py": "Opens links in the default browser",
    "app/web/api/tool_playlist.py": "Playlist online sync",
}


def _prefixes(dotted: str) -> set[str]:
    parts = dotted.split(".")
    return {".".join(parts[: idx + 1]) for idx in range(len(parts))}


def _network_imports(source_file: Path) -> set[str]:
    found: set[str] = set()
    tree = ast.parse(source_file.read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                found |= _prefixes(alias.name) & NETWORK_MODULES
        elif isinstance(node, ast.ImportFrom) and node.module:
            found |= _prefixes(node.module) & NETWORK_MODULES
    return found


def _scan() -> dict[str, set[str]]:
    hits: dict[str, set[str]] = {}
    for source_file in sorted(list((ROOT / "app").rglob("*.py")) + [ROOT / "main.py"]):
        found = _network_imports(source_file)
        if found:
            hits[source_file.relative_to(ROOT).as_posix()] = found
    return hits


def test_no_unlisted_network_code() -> None:
    unexpected = sorted(set(_scan()) - set(ALLOWED_NETWORK_FILES))
    assert not unexpected, f"New network-capable files; add them to PRIVACY.md and ALLOWED_NETWORK_FILES: {unexpected}"


def test_allowlist_has_no_stale_entries() -> None:
    stale = sorted(set(ALLOWED_NETWORK_FILES) - set(_scan()))
    assert not stale, f"Remove stale allowlist entries: {stale}"


def test_privacy_statement_names_every_network_feature() -> None:
    privacy_text = (ROOT / "PRIVACY.md").read_text(encoding="utf-8")
    for feature in sorted({reason.split(" (")[0] for reason in ALLOWED_NETWORK_FILES.values()}):
        assert feature in privacy_text, f"PRIVACY.md does not mention: {feature}"


def test_web_frontend_has_no_remote_urls_in_markup() -> None:
    index_html = (ROOT / "app" / "web" / "index.html").read_text(encoding="utf-8")
    assert "http://" not in index_html and "https://" not in index_html
    for css_file in (ROOT / "app" / "web" / "css").glob("*.css"):
        css_text = css_file.read_text(encoding="utf-8")
        assert "url(http" not in css_text and "@import" not in css_text, css_file.name
