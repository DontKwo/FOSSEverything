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
                const unit = await window.FOSS.api("units_convert", { value: 1000, from_unit: "m", to_unit: "km" });
                const txt = await window.FOSS.api("text_tools_case", { text: "foss studio", mode: "upper" });
                const formatted = await window.FOSS.api("data_format_code", { content: '{"a":1}', language: "json", indent: 2 });
                const md = await window.FOSS.api("markdown_to_html", { markdown: "# Hello World" });
                const nativeFallback = await window.FOSS.api("network_monitor_connections", {}, { silent: true });
                return { ping, unit, txt, formatted, md, nativeFallback };
            }"""
        )
        browser.close()

    assert errors == []
    assert results["ping"]["ok"] is True
    assert results["unit"]["ok"] is True
    assert results["unit"]["formatted"] == "1"
    assert results["txt"]["result"] == "FOSS STUDIO"
    assert results["formatted"]["ok"] is True
    assert '"a": 1' in results["formatted"]["result"]
    assert "<h1>Hello World</h1>" in results["md"]["html"]
    assert results["nativeFallback"]["ok"] is False
    assert "desktop runtime" in results["nativeFallback"]["error"]
