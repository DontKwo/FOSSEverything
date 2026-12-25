"""Regression tests covering SVG cleanup, 3D model ops queue/rotate/simplify, image resize px, HDF5 row/col plotting, data brokers default, tooltips, and sample cleanup."""
from __future__ import annotations

import concurrent.futures
import pathlib
import re
from pathlib import Path

import h5py
import numpy as np
import pytest
import trimesh
from PIL import Image, ImageDraw

from app.features.data_brokers import engine as db_engine
from app.features.data_brokers.vendor import storage as fdb_storage
from app.features.model3d import ops as m3d_ops
from app.features.svg_converter import ops as svg_ops
from app.web.api import WebApi


def test_svg_converter_no_microbe_speckles_or_holes(tmp_path: Path) -> None:
    """Noisy raster inputs should vectorize cleanly without hundreds of micro-speckle holes."""
    rng = np.random.default_rng(42)
    img = Image.new("RGB", (640, 480), (240, 240, 245))
    draw = ImageDraw.Draw(img)
    draw.rectangle([80, 60, 320, 380], fill=(35, 95, 200))
    draw.ellipse([260, 120, 560, 420], fill=(220, 65, 50))
    noisy = np.clip(
        np.array(img, dtype=np.int16) + rng.normal(0, 10, (480, 640, 3)).astype(np.int16),
        0,
        255,
    ).astype(np.uint8)
    src = tmp_path / "noisy_shapes.png"
    Image.fromarray(noisy).save(src)

    res = svg_ops.vectorize_image(str(src), {"details": "medium"})
    assert res["path_count"] <= 15
    assert res["color_count"] <= 8


def test_model3d_rotate_simplify_and_ops_queue(tmp_path: Path) -> None:
    """Center, Rotate, Scale, and Simplify apply non-destructively via preview queue before single Save."""
    sphere = trimesh.creation.icosphere(subdivisions=3, radius=20.0)
    sphere.apply_translation((15.0, -5.0, 10.0))
    src = tmp_path / "sphere.stl"
    sphere.export(src)
    orig_faces = len(sphere.faces)

    api = WebApi()
    ops_chain = [
        {"op": "center_origin"},
        {"op": "rotate", "rx": 90.0, "ry": 0.0, "rz": 45.0},
        {"op": "scale", "factor": 2.0},
        {"op": "simplify", "ratio": 0.4},
    ]

    # Preview-only call does not write a file
    prev_res = api.model3d_apply_ops({"file_path": str(src), "operations": ops_chain})
    assert prev_res["ok"] is True
    assert prev_res["output_path"] == ""
    assert prev_res["face_count"] < orig_faces
    bmin = np.array(prev_res["info"]["bbox_min"])
    bmax = np.array(prev_res["info"]["bbox_max"])
    center = (bmin + bmax) / 2.0
    assert np.allclose(center, [0.0, 0.0, 0.0], atol=2.0)

    # Pure domain rotation check
    m = m3d_ops.load(str(src))
    m_rot = m3d_ops.rotate(m3d_ops.center_origin(m), rx_deg=0.0, ry_deg=0.0, rz_deg=90.0)
    assert len(m_rot.mesh.faces) == orig_faces

    # Explicit save writes combined result once
    out_stl = tmp_path / "combined_out.stl"
    save_res = api.model3d_apply_ops({
        "file_path": str(src),
        "operations": ops_chain,
        "output_path": str(out_stl),
    })
    assert save_res["ok"] is True
    assert out_stl.is_file()


def test_images_resize_exact_pixel_and_upscale(tmp_path: Path) -> None:
    """Exact pixel resize supports both upscaling and downscaling cleanly."""
    src = tmp_path / "tiny.png"
    Image.new("RGBA", (100, 80), (40, 120, 210, 255)).save(src)

    api = WebApi()
    res_up = api.images_resize({
        "file_path": str(src),
        "width": 320,
        "height": 200,
        "keep_aspect": False,
        "resample": "bicubic",
    })
    assert res_up["ok"] is True
    assert res_up["width"] == 320
    assert res_up["height"] == 200


def test_hdf5_plot_arbitrary_row_and_column(tmp_path: Path) -> None:
    """HDF5 plotter can extract any arbitrary row or column index or XY pair."""
    h5_path = tmp_path / "matrix.h5"
    data = np.arange(15 * 6, dtype=np.float64).reshape(15, 6)
    with h5py.File(h5_path, "w") as hf:
        hf.create_dataset("signals/matrix", data=data)

    api = WebApi()
    row_res = api.data_hdf5_plot_series({
        "file_path": str(h5_path),
        "path": "/signals/matrix",
        "mode": "row",
        "y_index": 7,
    })
    assert row_res["ok"] is True
    assert row_res["y_label"] == "Row 7"
    assert [p[1] for p in row_res["points"]] == data[7, :].tolist()

    col_pair = api.data_hdf5_plot_series({
        "file_path": str(h5_path),
        "path": "/signals/matrix",
        "mode": "col_vs_col",
        "x_index": 1,
        "y_index": 4,
    })
    assert col_pair["ok"] is True
    assert col_pair["x_label"] == "Col 1"
    assert col_pair["y_label"] == "Col 4"
    assert col_pair["points"][3] == [data[3, 1], data[3, 4]]


