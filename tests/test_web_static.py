"""Static hygiene and anti-slop checks for the React 19 Astryx frontend."""
from __future__ import annotations

from pathlib import Path
import re


UI_DIR = Path("ui")


def test_ui_index_has_no_inline_scripts() -> None:
    index_path = UI_DIR / "index.html"
    assert index_path.is_file()
    text = index_path.read_text(encoding="utf-8")
    assert "<script>" not in text
    assert "ui-file-input" or "src/main.tsx" in text


def test_ui_sources_have_no_slop_or_unsafe_eval() -> None:
    src_dir = UI_DIR / "src"
    assert src_dir.is_dir()
    checked = 0
    for p in src_dir.rglob("*"):
        if not p.is_file() or "wasm-pkg" in p.parts:
            continue
        if p.suffix.lower() not in {".ts", ".tsx", ".css"}:
            continue
        checked += 1
        text = p.read_text(encoding="utf-8")
        assert "Instrument Serif" not in text, f"Forbidden font in {p}"
        assert "animate-pulse" not in text, f"Forbidden animate-pulse in {p}"
        assert not re.search(r"\beval\s*\(", text), f"Forbidden eval() in {p}"
        assert "feTurbulence" not in text, f"Forbidden noise filter in {p}"
    assert checked >= 12


def test_catalog_contains_all_23_studios() -> None:
    catalog_text = (UI_DIR / "src" / "lib" / "catalog.ts").read_text(encoding="utf-8")
    ids = re.findall(r"^\s*id:\s*'([a-z0-9_]+)'", catalog_text, re.MULTILINE)
    assert len(ids) == 23
    assert len(set(ids)) == 23
