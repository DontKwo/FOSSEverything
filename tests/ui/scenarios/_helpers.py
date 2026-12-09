"""Shared helpers for Playwright UI scenario modules."""
from __future__ import annotations

from playwright.sync_api import Page


def clear_overlays(page: Page) -> None:
    """Clear floating tooltips/toasts and reset scroll containers to the top."""
    try:
        page.mouse.move(0, 0)
    except Exception:
        page.wait_for_timeout(0)
    page.evaluate(
        "if (window.FOSS && window.FOSS.tooltips) window.FOSS.tooltips.hide(); "
        "var tooltipHost = document.getElementById('tooltip-host'); "
        "if (tooltipHost) tooltipHost.replaceChildren(); "
        "var toastHost = document.getElementById('toast-host'); "
        "if (toastHost) toastHost.replaceChildren(); "
        "document.querySelectorAll('.tool-panel-container, #view-root, .workbench, .page, .scroll-main')"
        ".forEach(function (node) { node.scrollTop = 0; node.scrollLeft = 0; });"
    )
