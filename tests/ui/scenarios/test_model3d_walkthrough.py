from pathlib import Path
from typing import Any

from playwright.sync_api import Page, expect


def test_model3d_walkthrough(page: Page, api: Any, tmp_path: Path) -> None:
    # Walkthrough of complete navigation, interaction, and rendering of model3d tool.
    fixtures_dir = Path("tests/ui/_fixtures")
    cube_stl = str(fixtures_dir / "cube.stl")

    # 1. Inspector
    api._dialog_answers.append(cube_stl)
    page.evaluate("window.FOSS.router.open('model3d', 'inspector')")
    page.click("[data-testid='model3d-open-btn']")
    page.wait_for_timeout(300)

    expect(page.locator("[data-testid='model3d-canvas']")).to_be_visible()
    expect(page.locator("[data-testid='model3d-info-card']")).to_be_visible()
    expect(page.locator("[data-testid='model3d-reset-view-btn']")).to_be_visible()
    expect(page.locator("[data-testid='model3d-tripod']")).to_be_visible()

    # Queue non-destructive Center Origin + Repair + Rotate + Scale + Simplify (no immediate save dialogs)
    page.click("[data-testid='model3d-center-origin-btn']")
    page.wait_for_timeout(200)
    page.click("[data-testid='model3d-repair-btn']")
    page.wait_for_timeout(200)
    page.fill("[data-testid='model3d-rot-x']", "45")
    page.click("[data-testid='model3d-apply-rotate-btn']")
    page.wait_for_timeout(200)
    page.fill("[data-testid='model3d-scale-factor']", "1.5")
    page.click("[data-testid='model3d-apply-scale-btn']")
    page.wait_for_timeout(200)
    page.click("[data-testid='model3d-simplify-btn']")
    page.wait_for_timeout(200)
    expect(page.locator("[data-testid='model3d-op-chip-0']")).to_be_visible()
    expect(page.locator("[data-testid='model3d-op-chip-4']")).to_be_visible()

    # Combined Save from Operations Queue
    out_combined = str(tmp_path / "out_combined.stl")
    api._dialog_answers.append(out_combined)
    page.click("[data-testid='model3d-ops-save-btn']")
    page.wait_for_timeout(300)
    expect(page.locator("[data-testid='model3d-save-result']")).to_be_visible()
    assert Path(out_combined).exists()

    # 3. Measure (Inspector tab)
    page.click("[data-testid='model3d-measure-btn']")
    page.wait_for_timeout(300)
    expect(page.locator("[data-testid='model3d-distance-display']")).to_be_visible()

    # 4. Cut (Euler angles & editable cut plane)
    out_dir = str(tmp_path)
    api._dialog_answers.append(cube_stl)
    api._dialog_answers.append(out_dir)

    page.evaluate("window.FOSS.router.open('model3d', 'cut')")
    page.click("[data-testid='model3d-open-btn']")
    page.wait_for_timeout(300)

    page.select_option("[data-testid='model3d-cut-orient-mode']", "angles")
    expect(page.locator("[data-testid='model3d-cut-roll']")).to_be_visible()
    expect(page.locator("[data-testid='model3d-cut-pitch']")).to_be_visible()
    expect(page.locator("[data-testid='model3d-cut-yaw']")).to_be_visible()
    page.fill("[data-testid='model3d-cut-roll']", "15")
    page.fill("[data-testid='model3d-cut-pitch']", "20")
    page.fill("[data-testid='model3d-cut-yaw']", "30")
    page.wait_for_timeout(150)

    page.click("[data-testid='model3d-cut-btn']")
    page.wait_for_timeout(300)
    expect(page.locator("[data-testid='model3d-cut-result']")).to_be_visible()

    # 5. Export
    out_stl = str(tmp_path / "out_exported.stl")
    api._dialog_answers.append(cube_stl)
    api._dialog_answers.append(out_stl)

    page.evaluate("window.FOSS.router.open('model3d', 'export')")
    page.click("[data-testid='model3d-open-btn']")
    page.wait_for_timeout(300)

    page.click("[data-testid='model3d-export-btn']")
    page.wait_for_timeout(300)
    expect(page.locator("[data-testid='model3d-canvas']")).to_be_visible()
    assert Path(out_stl).exists()
