"""Playwright UI regression tests for new tools, unified batching, updater UI, and top-setup layout."""
from __future__ import annotations

from pathlib import Path
import time
from typing import Any

from playwright.sync_api import Page, expect

import app.system.updater as sys_updater

FIXTURES_DIR = Path("tests/ui/_fixtures")


def test_svg_converter_top_setup_and_vectorization(page: Page, api: Any) -> None:
    """SVG Vectorizer places setup above the stage and vectorizes sample PNGs cleanly."""
    api._dialog_answers.clear()
    sample = str(FIXTURES_DIR / "sample.png")
    api._dialog_answers.append([sample])

    page.evaluate("window.FOSS.router.open('svg_converter', 'main')")
    setup_panel = page.locator("[data-testid='svg_converter-setup-panel']")
    stage = page.locator("[data-testid='svg_converter-stage']")
    expect(setup_panel).to_be_visible()
    expect(stage).to_be_visible()

    setup_box = setup_panel.bounding_box()
    stage_box = stage.bounding_box()
    assert setup_box and stage_box
    assert setup_box["y"] + setup_box["height"] <= stage_box["y"] + 6

    page.click("[data-testid='svg_converter-add-btn']")
    expect(page.locator("[data-testid='svg_converter-copy-btn']")).to_be_enabled(timeout=10000)
    assert "<svg" in page.locator("[data-testid='svg_converter-stage']").inner_html().lower()


def test_data_brokers_tabs_and_top_setup(page: Page, api: Any) -> None:
    """Data Broker Remover renders profile, broker database, and letters tabs without errors."""
    page.evaluate("window.FOSS.router.open('data_brokers', 'profile')")
    assert page.locator("[data-testid='data_brokers-setup-panel']").is_visible()
    expect(page.locator("[data-testid='data_brokers-law-summary']")).to_contain_text("Law")

    page.evaluate("window.FOSS.router.open('data_brokers', 'brokers')")
    assert page.locator("[data-testid='data_brokers-brokers-table']").is_visible()

    page.evaluate("window.FOSS.router.open('data_brokers', 'letters')")
    assert page.locator("[data-testid='data_brokers-generate-btn']").is_visible()


def test_settings_horizontal_nav_and_updater_ui(page: Page, api: Any) -> None:
    """Settings uses top horizontal tabs and Updates & About validates custom install paths."""
    page.evaluate("window.FOSS.router.open('settings', 'about')")
    tabs_nav = page.locator("[data-testid='settings-nav-tabs']")
    content_panel = page.locator("[data-testid='settings-content-panel']")
    expect(tabs_nav).to_be_visible()
    expect(content_panel).to_be_visible()

    t_box = tabs_nav.bounding_box()
    c_box = content_panel.bounding_box()
    assert t_box and c_box
    assert t_box["y"] + t_box["height"] <= c_box["y"] + 6

    expect(page.locator("[data-testid='settings-updater-path']")).to_be_visible()
    expect(page.locator("[data-testid='settings-updater-validation']")).not_to_have_text("Checking...")
    page.fill("[data-testid='settings-updater-path']", "nonexistent_foss_install_check")
    page.wait_for_timeout(150)
    expect(page.locator("[data-testid='settings-updater-validation']")).to_contain_text("Not detected")


def test_converter_and_compressor_hide_output_folder_on_single_file(page: Page, api: Any) -> None:
    """Single-file workflows hide the batch output folder row until >=2 files are added."""
    s1 = str(FIXTURES_DIR / "sample.png")
    s2 = str(FIXTURES_DIR / "sample2.png")

    api._dialog_answers.clear()
    api._dialog_answers.append([s1])
    page.evaluate("window.FOSS.router.open('converter', 'single')")
    page.click("[data-testid='converter-choose-file']")
    page.wait_for_timeout(200)
    assert not page.locator("[data-testid='converter-outdir-row']").is_visible()

    api._dialog_answers.append([s2])
    page.click("[data-testid='converter-choose-file']")
    page.wait_for_timeout(200)
    assert page.locator("[data-testid='converter-outdir-row']").is_visible()
    assert page.locator("[data-testid='converter-naming-scheme']").is_visible()

    api._dialog_answers.clear()
    api._dialog_answers.append([s1])
    page.evaluate("window.FOSS.router.open('compressor', 'main')")
    page.click("[data-testid='compressor-choose-file']")
    page.wait_for_timeout(200)
    assert not page.locator("[data-testid='compressor-outdir-row']").is_visible()

    api._dialog_answers.append([s2])
    page.click("[data-testid='compressor-choose-file']")
    page.wait_for_timeout(200)
    assert page.locator("[data-testid='compressor-outdir-row']").is_visible()
    assert page.locator("[data-testid='compressor-naming-scheme']").is_visible()


