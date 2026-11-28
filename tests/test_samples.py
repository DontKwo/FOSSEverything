"""Tests for sample asset generation and get_sample_file API endpoint."""
from __future__ import annotations

import json
from pathlib import Path

import h5py
import pymupdf
import pytest
import trimesh
from PIL import Image

from app.system.samples import SUPPORTED_SAMPLE_STUDIOS, get_or_create_sample_file
from app.web.api import WebApi


def test_get_or_create_sample_assets(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    # Verify sample generators create valid cached PDF, PNG, STL, HDF5, JSON, CSV, and MD assets.
    monkeypatch.setenv("FOSS_SETTINGS_DIR", str(tmp_path))

    pdf_info = get_or_create_sample_file("pdf")
    pdf_path = Path(pdf_info["path"])
    assert pdf_path.is_file()
    with pymupdf.open(pdf_path) as doc:
        assert len(doc) == 3

    img_info = get_or_create_sample_file("images")
    with Image.open(img_info["path"]) as img:
        assert img.size == (640, 480)
        assert img.format == "PNG"

    stl_info = get_or_create_sample_file("model3d")
    mesh = trimesh.load(stl_info["path"], force="mesh")
    extents = mesh.bounds[1] - mesh.bounds[0]
    assert extents[0] == pytest.approx(60.0, abs=0.1)
    assert extents[1] == pytest.approx(40.0, abs=0.1)
    assert extents[2] == pytest.approx(40.0, abs=0.1)

    h5_info = get_or_create_sample_file("hdf5")
    with h5py.File(h5_info["path"], "r") as h5f:
        assert "telemetry" in h5f
        assert "environment" in h5f
        assert h5f["telemetry/accel_mps2"].shape == (64, 3)
        assert h5f["environment/temperature_c"].shape == (48,)

    json_info = get_or_create_sample_file("data")
    parsed = json.loads(Path(json_info["path"]).read_text(encoding="utf-8"))
    assert parsed["project"] == "SensorRig"

    csv_info = get_or_create_sample_file("tables")
    assert "timestamp,sensor,value" in csv_info["content"]

    md_info = get_or_create_sample_file("markdown")
    assert "# Offline Inspection Notes" in md_info["content"]

    # Second call reuses the cached file on disk.
    first_mtime = pdf_path.stat().st_mtime_ns
    cached_pdf = get_or_create_sample_file("pdf")
    assert Path(cached_pdf["path"]).stat().st_mtime_ns == first_mtime


def test_web_api_get_sample_file_contract(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    # Verify BaseApi.get_sample_file rejects empty or unknown inputs and serves valid samples.
    monkeypatch.setenv("FOSS_SETTINGS_DIR", str(tmp_path))
    api = WebApi()

    empty_res = api.get_sample_file({})
    assert empty_res["ok"] is False
    assert empty_res["code"] == "ParamError"

    unknown_res = api.get_sample_file({"studio": "nonexistent_studio"})
    assert unknown_res["ok"] is False
    assert unknown_res["code"] == "ParamError"

    for studio in ("pdf", "images", "model3d", "hdf5", "data"):
        assert studio in SUPPORTED_SAMPLE_STUDIOS
        res = api.get_sample_file({"studio": studio})
        assert res["ok"] is True
        assert Path(res["path"]).is_file()
