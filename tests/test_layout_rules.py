"""Architectural tests enforcing clean v2 top-toolbar/panel layouts and zero duplicate tables."""
from __future__ import annotations

from pathlib import Path

UI_SRC = Path(__file__).resolve().parents[1] / "ui" / "src"


def test_no_setup_sidebars_use_split_resizable_columns() -> None:
    """Studios and modals must not rely on legacy fixed split-resizable chrome."""
    for tsx in UI_SRC.rglob("*.tsx"):
        text = tsx.read_text(encoding="utf-8")
        assert "split resizable" not in text, f"{tsx.name} still contains a 'split resizable' container"
        assert "splitDivider(" not in text, f"{tsx.name} still constructs a splitDivider"


def test_metadata_tool_has_no_duplicate_summary_table() -> None:
    """Metadata studio must render a single clean key/value table."""
    text = (UI_SRC / "studios" / "SecurityQrStudios.tsx").read_text(encoding="utf-8")
    assert "metadata-diff-table" not in text
    assert "foss-table" in text


def test_shell_topbar_minimizable_and_stage_scrollable_in_css() -> None:
    """Astryx themeTokens CSS must keep scrollable stage and focus scrim layers intact."""
    tokens_css = (UI_SRC / "astryx" / "themeTokens.css").read_text(encoding="utf-8")
    assert ".foss-topbar" in tokens_css
    assert ".foss-main-scroll" in tokens_css
    assert "overscroll-behavior: contain" in tokens_css
    assert ".ui-focus-scrim" in tokens_css
    app_tsx = (UI_SRC / "App.tsx").read_text(encoding="utf-8")
    assert "nav.customize" in app_tsx
    assert "main.toggle_theme" in app_tsx
