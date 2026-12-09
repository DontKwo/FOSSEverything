"""Tests for the SVG Vectorizer & Generator backend and API."""
from __future__ import annotations

from pathlib import Path

import pymupdf
from PIL import Image, ImageDraw

from app.features.svg_converter import ops as svg_ops
from app.web.api import WebApi


def _make_logo_png(path: Path) -> str:
    img = Image.new("RGBA", (120, 120), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rectangle([15, 15, 65, 65], fill=(220, 40, 40, 255))
    draw.ellipse([45, 45, 105, 105], fill=(30, 120, 230, 255))
    img.save(path)
    return str(path)


def test_analyze_image_returns_preview_and_suggested_palettes(tmp_path: Path) -> None:
    png_path = _make_logo_png(tmp_path / "logo.png")
    res = svg_ops.analyze_image(png_path)
    assert res["width"] == 120
    assert res["height"] == 120
    assert res["has_alpha"] is True
    assert res["preview_data_url"].startswith("data:image/png;base64,")
    assert len(res["suggested_palettes"]) >= 3


def test_vectorize_modes_and_layer_types(tmp_path: Path) -> None:
    png_path = _make_logo_png(tmp_path / "logo.png")
    for opts in (
        {"color_mode": "color", "palette_mode": "unlimited", "layer_type": "unstack", "white_lines": True},
        {"color_mode": "color", "palette_mode": "custom", "custom_palette": ["#dc2828", "#1e78e6"], "layer_type": "stack"},
        {"color_mode": "grayscale", "details": "high", "edges": "blurry", "smoothness": "medium", "curve_fitting": "loose"},
        {"color_mode": "bw", "invert": True, "layer_type": "stroke", "bg_transparency": False, "bg_color": "#ffffff"},
    ):
        res = svg_ops.vectorize_image(png_path, opts)
        assert "<svg" in res["svg"]
        assert res["path_count"] >= 1
        assert "<path" in res["svg"]


def test_vectorize_pdf_input_and_export_all_formats(tmp_path: Path) -> None:
    pdf_in = tmp_path / "shape.pdf"
    doc = pymupdf.open()
    page = doc.new_page(width=200, height=200)
    page.draw_rect(pymupdf.Rect(30, 30, 150, 150), color=(0, 0, 1), fill=(0.2, 0.6, 0.9))
    doc.save(pdf_in)
    doc.close()

    vec = svg_ops.vectorize_image(str(pdf_in), {"details": "medium"})
    assert vec["path_count"] >= 1

    for fmt, ext, magic in (
        ("SVG", "svg", b"<svg"),
        ("PDF", "pdf", b"%PDF-"),
        ("AI", "ai", b"%PDF-"),
        ("EPS", "eps", b"%!PS-Adobe-3.0 EPSF-3.0"),
        ("DXF", "dxf", b"SECTION"),
    ):
        out = tmp_path / f"out.{ext}"
        svg_ops.export_vector(
            vec["svg"],
            str(out),
            fmt=fmt,
            width=vec["width"],
            height=vec["height"],
            contours_scaled=vec.get("contours_scaled"),
        )
        assert out.is_file()
        assert magic in out.read_bytes()[:256]


def test_svg_converter_batch_and_api(tmp_path: Path) -> None:
    p1 = _make_logo_png(tmp_path / "a.png")
    p2 = _make_logo_png(tmp_path / "b.png")
    out_dir = tmp_path / "vectors"

    api = WebApi()
    res = api.svg_converter_batch({
        "paths": [p1, p2],
        "output_dir": str(out_dir),
        "format": "SVG",
        "naming": {"scheme": "sequential", "zero_pad": 2},
    })
    assert res["ok"] is True
    assert res["processed"] == 2
    assert (out_dir / "01.svg").is_file()
    assert (out_dir / "02.svg").is_file()
