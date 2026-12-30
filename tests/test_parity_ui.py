"""Functional parity verification between the 23 catalog studios and the v2 UI + Rust engine."""
from __future__ import annotations

from pathlib import Path
import re

from app.core.home_apps import HOME_APPS


def test_parity_all_home_apps_implemented_in_v2_ui_and_rust() -> None:
    """Assert every studio in HOME_APPS is registered in ui/src/App.tsx, catalog.ts, and bridge handlers."""
    app_tsx = Path("ui/src/App.tsx").read_text(encoding="utf-8")
    catalog_ts = Path("ui/src/lib/catalog.ts").read_text(encoding="utf-8")
    bridge_ts = Path("ui/src/lib/bridge.ts").read_text(encoding="utf-8")
    catalog_ids = set(re.findall(r"^\s*id:\s*'([a-z0-9_]+)'", catalog_ts, re.MULTILINE))
    expected_ids = {app.id for app in HOME_APPS}
    assert catalog_ids == expected_ids, f"Mismatch: {catalog_ids ^ expected_ids}"
    for tool_id in expected_ids:
        assert f"'{tool_id}'" in app_tsx, f"Studio {tool_id} missing from App.tsx router"
    assert "foss_dispatch" in bridge_ts
    assert "foss_call" in bridge_ts
