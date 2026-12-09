"""Architectural tests enforcing top-setup/bottom-output layout and zero duplicate metadata tables."""
from __future__ import annotations

from pathlib import Path

JS_TOOLS_DIR = Path(__file__).resolve().parents[1] / "app" / "web" / "js" / "tools"
SETTINGS_JS = Path(__file__).resolve().parents[1] / "app" / "web" / "js" / "settings.js"

TOP_SETUP_TOOLS = (
    "archive.js",
    "collage.js",
    "compressor.js",
    "converter.js",
    "data_brokers.js",
    "images.js",
    "media.js",
    "metadata.js",
    "model3d.js",
    "ocr.js",
    "palette.js",
    "qr.js",
    "renamer.js",
    "svg_converter.js",
    "unit_converter.js",
)


def test_no_setup_sidebars_use_split_resizable_columns() -> None:
    """Converted tools and Settings must place setup controls on top instead of left split sidebars."""
    for name in TOP_SETUP_TOOLS:
        text = (JS_TOOLS_DIR / name).read_text(encoding="utf-8")
        assert "split resizable" not in text, f"{name} still contains a 'split resizable' container"
        assert "splitDivider(" not in text, f"{name} still constructs a splitDivider"

    settings_text = SETTINGS_JS.read_text(encoding="utf-8")
    assert "split resizable" not in settings_text
    assert "split-divider" not in settings_text


def test_metadata_tool_has_no_duplicate_summary_table() -> None:
    """Metadata Viewer must not duplicate the metadata table inside a left setup panel."""
    text = (JS_TOOLS_DIR / "metadata.js").read_text(encoding="utf-8")
    assert "metadata-diff-table" not in text
    assert "tool-setup-panel" in text
    assert "split resizable" not in text


def test_shell_topbar_minimizable_and_stage_scrollable_in_css() -> None:
    """Shell CSS must place scroll-main explicitly on row 2 and never clip output stages."""
    root = Path(__file__).resolve().parents[1] / "app" / "web"
    layout_css = (root / "css" / "layout.css").read_text(encoding="utf-8")
    assert ".app.topbar-minimized" in layout_css
    assert "grid-row: 2;" in layout_css
    assert ".tool-output-stage" in layout_css
    assert "overflow: visible;" in layout_css
    router_js = (root / "js" / "core" / "router.js").read_text(encoding="utf-8")
    assert "topbar-minimize-btn" in router_js
    assert "topbar-restore-btn" in router_js
    assert "workbench-header" in router_js
