import importlib
from pathlib import Path
from typing import Any

import pytest

from tests.ui.harness import QUICK, VIEWPORTS, calc_filter_findings, calc_load_allowlist, capture, make_page


def calc_get_scenarios() -> list[tuple[str, str, Any]]:
    # Discover available tool scenarios from scenarios directory.
    scenarios: list[tuple[str, str, Any]] = []
    scenarios_dir = Path(__file__).parent / "scenarios"
    if not scenarios_dir.exists():
        return scenarios
    for p in scenarios_dir.glob("*.py"):
        if p.stem.startswith("_") or p.stem.startswith("test_"):
            continue
        tool_id = p.stem
        mod = importlib.import_module(f"tests.ui.scenarios.{tool_id}")
        tool_scenarios = getattr(mod, "SCENARIOS", [])
        for name, fn in tool_scenarios:
            scenarios.append((tool_id, name, fn))
    return scenarios


DISCOVERED_SCENARIOS = calc_get_scenarios()


def calc_scenario_audit_errors(
    browser: Any,
    api: Any,
    fixtures: dict[str, str],
    run_dir: Path,
    records: list[dict[str, Any]],
    vp_id: str,
    theme: str,
    tool_id: str,
    sc_name: str,
    sc_fn: Any,
) -> list[str]:
    # Execute UI scenario and return unallowed audit findings.
    if tool_id == "none":
        raise AssertionError("No UI scenarios discovered yet")
    if hasattr(api, "_dialog_answers"):
        api._dialog_answers.clear()
    vp = next(v for v in VIEWPORTS if v["id"] == vp_id)
    session = make_page(browser, api, vp, theme=theme, ui_scale=1.0)
    page = session["page"]
    allowlist = calc_load_allowlist()

    sc_fn(page, fixtures, api)
    rec = capture(session, tool_id, sc_name, "0", run_dir.name)
    records.append(rec)

    unallowed = calc_filter_findings(rec["findings"], tool_id, allowlist)
    errors: list[str] = []
    if unallowed:
        for err_item in unallowed:
            errors.append(f"[{vp_id}/{theme}] {tool_id}:{sc_name} -> [{err_item.get('id')}] {err_item.get('selector')}: {err_item.get('message')}")

    session["context"].close()
    return errors


@pytest.mark.parametrize("vp_id", QUICK)
@pytest.mark.parametrize("theme", ["dark", "light"])
@pytest.mark.parametrize("tool_id,sc_name,sc_fn", DISCOVERED_SCENARIOS, ids=[f"{t}-{n}" for t, n, _ in DISCOVERED_SCENARIOS] if DISCOVERED_SCENARIOS else ["none-none"])
def test_tool_scenarios(
    browser: Any,
    api: Any,
    fixtures: dict[str, str],
    run_dir: Path,
    records: list[dict[str, Any]],
    vp_id: str,
    theme: str,
    tool_id: str,
    sc_name: str,
    sc_fn: Any,
) -> None:
    # Execute UI scenario and verify visual and accessibility audit rules.
    errors = calc_scenario_audit_errors(browser, api, fixtures, run_dir, records, vp_id, theme, tool_id, sc_name, sc_fn)
    assert not errors, f"UI audit errors in {tool_id}:{sc_name} ({len(errors)}):\n" + "\n".join(errors[:20])


FULL_VIEWPORTS = [v["id"] for v in VIEWPORTS]


@pytest.mark.ui_full
@pytest.mark.parametrize("vp_id", FULL_VIEWPORTS)
@pytest.mark.parametrize("theme", ["dark", "light"])
@pytest.mark.parametrize("tool_id,sc_name,sc_fn", DISCOVERED_SCENARIOS, ids=[f"{t}-{n}" for t, n, _ in DISCOVERED_SCENARIOS] if DISCOVERED_SCENARIOS else ["none-none"])
def test_tool_scenarios_full(
    browser: Any,
    api: Any,
    fixtures: dict[str, str],
    run_dir: Path,
    records: list[dict[str, Any]],
    vp_id: str,
    theme: str,
    tool_id: str,
    sc_name: str,
    sc_fn: Any,
) -> None:
    # Execute full matrix tool scenarios across all viewports.
    errors = calc_scenario_audit_errors(browser, api, fixtures, run_dir, records, vp_id, theme, tool_id, sc_name, sc_fn)
    assert not errors, f"UI audit errors in {tool_id}:{sc_name} ({len(errors)}):\n" + "\n".join(errors[:20])
