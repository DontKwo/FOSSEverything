"""Playwright end-to-end tests for shell topbar restore, collapse toggles, help tutorials, prefix warning, image pixel resize, HDF5 plotting, data brokers default, and zero sample prompts."""
from __future__ import annotations

from pathlib import Path
from typing import Any

import h5py
import numpy as np
from PIL import Image
from playwright.sync_api import Page, expect


def test_topbar_restore_handle_outside_sidebar(page: Page) -> None:
    """Minimizing topbar shows an in-place top restore handle outside the sidebar."""
    page.evaluate("window.FOSS.router.open('model3d', 'inspector')")
    page.click("[data-testid='topbar-minimize-btn']")
    page.wait_for_timeout(150)

    restore = page.locator("#topbar-restore-strip [data-testid='topbar-restore-btn']")
    expect(restore).to_be_visible()
    assert page.locator("#sidebar [data-testid='topbar-restore-btn']").count() == 0

    restore.click()
    page.wait_for_timeout(150)
    expect(page.locator("[data-testid='topbar-minimize-btn']")).to_be_visible()


def test_setup_collapse_and_tool_help_modal(page: Page) -> None:
    """Every tool can minimize/expand setup via the same button and open its ? guide popup."""
    for tool_id in ("model3d", "svg_converter", "images", "data", "unit_converter", "data_brokers"):
        page.evaluate(f"window.FOSS.router.open('{tool_id}')")
        page.wait_for_timeout(120)

        help_btn = page.locator(f"[data-testid='{tool_id}-help-btn']")
        expect(help_btn).to_be_visible()
        help_btn.click()
        modal = page.locator(f"[data-testid='{tool_id}-help-modal']")
        expect(modal).to_be_visible()
        expect(modal).to_contain_text("Why Use It")
        expect(modal).to_contain_text("How To Use It")
        expect(modal).to_contain_text("Key Features")
        page.click(f"[data-testid='{tool_id}-help-modal-confirm']")
        expect(modal).to_have_count(0)
        assert modal.count() == 0

        toggle_btn = page.locator(f"[data-testid='{tool_id}-setup-toggle-btn']")
        if toggle_btn.count() > 0 and toggle_btn.is_visible():
            toggle_btn.click()
            expect(toggle_btn).to_have_attribute("aria-expanded", "false")
            assert toggle_btn.get_attribute("aria-expanded") == "false"
            toggle_btn.click()
            expect(toggle_btn).to_have_attribute("aria-expanded", "true")
            assert toggle_btn.get_attribute("aria-expanded") == "true"


def test_unit_converter_prefix_warning_and_data_brokers_default(page: Page) -> None:
    """Unit converter warns on prefix + prefixed unit, and data brokers defaults to Another US state."""
    page.evaluate("window.FOSS.router.open('unit_converter', 'standard')")
    page.wait_for_timeout(200)
    page.select_option("[data-testid='unit_converter-prefix-select']", "1e3")
    page.select_option("[data-testid='unit_converter-from-unit-select']", "km")
    page.wait_for_timeout(150)
    warn = page.locator("[data-testid='unit_converter-prefix-warning']")
    expect(warn).to_be_visible()
    expect(warn).to_contain_text("double-check")
    assert warn.is_visible()

    page.select_option("[data-testid='unit_converter-prefix-select']", "1")
    page.wait_for_timeout(150)
    expect(warn).to_be_hidden()

    page.evaluate("window.FOSS.router.open('data_brokers', 'profile')")
    page.wait_for_timeout(200)
    place = page.locator("[data-testid='data_brokers-place-select']")
    expect(place).to_have_value("us_other")
    assert place.input_value() == "us_other"


