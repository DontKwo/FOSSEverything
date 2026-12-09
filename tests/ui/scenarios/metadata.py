from pathlib import Path
from typing import Any, Callable
from playwright.sync_api import Page, expect

from tests.ui.scenarios._helpers import clear_overlays as calc_clear_overlays


def scenario_loaded(page: Page, fixtures: dict[str, str], api: Any) -> None:
    # Open Metadata tool and verify empty initial state and warning banner.
    page.evaluate("window.FOSS.router.open('metadata', 'main')")
    disp = page.locator("[data-testid='metadata-file-display']")
    expect(disp).to_have_text("No file selected")
    banner = page.locator("[data-testid='metadata-warning-banner']")
    expect(banner).to_be_visible()
    calc_clear_overlays(page)


def scenario_result(page: Page, fixtures: dict[str, str], api: Any) -> None:
    # Load sample image fixture and verify metadata table population (no duplicate left-panel table).
    sample_file = fixtures.get("sample.png", "sample.png")
    api._dialog_answers.append([sample_file])
    page.evaluate("window.FOSS.router.open('metadata', 'main')")
    page.click("[data-testid='metadata-choose-file']")
    page.wait_for_timeout(250)
    meta_table = page.locator("[data-testid='metadata-table']")
    expect(meta_table).not_to_have_text("")
    assert page.locator("[data-testid='metadata-diff-table']").count() == 0
    calc_clear_overlays(page)


def scenario_error(page: Page, fixtures: dict[str, str], api: Any) -> None:
    # Attempt saving edits without loaded file to assert no error crash.
    page.evaluate("window.FOSS.router.open('metadata', 'main')")
    page.click("[data-testid='metadata-save-btn']")
    status = page.locator("[data-testid='metadata-status']")
    expect(status).to_have_text("Ready")
    calc_clear_overlays(page)


def scenario_strip(page: Page, fixtures: dict[str, str], api: Any) -> None:
    # Strip metadata from sample image and verify result card.
    sample_file = fixtures.get("sample.png", "sample.png")
    api._dialog_answers.append(sample_file)
    page.evaluate("window.FOSS.router.open('metadata', 'main')")
    page.click("[data-testid='metadata-choose-file']")
    page.wait_for_timeout(250)
    api._dialog_answers.append(str(Path(sample_file).with_name("clean_out.png")))
    expect(page.locator("[data-testid='metadata-backup-toggle-input']")).not_to_be_checked()
    page.click("[data-testid='metadata-strip-btn']")
    page.wait_for_timeout(250)
    res_card = page.locator("[data-testid='metadata-result']")
    expect(res_card).to_be_visible()
    calc_clear_overlays(page)


SCENARIOS: list[tuple[str, Callable[[Page, dict[str, str], Any], None]]] = [
    ("loaded", scenario_loaded),
    ("result", scenario_result),
    ("error", scenario_error),
    ("strip", scenario_strip),
]
