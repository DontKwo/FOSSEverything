"""Playwright end-to-end verification tests for standalone browser/Android offline bridge."""
from __future__ import annotations

from pathlib import Path
from typing import Any

from playwright.sync_api import sync_playwright

from tests.ui.harness import launch_browser


def test_offline_bridge_runs_without_pywebview() -> None:
    """Assert standalone web/Android sessions resolve units, text, data, markdown, and desktop notice cleanly."""
    index_url = Path("app/web/index.html").resolve().as_uri()
    with sync_playwright() as p_ctx:
        browser = launch_browser(p_ctx)
        page = browser.new_page(viewport={"width": 390, "height": 844})
        errors: list[str] = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.goto(index_url, wait_until="load")
        page.wait_for_function("Boolean(window.FOSS && window.FOSS.offlineBridge)", timeout=5000)

        results: dict[str, Any] = page.evaluate(
            """async () => {
                const ping = await window.FOSS.api("ping", {});
                const tips = await window.FOSS.api("get_tooltips", {});
                const unit = await window.FOSS.api("units_convert", { value: 1000, from_unit: "m", to_unit: "km" });
                const txt = await window.FOSS.api("text_tools_case", { text: "foss studio", mode: "upper" });
                const formatted = await window.FOSS.api("data_format_code", { content: '{"a":1}', language: "json", indent: 2 });
                const md = await window.FOSS.api("markdown_to_html", { markdown: "# Hello World" });
                const db = await window.FOSS.api("data_brokers_summary", {});
                const m3d = await window.FOSS.api("model3d_measure", { p1: [0, 0, 0], p2: [3, 4, 0] });
                const nativeFallback = await window.FOSS.api("network_monitor_connections", {}, { silent: true });
                return { ping, tips, unit, txt, formatted, md, db, m3d, nativeFallback };
            }"""
        )
        browser.close()

    assert errors == []
    assert results["ping"]["ok"] is True
    assert results["tips"]["ok"] is True and len(results["tips"]["tooltips"]) > 50
    assert results["unit"]["ok"] is True
    assert results["unit"]["formatted"] == "1"
    assert results["txt"]["result"] == "FOSS STUDIO"
    assert results["formatted"]["ok"] is True
    assert '"a": 1' in results["formatted"]["result"]
    assert "<h1>Hello World</h1>" in results["md"]["html"]
    assert results["db"]["ok"] is True and len(results["db"]["jurisdictions"]) >= 20
    assert results["m3d"]["ok"] is True and results["m3d"]["distance"] == 5
    assert results["nativeFallback"]["ok"] is False
    assert "desktop runtime" in results["nativeFallback"]["error"]


def test_desktop_webview_waits_for_pywebviewready_on_startup() -> None:
    """When running under Windows WebView2 (chrome.webview), get_tooltips waits for pywebviewready cleanly."""
    index_url = Path("app/web/index.html").resolve().as_uri()
    with sync_playwright() as p_ctx:
        browser = launch_browser(p_ctx)
        context = browser.new_context(viewport={"width": 1024, "height": 768})
        page = context.new_page()
        page.add_init_script("window.chrome = window.chrome || {}; window.chrome.webview = {};")
        page.goto(index_url, wait_until="load")
        page.wait_for_timeout(180)
        page.evaluate(
            """() => {
                window.pywebview = {
                    api: {
                        ping: async () => ({ ok: true, pong: true }),
                        get_tooltips: async () => ({ ok: true, tooltips: { Home: "From Desktop" } }),
                        get_settings_all: async () => ({ ok: true, settings: {} }),
                        get_apps: async () => ({ ok: true, apps: [] }),
                        get_recents: async () => ({ ok: true, recent_files: [], recent_outputs: [] })
                    }
                };
                window.dispatchEvent(new Event("pywebviewready")); // # noqa: 48 (simulates native WebView2 bridge ready)
            }"""
        )
        res = page.evaluate("""async () => await window.FOSS.api("get_tooltips", {})""")
        toast_text = page.locator("#toast-host").inner_text()
        browser.close()

    assert res["ok"] is True
    assert res["tooltips"]["Home"] == "From Desktop"
    assert "requires the FOSSEverything desktop runtime" not in toast_text