def test_images_pixel_resize_and_hdf5_row_col_plot_and_no_samples(
    page: Page, api: Any, tmp_path: Path
) -> None:
    """Image pixel resize, HDF5 arbitrary row/col plot, and absence of sample prompts work cleanly."""
    # Verify zero sample prompts in tools
    for tool_id, tab_id in (
        ("pdf", "merge"),
        ("pdf", "split"),
        ("images", "background"),
        ("images", "transform"),
        ("model3d", "inspector"),
        ("data", "editor"),
        ("data", "structure"),
        ("resume", "personal"),
    ):
        page.evaluate(f"window.FOSS.router.open('{tool_id}', '{tab_id}')")
        page.wait_for_timeout(100)
        assert page.locator("[data-testid*='try-sample']").count() == 0
        assert page.locator("[data-testid='resume-sample-btn']").count() == 0

    # Image resize px test
    img_path = tmp_path / "photo.png"
    Image.new("RGBA", (120, 60), (20, 90, 200, 255)).save(img_path)
    api._dialog_answers.append(str(img_path))
    page.evaluate("window.FOSS.router.open('images', 'transform')")
    page.click("[data-testid='images-tf-picker-browse']")
    page.wait_for_timeout(200)

    w_inp = page.locator("[data-testid='images-resize-width']")
    h_inp = page.locator("[data-testid='images-resize-height']")
    w_inp.fill("240")
    expect(h_inp).to_have_value("120")
    page.uncheck("[data-testid='images-resize-lock-aspect']")
    h_inp.fill("180")
    page.click("[data-testid='images-resize-btn']")
    page.wait_for_timeout(250)
    expect(page.locator("[data-testid='images-tf-status']")).to_contain_text("240 x 180")

    # HDF5 row/column plotter test
    h5_path = tmp_path / "plot_test.h5"
    with h5py.File(h5_path, "w") as hf:
        hf.create_dataset("sensor/matrix", data=np.arange(10 * 5, dtype=np.float32).reshape(10, 5))
    api._dialog_answers.append(str(h5_path))
    page.evaluate("window.FOSS.router.open('data', 'structure')")
    page.click("[data-testid='data-structure-file-picker-browse']")
    page.wait_for_timeout(250)
    page.click("text=sensor")
    page.wait_for_timeout(200)
    page.click("text=matrix")
    page.wait_for_timeout(250)

    page.select_option("[data-testid='data-hdf5-plot-mode']", "row")
    page.fill("[data-testid='data-hdf5-plot-y']", "4")
    page.click("[data-testid='data-hdf5-plot-btn']")
    page.wait_for_timeout(250)
    expect(page.locator("[data-testid='data-hdf5-plot-info']")).to_contain_text("Row 4")


def test_user_reported_ux_fixes_verified_e2e(page: Page, api: Any) -> None:
    """Verify Data Brokers Texas dropdown, burner popup, no opt-in jargon, SVG notice, 3D loading overlay, and zero sidebar duplicates."""
    # 1. Sidebar zero duplicate nav items even with favorites + legacy layout
    page.evaluate(
        """() => {
            window.FOSS.store.set("favorites", ["pdf", "converter"]);
            window.FOSS.store.set("sidebar_layout", {
                version: 1,
                sections: [
                    { id: "sec_favorites", name: "Favorites", collapsed: false, items: [{ id: "pdf", visible: true }] },
                    { id: "sec_utilities", name: "Utilities", collapsed: false, items: [{ id: "converter", visible: true }, { id: "qr", visible: true }] },
                    { id: "sec_files", name: "Files & Storage", collapsed: false, items: [{ id: "converter", visible: true }] }
                ]
            });
            window.FOSS.router.renderSidebar();
        }"""
    )
    labels = page.evaluate(
        """() => Array.from(document.querySelectorAll('.sidebar .nav-item .nav-label')).map(el => el.textContent.trim())"""
    )
    assert len(labels) == len(set(labels)), f"Duplicate sidebar entries found: {labels}"

    # 2. Data Brokers Texas dropdown updates immediately without resetting & enforces burner confirmation popup
    page.evaluate("window.FOSS.router.open('data_brokers', 'profile')")
    page.wait_for_timeout(200)
    page.select_option("[data-testid='data_brokers-place-select']", "texas")
    expect(page.locator("[data-testid='data_brokers-place-select']")).to_have_value("texas")
    expect(page.locator("[data-testid='data_brokers-law-summary']")).to_contain_text("Texas")
    setup_text = page.locator("[data-testid='data_brokers-setup-panel']").inner_text().lower()
    assert "opt-in" not in setup_text
    assert "burner email" in setup_text

    page.fill("[data-testid='data_brokers-name-input']", "Sam Texas")
    page.fill("[data-testid='data_brokers-email-input']", "sam.burner@example.org")
    page.fill("[data-testid='data_brokers-email2-input']", "sam.real@example.com")
    page.click("[data-testid='data_brokers-save-profile-btn']")
    expect(page.locator("[data-testid='data_brokers-burner-modal']")).to_be_visible()
    expect(page.locator("[data-testid='data_brokers-burner-modal']")).to_contain_text("BURNER email")

    # 3. SVG Vectorizer WIP notice present
    page.evaluate("window.FOSS.router.open('svg_converter', 'main')")
    expect(page.locator("[data-testid='svg_converter-wip-banner']")).to_be_visible()
    expect(page.locator("[data-testid='svg_converter-wip-banner']")).to_contain_text("feature in progress")

    # 4. 3D Model Studio loading & freeze watchdog overlay attached
    page.evaluate("window.FOSS.router.open('model3d', 'inspector')")
    assert page.locator("[data-testid='model3d-loading-overlay']").count() == 1


