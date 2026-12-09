"""Verify CAD & playlist dependencies are built in by default with zero pip prompts."""
from __future__ import annotations

import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_pyproject_includes_cad_and_ytdlp_as_core_dependencies() -> None:
    """cadquery-ocp and yt-dlp must live in [project.dependencies], not optional extras."""
    data = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    deps = [d.lower() for d in data["project"]["dependencies"]]
    assert any(d.startswith("cadquery-ocp") for d in deps)
    assert any(d.startswith("yt-dlp") for d in deps)
    opt_deps = data["project"].get("optional-dependencies", {})
    assert "cad" not in opt_deps


def test_no_pip_install_prompts_remain_in_application_code() -> None:
    """User-facing source code must not instruct users to pip/uv install core features."""
    forbidden = ("pip install -e .[cad]", "pip install yt-dlp", "uv pip install yt-dlp", "uv pip install -e .[cad]")
    for directory in (ROOT / "app" / "features", ROOT / "app" / "web"):
        for src in directory.rglob("*.py"):
            txt = src.read_text(encoding="utf-8")
            for phrase in forbidden:
                assert phrase not in txt, f"Found '{phrase}' in {src}"
        for src in directory.rglob("*.js"):
            txt = src.read_text(encoding="utf-8")
            for phrase in forbidden:
                assert phrase not in txt, f"Found '{phrase}' in {src}"


def test_pyinstaller_spec_bundles_ocp_and_yt_dlp() -> None:
    """Standalone executable build spec must collect OCP and yt_dlp unconditionally."""
    spec_text = (ROOT / "FOSSEverything.spec").read_text(encoding="utf-8")
    assert "collect_all('OCP')" in spec_text or 'collect_all("OCP")' in spec_text
    assert "yt_dlp" in spec_text
