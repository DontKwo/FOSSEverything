"""Regression tests ensuring every file dialog filter parses cleanly under pywebview."""
from __future__ import annotations

import re
from pathlib import Path

from webview.util import parse_file_type

from app.web.api.base import _build_save_types, format_dialog_file_types

STUDIO_ROOT = Path(__file__).resolve().parents[1] / "ui" / "src" / "studios"
PICKER_ACCEPT_RE = re.compile(r'<StyledFilePicker[^>]*\baccept="([^"]+)"')


def test_problematic_labels_sanitize_for_pywebview() -> None:
    """Previously crashing filter labels like PDF (Searchable) must pass parse_file_type."""
    samples = [
        [{"name": "PDF (Searchable) (*.pdf)", "extensions": ["pdf"]}],
        [{"name": "TAR.GZ Archive (*.tar.gz)", "extensions": ["tar.gz"]}],
        [{"name": "TAR.XZ Archive (*.tar.xz)", "extensions": ["tar.xz"]}],
        [{"name": "Multi-Layer TIFF (*.tiff)", "extensions": ["tiff", "tif"]}],
        [{"name": "JPEG / JPG (*.jpg)", "extensions": ["jpg", "jpeg"]}],
    ]
    for sample in samples:
        dialog_types, allowed = _build_save_types(sample, "")
        assert dialog_types
        assert allowed
        for entry in dialog_types:
            desc, pattern = parse_file_type(entry)
            assert desc
            assert "*." in pattern


def test_format_dialog_file_types_handles_lists_and_all_files() -> None:
    """Extension lists and empty inputs yield valid pywebview filter tuples."""
    for raw in (["png", "jpg", "jpeg"], "pdf,tiff", [], None):
        filters = format_dialog_file_types(raw)
        assert filters
        for f in filters:
            desc, pattern = parse_file_type(f)
            assert desc
            assert "*." in pattern


def test_all_js_file_dialog_filters_pass_pywebview_parser() -> None:
    """Every static file-picker accept list in ui/src/studios must parse cleanly."""
    checked = 0
    for tsx_file in STUDIO_ROOT.glob("*.tsx"):
        content = tsx_file.read_text(encoding="utf-8")
        for match in PICKER_ACCEPT_RE.finditer(content):
            tokens = [tok.strip().lstrip(".") for tok in match.group(1).split(",") if tok.strip()]
            exts = [tok for tok in tokens if "/*" not in tok]
            if not exts:
                exts = ["png", "jpg", "webp"]
            dialog_types, _ = _build_save_types([{"name": tsx_file.stem, "extensions": exts}], "")
            assert dialog_types, f"Empty sanitized filter in {tsx_file.name}: {match.group(1)}"
            for entry in dialog_types:
                parse_file_type(entry)
            checked += 1
    assert checked >= 9
