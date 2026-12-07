from typing import Any, Callable
from playwright.sync_api import Page, expect
from tests.ui.harness import calc_clear_overlays


def scenario_background(page: Page, fixtures: dict[str, str], api: Any) -> None:
    # Verify AI background removal workspace and model selection.
    sample = fixtures.get("sample.png", "sample.png")
    api._dialog_answers.append(sample)

    page.evaluate("window.FOSS.router.open('images', 'background')")
    page.click("[data-testid='images-bg-picker-browse']")
    page.wait_for_timeout(200)

    expect(page.locator("[data-testid='images-bg-model-select']")).to_be_visible()
    expect(page.locator("[data-testid='images-bg-status']")).to_contain_text("Selected: sample.png")
    expect(page.locator("[data-testid='images-defaults-btn']")).to_be_visible()
    expect(page.locator("[data-testid='images-bg-model-badge']")).not_to_have_text("Checking...")
    expect(page.locator("[data-testid='images-bg-model-select']")).to_have_value("u2net")
    calc_clear_overlays(page)


SCENARIOS: list[tuple[str, Callable[[Page, dict[str, str], Any], None]]] = [
    ("background", scenario_background),
]