def test_data_brokers_default_privacy_law_not_california(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Default data brokers privacy law should be Another US state (us_other), not California."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))
    summary = db_engine.get_state_summary()
    assert summary["law_code"] == "us_other"


def test_all_js_buttons_have_tooltips() -> None:
    """Every button created across app/web/js must specify a non-empty title tooltip."""
    missing: list[str] = []
    for js_file in sorted(pathlib.Path("app/web/js").rglob("*.js")):
        txt = js_file.read_text(encoding="utf-8")
        for match in re.finditer(r'dom\.el\(\s*["\']button["\']\s*,\s*\{', txt):
            cur = match.end()
            depth = 1
            in_str: str | None = None
            escape = False
            while cur < len(txt) and depth > 0:
                ch = txt[cur]
                if in_str:
                    if escape:
                        escape = False
                    elif ch == "\\":
                        escape = True
                    elif ch == in_str:
                        in_str = None
                else:
                    if ch in ("'", '"'):
                        in_str = ch
                    elif ch == "{":
                        depth += 1
                    elif ch == "}":
                        depth -= 1
                cur += 1
            props = txt[match.end():cur - 1]
            if not re.search(r'\btitle\s*:', props):
                line = txt[:match.start()].count("\n") + 1
                missing.append(f"{js_file.as_posix()}:{line}")
    assert not missing, f"Buttons missing title tooltip: {missing[:15]}"


def test_no_sample_prompts_in_production_tools() -> None:
    """Production tool UIs must not embed sample-data buttons or prompts (test fixtures stay intact)."""
    forbidden = re.compile(r'try.?sample|load.?sample|use.?sample|get_sample_file|resume_sample', re.I)
    hits: list[str] = []
    for js_file in sorted(pathlib.Path("app/web/js").rglob("*.js")):
        txt = js_file.read_text(encoding="utf-8")
        for m in forbidden.finditer(txt):
            line = txt[:m.start()].count("\n") + 1
            hits.append(f"{js_file.as_posix()}:{line}: {m.group(0)}")
    assert not hits, f"Found sample UI references in production JS: {hits}"


def test_data_brokers_storage_concurrent_saves_no_race(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Concurrent threads saving state.json must serialize cleanly without WinError 2 or PermissionError."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "brokers_home"))
    errors: list[Exception] = []

    def _worker(idx: int) -> None:
        try:
            with fdb_storage.one_at_a_time():
                st = fdb_storage.load()
                st["brokers"][f"b_{idx}"] = {"name": f"Broker {idx}"}
                fdb_storage.save(st)
        except Exception as exc:  # noqa: 10
            errors.append(exc)

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(_worker, range(18)))

    assert not errors, f"Concurrent storage errors: {errors}"
    final_state = fdb_storage.load()
    assert len(final_state["brokers"]) == 18


def test_model3d_make_watertight_closes_open_mesh(tmp_path: Path) -> None:
    """make_watertight closes an open mesh with missing faces into a watertight solid."""
    box = trimesh.creation.box(extents=(10.0, 10.0, 10.0))
    open_mesh = trimesh.Trimesh(vertices=box.vertices, faces=box.faces[:-2], process=False)
    assert not open_mesh.is_watertight
    src = tmp_path / "open_box.stl"
    open_mesh.export(src)

    api = WebApi()
    out_stl = tmp_path / "solid_box.stl"
    res = api.model3d_make_watertight({"file_path": str(src), "output_path": str(out_stl)})
    assert res["ok"] is True
    assert res["info"]["watertight"] is True
    assert out_stl.is_file()


def test_svg_converter_auto_tune_handles_logo_and_line_art(tmp_path: Path) -> None:
    """Auto mode selects crisp defaults for both clean color logos and monochrome line art."""
    logo = Image.new("RGBA", (240, 240), (0, 0, 0, 0))
    draw = ImageDraw.Draw(logo)
    draw.rectangle([20, 20, 120, 120], fill=(210, 45, 45, 255))
    draw.ellipse([100, 100, 220, 220], fill=(35, 110, 225, 255))
    logo_path = tmp_path / "clean_logo.png"
    logo.save(logo_path)

    analysis = svg_ops.analyze_image(str(logo_path))
    assert "auto_options" in analysis
    assert analysis["auto_options"]["color_mode"] == "color"
    vec = svg_ops.vectorize_image(str(logo_path), {"auto": True})
    assert vec["path_count"] >= 2
    assert vec["color_count"] >= 2

    bw_img = Image.new("RGB", (240, 240), (255, 255, 255))
    bw_draw = ImageDraw.Draw(bw_img)
    bw_draw.rectangle([40, 40, 200, 200], outline=(10, 10, 10), width=12)
    bw_path = tmp_path / "line_art.png"
    bw_img.save(bw_path)

    bw_analysis = svg_ops.analyze_image(str(bw_path))
    assert bw_analysis["auto_options"]["color_mode"] == "bw"
    bw_vec = svg_ops.vectorize_image(str(bw_path), {"auto": True})
    assert bw_vec["path_count"] >= 1
