from pathlib import Path
from typing import Any, Callable
from playwright.sync_api import Page, expect
from tests.ui.harness import calc_clear_overlays


def scenario_loaded(page: Page, fixtures: dict[str, str], api: Any) -> None:
    # Open Image Layers Studio and verify freeform Canva-style canvas state (no grid collage controls).
    page.evaluate("window.FOSS.router.open('collage', 'main')")
    status = page.locator("[data-testid='collage-status']")
    expect(status).to_have_text("Ready")
    expect(page.locator("[data-testid='collage-freeform-canvas']")).to_be_visible()
    expect(page.locator("[data-testid='collage-columns-select']")).to_have_count(0)
    expect(page.locator("[data-testid='collage-preset-select']")).to_have_count(0)
    lst = page.locator("[data-testid='collage-images-list']")
    expect(lst).to_contain_text("No layers yet")
    calc_clear_overlays(page)


def scenario_result(page: Page, fixtures: dict[str, str], api: Any) -> None:
    # Import image layers onto freeform canvas, reorder forward/back, and export flat PNG.
    s1 = fixtures.get("sample.png", "sample.png")
    s2 = fixtures.get("sample2.png", "sample2.png")
    api._dialog_answers.append([s1, s2])
    api._dialog_answers.append(str(Path(s1).parent / "out_composition.png"))
    page.evaluate("window.FOSS.router.open('collage', 'main')")
    page.click("[data-testid='collage-add-images']")
    page.wait_for_timeout(300)

    expect(page.locator("[data-testid='collage-layers-list']")).to_contain_text("sample")
    page.click("[data-testid='collage-send-back-btn']")
    page.click("[data-testid='collage-bring-front-btn']")

    page.click("[data-testid='collage-save-btn']")
    page.wait_for_timeout(300)
    expect(page.locator("[data-testid='collage-result']")).to_be_visible()
    calc_clear_overlays(page)


def scenario_error(page: Page, fixtures: dict[str, str], api: Any) -> None:
    # Click export without layers to trigger error banner.
    page.evaluate("window.FOSS.router.open('collage', 'main')")
    page.click("[data-testid='collage-save-btn']")
    page.wait_for_timeout(200)
    err = page.locator("[data-testid='collage-error-banner']")
    expect(err).to_be_visible()
    expect(err).to_contain_text("Import at least one image layer")
    calc_clear_overlays(page)


def scenario_freeform(page: Page, fixtures: dict[str, str], api: Any) -> None:
    # Import images, adjust transforms, and export layered PSD project.
    s1 = fixtures.get("sample.png", "sample.png")
    s2 = fixtures.get("sample2.png", "sample2.png")
    api._dialog_answers.append([s1, s2])
    api._dialog_answers.append(str(Path(s1).parent / "out_layers.psd"))
    page.evaluate("window.FOSS.router.open('collage', 'main')")
    expect(page.locator("[data-testid='collage-freeform-canvas']")).to_be_visible()

    page.click("[data-testid='collage-add-images']")
    page.wait_for_timeout(300)
    expect(page.locator("[data-testid='collage-layers-list']")).to_contain_text("sample")

    page.click("[data-testid='collage-export-kind-layered']")
    page.wait_for_timeout(200)
    expect(page.locator("[data-testid='collage-layered-format-select']")).to_be_visible()

    page.click("[data-testid='collage-export-layers-btn']")
    page.wait_for_timeout(300)
    expect(page.locator("[data-testid='collage-result']")).to_be_visible()
    calc_clear_overlays(page)


SCENARIOS: list[tuple[str, Callable[[Page, dict[str, str], Any], None]]] = [
    ("loaded", scenario_loaded),
    ("result", scenario_result),
    ("error", scenario_error),
    ("freeform", scenario_freeform),
]
