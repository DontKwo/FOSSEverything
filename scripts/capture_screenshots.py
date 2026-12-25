"""Automated screenshot capture script for FOSSEverything (React Astryx UI + lazy browser engine)."""

from __future__ import annotations

import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import sys
import tempfile
import threading
import time
from typing import Any

from playwright.sync_api import sync_playwright

from app.web.api import WebApi
from app.web.api.base import make_py_call_handler

ROOT_DIR = Path(__file__).resolve().parent.parent


class QuietStaticHandler(SimpleHTTPRequestHandler):
    """Static handler serving built ui/dist assets cleanly."""

    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".wasm": "application/wasm",
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
    }

    def log_message(self, format: str, *args: Any) -> None:
        _ = (format, args)


def _launch_browser(pw: Any) -> Any:
    if sys.platform == "win32":
        local_app = os.environ.get("LOCALAPPDATA", "")
        if local_app:
            ms_cache = Path(local_app) / "ms-playwright"
            if ms_cache.is_dir():
                candidates = sorted(
                    ms_cache.glob("chromium_headless_shell-*/chrome-headless-shell-win64/chrome-headless-shell.exe"),
                    reverse=True,
                )
                for cand in candidates:
                    if cand.is_file():
                        return pw.chromium.launch(headless=True, executable_path=str(cand))
    try:
        return pw.chromium.launch(headless=True)
    except RuntimeError:
        return pw.chromium.launch(channel="msedge", headless=True)


def capture_all(out_dir: Path, width: int = 1280, height: int = 800, theme: str = "dark") -> None:
    """Capture application showcase screenshots from ui/dist (or app/web fallback)."""
    os.environ["FOSS_SETTINGS_DIR"] = tempfile.mkdtemp(prefix="foss-shots-")
    out_resolved = out_dir.expanduser().resolve()
    out_resolved.mkdir(parents=True, exist_ok=True)
    api = WebApi()

    ui_dist = ROOT_DIR / "ui" / "dist"
    web_root = ui_dist if (ui_dist / "index.html").is_file() else (ROOT_DIR / "app" / "web")
    handler = partial(QuietStaticHandler, directory=str(web_root))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = int(server.server_address[1])
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    try:
        with sync_playwright() as pw:
            browser = _launch_browser(pw)
            page = browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=1)
            page.expose_function("__py_call", make_py_call_handler(api))
            page.add_init_script(
                "window.pywebview = { api: new Proxy({}, { get: (t, name) => (...args) => window.__py_call(String(name), JSON.stringify(args)).then(JSON.parse) }) };"
            )
            page.goto(f"http://127.0.0.1:{port}/index.html", wait_until="networkidle")
            page.wait_for_selector('[data-testid="home.view"], .app', timeout=15000)
            page.evaluate(
                "t => { document.documentElement.setAttribute('data-foss-theme', t); document.documentElement.setAttribute('data-theme', t === 'light' ? 'light' : 'dark'); }",
                theme,
            )
            time.sleep(0.5)

            views = [
                ("hero.png", None, '[data-testid="home.view"]'),
                ("01_home_hub.png", None, '[data-testid="home.view"]'),
                ("02_pdf_studio.png", "window.FOSS.router.open('pdf')", '[data-testid="workspace.pdf"]'),
                ("03_3d_viewer.png", "window.FOSS.router.open('model3d')", '[data-testid="workspace.model3d"]'),
                ("05_data_studio.png", "window.FOSS.router.open('data')", '[data-testid="workspace.data"]'),
            ]
            for filename, js_expr, wait_sel in views:
                if js_expr:
                    page.evaluate(js_expr)
                    page.wait_for_selector(wait_sel, timeout=10000)
                    time.sleep(0.4)
                page.screenshot(path=str(out_resolved / filename), full_page=False)
                sys.stdout.write(f"Captured {filename}\n")

            page.click('[data-testid="topbar.theme_btn"]')
            page.evaluate("window.FOSS.router.open('archive')")
            page.wait_for_selector('[data-testid="workspace.archive"]', timeout=10000)
            time.sleep(0.4)
            page.screenshot(path=str(out_resolved / "04_light_archive.png"), full_page=False)
            sys.stdout.write("Captured 04_light_archive.png\n")

            page.click('[data-testid="topbar.settings_btn"]')
            page.wait_for_selector('[data-testid="settings.theme.dark"]', timeout=10000)
            page.click('[data-testid="settings.theme.dark"]')
            page.set_viewport_size({"width": 360, "height": 780})
            page.evaluate("window.FOSS.router.open('home');")
            page.wait_for_selector('[data-testid="home.view"]', timeout=10000)
            time.sleep(0.4)
            page.screenshot(path=str(out_resolved / "06_mobile_360px.png"), full_page=False)
            sys.stdout.write("Captured 06_mobile_360px.png\n")
            browser.close()
    finally:
        server.shutdown()
        server.server_close()


def main() -> int:
    parser = argparse.ArgumentParser(description="Capture FOSSEverything desktop screenshots.")
    parser.add_argument("--out-dir", type=Path, default=ROOT_DIR / "assets" / "screenshots")
    parser.add_argument("--width", type=int, default=1280)
    parser.add_argument("--height", type=int, default=800)
    parser.add_argument("--theme", default="dark")
    args = parser.parse_args()
    capture_all(args.out_dir, width=args.width, height=args.height, theme=args.theme)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
