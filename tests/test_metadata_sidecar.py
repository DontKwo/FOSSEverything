"""Tests for Adobe XMP, XML, and JSON sidecar metadata viewing, pairing, and editing."""
from __future__ import annotations

import json
from pathlib import Path

from PIL import Image

from app.features.metadata import ops
from app.web.api import WebApi


def _make_sample_jpg(path: Path) -> str:
    img = Image.new("RGB", (32, 32), color=(40, 120, 200))
    img.save(str(path), format="JPEG")
    return str(path)


def test_xmp_xml_json_sidecar_read_write_and_strip(tmp_path: Path) -> None:
    """Create, read, update, and strip metadata across .xmp, .xml, and .json sidecars."""
    xmp_path = str(tmp_path / "photo.xmp")
    ops.create_xmp_sidecar(xmp_path, {"dc:title": "Sunset Peak", "xmp:Rating": "5"})
    parsed = ops.read_sidecar_metadata(xmp_path)
    assert parsed.get("dc:title") == "Sunset Peak"
    assert parsed.get("xmp:Rating") == "5"

    ops.write_sidecar_metadata(xmp_path, xmp_path, {"dc:title": "Alpine Dawn"}, deletions=["xmp:Rating"])
    updated = ops.read_sidecar_metadata(xmp_path)
    assert updated.get("dc:title") == "Alpine Dawn"
    assert "xmp:Rating" not in updated

    clean_xmp = str(tmp_path / "photo_clean.xmp")
    ops.strip_sidecar_metadata(xmp_path, clean_xmp)
    assert ops.read_sidecar_metadata(clean_xmp) == {}

    xml_path = tmp_path / "notes.xml"
    xml_path.write_text("<metadata><Author>Ada</Author><Project>Atlas</Project></metadata>", encoding="utf-8")
    xml_meta = ops.read_sidecar_metadata(str(xml_path))
    assert any("Ada" in v for v in xml_meta.values())
    ops.write_sidecar_metadata(str(xml_path), str(xml_path), {"Author": "Grace"})
    assert "Grace" in xml_path.read_text(encoding="utf-8")

    json_path = tmp_path / "meta.json"
    json_path.write_text(json.dumps({"Title": "Raw Shot", "ISO": 200}), encoding="utf-8")
    json_meta = ops.read_sidecar_metadata(str(json_path))
    assert json_meta["Title"] == "Raw Shot"
    ops.write_sidecar_metadata(str(json_path), str(json_path), {"Title": "Edited Shot"}, deletions=["ISO"])
    saved_json = json.loads(json_path.read_text(encoding="utf-8"))
    assert saved_json == {"Title": "Edited Shot"}


def test_auto_and_explicit_image_sidecar_pairing_via_api(tmp_path: Path) -> None:
    """Auto-pairing finds sidecars in the same folder and explicit 2-file selection pairs cleanly."""
    img_path = _make_sample_jpg(tmp_path / "camera_001.jpg")
    xmp_path = str(tmp_path / "camera_001.xmp")
    ops.create_xmp_sidecar(xmp_path, {"dc:creator": "Alex"})

    api = WebApi()
    auto_res = api.metadata_inspect_pair({"file_paths": [img_path]})
    assert auto_res["ok"] is True
    assert auto_res["primary_path"] == img_path
    assert auto_res["sidecar_path"] == xmp_path
    assert auto_res["sidecar_metadata"].get("dc:creator") == "Alex"

    other_xml = tmp_path / "custom_sidecar.xml"
    other_xml.write_text("<xmpmeta><Label>Green</Label></xmpmeta>", encoding="utf-8")
    explicit_res = api.metadata_inspect_pair({"file_paths": [img_path, str(other_xml)]})
    assert explicit_res["ok"] is True
    assert explicit_res["pairing_mode"] == "explicit"
    assert explicit_res["sidecar_path"] == str(other_xml)

    save_res = api.metadata_save_pair({
        "primary_path": img_path,
        "sidecar_path": str(other_xml),
        "sidecar_updates": {"Label": "Blue"},
    })
    assert save_res["ok"] is True
    assert "Blue" in other_xml.read_text(encoding="utf-8")