def test_topbar_minimize_restore_and_stage_proportions(page: Page, api: Any) -> None:
    """Top bar minimizes without hiding main view, restores cleanly, and keeps setup compact."""
    page.evaluate("window.FOSS.router.open('converter', 'single')")
    page.wait_for_timeout(150)

    setup_box = page.locator("[data-testid='converter-setup-panel']").bounding_box()
    view_box = page.locator("#view-root").bounding_box()
    assert setup_box and view_box
    assert setup_box["height"] < view_box["height"] * 0.45

    page.click("[data-testid='topbar-minimize-btn']")
    page.wait_for_timeout(150)
    assert not page.locator(".topbar").is_visible()
    assert page.locator("[data-testid='topbar-restore-btn']").is_visible()
    minimized_view = page.locator("#view-root").bounding_box()
    assert minimized_view and minimized_view["height"] > view_box["height"]

    page.click("[data-testid='topbar-restore-btn']")
    page.wait_for_timeout(150)
    assert page.locator(".topbar").is_visible()


def test_model3d_live_controls_watertight_clear_and_cut_edit(page: Page, api: Any) -> None:
    """3D Model Studio auto-updates size/simplify, offers Clear/Watertight/Edit plane buttons."""
    cube_stl = str(FIXTURES_DIR / "cube.stl")
    api._dialog_answers.clear()
    api._dialog_answers.append([cube_stl])

    page.evaluate("window.FOSS.router.open('model3d', 'inspector')")
    page.click("[data-testid='model3d-open-btn']")
    page.wait_for_timeout(300)

    # Simplify defaults to 100% and shows live face estimate
    expect(page.locator("[data-testid='model3d-simplify-ratio']")).to_have_value("100")
    expect(page.locator("[data-testid='model3d-simplify-est']")).to_contain_text("100%")

    # Typing scale updates Size display live without clicking Apply Scale
    orig_size = page.locator("[data-testid='model3d-bbox-lwh']").inner_text()
    page.fill("[data-testid='model3d-scale-factor']", "2.0")
    page.wait_for_timeout(300)
    scaled_size = page.locator("[data-testid='model3d-bbox-lwh']").inner_text()
    assert scaled_size != orig_size
    assert "scaled" in scaled_size

    # Clear measurement points button and Make Watertight button exist and work
    page.click("[data-testid='model3d-measure-btn']")
    page.wait_for_timeout(200)
    page.click("[data-testid='model3d-clear-measure-btn']")
    expect(page.locator("[data-testid='model3d-distance-value']")).to_have_text("--")
    expect(page.locator("[data-testid='model3d-watertight-btn']")).to_be_visible()

    # Cut plane list renders structured Edit button
    page.evaluate("window.FOSS.router.open('model3d', 'cut')")
    expect(page.locator("[data-testid='model3d-edit-plane-btn-0']")).to_be_visible()
    expect(page.locator("[data-testid='model3d-edit-plane-btn-0']")).to_contain_text("Edit")


def test_palette_image_zoom_and_svg_auto_settings(page: Page, api: Any) -> None:
    """Palette tab supports image zoom controls and SVG Converter defaults to Auto Settings."""
    sample = str(FIXTURES_DIR / "sample.png")
    api._dialog_answers.clear()
    api._dialog_answers.append([sample])

    page.evaluate("window.FOSS.router.open('palette', 'main')")
    page.click("[data-testid='palette-file-picker-browse']")
    page.wait_for_timeout(350)
    expect(page.locator("[data-testid='palette-zoom-label']")).to_have_text("Fit")
    page.click("[data-testid='palette-zoom-in-btn']")
    assert page.locator("[data-testid='palette-zoom-label']").inner_text() == "125%"
    page.click("[data-testid='palette-zoom-100-btn']")
    assert page.locator("[data-testid='palette-zoom-label']").inner_text() == "100%"
    page.click("[data-testid='palette-zoom-fit-btn']")
    assert page.locator("[data-testid='palette-zoom-label']").inner_text() == "Fit"

    page.evaluate("window.FOSS.router.open('svg_converter', 'main')")
    assert page.locator("[data-testid='svg_converter-auto-check']").is_checked()
    assert page.locator("[data-testid='svg_converter-advanced-toggle']").is_visible()