def test_data_brokers_formats_multi_addresses_law_preview_and_3tabs(page: Page) -> None:
    """Verify non-blank legal text, working accordions, hover tooltips, format auto-normalization, multi-addresses, and 3 consolidated tabs."""
    page.evaluate("window.FOSS.router.open('data_brokers', 'profile')")
    page.wait_for_timeout(200)

    # 1. Exact Legal Text for Texas renders non-empty inside textarea (no blank value bug)
    page.select_option("[data-testid='data_brokers-place-select']", "texas")
    law_val = page.locator("[data-testid='data_brokers-law-preview']").input_value()
    assert "Texas Data Privacy and Security Act" in law_val
    assert "541.051" in law_val

    # 2. Preview & Credit Steps accordions toggle cleanly
    credit_acc = page.locator("[data-testid='data_brokers-credit-steps-accordion']")
    assert credit_acc.get_attribute("open") is None
    credit_acc.locator("summary").click()
    assert credit_acc.get_attribute("open") is not None

    disc_acc = page.locator("[data-testid='data_brokers-disclosure-accordion']")
    assert disc_acc.get_attribute("open") is not None

    # 3. Auto-format region ("Texas" -> "TX"), phone normalization, and dynamic hover tooltip
    region_in = page.locator("[data-testid='data_brokers-region-input']")
    region_in.fill("Texas")
    region_in.blur()
    expect(region_in).to_have_value("TX")
    assert "Current value: TX" in (region_in.get_attribute("title") or "")

    phone_in = page.locator("[data-testid='data_brokers-phones-input']")
    phone_in.fill("(202) 010-" + "0177")
    phone_in.blur()
    expect(phone_in).to_have_value("+1-202-010-" + "0177")
    expect(page.locator("[data-testid='data_brokers-include-phone']")).to_be_checked()

    # 4. Add multiple street addresses and confirm live disclosure updates
    page.fill("[data-testid='data_brokers-street-input']", "100 Congress Ave, Austin, TX 78701")
    page.click("[data-testid='data_brokers-add-street-btn']")
    second_addr = page.locator("[data-testid='data_brokers-street-input-1']")
    expect(second_addr).to_be_visible()
    second_addr.fill("200 Oak St, Dallas, TX 75201")
    disc_val = page.locator("[data-testid='data_brokers-disclosure-preview']").input_value()
    assert "100 Congress Ave" in disc_val
    assert "200 Oak St" in disc_val

    # 5. Consolidated 3 tabs + legacy alias routes work
    tab_btns = page.locator(".tabs [role='tab']")
    expect(tab_btns).to_have_count(3)
    page.evaluate("window.FOSS.router.open('data_brokers', 'forms')")
    expect(page.locator("[data-testid='data_brokers-forms-page']")).to_be_visible()
    expect(page.locator("[data-testid='data_brokers-brokers-table']")).to_be_visible()
    page.evaluate("window.FOSS.router.open('data_brokers', 'tracker')")
    expect(page.locator("[data-testid='data_brokers-generate-btn']")).to_be_visible()
    expect(page.locator("[data-testid='data_brokers-tracker-page']")).to_be_visible()


