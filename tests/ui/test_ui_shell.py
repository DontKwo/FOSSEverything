from pathlib import Path
from typing import Any

import pytest

from app.core.home_apps import HOME_APPS
from tests.ui.harness import QUICK, VIEWPORTS, calc_filter_findings, calc_load_allowlist, capture, make_page


def calc_shell_audit_errors(browser: Any, api: Any, run_dir: Path, records: list[dict[str, Any]], vp_id: str, theme: str) -> list[str]:
    # Capture shell views and states and return unallowed audit findings.
    vp = next(v for v in VIEWPORTS if v["id"] == vp_id)
    session = make_page(browser, api, vp, theme=theme, ui_scale=1.0)
    page = session["page"]
    allowlist = calc_load_allowlist()

    shell_states = [
        ("home", "default"),
        ("home", "empty-search"),
        ("palette", "open"),
        ("settings", "appearance"),
        ("settings", "privacy"),
        ("modal", "confirm"),
        ("sidebar", "rail"),
    ]

    errors: list[str] = []
    for view, state in shell_states:
        page.evaluate(f"window.FOSS.openState('{view}', '{state}')")
        rec = capture(session, view, state, "0", run_dir.name)
        records.append(rec)

        unallowed = calc_filter_findings(rec["findings"], view, allowlist)
        if unallowed:
            for err_item in unallowed:
                errors.append(f"[{vp_id}/{theme}] {view}:{state} -> [{err_item.get('id')}] {err_item.get('selector')}: {err_item.get('message')}")

    session["context"].close()
    return errors


@pytest.mark.parametrize("vp_id", QUICK)
@pytest.mark.parametrize("theme", ["dark", "light"])
def test_shell_states(browser: Any, api: Any, run_dir: Path, records: list[dict[str, Any]], vp_id: str, theme: str) -> None:
    # Test shell views and states against automated visual and DOM audit.
    errors = calc_shell_audit_errors(browser, api, run_dir, records, vp_id, theme)
    assert not errors, f"Shell audit errors ({len(errors)}):\n" + "\n".join(errors[:20])


FULL_VIEWPORTS = [v["id"] for v in VIEWPORTS]


@pytest.mark.ui_full
@pytest.mark.parametrize("vp_id", FULL_VIEWPORTS)
@pytest.mark.parametrize("theme", ["dark", "light"])
def test_shell_states_full(
    browser: Any,
    api: Any,
    run_dir: Path,
    records: list[dict[str, Any]],
    vp_id: str,
    theme: str,
) -> None:
    # Test shell views and states across full viewport matrix.
    errors = calc_shell_audit_errors(browser, api, run_dir, records, vp_id, theme)
    assert not errors, f"Shell audit errors ({len(errors)}):\n" + "\n".join(errors[:20])


@pytest.mark.parametrize("vp_id", QUICK)
@pytest.mark.parametrize("theme", ["dark", "light"])
def test_home_hub_icon_tiles_and_network_badges(browser: Any, api: Any, vp_id: str, theme: str) -> None:
    # Verify home hub renders compact icon tiles, tool-count value line, and exact network badges.
    vp = next(v for v in VIEWPORTS if v["id"] == vp_id)
    session = make_page(browser, api, vp, theme=theme, ui_scale=1.0)
    page = session["page"]
    try:
        page.evaluate("window.FOSS.openState('home', 'default')")
        sub_text = page.locator('[data-testid="home-hero-sub"]').inner_text()
        assert sub_text.startswith(str(len(HOME_APPS)))
        badges = page.locator(".home-grid .tile-net-badge")
        assert badges.count() == 2
        assert page.locator('[data-testid="home-tile-net-sherlock"]').count() == 1
        assert page.locator('[data-testid="home-tile-net-playlist"]').count() == 1
        assert page.locator(".home-grid img").count() == 0
    finally:
        session["context"].close()


