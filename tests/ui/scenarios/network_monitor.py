from typing import Any, Callable
from playwright.sync_api import Page, expect
from tests.ui.harness import calc_clear_overlays


def calc_open_tab_and_expect(page: Page, tab_id: str, testids: tuple[str, str]) -> None:
    # Open a network monitor tab and verify its two key controls are visible.
    page.evaluate(f"window.FOSS.router.open('network_monitor', '{tab_id}')")
    page.wait_for_timeout(300)

    for testid in testids:
        expect(page.locator(f"[data-testid='{testid}']")).to_be_visible()
    calc_clear_overlays(page)


def scenario_live(page: Page, fixtures: dict[str, str], api: Any) -> None:
    # Query live connections and verify refresh and table host.
    calc_open_tab_and_expect(page, "live", ("network_monitor-live-filter", "network_monitor-live-table-host"))


def scenario_history(page: Page, fixtures: dict[str, str], api: Any) -> None:
    # Search connection event history from SQLite database.
    calc_open_tab_and_expect(page, "history", ("network_monitor-history-proc-input", "network_monitor-history-table-host"))


def scenario_stats(page: Page, fixtures: dict[str, str], api: Any) -> None:
    # Query aggregated stats for top domains and processes.
    calc_open_tab_and_expect(page, "stats", ("network_monitor-refresh-stats-btn", "network_monitor-stats-grid"))


def scenario_apps(page: Page, fixtures: dict[str, str], api: Any) -> None:
    # Inspect per-app connection summary table.
    calc_open_tab_and_expect(page, "apps", ("network_monitor-apps-refresh-btn", "network_monitor-apps-table-host"))


def scenario_live_sort_and_mark(page: Page, fixtures: dict[str, str], api: Any) -> None:
    # Toggle column sort direction and verify mark known/unknown toolbar buttons.
    page.evaluate("window.FOSS.router.open('network_monitor', 'live')")
    page.wait_for_timeout(500)

    expect(page.locator("[data-testid='network_monitor-mark-known-btn']")).to_be_visible()
    expect(page.locator("[data-testid='network_monitor-mark-unknown-btn']")).to_be_visible()
    header = page.locator("[data-testid='network_monitor-sort-pid']")
    if header.count() == 0:
        calc_clear_overlays(page)
        return
    header.click(timeout=5000)
    expect(page.locator("[data-testid='network_monitor-sort-pid']")).to_have_attribute("aria-sort", "ascending")
    page.locator("[data-testid='network_monitor-sort-pid']").click(timeout=5000)
    expect(page.locator("[data-testid='network_monitor-sort-pid']")).to_have_attribute("aria-sort", "descending")

    rows = page.locator("[data-testid='network_monitor-live-row']").filter(
        has=page.locator("[data-testid='network_monitor-dest-badge']")
    )
    if rows.count() > 0:
        rows.first.click(position={"x": 10, "y": 10})
        expect(page.locator("[data-testid='network_monitor-live-row'].nm-row-selected").first).to_be_visible()
        page.evaluate("document.querySelectorAll('#view-root, #view-root *').forEach(function (e) { e.scrollTop = 0; })")
    calc_clear_overlays(page)


SCENARIOS: list[tuple[str, Callable[[Page, dict[str, str], Any], None]]] = [
    ("live", scenario_live),
    ("live_sort_and_mark", scenario_live_sort_and_mark),
    ("history", scenario_history),
    ("stats", scenario_stats),
    ("apps", scenario_apps),
]