def test_settings_updater_download_progress_and_updates_route(page: Page, api: Any, tmp_path: Path, monkeypatch: Any) -> None:
    """Checking and clicking Download & Install Update animates progress without JS errors and supports cancel/updates route."""
    page_errors: list[str] = []
    page.on("pageerror", lambda err: page_errors.append(str(err)))

    exe_dir = tmp_path / "InstalledApp"
    exe_dir.mkdir()
    (exe_dir / "FOSSEverything.exe").write_bytes(b"MZ")
    (exe_dir / "app_version.txt").write_text("0.1.48\n", encoding="utf-8")

    monkeypatch.setattr(
        sys_updater,
        "check_for_updates",
        lambda **_kw: {
            "current_version": "0.1.48",
            "latest_version": "9.9.9",
            "update_available": True,
            "is_different": True,
            "release_url": "https://github.com/DontKwo/FOSSEverything/releases/tag/v9.9.9",
            "release_notes": "Bug fixes.",
            "asset_name": "FOSSEverything-Windows-Installer.exe",
            "asset_url": "https://github.com/DontKwo/FOSSEverything/releases/download/v9.9.9/FOSSEverything-Windows-Installer.exe",
            "download_url": "https://github.com/DontKwo/FOSSEverything/releases/download/v9.9.9/FOSSEverything-Windows-Installer.exe",
            "expected_sha256": "a" * 64,
            "can_auto_install": True,
        },
    )

    def fake_apply_update(target_dir: str, asset_url: str = "", expected_sha256: str = "", progress_cb: Any = None, cancel_check: Any = None) -> dict[str, Any]:
        if progress_cb:
            progress_cb(35, "Downloading update (35%)...")
        time.sleep(0.15)
        if cancel_check and cancel_check():
            raise RuntimeError("Update download cancelled.")
        if progress_cb:
            progress_cb(85, "Downloading update (85%)...")
        time.sleep(0.15)
        return {
            "method": "inno_exe",
            "target_dir": target_dir,
            "launched": True,
            "will_restart": False,
        }

    monkeypatch.setattr(sys_updater, "apply_update", fake_apply_update)

    # Opening 'updates' route directly must not crash with missing renderUpdates.
    page.evaluate("window.FOSS.router.open('settings', 'updates')")
    page.wait_for_timeout(150)
    assert not page_errors, f"Unexpected page errors on settings/updates: {page_errors}"

    page.fill("[data-testid='settings-updater-path']", str(exe_dir))
    page.wait_for_timeout(200)
    expect(page.locator("[data-testid='settings-updater-validation']")).to_contain_text("Valid exe")

    page.click("[data-testid='settings-updater-check']")
    expect(page.locator("[data-testid='settings-updater-status']")).to_contain_text("Update available: v9.9.9")
    expect(page.locator("[data-testid='settings-updater-apply']")).to_be_enabled()

    page.click("[data-testid='settings-updater-apply']")
    expect(page.locator("[data-testid='settings-updater-progress']")).to_be_visible()
    expect(page.locator("[data-testid='settings-updater-status']")).to_contain_text("Installer launched", timeout=5000)
    assert not page_errors, f"Unexpected JS errors during update download: {page_errors}"

    # Verify Cancel during download settles cleanly and re-enables the button.
    def slow_apply_update(target_dir: str, asset_url: str = "", expected_sha256: str = "", progress_cb: Any = None, cancel_check: Any = None) -> dict[str, Any]:
        for _ in range(30):
            if cancel_check and cancel_check():
                raise RuntimeError("Update download cancelled.")
            if progress_cb:
                progress_cb(20, "Downloading update (20%)...")
            time.sleep(0.05)
        return {"method": "inno_exe", "target_dir": target_dir, "launched": True}

    monkeypatch.setattr(sys_updater, "apply_update", slow_apply_update)
    page.click("[data-testid='settings-updater-apply']")
    expect(page.locator("[data-testid='settings-updater-progress']")).to_be_visible()
    page.click("[data-testid='settings-updater-progress-cancel']")
    expect(page.locator("[data-testid='settings-updater-status']")).to_contain_text("Update download cancelled", timeout=5000)
    expect(page.locator("[data-testid='settings-updater-apply']")).to_be_enabled()
    assert not page_errors, f"Unexpected JS errors during cancel: {page_errors}"

