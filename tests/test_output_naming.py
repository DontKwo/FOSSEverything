"""Tests for unified batch output naming schemes and collision avoidance."""
from __future__ import annotations

from pathlib import Path

from PIL import Image

from app.core.output_naming import build_output_filename, resolve_batch_output_path
from app.web.api import WebApi


def test_all_seven_naming_schemes_and_padding() -> None:
    """Every documented naming scheme produces clean, deterministic filenames."""
    src = "/tmp/folder/holiday_photo.png"
    assert build_output_filename(src, "jpg", scheme="replace_ext") == "holiday_photo.jpg"
    assert build_output_filename(src, "jpg", scheme="suffix", suffix="_web") == "holiday_photo_web.jpg"
    assert build_output_filename(src, "jpg", scheme="prefix", prefix="min_") == "min_holiday_photo.jpg"
    assert (
        build_output_filename(src, "jpg", scheme="prefix_suffix", prefix="2026_", suffix="_sm")
        == "2026_holiday_photo_sm.jpg"
    )
    assert build_output_filename(src, "jpg", index=0, total=12, scheme="sequential", zero_pad=-1) == "01.jpg"
    assert build_output_filename(src, "jpg", index=11, total=12, scheme="sequential", zero_pad=-1) == "12.jpg"
    assert (
        build_output_filename(src, "jpg", index=2, scheme="prefix_sequential", prefix="scan_", zero_pad=3)
        == "scan_003.jpg"
    )
    assert build_output_filename(src, "jpg", index=1, scheme="stem_sequential", zero_pad=2) == "holiday_photo_02.jpg"


def test_resolve_batch_output_path_avoids_collisions_and_unsafe_chars(tmp_path: Path) -> None:
    """Identical output stems resolve uniquely when tracked in used_paths."""
    used: set[str] = set()
    p1 = resolve_batch_output_path(
        "a/bad:name?.png", str(tmp_path), "jpg", index=0, total=2, naming={"scheme": "replace_ext"}, used_paths=used
    )
    p2 = resolve_batch_output_path(
        "b/bad:name?.png", str(tmp_path), "jpg", index=1, total=2, naming={"scheme": "replace_ext"}, used_paths=used
    )
    assert p1 != p2
    assert Path(p1).name == "bad_name_.jpg"
    assert Path(p2).name == "bad_name__2.jpg"


def test_converter_and_compressor_batch_respect_naming_schemes(tmp_path: Path) -> None:
    """Converter and compressor batch APIs apply user-chosen naming schemes end-to-end."""
    s1 = tmp_path / "alpha.png"
    s2 = tmp_path / "beta.png"
    Image.new("RGB", (24, 24), (20, 40, 80)).save(str(s1))
    Image.new("RGB", (24, 24), (80, 40, 20)).save(str(s2))

    api = WebApi()
    conv_dir = tmp_path / "conv_out"
    conv_res = api.converter_batch_convert({
        "items": [
            {"path": str(s1), "target_format": "JPEG"},
            {"path": str(s2), "target_format": "JPEG"},
        ],
        "output_dir": str(conv_dir),
        "naming": {"scheme": "sequential", "zero_pad": 2},
    })
    assert conv_res["ok"] is True
    assert conv_res["succeeded"] == 2
    assert (conv_dir / "01.jpeg").exists()
    assert (conv_dir / "02.jpeg").exists()

    comp_dir = tmp_path / "comp_out"
    comp_res = api.compressor_compress_items({
        "items": [{"path": str(s1), "category": "Image"}, {"path": str(s2), "category": "Image"}],
        "output_dir": str(comp_dir),
        "naming": {"scheme": "prefix_sequential", "prefix": "img_", "zero_pad": 2},
    })
    assert comp_res["ok"] is True
    assert comp_res["succeeded"] == 2
    assert (comp_dir / "img_01.png").exists()
    assert (comp_dir / "img_02.png").exists()
