from typing import Any
from playwright.sync_api import Page
from tests.ui.scenarios.network_monitor import scenario_apps, scenario_history, scenario_live, scenario_stats


def test_network_monitor_walkthrough(
    page: Page, fixtures: dict[str, str], api: Any
) -> None:
    # Execute network_monitor scenarios in sequence for complete walkthrough.
    scenario_live(page, fixtures, api)
    scenario_history(page, fixtures, api)
    scenario_stats(page, fixtures, api)
    scenario_apps(page, fixtures, api)
    assert page.locator("#view-root > *").count() > 0