def test_single_tooltip_and_past_locations_and_no_vermont_default(page: Page) -> None:
    """Verify no duplicate native tooltip on hover, repeatable past countries/names/emails, and no Vermont label on us_other."""
    page.evaluate("window.FOSS.router.open('data_brokers', 'profile')")
    page.wait_for_timeout(250)

    # 1. Hovering input moves title into data-foss-title cleanly so only 1 tooltip can appear
    email_in = page.locator("[data-testid='data_brokers-email-input']")
    expect(email_in).to_be_visible()
    assert email_in.get_attribute("title")
    email_in.hover()
    page.wait_for_timeout(450)
    assert email_in.get_attribute("title") is None
    assert email_in.get_attribute("data-foss-title") is not None
    expect(page.locator("[role='tooltip']")).to_have_count(1)
    page.locator("[data-testid='data_brokers-autopilot-start-btn']").hover()
    page.wait_for_timeout(50)
    assert email_in.get_attribute("title") is not None

    # 2. Other US state does not display Vermont as home official registry or source
    page.select_option("[data-testid='data_brokers-place-select']", "us_other")
    summary_header_txt = page.locator("[data-testid='data_brokers-law-summary']").inner_text()
    visible_top_txt = summary_header_txt.split("Exact Legal Text")[0]
    assert "vermont" not in visible_top_txt.lower()

    # 3. Repeatable past locations (past country + state), names, emails, and inline phone error guard
    page.click("[data-testid='data_brokers-add-name-btn']")
    page.fill("[data-testid='data_brokers-name-input-1']", "Morgan Oldname")
    page.click("[data-testid='data_brokers-add-email-btn']")
    page.fill("[data-testid='data_brokers-email2-input-1']", "legacy.mail@example.org")
    page.click("[data-testid='data_brokers-add-location-btn']")
    page.fill("[data-testid='data_brokers-city-input-1']", "Toronto")
    page.fill("[data-testid='data_brokers-region-input-1']", "Ontario")
    page.locator("[data-testid='data_brokers-region-input-1']").blur()
    page.fill("[data-testid='data_brokers-country-input-1']", "Canada")
    page.locator("[data-testid='data_brokers-country-input-1']").blur()
    expect(page.locator("[data-testid='data_brokers-region-input-1']")).to_have_value("ON")
    expect(page.locator("[data-testid='data_brokers-country-input-1']")).to_have_value("CA")
    disc_txt = page.locator("[data-testid='data_brokers-disclosure-preview']").input_value()
    assert "Morgan Oldname" in disc_txt
    assert "legacy.mail@example.org" in disc_txt
    assert "Toronto, ON, CA" in disc_txt

    # Invalid phone rejects inline before saving
    ph_in = page.locator("[data-testid='data_brokers-phones-input']")
    ph_in.fill("not-a-phone")
    ph_in.blur()
    expect(page.locator("[data-testid='data_brokers-field-error']")).to_be_visible()

    # 4. Defaults & Smart disclosure: B2B + Erase Phones ON, Smart Street/DOB, clickable links in extra steps, no 'Drafts & Help' tab
    expect(page.locator("[data-testid='data_brokers-include-phone']")).to_be_checked()
    expect(page.locator("[data-testid='data_brokers-business-toggle']")).to_be_checked()
    expect(page.locator("[data-testid='data_brokers-street-mode']")).to_have_value("smart")
    expect(page.locator("[data-testid='data_brokers-dob-mode']")).to_have_value("smart")
    expect(page.locator("[data-testid='data_brokers-open-forms-runner-btn']")).to_be_visible()
    expect(page.locator("[data-testid='data_brokers-help-modal-btn']")).to_be_visible()

    tab_labels = page.locator(".tabs [role='tab']").all_inner_texts()
    assert not any("drafts" in t.lower() for t in tab_labels), f"Confusing tab label remained: {tab_labels}"

    credit_acc_2 = page.locator("[data-testid='data_brokers-credit-steps-accordion']")
    if credit_acc_2.get_attribute("open") is None:
        credit_acc_2.locator("summary").click()
    assert credit_acc_2.locator("a[href^='https://']").count() >= 3


